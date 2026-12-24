import type { ServerErrorCode } from "@helm/core/errors";
import {
	CONFIRMATION_MAX_SKEW_MS,
	DEFAULT_MAX_MINUTES,
	DEFAULT_MIN_MINUTES,
	deviceRuleMessage,
	ITEM_STATUSES,
	LIMITS,
} from "@helm/core/model";
import { STATS_CAP, STATS_WEEKS, weeksUntil } from "@helm/core/rule-review";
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
import { requireRecentSignIn } from "./lib/recentSignIn";
import { closeReviewsOf } from "./lib/ruleReviews";
import { ruleStats, ruleStatsValidator } from "./lib/ruleStats";
import {
	answerViaValidator,
	delegateValidator,
	ruleFields,
	ruleRecord,
} from "./lib/validators";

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

/** The owner's IANA zone, for owner-local weeks. */
export async function ownerZone(ctx: QueryCtx, owner: string) {
	const profile = await ctx.db
		.query("profiles")
		.withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", owner))
		.unique();
	return profile?.timezone;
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
 * One rule's stats (APP-1624): the last 4 owner-local weeks, the current one
 * last, so "Deze week" and "Laatste 4 weken" share one read. An off rule
 * keeps its stats. Per rule, not in `list`, so each read stays bounded by
 * its own cap ("1000+") however many rules the owner has.
 */
export const stats = query({
	args: {
		id,
		/**
		 * Unused by the query; clients change it every 15 minutes, so a view
		 * that stays open rolls over into the new owner-local week.
		 */
		tick: v.optional(v.number()),
	},
	/** Null for a rule that is gone or not the caller's: a live view outlives a delete. */
	returns: v.union(ruleStatsValidator, v.null()),
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		const rule = await ctx.db.get(args.id);
		if (!rule || rule.owner !== caller.userId) return null;
		const weeks = weeksUntil(
			Date.now(),
			await ownerZone(ctx, caller.userId),
			STATS_WEEKS,
		);
		return ruleStats(ctx, caller.userId, rule._id, weeks, STATS_CAP);
	},
});

/** How many recent answers the rule detail shows. */
const RECENT_ANSWERS = 5;

/**
 * "Laatste antwoorden" on the rule detail (V4): the newest answers given
 * under the rule, each with the user's own answer when they reversed it.
 */
export const recentAnswers = query({
	args: { id },
	returns: v.array(
		v.object({
			id: v.id("answers"),
			itemId: v.id("items"),
			title: v.string(),
			choice: v.string(),
			via: answerViaValidator,
			at: v.number(),
			reversed: v.boolean(),
			/** The user's own choice that replaced it; absent when sent back to Nu. */
			replacement: v.optional(v.string()),
		}),
	),
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		// A deleted rule's open detail reads no answers instead of throwing.
		const rule = await ctx.db.get(args.id);
		if (!rule || rule.owner !== caller.userId) return [];
		const rows = await ctx.db
			.query("answers")
			.withIndex("by_owner_rule_at", (q) =>
				q.eq("owner", caller.userId).eq("ruleId", rule._id),
			)
			.order("desc")
			.take(RECENT_ANSWERS);
		return Promise.all(
			rows.map(async (answer) => {
				const item = await ctx.db.get(answer.itemId);
				let replacement: string | undefined;
				if (answer.reversedAt !== undefined) {
					const later = await ctx.db
						.query("answers")
						.withIndex("by_item", (q) => q.eq("itemId", answer.itemId))
						.collect();
					replacement = later.find((a) => a.reverses === answer._id)?.choice;
				}
				return {
					id: answer._id,
					itemId: answer.itemId,
					title: item?.title ?? "",
					choice: answer.choice,
					via: answer.via,
					at: answer.at,
					reversed: answer.reversedAt !== undefined,
					replacement,
				};
			}),
		);
	},
});

// Keep the picker bounded even when a source imports a large issue history.
async function choices(ctx: QueryCtx, owner: string) {
	const agents = new Map<string, string>();
	const apps = new Set<string>();
	const groups = await Promise.all(
		ITEM_STATUSES.map((status) =>
			ctx.db
				.query("items")
				.withIndex("by_owner_status_origin_created", (q) =>
					q.eq("owner", owner).eq("status", status).eq("origin.type", "mcp"),
				)
				.order("desc")
				.take(100),
		),
	);
	for (const { origin, appKey } of groups
		.flat()
		.sort((a, b) => b.createdAt - a.createdAt)) {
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

export const proof = v.object({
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
/**
 * Checks the iPhone's Face ID signature over `args` (the device key), the
 * stand-in for a recent sign-in on a sensitive rule change. Consumes the
 * signed timestamp, so a signature works once.
 */
export async function confirmDevice(
	ctx: MutationCtx,
	owner: string,
	args: unknown,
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
	if (
		(answerer.type === "agent" && !known.has(answerer.clientId)) ||
		match.askers?.some((a) => !known.has(a))
	)
		throw appError("invalidInput");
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
		await closeReviewsOf(ctx, owner, id);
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
			item?.status !== "open" ||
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
