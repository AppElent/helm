import { LIMITS, needsRecentSignIn, REVERSE_WINDOW_MS } from "@helm/core/model";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
	action,
	internalMutation,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "./_generated/server";
import {
	itemHeadSha,
	reopenItem,
	requireDeviceSignature,
	storeAnswer,
	withdrawAnswer,
} from "./items";
import { type Caller, requireAppCaller, requireCaller } from "./lib/auth";
import { appError } from "./lib/errors";
import {
	actorOf,
	audit,
	currentAnswer,
	isCleanupOperator,
	publicAnswer,
	publicAnswerValidator,
	publicItem,
	publicItemValidator,
	requirePostedByCaller,
	text,
} from "./lib/items";
import { assertCanReopen, isPosted } from "./lib/limits";
import { mergeDesc } from "./lib/merge";
import { requireRecentSignIn } from "./lib/recentSignIn";
import { ackOutcomeValidator } from "./lib/validators";

/**
 * Answers on the user's behalf `listBehalf` returns: each reads its item, so
 * this stays far below the transaction read limit with large items.
 */
const BEHALF_PAGE = 50;

/** At most this many answers are read per call; filters work within it. */
const MAX_SCAN = 500;

/**
 * The caller's answers, oldest first, each with its item (MCP
 * `list_answers`). By default only answers no agent acknowledged yet, so an
 * agent can pull what it still has to act on. `mine` keeps the answers to
 * items this connected app posted itself.
 */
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
			// `all` keeps reversed answers (flagged `reversed`), so a polling
			// agent sees its answer was taken back; other withdrawn ones go.
			if (
				answer.supersededAt !== undefined &&
				(unacknowledged || answer.reversedAt === undefined)
			)
				continue;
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

/** Answers given on the user's behalf: by a delegate, or by default. */
const BEHALF_VIA = ["delegate", "default"] as const;

/** Whether the user may still reverse this answer (choice 3A, inclusive). */
export function reversible(answer: Doc<"answers">, now: number) {
	return (
		answer.supersededAt === undefined &&
		(answer.via === "delegate" || answer.via === "default") &&
		now - answer.at <= REVERSE_WINDOW_MS
	);
}

/**
 * The answers given on the user's behalf in the last 24 hours, newest first,
 * each with its item (the quiet row in Nu and the list "Namens jou"). A
 * reversed one comes with the user's answer that replaced it. The client
 * hides rows whose window passed by its own clock. App only.
 */
export const listBehalf = query({
	args: {},
	returns: v.array(
		v.object({
			answer: publicAnswerValidator,
			item: publicItemValidator,
			/** The user's own answer that reversed this one, if any. */
			replacement: v.union(publicAnswerValidator, v.null()),
		}),
	),
	handler: async (ctx) => {
		const caller = await requireAppCaller(ctx);
		const since = Date.now() - REVERSE_WINDOW_MS;
		// Answers are small rows, so streaming them costs little; each kept
		// one reads its item. Reads on past plainly reopened answers until
		// the page is full (APP-2120), within `MAX_SCAN` answers.
		const rows = mergeDesc(
			BEHALF_VIA.map((via) =>
				ctx.db
					.query("answers")
					.withIndex("by_owner_via_at", (q) =>
						q.eq("owner", caller.userId).eq("via", via).gte("at", since),
					)
					.order("desc"),
			),
			(answer) => answer.at,
		);
		const out = [];
		let scanned = 0;
		for await (const answer of rows) {
			if (++scanned > MAX_SCAN) break;
			// A plain reopen withdrew it without reversing: nothing to show.
			if (answer.supersededAt !== undefined && answer.reversedAt === undefined)
				continue;
			const item = await ctx.db.get(answer.itemId);
			if (!item) continue;
			const replacement = answer.reversedAt
				? await replacementOf(ctx, answer, item)
				: null;
			out.push({
				answer: await publicAnswer(ctx, answer),
				item: publicItem(item),
				replacement: replacement ? await publicAnswer(ctx, replacement) : null,
			});
			if (out.length >= BEHALF_PAGE) break;
		}
		return out;
	},
});

/**
 * What replaced a reversed answer: the user's answer with `reverses`, else
 * (after "Later beslissen") the item's later answer, when it has one.
 */
async function replacementOf(
	ctx: QueryCtx,
	answer: Doc<"answers">,
	item: Doc<"items">,
) {
	const direct = await ctx.db
		.query("answers")
		.withIndex("by_item", (q) => q.eq("itemId", item._id))
		.filter((q) => q.eq(q.field("reverses"), answer._id))
		.first();
	// Reopened since: the item's later answer, if any, replaced it.
	if (direct && direct.supersededAt === undefined) return direct;
	if (item.status !== "answered") return null;
	const current = await currentAnswer(ctx, item._id);
	return current && current._creationTime > answer._creationTime
		? current
		: null;
}

const reverseArgs = {
	/** Any text: a malformed id is `notFound`, like a missing one. */
	answerId: v.string(),
	/** The item's `updatedAt` as the user saw it, as for an answer. */
	itemVersion: v.number(),
	/** The user's own answer. Leave out with `later`. */
	choiceIndex: v.optional(v.number()),
	/** "Later beslissen": the item goes back to Nu without an answer. */
	later: v.optional(v.boolean()),
	/** "Notitie voor de agent", sent with the new answer. */
	note: v.optional(v.string()),
	/** On a merge item, the head the user saw, when the new answer merges. */
	headSha: v.optional(v.string()),
};
type ReverseArgs = Infer<ReturnType<typeof v.object<typeof reverseArgs>>>;

const reverseResult = v.object({
	item: publicItemValidator,
	/** The user's new answer; null after "Later beslissen". */
	answer: v.union(publicAnswerValidator, v.null()),
	/** The agent already acknowledged the reversed answer as done. */
	agentActed: v.boolean(),
});

/**
 * Replaces an answer given on the user's behalf, within 24 hours of it
 * (`answers.reverse`, Helm app only). The old answer is superseded and
 * marked reversed, its pending deliveries are cancelled, and either the
 * user's answer (carrying `reverses`) is delivered like any answer, or the
 * item goes back to Nu ("Later beslissen"). The client's 5 s undo runs
 * before this call. A new answer to a merge or release needs Face ID
 * (`device`) here, or a recent sign-in through `reverseSignedIn`.
 */
export const reverse = mutation({
	args: {
		...reverseArgs,
		device: v.optional(
			v.object({
				installationId: v.string(),
				signature: v.string(),
				signedAt: v.number(),
			}),
		),
	},
	returns: reverseResult,
	handler: async (ctx, { device, ...args }) => {
		const caller = await requireAppCaller(ctx);
		return reverseAnswer(ctx, caller, args, async (item, choiceIndex) => {
			if (!device) throw appError("recentSignInRequired");
			await requireDeviceSignature(ctx, caller.userId, item, {
				...device,
				choiceIndex,
				headSha: args.headSha,
				itemVersion: args.itemVersion,
			});
			return "device";
		});
	},
});

/** `reverse` from the web app after Clerk's reverification (see `items.answerSignedIn`). */
export const reverseSignedIn = action({
	args: { ...reverseArgs, sessionToken: v.string() },
	returns: reverseResult,
	handler: async (
		ctx,
		{ sessionToken, ...args },
	): Promise<Infer<typeof reverseResult>> => {
		const caller = await requireAppCaller(ctx);
		await requireRecentSignIn(sessionToken, caller.userId);
		return await ctx.runMutation(internal.answers.reverseAfterSignIn, args);
	},
});

export const reverseAfterSignIn = internalMutation({
	args: reverseArgs,
	returns: reverseResult,
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		return reverseAnswer(ctx, caller, args, async () => "app");
	},
});

async function reverseAnswer(
	ctx: MutationCtx,
	caller: Caller,
	args: ReverseArgs,
	confirm: (
		item: Doc<"items">,
		choiceIndex: number,
	) => Promise<"app" | "device">,
): Promise<Infer<typeof reverseResult>> {
	const id = ctx.db.normalizeId("answers", args.answerId);
	const answer = id && (await ctx.db.get(id));
	if (!answer || answer.owner !== caller.userId) throw appError("notFound");
	const now = Date.now();
	if (!reversible(answer, now)) throw appError("reverseClosed");
	const item = await ctx.db.get(answer.itemId);
	if (item?.status !== "answered") throw appError("reverseClosed");
	const later = args.later === true;
	if (later === (args.choiceIndex !== undefined))
		throw appError("invalidInput");
	if (args.itemVersion !== item.updatedAt) throw appError("itemChanged");
	let via: Doc<"answers">["via"] = "app";
	const { choiceIndex } = args;
	if (choiceIndex !== undefined) {
		if (
			!Number.isInteger(choiceIndex) ||
			!item.options[choiceIndex] ||
			choiceIndex === answer.choiceIndex
		)
			throw appError("invalidOption");
		const head = itemHeadSha(item);
		if (item.kind === "merge" && (!head || args.headSha !== head))
			throw appError("headMoved");
		if (needsRecentSignIn(item.kind)) via = await confirm(item, choiceIndex);
	}
	await assertCanReopen(
		ctx,
		caller.userId,
		item._id,
		later && isPosted(item),
		true,
	);
	await withdrawAnswer(
		ctx,
		answer,
		now,
		"Cancelled: the answer was reversed.",
		true,
	);
	await audit(ctx, {
		owner: caller.userId,
		actor: "user",
		action: "answerReversed",
		itemId: item._id,
		detail: answer._id,
	});
	const agentActed = answer.ack?.outcome === "done";
	if (choiceIndex === undefined) {
		await reopenItem(ctx, item);
		const reopened = await ctx.db.get(item._id);
		if (!reopened) throw appError("notFound");
		return { item: publicItem(reopened), answer: null, agentActed };
	}
	const stored = await storeAnswer(
		ctx,
		caller,
		item,
		{
			choiceIndex,
			comment: args.note,
			headSha: item.kind === "merge" ? args.headSha : undefined,
		},
		via,
		{ reverses: answer._id },
	);
	const updated = await ctx.db.get(item._id);
	if (!updated) throw appError("notFound");
	return { item: publicItem(updated), answer: stored, agentActed };
}
