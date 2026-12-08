import {
	SOURCE_LIMITS,
	type SourceCatalog,
	type SourceDraft,
	STATE_TYPE_PREFIX,
} from "./sources.ts";

/**
 * The source form's rules, shared by the web form (W8) and the iOS form
 * (V5): what Save and Test send, what changed, the typed time, and what
 * Save refuses (W9e). Each platform keeps its own editing shape and calls
 * these on a `SourceDraft`, so a fix lands once.
 */

/**
 * A source's fields as the forms name them, in the order a save problem is
 * reported. Each platform lists changed fields in its own tab order.
 */
export const SOURCE_DRAFT_FIELDS = [
	"name",
	"enabled",
	"section",
	"team",
	"project",
	"labels",
	"excludeLabels",
	"states",
	"assignee",
	"time",
	"unsureLabels",
	"unsureMissing",
	"app",
	"type",
	"risk",
] as const;
export type SourceDraftField = (typeof SOURCE_DRAFT_FIELDS)[number];

/** Drops unset values, empty lists and empty objects, so equal rules compare equal. */
function prune(value: unknown): unknown {
	if (Array.isArray(value)) return value.length ? value : undefined;
	if (value && typeof value === "object") {
		const entries = Object.entries(value)
			.map(([key, inner]) => [key, prune(inner)] as const)
			.filter(([, inner]) => inner !== undefined)
			.sort(([a], [b]) => a.localeCompare(b));
		return entries.length ? Object.fromEntries(entries) : undefined;
	}
	return value === "" ? undefined : value;
}

/**
 * What Save and Test send: the name trimmed, empty values dropped, and the
 * unsure rule only for Triaged (the form keeps it while the section is
 * Nieuw, so switching back restores it).
 */
export function cleanDraft(draft: SourceDraft): SourceDraft {
	return {
		name: draft.name.trim(),
		enabled: draft.enabled,
		section: draft.section,
		filter: (prune(draft.filter) ?? {}) as SourceDraft["filter"],
		unsure:
			draft.section === "triaged"
				? (prune(draft.unsure) as SourceDraft["unsure"])
				: undefined,
		fields: prune(draft.fields) as SourceDraft["fields"],
	};
}

function part(saved: SourceDraft, field: SourceDraftField): unknown {
	switch (field) {
		case "name":
		case "enabled":
		case "section":
			return saved[field];
		case "time":
			return saved.filter.age;
		case "unsureLabels":
			return saved.unsure?.labels;
		case "unsureMissing":
			return saved.unsure?.missing;
		case "app":
		case "type":
		case "risk":
			return saved.fields?.[field];
		default:
			return saved.filter[field];
	}
}

/**
 * Soort or Risico as chosen: not shown, or "Labelgroep" with its group.
 * Read before `cleanDraft`, so "Labelgroep" without a group still counts as
 * a change and Save can say "Kies een labelgroep.".
 */
function groupChoice(draft: SourceDraft, field: "type" | "risk"): string {
	const group = draft.fields?.[field];
	return group === undefined ? "" : `group|${group.labelGroup.trim()}`;
}

/**
 * The fields whose saved value differs, in `SOURCE_DRAFT_FIELDS` order.
 * Pass the drafts as edited, before `cleanDraft`.
 */
export function changedFields(
	initial: SourceDraft,
	draft: SourceDraft,
): SourceDraftField[] {
	const before = cleanDraft(initial);
	const after = cleanDraft(draft);
	return SOURCE_DRAFT_FIELDS.filter((field) =>
		field === "type" || field === "risk"
			? groupChoice(initial, field) !== groupChoice(draft, field)
			: JSON.stringify(part(before, field)) !==
				JSON.stringify(part(after, field)),
	);
}

export function isDirty(initial: SourceDraft, draft: SourceDraft): boolean {
	return changedFields(initial, draft).length > 0;
}

/** The time rule's amount in the unit people read: whole days, else hours. */
export function ageParts(hours: number): {
	amount: number;
	unit: "hours" | "days";
} {
	return hours >= 24 && hours % 24 === 0
		? { amount: hours / 24, unit: "days" }
		: { amount: hours, unit: "hours" };
}

/**
 * A typed amount in hours, or undefined when it is not a whole number above
 * 0 or exceeds `SOURCE_LIMITS.ageHours`.
 */
export function ageHours(
	text: string,
	unit: "hours" | "days",
): number | undefined {
	if (!/^\d+$/.test(text.trim())) return undefined;
	const amount = Number(text.trim());
	const hours = unit === "days" ? amount * 24 : amount;
	return amount > 0 && hours <= SOURCE_LIMITS.ageHours ? hours : undefined;
}

export type GoneKind = "label" | "team" | "project" | "state" | "user";

/** A value the rule names that the provider no longer has (W9e). */
export type GoneValue = { field: SourceDraftField; kind: GoneKind; id: string };

/**
 * Values in the draft the catalog no longer has, in field order. Without a
 * catalog (loading, or the provider is down) nothing counts as gone.
 */
export function goneValues(
	draft: SourceDraft,
	catalog: SourceCatalog | undefined,
): GoneValue[] {
	if (!catalog) return [];
	const has = (list: { id: string }[], id: string) =>
		list.some((entry) => entry.id === id);
	const gone: GoneValue[] = [];
	const check = (
		field: SourceDraftField,
		kind: GoneKind,
		list: { id: string }[],
		ids: (string | undefined)[] | undefined,
	) => {
		for (const id of ids ?? [])
			if (id && !has(list, id)) gone.push({ field, kind, id });
	};
	const { filter } = draft;
	// Filters and unsure name plain labels; Soort and Risico name label
	// groups. A group never passes as a label, nor a label as a group.
	const labels = catalog.labels.filter((label) => !label.isGroup);
	const groups = catalog.labels.filter((label) => label.isGroup);
	check("team", "team", catalog.teams, [filter.team]);
	check("project", "project", catalog.projects, [filter.project]);
	check("labels", "label", labels, filter.labels);
	check("excludeLabels", "label", labels, filter.excludeLabels);
	check(
		"states",
		"state",
		catalog.states,
		filter.states?.filter((id) => !id.startsWith(STATE_TYPE_PREFIX)),
	);
	if (filter.assignee !== "me" && filter.assignee !== "none")
		check("assignee", "user", catalog.users, [filter.assignee]);
	if (draft.section === "triaged")
		check("unsureLabels", "label", labels, draft.unsure?.labels);
	check("type", "label", groups, [draft.fields?.type?.labelGroup]);
	check("risk", "label", groups, [draft.fields?.risk?.labelGroup]);
	return gone;
}

/** Something Save refuses, and the field it belongs to. */
export type DraftProblem =
	| { type: "name"; field: "name" }
	| { type: "prefix"; field: "app" }
	| { type: "group"; field: "type" | "risk" }
	| { type: "gone"; field: SourceDraftField; value: GoneValue };

/**
 * Soort and Risico set to "Labelgroep" with no group chosen yet (an empty
 * `labelGroup`): they would save as "Niet tonen", so Save refuses them on
 * their row with "Kies een labelgroep.". Pass the draft before
 * `cleanDraft`, which drops the empty group.
 */
export function missingGroups(draft: SourceDraft): ("type" | "risk")[] {
	return (["type", "risk"] as const).filter((field) => {
		const group = draft.fields?.[field];
		return group !== undefined && !group.labelGroup.trim();
	});
}

/**
 * Everything Save refuses, in `SOURCE_DRAFT_FIELDS` order: an empty name,
 * values the provider no longer has, a label prefix left empty, Soort or
 * Risico on "Labelgroep" without a group. The time amount is the form's own
 * check: a draft only holds a valid one. Pass the draft as edited, before
 * `cleanDraft`.
 */
export function draftProblems(
	draft: SourceDraft,
	catalog: SourceCatalog | undefined,
): DraftProblem[] {
	const problems: DraftProblem[] = [];
	if (!draft.name.trim()) problems.push({ type: "name", field: "name" });
	for (const value of goneValues(draft, catalog))
		problems.push({ type: "gone", field: value.field, value });
	const app = draft.fields?.app;
	if (app?.from === "labelPrefix" && !app.prefix?.trim())
		problems.push({ type: "prefix", field: "app" });
	for (const field of missingGroups(draft))
		problems.push({ type: "group", field });
	const order = (field: SourceDraftField) => SOURCE_DRAFT_FIELDS.indexOf(field);
	// A stable sort: gone values keep their order within a field.
	return problems.sort((a, b) => order(a.field) - order(b.field));
}

/** The first thing Save refuses, or null. */
export function draftProblem(
	draft: SourceDraft,
	catalog: SourceCatalog | undefined,
): DraftProblem | null {
	return draftProblems(draft, catalog)[0] ?? null;
}
