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
import type { Id } from "./_generated/dataModel";
import { internalQuery } from "./_generated/server";
import { recentAgents } from "./lib/agents";
import { audit } from "./lib/items";
import schema from "./schema";

export const migrations = new Migrations(components.migrations, { schema });

/**
 * The client ids the retired `HELM_CLEANUP_OPERATOR` named for a callback
 * (`<callback connection id>:<OAuth client id>` pairs). Only
 * `copyCleanupGrants` reads it; nothing at runtime does since APP-2232.
 * Retired with that migration.
 */
function legacyCleanupClients(connectionId: Id<"connections">): string[] {
	const prefix = `${connectionId}:`;
	return (process.env.HELM_CLEANUP_OPERATOR ?? "")
		.split(",")
		.map((grant: string) => grant.trim())
		.filter(
			(grant: string) =>
				grant.startsWith(prefix) && grant.length > prefix.length,
		)
		.map((grant: string) => grant.slice(prefix.length));
}

/**
 * Gives every callback its own cleanup list (APP-2232), so the deprecated
 * `HELM_CLEANUP_OPERATOR` no longer decides anywhere and can be removed. An
 * active callback whose list was never set gets what the variable grants it
 * now, under the names Verbindingen shows, so nobody gains or loses access;
 * a revoked callback grants nothing and gets an empty list. A list already
 * set, even an empty one, is left alone, so a switch turned off stays off.
 * Each copied grant is audited as `cleanup.migrate`. It stays in the series
 * through the APP-2232 narrow that removes the runtime fallback, and is
 * retired in a later APP-2232 change once that deploy shows it complete.
 */
export const copyCleanupGrants = migrations.define({
	table: "connections",
	// A callback with grants reads the owner's recent posts for their names
	// (up to 8 MiB, `recentAgents`); one a batch stays within 16 MiB.
	batchSize: 1,
	migrateOne: async (ctx, row) => {
		if (row.kind !== "callback" || row.cleanupAgents !== undefined) return;
		const clients =
			row.status === "active" ? legacyCleanupClients(row._id) : [];
		const names =
			clients.length > 0
				? new Map(
						(await recentAgents(ctx, row.owner)).map((a) => [
							a.clientId,
							a.name,
						]),
					)
				: new Map<string, string>();
		const cleanupAgents = Array.from(new Set(clients), (clientId) => ({
			clientId,
			name: names.get(clientId) ?? clientId,
		}));
		for (const { clientId } of cleanupAgents)
			await audit(ctx, {
				owner: row.owner,
				actor: "helm",
				action: "cleanup.migrate",
				detail: `${row._id}:${clientId}`,
			});
		return { cleanupAgents };
	},
});

const series: MigrationFunctionReference[] = [
	internal.migrations.copyCleanupGrants,
];

export const runAll = migrations.runner(series);

export const status = internalQuery({
	args: {},
	handler: (ctx) => migrations.getStatus(ctx, { migrations: series }),
});
