import type { QueryCtx } from "../_generated/server";
import { appError } from "./errors";

/**
 * Whether `owner` deleted their Helm data and has not started again
 * (APP-1953, `accountDeletions`).
 */
export async function isDeleted(
	ctx: Pick<QueryCtx, "db">,
	owner: string,
): Promise<boolean> {
	const marker = await ctx.db
		.query("accountDeletions")
		.withIndex("by_owner", (q) => q.eq("owner", owner))
		.first();
	return marker !== null;
}

/**
 * Refuses a write that would start new data for an account that deleted its
 * Helm data (`accountDeleted`). Every insert of a root row calls it: profile,
 * device, settings, connection, source, route, rule, item, thread start.
 * Rows that hang off those (answers, deliveries, audit) need their parent.
 */
export async function refuseIfDeleted(
	ctx: Pick<QueryCtx, "db">,
	owner: string,
): Promise<void> {
	if (await isDeleted(ctx, owner)) throw appError("accountDeleted");
}
