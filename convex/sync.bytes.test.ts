import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { modules } from "../test/convexModules";
import { ERIC } from "../test/helm";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const NOW = Date.UTC(2026, 11, 4, 12);

async function syncFixture(count: number, rowsPerSource: number) {
	const t = convexTest({ schema, modules, transactionLimits: true });

	const sourceIds = await t.run(async (ctx) => {
		const connectionId = await ctx.db.insert("connections", {
			owner: ERIC.subject,
			kind: "issues",
			provider: "linear",
			auth: "oauth",
			name: "Linear",
			status: "active",
			createdAt: NOW,
			updatedAt: NOW,
		});
		return Promise.all(
			Array.from({ length: count }, (_, i) =>
				ctx.db.insert("sources", {
					owner: ERIC.subject,
					connectionId,
					kind: "issueQuery",
					name: `Test ${i}`,
					enabled: true,
					section: "triaged",
					filter: {},
					createdAt: NOW,
					updatedAt: NOW,
				}),
			),
		);
	});
	const run = (at: number, offset = 0) =>
		t.mutation(internal.sync.apply, {
			owner: ERIC.subject,
			startedAt: at,
			results: sourceIds.map((sourceId, index) => ({
				sourceId,
				provider: "linear",
				sourceVersion: NOW,
				rows: Array.from({ length: rowsPerSource }, (_, row) => {
					const i = offset + index * rowsPerSource + row;
					return {
						externalId: `uuid-${i}`,
						key: `ENG-${i}`,
						url: `https://linear.app/acme/issue/ENG-${i}`,
						title: "Issue",
						issue: { type: "Feature" },
						sourceCreatedAt: NOW - 10000,
						providerUpdatedAt: at,
					};
				}),
			})),
		});
	return { t, run };
}

// Main already handled a full replacement with pull clocks (APP-2118).
it("closes all 1,000 old rows when five full sources replace their results in one sync", async () => {
	const { t, run } = await syncFixture(5, 200);
	expect((await run(NOW)).inserted).toBe(1000);
	const items = () => t.run((ctx) => ctx.db.query("items").collect());
	const original = await items();
	expect(original).toHaveLength(1000);
	expect(original.every((item) => item.status === "open")).toBe(true);
	const ids = new Set(original.map((item) => item._id));

	expect(await run(NOW + 60000, 1000)).toMatchObject({
		inserted: 1000,
		closed: 1000,
	});
	const closed = (await items()).filter((item) => ids.has(item._id));
	expect(closed).toHaveLength(1000);
	expect(
		closed.every(
			(item) => item.status === "resolved" && item.outcome?.type === "obsolete",
		),
	).toBe(true);
}, 60000);

it("syncs unchanged rows with long details and newer Linear times within the byte limit (APP-1326)", async () => {
	const { t, run } = await syncFixture(1, 100);
	expect((await run(NOW)).inserted).toBe(100);
	const items = await t.run((ctx) => ctx.db.query("items").collect());
	for (const item of items)
		await t.withIdentity(ERIC).mutation(api.items.update, {
			itemId: item._id,
			patch: { details: "文".repeat(20000) },
		});
	expect((await run(NOW + 60000)).updated).toBe(0);
}, 60000);
