import type { ServerErrorCode } from "@helm/core/errors";
import {
	CONFIRMATION_MAX_SKEW_MS,
	DEFAULT_MAX_MINUTES,
	DEFAULT_MIN_MINUTES,
	deviceRuleMessage,
	ITEM_STATUSES,
	LIMITS,
} from "@helm/core/model";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	type ActionCtx,
	action,
	internalMutation,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "./_generated/server";
import { itemHeadSha, storeAnswer } from "./items";
import { refuseIfDeleted } from "./lib/accountDeletion";
import { type Caller, requireAppCaller, requireCaller } from "./lib/auth";
import { verifyDeviceSignature } from "./lib/crypto";
import {
	behalfReversed,
	decideDefault,
	defaultAt,
	defaultKindAllowed,
	defaultRuleFor,
	matches,
	recommendedIndex,
	redecideDefaults,
	redecidePage as redecideItems,
} from "./lib/delegation";
import { appError } from "./lib/errors";
import {
	actorOf,
	audit,
	publicAnswerValidator,
	requiredText,
} from "./lib/items";
import { assertCanAddRule } from "./lib/limits";
import { type Cursor, chunkedDesc, mergeDesc } from "./lib/merge";
import { requireRecentSignIn } from "./lib/recentSignIn";
import { delegateValidator, ruleFields, ruleRecord } from "./lib/validators";

type Rule = Doc<"delegationRules">;
const id = v.id("delegationRules");
function rules(ctx: QueryCtx, owner: string) {
	return ctx.db
		.query("delegationRules")
		.withIndex("by_owner", (q) => q.eq("owner", owner));
}
async function owned(ctx: QueryCtx, owner: string, id: Id<"delegationRules">) {
	const rule = await ctx.db.get(id);
	if (!rule || rule.owner !== owner) throw appError("notFound");
	return rule;
}

export const list = query({
	args: {},
	returns: v.array(
		v.object({ ...ruleRecord, _id: id, _creationTime: v.number() }),
	),
	handler: async (ctx) => {
		const caller = await requireAppCaller(ctx);
		return rules(ctx, caller.userId).collect();
	},
});

/**
 * Posted items the picker reads, newest first across statuses (APP-2120). A
 * worst-case item is about 110 KB, so this stays near 11 MB, under Convex's
 * 16 MiB transaction read limit, also inside `save`. Agents seen only
 * before these posts stay known through their rules and, in `save`,
 * through an answered post; an agent with only older unanswered posts
 * drops out of the picker until it posts again.
 */
const CHOICE_ITEM_READS = 100;
const CHOICE_CHUNK = 10;

const byCreated = (item: Doc<"items">): Cursor => ({
	value: item.createdAt,
	creation: item._creationTime,
});

// Keep the picker bounded even when a source imports a large issue history.
async function choices(ctx: QueryCtx, owner: string) {
	const agents = new Map<string, string>();
	const apps = new Set<string>();
	const streams = ITEM_STATUSES.map((status) =>
		chunkedDesc(
			{
				first: (n) =>
					ctx.db
						.query("items")
						.withIndex("by_owner_status_origin_created", (q) =>
							q
								.eq("owner", owner)
								.eq("status", status)
								.eq("origin.type", "mcp"),
						)
						.order("desc")
						.take(n),
				ties: (after, n) =>
					ctx.db
						.query("items")
						.withIndex("by_owner_status_origin_created", (q) =>
							q
								.eq("owner", owner)
								.eq("status", status)
								.eq("origin.type", "mcp")
								.eq("createdAt", after.value)
								.lt("_creationTime", after.creation),
						)
						.order("desc")
						.take(n),
				older: (after, n) =>
					ctx.db
						.query("items")
						.withIndex("by_owner_status_origin_created", (q) =>
							q
								.eq("owner", owner)
								.eq("status", status)
								.eq("origin.type", "mcp")
								.lt("createdAt", after.value),
						)
						.order("desc")
						.take(n),
			},
			byCreated,
			CHOICE_CHUNK,
		),
	);
	// Each stream reads at most one chunk past what it yielded.
	let budget = CHOICE_ITEM_READS - streams.length * CHOICE_CHUNK;
	for await (const { origin, appKey } of mergeDesc(streams, byCreated)) {
		if (--budget < 0) break;
		if (origin.type !== "mcp") continue;
		if (!agents.has(origin.clientId))
			agents.set(origin.clientId, origin.agent ?? origin.clientId);
		if (appKey) apps.add(appKey);
	}
	// Old rules must remain editable when their original posts age out of the picker.
	for await (const { answerer, match } of rules(ctx, owner)) {
		if (answerer.type === "agent" && !agents.has(answerer.clientId))
			agents.set(answerer.clientId, answerer.name);
		for (const id of match.askers ?? [])
			if (!agents.has(id)) agents.set(id, id);
		for (const app of match.apps ?? []) apps.add(app);
	}
	return {
		agents: Array.from(agents, ([clientId, name]) => ({ clientId, name })),
		apps: [...apps].sort(),
	};
}
export const options = query({
	args: {},
	returns: v.object({
		agents: v.array(delegateValidator),
		apps: v.array(v.string()),
	}),
	handler: async (ctx) => {
		const caller = await requireAppCaller(ctx);
		return choices(ctx, caller.userId);
	},
});

const proof = v.object({
	installationId: v.string(),
	signature: v.string(),
	signedAt: v.number(),
});
const confirmation = {
	proof: v.optional(proof),
	sessionToken: v.optional(v.string()),
};
const draft = v.object({
	...ruleFields,
	id: v.optional(id),
	updatedAt: v.optional(v.number()),
});
const toggle = v.object({ id, updatedAt: v.number(), enabled: v.boolean() });
const change = v.union(draft, toggle);
async function submit(
	ctx: ActionCtx,
	caller: Caller,
	args: Infer<typeof change>,
	sessionToken?: string,
	device?: Infer<typeof proof>,
): Promise<Id<"delegationRules">> {
	if (sessionToken) await requireRecentSignIn(sessionToken, caller.userId);
	return ctx.runMutation(internal.delegation.applyChange, {
		args,
		recent: !!sessionToken,
		proof: device,
	});
}
export const save = action({
	args: { ...draft.fields, ...confirmation },
	returns: id,
	handler: async (ctx, input) => {
		const caller = await requireAppCaller(ctx);
		const { sessionToken, proof, ...args } = input;
		return submit(ctx, caller, args, sessionToken, proof);
	},
});
export const setEnabled = action({
	args: { ...toggle.fields, ...confirmation },
	returns: id,
	handler: async (ctx, input) => {
		const caller = await requireAppCaller(ctx);
		const { sessionToken, proof, ...args } = input;
		return submit(ctx, caller, args, sessionToken, proof);
	},
});

function sensitive(rule: Pick<Rule, "match" | "allowHighMerge">) {
	return (
		rule.allowHighMerge ||
		rule.match.sections.some((s) => s === "merge" || s === "release")
	);
}
async function confirmDevice(
	ctx: MutationCtx,
	owner: string,
	args: Infer<typeof change>,
	device?: Infer<typeof proof>,
) {
	if (!device) throw appError("recentSignInRequired");
	const { installationId, signature, signedAt } = device;
	const row = await ctx.db
		.query("devices")
		.withIndex("by_owner_installation", (q) =>
			q.eq("owner", owner).eq("installationId", installationId),
		)
		.unique();
	if (!row?.publicKey) throw appError("deviceUnknown");
	// A create has no previous rule version. Consume its signed timestamp once.
	if (
		!Number.isSafeInteger(signedAt) ||
		Math.abs(Date.now() - signedAt) > CONFIRMATION_MAX_SKEW_MS ||
		signedAt <= (row.confirmedAt ?? 0)
	)
		throw appError("recentSignInRequired");
	if (
		!(await verifyDeviceSignature({
			publicKey: row.publicKey,
			signature,
			message: deviceRuleMessage(args, signedAt),
		}))
	)
		throw appError("deviceSignatureInvalid");
	await ctx.db.patch(row._id, { confirmedAt: signedAt });
}

async function validate(
	ctx: MutationCtx,
	owner: string,
	args: Infer<typeof draft>,
) {
	const name = requiredText(args.name, LIMITS.name);
	const { match, allowHighMerge } = args;
	let { answerer } = args;
	for (const values of [match.sections, match.askers, match.apps]) {
		if (
			values &&
			(!values.length ||
				values.length > 100 ||
				new Set(values).size !== values.length)
		)
			throw appError("invalidInput");
	}
	if (
		allowHighMerge &&
		(!match.sections.includes("merge") || match.maxTier !== "high")
	)
		throw appError("invalidInput");
	if (answerer.type === "default") {
		const n = answerer.afterMinutes;
		if (
			sensitive(args) ||
			!Number.isInteger(n) ||
			n < DEFAULT_MIN_MINUTES ||
			n > DEFAULT_MAX_MINUTES
		)
			throw appError("invalidInput");
	} else
		answerer = { ...answerer, name: requiredText(answerer.name, LIMITS.name) };
	const known = new Set(
		(await choices(ctx, owner)).agents.map((a) => a.clientId),
	);
	// Past the picker's newest posts, an agent whose post was ever answered
	// is still known: one small answer row says so.
	const isKnown = async (clientId: string) =>
		known.has(clientId) ||
		(await ctx.db
			.query("answers")
			.withIndex("by_owner_client_at", (q) =>
				q.eq("owner", owner).eq("clientId", clientId),
			)
			.first()) !== null;
	const named = [
		...(answerer.type === "agent" ? [answerer.clientId] : []),
		...(match.askers ?? []),
	];
	for (const clientId of named)
		if (!(await isKnown(clientId))) throw appError("invalidInput");
	for await (const rule of rules(ctx, owner)) {
		if (rule._id !== args.id && rule.name.toLowerCase() === name.toLowerCase())
			throw appError("nameTaken");
	}
	const apps = match.apps?.map((a) =>
		requiredText(a, LIMITS.app).toLowerCase(),
	);
	if (apps && new Set(apps).size !== apps.length)
		throw appError("invalidInput");
	return { name, answerer, allowHighMerge, match: { ...match, apps } };
}

export const applyChange = internalMutation({
	args: { args: change, recent: v.boolean(), proof: v.optional(proof) },
	returns: id,
	handler: async (ctx, { args, recent, proof }) => {
		const { userId: owner } = await requireAppCaller(ctx);
		const old = args.id ? await owned(ctx, owner, args.id) : undefined;
		if (old?.updatedAt !== args.updatedAt) throw appError("itemChanged");
		const now = Math.max(Date.now(), (old?.updatedAt ?? 0) + 1);
		let ruleId: Id<"delegationRules">;
		let action = "ruleChanged";
		if ("enabled" in args) {
			if (!old) throw appError("notFound");
			if (args.enabled && sensitive(old) && !recent)
				await confirmDevice(ctx, owner, args, proof);
			ruleId = old._id;
			await ctx.db.patch(ruleId, {
				enabled: args.enabled,
				disabledAt: args.enabled ? undefined : now,
				updatedAt: now,
			});
			if (!args.enabled) action = "ruleDisabled";
		} else {
			const fields = await validate(ctx, owner, args);
			if (sensitive(fields) && !recent)
				await confirmDevice(ctx, owner, args, proof);
			if (old) {
				ruleId = old._id;
				await ctx.db.patch(ruleId, { ...fields, updatedAt: now });
			} else {
				action = "ruleCreated";
				await refuseIfDeleted(ctx, owner);
				await assertCanAddRule(ctx, owner);
				ruleId = await ctx.db.insert("delegationRules", {
					...fields,
					owner,
					enabled: true,
					createdAt: now,
					updatedAt: now,
				});
			}
		}
		await audit(ctx, { owner, actor: "user", action, detail: ruleId });
		await redecideDefaults(ctx, owner);
		return ruleId;
	},
});

export const remove = mutation({
	args: { id },
	returns: v.null(),
	handler: async (ctx, { id }) => {
		const { userId: owner } = await requireAppCaller(ctx);
		await owned(ctx, owner, id);
		await ctx.db.delete(id);
		await audit(ctx, {
			owner,
			actor: "user",
			action: "ruleDeleted",
			detail: id,
		});
		await redecideDefaults(ctx, owner);
		return null;
	},
});

const answerArgs = {
	itemVersion: v.number(),
	/** Any text: a malformed id is `notFound`, like a missing one. */
	itemId: v.string(),
	choiceIndex: v.number(),
	reason: v.string(),
	headSha: v.optional(v.string()),
};
type Answer = Infer<typeof publicAnswerValidator>;

// Return refusals across the transaction boundary so the audit survives the error.
export const answerForUser = action({
	args: answerArgs,
	returns: publicAnswerValidator,
	handler: async (ctx, args): Promise<Answer> => {
		const caller = await requireCaller(ctx);
		if (!caller.clientId) throw appError("connectedAppRefused");
		const result = await ctx.runMutation(internal.delegation.decide, args);
		if ("error" in result) throw appError(result.error);
		return result;
	},
});

async function refuse(
	ctx: MutationCtx,
	caller: Caller,
	error: ServerErrorCode,
	itemId?: Id<"items">,
) {
	await audit(ctx, {
		owner: caller.userId,
		actor: actorOf(caller),
		action: "delegateRefused",
		itemId,
		detail: error,
	});
	return { error };
}

export const decide = internalMutation({
	args: answerArgs,
	handler: async (ctx, args): Promise<Answer | { error: ServerErrorCode }> => {
		const caller = await requireCaller(ctx);
		const { userId, clientId } = caller;
		if (!clientId) throw appError("connectedAppRefused");
		const id = ctx.db.normalizeId("items", args.itemId);
		const item = id && (await ctx.db.get(id));
		if (!item || item.owner !== userId) return refuse(ctx, caller, "notFound");
		const deny = (code: ServerErrorCode) => refuse(ctx, caller, code, item._id);
		if (item.status !== "open") return deny("itemClosed");
		if (item.origin.type === "mcp" && item.origin.clientId === clientId)
			return deny("delegateOwnItem");
		// The user reversed an answer on their behalf here: only they decide.
		if (await behalfReversed(ctx, item._id)) return deny("delegateNotAllowed");
		// A pinned commit does not pin the question or the order of its options.
		if (args.itemVersion !== item.updatedAt) return deny("itemChanged");
		const reason = args.reason.trim();
		if (!reason || reason.length > LIMITS.comment) return deny("invalidInput");
		if (!Number.isInteger(args.choiceIndex) || !item.options[args.choiceIndex])
			return deny("invalidOption");
		if (
			item.kind === "merge" &&
			(!args.headSha || args.headSha !== itemHeadSha(item))
		)
			return deny("headMoved");
		const candidates = ctx.db
			.query("delegationRules")
			.withIndex("by_owner_client", (q) =>
				q.eq("owner", userId).eq("answerer.clientId", clientId),
			);
		for await (const rule of candidates) {
			if (rule.answerer.type !== "agent" || !matches(rule, item)) continue;
			return storeAnswer(
				ctx,
				caller,
				item,
				{
					choiceIndex: args.choiceIndex,
					comment: reason,
					headSha: item.kind === "merge" ? args.headSha : undefined,
				},
				"delegate",
				{ ruleId: rule._id, delegate: { clientId, name: rule.answerer.name } },
			);
		}
		return deny("delegateNotAllowed");
	},
});

/** One scheduled page of `redecideDefaults`. */
export const redecidePage = internalMutation({
	args: {
		owner: v.string(),
		origin: v.union(v.literal("mcp"), v.literal("app")),
		cursor: v.union(v.string(), v.null()),
	},
	returns: v.null(),
	handler: async (ctx, { owner, origin, cursor }) => {
		await redecideItems(ctx, owner, origin, cursor);
		return null;
	},
});

/**
 * Answers an item with its recommendation once its wait passed
 * (`decideDefault` scheduled it). Checks everything again: a later decision,
 * a rule change or the user's own answer makes this job a no-op. Convex
 * mutations are serializable, so exactly one answer wins.
 */
export const answerByDefault = internalMutation({
	args: { itemId: v.id("items"), ruleId: id, at: v.number() },
	returns: v.null(),
	handler: async (ctx, { itemId, ruleId, at }) => {
		const item = await ctx.db.get(itemId);
		const planned = item?.defaultAnswer;
		if (
			!item ||
			item.status !== "open" ||
			planned?.at !== at ||
			planned.ruleId !== ruleId ||
			!defaultKindAllowed(item.kind)
		)
			return null;
		// This job runs now: drop it from the plan first, so nothing below tries
		// to cancel the running job (Convex refuses a job cancelling itself).
		const current = { ...planned, jobId: undefined };
		await ctx.db.patch(item._id, { defaultAnswer: current });
		const choiceIndex = recommendedIndex(item);
		const rule = await defaultRuleFor(ctx, item);
		// The shortest matching rule with its current wait decides the time; a
		// rule change the sweep missed makes this job stale, so decide again.
		if (
			choiceIndex === undefined ||
			rule?._id !== ruleId ||
			defaultAt(item, planned.afterMinutes, rule) !== at
		) {
			await decideDefault(ctx, item._id);
			return null;
		}
		await storeAnswer(
			ctx,
			{ userId: item.owner },
			{ ...item, defaultAnswer: current },
			{ choiceIndex },
			"default",
			{ ruleId },
		);
		return null;
	},
});
