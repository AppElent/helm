import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { modules } from "../test/convexModules";
import { ERIC } from "../test/helm";
import { api, internal } from "./_generated/api";
import schema from "./schema";

afterEach(() => {
	vi.useRealTimers();
});
const NOW = Date.now() - 60000;
it.each(["refuse reopen", "refuse close", "defer reopen"])(
	"leaves long legacy rows within the byte limit when a sync or migration would %s them (APP-1326)",
	async (mode) => {
		vi.useFakeTimers();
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
						rows: Array.from({ length: 150 }, (_, i) => ({
							externalId: `uuid-${i}`,
							key: `ENG-${i}`,
							url: `https://linear.app/acme/issue/ENG-${i}`,
							title: "Issue",
							issue: { type: "Feature" },
							sourceCreatedAt: NOW - 10000,
							providerUpdatedAt: NOW,
						})),
					},
				],
			});
		expect((await run(NOW)).inserted).toBe(150);
		const items = await t.run((ctx) => ctx.db.query("items").collect());
		for (const item of items)
			await t.withIdentity(ERIC).mutation(api.items.update, {
				itemId: item._id,
				patch: { details: "文".repeat(20000) },
			});
		if (mode === "defer reopen") {
			const first = items[0]!;
			await t.run(async (ctx) => {
				for (let i = 0; i < 4000; i++)
					await ctx.db.insert("audit", {
						owner: ERIC.subject,
						itemId: first._id,
						actor: "helm",
						action: "synced",
						at: NOW - 5000 + i,
						detail: JSON.stringify({ linearAt: NOW - 5000 + i }),
					});
			});
		}
		const startedAt = Date.now();
		vi.advanceTimersByTime(1);
		for (const item of items) {
			await t.mutation(internal.sources.applyEdit, {
				owner: ERIC.subject,
				itemId: item._id,
				field: "priority",
				value: "high",
				rule: sourceId + "|priority|",
				linearAt: NOW + 1000,
			});
			if (mode !== "refuse close")
				await t.withIdentity(ERIC).mutation(api.items.resolve, {
					itemId: item._id,
					outcome: "obsolete",
				});
			// Match the exact pre-APP-1326 shape. main has only audit records.
			if ("pullClock" in item)
				await t.run(async (ctx) => {
					const clock = (await ctx.db.get(item._id))?.pullClock;
					if (clock?.edits) await ctx.db.delete(clock.edits);
					await ctx.db.patch(item._id, { pullClock: undefined });
				});
		}
		const result =
			mode !== "refuse close"
				? await run(startedAt)
				: await t.mutation(internal.sync.apply, {
						owner: ERIC.subject,
						startedAt,
						results: [
							{ sourceId, provider: "linear", sourceVersion: NOW, rows: [] },
						],
					});
		if (mode === "defer reopen") {
			// Every continuation runs, until each row keeps its order.
			const done = new Set<string>();
			for (let round = 0; round < 100; round++) {
				const jobs = await t.run((ctx) =>
					ctx.db.system.query("_scheduled_functions").collect(),
				);
				const todo = jobs.filter(
					(job) => job.name.includes("migratePullClocks") && !done.has(job._id),
				);
				if (!todo.length) break;
				for (const job of todo) {
					done.add(job._id);
					await t.mutation(internal.sync.migratePullClocks, job.args[0]);
				}
			}
			const items = await t.run((ctx) => ctx.db.query("items").collect());
			for (const item of items) {
				expect(item.pullClock).toBeDefined();
				expect(item.pullClock?.legacyAfter).toBeUndefined();
			}
		}
		expect(result).toMatchObject({ updated: 0, closed: 0, inserted: 0 });
	},
	60000,
);
