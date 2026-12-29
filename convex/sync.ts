/**
 * The issue pull (APP-1096): every five minutes, each user's enabled
 * `issueQuery` sources run against their connection, and the matches become
 * `items` rows in Nieuw and Triaged. Internal only; `sources.ts` holds what
 * the app calls.
 *
 * One run per user, so the rules that span sources hold: one row per issue
 * (`dedupeKey` `{provider}:{issue id}`), Nieuw wins over Triaged when two
 * sources match, and an issue no source matches any more closes its row. A
 * source that fails keeps its rows and records `lastError`.
 */
import { MESSAGES } from "@helm/core/messages";
import { USER_LIMITS } from "@helm/core/model";
import { SOURCE_ERRORS, type SourceError } from "@helm/core/sources";
import { getConvexSize, type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "./_generated/server";
import { isDeleted, refuseIfDeleted } from "./lib/accountDeletion";
import { linearConfinement, teamAllowed } from "./lib/confine";
import {
	editedSince,
	editRule,
	keepNewerEdits,
	labelFields,
	readsEdits,
	rowHistory,
	stale,
	syncedClock,
} from "./lib/edits";
import { audit } from "./lib/items";
import {
	beginSyncRun,
	finishSyncRun,
	requestSync,
	SYNC_RUN_STALE_MS,
} from "./lib/limits";
import { ProviderError, type RateGate, searchIssues } from "./lib/linear";
import { pulledRow } from "./lib/pull";
import { queuePushes } from "./lib/push";
import { closePulled, nextVersion, openPulledItems } from "./lib/sources";
import { stampFor } from "./lib/stamps";
import { issuesToken } from "./lib/tokens";
import { itemIssueValidator, tierValidator } from "./lib/validators";

/** The stored secret of an owner's issues connection, for `lib/tokens.ts`. */
export const connectionSecret = internalQuery({
	args: { owner: v.string(), connectionId: v.id("connections") },
	handler: async (ctx, { owner, connectionId }) => {
		const row = await ctx.db.get(connectionId);
		if (!row || row.owner !== owner || row.kind !== "issues") return null;
		return {
			provider: row.provider,
			status: row.status,
			secretCipher: row.secretCipher,
			refreshCipher: row.refreshCipher,
			tokenExpiresAt: row.tokenExpiresAt,
		};
	},
});

/**
 * Stores a refreshed token pair, unless another run already stored a newer
 * one (the refresh token it used is no longer the stored one).
 */
export const storeToken = internalMutation({
	args: {
		connectionId: v.id("connections"),
		usedRefreshCipher: v.string(),
		secretCipher: v.string(),
		refreshCipher: v.string(),
		tokenExpiresAt: v.optional(v.number()),
	},
	returns: v.null(),
	handler: async (ctx, args) => {
		const row = await ctx.db.get(args.connectionId);
		if (!row || row.refreshCipher !== args.usedRefreshCipher) return null;
		await ctx.db.patch(row._id, {
			secretCipher: args.secretCipher,
			refreshCipher: args.refreshCipher,
			tokenExpiresAt: args.tokenExpiresAt,
			status: "active",
			lastError: undefined,
			updatedAt: Date.now(),
		});
		return null;
	},
});

/** The grant is gone: "Toegang ingetrokken" until the user connects again. */
export const markRevoked = internalMutation({
	args: {
		connectionId: v.id("connections"),
		/** The refresh token the caller was refused with, when it refreshed. */
		usedRefreshCipher: v.optional(v.string()),
	},
	returns: v.null(),
	handler: async (ctx, { connectionId, usedRefreshCipher }) => {
		const row = await ctx.db.get(connectionId);
		if (!row || row.status === "revoked") return null;
		// A concurrent run already refreshed: its new token stands.
		if (
			usedRefreshCipher !== undefined &&
			row.refreshCipher !== usedRefreshCipher
		)
			return null;
		await ctx.db.patch(row._id, {
			status: "revoked",
			lastError: "revoked",
			// A callback's revocation date is also later than the owner's other
			// callback changes, or an old T3-start undo could apply (APP-1563).
			updatedAt: await stampFor(ctx, row),
		});
		return null;
	},
});

class SourceSyncFailed extends Error {
	constructor(failures: string[]) {
		super(`Issue source sync failed: ${failures.join(", ")}`);
		this.name = "SourceSyncFailed";
	}
}

/** The cron: one run per user with an enabled source. */
export const tick = internalMutation({
	args: {},
	returns: v.number(),
	handler: async (ctx) => {
		const owners = new Set<string>();
		for await (const source of ctx.db
			.query("sources")
			.withIndex("by_enabled", (q) => q.eq("enabled", true)))
			owners.add(source.owner);
		for (const owner of owners) await requestSync(ctx, owner);
		return owners.size;
	},
});

/** The first back-off after a rate limit without a reset time. */
export const BACKOFF_BASE_MS = 10 * 60_000;
/** The longest doubled back-off: Linear's budget window is one hour. */
export const BACKOFF_MAX_MS = 60 * 60_000;
/** The longest wait Helm takes from Linear's headers, against a bad value. */
export const BACKOFF_HEADER_MAX_MS = 6 * 60 * 60_000;
const BACKOFF_MIN_MS = 60_000;

/**
 * How long a rate-limited connection waits (APP-1197): until Linear's
 * retry or reset time when it sent one, else double the last wait, from 10
 * minutes up to an hour.
 */
export function backoffDelay(
	now: number,
	retryAt: number | undefined,
	lastMs: number | undefined,
): number {
	if (retryAt !== undefined)
		return Math.min(
			BACKOFF_HEADER_MAX_MS,
			Math.max(BACKOFF_MIN_MS, retryAt - now),
		);
	const delay = lastMs ? lastMs * 2 : BACKOFF_BASE_MS;
	return Math.min(BACKOFF_MAX_MS, Math.max(BACKOFF_MIN_MS, delay));
}

/** Linear rate-limited the connection: runs skip it for a while. */
export const markRateLimited = internalMutation({
	args: {
		connectionId: v.id("connections"),
		retryAt: v.optional(v.number()),
	},
	returns: v.null(),
	handler: async (ctx, { connectionId, retryAt }) => {
		const row = await ctx.db.get(connectionId);
		if (row?.kind !== "issues") return null;
		const now = Date.now();
		const delay = backoffDelay(now, retryAt, row.backoffMs);
		// An overlapping run may already wait longer: the later time stands.
		if (row.backoffUntil !== undefined && row.backoffUntil >= now + delay)
			return null;
		await ctx.db.patch(row._id, {
			backoffUntil: now + delay,
			// Only a doubled wait sets the next one; Linear's own time does not.
			...(retryAt === undefined ? { backoffMs: delay } : {}),
		});
		return null;
	},
});

/**
 * A good run after a rate limit: the next back-off starts short again.
 * Only the back-off the run saw: one an overlapping run set since stays.
 */
export const clearBackoff = internalMutation({
	args: {
		connectionId: v.id("connections"),
		sawUntil: v.optional(v.number()),
	},
	returns: v.null(),
	handler: async (ctx, { connectionId, sawUntil }) => {
		const row = await ctx.db.get(connectionId);
		if (
			!row ||
			(row.backoffUntil === undefined && row.backoffMs === undefined) ||
			row.backoffUntil !== sawUntil
		)
			return null;
		await ctx.db.patch(row._id, {
			backoffUntil: undefined,
			backoffMs: undefined,
		});
		return null;
	},
});

/** The user's enabled sources, with what a run needs of each. */
export const enabledSources = internalQuery({
	args: { owner: v.string() },
	handler: async (ctx, { owner }) => {
		const sources = await ctx.db
			.query("sources")
			.withIndex("by_owner_enabled", (q) =>
				q.eq("owner", owner).eq("enabled", true),
			)
			.collect();
		const backoff = new Map<string, { until?: number; ms?: number }>();
		for (const source of sources)
			if (!backoff.has(source.connectionId)) {
				const connection = await ctx.db.get(source.connectionId);
				backoff.set(source.connectionId, {
					until: connection?.backoffUntil,
					ms: connection?.backoffMs,
				});
			}
		return sources.map((source) => ({
			/** Until when the connection waits after a rate limit. */
			backoffUntil: backoff.get(source.connectionId)?.until,
			/** Whether the connection was rate-limited since its last good run. */
			backedOff: backoff.get(source.connectionId)?.until !== undefined,
			id: source._id,
			connectionId: source.connectionId,
			kind: source.kind,
			section: source.section,
			filter: source.filter,
			unsure: source.unsure,
			fields: source.fields,
			version: source.updatedAt,
		}));
	},
});

const pulledRowValidator = v.object({
	externalId: v.string(),
	key: v.string(),
	url: v.string(),
	title: v.string(),
	app: v.optional(v.string()),
	tier: v.optional(tierValidator),
	uncertainty: v.optional(v.string()),
	issue: itemIssueValidator,
	sourceCreatedAt: v.number(),
	providerUpdatedAt: v.optional(v.number()),
	labelsCut: v.optional(v.boolean()),
});

const resultValidator = v.object({
	sourceId: v.id("sources"),
	provider: v.string(),
	/** Absent on success; a `SOURCE_ERRORS` code on failure. */
	error: v.optional(v.string()),
	total: v.optional(v.number()),
	rows: v.array(pulledRowValidator),
	/**
	 * With `error`: the source may not run for this user at all (the dev test
	 * identity's source outside its test team), so the rows it showed close
	 * instead of staying as a failing source's do.
	 */
	closeRows: v.optional(v.boolean()),
	/** The source's `updatedAt` the run read its rule at. */
	sourceVersion: v.optional(v.number()),
	/**
	 * With `error`: the run did not ask the provider (its connection waits
	 * after a rate limit), so it reports no new failure.
	 */
	skipped: v.optional(v.boolean()),
});
type Result = Infer<typeof resultValidator>;

function failure(error: unknown): SourceError {
	return error instanceof ProviderError ? error.failure : "unreachable";
}

/** Runs the user's enabled sources and applies the result. */
export const runOwner = internalAction({
	args: { owner: v.string() },
	returns: v.null(),
	handler: async (ctx, { owner }) => {
		// One run per owner at a time: a later one waits for this one.
		const startedAt = await ctx.runMutation(internal.sync.beginRun, { owner });
		if (startedAt === null) return null;
		try {
			await runSources(ctx, owner);
		} finally {
			await ctx.runMutation(internal.sync.finishRun, { owner, startedAt });
		}
		return null;
	},
});

/** Marks the owner's run as started (its start), or null when one still runs. */
export const beginRun = internalMutation({
	args: { owner: v.string() },
	returns: v.union(v.number(), v.null()),
	handler: async (ctx, { owner }) => await beginSyncRun(ctx, owner),
});

/** Marks the owner's run as done, and starts the one asked for meanwhile. */
export const finishRun = internalMutation({
	args: { owner: v.string(), startedAt: v.number() },
	returns: v.null(),
	handler: async (ctx, { owner, startedAt }) => {
		await finishSyncRun(ctx, owner, startedAt);
		return null;
	},
});

async function runSources(ctx: ActionCtx, owner: string): Promise<void> {
	const sources = await ctx.runQuery(internal.sync.enabledSources, {
		owner,
	});
	if (sources.length === 0) {
		await applyResults(ctx, { owner, results: [] });
		return;
	}
	const tokens = new Map<
		Id<"connections">,
		Promise<{ provider: string; token: string }>
	>();
	const tokenFor = (connectionId: Id<"connections">) => {
		let token = tokens.get(connectionId);
		if (!token) {
			token = issuesToken(ctx, owner, connectionId);
			// Read by every source of the connection; failures surface there.
			token.catch(() => undefined);
			tokens.set(connectionId, token);
		}
		return token;
	};
	const now = Date.now();
	// One gate per connection: after a rate limit, its other sources stop
	// calling Linear for the rest of this run (APP-1197).
	const gates = new Map<Id<"connections">, RateGate>();
	const gateFor = (connectionId: Id<"connections">) => {
		let gate = gates.get(connectionId);
		if (!gate) {
			gate = {};
			gates.set(connectionId, gate);
		}
		return gate;
	};
	// The dev test identity pulls only its test team (`lib/confine.ts`),
	// also from a source saved before the limit was set.
	const confinement = linearConfinement(owner);
	const results: Result[] = await Promise.all(
		sources.map(async (source): Promise<Result> => {
			let provider = "linear";
			if (!teamAllowed(confinement, source.filter.team))
				return {
					sourceId: source.id,
					provider,
					error: "invalidRule",
					rows: [],
					closeRows: true,
					sourceVersion: source.version,
				};
			// Still waiting after a rate limit: Linear is not asked, and the
			// rows already shown stay.
			if (source.backoffUntil !== undefined && source.backoffUntil > now)
				return {
					sourceId: source.id,
					provider,
					error: "rateLimited",
					rows: [],
					sourceVersion: source.version,
					skipped: true,
				};
			try {
				const connection = await tokenFor(source.connectionId);
				provider = connection.provider;
				if (source.kind !== "issueQuery" || provider !== "linear")
					return {
						sourceId: source.id,
						provider,
						error: "unsupported",
						rows: [],
					};
				const { issues, total } = await searchIssues(
					connection.token,
					source.filter,
					now,
					confinement?.teamId ?? undefined,
					gateFor(source.connectionId),
				);
				return {
					sourceId: source.id,
					provider,
					total,
					rows: issues.map((issue) => pulledRow(issue, source)),
					sourceVersion: source.version,
				};
			} catch (error) {
				return {
					sourceId: source.id,
					provider,
					error: failure(error),
					rows: [],
					sourceVersion: source.version,
				};
			}
		}),
	);
	const revoked = new Set(
		sources
			.filter((_, i) => results[i]?.error === "revoked")
			.map((source) => source.connectionId),
	);
	for (const connectionId of revoked)
		await ctx.runMutation(internal.sync.markRevoked, { connectionId });
	for (const [connectionId, gate] of gates)
		if (gate.limited)
			await ctx.runMutation(internal.sync.markRateLimited, {
				connectionId,
				retryAt: gate.limited.retryAt,
			});
	// The first good run after a rate limit clears the back-off.
	const recovered = new Map(
		sources
			.filter(
				(source, i) =>
					source.backedOff &&
					!results[i]?.error &&
					!gates.get(source.connectionId)?.limited,
			)
			.map((source) => [source.connectionId, source.backoffUntil]),
	);
	for (const [connectionId, sawUntil] of recovered)
		await ctx.runMutation(internal.sync.clearBackoff, {
			connectionId,
			sawUntil,
		});
	const { newFailures } = await applyResults(ctx, {
		owner,
		results,
		startedAt: now,
	});
	// The rows and lastError are saved; failing the job reports it to
	// Sentry through the incident inbox's forwarder, once per source when
	// it starts failing, not every 5 minutes.
	if (newFailures.length) throw new SourceSyncFailed(newFailures);
}

const SECTION_RANK: Record<string, number> = { new: 0, triaged: 1 };

type Wanted = {
	source: Doc<"sources">;
	provider: string;
	row: Result["rows"][number];
};

/** The row fields a Triaged edit sets. */
const EDITABLE = ["app", "appKey", "tier", "issue"] as const;

function sameRow(item: Doc<"items">, wanted: Wanted): boolean {
	const ref = item.refs[0];
	return (
		item.origin.type === "pull" &&
		item.origin.sourceId === wanted.source._id &&
		item.section === wanted.source.section &&
		item.title === wanted.row.title &&
		item.app === wanted.row.app &&
		item.tier === wanted.row.tier &&
		item.uncertainty === wanted.row.uncertainty &&
		item.sourceCreatedAt === wanted.row.sourceCreatedAt &&
		ref?.externalId === wanted.row.key &&
		ref?.url === wanted.row.url &&
		JSON.stringify(item.issue ?? {}) === JSON.stringify(wanted.row.issue)
	);
}

/** A row a part of a run left for the next (APP-2125). */
const laterRowValidator = v.object({
	sourceId: v.id("sources"),
	provider: v.string(),
	row: pulledRowValidator,
});
type LaterRow = Infer<typeof laterRowValidator>;

/** What a notification needs of a row the run opened (APP-2016). */
const openedValidator = v.object({
	itemId: v.id("items"),
	section: v.union(v.literal("new"), v.literal("triaged")),
	title: v.string(),
	unsure: v.boolean(),
});
type OpenedRow = Infer<typeof openedValidator>;

/**
 * What every part of one run shares: when it started, the sources it read
 * and at which version, and the sources that failed.
 */
const runValidator = v.object({
	/** When the run read its sources; absent applies the run as it is. */
	startedAt: v.optional(v.number()),
	/** Orders the run against others: `startedAt`, else when it applied. */
	runAt: v.number(),
	/** Every enabled source's `updatedAt` when the run applied. */
	versions: v.array(
		v.object({ sourceId: v.id("sources"), version: v.number() }),
	),
	failed: v.array(v.id("sources")),
});
type RunParts = Infer<typeof runValidator>;

const laterArgs = v.object({
	owner: v.string(),
	run: runValidator,
	rows: v.array(laterRowValidator),
	opened: v.array(openedValidator),
	// Only direct continuations with opened items carry a recovery job.
	recovery: v.optional(v.id("_scheduled_functions")),
	// Only a part that ran out of room for closes carries these versions.
	close: v.optional(
		v.array(v.object({ id: v.id("items"), version: v.number() })),
	),
});
type LaterArgs = Infer<typeof laterArgs>;

/**
 * A direct mutation can carry the full snapshot (16 MiB). Keep one chain
 * until the remaining work fits in a scheduled call (4 MiB), so there is
 * only one last part to notify the owner (APP-2284).
 */
export async function applyResults(
	ctx: ActionCtx,
	args: { owner: string; results: Result[]; startedAt?: number },
) {
	const { next, ...first } = await ctx.runMutation(internal.sync.apply, args);
	let remaining = next ?? null;
	while (remaining)
		remaining = await ctx.runMutation(internal.sync.applyLater, remaining);
	return first;
}

/**
 * Applies one run: upserts a row per matching issue, moves rows between
 * sections, closes rows nothing matches, and records each source's result.
 */
export const apply = internalMutation({
	args: {
		owner: v.string(),
		results: v.array(resultValidator),
		/** When the run read its sources; absent applies the run as it is. */
		startedAt: v.optional(v.number()),
	},
	returns: v.object({
		next: v.optional(laterArgs),
		inserted: v.number(),
		updated: v.number(),
		closed: v.number(),
		/** Sources that started failing this run, other than a lost grant. */
		newFailures: v.array(v.string()),
	}),
	handler: async (ctx, { owner, results, startedAt }) => {
		const now = Date.now();
		const sources = new Map<string, Doc<"sources">>();
		for (const source of await ctx.db
			.query("sources")
			.withIndex("by_owner", (q) => q.eq("owner", owner))
			.collect())
			sources.set(source._id, source);
		// Runs can overlap. One that started before the last run applied, or
		// read a rule a source has changed since, would show older state: the
		// newer run (or the one the change started) stands, also when all its
		// sources failed: its errors stay (APP-1326).
		const lastRun = Math.max(
			0,
			...[...sources.values()].map(
				(source) => source.lastRunAt ?? source.lastSyncAt ?? 0,
			),
		);
		const superseded =
			(startedAt !== undefined && startedAt < lastRun) ||
			results.some((result) => {
				const source = sources.get(result.sourceId);
				return (
					source !== undefined &&
					result.sourceVersion !== undefined &&
					result.sourceVersion !== source.updatedAt
				);
			});
		if (superseded)
			return { inserted: 0, updated: 0, closed: 0, newFailures: [] };
		const failed = new Set<string>();
		const newFailures: string[] = [];
		const ran = new Set<string>();
		const wanted = new Map<string, Wanted>();
		// Creation order decides between two sources of the same section.
		const ordered = results
			.map((result) => ({ result, source: sources.get(result.sourceId) }))
			.filter(
				(entry): entry is { result: Result; source: Doc<"sources"> } =>
					entry.source?.enabled === true,
			)
			.sort((a, b) => a.source.createdAt - b.source.createdAt);
		for (const { result, source } of ordered) {
			ran.add(source._id);
			if (result.error) {
				// A source that may not run closes its rows (below); one that
				// failed keeps them.
				if (!result.closeRows) failed.add(source._id);
				const error = (SOURCE_ERRORS as readonly string[]).includes(
					result.error,
				)
					? result.error
					: "unreachable";
				if (
					source.lastError === undefined &&
					error !== "revoked" &&
					!result.closeRows &&
					!result.skipped
				)
					newFailures.push(error);
				await ctx.db.patch(source._id, {
					lastError: error,
					// The good sync stays the last good one; the run still counts.
					lastRunAt: startedAt ?? now,
				});
				continue;
			}
			const unsure = result.rows.filter((row) => row.uncertainty).length;
			await ctx.db.patch(source._id, {
				// The run's start orders it against overlapping runs.
				lastSyncAt: startedAt ?? now,
				lastRunAt: startedAt ?? now,
				lastError: undefined,
				lastCount: result.total ?? result.rows.length,
				lastUnsureCount: source.section === "triaged" ? unsure : 0,
			});
			for (const row of result.rows) {
				const key = `${result.provider}:${row.externalId}`;
				const current = wanted.get(key);
				if (
					!current ||
					(SECTION_RANK[source.section] ?? 9) <
						(SECTION_RANK[current.source.section] ?? 9)
				)
					wanted.set(key, { source, provider: result.provider, row });
			}
		}

		let closed = 0;
		const open = await openPulledItems(ctx, owner);
		// Closing patches the whole row. Leave the remainder to a fresh
		// transaction before a run of long details exhausts the read budget.
		const close: NonNullable<LaterArgs["close"]> = [];
		for (const item of open) {
			if (item.origin.type !== "pull" || wanted.has(item.dedupeKey)) continue;
			// A failed source keeps the rows already shown.
			if (failed.has(item.origin.sourceId)) continue;
			// A source this run did not cover but that still runs keeps its rows.
			const source = sources.get(item.origin.sourceId);
			if (source?.enabled && !ran.has(source._id)) continue;
			// An edit after the run read Linear may have made it match again.
			if (startedAt !== undefined && editedSince(item, startedAt)) continue;
			if (close.length || !(await room(ctx, CLOSE_RESERVE))) {
				close.push({ id: item._id, version: item.updatedAt });
				continue;
			}
			await closePulled(ctx, item);
			closed++;
		}
		const run = await startApplying(ctx, {
			owner,
			now,
			parts: {
				startedAt,
				runAt: startedAt ?? now,
				versions: [...sources.values()]
					.filter((source) => source.enabled)
					.map((source) => ({
						sourceId: source._id,
						version: source.updatedAt,
					})),
				failed: [...failed] as Id<"sources">[],
			},
			byKey: new Map(open.map((item) => [item.dedupeKey, item])),
		});
		for (const [dedupeKey, want] of wanted)
			await applyRow(ctx, run, dedupeKey, want);
		const next = await finishApplying(ctx, run, [], close);
		return {
			next: next ?? undefined,
			inserted: run.inserted,
			updated: run.updated,
			closed,
			newFailures,
		};
	},
});

// A close patches one already read row. A match also needs room for
// edits and notifications. Keep scheduled calls below Convex's 4 MiB cap.
const CLOSE_RESERVE = 1024 * 1024;
const ROW_RESERVE = 2 * CLOSE_RESERVE;
const LATER_ARGS_BYTES = 3 * 1024 * 1024;

/** Whether this transaction can still take on a row and its edits (APP-2125). */
async function room(ctx: MutationCtx, reserve = ROW_RESERVE) {
	const { bytesRead, bytesWritten, documentsRead } =
		await ctx.meta.getTransactionMetrics();
	return (
		bytesRead.remaining > reserve &&
		bytesWritten.remaining > reserve &&
		documentsRead.remaining > 1_000
	);
}

/**
 * One transaction's state while it applies a run's rows: what it did, and
 * the rows it leaves for a next part.
 */
type Applying = {
	owner: string;
	now: number;
	parts: RunParts;
	startedAt?: number;
	/** Sources that failed this run: their rows stay as they show. */
	failed: ReadonlySet<string>;
	/** Open pulled rows already read, by `dedupeKey`. */
	byKey: Map<string, Doc<"items">>;
	/** The label of a new row's one option, in the owner's language. */
	confirm: string;
	inserted: number;
	updated: number;
	/** New and reopened rows a notification may be due for (APP-2016). */
	opened: Doc<"items">[];
	/** Rows that did not fit: the next part applies them. */
	later: LaterRow[];
	/** Out of room: every row left goes to the next part. */
	full: boolean;
};

async function startApplying(
	ctx: MutationCtx,
	run: Pick<Applying, "owner" | "now" | "parts" | "byKey">,
): Promise<Applying> {
	const profile = await ctx.db
		.query("profiles")
		.withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", run.owner))
		.unique();
	return {
		...run,
		startedAt: run.parts.startedAt,
		failed: new Set(run.parts.failed),
		confirm: MESSAGES[profile?.locale ?? "nl"].row.looksRight,
		inserted: 0,
		updated: 0,
		opened: [],
		later: [],
		full: false,
	};
}

/** Leaves this row and every row after it to the next part. */
function leaveRest(run: Applying, want: Wanted) {
	run.full = true;
	run.later.push({
		sourceId: want.source._id,
		provider: want.provider,
		row: want.row,
	});
}

/** Carry opened rows forward until the last part queues one summary. */
async function finishApplying(
	ctx: MutationCtx,
	run: Applying,
	carried: OpenedRow[],
	close: LaterArgs["close"],
): Promise<LaterArgs | null> {
	const opened = [
		...carried,
		...run.opened
			.filter((item) => item.status === "open")
			.map(
				(item): OpenedRow => ({
					itemId: item._id,
					section: item.section as OpenedRow["section"],
					title: item.title,
					unsure: Boolean(item.uncertainty),
				}),
			),
	];
	if (!run.later.length && !close?.length) {
		await notify(ctx, run.owner, opened);
		return null;
	}
	const next = {
		owner: run.owner,
		run: run.parts,
		rows: run.later,
		opened,
		close: close?.length ? close : undefined,
	};
	// A scheduled part always fits again. Each processed row disappears
	// or becomes a smaller notification entry, and closes only disappear.
	if (getConvexSize(next) <= LATER_ARGS_BYTES) {
		await ctx.scheduler.runAfter(0, internal.sync.applyLater, next);
		return null;
	}
	if (!opened.length) return next;
	// If the action stops here, these rows are already open. Schedule their
	// summary now. The next part cancels it in the same transaction as its writes.
	const recovery = await ctx.scheduler.runAfter(
		SYNC_RUN_STALE_MS,
		internal.sync.notifyInterrupted,
		{ owner: run.owner, opened },
	);
	return { ...next, recovery };
}

/** The next periodic sync picks up unfinished rows, but won't reopen these. */
export const notifyInterrupted = internalMutation({
	args: { owner: v.string(), opened: v.array(openedValidator) },
	returns: v.null(),
	handler: async (ctx, { owner, opened }) => {
		if (!(await isDeleted(ctx, owner))) await notify(ctx, owner, opened);
		return null;
	},
});

/** Queues the notifications for the rows a run opened (APP-2016). */
async function notify(ctx: MutationCtx, owner: string, opened: OpenedRow[]) {
	await queuePushes(
		ctx,
		opened.map((row) => ({
			_id: row.itemId,
			owner,
			section: row.section,
			title: row.title,
			// Only whether it is unsure decides a notification.
			uncertainty: row.unsure ? "unsure" : undefined,
			status: "open" as const,
		})),
	);
}

/**
 * The next part of a run: the rows one transaction had no room for, from
 * the same snapshot and with the same start, so each ends as if the run had
 * applied them at once. It reads only its own rows.
 * A newer run or a change to the enabled sources supersedes this work.
 * Account deletion stops it too.
 */
export const applyLater = internalMutation({
	args: laterArgs,
	returns: v.union(laterArgs, v.null()),
	handler: async (
		ctx,
		{ owner, run: parts, rows, opened, close = [], recovery },
	) => {
		if (recovery) {
			const job = await ctx.db.system.get(recovery);
			if (job?.state.kind !== "pending") return null;
			await ctx.scheduler.cancel(recovery);
		}
		if (await isDeleted(ctx, owner)) return null;
		const sources = new Map<string, Doc<"sources">>();
		for (const source of await ctx.db
			.query("sources")
			.withIndex("by_owner", (q) => q.eq("owner", owner))
			.collect())
			sources.set(source._id, source);
		const lastRun = Math.max(
			0,
			...[...sources.values()].map(
				(source) => source.lastRunAt ?? source.lastSyncAt ?? 0,
			),
		);
		const versions = new Map(
			parts.versions.map((entry) => [entry.sourceId as string, entry.version]),
		);
		const enabled = [...sources.values()].filter((source) => source.enabled);
		const superseded =
			parts.runAt < lastRun ||
			enabled.length !== versions.size ||
			enabled.some((source) => versions.get(source._id) !== source.updatedAt);
		// What the run already opened is still notified.
		if (superseded) {
			await notify(ctx, owner, opened);
			return null;
		}
		const run = await startApplying(ctx, {
			owner,
			now: Date.now(),
			parts,
			byKey: new Map(),
		});
		// Never close a row that was edited or reopened while this part waited.
		let processed = 0;
		for (const { id, version } of close) {
			if (!(await room(ctx))) break;
			const item = await ctx.db.get(id);
			if (
				item?.owner === owner &&
				item.origin.type === "pull" &&
				item.status === "open" &&
				item.updatedAt === version &&
				(parts.startedAt === undefined || !editedSince(item, parts.startedAt))
			)
				await closePulled(ctx, item);
			processed++;
		}
		for (const { sourceId, provider, row } of rows) {
			const source = sources.get(sourceId);
			if (!source) continue;
			await applyRow(ctx, run, `${provider}:${row.externalId}`, {
				source,
				provider,
				row,
			});
		}
		return finishApplying(ctx, run, opened, close.slice(processed));
	},
});

/**
 * Applies one wanted row: inserts it, updates or moves an open row, or
 * reopens a closed one. A row this transaction has no room for waits for
 * the next part, as it shows.
 */
async function applyRow(
	ctx: MutationCtx,
	run: Applying,
	dedupeKey: string,
	want: Wanted,
): Promise<void> {
	if (run.full || !(await room(ctx))) return leaveRest(run, want);
	const { source, row, provider } = want;
	const fields = {
		origin: {
			type: "pull" as const,
			sourceId: source._id,
			externalId: row.externalId,
		},
		section: source.section,
		title: row.title,
		app: row.app,
		appKey: row.app?.trim().toLowerCase() || undefined,
		tier: row.tier,
		uncertainty: row.uncertainty,
		refs: [
			{
				kind: "issue" as const,
				provider,
				externalId: row.key,
				url: row.url,
			},
		],
		issue: row.issue,
		sourceCreatedAt: row.sourceCreatedAt,
	};
	const existing =
		run.byKey.get(dedupeKey) ??
		(await ctx.db
			.query("items")
			.withIndex("by_owner_dedupeKey", (q) =>
				q.eq("owner", run.owner).eq("dedupeKey", dedupeKey),
			)
			.unique());
	if (!existing) {
		await refuseIfDeleted(ctx, run.owner);
		const id = await ctx.db.insert("items", {
			owner: run.owner,
			...fields,
			kind: "triage",
			options: [{ label: run.confirm }],
			recommended: 0,
			links: [],
			blocksWork: false,
			dedupeKey,
			postHash: "pull",
			status: "open",
			// The first read is in the row's order: an older one changes
			// nothing (APP-1326).
			pullClock:
				row.providerUpdatedAt === undefined
					? {}
					: { syncedAt: row.providerUpdatedAt },
			createdAt: run.now,
			updatedAt: run.now,
		});
		await audit(ctx, {
			owner: run.owner,
			actor: "helm",
			action: "posted",
			itemId: id,
		});
		const item = await ctx.db.get(id);
		if (item) run.opened.push(item);
		run.inserted++;
		return;
	}
	// Only pulled rows are the sync's to change.
	if (existing.origin.type !== "pull") return;
	if (existing.status === "open") {
		// A failing source's rows stay as shown, also when another
		// source now matches the issue.
		if (!sameRow(existing, want) && run.failed.has(existing.origin.sourceId))
			return;
		const cut = row.labelsCut ? labelFields(source.fields) : undefined;
		// Its edits wait for the next part when they do not fit (APP-2125).
		if (
			readsEdits(existing, row.providerUpdatedAt, run.startedAt, cut) &&
			!(await room(ctx))
		)
			return leaveRest(run, want);
		const history = await rowHistory(
			ctx,
			existing,
			(field) => editRule(source._id, source.fields, field),
			row.providerUpdatedAt,
			run.startedAt,
			cut,
		);
		// A snapshot older than one the row already shows changes nothing.
		if (stale(history, row.providerUpdatedAt)) {
			return;
		}
		// A run that started before an edit of the row does not move it
		// to another source or section: the edit may change which
		// source matches.
		if (
			(existing.origin.sourceId !== source._id ||
				existing.section !== source.section) &&
			run.startedAt !== undefined &&
			history.editedAt !== undefined &&
			history.editedAt >= run.startedAt
		) {
			return;
		}
		// Also a read that changes nothing outdates an older edit; the
		// clock goes in the row's one write.
		const pullClock = syncedClock(history, row.providerUpdatedAt);
		const withClock = pullClock ? { pullClock } : {};
		// An edit Linear took after this snapshot keeps its value; one
		// stamped alike only while the snapshot may predate it or miss
		// its label.
		const kept = keepNewerEdits(
			fields,
			history.edits,
			row.providerUpdatedAt,
			run.startedAt,
			cut,
		);
		const unchanged =
			(sameRow(existing, want) &&
				EDITABLE.every(
					(key) =>
						JSON.stringify(kept[key] ?? null) ===
						JSON.stringify(fields[key] ?? null),
				)) ||
			(Object.keys(kept) as (keyof typeof kept)[]).every(
				(key) =>
					JSON.stringify(kept[key] ?? null) ===
					JSON.stringify(existing[key] ?? null),
			);
		if (unchanged) {
			if (pullClock) await ctx.db.patch(existing._id, withClock);
			return;
		}
		await ctx.db.patch(existing._id, {
			...kept,
			...withClock,
			updatedAt: nextVersion(existing),
		});
		run.updated++;
		return;
	}
	// A row the sync closed opens again. An answered one stays answered
	// unless the issue now belongs in another section: an answer in
	// Nieuw that labels the issue triaged moves it to Triaged. Its
	// deliveries already reached Linear (that is why it moved); the
	// earlier answer stops counting.
	const moved = existing.section !== source.section;
	const reopen =
		(existing.status === "resolved" &&
			(existing.outcome?.type === "obsolete" || moved)) ||
		(existing.status === "answered" && moved);
	if (!reopen) return;
	const cut = row.labelsCut ? labelFields(source.fields) : undefined;
	// Its edits wait for the next part when they do not fit (APP-2125).
	if (
		readsEdits(existing, row.providerUpdatedAt, run.startedAt, cut) &&
		!(await room(ctx))
	)
		return leaveRest(run, want);
	const history = await rowHistory(
		ctx,
		existing,
		(field) => editRule(source._id, source.fields, field),
		row.providerUpdatedAt,
		run.startedAt,
		cut,
	);
	// A snapshot read before a newer sync or an edit does not reopen
	// the row: the edit may be why it stopped matching.
	const readAt = row.providerUpdatedAt;
	if (
		stale(history, readAt) ||
		(readAt !== undefined &&
			[...history.edits.values()].some((e) => e.linearAt > readAt))
	) {
		return;
	}
	const answers = await ctx.db
		.query("answers")
		.withIndex("by_item", (q) => q.eq("itemId", existing._id))
		.collect();
	// Each answer can send deliveries: a row answered
	// `answersPerItem` times stays closed (APP-1961), as a manual
	// reopen would be refused.
	if (answers.length >= USER_LIMITS.answersPerItem) {
		return;
	}
	const current = answers.filter((a) => a.supersededAt === undefined);
	// An answer still on its way to Linear (or that did not arrive)
	// keeps its row until its deliveries settle: "Opnieuw versturen"
	// or "Item heropenen" gets it moving (designs/sources).
	let unsettled = false;
	for (const answer of current)
		for (const delivery of await ctx.db
			.query("deliveries")
			.withIndex("by_answer", (q) => q.eq("answerId", answer._id))
			.collect())
			if (delivery.state !== "done") unsettled = true;
	if (unsettled) {
		return;
	}
	for (const answer of current)
		await ctx.db.patch(answer._id, {
			supersededAt: run.now,
			waiting: false,
		});
	if (current.length)
		await audit(ctx, {
			owner: run.owner,
			actor: "helm",
			action: "reopened",
			itemId: existing._id,
		});
	const pullClock = syncedClock(history, readAt);
	const reopened = {
		// An edit stamped like this read keeps its value, as on an
		// open row.
		...keepNewerEdits(
			fields,
			history.edits,
			row.providerUpdatedAt,
			run.startedAt,
			cut,
		),
		status: "open" as const,
		answeredAt: undefined,
		closedAt: undefined,
		outcome: undefined,
		...(pullClock ? { pullClock } : {}),
		updatedAt: nextVersion(existing),
	};
	// One write per row: a full account's reopen stays within
	// Convex's read limits.
	await ctx.db.patch(existing._id, reopened);
	run.opened.push({ ...existing, ...reopened });
	run.updated++;
}
