import { refUrl, webUrl } from "@helm/core/ref-url";
import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { isDeleted } from "./accountDeletion";
import type { Caller } from "./auth";
import { appError } from "./errors";
import {
	ackOutcomeValidator,
	answerViaValidator,
	checks,
	deliveryStateValidator,
	fallback,
	itemIssueValidator,
	itemKindValidator,
	itemStatusValidator,
	linkValidator,
	optionValidator,
	type postedCallbackValidator,
	refValidator,
	resolveOutcomeValidator,
	routeActionTypeValidator,
	sectionValidator,
	snapshots,
	type storedCallbackValidator,
	tierValidator,
} from "./validators";

/**
 * An item the caller owns, or `notFound` for a missing one and another user's
 * alike. An agent's id may be any text: production hides argument validation
 * errors, so a malformed id is checked here and is `notFound` too.
 */
export async function ownItem(
	ctx: QueryCtx | MutationCtx,
	owner: string,
	itemId: string,
): Promise<Doc<"items">> {
	const id = ctx.db.normalizeId("items", itemId);
	const item = id && (await ctx.db.get(id));
	if (!item || item.owner !== owner) throw appError("notFound");
	return item;
}

/**
 * An item's callback as stored, after checking its connection: one of the
 * owner's callback connections that is not revoked. A missing, foreign,
 * revoked or malformed connection id is `callbackInvalid` alike.
 */
export async function ownCallback(
	ctx: MutationCtx,
	owner: string,
	callback: Infer<typeof postedCallbackValidator> | undefined,
): Promise<Infer<typeof storedCallbackValidator> | undefined> {
	if (!callback) return undefined;
	const { connectionId, ...rest } = callback;
	if (connectionId === undefined) return rest;
	const id = ctx.db.normalizeId("connections", connectionId);
	const connection = id && (await ctx.db.get(id));
	if (
		!connection ||
		connection.owner !== owner ||
		connection.kind !== "callback" ||
		connection.status === "revoked"
	)
		throw appError("callbackInvalid");
	return { ...rest, connectionId: connection._id };
}

/**
 * Only the poster or Helm itself can edit, withdraw or acknowledge an item.
 * `isCleanupOperator` is the one exception; each mutation that uses it adds
 * its own limits.
 */
export function requirePostedByCaller(caller: Caller, item: Doc<"items">) {
	if (
		caller.clientId &&
		!(item.origin.type === "mcp" && item.origin.clientId === caller.clientId)
	)
		throw appError("notFound");
}

/**
 * The client ids the deprecated `HELM_CLEANUP_OPERATOR` names for a callback:
 * `<callback connection id>:<OAuth client id>` pairs the deployment sets.
 * They count only while the callback has no grants of its own
 * (`effectiveCleanupAgents`).
 */
export function legacyCleanupClients(
	connectionId: Id<"connections">,
): string[] {
	const prefix = `${connectionId}:`;
	return (process.env.HELM_CLEANUP_OPERATOR ?? "")
		.split(",")
		.map((grant: string) => grant.trim())
		.filter(
			(grant: string) =>
				grant.startsWith(prefix) && grant.length > prefix.length,
		)
		.map((grant: string) => grant.slice(prefix.length));
}

/**
 * Who may clean up on a callback (APP-2173). Its own `cleanupAgents` decide
 * once set, even when empty: a switch turned off in Verbindingen stays off.
 * Until then the deprecated variable decides, named as `names` knows them.
 */
export function effectiveCleanupAgents(
	callback: Doc<"connections">,
	names: ReadonlyMap<string, string> = new Map(),
): { clientId: string; name: string }[] {
	if (callback.cleanupAgents !== undefined) return callback.cleanupAgents;
	return legacyCleanupClients(callback._id).map((clientId) => ({
		clientId,
		name: names.get(clientId) ?? clientId,
	}));
}

/**
 * Whether the caller is a cleanup operator for another agent's item: a
 * connected app the item's owner allowed on the item's own active callback,
 * in Verbindingen (`effectiveCleanupAgents`, APP-2173). Only the owner's Helm
 * app sets that, on the owner's own row, so one user's grant never reaches
 * another user's items. Never trust a display name, a supplied callback or a
 * thread reference as proof of authority.
 */
export async function isCleanupOperator(
	ctx: QueryCtx | MutationCtx,
	caller: Caller,
	item: Doc<"items">,
): Promise<boolean> {
	const connectionId = item.callback?.connectionId;
	if (
		!caller.clientId ||
		item.owner !== caller.userId ||
		item.origin.type !== "mcp" ||
		item.origin.clientId === caller.clientId ||
		item.kind === "setup" ||
		!connectionId
	)
		return false;
	const callback = await ctx.db.get(connectionId);
	if (
		callback?.owner !== caller.userId ||
		callback.kind !== "callback" ||
		callback.status !== "active"
	)
		return false;
	const { clientId } = caller;
	return effectiveCleanupAgents(callback).some(
		(agent) => agent.clientId === clientId,
	);
}

/** A full git commit id (SHA-1 or SHA-256), never a branch name. */
export const COMMIT_SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/** The current (not superseded) answer of an item, if any. */
export async function currentAnswer(
	ctx: QueryCtx | MutationCtx,
	itemId: Id<"items">,
): Promise<Doc<"answers"> | null> {
	const newest = await ctx.db
		.query("answers")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.order("desc")
		.first();
	return newest && newest.supersededAt === undefined ? newest : null;
}

export function actorOf(caller: Pick<Caller, "clientId">): string {
	return caller.clientId ? `agent:${caller.clientId}` : "user";
}

export async function audit(
	ctx: MutationCtx,
	entry: {
		owner: string;
		actor: string;
		action: string;
		itemId?: Id<"items">;
		detail?: string;
	},
) {
	// An account that deleted its Helm data keeps no new audit rows: a
	// refusal logged after deletion would restore data (APP-1953).
	if (await isDeleted(ctx, entry.owner)) return;
	await ctx.db.insert("audit", { ...entry, at: Date.now() });
}

export const publicOriginValidator = v.union(
	v.object({ type: v.literal("helm") }),
	v.object({
		type: v.literal("mcp"),
		clientId: v.string(),
		agent: v.optional(v.string()),
	}),
	v.object({ type: v.literal("app") }),
	v.object({
		type: v.literal("pull"),
		externalId: v.string(),
		sourceId: v.id("sources"),
	}),
);

/** What every client sees of an item. Encrypted callbacks never leave. */
export const publicItemValidator = v.object({
	id: v.id("items"),
	origin: publicOriginValidator,
	section: sectionValidator,
	kind: itemKindValidator,
	title: v.string(),
	app: v.optional(v.string()),
	why: v.optional(v.string()),
	summary: v.optional(v.string()),
	checks,
	originalDetails: v.optional(v.string()),
	details: v.optional(v.string()),
	question: v.optional(v.string()),
	options: v.array(optionValidator),
	recommended: v.optional(v.number()),
	uncertainty: v.optional(v.string()),
	links: v.array(linkValidator),
	refs: v.array(refValidator),
	tier: v.optional(tierValidator),
	/** Pulled issues: what the provider says about the issue. */
	issue: v.optional(itemIssueValidator),
	blocksWork: v.boolean(),
	estimateMinutes: v.optional(v.number()),
	dedupeKey: v.string(),
	status: itemStatusValidator,
	/** Sorting key for "oldest wait first": the source's date for pulled items. */
	waitingSince: v.number(),
	createdAt: v.number(),
	updatedAt: v.number(),
	answeredAt: v.optional(v.number()),
	closedAt: v.optional(v.number()),
	outcome: v.optional(
		v.object({ type: resolveOutcomeValidator, note: v.optional(v.string()) }),
	),
	/**
	 * The poster asked for a default answer (`defaultAfter`): when Helm will
	 * answer with the recommendation and under which rule, or why it will not.
	 */
	defaultAnswer: v.optional(
		v.object({
			afterMinutes: v.number(),
			at: v.optional(v.number()),
			ruleId: v.optional(v.id("delegationRules")),
			ignored: v.optional(
				v.union(
					v.literal("noRule"),
					v.literal("noRecommendation"),
					v.literal("kindNotAllowed"),
					v.literal("takenOver"),
				),
			),
		}),
	),
	/** The item carries its own callback; only its host is shown. */
	callback: v.optional(
		v.object({
			host: v.optional(v.string()),
			connectionId: v.optional(v.id("connections")),
		}),
	),
});

export function publicItem(item: Doc<"items">) {
	return {
		id: item._id,
		origin:
			item.origin.type === "pull"
				? {
						type: "pull" as const,
						externalId: item.origin.externalId,
						sourceId: item.origin.sourceId,
					}
				: item.origin,
		section: item.section,
		kind: item.kind,
		title: item.title,
		app: item.app,
		why: item.why,
		summary: item.summary,
		checks: item.checks,
		originalDetails: item.checks ? item.details : undefined,
		details: item.checks ? fallback(item.details, item.checks) : item.details,
		question: item.question,
		options: item.options,
		recommended: item.recommended,
		uncertainty: item.uncertainty,
		links: item.links,
		refs: item.refs,
		tier: item.tier,
		issue: item.issue,
		blocksWork: item.blocksWork,
		estimateMinutes: item.estimateMinutes,
		dedupeKey: item.dedupeKey,
		status: item.status,
		waitingSince: item.sourceCreatedAt ?? item.createdAt,
		createdAt: item.createdAt,
		updatedAt: item.updatedAt,
		answeredAt: item.answeredAt,
		closedAt: item.closedAt,
		outcome: item.outcome,
		defaultAnswer: item.defaultAnswer
			? {
					afterMinutes: item.defaultAnswer.afterMinutes,
					at: item.defaultAnswer.at,
					ruleId: item.defaultAnswer.ruleId,
					ignored: item.defaultAnswer.ignored,
				}
			: undefined,
		callback: item.callback
			? { host: item.callback.host, connectionId: item.callback.connectionId }
			: undefined,
	};
}

export const publicAnswerValidator = v.object({
	id: v.id("answers"),
	itemId: v.id("items"),
	choice: v.string(),
	checkResults: snapshots,
	choiceIndex: v.number(),
	comment: v.optional(v.string()),
	headSha: v.optional(v.string()),
	via: answerViaValidator,
	delegate: v.optional(v.object({ clientId: v.string(), name: v.string() })),
	rule: v.optional(v.object({ id: v.id("delegationRules"), name: v.string() })),
	reversed: v.optional(v.boolean()),
	reverses: v.optional(v.id("answers")),
	at: v.number(),
	superseded: v.boolean(),
	fetchedAt: v.optional(v.number()),
	ack: v.optional(
		v.object({
			outcome: ackOutcomeValidator,
			result: v.optional(v.string()),
			at: v.number(),
		}),
	),
});

export async function publicAnswer(ctx: QueryCtx, answer: Doc<"answers">) {
	const rule = answer.ruleId ? await ctx.db.get(answer.ruleId) : null;
	return {
		id: answer._id,
		itemId: answer.itemId,
		choice: answer.choice,
		checkResults: answer.checkResults,
		choiceIndex: answer.choiceIndex,
		comment: answer.comment,
		headSha: answer.headSha,
		via: answer.via,
		delegate: answer.delegate,
		rule:
			rule?.owner === answer.owner
				? { id: rule._id, name: rule.name }
				: undefined,
		reversed: answer.reversedAt !== undefined,
		reverses: answer.reverses,
		at: answer.at,
		superseded: answer.supersededAt !== undefined,
		fetchedAt: answer.fetchedAt,
		ack: answer.ack
			? {
					outcome: answer.ack.outcome,
					result: answer.ack.result,
					at: answer.ack.at,
				}
			: undefined,
	};
}

export const publicDeliveryValidator = v.object({
	id: v.id("deliveries"),
	action: routeActionTypeValidator,
	routeId: v.optional(v.id("routes")),
	connectionId: v.optional(v.id("connections")),
	itemCallback: v.boolean(),
	state: deliveryStateValidator,
	attempts: v.number(),
	nextAttemptAt: v.optional(v.number()),
	lastError: v.optional(v.string()),
	result: v.optional(v.string()),
	updatedAt: v.number(),
});

export function publicDelivery(delivery: Doc<"deliveries">) {
	return {
		id: delivery._id,
		action: delivery.action,
		routeId: delivery.routeId,
		connectionId: delivery.connectionId,
		itemCallback: delivery.itemCallback,
		state: delivery.state,
		attempts: delivery.attempts,
		nextAttemptAt: delivery.nextAttemptAt,
		lastError: delivery.lastError,
		result: delivery.result,
		updatedAt: delivery.updatedAt,
	};
}

/** Trims text and refuses what is longer than its limit. */
export function text(
	value: string | undefined,
	limit: number,
): string | undefined {
	if (value === undefined) return undefined;
	const trimmed = value.trim();
	if (trimmed.length > limit) throw appError("invalidInput");
	return trimmed.length > 0 ? trimmed : undefined;
}

export function requiredText(value: string, limit: number): string {
	const trimmed = text(value, limit);
	if (!trimmed) throw appError("invalidInput");
	return trimmed;
}

/** A link's URL: absolute http(s) only. */
export function httpUrl(value: string): string {
	const url = webUrl(value);
	if (!url) throw appError("invalidInput");
	return url;
}

/** A ref's URL: http(s), or a T3 thread link on a T3 thread ref (APP-1087). */
export function refUrlOf(
	ref: { kind: string; provider: string },
	value: string,
): string {
	const url = refUrl(ref, value);
	if (!url) throw appError("invalidInput");
	return url;
}
