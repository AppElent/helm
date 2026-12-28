import { isPromptKind } from "@helm/core/model";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/** Waits before each retry of a failed delivery; after the last it stays failed. */
export const RETRY_DELAYS_MS = [
	30_000,
	2 * 60_000,
	10 * 60_000,
	60 * 60_000,
	6 * 60 * 60_000,
];
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

/** Whether a route's match fits an item; an unset field matches anything. */
export function routeMatches(
	route: Doc<"routes">,
	item: Doc<"items">,
): boolean {
	// A plan or permission answer is for the waiting Claude Code session only
	// (APP-1170): no route sends it on.
	if (isPromptKind(item.kind)) return false;
	const { match } = route;
	if (match.section && match.section !== item.section) return false;
	if (match.kind && match.kind !== item.kind) return false;
	if (match.origin && match.origin !== item.origin.type) return false;
	if (match.app && match.app.toLowerCase() !== item.app?.toLowerCase())
		return false;
	return true;
}

type Planned = Omit<
	Doc<"deliveries">,
	"_id" | "_creationTime" | "createdAt" | "updatedAt" | "nextAttemptAt"
>;

/** Inserts the planned deliveries and schedules each to run now. */
async function insertAndSchedule(ctx: MutationCtx, planned: Planned[]) {
	const now = Date.now();
	for (const delivery of planned) {
		const id = await ctx.db.insert("deliveries", {
			...delivery,
			nextAttemptAt: now,
			createdAt: now,
			updatedAt: now,
		});
		await ctx.scheduler.runAfter(0, internal.deliveries.run, {
			attempt: 0,
			deliveryId: id,
		});
	}
}

/**
 * Creates one delivery per action of the first enabled route that matches
 * the item (one route per section in v1, design decision 8), plus one for
 * the item's own callback, and schedules each to run now. Runs inside the
 * answering mutation, so an answer never exists without its deliveries; the
 * sending happens in actions and never holds up the UI.
 */
export async function scheduleDeliveries(
	ctx: MutationCtx,
	item: Doc<"items">,
	answerId: Id<"answers">,
) {
	const routes = await ctx.db
		.query("routes")
		.withIndex("by_owner_order", (q) => q.eq("owner", item.owner))
		.collect();
	const route = routes.find((r) => r.enabled && routeMatches(r, item));
	const planned: Planned[] = [];
	for (const action of route?.actions ?? []) {
		planned.push({
			owner: item.owner,
			answerId,
			itemId: item._id,
			routeId: route?._id,
			action: action.type,
			connectionId: action.connectionId,
			itemCallback: false,
			state: "pending",
			attempts: 0,
		});
	}
	if (item.callback) {
		planned.push({
			owner: item.owner,
			answerId,
			itemId: item._id,
			action: "callback.notify",
			connectionId: item.callback.connectionId,
			itemCallback: true,
			state: "pending",
			attempts: 0,
		});
	}
	await insertAndSchedule(ctx, planned);
}

/**
 * Whether an original delivery may have reached its receiver: it succeeded,
 * an attempt went out (a timeout can still land), or one is out now.
 */
function mayHaveReached(delivery: Doc<"deliveries">, now: number) {
	return (
		delivery.state === "done" ||
		delivery.attempts > 0 ||
		(delivery.state === "pending" && (delivery.claimedUntil ?? 0) > now)
	);
}

/**
 * Decide later (APP-2229, APP-2252): tells everyone who was told about the
 * answer that it was withdrawn, with `helm.item.reversed`. That is the
 * item's own callback, as before, and each callback connection a route
 * notified for this answer, read from the answer's own deliveries, never
 * from today's routes: a route change adds no receivers. Issue actions are
 * not replayed. A connection that is gone, revoked or another owner's gets
 * nothing, and one the item callback already reaches gets one event. Call
 * after `withdrawAnswer`, in the same mutation.
 */
export async function scheduleWithdrawal(
	ctx: MutationCtx,
	item: Doc<"items">,
	answerId: Id<"answers">,
) {
	const now = Date.now();
	const planned: Planned[] = [];
	const reached = new Set<Id<"connections">>();
	if (item.callback) {
		planned.push({
			owner: item.owner,
			answerId,
			itemId: item._id,
			action: "callback.notify",
			connectionId: item.callback.connectionId,
			itemCallback: true,
			event: "reversed",
			state: "pending",
			attempts: 0,
		});
		if (item.callback.connectionId) reached.add(item.callback.connectionId);
	}
	const originals = await ctx.db
		.query("deliveries")
		.withIndex("by_answer", (q) => q.eq("answerId", answerId))
		.collect();
	for (const original of originals) {
		const { connectionId } = original;
		if (
			original.itemCallback ||
			original.event !== undefined ||
			original.action !== "callback.notify" ||
			original.owner !== item.owner ||
			original.itemId !== item._id ||
			!connectionId ||
			reached.has(connectionId) ||
			!mayHaveReached(original, now)
		)
			continue;
		const connection = await ctx.db.get(connectionId);
		if (
			connection?.owner !== item.owner ||
			connection.kind !== "callback" ||
			connection.status === "revoked"
		)
			continue;
		reached.add(connectionId);
		planned.push({
			owner: item.owner,
			answerId,
			itemId: item._id,
			routeId: original.routeId,
			action: "callback.notify",
			connectionId,
			itemCallback: false,
			event: "reversed",
			state: "pending",
			attempts: 0,
		});
	}
	await insertAndSchedule(ctx, planned);
}
