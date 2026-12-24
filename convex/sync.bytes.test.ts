import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { modules } from "../test/convexModules";
import { ERIC } from "../test/helm";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const NOW = Date.UTC(2026, 11, 4, 12);
it("syncs unchanged rows with long details and newer Linear times within the byte limit (APP-1326)", async () => {
	const t = convexTest({ schema, modules, transactionLimits: true });

	const sourceId = await t.run(async (ctx) => {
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
		return await ctx.db.insert("sources", {
			owner: ERIC.subject,
			connectionId,
			kind: "issueQuery",
			name: "Test",
			enabled: true,
			section: "triaged",
			filter: {},
			createdAt: NOW,
			updatedAt: NOW,
		});
	});
	const run = (at: number) =>
		t.mutation(internal.sync.apply, {
			owner: ERIC.subject,
			startedAt: at,
			results: [
				{
					sourceId,
					provider: "linear",
					sourceVersion: NOW,
					rows: Array.from({ length: 100 }, (_, i) => ({
						externalId: `uuid-${i}`,
						key: `ENG-${i}`,
						url: `https://linear.app/acme/issue/ENG-${i}`,
						title: "Issue",
						issue: { type: "Feature" },
						sourceCreatedAt: NOW - 10000,
						providerUpdatedAt: at,
					})),
				},
			],
		});
	expect((await run(NOW)).inserted).toBe(100);
	const items = await t.run((ctx) => ctx.db.query("items").collect());
	for (const item of items)
		await t.withIdentity(ERIC).mutation(api.items.update, {
			itemId: item._id,
			patch: { details: "文".repeat(20000) },
		});
	expect((await run(NOW + 60000)).updated).toBe(0);
}, 60000);
