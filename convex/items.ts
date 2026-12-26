import {
	CONFIRMATION_MAX_SKEW_MS,
	DEFAULT_MAX_MINUTES,
	DEFAULT_MIN_MINUTES,
	DEFAULT_SECTION,
	ITEM_STATUSES,
	type ItemKind,
	type ItemStatus,
	isAppOnlyKind,
	isPromptKind,
	LIMITS,
	needsRecentSignIn,
	promptNoteRequired,
	RECENT_SIGN_IN_MS,
	type Section,
} from "@helm/core/model";
import { overall, snapshot } from "@helm/core/test-checks";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	action,
	internalMutation,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "./_generated/server";
import { refuseIfDeleted } from "./lib/accountDeletion";
import { type Caller, requireAppCaller, requireCaller } from "./lib/auth";
import { behalfAnswers } from "./lib/behalf";
import { storedCallbackOf } from "./lib/callbackUrl";
import {
	canonicalJson,
	deviceAnswerMessage,
	sha256Hex,
	verifyDeviceSignature,
} from "./lib/crypto";
import { cancelDefaultJob, decideDefault } from "./lib/delegation";
import { scheduleDeliveries } from "./lib/deliveries";
import { appError } from "./lib/errors";
import {
	actorOf,
	audit,
	COMMIT_SHA,
	currentAnswer,
	httpUrl,
	isCleanupOperator,
	ownCallback,
	ownItem,
	publicAnswer,
	publicAnswerValidator,
	publicDelivery,
	publicDeliveryValidator,
	publicItem,
	publicItemValidator,
	refUrlOf,
	requiredText,
	requirePostedByCaller,
	text,
} from "./lib/items";
import {
	admitPost,
	assertCanReopen,
	closedPost,
	isPosted,
	openedPost,
} from "./lib/limits";
import { mergeDesc, pageFull } from "./lib/merge";
import { notesOf, publicNote, publicNoteValidator } from "./lib/notes";
import { queuePushes } from "./lib/push";
import { requireRecentSignIn } from "./lib/recentSignIn";
import {
	agentSetupOf,
	agentSetupValidator,
	forgetProposedUrls,
} from "./lib/setup";
import {
	publicThreadStart,
	publicThreadStartValidator,
	threadStartOf,
} from "./lib/threadStarts";
import {
	checks,
	fallback,
	itemKindValidator,
	linkValidator,
	optionValidator,
	postedCallbackValidator,
	refValidator,
	resolveOutcomeValidator,
	results,
	sectionValidator,
	tierValidator,
} from "./lib/validators";

/** The fields an agent writes on an item; shared by post and update. */
const contentFields = {
	title: v.string(),
	app: v.optional(v.string()),
	why: v.optional(v.string()),
	summary: v.optional(v.string()),
	checks,
	details: v.optional(v.string()),
	question: v.optional(v.string()),
	options: v.optional(v.array(optionValidator)),
	recommended: v.optional(v.number()),
	uncertainty: v.optional(v.string()),
	links: v.optional(v.array(linkValidator)),
	refs: v.optional(v.array(refValidator)),
	tier: v.optional(tierValidator),
	blocksWork: v.optional(v.boolean()),
	estimateMinutes: v.optional(v.number()),
};

const postArgs = {
	dedupeKey: v.string(),
	kind: itemKindValidator,
	section: v.optional(sectionValidator),
	...contentFields,
	/** The agent's own name, shown as "Gepost door {agent}". */
	agent: v.optional(v.string()),
	/**
	 * Minutes after which Helm may answer with `recommended`, when one of the
	 * user's default rules allows it (choice 5A). 30 to 10 080.
	 */
	defaultAfter: v.optional(v.number()),
	/**
	 * Wake the asker when the user answers: an https URL (a T3 webhook task)
	 * or one of the user's callback connections.
	 */
	callback: v.optional(
		v.object({
			url: v.optional(v.string()),
			/** Any text: `ownCallback` refuses a malformed id. */
			connectionId: v.optional(v.string()),
		}),
	),
};

type Content = Infer<ReturnType<typeof v.object<typeof contentFields>>>;

// Only enforce the storage limit after normalization. A post must first
// compare its original hash, including legacy URLs expanded by encoding.
function assertUrlsFit({ links, refs }: Pick<Content, "links" | "refs">) {
	if (
		links?.some((link) => link.url.length > LIMITS.url) ||
		refs?.some((ref) => ref.url && ref.url.length > LIMITS.url)
	)
		throw appErrorInvalid();
}

/** The app filter's key: case and outer spaces do not count. */
export function appKeyOf(app: string | undefined): string | undefined {
	return app?.trim().toLowerCase() || undefined;
}

/**
 * Trims and bounds every field; refuses what does not fit. `kind` checks the
 * merging option; an update passes it only when it sets the options, so a
 * merge item posted before `merges` existed stays editable.
 */
export function cleanContent(
	input: Content,
	kind: ItemKind | undefined,
	mode: "write" | "postHash" = "write",
) {
	const list = input.checks?.map((c) => ({
		id: requiredText(c.id, 80),
		scenario: requiredText(c.scenario, 1000),
		expected: requiredText(c.expected, 1000),
	}));
	if (
		list &&
		(kind !== "test" ||
			!list.length ||
			list.length > 50 ||
			new Set(list.map((c) => c.id)).size !== list.length ||
			input.options?.length !== 2 ||
			(input.recommended ?? 0) !== 0 ||
			fallback(input.details, list).length > LIMITS.details)
	)
		throw appErrorInvalid();
	const options = (input.options ?? []).map((option) => ({
		label: requiredText(option.label, LIMITS.optionLabel),
		consequence: text(option.consequence, LIMITS.optionConsequence),
		merges: option.merges === true ? true : undefined,
	}));
	if (options.length > LIMITS.options) throw appErrorInvalid();
	// A merge item marks its one merging option, so a client can turn off
	// just that option when the head moves; no other kind marks one.
	const merging = options.filter((option) => option.merges).length;
	if (kind !== undefined && merging !== (kind === "merge" ? 1 : 0))
		throw appError("mergeOptionInvalid");
	if (
		input.recommended !== undefined &&
		(!Number.isInteger(input.recommended) ||
			input.recommended < 0 ||
			input.recommended >= options.length)
	)
		throw appErrorInvalid();
	const refs = (input.refs ?? []).map((ref) => {
		const provider = requiredText(
			ref.provider,
			LIMITS.refProvider,
		).toLowerCase();
		return {
			kind: ref.kind,
			provider,
			externalId: requiredText(ref.externalId, LIMITS.refExternalId),
			url:
				ref.url === undefined
					? undefined
					: refUrlOf({ kind: ref.kind, provider }, ref.url),
			headSha: ref.kind === "pr" ? commitSha(ref.headSha) : undefined,
		};
	});
	const links = (input.links ?? []).map((link) => ({
		label: requiredText(link.label, LIMITS.optionLabel),
		url: httpUrl(link.url),
	}));
	if (mode === "write") assertUrlsFit({ links, refs });
	if (refs.length > LIMITS.refs || links.length > LIMITS.links)
		throw appErrorInvalid();
	if (
		input.estimateMinutes !== undefined &&
		(!Number.isInteger(input.estimateMinutes) ||
			input.estimateMinutes < 1 ||
			input.estimateMinutes > LIMITS.estimateMinutes)
	)
		throw appErrorInvalid();
	return {
		title: requiredText(input.title, LIMITS.title),
		app: text(input.app, LIMITS.app),
		why: text(input.why, LIMITS.why),
		summary: text(input.summary, LIMITS.summary),
		...(list ? { checks: list } : {}),
		details: text(input.details, LIMITS.details),
		question: text(input.question, LIMITS.question),
		options,
		recommended: input.recommended,
		uncertainty: text(input.uncertainty, LIMITS.uncertainty),
		links,
		refs,
		tier: input.tier,
		blocksWork: input.blocksWork ?? false,
		estimateMinutes: input.estimateMinutes,
	};
}

/**
 * At most this many open items are read per list or count. Far beyond a
 * working inbox; it keeps one call inside Convex's read budget.
 */
const MAX_OPEN_SCAN = 500;

/**
 * An item's next `updatedAt`, strictly later than the last one even within
 * one millisecond: it is the version an answer is bound to (`itemVersion`).
 */
export function nextVersion(item: Doc<"items">): number {
	return Math.max(Date.now(), item.updatedAt + 1);
}

/** A pr ref's head: a full commit id, lowercased, or nothing. */
function commitSha(value: string | undefined): string | undefined {
	const sha = text(value, 64)?.toLowerCase();
	if (sha !== undefined && !COMMIT_SHA.test(sha)) throw appErrorInvalid();
	return sha;
}

function appErrorInvalid() {
	return appError("invalidInput");
}

/** A poster's `defaultAfter`: whole minutes within the bounds, or refused. */
function defaultAfterOf(minutes: number | undefined): number | undefined {
	if (minutes === undefined) return undefined;
	if (
		!Number.isInteger(minutes) ||
		minutes < DEFAULT_MIN_MINUTES ||
		minutes > DEFAULT_MAX_MINUTES
	)
		throw appErrorInvalid();
	return minutes;
}

const postResult = v.object({
	item: publicItemValidator,
	/** False when the dedupeKey matched an earlier post with the same input. */
	created: v.boolean(),
});

/**
 * Puts an item in the caller's inbox (MCP `post_item`). Idempotent on
 * `dedupeKey`: the same key with the same input returns the first item; the
 * same key with other input fails with `dedupeKeyConflict`. An action, so a
 * callback URL is encrypted with real randomness before it is stored.
 */
export const post = action({
	args: { ...postArgs, replayOnly: v.optional(v.boolean()) },
	returns: postResult,
	handler: async (ctx, args): Promise<Infer<typeof postResult>> => {
		const caller = await requireCaller(ctx);
		const dedupeKey = requiredText(args.dedupeKey, LIMITS.dedupeKey);
		const content = cleanContent(args, args.kind, "postHash");
		const section: Section = args.section ?? DEFAULT_SECTION[args.kind];
		const agent = text(args.agent, LIMITS.agent);
		// Setup items come only from `propose_setup` (APP-1176).
		if (args.kind === "setup" || args.kind === "ruleReview")
			throw appError("invalidInput");
		// Claude Code prompts come only from `post_prompt` (APP-1170).
		if (isPromptKind(args.kind)) throw appError("promptNotAllowed");
		const defaultAfter = defaultAfterOf(args.defaultAfter);
		const callback = args.callback
			? await storedCallbackOf(args.callback)
			: undefined;
		// Only a set defaultAfter enters the hash, so every older post keeps its hash.
		const postHash = await sha256Hex(
			canonicalJson({
				kind: args.kind,
				section,
				...content,
				agent,
				callback: args.callback,
				...(defaultAfter === undefined ? {} : { defaultAfter }),
			}),
		);
		return await ctx.runMutation(internal.items.insertPosted, {
			replayOnly: args.replayOnly,
			owner: caller.userId,
			clientId: caller.clientId,
			agent,
			dedupeKey,
			kind: args.kind,
			section,
			content,
			callback,
			postHash,
			defaultAfter,
		});
	},
});

export const insertPosted = internalMutation({
	args: {
		replayOnly: v.optional(v.boolean()),
		owner: v.string(),
		clientId: v.optional(v.string()),
		agent: v.optional(v.string()),
		dedupeKey: v.string(),
		kind: itemKindValidator,
		section: sectionValidator,
		content: v.object({
			...contentFields,
			options: v.array(optionValidator),
			links: v.array(linkValidator),
			refs: v.array(refValidator),
			blocksWork: v.boolean(),
		}),
		callback: v.optional(postedCallbackValidator),
		postHash: v.string(),
		defaultAfter: v.optional(v.number()),
	},
	returns: postResult,
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query("items")
			.withIndex("by_owner_dedupeKey", (q) =>
				q.eq("owner", args.owner).eq("dedupeKey", args.dedupeKey),
			)
			.unique();
		if (existing) {
			if (existing.postHash !== args.postHash)
				throw appError("dedupeKeyConflict");
			return { item: publicItem(existing), created: false };
		}
		if (args.replayOnly) throw appErrorInvalid();
		assertUrlsFit(args.content);
		const callback = await ownCallback(ctx, args.owner, args.callback);
		const now = Date.now();
		await refuseIfDeleted(ctx, args.owner);
		await admitPost(ctx, args.owner);
		const id = await ctx.db.insert("items", {
			owner: args.owner,
			origin: args.clientId
				? { type: "mcp", clientId: args.clientId, agent: args.agent }
				: { type: "app" },
			kind: args.kind,
			section: args.section,
			...args.content,
			appKey: appKeyOf(args.content.app),
			callback,
			dedupeKey: args.dedupeKey,
			postHash: args.postHash,
			status: "open",
			createdAt: now,
			updatedAt: now,
			...(args.defaultAfter === undefined
				? {}
				: { defaultAnswer: { afterMinutes: args.defaultAfter } }),
		});
		await audit(ctx, {
			owner: args.owner,
			actor: args.clientId ? `agent:${args.clientId}` : "user",
			action: "posted",
			itemId: id,
			detail: args.agent,
		});
		await decideDefault(ctx, id);
		const item = await ctx.db.get(id);
		if (!item) throw appError("notFound");
		await openedPost(ctx, item);
		await queuePushes(ctx, [item]);
		return { item: publicItem(item), created: true };
	},
});

/**
 * Changes an open item's content (MCP `update_item`), for example a new
 * `headSha` on its `pr` ref after the agent pushed. Only the fields passed
 * change; `options` replaces the whole list.
 */
export const update = mutation({
	args: {
		/** Any text: see `ownItem`. */
		itemId: v.string(),
		patch: v.object({
			...contentFields,
			title: v.optional(v.string()),
			section: v.optional(sectionValidator),
			/** See `post`; a new wait replaces the old one. */
			defaultAfter: v.optional(v.number()),
		}),
	},
	returns: publicItemValidator,
	handler: async (ctx, { itemId, patch }) => {
		const caller = await requireCaller(ctx);
		const item = await ownItem(ctx, caller.userId, itemId);
		requirePostedByCaller(caller, item);
		if (item.status !== "open") throw appError("itemClosed");
		// A prompt stays the text the owner reads and answers (APP-1170).
		if (isPromptKind(item.kind)) throw appError("promptNotAllowed");
		// A setup item's options and section are Helm's own (APP-1176).
		if (
			item.kind === "setup" &&
			(patch.options !== undefined ||
				patch.recommended !== undefined ||
				patch.section !== undefined)
		)
			throw appError("setupNotAllowed");
		// Existing checks need their kind even on a title-only edit. Keep
		// legacy merge options grandfathered unless the patch replaces them.
		const existingKind = item.checks ? item.kind : undefined;
		const merged = cleanContent(
			{
				title: patch.title ?? item.title,
				app: "app" in patch ? patch.app : item.app,
				why: "why" in patch ? patch.why : item.why,
				summary: "summary" in patch ? patch.summary : item.summary,
				checks: patch.checks ?? item.checks,
				details: "details" in patch ? patch.details : item.details,
				question: "question" in patch ? patch.question : item.question,
				options: patch.options ?? item.options,
				recommended:
					"recommended" in patch
						? patch.recommended
						: patch.options
							? undefined
							: item.recommended,
				uncertainty:
					"uncertainty" in patch ? patch.uncertainty : item.uncertainty,
				links: patch.links ?? item.links,
				refs: patch.refs ?? item.refs,
				tier: "tier" in patch ? patch.tier : item.tier,
				blocksWork: patch.blocksWork ?? item.blocksWork,
				estimateMinutes:
					"estimateMinutes" in patch
						? patch.estimateMinutes
						: item.estimateMinutes,
			},
			patch.options || patch.checks ? item.kind : existingKind,
		);
		const defaultAfter = defaultAfterOf(patch.defaultAfter);
		// An idempotent update must not keep postponing a default answer.
		if (
			item.defaultAnswer &&
			(defaultAfter === undefined ||
				defaultAfter === item.defaultAnswer.afterMinutes) &&
			(patch.section ?? item.section) === item.section &&
			JSON.stringify(merged) ===
				JSON.stringify(cleanContent(item, existingKind))
		)
			return publicItem(item);
		await ctx.db.patch(item._id, {
			...merged,
			appKey: appKeyOf(merged.app),
			section: patch.section ?? item.section,
			updatedAt: nextVersion(item),
			...(defaultAfter === undefined
				? {}
				: {
						defaultAnswer: {
							...item.defaultAnswer,
							afterMinutes: defaultAfter,
						},
					}),
		});
		await audit(ctx, {
			owner: caller.userId,
			actor: actorOf(caller),
			action: "updated",
			itemId: item._id,
		});
		// Section, tier, kind's options or recommendation may have changed.
		await decideDefault(ctx, item._id);
		const updated = await ctx.db.get(item._id);
		if (!updated) throw appError("notFound");
		return publicItem(updated);
	},
});

/**
 * Closes an open item without an answer in Helm (MCP `resolve_item`): it was
 * answered elsewhere (in T3, in OpenBot), became obsolete, or the asker
 * withdraws it. A resolved item leaves Nu; no route runs.
 */
export const resolve = mutation({
	args: {
		/** Any text: see `ownItem`. */
		itemId: v.string(),
		outcome: resolveOutcomeValidator,
		note: v.optional(v.string()),
		itemVersion: v.optional(v.number()),
	},
	returns: publicItemValidator,
	handler: async (ctx, { itemId, outcome, note, itemVersion }) => {
		const caller = await requireCaller(ctx);
		const item = await ownItem(ctx, caller.userId, itemId);
		if (
			outcome === "obsolete" &&
			(await isCleanupOperator(ctx, caller, item))
		) {
			if (itemVersion === undefined || !note?.trim())
				throw appError("invalidInput");
		} else {
			requirePostedByCaller(caller, item);
		}
		if (item.status !== "open") throw appError("itemClosed");
		if (itemVersion !== undefined && itemVersion !== item.updatedAt)
			throw appError("itemChanged");
		const now = Date.now();
		await ctx.db.patch(item._id, {
			status: outcome === "withdrawn" ? "withdrawn" : "resolved",
			outcome: { type: outcome, note: text(note, LIMITS.comment) },
			closedAt: now,
			updatedAt: nextVersion(item),
		});
		await closedPost(ctx, item._id);
		await decideDefault(ctx, item._id);
		if (item.kind === "setup") await forgetProposedUrls(ctx, item._id, now);
		await audit(ctx, {
			owner: caller.userId,
			actor: actorOf(caller),
			action: "resolved",
			itemId: item._id,
			detail: outcome,
		});
		const updated = await ctx.db.get(item._id);
		if (!updated) throw appError("notFound");
		return publicItem(updated);
	},
});

/** The commit a merge question is about: the `pr` ref's `headSha`. */
export function itemHeadSha(item: Doc<"items">): string | undefined {
	return item.refs.find((ref) => ref.kind === "pr" && ref.headSha)?.headSha;
}

const answerArgs = {
	/** Any text: see `ownItem`. */
	itemId: v.string(),
	checkResults: results,
	choiceIndex: v.number(),
	/**
	 * The item's `updatedAt` as the user saw it. An item changed since
	 * (options reordered, ref rewritten, reopened) fails with `itemChanged`,
	 * so an answer always means the option the user tapped.
	 */
	itemVersion: v.number(),
	comment: v.optional(v.string()),
	headSha: v.optional(v.string()),
};

type AnswerArgs = Infer<ReturnType<typeof v.object<typeof answerArgs>>>;

/**
 * Answers an open item: stores the answer, then delivers it through the
 * matching route and the item's own callback, in the background so the UI
 * never waits on a delivery.
 *
 * - One answer per item: the first answer closes the item, and every later
 *   one (another tab, another device) fails with `itemClosed`. Convex runs
 *   mutations serializably, so two answers cannot both see it open.
 * - A connected app (an MCP view, elicitation) may answer only kinds that do
 *   not need the full app: never merge, release, design or datamodel.
 * - A merge or release answer needs a Face ID signature from a registered
 *   iPhone (`device`) here, or a recent sign-in through `answerSignedIn`.
 * - A merge answer carries the `headSha` the user saw; when the item's head
 *   moved since, it fails with `headMoved`.
 */
export const answer = mutation({
	args: {
		...answerArgs,
		/** Where a connected app asked: an MCP view or elicitation. */
		via: v.optional(v.union(v.literal("view"), v.literal("elicitation"))),
		device: v.optional(
			v.object({
				installationId: v.string(),
				/** Base64 ECDSA P-256 signature (DER or raw) of `helm-answer:v2:…`. */
				signature: v.string(),
				signedAt: v.number(),
			}),
		),
	},
	returns: publicAnswerValidator,
	handler: async (ctx, { via, device, ...args }) => {
		const caller = await requireCaller(ctx);
		return await answerItem(
			ctx,
			caller,
			args,
			async (item) => {
				if (!device) throw appError("recentSignInRequired");
				await requireDeviceSignature(ctx, caller.userId, item, {
					...device,
					choiceIndex: args.choiceIndex,
					headSha: args.headSha,
					itemVersion: args.itemVersion,
				});
				return "device";
			},
			via,
		);
	},
});

/**
 * Answers an item from the web app after Clerk's reverification: the
 * `sessionToken` is a fresh Clerk session token whose `fva` claim shows a
 * sign-in in the last five minutes. Convex leaves `fva` out of the identity,
 * so the action verifies the token itself before the answer is stored.
 */
export const answerSignedIn = action({
	args: { ...answerArgs, sessionToken: v.string() },
	returns: publicAnswerValidator,
	handler: async (
		ctx,
		{ sessionToken, ...args },
	): Promise<Infer<typeof publicAnswerValidator>> => {
		const caller = await requireAppCaller(ctx);
		await requireRecentSignIn(sessionToken, caller.userId);
		return await ctx.runMutation(internal.items.answerAfterSignIn, args);
	},
});

/** `answerSignedIn` after the token check; the caller comes along with it. */
export const answerAfterSignIn = internalMutation({
	args: answerArgs,
	returns: publicAnswerValidator,
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		return await answerItem(ctx, caller, args, async () => "app");
	},
});

/**
 * The shared answer path. `confirm` runs only for kinds that need a recent
 * sign-in and returns how the answer was confirmed.
 */
async function answerItem(
	ctx: MutationCtx,
	caller: Caller,
	args: AnswerArgs,
	confirm: (item: Doc<"items">) => Promise<"app" | "device">,
	connectedVia?: "view" | "elicitation",
) {
	const item = await ownItem(ctx, caller.userId, args.itemId);
	if (item.status !== "open") throw appError("itemClosed");
	if (caller.clientId && isAppOnlyKind(item.kind)) throw appError("openInHelm");
	// A setup proposal is answered only by approving or rejecting it, so its
	// change is applied with the answer (`setupProposals.approve`).
	if (item.kind === "setup" || item.kind === "ruleReview")
		throw appError("openInHelm");
	if (args.itemVersion !== item.updatedAt) throw appError("itemChanged");
	const option = item.options[args.choiceIndex];
	if (!Number.isInteger(args.choiceIndex) || !option)
		throw appError("invalidOption");
	// A plan's "Pas aan" and "Vraag terug" are the note: Claude reads it.
	if (promptNoteRequired(item.kind, args.choiceIndex) && !args.comment?.trim())
		throw appError("noteRequired");
	const head = itemHeadSha(item);
	// A merge answer is always about one commit: no pinned head, no merge.
	if (item.kind === "merge" && (!head || args.headSha !== head))
		throw appError("headMoved");
	let via: Doc<"answers">["via"] = caller.clientId
		? (connectedVia ?? "view")
		: "app";
	if (needsRecentSignIn(item.kind)) via = await confirm(item);
	return storeAnswer(ctx, caller, item, args, via);
}

const ANSWER_ACTIONS: Partial<Record<Doc<"answers">["via"], string>> = {
	delegate: "answeredByDelegate",
	default: "answeredByDefault",
};

/**
 * Shared commit point after user confirmation, a matching delegation, a
 * default answer or a reversal. The default job has no caller: Helm acts.
 */
export async function storeAnswer(
	ctx: MutationCtx,
	caller: Pick<Caller, "userId" | "clientId">,
	item: Doc<"items">,
	args: Pick<
		AnswerArgs,
		"choiceIndex" | "headSha" | "comment" | "checkResults"
	>,
	via: Doc<"answers">["via"],
	extra?: Pick<Doc<"answers">, "ruleId" | "delegate" | "reverses">,
) {
	const option = item.options[args.choiceIndex];
	const now = Date.now();
	let checkResults: Doc<"answers">["checkResults"];
	if (args.checkResults) {
		const list = item.checks;
		const rows = args.checkResults;
		if (
			!list ||
			rows.length !== list.length ||
			overall(rows) !== args.choiceIndex ||
			rows.some((r, i) => r.id !== list[i].id) ||
			rows.reduce((sum, r) => sum + (r.comment?.length ?? 0), 0) >
				LIMITS.comment
		)
			throw appErrorInvalid();
		checkResults = snapshot(
			list,
			rows.map((r) => ({ ...r, comment: text(r.comment, LIMITS.comment) })),
		);
	}
	const answerId = await ctx.db.insert("answers", {
		checkResults,
		owner: caller.userId,
		itemId: item._id,
		choice: option.label,
		choiceIndex: args.choiceIndex,
		comment: text(args.comment, LIMITS.comment),
		headSha: args.headSha,
		via,
		...extra,
		at: now,
		waiting: true,
		clientId: item.origin.type === "mcp" ? item.origin.clientId : undefined,
	});
	// Whoever answers first wins; the default job, if any, is moot now.
	await cancelDefaultJob(ctx, item.defaultAnswer?.jobId);
	await ctx.db.patch(item._id, {
		status: "answered",
		answeredAt: now,
		updatedAt: nextVersion(item),
		...(item.defaultAnswer
			? { defaultAnswer: { ...item.defaultAnswer, jobId: undefined } }
			: {}),
	});
	await closedPost(ctx, item._id);
	await audit(ctx, {
		owner: caller.userId,
		actor: via === "default" ? "helm" : actorOf(caller),
		action: ANSWER_ACTIONS[via] ?? "answered",
		itemId: item._id,
		detail: extra?.ruleId ?? option.label,
	});
	await scheduleDeliveries(ctx, { ...item, status: "answered" }, answerId);
	const stored = await ctx.db.get(answerId);
	if (!stored) throw appError("notFound");
	return await publicAnswer(ctx, stored);
}

export async function requireDeviceSignature(
	ctx: MutationCtx,
	owner: string,
	item: Doc<"items">,
	input: {
		installationId: string;
		signature: string;
		signedAt: number;
		choiceIndex: number;
		headSha?: string;
		itemVersion: number;
	},
) {
	const device = await ctx.db
		.query("devices")
		.withIndex("by_owner_installation", (q) =>
			q.eq("owner", owner).eq("installationId", input.installationId),
		)
		.unique();
	if (!device?.publicKey) throw appError("deviceUnknown");
	const now = Date.now();
	if (!signatureRecent(input.signedAt, device.confirmedAt, now))
		// Too old to count: the phone signs again (APP-1048 contract).
		throw appError("recentSignInRequired");
	const valid = await verifyDeviceSignature({
		publicKey: device.publicKey,
		signature: input.signature,
		message: deviceAnswerMessage({
			itemId: item._id,
			choiceIndex: input.choiceIndex,
			headSha: input.headSha,
			itemVersion: input.itemVersion,
			signedAt: input.signedAt,
		}),
	});
	if (!valid) throw appError("deviceSignatureInvalid");
	// The window starts at the newest Face ID the server accepted, never at
	// a late delivery of an older one.
	await ctx.db.patch(device._id, {
		confirmedAt: Math.max(
			device.confirmedAt ?? 0,
			Math.min(input.signedAt, now),
		),
	});
}

/**
 * The Face ID window (APP-1048 contract): a signature counts when it is
 * fresh (within the clock skew), or when it was made inside the five
 * minutes since the server last accepted one from this device, so a queued
 * answer signed in that window still goes through. A signature cannot be
 * used twice: it signs the item's version, and answering closes the item.
 */
function signatureRecent(
	signedAt: number,
	confirmedAt: number | undefined,
	now: number,
): boolean {
	if (signedAt > now + CONFIRMATION_MAX_SKEW_MS) return false;
	if (now - signedAt <= CONFIRMATION_MAX_SKEW_MS) return true;
	return (
		confirmedAt !== undefined &&
		now - confirmedAt < RECENT_SIGN_IN_MS &&
		signedAt >= confirmedAt - CONFIRMATION_MAX_SKEW_MS
	);
}

/**
 * Stops an answer from counting: superseded, no longer waiting for an ack,
 * and its pending deliveries cancelled. `reversed` marks an answer given
 * on the user's behalf as reversed (rule stats, history, `reverses`).
 */
export async function withdrawAnswer(
	ctx: MutationCtx,
	answer: Doc<"answers">,
	now: number,
	reason: string,
	reversed: boolean,
) {
	await ctx.db.patch(answer._id, {
		supersededAt: now,
		waiting: false,
		...(reversed ? { reversedAt: now } : {}),
	});
	const deliveries = await ctx.db
		.query("deliveries")
		.withIndex("by_answer", (q) => q.eq("answerId", answer._id))
		.collect();
	// An attempt that is out keeps its claim, so its real outcome is
	// recorded; `deliveries.record` then stops any retry.
	for (const delivery of deliveries)
		if (delivery.state === "pending" && (delivery.claimedUntil ?? 0) <= now)
			await ctx.db.patch(delivery._id, {
				state: "failed",
				lastError: reason,
				nextAttemptAt: undefined,
				updatedAt: now,
			});
}

/** Whether any delivery of the answer failed for good. */
async function deliveryFailed(ctx: QueryCtx, answerId: Id<"answers">) {
	const deliveries = await ctx.db
		.query("deliveries")
		.withIndex("by_answer", (q) => q.eq("answerId", answerId))
		.collect();
	return deliveries.some((delivery) => delivery.state === "failed");
}

/** Puts an answered item back in the inbox, and decides its default again. */
export async function reopenItem(ctx: MutationCtx, item: Doc<"items">) {
	await ctx.db.patch(item._id, {
		status: "open",
		answeredAt: undefined,
		updatedAt: nextVersion(item),
	});
	await openedPost(ctx, item);
	await decideDefault(ctx, item._id);
}

/**
 * Puts an answered item back in the inbox ("Item heropenen", for example
 * after a delivery failed). The earlier answer stops counting; pending
 * deliveries of it are cancelled. App only.
 */
export const reopen = mutation({
	args: { itemId: v.id("items") },
	returns: publicItemValidator,
	handler: async (ctx, { itemId }) => {
		const caller = await requireAppCaller(ctx);
		const item = await ownItem(ctx, caller.userId, itemId);
		if (item.status !== "answered") throw appError("itemNotAnswered");
		// An applied or rejected setup proposal stays decided (APP-1176), and
		// Claude Code has acted on a prompt's answer (APP-1170).
		if (
			item.kind === "setup" ||
			item.kind === "ruleReview" ||
			isPromptKind(item.kind)
		)
			throw appError("itemClosed");
		await assertCanReopen(ctx, caller.userId, item._id, isPosted(item));
		const now = Date.now();
		const previous = await currentAnswer(ctx, item._id);
		// Reopening a behalf answer after its delivery failed is the recovery
		// path, and counts as reversing it; any other reopen does not.
		const reversed =
			previous !== null &&
			(previous.via === "delegate" || previous.via === "default") &&
			(await deliveryFailed(ctx, previous._id));
		if (previous)
			await withdrawAnswer(
				ctx,
				previous,
				now,
				"Cancelled: the item was reopened.",
				reversed,
			);
		if (previous && reversed)
			await audit(ctx, {
				owner: caller.userId,
				actor: "user",
				action: "answerReversed",
				itemId: item._id,
				detail: previous._id,
			});
		await reopenItem(ctx, item);
		await audit(ctx, {
			owner: caller.userId,
			actor: "user",
			action: "reopened",
			itemId: item._id,
		});
		const updated = await ctx.db.get(item._id);
		if (!updated) throw appError("notFound");
		return publicItem(updated);
	},
});

/**
 * The caller's open items, oldest wait first (Nu and the sections; MCP
 * `list_open_items`). Filter by section and app tag.
 */
export const listOpen = query({
	args: {
		section: v.optional(sectionValidator),
		app: v.optional(v.string()),
		limit: v.optional(v.number()),
	},
	returns: v.array(publicItemValidator),
	handler: async (ctx, args) => {
		const caller = await requireCaller(ctx);
		const app = appKeyOf(args.app);
		// The app filter reads its own index, so other apps' backlog never
		// fills the scan; the section filter then works within that app.
		const rows = app
			? (
					await ctx.db
						.query("items")
						.withIndex("by_owner_appKey_status", (q) =>
							q
								.eq("owner", caller.userId)
								.eq("appKey", app)
								.eq("status", "open"),
						)
						.take(MAX_OPEN_SCAN)
				).filter((item) => !args.section || item.section === args.section)
			: args.section
				? await ctx.db
						.query("items")
						.withIndex("by_owner_section_status", (q) =>
							q
								.eq("owner", caller.userId)
								.eq("section", args.section as Section)
								.eq("status", "open"),
						)
						.take(MAX_OPEN_SCAN)
				: await ctx.db
						.query("items")
						.withIndex("by_owner_status_created", (q) =>
							q.eq("owner", caller.userId).eq("status", "open"),
						)
						.take(MAX_OPEN_SCAN);
		const limit = Math.min(
			Math.max(1, Math.floor(args.limit ?? LIMITS.listPage)),
			LIMITS.listPage * 5,
		);
		// Reserve the first slots for real requests even when a provider filled the scan.
		if (
			!caller.clientId &&
			!args.app &&
			!args.section &&
			(rows.length === MAX_OPEN_SCAN || rows.length > limit)
		) {
			const personal = (type: "mcp" | "app") =>
				ctx.db
					.query("items")
					.withIndex("by_owner_status_origin_created", (q) =>
						q
							.eq("owner", caller.userId)
							.eq("status", "open")
							.eq("origin.type", type),
					)
					.take(limit);
			const uncertain = ctx.db
				.query("items")
				.withIndex("by_owner_status_origin_uncertainty", (q) =>
					q
						.eq("owner", caller.userId)
						.eq("status", "open")
						.eq("origin.type", "pull")
						.gt("uncertainty", undefined),
				)
				.take(MAX_OPEN_SCAN);
			const requests = (
				await Promise.all([personal("app"), personal("mcp"), uncertain])
			).flat();
			const ids = new Set(requests.map((item) => item._id));
			return [
				...requests.sort(
					(a, b) => publicItem(a).waitingSince - publicItem(b).waitingSince,
				),
				...rows.filter((row) => !ids.has(row._id)),
			]
				.slice(0, limit)
				.map(publicItem);
		}
		return rows
			.map(publicItem)
			.sort((a, b) => a.waitingSince - b.waitingSince)
			.slice(0, limit);
	},
});

/**
 * The items an agent or the recommendation answered on the owner's behalf,
 * newest such answer first, whatever happened after (reversed, reopened).
 * Reads on until `limit` items fit (APP-2175), within the read budget.
 */
async function behalfItems(
	ctx: QueryCtx,
	owner: string,
	limit: number,
	section: Section | undefined,
) {
	const answers = behalfAnswers(ctx, owner, 0);
	const seen = new Set<Id<"items">>();
	const rows: AnsweredRow[] = [];
	for await (const answer of answers) {
		if (await pageFull(ctx)) break;
		if (seen.has(answer.itemId)) continue;
		seen.add(answer.itemId);
		const item = await ctx.db.get(answer.itemId);
		if (!item || item.status === "open") continue;
		if (section && item.section !== section) continue;
		rows.push(await answeredRow(ctx, item));
		if (rows.length >= limit || (await pageFull(ctx))) break;
	}
	return rows;
}

/**
 * The closed items, most recently updated first, across the closed
 * statuses, read in small chunks so only what the page needs is read.
 */
async function closedItems(
	ctx: QueryCtx,
	owner: string,
	limit: number,
	section: Section | undefined,
) {
	const closedStatuses = ITEM_STATUSES.filter(
		(status): status is Exclude<ItemStatus, "open"> => status !== "open",
	);
	const streams = closedStatuses.map((status) =>
		ctx.db
			.query("items")
			.withIndex("by_owner_status_updated", (q) =>
				q.eq("owner", owner).eq("status", status),
			)
			.order("desc"),
	);
	const rows: AnsweredRow[] = [];
	for await (const item of mergeDesc(streams, (item: Doc<"items">) => ({
		value: item.updatedAt,
		creation: item._creationTime,
	}))) {
		if (await pageFull(ctx)) break;
		if (section && item.section !== section) continue;
		rows.push(await answeredRow(ctx, item));
		if (rows.length >= limit || (await pageFull(ctx))) break;
	}
	return rows;
}

type AnsweredRow = {
	item: Doc<"items">;
	current: Awaited<ReturnType<typeof publicAnswer>> | null;
	deliveries: Doc<"deliveries">[];
};

/** A Beantwoord row's own reads, including its rule and deliveries. */
async function answeredRow(
	ctx: QueryCtx,
	item: Doc<"items">,
): Promise<AnsweredRow> {
	const current = await currentAnswer(ctx, item._id);
	const deliveries = current
		? await ctx.db
				.query("deliveries")
				.withIndex("by_answer", (q) => q.eq("answerId", current._id))
				.collect()
		: [];
	return {
		item,
		current: current ? await publicAnswer(ctx, current) : null,
		deliveries,
	};
}

/**
 * Items the caller answered or that closed, newest first (Beantwoord), each
 * with its current answer and how its deliveries went. "Namens jou" orders
 * by the answer given on the user's behalf. At most `LIMITS.listPage` rows, so
 * a smaller page is always the start of a larger one.
 */
export const listAnswered = query({
	args: {
		section: v.optional(sectionValidator),
		limit: v.optional(v.number()),
		/** "Namens jou": only items once answered by a delegate or by default. */
		behalf: v.optional(v.boolean()),
	},
	returns: v.array(
		v.object({
			item: publicItemValidator,
			answer: v.union(publicAnswerValidator, v.null()),
			/** The current answer's deliveries, for Beantwoord's rows. */
			deliveries: v.array(publicDeliveryValidator),
			state: v.union(
				v.literal("done"),
				v.literal("pending"),
				v.literal("failed"),
				v.literal("closed"),
			),
		}),
	),
	handler: async (ctx, args) => {
		const caller = await requireCaller(ctx);
		const limit = Math.min(
			Math.max(1, Math.floor(args.limit ?? 50)),
			LIMITS.listPage,
		);

		const rows = args.behalf
			? await behalfItems(ctx, caller.userId, limit, args.section)
			: await closedItems(ctx, caller.userId, limit, args.section);
		return rows.map(({ item, current, deliveries }) => {
			const state: "done" | "pending" | "failed" | "closed" = !current
				? "closed"
				: deliveries.some((d) => d.state === "failed")
					? "failed"
					: deliveries.some((d) => d.state === "pending")
						? "pending"
						: "done";
			return {
				item: publicItem(item),
				answer: current,
				deliveries: deliveries.map(publicDelivery),
				state,
			};
		});
	},
});

/** One item with its current answer and that answer's deliveries (MCP `get_item`). */
export const get = query({
	/** Any text: see `ownItem`. */
	args: { itemId: v.string() },
	returns: v.object({
		item: publicItemValidator,
		answer: v.union(publicAnswerValidator, v.null()),
		deliveries: v.array(publicDeliveryValidator),
		/** On a manual item prepared in T3: the thread request (APP-1099). */
		threadStart: v.optional(publicThreadStartValidator),
		/** On a setup item: its state and what approving created (APP-1176). */
		setup: v.optional(agentSetupValidator),
		/** Notes without an answer, oldest first (APP-1833). */
		notes: v.array(publicNoteValidator),
		/**
		 * Answers the user reversed, oldest first: given on their behalf and
		 * replaced or sent back to Nu (APP-1623).
		 */
		reversed: v.optional(v.array(publicAnswerValidator)),
	}),
	handler: async (ctx, { itemId }) => {
		const caller = await requireCaller(ctx);
		const item = await ownItem(ctx, caller.userId, itemId);
		const all = await ctx.db
			.query("answers")
			.withIndex("by_item", (q) => q.eq("itemId", item._id))
			.collect();
		const current = all.find((a) => a.supersededAt === undefined) ?? null;
		const reversed = all.filter((a) => a.reversedAt !== undefined);
		const deliveries = current
			? await ctx.db
					.query("deliveries")
					.withIndex("by_answer", (q) => q.eq("answerId", current._id))
					.collect()
			: [];
		const start =
			item.kind === "hands" ? await threadStartOf(ctx, item._id) : null;
		const setup =
			item.kind === "setup"
				? await agentSetupOf(ctx, caller.userId, item._id)
				: null;
		return {
			item: publicItem(item),
			answer: current ? await publicAnswer(ctx, current) : null,
			deliveries: deliveries.map(publicDelivery),
			notes: (await notesOf(ctx, item._id)).map(publicNote),
			...(start ? { threadStart: publicThreadStart(start) } : {}),
			...(setup ? { setup } : {}),
			...(reversed.length
				? {
						reversed: await Promise.all(
							reversed.map((a) => publicAnswer(ctx, a)),
						),
					}
				: {}),
		};
	},
});

/** Counts per section for the navigation and the Live Activity. */
export const counts = query({
	args: {},
	returns: v.object({
		open: v.number(),
		blocking: v.number(),
		oldest: v.union(v.number(), v.null()),
		perSection: v.array(
			v.object({ section: sectionValidator, open: v.number() }),
		),
	}),
	handler: async (ctx) => {
		const caller = await requireCaller(ctx);
		const rows = await ctx.db
			.query("items")
			.withIndex("by_owner_status_created", (q) =>
				q.eq("owner", caller.userId).eq("status", "open"),
			)
			.take(MAX_OPEN_SCAN);
		const perSection = new Map<Section, number>();
		let oldest: number | null = null;
		for (const item of rows) {
			perSection.set(item.section, (perSection.get(item.section) ?? 0) + 1);
			const since = item.sourceCreatedAt ?? item.createdAt;
			if (oldest === null || since < oldest) oldest = since;
		}
		return {
			open: rows.length,
			blocking: rows.filter((item) => item.blocksWork).length,
			oldest,
			perSection: [...perSection].map(([section, open]) => ({ section, open })),
		};
	},
});

export type ItemId = Id<"items">;
