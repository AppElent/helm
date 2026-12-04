import {
	SOURCE_EXAMPLES,
	SOURCE_LIMITS,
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
 * The source form (W8) as the screen edits it, and the rules around it:
 * converting to and from a `SourceDraft`, what changed, and what is invalid
 * on save (W9e). Pure, so the form component only renders.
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
	/** Label group ids; "" is "Niet tonen". */
	typeGroup: string;
	riskGroup: string;
};

/** The form's fields, in Tab order; validation reports the first one first. */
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
	const days = age ? age.hours >= 24 && age.hours % 24 === 0 : true;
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
		ageAmount: age ? String(days ? age.hours / 24 : age.hours) : "",
		ageUnit: days ? "days" : "hours",
		unsureLabelOn: Boolean(unsure?.labels?.length),
		unsureLabels: [...(unsure?.labels ?? [])],
		unsureMissingOn: Boolean(unsure?.missing?.length),
		unsureMissing: [...(unsure?.missing ?? [])],
		appFrom: fields?.app?.from ?? "project",
		appPrefix: fields?.app?.prefix ?? "",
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

/** The typed age in hours, or undefined when it is not a whole number above 0. */
export function ageHours(form: SourceForm): number | undefined {
	if (!/^\d+$/.test(form.ageAmount.trim())) return undefined;
	const amount = Number(form.ageAmount.trim());
	if (amount <= 0) return undefined;
	const hours = form.ageUnit === "days" ? amount * 24 : amount;
	return hours <= SOURCE_LIMITS.ageHours ? hours : undefined;
}

function list(values: string[]): string[] | undefined {
	return values.length ? [...values] : undefined;
}

/**
 * What the form saves and tests. Twijfel is only sent for Triaged: the form
 * keeps it while the section is Nieuw, and drops it here.
 */
export function toSourceDraft(form: SourceForm): SourceDraft {
	const hours = ageHours(form);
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
	const unsure =
		form.section === "triaged" && (labels || missing)
			? {
					...(labels ? { labels } : {}),
					...(missing ? { missing: missing as UnsureMissing[] } : {}),
				}
			: undefined;
	return {
		name: form.name.trim(),
		enabled: form.enabled,
		section: form.section,
		filter: dropUndefined(filter),
		unsure,
		fields: {
			app:
				form.appFrom === "labelPrefix"
					? { from: "labelPrefix", prefix: form.appPrefix.trim() }
					: { from: form.appFrom },
			type: form.typeGroup ? { labelGroup: form.typeGroup } : undefined,
			risk: form.riskGroup ? { labelGroup: form.riskGroup } : undefined,
		},
	};
}

function dropUndefined<T extends object>(value: T): T {
	return Object.fromEntries(
		Object.entries(value).filter(([, v]) => v !== undefined),
	) as T;
}

/** One comparable value per field, as it would be saved. */
function fieldValues(form: SourceForm): Record<FormField, string> {
	const draft = toSourceDraft(form);
	const triaged = form.section === "triaged";
	return {
		name: draft.name,
		section: form.section,
		enabled: String(form.enabled),
		team: form.team,
		project: form.project,
		labels: form.labels.join(","),
		excludeLabels: form.excludeLabels.join(","),
		states: form.states.join(","),
		assignee: form.assignee,
		time: form.ageField
			? `${form.ageField}|${form.ageOp}|${form.ageAmount.trim()}|${form.ageUnit}`
			: "",
		unsureLabels:
			triaged && form.unsureLabelOn ? form.unsureLabels.join(",") : "",
		unsureMissing:
			triaged && form.unsureMissingOn ? form.unsureMissing.join(",") : "",
		app:
			form.appFrom === "labelPrefix"
				? `labelPrefix|${form.appPrefix.trim()}`
				: form.appFrom,
		type: form.typeGroup,
		risk: form.riskGroup,
	};
}

/** The fields that differ from the form as it opened, in form order. */
export function changedFields(
	initial: SourceForm,
	current: SourceForm,
): FormField[] {
	const before = fieldValues(initial);
	const after = fieldValues(current);
	return FORM_FIELDS.filter((field) => before[field] !== after[field]);
}

export function isDirty(initial: SourceForm, current: SourceForm): boolean {
	return changedFields(initial, current).length > 0;
}

/** What is wrong with the form on save (W9e). */
export type FormProblem =
	| { field: FormField; kind: "name" | "prefix" | "hours" }
	| {
			field: FormField;
			kind: "gone";
			/** The ids that no longer exist in the provider. */
			ids: string[];
			what: "label" | "team" | "project" | "state" | "user";
	  };

/**
 * Every problem, in form order. Ids are only checked against a loaded
 * catalog: without one (still loading, provider down) nothing is "gone".
 */
export function validate(
	form: SourceForm,
	catalog: SourceCatalog | undefined,
): FormProblem[] {
	const problems: FormProblem[] = [];
	if (!form.name.trim()) problems.push({ field: "name", kind: "name" });
	if (catalog) {
		const has = (list: { id: string }[]) => {
			const ids = new Set(list.map((entry) => entry.id));
			return (id: string) => ids.has(id);
		};
		const label = has(catalog.labels.filter((l) => !l.isGroup));
		const group = has(catalog.labels.filter((l) => l.isGroup));
		const state = has(catalog.states);
		const gone = (
			field: FormField,
			what: "label" | "team" | "project" | "state" | "user",
			ids: string[],
			exists: (id: string) => boolean,
		) => {
			const missing = ids.filter((id) => id && !exists(id));
			if (missing.length)
				problems.push({ field, kind: "gone", ids: missing, what });
		};
		gone("team", "team", [form.team], has(catalog.teams));
		gone("project", "project", [form.project], has(catalog.projects));
		gone("labels", "label", form.labels, label);
		gone("excludeLabels", "label", form.excludeLabels, label);
		gone(
			"states",
			"state",
			form.states.filter((s) => !s.startsWith(STATE_TYPE_PREFIX)),
			state,
		);
		if (form.assignee !== "me" && form.assignee !== "none")
			gone("assignee", "user", [form.assignee], has(catalog.users));
		if (form.section === "triaged" && form.unsureLabelOn)
			gone("unsureLabels", "label", form.unsureLabels, label);
		gone("type", "label", [form.typeGroup], group);
		gone("risk", "label", [form.riskGroup], group);
	}
	if (form.ageField && ageHours(form) === undefined)
		problems.push({ field: "time", kind: "hours" });
	if (form.appFrom === "labelPrefix" && !form.appPrefix.trim())
		problems.push({ field: "app", kind: "prefix" });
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

/**
 * The failing source the sync-failed banner (W9i) names: the first enabled
 * source with a `lastError` that was not hidden this session.
 */
export function failingSource(
	sources: readonly SourceView[],
	hidden: readonly string[],
): SourceView | undefined {
	return sources.find(
		(s) => s.enabled && s.lastError && !hidden.includes(hideKey(s)),
	);
}

/** "Verberg" hides this failure; a later, different failure shows again. */
export function hideKey(source: Pick<SourceView, "id" | "lastError">): string {
	return `${source.id}:${source.lastError ?? ""}`;
}

/** Whether an enabled source fills this section (W9h otherwise). */
export function sectionHasSource(
	sources: readonly SourceView[],
	section: SourceSection,
): boolean {
	return sources.some((s) => s.enabled && s.section === section);
}
