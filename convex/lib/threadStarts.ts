import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
	startedThreadValidator,
	threadStartStateValidator,
} from "./validators";

/** An item's start request (one per item), if any. */
export async function threadStartOf(
	ctx: QueryCtx | MutationCtx,
	itemId: Id<"items">,
): Promise<Doc<"threadStarts"> | null> {
	return await ctx.db
		.query("threadStarts")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.first();
}

/** What clients and agents see of a start request: no request id, no client id. */
export const publicThreadStartValidator = v.object({
	itemId: v.id("items"),
	state: threadStartStateValidator,
	attempts: v.number(),
	requestedAt: v.number(),
	thread: v.optional(startedThreadValidator),
	prompt: v.optional(v.string()),
	readyAt: v.optional(v.number()),
});

export function publicThreadStart(row: Doc<"threadStarts">) {
	return {
		itemId: row.itemId,
		state: row.state,
		attempts: row.attempts,
		requestedAt: row.requestedAt,
		thread: row.thread,
		prompt: row.prompt,
		readyAt: row.readyAt,
	};
}
