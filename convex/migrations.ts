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
import { components, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalQuery, type MutationCtx } from "./_generated/server";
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
 * calls; {@link checkPullClocks} keeps the series unfinished until it is
 * done. Retired by the APP-2148 follow-up that removes the legacy fold, once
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
 * Fails while a pulled row still needs the legacy fold, naming it, so the
 * deploy cannot show the series complete before the background migration
 * has read every long history {@link backfillPullClocks} handed it. It
 * first reads what is left itself, within one budget; a row with more left
 * fails the run, which goes on from that row the next time it runs.
 * Retired with {@link backfillPullClocks}.
 */
export const checkPullClocks = migrations.define({
	table: "items",
	batchSize: 2,
	migrateOne: async (ctx, item) => {
		if (!unsettled(item) || (await settle(ctx, item))) return;
		throw new Error(
			`checkPullClocks: ${item._id} still has history to read; sync.migratePullClocks is reading it. Run the deploy again once it is done.`,
		);
	},
});

// The migrations each deploy runs, in order.
const series: MigrationFunctionReference[] = [
	internal.migrations.backfillPullClocks,
	internal.migrations.checkPullClocks,
];
export const runAll = migrations.runner(series);
export const status = internalQuery({
	args: {},
	handler: (ctx) => migrations.getStatus(ctx, { migrations: series }),
});
