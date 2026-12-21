import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/**
 * The `updatedAt` for a change to one of `rows`, the owner's connections of
 * `kind`. A callback's is later than all of theirs, also within one
 * millisecond, so the owner's newest callback date only grows and the T3
 * start's undo mark never repeats (`threadStartMark`, APP-1209, APP-1563).
 * Other kinds keep the clock.
 */
export function nextStamp(
	kind: Doc<"connections">["kind"],
	rows: Doc<"connections">[],
): number {
	if (kind !== "callback") return Date.now();
	return Math.max(Date.now(), ...rows.map((row) => row.updatedAt + 1));
}

/** `nextStamp` for a change to `row` alone, from outside `connections`. */
export async function stampFor(
	ctx: MutationCtx,
	row: Doc<"connections">,
): Promise<number> {
	if (row.kind !== "callback") return Date.now();
	const sameKind = await ctx.db
		.query("connections")
		.withIndex("by_owner_kind", (q) =>
			q.eq("owner", row.owner).eq("kind", row.kind),
		)
		.collect();
	return nextStamp(row.kind, sameKind);
}
