import type { ServerErrorCode } from "@helm/core/errors";
import {
	CONFIRMATION_MAX_SKEW_MS,
	DEFAULT_MAX_MINUTES,
	DEFAULT_MIN_MINUTES,
	deviceRuleMessage,
	ITEM_STATUSES,
	LIMITS,
} from "@helm/core/model";
import { getDocumentSize, type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	type ActionCtx,
	action,
	internalMutation,
	internalQuery,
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

// Keep the existing 100-per-status window for small posts. Fetch four
// at a time: legacy URLs can make a single item larger than 500 KiB.
// Stop before the next batch at 11 MiB. Four maximum-size documents
// leave another MiB for auth, the edited rule and bookkeeping.
const CHUNK = 4;
async function* posts(
	ctx: QueryCtx,
	owner: string,
	status: Doc<"items">["status"],
) {
	const index = () => ctx.db.query("items");
	let rows = await index()
		.withIndex("by_owner_status_origin_created", (q) =>
			q.eq("owner", owner).eq("status", status).eq("origin.type", "mcp"),
		)
		.order("desc")
		.take(CHUNK);
	for (let read = 0; rows.length; ) {
		yield rows;
		read += rows.length;
		const last = rows.at(-1);
		if (!last || rows.length < CHUNK || read >= 100) return;
		// Continue through ties before moving to an older timestamp.
		rows = await index()
			.withIndex("by_owner_status_origin_created", (q) =>
				q
					.eq("owner", owner)
					.eq("status", status)
					.eq("origin.type", "mcp")
					.eq("createdAt", last.createdAt)
					.lt("_creationTime", last._creationTime),
			)
			.order("desc")
			.take(CHUNK);
		if (rows.length < CHUNK)
			rows.push(
				...(await index()
					.withIndex("by_owner_status_origin_created", (q) =>
						q
							.eq("owner", owner)
							.eq("status", status)
							.eq("origin.type", "mcp")
							.lt("createdAt", last.createdAt),
					)
					.order("desc")
					.take(CHUNK - rows.length)),
			);
	}
}

async function choices(ctx: QueryCtx, owner: string, existing: Rule[]) {
	const agents = new Map<string, string>();
	const apps = new Set<string>();
	let remaining = 11 * 1024 * 1024;
	for (const rule of existing) remaining -= getDocumentSize(rule);
	const streams = ITEM_STATUSES.map((status) => posts(ctx, owner, status));
	const recent: Pick<Doc<"items">, "origin" | "appKey" | "createdAt">[] = [];
	while (streams.length && remaining > 0) {
		const stream = streams.shift();
		if (!stream) break;
		const batch = await stream.next();
		if (batch.done) continue;
		for (const row of batch.value) {
			remaining -= getDocumentSize(row);
			recent.push({
				origin: row.origin,
				appKey: row.appKey,
				createdAt: row.createdAt,
			});
		}
		streams.push(stream);
	}
	for (const { origin, appKey } of recent.sort(
		(a, b) => b.createdAt - a.createdAt,
	)) {
		if (origin.type !== "mcp") continue;
		if (!agents.has(origin.clientId))
			agents.set(origin.clientId, origin.agent ?? origin.clientId);
		if (appKey) apps.add(appKey);
	}
	// Old rules must remain editable when their original posts age out of the picker.
	for (const { answerer, match } of existing) {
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
		return choices(
			ctx,
			caller.userId,
			await rules(ctx, caller.userId).collect(),
		);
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
// Answer snapshots can be large. Read at most twelve documents per
// transaction, independent of the picker, so save sees the same posts as
// options. Only the server supplies these owner-scoped historical IDs.
export const historicalAgents = internalQuery({
	args: { clientIds: v.array(v.string()) },
	returns: v.array(v.string()),
	handler: async (ctx, { clientIds }) => {
		const { userId } = await requireAppCaller(ctx);
		const known = [];
		for (const clientId of clientIds) {
			const previous = await ctx.db
				.query("answers")
				.withIndex("by_owner_client_at", (q) =>
					q.eq("owner", userId).eq("clientId", clientId),
				)
				.first();
			if (previous) known.push(clientId);
		}
		return known;
	},
});

async function submit(
	ctx: ActionCtx,
	caller: Caller,
	args: Infer<typeof change>,
	sessionToken?: string,
	device?: Infer<typeof proof>,
): Promise<Id<"delegationRules">> {
	if (sessionToken) await requireRecentSignIn(sessionToken, caller.userId);
	const historical: string[] = [];
	if (!("enabled" in args)) {
		if ((args.match.askers?.length ?? 0) > 100) throw appError("invalidInput");
		const named = new Set(args.match.askers);
		if (args.answerer.type === "agent") named.add(args.answerer.clientId);
		const ids = [...named];
		for (let i = 0; i < ids.length; i += 12) {
			historical.push(
				...(await ctx.runQuery(internal.delegation.historicalAgents, {
					clientIds: ids.slice(i, i + 12),
				})),
			);
		}
	}
	return ctx.runMutation(internal.delegation.applyChange, {
		historical,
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
	historical: string[],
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
	const existing = await rules(ctx, owner).collect();
	const unknown = new Set(match.askers);
	if (answerer.type === "agent") unknown.add(answerer.clientId);
	for (const id of historical) unknown.delete(id);
	if (unknown.size) {
		const { agents } = await choices(ctx, owner, existing);
		for (const { clientId } of agents) unknown.delete(clientId);
		if (unknown.size) throw appError("invalidInput");
	}
	for (const rule of existing) {
		if (rule._id !== args.id && rule.name.toLowerCase() === name.toLowerCase())
			throw appError("nameTaken");
	}
	const apps = match.apps?.map((a) =>
		requiredText(a, LIMITS.app).toLowerCase(),
	);
	if (apps && new Set(apps).size !== apps.length)
		throw appError("invalidInput");
	if (!args.id) assertCanAddRule(existing.length);
	return { name, answerer, allowHighMerge, match: { ...match, apps } };
}

export const applyChange = internalMutation({
	args: {
		args: change,
		historical: v.array(v.string()),
		recent: v.boolean(),
		proof: v.optional(proof),
	},
	returns: id,
	handler: async (ctx, { args, historical, recent, proof }) => {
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
				waitFrom:
					args.enabled === old.enabled ? (old.waitFrom ?? old.updatedAt) : now,
				disabledAt: args.enabled ? undefined : now,
				updatedAt: now,
			});
			if (!args.enabled) action = "ruleDisabled";
		} else {
			const fields = await validate(ctx, owner, args, historical);
			if (sensitive(fields) && !recent)
				await confirmDevice(ctx, owner, args, proof);
			if (old) {
				ruleId = old._id;
				const unchanged =
					JSON.stringify(old.match) === JSON.stringify(fields.match) &&
					old.answerer.type === "default" &&
					fields.answerer.type === "default" &&
					old.answerer.afterMinutes === fields.answerer.afterMinutes;
				await ctx.db.patch(ruleId, {
					...fields,
					updatedAt: now,
					waitFrom: unchanged ? (old.waitFrom ?? old.updatedAt) : now,
				});
			} else {
				action = "ruleCreated";
				await refuseIfDeleted(ctx, owner);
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
		// A test item is not there for an agent (APP-2270).
		if (!item || item.owner !== userId || item.isTestData)
			return refuse(ctx, caller, "notFound");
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
			at > Date.now() ||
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
