// The deploy's migration series (convex/migrations.ts): `runAll` to
// success, and `backfillPullClocks` over rows before and after, with a
// second run that changes nothing (APP-2148).
import migrationsTest from "@convex-dev/migrations/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ERIC, setup, type T } from "../test/helm";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { editRule, LEGACY_READS, readClock } from "./lib/edits";

const NOW = Date.UTC(2026, 11, 28, 12);

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
});

function start(transactionLimits = false) {
	const t = setup(transactionLimits);
	migrationsTest.register(t);
	return t;
}

/** Runs the series and every batch and job it schedules. */
async function runAll(t: T) {
	await t.mutation(internal.migrations.runAll, {});
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	return t.query(internal.migrations.status, {});
}

/**
 * Runs `backfillPullClocks` over the whole table, a batch at a time, as
 * `runAll` does, also once it has completed before.
 */
async function backfill(t: T) {
	let cursor: string | null = null;
	for (;;) {
		const batch = (await t.mutation(internal.migrations.backfillPullClocks, {
			cursor,
			dryRun: false,
			oneBatchOnly: true,
		})) as { continueCursor: string; isDone: boolean } | undefined;
		if (!batch) throw new Error("A migration batch answers its progress.");
		if (batch.isDone) return;
		cursor = batch.continueCursor;
	}
}

/** A source and one pulled row of it per `rows` entry. */
async function seed(t: T, rows: Partial<Doc<"items">>[]) {
	return await t.run(async (ctx) => {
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
		const sourceId = await ctx.db.insert("sources", {
			owner: ERIC.subject,
			connectionId,
			kind: "issueQuery",
			name: "Onlangs getriaged",
			enabled: true,
			section: "triaged",
			filter: {},
			createdAt: NOW,
			updatedAt: NOW,
		});
		const itemIds: Id<"items">[] = [];
		for (const [i, row] of rows.entries())
			itemIds.push(
				await ctx.db.insert("items", {
					owner: ERIC.subject,
					origin: { type: "pull", sourceId, externalId: `uuid-${i}` },
					section: "triaged",
					kind: "triage",
					title: `Issue ${i}`,
					tier: "low",
					issue: { priority: "low", type: "Bug", state: "Todo" },
					options: [{ label: "Klopt" }],
					links: [],
					refs: [],
					blocksWork: false,
					dedupeKey: `linear:uuid-${i}`,
					postHash: "pull",
					status: "open",
					createdAt: NOW,
					updatedAt: NOW,
					...row,
				}),
			);
		return { sourceId, itemIds };
	});
}

/** Audit rows as APP-1198 wrote them, before `items.pullClock`. */
async function history(
	t: T,
	itemId: Id<"items">,
	rows: { action: string; detail?: object }[],
) {
	return await t.run(async (ctx) => {
		const ids: Id<"audit">[] = [];
		for (const entry of rows)
			ids.push(
				await ctx.db.insert("audit", {
					owner: ERIC.subject,
					actor: "helm",
					action: entry.action,
					itemId,
					detail: entry.detail && JSON.stringify(entry.detail),
					at: NOW,
				}),
			);
		return ids;
	});
}

/** Every row and edits document, to show a run changed nothing. */
const snapshot = (t: T) =>
	t.run(async (ctx) => ({
		items: await ctx.db.query("items").collect(),
		pullEdits: await ctx.db.query("pullEdits").collect(),
	}));

/** Rows the sync would still read through the legacy fold. */
const unsettled = (t: T) =>
	t.run(async (ctx) =>
		(await ctx.db.query("items").collect())
			.filter(
				(item) =>
					item.origin.type === "pull" &&
					(!item.pullClock || item.pullClock.legacyAfter !== undefined),
			)
			.map((item) => item._id),
	);

describe("the series", () => {
	it("runs every migration to success", async () => {
		const t = start();
		const status = await runAll(t);
		expect(status.map((row) => [row.name, row.state])).toEqual([
			["migrations:backfillPullClocks", "success"],
		]);
	});
});

describe("backfillPullClocks", () => {
	it("settles rows with no clock or a half-read history, once", async () => {
		const t = start();
		const {
			sourceId,
			itemIds: [fresh, partial, settled, quiet],
		} = await seed(t, [{}, {}, { pullClock: { syncedAt: NOW - 1 } }, {}]);
		const rule = editRule(sourceId, undefined, "priority");
		await history(t, fresh, [
			{ action: "synced", detail: { linearAt: NOW - 3_000 } },
			{
				action: "edited",
				detail: {
					field: "priority",
					value: "high",
					linearAt: NOW - 2_000,
					rule,
				},
			},
			{ action: "answered" },
		]);
		const [first] = await history(t, partial, [
			{ action: "synced", detail: { linearAt: NOW - 5_000 } },
			{ action: "synced", detail: { linearAt: NOW - 4_000 } },
		]);
		// A sync read the first row of this one's history before its budget ran out.
		await t.run(async (ctx) => {
			const audit = await ctx.db.get(first);
			if (!audit) throw new Error("no audit row");
			await ctx.db.patch(partial, {
				pullClock: { syncedAt: NOW - 5_000, legacyAfter: audit._creationTime },
			});
		});
		// Already on the clock: its own history is never read again.
		await history(t, settled, [
			{ action: "synced", detail: { linearAt: NOW + 9_000 } },
		]);
		// A request an agent posted is never read through the clock.
		const posted = await t.run((ctx) =>
			ctx.db.insert("items", {
				owner: ERIC.subject,
				origin: { type: "mcp", clientId: "c" },
				section: "choice",
				kind: "choice",
				title: "Request",
				options: [{ label: "Ok" }],
				links: [],
				refs: [],
				blocksWork: false,
				dedupeKey: "a-1",
				postHash: "posted",
				status: "open",
				createdAt: NOW,
				updatedAt: NOW,
			}),
		);
		expect(await unsettled(t)).toEqual([fresh, partial, quiet]);
		const before = await snapshot(t);

		expect(await runAll(t)).toMatchObject([
			{ name: "migrations:backfillPullClocks", state: "success", processed: 5 },
		]);

		expect(await unsettled(t)).toEqual([]);
		const clock = (itemId: Id<"items">) =>
			t.run(async (ctx) => {
				const item = await ctx.db.get(itemId);
				return item ? readClock(ctx, item) : undefined;
			});
		expect(await clock(fresh)).toMatchObject({
			syncedAt: NOW - 3_000,
			edits: [
				{ rule, field: "priority", value: "high", linearAt: NOW - 2_000 },
			],
		});
		// Read on from where the sync stopped: the newest sync it found.
		expect(await clock(partial)).toEqual({ syncedAt: NOW - 4_000, edits: [] });
		expect(await clock(quiet)).toEqual({ edits: [] });
		const after = await snapshot(t);
		const byId = (rows: Doc<"items">[], id: Id<"items">) =>
			rows.find((item) => item._id === id);
		expect(byId(after.items, settled)).toEqual(byId(before.items, settled));
		expect(byId(after.items, posted)).toEqual(byId(before.items, posted));
		const jobs = await t.run((ctx) =>
			ctx.db.system.query("_scheduled_functions").collect(),
		);
		expect(jobs.some((job) => job.name.includes("migratePullClocks"))).toBe(
			false,
		);

		// A second run, over the whole table again, changes nothing.
		await backfill(t);
		expect(await snapshot(t)).toEqual(after);
	});

	it("hands a history longer than one budget to the background migration", async () => {
		const t = start(true);
		const {
			itemIds: [long, short],
		} = await seed(t, [{}, {}]);
		await history(
			t,
			long,
			Array.from({ length: LEGACY_READS + 1 }, (_, i) => ({
				action: "synced",
				detail: { linearAt: NOW - 10_000 + i },
			})),
		);
		await history(t, short, [
			{ action: "synced", detail: { linearAt: NOW - 1 } },
		]);

		await backfill(t);
		// The long one keeps what was read; the background migration reads on.
		const jobs = await t.run(async (ctx) =>
			(await ctx.db.system.query("_scheduled_functions").collect()).filter(
				(job) => job.name.includes("migratePullClocks"),
			),
		);
		expect(jobs.map((job) => job.args[0])).toEqual([
			{ owner: ERIC.subject, itemIds: [long] },
		]);
		expect(await unsettled(t)).toEqual([long]);

		await t.mutation(
			internal.sync.migratePullClocks,
			jobs[0]?.args[0] as { owner: string; itemIds: Id<"items">[] },
		);
		expect(await unsettled(t)).toEqual([]);
		const item = await t.run((ctx) => ctx.db.get(long));
		expect(item?.pullClock).toEqual({ syncedAt: NOW - 10_000 + LEGACY_READS });
	}, 60_000);

	it("stays within Convex's limits for a batch of full budgets", async () => {
		const t = start(true);
		const { itemIds } = await seed(t, [{}, {}, {}, {}]);
		for (const itemId of itemIds)
			await history(
				t,
				itemId,
				Array.from({ length: LEGACY_READS - 1 }, (_, i) => ({
					action: "synced",
					detail: { linearAt: NOW - 10_000 + i },
				})),
			);
		await backfill(t);
		expect(await unsettled(t)).toEqual([]);
	}, 120_000);
});
