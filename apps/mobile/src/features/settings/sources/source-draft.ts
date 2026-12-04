import { serverErrorCode } from "@helm/core/errors";
import {
	SOURCE_EXAMPLES,
	SOURCE_MAX_ISSUES,
	type SourceAge,
	type SourceCatalog,
	type SourceDraft,
	type SourceExample,
	type SourceSection,
	type SourceTest,
	type SourceTestRow,
	type SourceView,
	STATE_TYPE_PREFIX,
} from "@helm/core/sources";
import type { Messages } from "../../../i18n";

/**
 * The source form's draft (V5): where it starts, whether it changed, what
 * "Bewaar" sends and what is wrong with it. Pure, so the form, its pickers
 * and the test sheet share one owner and the rules are tested without React.
 */

/** A deep copy; the draft never shares objects with saved data. */
function clone<T>(value: T): T {
	return value === undefined ? value : JSON.parse(JSON.stringify(value));
}

/** A new empty source: Nieuw, every open issue, App from the project. */
export function blankDraft(): SourceDraft {
	return {
		name: "",
		enabled: true,
		section: "new",
		filter: {},
		fields: { app: { from: "project" } },
	};
}

/** An example prefills the form only (W7b); its name is in the catalog. */
export function exampleDraft(
	example: SourceExample,
	name: string,
): SourceDraft {
	return {
		name,
		enabled: true,
		section: example.section,
		filter: clone(example.filter),
		unsure: example.unsure && clone(example.unsure),
		fields: { app: { from: "project" } },
	};
}

export function exampleByKey(key: string | undefined) {
	return SOURCE_EXAMPLES.find((example) => example.key === key);
}

export function sourceDraft(source: SourceView): SourceDraft {
	return {
		name: source.name,
		enabled: source.enabled,
		section: source.section,
		filter: clone(source.filter),
		unsure: source.unsure && clone(source.unsure),
		fields: source.fields && clone(source.fields),
	};
}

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

/** What "Bewaar" and "Test" send: trimmed, pruned, unsure only for Triaged. */
export function saveDraft(draft: SourceDraft): SourceDraft {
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

/** The fields "Wijzigingen weggooien?" names, in form order. */
export const DRAFT_FIELDS = [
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
	"unsure",
	"app",
	"type",
	"risk",
] as const;
export type DraftField = (typeof DRAFT_FIELDS)[number];

function part(draft: SourceDraft, field: DraftField): unknown {
	const saved = saveDraft(draft);
	switch (field) {
		case "name":
		case "enabled":
		case "section":
			return saved[field];
		case "time":
			return saved.filter.age;
		case "unsure":
			return saved.unsure;
		case "app":
		case "type":
		case "risk":
			return saved.fields?.[field];
		default:
			return saved.filter[field];
	}
}

export function changedFields(
	initial: SourceDraft,
	draft: SourceDraft,
): DraftField[] {
	return DRAFT_FIELDS.filter(
		(field) =>
			JSON.stringify(part(initial, field)) !==
			JSON.stringify(part(draft, field)),
	);
}

export function isDirty(initial: SourceDraft, draft: SourceDraft): boolean {
	return changedFields(initial, draft).length > 0;
}

/** Switching to Nieuw keeps the unsure rule in the draft; save drops it. */
export function withSection(
	draft: SourceDraft,
	section: SourceSection,
): SourceDraft {
	return { ...draft, section };
}

export type GoneKind = "label" | "team" | "project" | "state" | "user";

/** A value the rule names that the provider no longer has (W9e). */
export type GoneValue = { field: DraftField; kind: GoneKind; id: string };

/**
 * Values in the draft the catalog no longer has. Without a catalog
 * (loading, or the provider is down) nothing counts as gone.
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
		field: DraftField,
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
		check("unsure", "label", labels, draft.unsure?.labels);
	check("type", "label", groups, [draft.fields?.type?.labelGroup]);
	check("risk", "label", groups, [draft.fields?.risk?.labelGroup]);
	return gone;
}

export type DraftProblem =
	| { type: "name" }
	| { type: "prefix" }
	| { type: "group"; field: "type" | "risk" }
	| { type: "gone"; value: GoneValue };

/** The first thing "Bewaar" refuses, in form order, or null. */
export function draftProblem(
	draft: SourceDraft,
	catalog: SourceCatalog | undefined,
): DraftProblem | null {
	if (!draft.name.trim()) return { type: "name" };
	const gone = goneValues(draft, catalog);
	const first = DRAFT_FIELDS.flatMap((field) =>
		gone.filter((value) => value.field === field),
	)[0];
	if (first) return { type: "gone", value: first };
	const app = draft.fields?.app;
	if (app?.from === "labelPrefix" && !app.prefix?.trim())
		return { type: "prefix" };
	const [group] = missingGroups(draft);
	if (group) return { type: "group", field: group };
	return null;
}

/**
 * Soort and Risico set to "Labelgroep" with no group chosen yet: they would
 * save as "Niet tonen", so "Bewaar" refuses them on their row.
 */
export function missingGroups(draft: SourceDraft): ("type" | "risk")[] {
	return (["type", "risk"] as const).filter((field) => {
		const group = draft.fields?.[field];
		return group !== undefined && !group.labelGroup.trim();
	});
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

/** Typed amount → hours, or null when it is not a whole number above 0. */
export function ageHours(
	text: string,
	unit: "hours" | "days",
	maxHours: number,
): number | null {
	if (!/^\d+$/.test(text.trim())) return null;
	const amount = Number(text.trim());
	const hours = unit === "days" ? amount * 24 : amount;
	return amount > 0 && hours <= maxHours ? hours : null;
}

export const DEFAULT_AGE: SourceAge = {
	field: "created",
	op: "within",
	hours: 24,
};

/** V6: unsure rows first ("Twijfel · komt in Nu"), then the rest. */
export function testGroups(
	test: SourceTest,
	section: SourceSection,
): { key: "unsure" | "triaged" | "new"; rows: SourceTestRow[] }[] {
	const unsure = test.rows.filter((row) => row.uncertainty);
	const rest = test.rows.filter((row) => !row.uncertainty);
	return [
		{ key: "unsure" as const, rows: section === "triaged" ? unsure : [] },
		{
			key: section === "triaged" ? ("triaged" as const) : ("new" as const),
			rows: section === "triaged" ? rest : test.rows,
		},
	].filter((group) => group.rows.length > 0);
}

/** Which result state the test sheet shows. */
export function testOutcome(test: SourceTest): "none" | "broad" | "results" {
	if (test.total === 0) return "none";
	return test.total > SOURCE_MAX_ISSUES ? "broad" : "results";
}

/** Matching issues the sheet does not list. */
export function moreCount(test: SourceTest): number {
	return Math.max(0, test.total - test.rows.length);
}

/** How a failed test reads (W9d): revoked asks to reconnect. */
export function testFailure(caught: unknown): "revoked" | "invalid" | "failed" {
	const code = serverErrorCode(caught);
	if (code === "providerRevoked") return "revoked";
	if (code === "invalidInput") return "invalid";
	return "failed";
}

/** A known server code's message, else the fallback; never raw server text. */
export function failureText(
	t: Pick<Messages, "serverErrors">,
	caught: unknown,
	fallback: string,
): string {
	const code = serverErrorCode(caught);
	return code ? t.serverErrors[code] : fallback;
}
