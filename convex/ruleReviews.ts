import { fmt } from "@helm/core/i18n";
import { MESSAGES } from "@helm/core/messages";
import { LIMITS, TIERS } from "@helm/core/model";
import {
	addsSensitive,
	describeChange,
	proposeRuleChange,
	ruleReviewDeviceArgs,
	STATS_CAP,
	WIDEN_QUIET_WEEKS,
	weeksUntil,
} from "@helm/core/rule-review";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
	action,
	internalMutation,
	type QueryCtx,
	query,
} from "./_generated/server";
import { confirmDevice, ownerZone, proof } from "./delegation";
import { storeAnswer } from "./items";
import { isDeleted } from "./lib/accountDeletion";
import { requireAppCaller } from "./lib/auth";
import { redecideDefaults } from "./lib/delegation";
import { appError } from "./lib/errors";
import { audit, ownItem, publicAnswerValidator } from "./lib/items";
import { queuePushes } from "./lib/push";
import { requireRecentSignIn } from "./lib/recentSignIn";
import { ruleWeekCounts } from "./lib/ruleStats";
import {
	delegationMatchValidator,
	ruleProposalValidator,
	ruleReviewStateValidator,
	ruleReviewStatsValidator,
} from "./lib/validators";

/**
 * The weekly suggestion per rule (APP-1624; APP-1376 data model "Weekly
 * suggestion", design K1–K4): every Monday Helm proposes to widen or narrow
 * each enabled rule one step, as a `ruleReview` item only the owner answers,
 * in the Helm app.
 */

/** Enabled rules scheduled per sweep page. */
const SWEEP_PAGE = 100;
/** Reversed answers whose item is read to find what they share. */
const REVERSALS_READ = 200;
/**
 * From the Monday 07:00 UTC run back to Thursday 19:00 UTC: an instant in
 * the week just ended in every zone from UTC-12 to UTC+14. An owner west of
 * UTC whose Sunday still runs waits for its end, so a DST change never
 * skips or repeats a week.
 */
const WEEK_OF_OFFSET = 3.5 * 24 * 60 * 60 * 1000;

/**
 * The cron target (Monday 07:00 UTC): schedules `postOne` for every enabled
 * rule, in pages, so each rule posts in its own transaction. Safe to run
 * twice: `postOne` posts once per rule and week.
 */
export const sweep = internalMutation({
	args: {
		cursor: v.optional(v.union(v.string(), v.null())),
		weekOf: v.optional(v.number()),
	},
	returns: v.null(),
	handler: async (ctx, { cursor, weekOf: given }) => {
		const weekOf = given ?? Date.now() - WEEK_OF_OFFSET;
		const page = await ctx.db
			.query("delegationRules")
			.withIndex("by_enabled", (q) => q.eq("enabled", true))
			.paginate({ numItems: SWEEP_PAGE, cursor: cursor ?? null });
		for (const rule of page.page)
			await ctx.scheduler.runAfter(0, internal.ruleReviews.postOne, {
				ruleId: rule._id,
				weekOf,
			});
		if (!page.isDone)
			await ctx.scheduler.runAfter(0, internal.ruleReviews.sweep, {
				cursor: page.continueCursor,
				weekOf,
			});
		return null;
	},
});

function dedupeKeyOf(ruleId: string, week: string) {
	return `helm:ruleReview:${ruleId}:${week}`;
}

/**
 * Posts one rule's suggestion for the last completed owner-local week, or
 * nothing: the rule is off or gone, had no answers that week, the week is
 * neutral, or the suggestion exists already (one per rule and week, also
 * on a retry). Stats and the rule's revision are frozen on the row.
 */
export const postOne = internalMutation({
	args: {
		ruleId: v.id("delegationRules"),
		/** An instant in the week to review; the sweep sets it once per run. */
		weekOf: v.optional(v.number()),
	},
	returns: v.null(),
	handler: async (ctx, { ruleId, weekOf: given }) => {
		const rule = await ctx.db.get(ruleId);
		if (!rule?.enabled) return null;
		const { owner } = rule;
		if (await isDeleted(ctx, owner)) return null;
		const now = Date.now();
		const weekOf = given ?? now - WEEK_OF_OFFSET;
		// The reviewed week and the ones before it, oldest first.
		const weeks = weeksUntil(
			weekOf,
			await ownerZone(ctx, owner),
			WIDEN_QUIET_WEEKS,
		);
		const first = weeks[0];
		const last = weeks[weeks.length - 1];
		if (!first || !last) return null;
		if (last.end > now) {
			// The owner's Sunday still runs: post once it ends, same week.
			await ctx.scheduler.runAt(last.end, internal.ruleReviews.postOne, {
				ruleId,
				weekOf,
			});
			return null;
		}
		const existing = await ctx.db
			.query("ruleReviews")
			.withIndex("by_owner_rule_week", (q) =>
				q.eq("owner", owner).eq("ruleId", ruleId).eq("week", last.label),
			)
			.first();
		if (existing) return null;
		const dedupeKey = dedupeKeyOf(ruleId, last.label);
		const posted = await ctx.db
			.query("items")
			.withIndex("by_owner_dedupeKey", (q) =>
				q.eq("owner", owner).eq("dedupeKey", dedupeKey),
			)
			.unique();
		if (posted) return null;
		const counted = await ruleWeekCounts(ctx, owner, ruleId, weeks, STATS_CAP);
		const counts = counted.stats.weeks;
		const lastWeek = counts[counts.length - 1];
		if (!lastWeek?.answered) return null;
		let quietWeeks = 0;
		for (let i = weeks.length - 1; i >= 0; i--) {
			const week = weeks[i];
			// A week before the rule existed proves nothing.
			if (!week || week.end <= rule.createdAt || counts[i]?.reversed) break;
			// Past the reversal cap a week not read in full may miss reversals.
			if (counted.reversalsCapped && week.start < counted.completeFrom) break;
			quietWeeks++;
		}
		// Past the answer cap in the reviewed week, its share of reversals is
		// unknown: no narrowing on a guessed share.
		const lastComplete = counted.completeFrom <= last.start;
		const lastReversals = counted.reversals.filter((a) => a.at >= last.start);
		// What the reversals share, read across all of them: when that cannot
		// be told (too many, or an item gone), no suggestion this week rather
		// than a broader one. A reversal already rules out widening.
		const reversals = [];
		if (lastComplete && lastReversals.length > 0) {
			// A complete week has its reversals from its own answer rows.
			if (lastReversals.length > REVERSALS_READ) return null;
			for (const answer of lastReversals) {
				const item = await ctx.db.get(answer.itemId);
				if (!item) return null;
				reversals.push({ app: item.appKey, section: item.section });
			}
		}
		const proposal = proposeRuleChange({
			answerer: rule.answerer.type,
			match: rule.match,
			lastWeek: lastComplete
				? lastWeek
				: { ...lastWeek, answered: Number.POSITIVE_INFINITY },
			quietWeeks,
			reversals,
		});
		if (!proposal) return null;
		const profile = await ctx.db
			.query("profiles")
			.withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", owner))
			.unique();
		// Helm's own words, in the owner's language.
		const m = MESSAGES[profile?.locale ?? "nl"];
		const copy = m.ruleReview;
		const keep = { label: copy.keep, consequence: copy.keepHint };
		const off = { label: copy.disable, consequence: copy.disableHint };
		const options =
			proposal.op === "disable"
				? [keep, off]
				: [
						{
							label: fmt(
								proposal.op === "widen" ? copy.applyWiden : copy.applyNarrow,
								{ change: changeText(rule.match, proposal.match, m) },
							),
						},
						keep,
						off,
					];
		const stats = {
			answered: lastWeek.answered,
			reversed: lastWeek.reversed,
			quietWeeks,
		};
		const itemId = await ctx.db.insert("items", {
			owner,
			origin: { type: "helm" },
			kind: "ruleReview",
			section: "choice",
			title: fmt(copy.title, { rule: rule.name }).slice(0, LIMITS.title),
			question: copy.question,
			why: copy.why,
			summary: [
				fmt(copy.answered, { n: stats.answered }),
				fmt(copy.reversed, { n: stats.reversed }),
			].join(" · "),
			options,
			recommended: proposal.op === "disable" ? 1 : 0,
			links: [],
			refs: [],
			blocksWork: false,
			dedupeKey,
			postHash: dedupeKey,
			status: "open",
			createdAt: now,
			updatedAt: now,
		});
		await ctx.db.insert("ruleReviews", {
			owner,
			itemId,
			ruleId,
			week: last.label,
			stats,
			before: rule.match,
			proposal,
			ruleUpdatedAt: rule.updatedAt,
			state: "open",
			createdAt: now,
			updatedAt: now,
		});
		await audit(ctx, {
			owner,
			actor: "helm",
			action: "ruleReviewPosted",
			itemId,
			detail: ruleId,
		});
		const item = await ctx.db.get(itemId);
		if (item) await queuePushes(ctx, [item]);
		return null;
	},
});

/** The proposal's change in the owner's words: "tot risico hoog". */
export function changeText(
	before: Doc<"delegationRules">["match"],
	after: Doc<"delegationRules">["match"],
	m: (typeof MESSAGES)["nl"],
) {
	return describeChange(before, after, {
		...m.ruleReview,
		sections: m.sections,
		tiers: Object.fromEntries(
			TIERS.map((t) => [t, m.triage.risks[t].toLowerCase()]),
		) as Record<(typeof TIERS)[number], string>,
	});
}

export const publicRuleReviewValidator = v.object({
	itemId: v.id("items"),
	ruleId: v.id("delegationRules"),
	/** The rule now; null once deleted. */
	rule: v.union(
		v.object({
			name: v.string(),
			enabled: v.boolean(),
			match: delegationMatchValidator,
		}),
		v.null(),
	),
	week: v.string(),
	stats: ruleReviewStatsValidator,
	before: delegationMatchValidator,
	proposal: ruleProposalValidator,
	state: ruleReviewStateValidator,
	/** The rule changed after posting: applying is off (K3). */
	stale: v.boolean(),
	/** When the rule changed after posting, for the stale callout. */
	ruleUpdatedAt: v.optional(v.number()),
	createdAt: v.number(),
	/** When it was decided, for the applied state (K4). */
	updatedAt: v.number(),
});

async function publicReview(ctx: QueryCtx, row: Doc<"ruleReviews">) {
	const rule = await ctx.db.get(row.ruleId);
	const live = rule && rule.owner === row.owner ? rule : null;
	const changed = live !== null && live.updatedAt !== row.ruleUpdatedAt;
	return {
		itemId: row.itemId,
		ruleId: row.ruleId,
		rule: live
			? { name: live.name, enabled: live.enabled, match: live.match }
			: null,
		week: row.week,
		stats: row.stats,
		// Every post sets it; the rule's match stands in for a row without one.
		before:
			row.before ??
			live?.match ??
			("match" in row.proposal
				? row.proposal.match
				: { sections: [], maxTier: "low" as const }),
		proposal: row.proposal,
		state: row.state,
		stale: row.state === "open" && changed,
		ruleUpdatedAt: changed ? live.updatedAt : undefined,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	};
}

async function reviewOf(ctx: QueryCtx, item: Doc<"items">) {
	return ctx.db
		.query("ruleReviews")
		.withIndex("by_item", (q) => q.eq("itemId", item._id))
		.unique();
}

/** The weekly card on item detail, with live staleness. App only. */
export const forItem = query({
	args: { itemId: v.id("items") },
	returns: v.union(publicRuleReviewValidator, v.null()),
	handler: async (ctx, { itemId }) => {
		const caller = await requireAppCaller(ctx);
		const item = await ownItem(ctx, caller.userId, itemId);
		const row = await reviewOf(ctx, item);
		if (!row || row.owner !== caller.userId) return null;
		return publicReview(ctx, row);
	},
});

const decision = v.union(
	v.literal("apply"),
	v.literal("keep"),
	v.literal("disable"),
);
const decideArgs = {
	itemId: v.id("items"),
	/** The item's `updatedAt` when the user chose. */
	itemVersion: v.number(),
	decision,
	comment: v.optional(v.string()),
};

/**
 * Answers a weekly suggestion (Helm app only): apply the proposal, keep the
 * rule, or turn it off. A proposal that adds Mergen needs a recent sign-in
 * (`sessionToken`) or the iPhone's Face ID signature (`proof`), as a rule
 * save does.
 */
export const decide = action({
	args: {
		...decideArgs,
		sessionToken: v.optional(v.string()),
		proof: v.optional(proof),
	},
	returns: publicAnswerValidator,
	handler: async (
		ctx,
		{ sessionToken, ...args },
	): Promise<typeof publicAnswerValidator.type> => {
		const caller = await requireAppCaller(ctx);
		if (sessionToken) await requireRecentSignIn(sessionToken, caller.userId);
		return ctx.runMutation(internal.ruleReviews.applyDecision, {
			...args,
			recent: !!sessionToken,
		});
	},
});

export const applyDecision = internalMutation({
	args: {
		...decideArgs,
		recent: v.boolean(),
		proof: v.optional(proof),
	},
	returns: publicAnswerValidator,
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		const owner = caller.userId;
		const item = await ownItem(ctx, owner, args.itemId);
		if (item.kind !== "ruleReview") throw appError("notFound");
		const row = await reviewOf(ctx, item);
		if (!row || row.owner !== owner) throw appError("notFound");
		if (item.status !== "open" || row.state !== "open")
			throw appError("itemClosed");
		if (args.itemVersion !== item.updatedAt) throw appError("itemChanged");
		const rule = await ctx.db.get(row.ruleId);
		if (!rule || rule.owner !== owner) throw appError("itemClosed");
		const order =
			row.proposal.op === "disable"
				? (["keep", "disable"] as const)
				: (["apply", "keep", "disable"] as const);
		const choiceIndex = (order as readonly string[]).indexOf(args.decision);
		if (choiceIndex < 0 || !item.options[choiceIndex])
			throw appError("invalidOption");
		const now = Math.max(Date.now(), rule.updatedAt + 1);
		let state: Doc<"ruleReviews">["state"] = "kept";
		if (args.decision === "apply" && row.proposal.op !== "disable") {
			if (rule.updatedAt !== row.ruleUpdatedAt)
				throw appError("ruleReviewStale");
			const { match } = row.proposal;
			if (addsSensitive(rule.match, match) && !args.recent)
				await confirmDevice(ctx, owner, ruleReviewDeviceArgs(args), args.proof);
			await ctx.db.patch(rule._id, {
				match,
				// A narrower rule never keeps the high-merge switch it no longer fits.
				allowHighMerge:
					rule.allowHighMerge &&
					match.sections.includes("merge") &&
					match.maxTier === "high",
				updatedAt: now,
			});
			await audit(ctx, {
				owner,
				actor: "user",
				action: "ruleChanged",
				itemId: item._id,
				detail: rule._id,
			});
			state = "applied";
		} else if (args.decision === "disable") {
			if (rule.enabled) {
				await ctx.db.patch(rule._id, {
					enabled: false,
					disabledAt: now,
					updatedAt: now,
				});
				await audit(ctx, {
					owner,
					actor: "user",
					action: "ruleDisabled",
					itemId: item._id,
					detail: rule._id,
				});
			}
			state = "disabled";
		}
		await ctx.db.patch(row._id, { state, updatedAt: now });
		const answer = await storeAnswer(
			ctx,
			caller,
			item,
			{ choiceIndex, comment: args.comment },
			"app",
		);
		if (state !== "kept") await redecideDefaults(ctx, owner);
		return answer;
	},
});
