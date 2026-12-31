/**
 * The backfills each deploy runs, after `convex deploy` on production and on
 * shared dev: the `runAll` series, watched through `status`
 * (docs/standards/convex/migrations.md, the `Run migrations` step of
 * deploy-web.yml and convex-dev.yml). Each `migrateOne` changes nothing on a
 * row already done, so a second run finds nothing to do. Errors and logs name
 * ids, never user content. Each migration says what retires it.
 *
 * Empty now: the pull-clock backfill (APP-2148) and the cleanup-grant copy
 * (`copyCleanupGrants`, APP-2232) finished on every deployment and are
 * retired. With nothing listed the workflow step reads `status` and skips
 * `runAll`.
 */
import {
	type MigrationFunctionReference,
	Migrations,
} from "@convex-dev/migrations";
import { components } from "./_generated/api";
import { internalQuery } from "./_generated/server";
import schema from "./schema";

export const migrations = new Migrations(components.migrations, { schema });

const series: MigrationFunctionReference[] = [];

export const runAll = migrations.runner(series);

export const status = internalQuery({
	args: {},
	handler: (ctx) => migrations.getStatus(ctx, { migrations: series }),
});
