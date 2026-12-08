/**
 * Triaged's field edits (APP-1198) in the item's audit history. Each edit
 * Linear took is an "edited" row with Linear's `updatedAt` after it, so an
 * edit's answer and a sync's snapshot land in the order Linear applied
 * them, without a field on `items`.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export type EditField = "app" | "priority" | "risk" | "type";

/** The audit action of an edit Linear took; its detail is {@link EditDetail}. */
export const EDITED = "edited";

/** What an "edited" audit row records: the field, its value, Linear's time. */
export type EditDetail = { field: EditField; value: string; linearAt: number };

function editDetail(detail: string | undefined): EditDetail | undefined {
	try {
		const parsed = JSON.parse(detail ?? "");
		return typeof parsed?.linearAt === "number" &&
			typeof parsed.field === "string"
			? parsed
			: undefined;
	} catch {
		return undefined;
	}
}

/** The newest edit per field Linear took on this row. */
export async function latestEdits(
	ctx: MutationCtx,
	itemId: Id<"items">,
): Promise<Map<EditField, EditDetail>> {
	const rows = await ctx.db
		.query("audit")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.filter((q) => q.eq(q.field("action"), EDITED))
		.collect();
	const latest = new Map<EditField, EditDetail>();
	for (const row of rows) {
		const detail = editDetail(row.detail);
		if (!detail) continue;
		const seen = latest.get(detail.field);
		if (!seen || detail.linearAt >= seen.linearAt)
			latest.set(detail.field, detail);
	}
	return latest;
}

type RowFields = Pick<Doc<"items">, "app" | "appKey" | "tier" | "issue">;

/**
 * A sync's fields for an open row, keeping each value a Triaged edit set
 * after the snapshot was read (`readAt`, the issue's `updatedAt` then): an
 * in-flight sync never undoes an edit Linear took. A snapshot as new as the
 * edit or newer already holds it, or a later change, and wins.
 */
export function keepNewerEdits<T extends RowFields>(
	fields: T,
	existing: RowFields,
	edits: Map<EditField, EditDetail>,
	readAt: number | undefined,
): T {
	if (readAt === undefined) return fields;
	const newer = (field: EditField) => {
		const edit = edits.get(field);
		return edit !== undefined && edit.linearAt > readAt;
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
