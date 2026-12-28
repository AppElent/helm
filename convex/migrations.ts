/**
 * The backfills each deploy runs, after `convex deploy` on production and on
 * shared dev: the `runAll` series, watched through `status`
 * (docs/standards/convex/migrations.md, the `Run migrations` step of
 * deploy-web.yml and convex-dev.yml). Each `migrateOne` changes nothing on a
 * row already done, so a second run finds nothing to do. Errors and logs name
 * ids, never user content. Each migration says what retires it.
 */
import {
	type MigrationFunctionReference,
	Migrations,
} from "@convex-dev/migrations";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
	internalMutation,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "./_generated/server";
import { legacyBudget, settleClock, sourceRules } from "./lib/edits";
import schema from "./schema";

export const migrations = new Migrations(components.migrations, { schema });

/** Whether the sync would still read this row through the legacy fold. */
function unsettled(item: Doc<"items">) {
	return (
		item.origin.type === "pull" &&
		(!item.pullClock || item.pullClock.legacyAfter !== undefined)
	);
}

/**
 * Folds what is left of a row's audit history from before `items.pullClock`
 * into its clock, within one budget, as a sync or an edit does
 * ({@link settleClock}); `false` while some is still left.
 */
async function settle(ctx: MutationCtx, item: Doc<"items">) {
	if (item.origin.type !== "pull") return true;
	const source = await ctx.db.get(item.origin.sourceId);
	return !!(await settleClock(
		ctx,
		item,
		legacyBudget(),
		true,
		sourceRules(source),
	));
}

/**
 * Folds the audit history of pulled rows from before `items.pullClock`
 * (APP-1326) into their clock: every pulled row with no clock, or whose
 * history is still being read (`legacyAfter`). Only pulled rows: no other
 * row is ever read through the clock. A row whose history is longer than
 * one {@link legacyBudget} keeps what was read and goes on in the background
 * migration (`sync.migratePullClocks`), which reads the rest in further
 * calls; {@link finishPullClocks} and `status` keep the series unfinished
 * until it is done. Retired by the APP-2148 follow-up that removes the legacy fold, once
 * every deployment's run shows the series complete.
 */
export const backfillPullClocks = migrations.define({
	table: "items",
	// Each row reads its own budget of audit rows. Two stay within 32,000
	// documents and 16 MiB per transaction with audit rows over 1 KiB each
	// and rows at Convex's 1 MiB maximum.
	batchSize: 2,
	migrateOne: async (ctx, item) => {
		if (!unsettled(item) || (await settle(ctx, item))) return;
		console.warn(
			`backfillPullClocks: ${item._id} has more history than one call reads; sync.migratePullClocks reads the rest.`,
		);
		await ctx.scheduler.runAfter(0, internal.sync.migratePullClocks, {
			owner: item.owner,
			itemIds: [item._id],
		});
	},
});

/**
 * A second pass after {@link backfillPullClocks}, for the rows it handed to
 * the background migration: whatever is still left, it reads within one
 * budget and hands on again, so a background call that was lost or failed
 * starts over with the next deploy ({@link runAll}). `status` shows it in progress until no row
 * is left ({@link leftToSettle}). Retired with {@link backfillPullClocks}.
 */
export const finishPullClocks = migrations.define({
	table: "items",
	batchSize: 2,
	migrateOne: async (ctx, item) => {
		if (!unsettled(item) || (await settle(ctx, item))) return;
		await ctx.scheduler.runAfter(0, internal.sync.migratePullClocks, {
			owner: item.owner,
			itemIds: [item._id],
		});
	},
});

/**
 * Whether a row's history from before the clock is still being read. Once
 * both passes ran every pulled row has a clock, so a row left has
 * `legacyAfter` set (0 or more).
 */
async function leftToSettle(ctx: QueryCtx) {
	const row = await ctx.db
		.query("items")
		.withIndex("by_legacy_clock", (q) => q.gte("pullClock.legacyAfter", 0))
		.first();
	return row !== null;
}

// The migrations each deploy runs, in order.
const series: MigrationFunctionReference[] = [
	internal.migrations.backfillPullClocks,
	internal.migrations.finishPullClocks,
];
/**
 * Starts the series, or goes on where it stopped. While a row is still left
 * after both passes (its background call was lost, say), it runs
 * {@link finishPullClocks} again from the start, so every deploy can finish
 * what the last one could not.
 */
export const runAll = internalMutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		// Read only when a row is left, and from a stale snapshot, as the
		// component's own check does: a read of its advancing batches would
		// conflict with them.
		if (await leftToSettle(ctx)) {
			const [finish] = await ctx.runQuery(
				components.migrations.lib.getStatus,
				{ names: ["migrations:finishPullClocks"] },
				{ useStaleSnapshot: true },
			);
			if (finish?.state === "success") {
				await migrations.runOne(ctx, internal.migrations.finishPullClocks, {
					reset: true,
				});
				return null;
			}
		}
		await migrations.runSerially(ctx, series);
		return null;
	},
});
export const status = internalQuery({
	args: {},
	handler: async (ctx) => {
		const status = await migrations.getStatus(ctx, { migrations: series });
		// Done only once the background migration has read every history
		// handed to it: the deploy keeps waiting, then fails, until then.
		if (!(await leftToSettle(ctx))) return status;
		return status.map((row) =>
			row.name === "migrations:finishPullClocks" && row.state === "success"
				? { ...row, state: "inProgress" as const, isDone: false }
				: row,
		);
	},
});
