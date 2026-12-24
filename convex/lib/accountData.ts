import type { GenericTableInfo, Query } from "convex/server";
import type { Doc, TableNames } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * Account export and deletion (APP-1953, docs/standards/convex.md § Account
 * deletion and export): one entry per table, so a new table fails typecheck
 * until it says how both treat it.
 *
 * - `owned`: the caller's rows through an owner index. `clean` is what the
 *   export shows of a row: never a secret, cipher, token or auth subject.
 * - `excluded`: holds no account data; the reason says why.
 */
type Db = QueryCtx["db"];
type Row = Record<string, unknown>;

type Owned<T extends TableNames> = {
	owned: (db: Db, owner: string) => Query<GenericTableInfo>;
	clean: (row: Doc<T>) => Row;
};
type Excluded = { excluded: string };
type Treatment<T extends TableNames> = Owned<T> | Excluded;

/** The host of a URL, or nothing when it does not parse. */
function hostOf(url: string): string | undefined {
	try {
		return new URL(url).host;
	} catch {
		return undefined;
	}
}

/** Drops the given fields; the owner is never exported (it is the caller). */
function without<T extends TableNames>(...fields: string[]) {
	const drop = new Set(["owner", ...fields]);
	return (row: Doc<T>): Row =>
		Object.fromEntries(
			Object.entries(row).filter(([field]) => !drop.has(field)),
		);
}

/**
 * The registry, in deletion order: first what lets Helm reach outside
 * services (sources, connections and their secrets), so a sync or delivery
 * that runs during deletion finds nothing to use; the profile goes last.
 * Export walks the same order.
 */
export const ACCOUNT_TABLES = {
	sources: {
		owned: (db, owner) =>
			db.query("sources").withIndex("by_owner", (q) => q.eq("owner", owner)),
		clean: without("cursor", "lastRunAt"),
	},
	connections: {
		owned: (db, owner) =>
			db
				.query("connections")
				.withIndex("by_owner", (q) => q.eq("owner", owner)),
		clean: without("urlCipher", "secretCipher", "refreshCipher", "keyVersion"),
	},
	routes: {
		owned: (db, owner) =>
			db
				.query("routes")
				.withIndex("by_owner_order", (q) => q.eq("owner", owner)),
		clean: without(),
	},
	delegationRules: {
		owned: (db, owner) =>
			db
				.query("delegationRules")
				.withIndex("by_owner", (q) => q.eq("owner", owner)),
		clean: without(),
	},
	settings: {
		owned: (db, owner) =>
			db.query("settings").withIndex("by_owner", (q) => q.eq("owner", owner)),
		clean: without(),
	},
	devices: {
		owned: (db, owner) =>
			db.query("devices").withIndex("by_owner", (q) => q.eq("owner", owner)),
		clean: without(
			"installationId",
			"pushToken",
			"liveActivityToken",
			"publicKey",
		),
	},
	threadStarts: {
		owned: (db, owner) =>
			db
				.query("threadStarts")
				.withIndex("by_owner", (q) => q.eq("owner", owner)),
		clean: without("requestId"),
	},
	setupProposals: {
		owned: (db, owner) =>
			db
				.query("setupProposals")
				.withIndex("by_owner", (q) => q.eq("owner", owner)),
		// A proposed callback URL can carry a token: export only its host.
		clean: (row) => {
			const kept = without<"setupProposals">()(row);
			return {
				...kept,
				change: {
					...row.change,
					connections: row.change.connections.map(({ ref, name, url }) => ({
						ref,
						name,
						host: hostOf(url),
					})),
				},
			};
		},
	},
	deliveries: {
		owned: (db, owner) =>
			db
				.query("deliveries")
				.withIndex("by_owner_created", (q) => q.eq("owner", owner)),
		clean: without("claimId", "claimedUntil"),
	},
	notes: {
		owned: (db, owner) =>
			db.query("notes").withIndex("by_owner_at", (q) => q.eq("owner", owner)),
		clean: without(),
	},
	answers: {
		owned: (db, owner) =>
			db.query("answers").withIndex("by_owner_at", (q) => q.eq("owner", owner)),
		clean: without(),
	},
	ruleReviews: {
		owned: (db, owner) =>
			db
				.query("ruleReviews")
				.withIndex("by_owner", (q) => q.eq("owner", owner)),
		clean: without(),
	},
	openPosts: {
		owned: (db, owner) =>
			db.query("openPosts").withIndex("by_owner", (q) => q.eq("owner", owner)),
		clean: without(),
	},
	items: {
		owned: (db, owner) =>
			db
				.query("items")
				.withIndex("by_owner_updated", (q) => q.eq("owner", owner)),
		clean: (row) => {
			const { callback, ...rest } = without<"items">(
				"postHash",
				"pullClock",
			)(row);
			const kept = callback as Doc<"items">["callback"];
			// The callback URL stays encrypted: only its host and connection.
			return kept
				? {
						...rest,
						callback: { connectionId: kept.connectionId, host: kept.host },
					}
				: rest;
		},
	}, // After items: an edit answer in flight finds its row gone, never a
	// row whose edits document is.
	pullEdits: {
		owned: (db, owner) =>
			db.query("pullEdits").withIndex("by_owner", (q) => q.eq("owner", owner)),
		clean: without(),
	},

	usage: {
		owned: (db, owner) =>
			db.query("usage").withIndex("by_owner", (q) => q.eq("owner", owner)),
		clean: without(),
	},
	audit: {
		owned: (db, owner) =>
			db.query("audit").withIndex("by_owner_at", (q) => q.eq("owner", owner)),
		clean: without(),
	},
	profiles: {
		owned: (db, owner) =>
			db
				.query("profiles")
				.withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", owner)),
		clean: without("clerkUserId"),
	},
	accountDeletions: {
		excluded:
			"The deletion marker itself: written when deletion is done, removed by profiles.restart.",
	},
	jobFailureCursor: {
		excluded: "Job-failure bookkeeping (APP-1082): no owner, no user data.",
	},
	jobFailureWatch: {
		excluded: "Job-failure bookkeeping (APP-1082): no owner, no user data.",
	},
} satisfies { [T in TableNames]: Treatment<T> };

export type AccountTable = {
	[T in TableNames]: (typeof ACCOUNT_TABLES)[T] extends Excluded ? never : T;
}[TableNames];

/** The caller's tables, in deletion and export order. */
export const OWNED_TABLES = (
	Object.keys(ACCOUNT_TABLES) as TableNames[]
).filter((table): table is AccountTable => "owned" in ACCOUNT_TABLES[table]);

function treatment(table: AccountTable): Owned<AccountTable> {
	return ACCOUNT_TABLES[table] as unknown as Owned<AccountTable>;
}

export function ownedRows(db: Db, table: AccountTable, owner: string) {
	return treatment(table).owned(db, owner);
}

export function exportRow(table: AccountTable, row: Doc<AccountTable>): Row {
	return treatment(table).clean(row);
}
