import { SOURCE_SECTIONS } from "@helm/core/sources";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** The caller's open pulled rows in Nieuw and Triaged. */
export async function openPulledItems(
	ctx: QueryCtx | MutationCtx,
	owner: string,
): Promise<Doc<"items">[]> {
	const rows: Doc<"items">[] = [];
	for (const section of SOURCE_SECTIONS)
		rows.push(
			...(await ctx.db
				.query("items")
				.withIndex("by_owner_section_status", (q) =>
					q.eq("owner", owner).eq("section", section).eq("status", "open"),
				)
				.collect()),
		);
	return rows.filter((row) => row.origin.type === "pull");
}

/** A version newer than the item's: answers name the version they saw. */
export function nextVersion(item: Doc<"items">): number {
	return Math.max(Date.now(), item.updatedAt + 1);
}

/**
 * Closes a pulled row that no source matches any more. `obsolete` tells the
 * sync it may open the row again when the issue matches later; an answered
 * row stays answered.
 */
export async function closePulled(
	ctx: MutationCtx,
	item: Doc<"items">,
	/** More of the row to write in the same patch. */
	extra: Partial<Doc<"items">> = {},
) {
	const now = Date.now();
	await ctx.db.patch(item._id, {
		...extra,
		status: "resolved",
		closedAt: now,
		outcome: { type: "obsolete" },
		updatedAt: nextVersion(item),
	});
}

/** Closes the open rows a source put in (deleted, disabled or its connection removed). */
export async function closeSourceItems(
	ctx: MutationCtx,
	owner: string,
	sourceIds: Id<"sources">[],
): Promise<number> {
	const ids = new Set<string>(sourceIds);
	let closed = 0;
	for (const item of await openPulledItems(ctx, owner)) {
		if (item.origin.type !== "pull" || !ids.has(item.origin.sourceId)) continue;
		await closePulled(ctx, item);
		closed++;
	}
	return closed;
}
