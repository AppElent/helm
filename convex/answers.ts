import { LIMITS } from "@helm/core/model";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireCaller } from "./lib/auth";
import { appError } from "./lib/errors";
import {
	actorOf,
	audit,
	isCleanupOperator,
	publicAnswer,
	publicAnswerValidator,
	publicItem,
	publicItemValidator,
	requirePostedByCaller,
	text,
} from "./lib/items";
import { ackOutcomeValidator } from "./lib/validators";

/**
 * The caller's answers, oldest first, each with its item (MCP
 * `list_answers`). By default only answers no agent acknowledged yet, so an
 * agent can pull what it still has to act on. `mine` keeps the answers to
 * items this connected app posted itself.
 */
/** At most this many answers are read per call; filters work within it. */
const MAX_SCAN = 500;

export const list = query({
	args: {
		state: v.optional(v.union(v.literal("unacknowledged"), v.literal("all"))),
		/** Only answers at or after this time (ms since the epoch). */
		since: v.optional(v.number()),
		mine: v.optional(v.boolean()),
		limit: v.optional(v.number()),
	},
	returns: v.array(
		v.object({ answer: publicAnswerValidator, item: publicItemValidator }),
	),
	handler: async (ctx, args) => {
		const caller = await requireCaller(ctx);
		const limit = Math.min(
			Math.max(1, Math.floor(args.limit ?? 50)),
			LIMITS.listPage,
		);
		const since = args.since ?? 0;
		// Streamed, so only what the page needs is read: the waiting index
		// skips every acknowledged answer, however long the history.
		// `mine` reads its own index too, so other apps' answers never fill the
		// scan. From the app (no clientId) `mine` means nothing and is ignored.
		const unacknowledged =
			(args.state ?? "unacknowledged") === "unacknowledged";
		const clientId = args.mine ? caller.clientId : undefined;
		const answers = ctx.db.query("answers");
		const rows = clientId
			? unacknowledged
				? answers.withIndex("by_owner_client_waiting_at", (q) =>
						q
							.eq("owner", caller.userId)
							.eq("clientId", clientId)
							.eq("waiting", true)
							.gte("at", since),
					)
				: answers.withIndex("by_owner_client_at", (q) =>
						q
							.eq("owner", caller.userId)
							.eq("clientId", clientId)
							.gte("at", since),
					)
			: unacknowledged
				? answers.withIndex("by_owner_waiting_at", (q) =>
						q.eq("owner", caller.userId).eq("waiting", true).gte("at", since),
					)
				: answers.withIndex("by_owner_at", (q) =>
						q.eq("owner", caller.userId).gte("at", since),
					);
		const out = [];
		let scanned = 0;
		for await (const answer of rows) {
			if (++scanned > MAX_SCAN) break;
			if (answer.supersededAt !== undefined) continue;
			const item = await ctx.db.get(answer.itemId);
			if (!item) continue;
			out.push({
				answer: await publicAnswer(ctx, answer),
				item: publicItem(item),
			});
			if (out.length >= limit) break;
		}
		return out;
	},
});

/**
 * Notes that an agent read these answers through MCP ("Opgehaald via MCP").
 * Only the first read counts; unknown or foreign ids are skipped.
 */
export const markFetched = mutation({
	args: { answerIds: v.array(v.id("answers")) },
	returns: v.null(),
	handler: async (ctx, { answerIds }) => {
		const caller = await requireCaller(ctx);
		const now = Date.now();
		for (const id of answerIds.slice(0, LIMITS.listPage)) {
			const answer = await ctx.db.get(id);
			if (!answer || answer.owner !== caller.userId || answer.fetchedAt)
				continue;
			await ctx.db.patch(id, { fetchedAt: now });
		}
		return null;
	},
});

/**
 * The agent reports what it did with an answer (MCP `ack_answer`): `done`
 * with a short result ("Merged as abc123"), or `failed` with why. An answer
 * is acknowledged once; a later call fails with `answerNotDone`.
 *
 * Only the app that posted the item may acknowledge, except that a cleanup
 * operator may record `done` for another agent's answer, with the evidence in
 * `result`. The acknowledgement and the audit log keep the operator's client
 * id; no delivery runs.
 */
export const ack = mutation({
	args: {
		/** Any text: a malformed id is `notFound`, like a missing one. */
		answerId: v.string(),
		outcome: ackOutcomeValidator,
		result: v.optional(v.string()),
	},
	returns: publicAnswerValidator,
	handler: async (ctx, args) => {
		const caller = await requireCaller(ctx);
		const id = ctx.db.normalizeId("answers", args.answerId);
		const answer = id && (await ctx.db.get(id));
		if (!answer || answer.owner !== caller.userId) throw appError("notFound");
		const item = await ctx.db.get(answer.itemId);
		if (!item) throw appError("notFound");
		if (
			args.outcome === "done" &&
			(await isCleanupOperator(ctx, caller, item))
		) {
			if (!args.result?.trim()) throw appError("invalidInput");
		} else {
			requirePostedByCaller(caller, item);
		}
		if (answer.ack || answer.supersededAt !== undefined)
			throw appError("answerNotDone");
		const now = Date.now();
		await ctx.db.patch(answer._id, {
			fetchedAt: answer.fetchedAt ?? now,
			waiting: false,
			ack: {
				outcome: args.outcome,
				result: text(args.result, LIMITS.result),
				clientId: caller.clientId,
				at: now,
			},
		});
		await audit(ctx, {
			owner: caller.userId,
			actor: actorOf(caller),
			action: "acknowledged",
			itemId: answer.itemId,
			detail: args.outcome,
		});
		const updated = await ctx.db.get(answer._id);
		if (!updated) throw appError("notFound");
		return await publicAnswer(ctx, updated);
	},
});
