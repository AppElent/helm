import { USER_LIMITS } from "@helm/core/model";
import { SOURCE_MAX_ENABLED, SOURCE_MAX_TOTAL } from "@helm/core/sources";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { isDeleted, refuseIfDeleted } from "./accountDeletion";
import { appError } from "./errors";

const HOUR_MS = 60 * 60 * 1000;

/** The owner's counters row (`usage`), if Helm has written one. */
async function usageOf(
	ctx: Pick<QueryCtx, "db">,
	owner: string,
): Promise<Doc<"usage"> | null> {
	return await ctx.db
		.query("usage")
		.withIndex("by_owner", (q) => q.eq("owner", owner))
		.unique();
}

/** Writes `fields` to the owner's counters row, creating it on first use. */
async function writeUsage(
	ctx: MutationCtx,
	owner: string,
	row: Doc<"usage"> | null,
	fields: Partial<Omit<Doc<"usage">, "_id" | "_creationTime" | "owner">>,
) {
	if (row) await ctx.db.patch(row._id, fields);
	else {
		await refuseIfDeleted(ctx, owner);
		await ctx.db.insert("usage", { owner, ...fields });
	}
}

/**
 * Admits one new posted item, or refuses it at a per-account limit
 * (`USER_LIMITS`): too many open posted items (`openItemsLimit`) or too many
 * posts this hour (`postRateLimit`). Call it after the dedupeKey lookup, so
 * a retry of an earlier post still returns that item, and only when the post
 * goes ahead: it counts the post. Then call `openedPost` with the new item.
 *
 * It reads the small `openPosts` markers and the `usage` row, never whole
 * items, so a post at the cap fails with `openItemsLimit` whatever the size
 * of the open items (APP-1961).
 */
export async function admitPost(ctx: MutationCtx, owner: string) {
	await assertOpenPostedBelowCap(ctx, owner);
	const now = Date.now();
	const usage = await usageOf(ctx, owner);
	// The exact rolling hour: the times of the last posts, at most
	// `postsPerHour` numbers, so the row stays small.
	const recent = (usage?.recentPosts ?? []).filter((at) => now - at < HOUR_MS);
	if (recent.length >= USER_LIMITS.postsPerHour)
		throw appError("postRateLimit");
	await writeUsage(ctx, owner, usage, { recentPosts: [...recent, now] });
}

/**
 * Refuses to reopen an item that was answered `USER_LIMITS.answersPerItem` times already (`reopenLimit`):
 * every answer can send a signed callback, so reopen and answer in a loop
 * must end. A posted item is also refused when the owner already has
 * `USER_LIMITS.openPosted` open posted items (`openItemsLimit`). A reopen is
 * not a new post, so the hourly count does not apply.
 *
 * A reversal passes `replacing`: the answer it takes back no longer counts,
 * so an item's tenth answer, given on the user's behalf, can still be
 * reversed (APP-2120). That allows one answer past the cap, never more: the
 * user's own answer cannot be reversed, and a later answer on their behalf
 * is refused once eleven exist.
 */
export async function assertCanReopen(
	ctx: QueryCtx,
	owner: string,
	itemId: Id<"items">,
	posted: boolean,
	replacing = false,
) {
	const cap = USER_LIMITS.answersPerItem + (replacing ? 1 : 0);
	const answers = await ctx.db
		.query("answers")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.take(cap);
	if (answers.length >= cap) throw appError("reopenLimit");
	if (posted) await assertOpenPostedBelowCap(ctx, owner);
}

async function assertOpenPostedBelowCap(ctx: QueryCtx, owner: string) {
	const open = await ctx.db
		.query("openPosts")
		.withIndex("by_owner", (q) => q.eq("owner", owner))
		.take(USER_LIMITS.openPosted);
	if (open.length >= USER_LIMITS.openPosted) throw appError("openItemsLimit");
}

/** Whether an item was posted by an agent or the app (not pulled by a source). */
export function isPosted(item: Pick<Doc<"items">, "origin">): boolean {
	return item.origin.type === "mcp" || item.origin.type === "app";
}

/**
 * Counts a posted item as open: call it in the mutation that inserts or
 * reopens one. Safe to repeat.
 */
export async function openedPost(
	ctx: MutationCtx,
	item: Pick<Doc<"items">, "_id" | "owner" | "origin">,
) {
	if (!isPosted(item)) return;
	const marker = await markerOf(ctx, item._id);
	if (!marker)
		await ctx.db.insert("openPosts", { owner: item.owner, itemId: item._id });
}

/**
 * Stops counting an item as open: call it in every mutation that answers,
 * resolves or withdraws an open item. Safe for any item: one without a
 * marker (pulled, or open since before APP-1961) changes nothing.
 */
export async function closedPost(ctx: MutationCtx, itemId: Id<"items">) {
	const marker = await markerOf(ctx, itemId);
	if (marker) await ctx.db.delete(marker._id);
}

async function markerOf(ctx: Pick<QueryCtx, "db">, itemId: Id<"items">) {
	return await ctx.db
		.query("openPosts")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.unique();
}

/**
 * Refuses to create or enable one more source than `SOURCE_MAX_ENABLED`
 * (`sourcesLimit`). `except` is the source being saved, which may already be
 * one of the enabled ones.
 */
export async function assertCanEnableSource(
	ctx: QueryCtx,
	owner: string,
	except?: Id<"sources">,
) {
	const enabled = await ctx.db
		.query("sources")
		.withIndex("by_owner_enabled", (q) =>
			q.eq("owner", owner).eq("enabled", true),
		)
		.take(SOURCE_MAX_ENABLED + 1);
	const others = enabled.filter((row) => row._id !== except);
	if (others.length >= SOURCE_MAX_ENABLED) throw appError("sourcesLimit");
}

/** Refuses a new source past `SOURCE_MAX_TOTAL`, on or off (`sourcesTotalLimit`). */
export async function assertCanAddSource(ctx: QueryCtx, owner: string) {
	const rows = await ctx.db
		.query("sources")
		.withIndex("by_owner", (q) => q.eq("owner", owner))
		.take(SOURCE_MAX_TOTAL);
	if (rows.length >= SOURCE_MAX_TOTAL) throw appError("sourcesTotalLimit");
}

/** Refuses a new callback connection past `USER_LIMITS.callbacks` (`callbacksLimit`). */
export async function assertCanAddCallback(ctx: QueryCtx, owner: string) {
	const rows = await ctx.db
		.query("connections")
		.withIndex("by_owner_kind", (q) =>
			q.eq("owner", owner).eq("kind", "callback"),
		)
		.take(USER_LIMITS.callbacks);
	if (rows.length >= USER_LIMITS.callbacks) throw appError("callbacksLimit");
}

/**
 * Refuses `adding` more routes when the owner has `existing` already and the
 * sum passes `USER_LIMITS.routes` (`routesLimit`). The callers have read the
 * routes already, so this reads nothing again.
 */
export function assertRoutesFit(existing: number, adding = 1) {
	if (adding > 0 && existing + adding > USER_LIMITS.routes)
		throw appError("routesLimit");
}

/** Refuses a new delegation rule past `USER_LIMITS.rules` (`rulesLimit`). */
export async function assertCanAddRule(ctx: QueryCtx, owner: string) {
	const rows = await ctx.db
		.query("delegationRules")
		.withIndex("by_owner", (q) => q.eq("owner", owner))
		.take(USER_LIMITS.rules);
	if (rows.length >= USER_LIMITS.rules) throw appError("rulesLimit");
}

/**
 * Makes room for one more device at `USER_LIMITS.devices`: removes the
 * devices seen longest ago. A reinstall gets a new installation id, so
 * refusing would leave a phone without push; the oldest is the one gone.
 */
export async function makeRoomForDevice(ctx: MutationCtx, owner: string) {
	// Every device, so an account already past the cap gets back to it.
	const rows = await ctx.db
		.query("devices")
		.withIndex("by_owner", (q) => q.eq("owner", owner))
		.collect();
	if (rows.length < USER_LIMITS.devices) return;
	const oldest = rows
		.sort((a, b) => a.lastSeenAt - b.lastSeenAt)
		.slice(0, rows.length - USER_LIMITS.devices + 1);
	for (const row of oldest) await ctx.db.delete(row._id);
}

/** A run marked as going for longer than this has died; another may start. */
const SYNC_RUN_STALE_MS = 10 * 60_000;

function running(usage: Doc<"usage"> | null, now: number): boolean {
	const since = usage?.syncRunningSince;
	return since !== undefined && now - since < SYNC_RUN_STALE_MS;
}

/**
 * Asks for a sync run of the owner's sources: every caller, the cron
 * included, goes through here. At most one run starts per
 * `USER_LIMITS.syncCooldownMs`, and one at a time. A request inside the
 * cool-down schedules one run at its end; a request while that run waits
 * adds nothing; a request while a run goes starts one more when it ends
 * (`finishSyncRun`), so a change saved meanwhile is still pulled. A client
 * in a loop costs one run per minute. `usage.syncAt` holds the latest
 * scheduled start.
 */
export async function requestSync(ctx: MutationCtx, owner: string) {
	const now = Date.now();
	const usage = await usageOf(ctx, owner);
	const last = usage?.syncAt;
	if (last !== undefined && last > now) return;
	if (running(usage, now)) {
		await writeUsage(ctx, owner, usage, { syncPending: true });
		return;
	}
	const at =
		last === undefined ? now : Math.max(now, last + USER_LIMITS.syncCooldownMs);
	await ctx.scheduler.runAt(at, internal.sync.runOwner, { owner });
	await writeUsage(ctx, owner, usage, { syncAt: at });
}

/**
 * Marks the owner's sync run as going and returns its start, or null when
 * one still goes: then this one is asked for again when that one ends. Also
 * null for an account that deleted its data.
 */
export async function beginSyncRun(
	ctx: MutationCtx,
	owner: string,
): Promise<number | null> {
	const now = Date.now();
	const usage = await usageOf(ctx, owner);
	if (!usage && (await isDeleted(ctx, owner))) return null;
	if (running(usage, now)) {
		await writeUsage(ctx, owner, usage, { syncPending: true });
		return null;
	}
	await writeUsage(ctx, owner, usage, {
		syncRunningSince: now,
		syncPending: undefined,
		// A run the scheduler started late counts from when it started, so
		// the next one still waits the whole cool-down.
		syncAt: Math.max(usage?.syncAt ?? now, now),
	});
	return now;
}

/**
 * Marks the owner's run that started at `startedAt` as done, and asks for
 * the one wanted meanwhile. A run taken over as dead changes nothing.
 */
export async function finishSyncRun(
	ctx: MutationCtx,
	owner: string,
	startedAt: number,
) {
	const usage = await usageOf(ctx, owner);
	if (!usage || usage.syncRunningSince !== startedAt) return;
	await ctx.db.patch(usage._id, {
		syncRunningSince: undefined,
		syncPending: undefined,
	});
	if (usage.syncPending) await requestSync(ctx, owner);
}
