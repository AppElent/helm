import { isPromptKind, needsRecentSignIn, TIERS } from "@helm/core/model";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Rule = Doc<"delegationRules">;
type Item = Doc<"items">;

/**
 * Whether an enabled rule covers an item (APP-1376 data model, "Matching").
 * Only agent posts match; setup, rule reviews and Claude Code prompts never do.
 */
export function matches(rule: Rule, item: Item) {
	const { match } = rule;
	if (
		!rule.enabled ||
		item.origin.type !== "mcp" ||
		// Test items are never answered for the user (APP-2270).
		item.isTestData ||
		item.kind === "setup" ||
		item.kind === "ruleReview" ||
		// A Claude Code prompt is answered by its owner only (APP-1170).
		isPromptKind(item.kind)
	)
		return false;
	// A poster can override the section. A choice rule must never authorize a merge.
	if (needsRecentSignIn(item.kind) && item.section !== item.kind) return false;
	const tier = item.tier ?? "high";
	return (
		match.sections.includes(item.section) &&
		TIERS.indexOf(tier) <= TIERS.indexOf(match.maxTier) &&
		(!match.apps || (!!item.appKey && match.apps.includes(item.appKey))) &&
		(!match.askers || match.askers.includes(item.origin.clientId)) &&
		(item.kind !== "merge" || tier !== "high" || rule.allowHighMerge)
	);
}

/** Kinds Helm never answers by default: they need Face ID, or change Helm itself. */
export function defaultKindAllowed(kind: Item["kind"]) {
	return (
		!needsRecentSignIn(kind) &&
		kind !== "setup" &&
		kind !== "ruleReview" &&
		!isPromptKind(kind)
	);
}

/** The recommended option, when the item has a valid one. */
export function recommendedIndex(item: Item): number | undefined {
	const index = item.recommended;
	return index !== undefined && item.options[index] ? index : undefined;
}

/** Whether the user reversed an answer given on their behalf on this item. */
export async function behalfReversed(ctx: QueryCtx, itemId: Id<"items">) {
	const answers = await ctx.db
		.query("answers")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.collect();
	return answers.some((a) => a.reversedAt !== undefined);
}

/**
 * Whether the user took the item over: an earlier answer was reversed or
 * the item reopened. Helm then never answers it by default again, even after edits ("Later beslissen" means later, by the user).
 */
async function takenOver(ctx: QueryCtx, itemId: Id<"items">) {
	const answers = await ctx.db
		.query("answers")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.collect();
	return answers.some((a) => a.supersededAt !== undefined);
}

/**
 * The enabled default rule that may answer this item: it matches and has
 * the shortest wait. Undefined when none does.
 */
export async function defaultRuleFor(ctx: QueryCtx, item: Item) {
	let best: (Rule & { answerer: { type: "default" } }) | undefined;
	const rules = ctx.db
		.query("delegationRules")
		.withIndex("by_owner", (q) => q.eq("owner", item.owner));
	for await (const rule of rules) {
		const { answerer } = rule;
		if (answerer.type !== "default") continue;
		if (!matches(rule, item)) continue;
		if (!best || answerer.afterMinutes < best.answerer.afterMinutes)
			best = rule as typeof best;
	}
	return best;
}

/** Cancels the item's scheduled default answer when it has not started yet. */
export async function cancelDefaultJob(
	ctx: MutationCtx,
	jobId: Id<"_scheduled_functions"> | undefined,
) {
	if (!jobId) return;
	const job = await ctx.db.system.get(jobId);
	if (job?.state.kind === "pending") await ctx.scheduler.cancel(jobId);
}

/** When the rule lets Helm answer: the longer wait, from the latest item or rule change. */
export function defaultAt(
	item: Item,
	afterMinutes: number,
	rule: Rule & { answerer: { type: "default" } },
) {
	return (
		Math.max(item.updatedAt, rule.waitFrom ?? rule.updatedAt) +
		Math.max(afterMinutes, rule.answerer.afterMinutes) * 60_000
	);
}

/**
 * Decides whether and when Helm answers an item with its recommendation
 * (`decideDefault`, choice 5A). Runs on post and update with `defaultAfter`,
 * on every rule change, and when an item reopens. Cancels the previous job
 * and schedules a new one; `answerByDefault` checks again when it runs.
 */
export async function decideDefault(ctx: MutationCtx, itemId: Id<"items">) {
	const item = await ctx.db.get(itemId);
	const asked = item?.defaultAnswer;
	if (!item || !asked || item.isTestData) return;
	await cancelDefaultJob(ctx, asked.jobId);
	const base = { afterMinutes: asked.afterMinutes };
	if (item.status !== "open") {
		await ctx.db.patch(item._id, { defaultAnswer: base });
		return;
	}
	let next: Doc<"items">["defaultAnswer"];
	const rule = defaultKindAllowed(item.kind)
		? await defaultRuleFor(ctx, item)
		: undefined;
	if (!defaultKindAllowed(item.kind))
		next = { ...base, ignored: "kindNotAllowed" };
	else if (await takenOver(ctx, item._id))
		next = { ...base, ignored: "takenOver" };
	else if (recommendedIndex(item) === undefined)
		next = { ...base, ignored: "noRecommendation" };
	else if (!rule) next = { ...base, ignored: "noRule" };
	else {
		const at = defaultAt(item, asked.afterMinutes, rule);
		const jobId = await ctx.scheduler.runAt(
			at,
			internal.delegation.answerByDefault,
			{ itemId: item._id, ruleId: rule._id, at },
		);
		next = { ...base, at, ruleId: rule._id, jobId };
	}
	await ctx.db.patch(item._id, { defaultAnswer: next });
}

/** Open posted items re-decided per transaction, well within Convex limits. */
const REDECIDE_PAGE = 25;

/**
 * Re-decides every open posted item of the owner that asked for a default
 * answer, after a rule was saved, switched or deleted, in scheduled pages
 * (`delegation.redecidePage`): the rule change itself reads no items, so a
 * full inbox never runs it into the transaction read limit. Until a page
 * runs, `answerByDefault` checks the rule and its time again anyway.
 */
export async function redecideDefaults(ctx: MutationCtx, owner: string) {
	await ctx.scheduler.runAfter(0, internal.delegation.redecidePage, {
		owner,
		origin: "mcp",
		cursor: null,
	});
}

export async function redecidePage(
	ctx: MutationCtx,
	owner: string,
	origin: "mcp" | "app",
	cursor: string | null,
) {
	const page = await ctx.db
		.query("items")
		.withIndex("by_owner_status_origin_created", (q) =>
			q.eq("owner", owner).eq("status", "open").eq("origin.type", origin),
		)
		.paginate({ numItems: REDECIDE_PAGE, cursor });
	for (const item of page.page)
		if (item.defaultAnswer) await decideDefault(ctx, item._id);
	if (!page.isDone)
		await ctx.scheduler.runAfter(0, internal.delegation.redecidePage, {
			owner,
			origin,
			cursor: page.continueCursor,
		});
	else if (origin === "mcp")
		await ctx.scheduler.runAfter(0, internal.delegation.redecidePage, {
			owner,
			origin: "app",
			cursor: null,
		});
}
