import { USER_LIMITS } from "@helm/core/model";
import { SOURCE_MAX_ENABLED, SOURCE_MAX_TOTAL } from "@helm/core/sources";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { refuseIfDeleted } from "./accountDeletion";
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
 * of the open items (APP-1961). The hour is a fixed window from the first
 * post in it.
 */
export async function admitPost(ctx: MutationCtx, owner: string) {
	await assertOpenPostedBelowCap(ctx, owner);
	const now = Date.now();
	const usage = await usageOf(ctx, owner);
	const fresh =
		usage?.postWindowStart === undefined ||
		now - usage.postWindowStart >= HOUR_MS;
	const posts = fresh ? 0 : (usage?.postsInWindow ?? 0);
	if (posts >= USER_LIMITS.postsPerHour) throw appError("postRateLimit");
	await writeUsage(ctx, owner, usage, {
		postWindowStart: fresh ? now : usage?.postWindowStart,
		postsInWindow: posts + 1,
	});
}

/**
 * Refuses to reopen an item that was answered `USER_LIMITS.answersPerItem` times already (`reopenLimit`):
 * every answer can send a signed callback, so reopen and answer in a loop
 * must end. A posted item is also refused when the owner already has
 * `USER_LIMITS.openPosted` open posted items (`openItemsLimit`). A reopen is
 * not a new post, so the hourly count does not apply.
 */
export async function assertCanReopen(
	ctx: QueryCtx,
	owner: string,
	itemId: Id<"items">,
	posted: boolean,
) {
	const answers = await ctx.db
		.query("answers")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.take(USER_LIMITS.answersPerItem);
	if (answers.length >= USER_LIMITS.answersPerItem)
		throw appError("reopenLimit");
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

/** Refuses a new route past `USER_LIMITS.routes` (`routesLimit`). */
export async function assertCanAddRoute(ctx: QueryCtx, owner: string) {
	const rows = await ctx.db
		.query("routes")
		.withIndex("by_owner_order", (q) => q.eq("owner", owner))
		.take(USER_LIMITS.routes);
	if (rows.length >= USER_LIMITS.routes) throw appError("routesLimit");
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
	const rows = await ctx.db
		.query("devices")
		.withIndex("by_owner", (q) => q.eq("owner", owner))
		.take(USER_LIMITS.devices + 1);
	if (rows.length < USER_LIMITS.devices) return;
	const oldest = rows
		.sort((a, b) => a.lastSeenAt - b.lastSeenAt)
		.slice(0, rows.length - USER_LIMITS.devices + 1);
	for (const row of oldest) await ctx.db.delete(row._id);
}

/**
 * Asks for a sync run of the owner's sources, at most one start per
 * `USER_LIMITS.syncCooldownMs`. A request inside the cool-down schedules
 * one run at its end instead, and a request while that run waits adds
 * nothing, so a client in a loop costs one run per minute and a saved
 * change is still pulled. `usage.syncAt` holds the latest run's start.
 */
export async function requestSync(ctx: MutationCtx, owner: string) {
	const now = Date.now();
	const usage = await usageOf(ctx, owner);
	const last = usage?.syncAt;
	if (last !== undefined && last > now) return;
	const at =
		last === undefined ? now : Math.max(now, last + USER_LIMITS.syncCooldownMs);
	await ctx.scheduler.runAt(at, internal.sync.runOwner, { owner });
	await writeUsage(ctx, owner, usage, { syncAt: at });
}
