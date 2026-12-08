/**
 * Triaged's field edits (APP-1198) and sync writes, ordered by Linear's
 * clock in the item's audit history, without a field on `items`. An edit
 * Linear took is an "edited" row with the issue's `updatedAt` after it; a
 * sync that changed the row is a "synced" row with the `updatedAt` it read.
 * Per field the row keeps the value with the newest Linear time. At the
 * same time an edit wins over a snapshot (a snapshot stamped like the edit
 * either holds it or was read before it), and two edits with different
 * values are settled by reading Linear again.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export type EditField = "app" | "priority" | "risk" | "type";

/** The audit action of an edit Linear took; its detail is {@link EditDetail}. */
export const EDITED = "edited";
/** The audit action of a sync that changed the row; detail `{ linearAt }`. */
export const SYNCED = "synced";

/** What an "edited" audit row records: the field, its value, Linear's time. */
export type EditDetail = { field: EditField; value: string; linearAt: number };

/** The newest edit of a field; `ambiguous` when two differ at that time. */
export type LatestEdit = EditDetail & { ambiguous: boolean };

export type RowHistory = {
	edits: Map<EditField, LatestEdit>;
	/** The newest Linear time a sync wrote to the row. */
	syncedAt?: number;
};

function parse(
	detail: string | undefined,
): Record<string, unknown> | undefined {
	try {
		const parsed = JSON.parse(detail ?? "");
		return parsed && typeof parsed.linearAt === "number" ? parsed : undefined;
	} catch {
		return undefined;
	}
}

/** The row's newest edit per field and newest sync, by Linear's clock. */
export async function rowHistory(
	ctx: MutationCtx,
	itemId: Id<"items">,
): Promise<RowHistory> {
	const rows = await ctx.db
		.query("audit")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.filter((q) =>
			q.or(q.eq(q.field("action"), EDITED), q.eq(q.field("action"), SYNCED)),
		)
		.collect();
	const history: RowHistory = { edits: new Map() };
	for (const row of rows) {
		const detail = parse(row.detail);
		if (!detail) continue;
		const linearAt = detail.linearAt as number;
		if (row.action === SYNCED) {
			history.syncedAt = Math.max(history.syncedAt ?? linearAt, linearAt);
			continue;
		}
		if (typeof detail.field !== "string" || typeof detail.value !== "string")
			continue;
		const field = detail.field as EditField;
		const value = detail.value;
		const seen = history.edits.get(field);
		if (!seen || linearAt > seen.linearAt)
			history.edits.set(field, { field, value, linearAt, ambiguous: false });
		else if (linearAt === seen.linearAt && value !== seen.value)
			seen.ambiguous = true;
	}
	return history;
}

/** Records a sync that changed the row, with the `updatedAt` it read. */
export async function recordSync(
	ctx: MutationCtx,
	item: Pick<Doc<"items">, "_id" | "owner">,
	linearAt: number | undefined,
) {
	if (linearAt === undefined) return;
	await ctx.db.insert("audit", {
		owner: item.owner,
		actor: "helm",
		action: SYNCED,
		itemId: item._id,
		detail: JSON.stringify({ linearAt }),
		at: Date.now(),
	});
}

type RowFields = Pick<Doc<"items">, "app" | "appKey" | "tier" | "issue">;

/**
 * A sync's fields for an open row, keeping each value a Triaged edit set
 * at or after the snapshot's time (`readAt`, the issue's `updatedAt` then):
 * an in-flight sync never undoes an edit Linear took. Two edits Linear
 * stamped alike with different values leave the field to the snapshot.
 */
export function keepNewerEdits<T extends RowFields>(
	fields: T,
	existing: RowFields,
	edits: Map<EditField, LatestEdit>,
	readAt: number | undefined,
): T {
	if (readAt === undefined) return fields;
	const newer = (field: EditField) => {
		const edit = edits.get(field);
		return (
			edit !== undefined &&
			(edit.linearAt > readAt || (edit.linearAt === readAt && !edit.ambiguous))
		);
	};
	const kept = { ...fields };
	if (newer("app")) {
		kept.app = existing.app;
		kept.appKey = existing.appKey;
	}
	if (newer("risk")) kept.tier = existing.tier;
	for (const field of ["priority", "type"] as const)
		if (newer(field))
			kept.issue = { ...kept.issue, [field]: existing.issue?.[field] };
	return kept;
}
