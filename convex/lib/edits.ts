/**
 * Triaged's field edits (APP-1198) and sync writes, ordered by Linear's
 * clock in the item's audit history, without a field on `items`. An edit
 * Linear took is an "edited" row with the issue's `updatedAt` after it; a
 * sync that changed the row is a "synced" row with the `updatedAt` it read.
 * Per field the row keeps the value with the newest Linear time. At the
 * same time an edit wins over a snapshot read before Helm recorded the edit
 * (it may predate it), and a snapshot read after that holds the edit, so it
 * decides; two edits with different values are settled by reading Linear
 * again. An edit counts only while the row's source still reads the field
 * the way it did then (its rule): after the source changes, the snapshot
 * decides.
 *
 * Renames (APP-1326): renaming a project or label in Linear does not move
 * an issue's `updatedAt`. The first run that starts after an edit landed
 * shows the new name, because its snapshot holds the edit; a run without a
 * start time keeps the edit until the issue changes again.
 *
 * A snapshot whose labels may be cut (more than the sync query reads) is
 * not trusted that way for a field read from labels, since the edit's
 * label may be past the cut.
 *
 * The sync reads only the newest rows, in two index ranges for most rows:
 * the newest "synced" row (`by_item_action`), whose time only grows
 * ({@link recordSync}), and the item's newest {@link EDIT_WINDOW} edits.
 * Only a row with more edits than that also reads each field's newest
 * edits under its current rule (`by_item_rule`), so many edits of one field
 * never hide another's. An older edit of a field no longer decides: the
 * edits after it took later Linear times, unless that many edits of one
 * field were in flight at once. Edits recorded before APP-1326 carry no
 * `rule` column and are found only among the item's newest edits.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export type EditField = "app" | "priority" | "risk" | "type";

/** The audit action of an edit Linear took; its detail is {@link EditDetail}. */
export const EDITED = "edited";
/** The audit action of a sync that changed the row; detail `{ linearAt }`. */
export const SYNCED = "synced";

/** How many of a field's newest edits {@link rowHistory} reads. */
export const EDIT_WINDOW = 10;

const EDIT_FIELDS: readonly EditField[] = ["app", "priority", "risk", "type"];

/**
 * What an "edited" audit row records: the field, its value, Linear's time,
 * and the rule the edit followed ({@link editRule}).
 */
export type EditDetail = {
	field: EditField;
	value: string;
	linearAt: number;
	rule: string;
};

/**
 * How the source reads a field: the source and, for App, Soort and Risico,
 * its mapping. An edit made under another rule no longer says what the row
 * shows.
 */
export function editRule(
	sourceId: string,
	fields: Doc<"sources">["fields"],
	field: EditField,
): string {
	const how =
		field === "app"
			? `${fields?.app?.from ?? ""}:${fields?.app?.prefix ?? ""}`
			: field === "priority"
				? ""
				: (fields?.[field]?.labelGroup ?? "");
	return `${sourceId}|${field}|${how}`;
}

/** Each field's current rule, for {@link rowHistory}. */
export type RuleOf = (field: EditField) => string;

/**
 * The newest edit of a field; `ambiguous` when two differ at that time.
 * `at` is when Helm recorded it, after Linear took it.
 */
export type LatestEdit = EditDetail & { ambiguous: boolean; at: number };

export type RowHistory = {
	edits: Map<EditField, LatestEdit>;
	/** When Helm recorded the item's newest edit, under any rule. */
	editedAt?: number;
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

/**
 * The row's newest edit per field and newest sync, by Linear's clock. Only
 * edits made under the field's current rule count. Reads two index ranges
 * (six for a row with more than {@link EDIT_WINDOW} edits) and at most
 * 1 + 5 × {@link EDIT_WINDOW} rows, however long the history.
 */
export async function rowHistory(
	ctx: MutationCtx,
	itemId: Id<"items">,
	ruleOf: RuleOf,
): Promise<RowHistory> {
	const history: RowHistory = { edits: new Map() };
	const newestSync = await ctx.db
		.query("audit")
		.withIndex("by_item_action", (q) =>
			q.eq("itemId", itemId).eq("action", SYNCED),
		)
		.order("desc")
		.first();
	const synced = parse(newestSync?.detail);
	if (synced) history.syncedAt = synced.linearAt as number;
	const newestEdits = await ctx.db
		.query("audit")
		.withIndex("by_item_action", (q) =>
			q.eq("itemId", itemId).eq("action", EDITED),
		)
		.order("desc")
		.take(EDIT_WINDOW);
	history.editedAt = newestEdits[0]?.at;
	// Fewer than the window: that is every edit the item has.
	const perField =
		newestEdits.length < EDIT_WINDOW
			? []
			: await Promise.all(
					EDIT_FIELDS.map((field) =>
						ctx.db
							.query("audit")
							.withIndex("by_item_rule", (q) =>
								q.eq("itemId", itemId).eq("rule", ruleOf(field)),
							)
							.order("desc")
							.take(EDIT_WINDOW),
					),
				);
	const seenRows = new Set<string>();
	for (const row of [...newestEdits, ...perField.flat()]) {
		if (row.action !== EDITED || seenRows.has(row._id)) continue;
		seenRows.add(row._id);
		const detail = parse(row.detail);
		if (!detail) continue;
		const linearAt = detail.linearAt as number;
		if (typeof detail.field !== "string" || typeof detail.value !== "string")
			continue;
		const field = detail.field as EditField;
		if (detail.rule !== ruleOf(field)) continue;
		const value = detail.value;
		const seen = history.edits.get(field);
		if (!seen || linearAt > seen.linearAt)
			history.edits.set(field, {
				field,
				value,
				linearAt,
				rule: detail.rule as string,
				ambiguous: false,
				at: row.at,
			});
		else if (linearAt === seen.linearAt && value !== seen.value)
			seen.ambiguous = true;
	}
	return history;
}

/**
 * Records a sync's read of the row, with the `updatedAt` it read, also when
 * the row stayed the same: an edit Linear took before that read can no
 * longer change the row. Writes nothing when an earlier read already
 * covers it.
 */
export async function recordSync(
	ctx: MutationCtx,
	item: Pick<Doc<"items">, "_id" | "owner">,
	linearAt: number | undefined,
	history: RowHistory,
) {
	if (linearAt === undefined) return;
	if (history.syncedAt !== undefined && history.syncedAt >= linearAt) return;
	await ctx.db.insert("audit", {
		owner: item.owner,
		actor: "helm",
		action: SYNCED,
		itemId: item._id,
		detail: JSON.stringify({ linearAt }),
		at: Date.now(),
	});
}

/**
 * Whether the row was edited after `since` (Helm's clock): a run that
 * started before the edit cannot say the issue stopped matching.
 */
export async function editedSince(
	ctx: MutationCtx,
	itemId: Id<"items">,
	since: number,
): Promise<boolean> {
	const edit = await ctx.db
		.query("audit")
		.withIndex("by_item_action", (q) =>
			q.eq("itemId", itemId).eq("action", EDITED).gte("at", since),
		)
		.first();
	return edit !== null;
}

/** A snapshot read before the newest one the row already shows. */
export function stale(history: RowHistory, readAt: number | undefined) {
	return (
		readAt !== undefined &&
		history.syncedAt !== undefined &&
		readAt < history.syncedAt
	);
}

type RowFields = Pick<Doc<"items">, "app" | "appKey" | "tier" | "issue">;

/**
 * A sync's fields for an open row, keeping each value a Triaged edit set
 * after the snapshot's time (`readAt`, the issue's `updatedAt` then), or at
 * it when the run may have read Linear before the edit (`startedAt` not
 * after the edit's `at`, or unknown): an in-flight sync never undoes an
 * edit Linear took. Two edits Linear stamped alike with different values
 * leave the field to the snapshot.
 */
export function keepNewerEdits<T extends RowFields>(
	fields: T,
	edits: Map<EditField, LatestEdit>,
	readAt: number | undefined,
	startedAt?: number,
	/** Fields the snapshot may have read wrong: their labels were cut. */
	cut: ReadonlySet<EditField> = new Set(),
): T {
	if (readAt === undefined) return fields;
	const newer = (field: EditField) => {
		const edit = edits.get(field);
		if (edit === undefined) return false;
		if (edit.linearAt !== readAt) return edit.linearAt > readAt;
		// Stamped alike: a run that started after the edit landed holds it,
		// also with a project or label renamed since (no new `updatedAt`).
		return (
			!edit.ambiguous &&
			(startedAt === undefined || startedAt <= edit.at || cut.has(field))
		);
	};
	// The edit's own value: the row may show another rule's value by now.
	const value = (field: EditField) => edits.get(field)?.value as string;
	const kept = { ...fields };
	if (newer("app")) {
		kept.app = value("app");
		kept.appKey = value("app").trim().toLowerCase() || undefined;
	}
	if (newer("risk")) kept.tier = value("risk") as RowFields["tier"];
	for (const field of ["priority", "type"] as const)
		if (newer(field)) kept.issue = { ...kept.issue, [field]: value(field) };
	return kept;
}

/** The fields a source reads from the issue's labels. */
export function labelFields(
	fields: Doc<"sources">["fields"],
): ReadonlySet<EditField> {
	const read = new Set<EditField>(["risk", "type"]);
	if (fields?.app?.from === "labelPrefix") read.add("app");
	return read;
}
