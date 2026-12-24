import type { Week } from "@helm/core/rule-review";
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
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
});
export const ruleStatsValidator = v.object({
	/** Oldest first; the last one is the current owner-local week. */
	weeks: v.array(weekCountValidator),
	answered: v.number(),
	reversed: v.number(),
	/** More answers than the cap: the counts are a floor ("1000+"). */
	capped: v.boolean(),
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

/** Counts answers into `weeks`; answers outside every week are ignored. */
export function countWeeks(
	answers: Pick<Doc<"answers">, "at" | "reversedAt">[],
	weeks: Week[],
) {
	return weeks.map((week) => {
		let answered = 0;
		let reversed = 0;
		for (const a of answers) {
			if (a.at < week.start || a.at >= week.end) continue;
			answered++;
			if (a.reversedAt !== undefined) reversed++;
		}
		return { label: week.label, start: week.start, answered, reversed };
	});
}

export async function ruleStats(
	ctx: QueryCtx,
	owner: string,
	ruleId: Id<"delegationRules">,
	weeks: Week[],
	cap: number,
): Promise<RuleStats> {
	const first = weeks[0];
	const last = weeks[weeks.length - 1];
	if (!first || !last)
		return { weeks: [], answered: 0, reversed: 0, capped: false };
	const rows = await ruleAnswers(
		ctx,
		owner,
		ruleId,
		first.start,
		last.end,
		cap,
	);
	const capped = rows.length > cap;
	const counted = countWeeks(capped ? rows.slice(0, cap) : rows, weeks);
	return {
		weeks: counted,
		answered: counted.reduce((n, w) => n + w.answered, 0),
		reversed: counted.reduce((n, w) => n + w.reversed, 0),
		capped,
	};
}
