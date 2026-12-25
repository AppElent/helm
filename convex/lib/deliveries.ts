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
	event: "answered" | "reversed" = "answered",
) {
	const now = Date.now();
	const routes =
		event === "reversed"
			? []
			: await ctx.db
					.query("routes")
					.withIndex("by_owner_order", (q) => q.eq("owner", item.owner))
					.collect();
	const route = routes.find((r) => r.enabled && routeMatches(r, item));
	const planned: Omit<
		Doc<"deliveries">,
		"_id" | "_creationTime" | "createdAt" | "updatedAt"
	>[] = [];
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
			event: event === "reversed" ? event : undefined,
			state: "pending",
			attempts: 0,
		});
	}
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
