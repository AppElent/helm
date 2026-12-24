import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** What every client sees of a note without an answer (APP-1833). */
export const publicNoteValidator = v.object({
	id: v.id("notes"),
	itemId: v.id("items"),
	text: v.string(),
	at: v.number(),
	/** True until an agent acknowledges it with `ack_note`. */
	waiting: v.boolean(),
	fetchedAt: v.optional(v.number()),
	ack: v.optional(v.object({ result: v.optional(v.string()), at: v.number() })),
});

export function publicNote(note: Doc<"notes">) {
	return {
		id: note._id,
		itemId: note.itemId,
		text: note.text,
		at: note.at,
		waiting: note.waiting,
		fetchedAt: note.fetchedAt,
		ack: note.ack ? { result: note.ack.result, at: note.ack.at } : undefined,
	};
}

/** An item's notes, oldest first; at most `USER_LIMITS.notesPerItem` exist. */
export async function notesOf(ctx: QueryCtx, itemId: Id<"items">) {
	return await ctx.db
		.query("notes")
		.withIndex("by_item_at", (q) => q.eq("itemId", itemId))
		.collect();
}
