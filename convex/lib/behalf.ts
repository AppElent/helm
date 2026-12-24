import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { type Cursor, chunkedDesc, type ReadBudget } from "./merge";

/** Answers given on the user's behalf: by a delegate, or by default. */
export const BEHALF_VIA = ["delegate", "default"] as const;

/** Answers read per index range while merging the two kinds. */
const BEHALF_CHUNK = 10;

export const byAnswerAt = (answer: Doc<"answers">): Cursor => ({
	value: answer.at,
	creation: answer._creationTime,
});

/**
 * The owner's answers of one kind given at or after `since`, newest first,
 * read in exact chunks counted in `budget`.
 */
export function behalfAnswers(
	ctx: QueryCtx,
	owner: string,
	via: (typeof BEHALF_VIA)[number],
	since: number,
	budget: ReadBudget,
) {
	const answers = () => ctx.db.query("answers");
	return chunkedDesc(
		{
			first: (n) =>
				answers()
					.withIndex("by_owner_via_at", (q) =>
						q.eq("owner", owner).eq("via", via).gte("at", since),
					)
					.order("desc")
					.take(n),
			ties: (after, n) =>
				answers()
					.withIndex("by_owner_via_at", (q) =>
						q
							.eq("owner", owner)
							.eq("via", via)
							.eq("at", after.value)
							.lt("_creationTime", after.creation),
					)
					.order("desc")
					.take(n),
			older: (after, n) =>
				answers()
					.withIndex("by_owner_via_at", (q) =>
						q
							.eq("owner", owner)
							.eq("via", via)
							.gte("at", since)
							.lt("at", after.value),
					)
					.order("desc")
					.take(n),
		},
		byAnswerAt,
		BEHALF_CHUNK,
		budget,
	);
}
