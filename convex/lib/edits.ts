/**
 * Triaged's field edits (APP-1198) and sync writes, ordered by Linear's
 * clock. An edit Linear took carries the issue's `updatedAt` after it; a
 * sync carries the `updatedAt` it read. Per field the row keeps the value
 * with the newest Linear time. At the same time an edit wins over a
 * snapshot read before Helm recorded the edit (it may predate it), and a
 * snapshot read after that holds the edit, so it decides; two edits with
 * different values are settled by reading Linear again. An edit counts
 * only while the row's source still reads the field the way it did then
 * (its rule): after the source changes, the snapshot decides.
 *
 * Renames (APP-1326): renaming a project or label in Linear does not move
 * an issue's `updatedAt`. The first run that starts after an edit landed
 * shows the new name, because its snapshot holds the edit; a run without a
 * start time keeps the edit until the issue changes again. A snapshot
 * whose labels may be cut (more than the sync query reads) is not trusted
 * that way for a field read from labels, since the edit's label may be
 * past the cut.
 *
 * Where (APP-1326): the row keeps a small clock, `items.pullClock`: the
 * newest Linear time a sync read and the newest an edit carries. Per rule
 * the newest edit is in the row's `pullEdits` document, which a sync reads
 * only when an edit can outweigh its snapshot, so a full run reads little
 * more than the rows however many edits they had.
 * A row from before it has none yet: its order is read from its whole
 * audit history ("edited" and "synced" rows, as APP-1198 wrote them), in
 * bounded parts ({@link settleClock}), and kept once something writes the
 * row: a sync that leaves the row alone reads it again next time. A sync or edit reads within its own
 * budget; what is left `sync.migratePullClocks` reads in the background.
 * Until a row's history is read the sync leaves it as it shows (no update,
 * reopen or close) and an edit answer is only recorded.
 */
import { getDocumentSize, type Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { clockEditValidator, pullClockValidator } from "./validators";

export type EditField = "app" | "priority" | "risk" | "type";

/** The audit action of an edit Linear took; its detail is {@link EditDetail}. */
export const EDITED = "edited";
/** The audit action APP-1198's syncs wrote; detail `{ linearAt }`. */
export const SYNCED = "synced";

/** How many rules' newest edits a row's clock keeps, all fields together. */
export const CLOCK_RULES = 16;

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

/** A row's order as the row keeps it (`items.pullClock`). */
export type RowClock = Infer<typeof pullClockValidator>;
type ClockEdit = Infer<typeof clockEditValidator>;
/** A row's whole order: what the row keeps, with its edits read. */
export type PullClock = Omit<RowClock, "edits" | "newestEditAt"> & {
	edits: ClockEdit[];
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

const EDIT_FIELDS: EditField[] = ["app", "priority", "risk", "type"];

/** Each field's current rule: an edit under it is never dropped. */
export function currentRules(ruleOf: RuleOf): ReadonlySet<string> {
	return new Set(EDIT_FIELDS.map(ruleOf));
}

/**
 * The newest edit of a field; `ambiguous` when two differ at that time.
 * `at` is when Helm recorded it, after Linear took it.
 */
export type LatestEdit = EditDetail & { ambiguous: boolean; at: number };

export type RowHistory = {
	/** Each field's newest edit under its current rule. */
	edits: Map<EditField, LatestEdit>;
	/** When Helm recorded the row's newest edit answer, under any rule. */
	editedAt?: number;
	/** The newest Linear time a sync read. */
	syncedAt?: number;
	/** What the row keeps of its order, to write back. */
	row: RowClock;
	/** The row does not hold `row` yet: its history was just read. */
	changed: boolean;
	/** What the row's edits document holds, when it was read. */
	stored?: ClockEdit[];
	/**
	 * Stores a history just read and returns what the row keeps of it: only
	 * a caller that writes the row stores it, so a row the sync leaves alone
	 * costs no write (it is read again next time).
	 */
	persist?: () => Promise<RowClock>;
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
 * The clock with this edit in it: per rule the newest by Linear time, with
 * when Helm first recorded it. An older answer changes only `editedAt`;
 * the same answer again keeps the earliest time it was recorded.
 */
export function addEdit(
	clock: PullClock,
	edit: ClockEdit,
	/** The fields' current rules, when known: their edits always stay. */
	current: ReadonlySet<string> = new Set(),
): PullClock {
	const seen = clock.edits.find((e) => e.rule === edit.rule);
	// The same answer again is no new edit: a run that started after the
	// first can still close the row.
	const repeat = seen?.linearAt === edit.linearAt && seen.value === edit.value;
	const editedAt = repeat
		? clock.editedAt
		: Math.max(clock.editedAt ?? edit.at, edit.at);
	let edits: ClockEdit[];
	if (!seen || edit.linearAt > seen.linearAt)
		edits = [...clock.edits.filter((e) => e !== seen), edit];
	else if (edit.linearAt === seen.linearAt)
		// The same time again: two values make it ambiguous, and Helm first
		// recorded it at the earliest of the two, whichever was read first.
		edits = clock.edits.map((e) =>
			e === seen
				? {
						...seen,
						at: Math.min(seen.at, edit.at),
						...(edit.value !== seen.value ? { ambiguous: true } : {}),
					}
				: e,
		);
	else edits = clock.edits;
	// Past the cap the rules longest without an edit go, a source rarely
	// returns to a rule that old. What stays: the current rules' edits, and
	// per field its newest by when Helm recorded it and every edit at its
	// newest Linear time: where the current rule is not known, each may be.
	edits = [...edits].sort((a, b) => a.at - b.at || a.linearAt - b.linearAt);
	const newest = new Map<string, number>();
	for (const e of edits)
		newest.set(
			e.field,
			Math.max(newest.get(e.field) ?? e.linearAt, e.linearAt),
		);
	// Sorted oldest first: the last entry of each field is its newest.
	const kept = new Set([
		...new Map(edits.map((e) => [e.field, e])).values(),
		...edits.filter(
			(e) => current.has(e.rule) || e.linearAt === newest.get(e.field),
		),
	]);
	// Still past the cap (many rules stamped alike): ties go too, oldest
	// first, but one edit at each field's newest Linear time stays. With
	// the current rules (of two sources at most: a move the sync may refuse)
	// and each field's newest by `at` that is at most sixteen, so the cap
	// always holds.
	const strong = new Set([
		...new Map(edits.map((e) => [e.field, e])).values(),
		...new Map(
			edits
				.filter((e) => e.linearAt === newest.get(e.field))
				.map((e) => [e.field, e]),
		).values(),
		...edits.filter((e) => current.has(e.rule)),
	]);
	for (const keep of [kept, strong])
		while (edits.length > CLOCK_RULES) {
			const drop = edits.findIndex((e) => !keep.has(e));
			if (drop < 0) break;
			edits.splice(drop, 1);
		}
	return { ...clock, editedAt, edits };
}

/**
 * How many audit rows of rows from before `pullClock` one sync run or edit
 * reads, and one background migration call: each stays well within
 * Convex's 32,000 documents per transaction (APP-1326).
 */
export const LEGACY_READS = 4_000;

/**
 * How many bytes of rows' `pullEdits` documents one sync transaction reads
 * (APP-2125). A full account whose snapshots cut labels reads every row's
 * edits; with the rows themselves that passes Convex's 16 MiB. One document
 * holds at most `CLOCK_RULES` edits of short values (`LIMITS.name`), so this
 * stays a few hundred rows per transaction.
 */
export const EDIT_READ_BYTES = 4 * 1024 * 1024;

/** What one transaction may still read of legacy audit histories. */
export type LegacyBudget = {
	left: number;
	/** Rows whose history is left for the background migration. */
	deferred: Id<"items">[];
	/**
	 * What it may still read of `pullEdits`, when bounded: rows whose edits
	 * no longer fit go in `later`, left as they show for a next transaction.
	 */
	edits?: { left: number; later: Set<Id<"items">> };
};

export function legacyBudget(
	left = LEGACY_READS,
	/** Bounds the bytes of `pullEdits` it reads too. */
	editBytes?: number,
): LegacyBudget {
	return {
		left,
		deferred: [],
		...(editBytes === undefined
			? {}
			: { edits: { left: editBytes, later: new Set() } }),
	};
}

/** The clock with these audit rows of a row from before it folded in. */
function foldLegacy(
	clock: PullClock,
	rows: Doc<"audit">[],
	current: ReadonlySet<string> | undefined,
): PullClock {
	clock = { ...clock };
	for (const row of rows) {
		if (row.action !== EDITED && row.action !== SYNCED) continue;
		const detail = parse(row.detail);
		if (!detail) continue;
		const linearAt = detail.linearAt as number;
		if (row.action === SYNCED) {
			clock.syncedAt = Math.max(clock.syncedAt ?? linearAt, linearAt);
			continue;
		}
		if (
			typeof detail.field !== "string" ||
			typeof detail.value !== "string" ||
			typeof detail.rule !== "string"
		)
			continue;
		clock = addEdit(
			clock,
			{
				rule: detail.rule,
				field: detail.field as EditField,
				value: detail.value,
				linearAt,
				at: row.at,
			},
			current,
		);
	}
	const last = rows.at(-1);
	return last ? { ...clock, legacyAfter: last._creationTime } : clock;
}

/** Drops undefined fields: the row keeps only what is set. */
function defined<T extends object>(value: T): T {
	return Object.fromEntries(
		Object.entries(value).filter(([, field]) => field !== undefined),
	) as T;
}

/** The row's edits, from its `pullEdits` document, counted in `budget`. */
async function readEdits(
	ctx: MutationCtx,
	row: RowClock | undefined,
	budget?: LegacyBudget,
): Promise<ClockEdit[]> {
	if (!row?.edits) return [];
	const doc = await ctx.db.get(row.edits);
	if (doc && budget?.edits) budget.edits.left -= getDocumentSize(doc);
	return doc?.edits ?? [];
}

/** The whole order of what a row keeps and its edits. */
function whole(row: RowClock | undefined, edits: ClockEdit[]): PullClock {
	const { edits: _id, newestEditAt: _newest, ...rest } = row ?? {};
	return { ...rest, edits };
}

/** What the row would keep of a clock whose edits are not stored yet. */
function summary(stored: RowClock | undefined, clock: PullClock): RowClock {
	const { edits, ...rest } = clock;
	return defined({
		...rest,
		edits: stored?.edits,
		newestEditAt: edits.length
			? Math.max(...edits.map((e) => e.linearAt))
			: undefined,
	});
}

/**
 * Stores the clock's edits when they changed (`stored` is what the
 * document holds) and returns what the row keeps of it.
 */
async function storeClock(
	ctx: MutationCtx,
	item: Doc<"items">,
	row: RowClock | undefined,
	clock: PullClock,
	stored: ClockEdit[],
): Promise<RowClock> {
	const { edits, ...rest } = clock;
	let id = row?.edits;
	if (edits !== stored && edits.length) {
		const doc = { owner: item.owner, itemId: item._id, edits };
		if (id) await ctx.db.replace(id, doc);
		else id = await ctx.db.insert("pullEdits", doc);
	}
	return defined({
		...rest,
		edits: id,
		newestEditAt: edits.length
			? Math.max(...edits.map((e) => e.linearAt))
			: undefined,
	});
}

/**
 * What the row keeps of its order once its audit history from before
 * `pullClock` is read: reads within `budget`, oldest first. While some is
 * left it writes what it read, so the next reader goes on from there,
 * returns `undefined` and adds the row to `budget.deferred`. A finished
 * clock goes on the row only with `write`: a sync writes it with the rest
 * of the row. `current` are the fields' current rules, when known.
 */
export async function settleClock(
	ctx: MutationCtx,
	item: Doc<"items">,
	budget: LegacyBudget,
	write = true,
	current?: ReadonlySet<string>,
): Promise<RowClock | undefined> {
	return (await settle(ctx, item, budget, write, current))?.row;
}

/**
 * {@link settleClock}, with the edits it just folded (`undefined` when the
 * row was settled already): its caller need not read them back.
 */
async function settle(
	ctx: MutationCtx,
	item: Doc<"items">,
	budget: LegacyBudget,
	write: boolean,
	current?: ReadonlySet<string>,
): Promise<
	| { row: RowClock; edits?: ClockEdit[]; persist?: () => Promise<RowClock> }
	| undefined
> {
	const stored = item.pullClock;
	if (stored && stored.legacyAfter === undefined) return { row: stored };
	const before = await readEdits(ctx, stored, budget);
	let clock: PullClock = {
		...whole(stored, before),
		legacyAfter: stored?.legacyAfter ?? 0,
	};
	let read = 0;
	while (budget.left > 0) {
		const want = budget.left;
		const after = clock.legacyAfter ?? 0;
		const rows = await ctx.db
			.query("audit")
			.withIndex("by_item", (q) =>
				q.eq("itemId", item._id).gt("_creationTime", after),
			)
			.take(want);
		budget.left -= rows.length;
		read += rows.length;
		clock = foldLegacy(clock, rows, current);
		if (rows.length < want) {
			const { legacyAfter: _read, ...settled } = clock;
			if (write) {
				const row = await storeClock(ctx, item, stored, settled, before);
				await ctx.db.patch(item._id, { pullClock: row });
				return { row, edits: settled.edits };
			}
			// Stored only by a caller that writes the row, once.
			let saved: Promise<RowClock> | undefined;
			const persist = () => {
				saved ??= storeClock(ctx, item, stored, settled, before);
				return saved;
			};
			return { row: summary(stored, settled), edits: settled.edits, persist };
		}
	}
	if (read)
		await ctx.db.patch(item._id, {
			pullClock: await storeClock(ctx, item, stored, clock, before),
		});
	budget.deferred.push(item._id);
	return undefined;
}

/**
 * The row's newest edit per field and newest sync, by Linear's clock. Only
 * edits made under the field's current rule count. Reads the row's edits
 * only when one can outweigh a snapshot read at `readAt` by a run that
 * started at `startedAt`, as {@link keepNewerEdits} weighs them (or always,
 * with `readAt` "all"); `undefined` while its history from before the
 * clock is still being read ({@link settleClock}), or when its edits are
 * needed past what `budget` may read of them (the row is in its `later`).
 */
export async function rowHistory(
	ctx: MutationCtx,
	item: Doc<"items">,
	ruleOf: RuleOf,
	budget: LegacyBudget,
	readAt: number | undefined | "all",
	startedAt?: number,
	/** Fields the snapshot may have read wrong: their labels were cut. */
	cut: ReadonlySet<EditField> = new Set(),
	/** More rules whose edits stay: the row's own source's, say. */
	keep: ReadonlySet<string> = new Set(),
): Promise<RowHistory | undefined> {
	const settled = await settle(
		ctx,
		item,
		budget,
		false,
		new Set([...currentRules(ruleOf), ...keep]),
	);
	if (!settled) return undefined;
	const { row } = settled;
	const newest = row.newestEditAt;
	// An edit stamped like the snapshot counts only while the run may have
	// read Linear before Helm recorded it, or missed its label.
	const needed =
		readAt === "all" ||
		(readAt !== undefined &&
			newest !== undefined &&
			(newest > readAt ||
				(newest === readAt &&
					(startedAt === undefined ||
						cut.size > 0 ||
						startedAt <= (row.editedAt ?? Number.NEGATIVE_INFINITY)))));
	const history: RowHistory = {
		edits: new Map(),
		editedAt: row.editedAt,
		syncedAt: row.syncedAt,
		row,
		changed: row !== item.pullClock,
	};
	// Edits just folded from the audit history need no read back. Past the
	// budget the row waits: deciding it without them could undo an edit.
	if (
		needed &&
		!settled.edits &&
		row.edits &&
		budget.edits &&
		budget.edits.left <= 0
	) {
		budget.edits.later.add(item._id);
		return undefined;
	}
	const edits = needed
		? (settled.edits ?? (await readEdits(ctx, row, budget)))
		: [];
	if (needed) history.stored = edits;
	if (settled.persist) history.persist = settled.persist;
	for (const edit of edits) {
		const field = edit.field as EditField;
		if (edit.rule !== ruleOf(field)) continue;
		history.edits.set(field, {
			field,
			value: edit.value,
			linearAt: edit.linearAt,
			rule: edit.rule,
			ambiguous: edit.ambiguous ?? false,
			at: edit.at,
		});
	}
	return history;
}

/**
 * Adds an edit answer to the row's order, also to a row whose history from
 * before the clock is still being read (`history` undefined).
 */
export async function recordEdit(
	ctx: MutationCtx,
	item: Doc<"items">,
	history: RowHistory | undefined,
	edit: ClockEdit,
	current: ReadonlySet<string> = new Set([edit.rule]),
) {
	// A history just read is stored first: its edits are what the
	// document then holds.
	const row = history?.persist
		? await history.persist()
		: (history?.row ?? (await ctx.db.get(item._id))?.pullClock);
	const stored = history?.stored ?? (await readEdits(ctx, row));
	const clock = history
		? whole(row, stored)
		: { ...whole(row, stored), legacyAfter: row?.legacyAfter ?? 0 };
	await ctx.db.patch(item._id, {
		pullClock: await storeClock(
			ctx,
			item,
			row,
			addEdit(clock, edit, current),
			stored,
		),
	});
}

/** A row's whole order, edits included; for tests and checks. */
export async function readClock(
	ctx: MutationCtx,
	item: Doc<"items">,
): Promise<PullClock | undefined> {
	if (!item.pullClock) return undefined;
	return whole(item.pullClock, await readEdits(ctx, item.pullClock));
}

/**
 * What the row keeps of its order with a sync's read of it, with the
 * `updatedAt` it read, also when the row stayed the same: an edit Linear
 * took before that read can no longer change the row. `undefined` when the
 * row already holds it; the sync writes it in the same patch as the row.
 */
export async function syncedClock(
	history: RowHistory,
	linearAt: number | undefined,
): Promise<RowClock | undefined> {
	const syncedAt =
		linearAt === undefined
			? history.syncedAt
			: Math.max(history.syncedAt ?? linearAt, linearAt);
	if (syncedAt === history.row.syncedAt && !history.changed) return undefined;
	const row = history.persist ? await history.persist() : history.row;
	return defined({ ...row, syncedAt });
}

/**
 * Whether the row was edited after `since` (Helm's clock): a run that
 * started before the edit cannot say the issue stopped matching. A row
 * whose history is still being read counts as edited. `persist` stores a
 * history just read, for a caller that writes the row.
 */
export async function editedSince(
	ctx: MutationCtx,
	item: Doc<"items">,
	since: number,
	budget: LegacyBudget,
	current?: ReadonlySet<string>,
): Promise<{ edited: boolean; persist?: () => Promise<RowClock> }> {
	const settled = await settle(ctx, item, budget, false, current);
	if (!settled) return { edited: true };
	return {
		edited: (settled.row.editedAt ?? Number.NEGATIVE_INFINITY) >= since,
		...(settled.persist ? { persist: settled.persist } : {}),
	};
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
