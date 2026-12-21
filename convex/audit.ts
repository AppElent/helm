import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireCaller } from "./lib/auth";
import { EDITED, type EditDetail, SYNCED } from "./lib/edits";
import { ownItem } from "./lib/items";

/**
 * An "edited" row's detail as history shows it: the field and its value,
 * without the sync's ordering bookkeeping (`linearAt`, `rule`). A detail
 * that does not parse is left out.
 */
function editedDetail(detail: string | undefined): string | undefined {
	try {
		const { field, value } = JSON.parse(detail ?? "") as Partial<EditDetail>;
		if (typeof field !== "string" || typeof value !== "string") return;
		return JSON.stringify({ field, value });
	} catch {
		return;
	}
}

/**
 * Who did what to one item, oldest first (the item's history). The sync's
 * "synced" rows are bookkeeping and stay out; "edited" rows keep only what
 * the person changed.
 */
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
			.filter((row) => row.owner === caller.userId && row.action !== SYNCED)
			.map(({ actor, action, detail, at }) => ({
				actor,
				action,
				detail: action === EDITED ? editedDetail(detail) : detail,
				at,
			}));
	},
});
