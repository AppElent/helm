import { acceptsNotes, LIMITS, USER_LIMITS } from "@helm/core/model";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAppCaller, requireCaller } from "./lib/auth";
import { appError } from "./lib/errors";
import {
	actorOf,
	audit,
	hiddenFrom,
	isCleanupOperator,
	ownItem,
	publicItem,
	publicItemValidator,
	requiredText,
	requirePostedByCaller,
	text,
} from "./lib/items";
import { notesOf, publicNote, publicNoteValidator } from "./lib/notes";

/**
 * Notes without an answer (APP-1833, designs/item/notes_final.md): the user
 * sends a remark on an open item without choosing an option. The item stays
 * open and unanswered; the posting agent reads the note with `list_answers`
 * or `get_item` and reports back with `ack_note`.
 */

/** The user adds a note to an open item an agent posted. App only. */
export const add = mutation({
	args: { itemId: v.string(), text: v.string() },
	returns: publicNoteValidator,
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		const item = await ownItem(ctx, caller, args.itemId);
		if (item.status !== "open") throw appError("itemClosed");
		if (!acceptsNotes(item)) throw appError("invalidInput");
		const body = requiredText(args.text, LIMITS.comment);
		const existing = await ctx.db
			.query("notes")
			.withIndex("by_item_at", (q) => q.eq("itemId", item._id))
			.take(USER_LIMITS.notesPerItem);
		if (existing.length >= USER_LIMITS.notesPerItem)
			throw appError("notesLimit");
		const id = await ctx.db.insert("notes", {
			owner: caller.userId,
			itemId: item._id,
			text: body,
			// Never before the last note, so two notes keep their order.
			at: Math.max(Date.now(), (existing.at(-1)?.at ?? 0) + 1),
			// No agent picks up a note on a test item (APP-2270).
			waiting: !item.isTestData,
			clientId:
				item.origin.type === "mcp" && !item.isTestData
					? item.origin.clientId
					: undefined,
		});
		await audit(ctx, {
			owner: caller.userId,
			actor: actorOf(caller),
			action: "noted",
			itemId: item._id,
		});
		const note = await ctx.db.get(id);
		if (!note) throw appError("notFound");
		return publicNote(note);
	},
});

/** One item's notes, oldest first (the item page's Notities block). */
export const forItem = query({
	args: { itemId: v.string() },
	returns: v.array(publicNoteValidator),
	handler: async (ctx, { itemId }) => {
		const caller = await requireCaller(ctx);
		const item = await ownItem(ctx, caller, itemId);
		return (await notesOf(ctx, item._id)).map(publicNote);
	},
});

/** At most this many notes are read per call; filters work within it. */
const MAX_SCAN = 500;

/**
 * The caller's notes, oldest first, each with its item (MCP `list_answers`
 * `notes`). By default only notes no agent acknowledged yet; `mine` keeps
 * the notes on items this connected app posted. Mirrors `answers.list`.
 */
export const list = query({
	args: {
		state: v.optional(v.union(v.literal("unacknowledged"), v.literal("all"))),
		since: v.optional(v.number()),
		mine: v.optional(v.boolean()),
		limit: v.optional(v.number()),
	},
	returns: v.array(
		v.object({ note: publicNoteValidator, item: publicItemValidator }),
	),
	handler: async (ctx, args) => {
		const caller = await requireCaller(ctx);
		const limit = Math.min(
			Math.max(1, Math.floor(args.limit ?? 50)),
			LIMITS.listPage,
		);
		const since = args.since ?? 0;
		const unacknowledged =
			(args.state ?? "unacknowledged") === "unacknowledged";
		const clientId = args.mine ? caller.clientId : undefined;
		const notes = ctx.db.query("notes");
		const rows = clientId
			? unacknowledged
				? notes.withIndex("by_owner_client_waiting_at", (q) =>
						q
							.eq("owner", caller.userId)
							.eq("clientId", clientId)
							.eq("waiting", true)
							.gte("at", since),
					)
				: notes.withIndex("by_owner_client_at", (q) =>
						q
							.eq("owner", caller.userId)
							.eq("clientId", clientId)
							.gte("at", since),
					)
			: unacknowledged
				? notes.withIndex("by_owner_waiting_at", (q) =>
						q.eq("owner", caller.userId).eq("waiting", true).gte("at", since),
					)
				: notes.withIndex("by_owner_at", (q) =>
						q.eq("owner", caller.userId).gte("at", since),
					);
		const out = [];
		let scanned = 0;
		for await (const note of rows) {
			if (++scanned > MAX_SCAN) break;
			const item = await ctx.db.get(note.itemId);
			if (!item || hiddenFrom(caller, item)) continue;
			out.push({ note: publicNote(note), item: publicItem(item) });
			if (out.length >= limit) break;
		}
		return out;
	},
});

/** An agent listed these notes through MCP. Only the first read counts. */
export const markFetched = mutation({
	args: { noteIds: v.array(v.id("notes")) },
	returns: v.null(),
	handler: async (ctx, { noteIds }) => {
		const caller = await requireCaller(ctx);
		const now = Date.now();
		for (const id of noteIds.slice(0, LIMITS.listPage)) {
			const note = await ctx.db.get(id);
			if (!note || note.owner !== caller.userId || note.fetchedAt) continue;
			await ctx.db.patch(id, { fetchedAt: now });
		}
		return null;
	},
});

/**
 * The agent reports it acted on a note (MCP `ack_note`), with an optional
 * short reply the user reads under the note. Once per note; a later call
 * fails with `noteDone`. Only the connected app that posted the item may
 * acknowledge, or a cleanup operator with the evidence in `result`: never
 * the user's own Helm session, so a reply always comes from an agent.
 */
export const ack = mutation({
	args: {
		/** Any text: a malformed id is `notFound`, like a missing one. */
		noteId: v.string(),
		result: v.optional(v.string()),
	},
	returns: publicNoteValidator,
	handler: async (ctx, args) => {
		const caller = await requireCaller(ctx);
		const id = ctx.db.normalizeId("notes", args.noteId);
		const note = id && (await ctx.db.get(id));
		if (!note || note.owner !== caller.userId) throw appError("notFound");
		const item = await ctx.db.get(note.itemId);
		if (!item || hiddenFrom(caller, item)) throw appError("notFound");
		if (await isCleanupOperator(ctx, caller, item)) {
			if (!args.result?.trim()) throw appError("invalidInput");
		} else {
			if (!caller.clientId) throw appError("notFound");
			requirePostedByCaller(caller, item);
		}
		if (note.ack) throw appError("noteDone");
		const now = Date.now();
		await ctx.db.patch(note._id, {
			fetchedAt: note.fetchedAt ?? now,
			waiting: false,
			ack: {
				result: text(args.result, LIMITS.result),
				clientId: caller.clientId,
				at: now,
			},
		});
		await audit(ctx, {
			owner: caller.userId,
			actor: actorOf(caller),
			action: "noteAcknowledged",
			itemId: note.itemId,
		});
		const updated = await ctx.db.get(note._id);
		if (!updated) throw appError("notFound");
		return publicNote(updated);
	},
});
