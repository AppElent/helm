import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireCaller } from "./lib/auth";
import { ownItem } from "./lib/items";

/** Who did what to one item, oldest first (the item's history). */
export const forItem = query({
	args: { itemId: v.id("items") },
	returns: v.array(
		v.object({
			actor: v.string(),
			action: v.string(),
			detail: v.optional(v.string()),
			at: v.number(),
		}),
	),
	handler: async (ctx, { itemId }) => {
		const caller = await requireCaller(ctx);
		await ownItem(ctx, caller.userId, itemId);
		const rows = await ctx.db
			.query("audit")
			.withIndex("by_item", (q) => q.eq("itemId", itemId))
			.collect();
		return rows
			.filter((row) => row.owner === caller.userId)
			.map(({ actor, action, detail, at }) => ({ actor, action, detail, at }));
	},
});
