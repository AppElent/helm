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
import type { DataModel } from "./_generated/dataModel";
import { internalQuery } from "./_generated/server";
import { legacyBudget, settleClock, sourceRules } from "./lib/edits";

export const migrations = new Migrations<DataModel>(components.migrations);

/**
 * Folds the audit history of pulled rows from before `items.pullClock`
 * (APP-1326) into their clock: every pulled row with no clock, or whose
 * history is still being read (`legacyAfter`), with the same fold a sync or
 * an edit runs ({@link settleClock}). Only pulled rows: no other row is ever
 * read through the clock. A row whose history is longer than one
 * {@link legacyBudget} keeps what was read and goes on in the background
 * migration (`sync.migratePullClocks`), which reads the rest in further
 * calls. Retired by the APP-2148 follow-up that removes the legacy fold,
 * once every deployment's run shows it complete.
 */
export const backfillPullClocks = migrations.define({
	table: "items",
	// Each row reads its own budget of audit rows: four stay well within
	// 32,000 documents and 16 MiB per transaction, also at Convex's largest
	// row size.
	batchSize: 4,
	migrateOne: async (ctx, item) => {
		if (item.origin.type !== "pull") return;
		if (item.pullClock && item.pullClock.legacyAfter === undefined) return;
		const source = await ctx.db.get(item.origin.sourceId);
		const budget = legacyBudget();
		if (await settleClock(ctx, item, budget, true, sourceRules(source))) return;
		console.warn(
			`backfillPullClocks: ${item._id} has more history than one call reads; sync.migratePullClocks reads the rest.`,
		);
		await ctx.scheduler.runAfter(0, internal.sync.migratePullClocks, {
			owner: item.owner,
			itemIds: [item._id],
		});
	},
});

// The migrations each deploy runs, in order.
const series: MigrationFunctionReference[] = [
	internal.migrations.backfillPullClocks,
];
export const runAll = migrations.runner(series);
export const status = internalQuery({
	args: {},
	handler: (ctx) => migrations.getStatus(ctx, { migrations: series }),
});
