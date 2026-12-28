import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { mergeDesc } from "./merge";

export function behalfAnswers(ctx: QueryCtx, owner: string, since: number) {
	return mergeDesc(
		(["delegate", "default"] as const).map((via) =>
			ctx.db
				.query("answers")
				.withIndex("by_owner_via_at", (q) =>
					q.eq("owner", owner).eq("via", via).gte("at", since),
				)
				.order("desc"),
		),
		(answer: Doc<"answers">) => ({
			value: answer.at,
			creation: answer._creationTime,
		}),
	);
}
