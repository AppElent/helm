import { fmt } from "@helm/core/i18n";
import {
	ageAmount,
	type SourceCatalog,
	type SourceDraft,
	STATE_TYPE_PREFIX,
	STATE_TYPES,
	type StateType,
	UNSURE_MISSING,
} from "@helm/core/sources";
import type { Messages } from "../../../i18n";

/**
 * The pushed pickers (V7): what each form row offers, which values it holds,
 * and the one-line summary the form row shows. Pure, like the draft.
 */

export const PICKER_FIELDS = [
	"team",
	"project",
	"labels",
	"excludeLabels",
	"states",
	"assignee",
	"unsureLabels",
	"unsureMissing",
	"app",
	"type",
	"risk",
] as const;
export type PickerField = (typeof PICKER_FIELDS)[number];

export function isPickerField(value: unknown): value is PickerField {
	return (
		typeof value === "string" &&
		(PICKER_FIELDS as readonly string[]).includes(value)
	);
}

/** Labels, states and unsure reasons take several values; the rest one. */
export function isMulti(field: PickerField): boolean {
	return (
		field === "labels" ||
		field === "excludeLabels" ||
		field === "states" ||
		field === "unsureLabels" ||
		field === "unsureMissing"
	);
}

export type PickerOption = {
	/** `""` is the "no value" choice of a single picker. */
	id: string;
	title: string;
	subtitle?: string;
	/** The provider's label colour, for the dot. */
	color?: string;
};

/**
 * Soort or Risico set to "Labelgroep" before a group is chosen: the draft
 * holds an empty group, which "Bewaar" refuses on the row (APP-1198).
 * Linear label ids never take this shape.
 */
export const GROUP_NOT_CHOSEN = "group:";

/** The picker's title, which is also the form row's label. */
export function pickerTitle(t: Messages, field: PickerField): string {
	const form = t.sources.form;
	switch (field) {
		case "unsureLabels":
			return t.sourcesPhone.unsureLabelRow;
		case "unsureMissing":
			return t.sourcesPhone.unsureMissingRow;
		default:
			return form[field];
	}
}

/** The heading of the list of everything the picker offers. */
export function pickerListHeader(
	t: Messages,
	field: PickerField,
	draft: SourceDraft,
	account: string,
): string {
	const words = t.sourcesPhone.lists;
	const kind =
		field === "team"
			? words.teams
			: field === "project"
				? words.projects
				: field === "labels" ||
						field === "excludeLabels" ||
						field === "unsureLabels"
					? words.labels
					: field === "states"
						? draft.filter.team
							? words.states
							: words.stateTypes
						: field === "assignee"
							? words.people
							: field === "type" || field === "risk"
								? words.labelGroups
								: null;
	return kind ? fmt(t.sourcesPhone.listIn, { kind, account }) : words.options;
}

function labelOptions(catalog: SourceCatalog, team: string | undefined) {
	const groups = new Map(
		catalog.labels.filter((l) => l.isGroup).map((l) => [l.id, l.name]),
	);
	return catalog.labels
		.filter((label) => !label.isGroup)
		.filter((label) => !team || !label.teamId || label.teamId === team)
		.map((label) => ({
			id: label.id,
			title: label.name,
			color: label.color,
			parent: label.parentId ? groups.get(label.parentId) : undefined,
		}));
}

/** Everything the picker offers, "no value" first for single pickers. */
export function pickerOptions(
	t: Messages,
	field: PickerField,
	draft: SourceDraft,
	catalog: SourceCatalog | undefined,
): PickerOption[] {
	const form = t.sources.form;
	const team = draft.filter.team;
	switch (field) {
		case "team":
			return [
				{ id: "", title: form.allTeams },
				...(catalog?.teams ?? []).map((entry) => ({
					id: entry.id,
					title: entry.name,
					subtitle: entry.key,
				})),
			];
		case "project":
			return [
				{ id: "", title: form.allProjects },
				...(catalog?.projects ?? []).map((entry) => ({
					id: entry.id,
					title: entry.name,
				})),
			];
		case "labels":
		case "excludeLabels":
		case "unsureLabels":
			return (catalog ? labelOptions(catalog, team) : []).map(
				({ parent, ...option }) => ({
					...option,
					subtitle: parent ? fmt(form.group, { name: parent }) : undefined,
				}),
			);
		case "states":
			// With a team, its own states; across teams, Linear's state types.
			return team
				? (catalog?.states ?? [])
						.filter((state) => state.teamId === team)
						.map((state) => ({
							id: state.id,
							title: state.name,
							subtitle:
								t.sources.rule.stateTypes[state.type as StateType] ??
								state.type,
						}))
				: STATE_TYPES.map((type) => ({
						id: `${STATE_TYPE_PREFIX}${type}`,
						title: t.sources.rule.stateTypes[type],
					}));
		case "assignee":
			return [
				{ id: "", title: form.anyone },
				{ id: "me", title: form.me },
				{ id: "none", title: form.noOne },
				...(catalog?.users ?? [])
					.filter((user) => user.id !== catalog?.viewerId)
					.map((user) => ({ id: user.id, title: user.name })),
			];
		case "unsureMissing":
			return UNSURE_MISSING.map((key) => ({
				id: key,
				title: form.missing[key],
			}));
		case "app":
			return [
				{ id: "project", title: form.appFrom.project },
				{ id: "team", title: form.appFrom.team },
				{
					id: "labelPrefix",
					title: form.appFrom.labelPrefix,
					subtitle: form.prefixExample,
				},
			];
		case "type":
		case "risk":
			return [
				{ id: "", title: form.hide },
				{
					id: GROUP_NOT_CHOSEN,
					title: form.labelGroup,
					subtitle: form.chooseGroup,
				},
				...(catalog?.labels ?? [])
					.filter((label) => label.isGroup)
					.map((label) => ({
						id: label.id,
						title: label.name,
						color: label.color,
					})),
			];
	}
}

/** The values the picker has ticked; single pickers hold one or none. */
export function pickerValues(field: PickerField, draft: SourceDraft): string[] {
	const one = (value: string | undefined) => (value ? [value] : []);
	switch (field) {
		case "team":
		case "project":
		case "labels":
		case "excludeLabels":
		case "states":
		case "assignee": {
			const value = draft.filter[field];
			return Array.isArray(value) ? value : one(value);
		}
		case "unsureLabels":
			return draft.unsure?.labels ?? [];
		case "unsureMissing":
			return draft.unsure?.missing ?? [];
		case "app":
			// Without a choice Helm reads App from the project, as web shows.
			return [draft.fields?.app?.from ?? "project"];
		case "type":
		case "risk": {
			const group = draft.fields?.[field];
			if (!group) return [];
			return [group.labelGroup.trim() ? group.labelGroup : GROUP_NOT_CHOSEN];
		}
	}
}

/** The draft with the picker's new values. */
export function withPickerValues(
	field: PickerField,
	draft: SourceDraft,
	values: string[],
): SourceDraft {
	const first = values[0] || undefined;
	const list = values.length ? values : undefined;
	switch (field) {
		case "team": {
			// Another team's states and labels no longer apply.
			const filter = { ...draft.filter, team: first };
			if (first !== draft.filter.team)
				filter.states = draft.filter.states?.filter((id) =>
					id.startsWith(STATE_TYPE_PREFIX),
				);
			return { ...draft, filter };
		}
		case "project":
		case "assignee":
			return { ...draft, filter: { ...draft.filter, [field]: first } };
		case "labels":
		case "excludeLabels":
		case "states":
			return { ...draft, filter: { ...draft.filter, [field]: list } };
		case "unsureLabels":
			return { ...draft, unsure: { ...draft.unsure, labels: list } };
		case "unsureMissing":
			return {
				...draft,
				unsure: {
					...draft.unsure,
					// Kept in the order reasons show.
					missing: list && UNSURE_MISSING.filter((key) => list.includes(key)),
				},
			};
		case "app": {
			const from = first as "project" | "team" | "labelPrefix" | undefined;
			const app = from
				? {
						from,
						prefix:
							from === "labelPrefix"
								? (draft.fields?.app?.prefix ?? "")
								: undefined,
					}
				: undefined;
			return { ...draft, fields: { ...draft.fields, app } };
		}
		case "type":
		case "risk":
			return {
				...draft,
				fields: {
					...draft.fields,
					[field]: first
						? { labelGroup: first === GROUP_NOT_CHOSEN ? "" : first }
						: undefined,
				},
			};
	}
}

/** A value's name: the catalog's, a state type's, or "…" while unknown. */
function valueName(
	t: Messages,
	field: PickerField,
	id: string,
	draft: SourceDraft,
	catalog: SourceCatalog | undefined,
): string {
	const option = pickerOptions(t, field, draft, catalog).find(
		(candidate) => candidate.id === id,
	);
	if (option) return option.title;
	if (id.startsWith(STATE_TYPE_PREFIX))
		return (
			t.sources.rule.stateTypes[
				id.slice(STATE_TYPE_PREFIX.length) as StateType
			] ?? id
		);
	if (field === "states")
		return catalog?.states.find((state) => state.id === id)?.name ?? id;
	return catalog ? id : t.sources.rule.unknown;
}

/** The form row's value (V5): names, or what an empty field means. */
export function pickerSummary(
	t: Messages,
	field: PickerField,
	draft: SourceDraft,
	catalog: SourceCatalog | undefined,
): string {
	const values = pickerValues(field, draft);
	if (values.length === 0) {
		const form = t.sources.form;
		switch (field) {
			case "team":
				return form.allTeams;
			case "project":
				return form.allProjects;
			case "labels":
				return form.noRequirement;
			case "states":
				return t.sourcesPhone.openStates;
			case "assignee":
				return form.anyone;
			case "type":
			case "risk":
				return form.hide;
			default:
				return t.sourcesPhone.none;
		}
	}
	if (field === "app" && draft.fields?.app?.from === "labelPrefix")
		return `${t.sources.form.appFrom.labelPrefix} ${draft.fields.app.prefix || "…"}`;
	if (field === "type" || field === "risk")
		return values[0] === GROUP_NOT_CHOSEN
			? `${t.sources.form.labelGroup} …`
			: `${t.sources.form.labelGroup} ${valueName(t, field, values[0] ?? "", draft, catalog)}`;
	return values.map((id) => valueName(t, field, id, draft, catalog)).join(", ");
}

/** The Tijd row's value: "Bijgewerkt in de laatste 7 dagen", or "Altijd". */
export function timeSummary(t: Messages, draft: SourceDraft): string {
	const age = draft.filter.age;
	if (!age) return t.sources.form.noTime;
	const form = t.sources.form;
	const amount = ageAmount(age.hours, t.sources.rule);
	const field = age.field === "created" ? form.created : form.updated;
	return age.op === "within"
		? `${field} ${form.within} ${amount}`
		: `${field} ${form.olderThan} ${amount} ${form.ago}`;
}
