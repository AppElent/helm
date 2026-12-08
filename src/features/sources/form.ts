import {
	ageHours,
	ageParts,
	changedFields as changedDraftFields,
	cleanDraft,
	draftProblems,
	type GoneKind,
} from "@helm/core/source-draft";
import {
	SOURCE_EXAMPLES,
	type SourceCatalog,
	type SourceDraft,
	type SourceExample,
	type SourceFilter,
	type SourceSection,
	type SourceView,
	STATE_TYPE_PREFIX,
	STATE_TYPES,
	type UnsureMissing,
} from "@helm/core/sources";

/**
 * The source form (W8) as the screen edits it, and its adapter to the
 * shared rules in `@helm/core/source-draft`: converting to and from a
 * `SourceDraft`, what changed, and what is invalid on save (W9e). Pure, so
 * the form component only renders.
 */
export type SourceForm = {
	name: string;
	enabled: boolean;
	section: SourceSection;
	/** "" is "Alle teams". */
	team: string;
	/** "" is "Alle projecten". */
	project: string;
	labels: string[];
	excludeLabels: string[];
	states: string[];
	/** "" is Iedereen; otherwise "me", "none" or a user id. */
	assignee: string;
	/** "" is no time rule. */
	ageField: "" | "created" | "updated";
	ageOp: "within" | "olderThan";
	/** As typed; checked on save. */
	ageAmount: string;
	ageUnit: "hours" | "days";
	unsureLabelOn: boolean;
	unsureLabels: string[];
	unsureMissingOn: boolean;
	unsureMissing: UnsureMissing[];
	appFrom: "project" | "team" | "labelPrefix";
	appPrefix: string;
	/** Soort and Risico read a label group ("Labelgroep"), or are not shown. */
	typeOn: boolean;
	riskOn: boolean;
	/** Label group ids; "" is none chosen yet. */
	typeGroup: string;
	riskGroup: string;
};

/**
 * The form's fields, in Tab order: the core field names, ordered as this
 * form shows them. Validation reports the first one first.
 */
export const FORM_FIELDS = [
	"name",
	"section",
	"enabled",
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
export type FormField = (typeof FORM_FIELDS)[number];

export function blankForm(): SourceForm {
	return {
		name: "",
		enabled: true,
		section: "new",
		team: "",
		project: "",
		labels: [],
		excludeLabels: [],
		states: [],
		assignee: "",
		ageField: "",
		ageOp: "within",
		ageAmount: "",
		ageUnit: "days",
		unsureLabelOn: false,
		unsureLabels: [],
		unsureMissingOn: false,
		unsureMissing: [],
		appFrom: "project",
		appPrefix: "",
		typeOn: false,
		riskOn: false,
		typeGroup: "",
		riskGroup: "",
	};
}

/** A stored source, or an example's prefill, as the form shows it. */
export function formFromDraft(
	draft: Pick<SourceDraft, "section" | "filter" | "unsure" | "fields"> &
		Partial<Pick<SourceDraft, "name" | "enabled">>,
): SourceForm {
	const { filter, unsure, fields } = draft;
	const age = filter.age;
	const parts = age ? ageParts(age.hours) : undefined;
	return {
		...blankForm(),
		name: draft.name ?? "",
		enabled: draft.enabled ?? true,
		section: draft.section,
		team: filter.team ?? "",
		project: filter.project ?? "",
		labels: [...(filter.labels ?? [])],
		excludeLabels: [...(filter.excludeLabels ?? [])],
		states: [...(filter.states ?? [])],
		assignee: filter.assignee ?? "",
		ageField: age?.field ?? "",
		ageOp: age?.op ?? "within",
		ageAmount: parts ? String(parts.amount) : "",
		ageUnit: parts?.unit ?? "days",
		unsureLabelOn: Boolean(unsure?.labels?.length),
		unsureLabels: [...(unsure?.labels ?? [])],
		unsureMissingOn: Boolean(unsure?.missing?.length),
		unsureMissing: [...(unsure?.missing ?? [])],
		appFrom: fields?.app?.from ?? "project",
		appPrefix: fields?.app?.prefix ?? "",
		typeOn: Boolean(fields?.type?.labelGroup),
		riskOn: Boolean(fields?.risk?.labelGroup),
		typeGroup: fields?.type?.labelGroup ?? "",
		riskGroup: fields?.risk?.labelGroup ?? "",
	};
}

export function formFromSource(source: SourceView): SourceForm {
	return formFromDraft(source);
}

export function formFromExample(
	key: SourceExample["key"] | undefined,
	name: (key: SourceExample["key"]) => string,
): SourceForm {
	const example = SOURCE_EXAMPLES.find((e) => e.key === key);
	if (!example) return blankForm();
	return formFromDraft({ ...example, name: name(example.key) });
}

function list(values: string[]): string[] | undefined {
	return values.length ? [...values] : undefined;
}

/**
 * The form as a draft before the core cleans it: Soort or Risico on
 * "Labelgroep" without a group stays an empty group, so the save rules can
 * refuse it.
 */
function editedDraft(form: SourceForm): SourceDraft {
	const hours = ageHours(form.ageAmount, form.ageUnit);
	const filter: SourceFilter = {
		team: form.team || undefined,
		project: form.project || undefined,
		labels: list(form.labels),
		excludeLabels: list(form.excludeLabels),
		states: list(form.states),
		assignee: form.assignee || undefined,
		age:
			form.ageField && hours !== undefined
				? { field: form.ageField, op: form.ageOp, hours }
				: undefined,
	};
	const labels = form.unsureLabelOn ? list(form.unsureLabels) : undefined;
	const missing = form.unsureMissingOn ? list(form.unsureMissing) : undefined;
	return {
		name: form.name,
		enabled: form.enabled,
		section: form.section,
		filter,
		unsure: { labels, missing: missing as UnsureMissing[] | undefined },
		fields: {
			app:
				form.appFrom === "labelPrefix"
					? { from: "labelPrefix", prefix: form.appPrefix.trim() }
					: { from: form.appFrom },
			type: form.typeOn ? { labelGroup: form.typeGroup } : undefined,
			risk: form.riskOn ? { labelGroup: form.riskGroup } : undefined,
		},
	};
}

/**
 * What the form saves and tests, cleaned by the core rules. Twijfel is only
 * sent for Triaged: the form keeps it while the section is Nieuw, and
 * `cleanDraft` drops it.
 */
export function toSourceDraft(form: SourceForm): SourceDraft {
	return cleanDraft(editedDraft(form));
}

/** The time rule as typed, so "3 dagen" to "72 uur" or a half-typed amount counts. */
function typedTime(form: SourceForm): string {
	return form.ageField
		? `${form.ageField}|${form.ageOp}|${form.ageAmount.trim()}|${form.ageUnit}`
		: "";
}

/** "Labelgroep" as chosen, so switching it on before picking a group counts. */
function typedGroup(on: boolean, group: string): string {
	return on ? `group|${group}` : "";
}

/**
 * The fields that differ from the form as it opened, in form order: the
 * core comparison of the saved drafts, plus the time as typed (a draft only
 * holds a valid amount) and Soort and Risico as chosen.
 */
export function changedFields(
	initial: SourceForm,
	current: SourceForm,
): FormField[] {
	const changed = new Set<FormField>(
		changedDraftFields(toSourceDraft(initial), toSourceDraft(current)),
	);
	if (typedTime(initial) !== typedTime(current)) changed.add("time");
	if (
		typedGroup(initial.typeOn, initial.typeGroup) !==
		typedGroup(current.typeOn, current.typeGroup)
	)
		changed.add("type");
	if (
		typedGroup(initial.riskOn, initial.riskGroup) !==
		typedGroup(current.riskOn, current.riskGroup)
	)
		changed.add("risk");
	return FORM_FIELDS.filter((field) => changed.has(field));
}

export function isDirty(initial: SourceForm, current: SourceForm): boolean {
	return changedFields(initial, current).length > 0;
}

/** What is wrong with the form on save (W9e). */
export type FormProblem =
	| { field: FormField; kind: "name" | "prefix" | "hours" | "group" }
	| {
			field: FormField;
			kind: "gone";
			/** The ids that no longer exist in the provider. */
			ids: string[];
			what: GoneKind;
	  };

/**
 * Every problem, in form order: the core save problems of the draft, with
 * gone ids grouped per field, plus a typed time that is not a valid amount.
 * Ids are only checked against a loaded catalog: without one (still
 * loading, provider down) nothing is "gone".
 */
export function validate(
	form: SourceForm,
	catalog: SourceCatalog | undefined,
): FormProblem[] {
	const problems: FormProblem[] = [];
	for (const problem of draftProblems(editedDraft(form), catalog)) {
		if (problem.type !== "gone") {
			problems.push({ field: problem.field, kind: problem.type });
			continue;
		}
		const { field, kind, id } = problem.value;
		const same = problems.find(
			(p) => p.kind === "gone" && p.field === field && p.what === kind,
		);
		if (same?.kind === "gone") same.ids.push(id);
		else problems.push({ field, kind: "gone", ids: [id], what: kind });
	}
	if (form.ageField && ageHours(form.ageAmount, form.ageUnit) === undefined)
		problems.push({ field: "time", kind: "hours" });
	const order = (field: FormField) => FORM_FIELDS.indexOf(field);
	return problems.sort((a, b) => order(a.field) - order(b.field));
}

/** A status choice: a state type across teams, or one team's state. */
export type StateOption = {
	value: string;
	/** A state's own name; undefined for a type (the caller words it). */
	name?: string;
	type: string;
};

/**
 * Status choices: with "Alle teams" the state types; with a team, that
 * team's states by id, then the types.
 */
export function stateOptions(
	catalog: SourceCatalog | undefined,
	team: string,
): StateOption[] {
	const types: StateOption[] = STATE_TYPES.map((type) => ({
		value: `${STATE_TYPE_PREFIX}${type}`,
		type,
	}));
	if (!team || !catalog) return types;
	const states = catalog.states
		.filter((s) => s.teamId === team)
		.map((s) => ({ value: s.id, name: s.name, type: s.type }));
	return [...states, ...types];
}

/** Labels to pick: no group labels, and with a team only labels it can use. */
export function labelOptions(catalog: SourceCatalog | undefined, team: string) {
	if (!catalog) return [];
	return catalog.labels.filter(
		(l) => !l.isGroup && (!team || !l.teamId || l.teamId === team),
	);
}

/** The label groups Soort and Risico can read from. */
export function labelGroups(catalog: SourceCatalog | undefined) {
	return catalog ? catalog.labels.filter((l) => l.isGroup) : [];
}
