import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { nextVersion } from "../items";
import { audit } from "./items";
import { closedPost } from "./limits";

/**
 * A deleted rule's open weekly suggestions (APP-1376 data model, "Deleting a
 * rule"): each item is resolved as obsolete and its row marked so. A rule
 * has at most one suggestion a week, so this reads a handful of rows.
 */
export async function closeReviewsOf(
	ctx: MutationCtx,
	owner: string,
	ruleId: Id<"delegationRules">,
) {
	const rows = ctx.db
		.query("ruleReviews")
		.withIndex("by_owner_rule_week", (q) =>
			q.eq("owner", owner).eq("ruleId", ruleId),
		);
	const now = Date.now();
	for await (const row of rows) {
		if (row.state !== "open") continue;
		await ctx.db.patch(row._id, { state: "obsolete", updatedAt: now });
		const item = await ctx.db.get(row.itemId);
		if (item?.status !== "open") continue;
		await ctx.db.patch(item._id, {
			status: "resolved",
			outcome: { type: "obsolete" },
			closedAt: now,
			updatedAt: nextVersion(item),
		});
		await closedPost(ctx, item._id);
		await audit(ctx, {
			owner,
			actor: "helm",
			action: "resolved",
			itemId: item._id,
			detail: "obsolete",
		});
	}
}

/**
 * A suggestion item closed another way (the owner's own resolve): its row
 * stops being open too, so the week's dedupe and the card agree.
 */
export async function closeReviewOfItem(ctx: MutationCtx, itemId: Id<"items">) {
	const row = await ctx.db
		.query("ruleReviews")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.unique();
	if (row?.state === "open")
		await ctx.db.patch(row._id, { state: "obsolete", updatedAt: Date.now() });
}
