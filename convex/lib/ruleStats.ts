import { countRuleWeeks, type Week } from "@helm/core/rule-review";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * Answers and reversals per rule (APP-1624), counted from `answers` through
 * `by_owner_rule_at`, never stored (APP-1376 data model "Stats"). A reversal
 * counts in the week of the answer it reversed.
 */
export const weekCountValidator = v.object({
	/** ISO week of the week's Monday: "2026-W49". */
	label: v.string(),
	start: v.number(),
	answered: v.number(),
	reversed: v.number(),
	/** Some of the week's answers were past the cap: its counts are a floor. */
	partial: v.optional(v.boolean()),
});
export const ruleStatsValidator = v.object({
	/** Oldest first; the last one is the current owner-local week. */
	weeks: v.array(weekCountValidator),
	answered: v.number(),
	reversed: v.number(),
	/** More answers than the cap: the answer counts are a floor ("1000+"). */
	capped: v.boolean(),
	/** More reversals than read: the reversal counts are a floor. */
	reversedCapped: v.optional(v.boolean()),
});

export type RuleStats = typeof ruleStatsValidator.type;

/** Reads at most `cap + 1` answers: newest first, so a capped count misses the oldest. */
export async function ruleAnswers(
	ctx: QueryCtx,
	owner: string,
	ruleId: Id<"delegationRules">,
	from: number,
	to: number,
	cap: number,
) {
	return ctx.db
		.query("answers")
		.withIndex("by_owner_rule_at", (q) =>
			q.eq("owner", owner).eq("ruleId", ruleId).gte("at", from).lt("at", to),
		)
		.order("desc")
		.take(cap + 1);
}

/** Reversed answers read per rule: past it the reversal counts are a floor. */
export const REVERSALS_CAP = 200;

/**
 * A rule's counts over `weeks`. Answers come newest first up to `cap`, so a
 * capped count misses the oldest. Reversals of weeks read in full come from
 * their answer rows; older weeks read them from their own index, so a
 * reversal still counts when the answers it sits among were past the cap.
 */
export async function ruleWeekCounts(
	ctx: QueryCtx,
	owner: string,
	ruleId: Id<"delegationRules">,
	weeks: Week[],
	cap: number,
) {
	const first = weeks[0];
	const last = weeks[weeks.length - 1];
	if (!first || !last)
		return {
			stats: { weeks: [], answered: 0, reversed: 0, capped: false },
			reversals: [],
			reversalsCapped: false,
			completeFrom: 0,
		};
	const rows = await ruleAnswers(
		ctx,
		owner,
		ruleId,
		first.start,
		last.end,
		cap,
	);
	const capped = rows.length > cap;
	const kept = capped ? rows.slice(0, cap) : rows;
	// Weeks starting at or after this have every answer read: just past the
	// newest answer left out, so a tie at the cutoff counts as cut.
	const completeFrom = capped ? (rows[cap]?.at ?? last.end) + 1 : 0;
	// An answer read carries its own reversal, so those counts are exact.
	const fromRows = kept.filter(
		(a) => a.reversedAt !== undefined && a.at >= completeFrom,
	);
	let reversals = fromRows;
	let reversalsCapped = false;
	if (capped) {
		// Older weeks read their reversals from the index: a reversal comes
		// after its answer, so every one in the window is there.
		const reversalRows = await ctx.db
			.query("answers")
			.withIndex("by_owner_rule_reversedAt", (q) =>
				q
					.eq("owner", owner)
					.eq("ruleId", ruleId)
					.gte("reversedAt", first.start),
			)
			// Newest first: past the cap, the current weeks stay right.
			.order("desc")
			.take(REVERSALS_CAP + 1);
		reversalsCapped = reversalRows.length > REVERSALS_CAP;
		reversals = [
			...fromRows,
			...reversalRows
				.slice(0, REVERSALS_CAP)
				.filter((a) => a.at >= first.start && a.at < completeFrom),
		];
	}
	const answered = countRuleWeeks(
		kept.map((a) => ({ at: a.at, reversed: false })),
		weeks,
	).weeks;
	const reversed = countRuleWeeks(
		reversals.map((a) => ({ at: a.at, reversed: true })),
		weeks,
	).weeks;
	const counted = answered.map((week, i) => {
		const r = reversed[i]?.reversed ?? 0;
		// A reversed answer past the answer cap still was an answer.
		const counts = {
			...week,
			answered: Math.max(week.answered, r),
			reversed: r,
		};
		return week.start < completeFrom ? { ...counts, partial: true } : counts;
	});
	const stats: RuleStats = {
		weeks: counted,
		answered: counted.reduce((n, w) => n + w.answered, 0),
		reversed: counted.reduce((n, w) => n + w.reversed, 0),
		capped,
		...(reversalsCapped ? { reversedCapped: true } : {}),
	};
	return {
		stats,
		reversals,
		/** Past the reversal cap, weeks before `completeFrom` may miss some. */
		reversalsCapped,
		/** Weeks starting at or after this have every answer and reversal counted. */
		completeFrom,
	};
}

export async function ruleStats(
	ctx: QueryCtx,
	owner: string,
	ruleId: Id<"delegationRules">,
	weeks: Week[],
	cap: number,
): Promise<RuleStats> {
	return (await ruleWeekCounts(ctx, owner, ruleId, weeks, cap)).stats;
}
