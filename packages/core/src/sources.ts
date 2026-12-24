/**
 * Issue sources: which issues Helm pulls into Nieuw and Triaged, with rules
 * the user sets per source (APP-1096, designs/sources/sources_final.md,
 * approved 4 Dec 2026). Shared by Convex, web and iOS. Nothing here assumes
 * one team, label set or workflow.
 */
import { LIMITS, TIERS, type Tier } from "./model.ts";

/** The sections a source can fill. */
export const SOURCE_SECTIONS = ["new", "triaged"] as const;
export type SourceSection = (typeof SOURCE_SECTIONS)[number];

/** At most this many issues per source, oldest first (design decision 6). */
export const SOURCE_MAX_ISSUES = 200;

/**
 * At most this many enabled sources per account (APP-1946, APP-1197): each
 * costs Linear calls and Convex work every sync, so the cap keeps one
 * account's sync inside Linear's hourly budget and the shared deployment's.
 */
export const SOURCE_MAX_ENABLED = 5;

/** At most this many sources per account, turned on or off (APP-1961). */
export const SOURCE_MAX_TOTAL = 20;

/** How often the cron pulls every enabled source. */
export const SOURCE_SYNC_MINUTES = 5;

/** Limits on a source's fields; Convex enforces them. */
export const SOURCE_LIMITS = {
	name: 60,
	/** Ids per multi-value field (labels, states). */
	values: 50,
	id: 200,
	prefix: 40,
	/** A year, in hours. */
	ageHours: 24 * 366,
} as const;

/** Fields that make an issue unsure when empty, in the order reasons show. */
export const UNSURE_MISSING = [
	"priority",
	"project",
	"assignee",
	"estimate",
] as const;
export type UnsureMissing = (typeof UNSURE_MISSING)[number];

/**
 * A state filter value: a provider state id, or `type:<state type>` for a
 * state type across teams (Linear: triage, backlog, unstarted, started,
 * completed, canceled).
 */
export const STATE_TYPE_PREFIX = "type:";

export type SourceAge = {
	field: "created" | "updated";
	op: "olderThan" | "within";
	hours: number;
};

/** The rule: every set field must match (provider ids, not names). */
export type SourceFilter = {
	team?: string;
	project?: string;
	/** Any of these labels. */
	labels?: string[];
	/** None of these labels. */
	excludeLabels?: string[];
	/** Empty: every state except completed and canceled. */
	states?: string[];
	/** `"me"`, `"none"` or a provider user id. */
	assignee?: string;
	age?: SourceAge;
};

/** When a Triaged issue counts as unsure, and so also shows in Nu. */
export type SourceUnsure = {
	labels?: string[];
	missing?: UnsureMissing[];
};

/** How Helm reads a row's App, Soort and Risico from the issue. */
export type SourceFields = {
	app?: { from: "project" | "team" | "labelPrefix"; prefix?: string };
	type?: { labelGroup: string };
	risk?: { labelGroup: string };
};

/**
 * Whether Triaged may change a row's App (APP-1198). A source that reads App
 * from the team keeps it read-only: moving teams changes the issue's key
 * and states.
 */
export function appEditable(fields: SourceFields | undefined): boolean {
	return (fields?.app?.from ?? "project") !== "team";
}

/**
 * Whether Triaged can change Soort or Risico: only through the source's
 * label group; without one ("Niet tonen") Helm has nothing to put on the
 * issue.
 */
export function groupEditable(
	fields: SourceFields | undefined,
	field: "type" | "risk",
): boolean {
	return Boolean(fields?.[field]?.labelGroup.trim());
}

/** The App a prefix label names: `app:helm` with prefix `app:` is "Helm". */
export function prefixLabelApp(
	name: string,
	prefix: string,
): string | undefined {
	const lower = prefix.trim().toLowerCase();
	if (!lower || !name.toLowerCase().startsWith(lower)) return undefined;
	const rest = name.slice(lower.length).trim();
	return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : undefined;
}

/** The issue's team in the catalog, by its key: "ENG-12" is team ENG. */
export function issueTeamId(
	catalog: Pick<SourceCatalog, "teams">,
	issueKey: string,
): string | undefined {
	const key = issueKey.slice(0, issueKey.lastIndexOf("-"));
	return key ? catalog.teams.find((team) => team.key === key)?.id : undefined;
}

/**
 * App's choices on a pulled row (APP-1198): where an edit can move the
 * issue, from its source's connection. Projects of the issue's team, or the
 * prefix labels it can carry, by the App they name; the row's value always.
 * A source that reads App from the team offers only the row's value.
 */
export function appChoices(
	catalog: Pick<SourceCatalog, "teams" | "projects" | "labels">,
	fields: SourceFields | undefined,
	issueKey: string,
	current: string | undefined,
): string[] {
	const team = issueTeamId(catalog, issueKey);
	const from = fields?.app?.from ?? "project";
	const prefix = fields?.app?.prefix ?? "";
	const names =
		from === "project"
			? catalog.projects
					.filter((p) => !team || !p.teamIds || p.teamIds.includes(team))
					.map((p) => p.name)
			: from === "labelPrefix"
				? catalog.labels
						.filter(
							(l) => !l.isGroup && (!team || !l.teamId || l.teamId === team),
						)
						.map((l) => prefixLabelApp(l.name, prefix))
						.filter((name): name is string => Boolean(name))
				: [];
	const choices = [...new Set(names)].sort((a, b) => a.localeCompare(b));
	return withCurrent(choices, current, LIMITS.app);
}

/**
 * Whether a row's stored value shows this choice: the same, or the choice
 * cut to the row's limit (a sync and an edit store App cut to
 * `LIMITS.app`, Soort to `LIMITS.name`).
 */
export function showsChoice(
	stored: string | undefined,
	choice: string,
	limit: number,
): boolean {
	if (stored === undefined) return false;
	return (
		stored === choice ||
		(choice.length > limit && choice.slice(0, limit) === stored)
	);
}

/** The choice a row's stored value stands for: its full name. */
export function choiceFor(
	choices: readonly string[],
	stored: string | undefined,
	limit: number,
): string | undefined {
	return (
		choices.find((choice) => choice === stored) ??
		choices.find((choice) => showsChoice(stored, choice, limit))
	);
}

/**
 * The choices with the row's value, so the picker shows it; a value that
 * stands for one of the choices (cut short) is not added again.
 */
function withCurrent(
	choices: string[],
	current: string | undefined,
	limit: number,
): string[] {
	return current && !choiceFor(choices, current, limit)
		? [...choices, current]
		: choices;
}

/**
 * The labels in a label group, by name: what a Soort edit can put on the
 * issue (APP-1198). The edit matches the chosen name against them.
 */
export function groupLabelNames(
	catalog: Pick<SourceCatalog, "labels">,
	groupId: string,
): string[] {
	return catalog.labels
		.filter((label) => label.parentId === groupId && !label.isGroup)
		.map((label) => label.name)
		.sort((a, b) => a.localeCompare(b));
}

/**
 * Soort's choices: the labels in the source's group (Helm's own types for a
 * row without a source), with the row's value.
 */
export function typeChoices(
	base: readonly string[],
	current: string | undefined,
): string[] {
	return withCurrent([...base], current, LIMITS.name);
}

/** Risk label names, in both languages, to a tier. */
export function riskTier(name: string): Tier | undefined {
	const n = name.trim().toLowerCase();
	if (/\b(low|laag)\b/.test(n)) return "low";
	if (/\b(med|medium|midden|middel)\b/.test(n)) return "med";
	if (/\b(high|hoog)\b/.test(n)) return "high";
	return undefined;
}

/**
 * Risico's choices (APP-1327): the tiers the source's risk group has a label
 * for, matched as the edit matches them (`riskTier`), in tier order.
 */
export function riskChoices(
	catalog: Pick<SourceCatalog, "labels">,
	groupId: string,
): Tier[] {
	const tiers = groupLabelNames(catalog, groupId).map(riskTier);
	return TIERS.filter((tier) => tiers.includes(tier));
}

/** A connection's catalog: loading, loaded, or failed to load. */
export type CatalogState = SourceCatalog | "loading" | "failed";

/**
 * A Triaged picker's choices: ready, or why it has none (APP-1327).
 * `selected` is the choice the row's value stands for (a full name where
 * the row keeps a cut one), else the row's value.
 */
export type PickerChoices =
	| { status: "ready"; values: string[]; selected?: string }
	| { status: "loading" | "unavailable"; selected?: string };

export type PickerField = "app" | "type" | "risk";

/**
 * App, Soort and Risico's choices on a pulled row (APP-1327): only what an
 * edit to the provider can set. Until the source's catalog is in, or when
 * it failed, the pickers say so instead of offering values that would fail.
 * A field Triaged cannot change offers only the row's value.
 */
export function pulledChoices(
	catalog: CatalogState,
	fields: SourceFields | undefined,
	issueKey: string,
	current: Partial<Record<PickerField, string>>,
): Record<PickerField, PickerChoices> {
	const fixed = (field: PickerField): PickerChoices => ({
		status: "ready",
		values: current[field] ? [current[field]] : [],
		selected: current[field],
	});
	const waiting = (field: PickerField): PickerChoices => ({
		status: catalog === "loading" ? "loading" : "unavailable",
		selected: current[field],
	});
	const ready = (
		field: PickerField,
		values: string[],
		limit: number,
	): PickerChoices => ({
		status: "ready",
		values,
		selected: choiceFor(values, current[field], limit) ?? current[field],
	});
	const appGroup = appEditable(fields);
	const typeGroup = fields?.type?.labelGroup.trim();
	const riskGroup = fields?.risk?.labelGroup.trim();
	if (typeof catalog === "string")
		return {
			app: appGroup ? waiting("app") : fixed("app"),
			type: typeGroup ? waiting("type") : fixed("type"),
			risk: riskGroup ? waiting("risk") : fixed("risk"),
		};
	return {
		app: appGroup
			? ready(
					"app",
					appChoices(catalog, fields, issueKey, current.app),
					LIMITS.app,
				)
			: fixed("app"),
		type: typeGroup
			? ready(
					"type",
					typeChoices(groupLabelNames(catalog, typeGroup), current.type),
					LIMITS.name,
				)
			: fixed("type"),
		risk: riskGroup
			? ready(
					"risk",
					withCurrent(
						riskChoices(catalog, riskGroup),
						current.risk,
						Number.POSITIVE_INFINITY,
					),
					Number.POSITIVE_INFINITY,
				)
			: fixed("risk"),
	};
}

/** Sync failures, stored in `sources.lastError` and shown in plain words. */
export const SOURCE_ERRORS = [
	"unreachable",
	"revoked",
	"invalidRule",
	"unsupported",
	/** Linear's RATELIMITED: the connection waits before the next call (APP-1197). */
	"rateLimited",
] as const;
export type SourceError = (typeof SOURCE_ERRORS)[number];

export function isSourceError(value: unknown): value is SourceError {
	return (
		typeof value === "string" &&
		(SOURCE_ERRORS as readonly string[]).includes(value)
	);
}

/**
 * A stored `lastError` as the screens read it. An unknown code (a newer
 * server) still means the last sync failed, so it reads as "unreachable"
 * rather than hiding the failure banner.
 */
export function sourceErrorOf(value: unknown): SourceError | undefined {
	if (value === undefined || value === null) return undefined;
	return isSourceError(value) ? value : "unreachable";
}

/** Whether an enabled source fills this section (W9h shows otherwise). */
export function sectionHasSource(
	sources: readonly Pick<SourceView, "enabled" | "section">[],
	section: SourceSection,
): boolean {
	return sources.some((s) => s.enabled && s.section === section);
}

/**
 * Why a pulled issue is unsure, as stored in `items.uncertainty`: a code,
 * so each client words it in its own language. Agents' items keep their own
 * free text there.
 */
export type UnsureReason =
	| { type: "label"; label: string }
	| { type: "missing"; field: UnsureMissing };

const LABEL_PREFIX = "label:";
const MISSING_PREFIX = "missing:";

export function unsureCode(reason: UnsureReason): string {
	return reason.type === "label"
		? `${LABEL_PREFIX}${reason.label}`
		: `${MISSING_PREFIX}${reason.field}`;
}

/** The reason in an `uncertainty` code, or null for an agent's free text. */
export function parseUnsure(
	uncertainty: string | undefined,
): UnsureReason | null {
	if (!uncertainty) return null;
	if (uncertainty.startsWith(LABEL_PREFIX)) {
		const label = uncertainty.slice(LABEL_PREFIX.length);
		return label ? { type: "label", label } : null;
	}
	if (uncertainty.startsWith(MISSING_PREFIX)) {
		const field = uncertainty.slice(MISSING_PREFIX.length);
		return (UNSURE_MISSING as readonly string[]).includes(field)
			? { type: "missing", field: field as UnsureMissing }
			: null;
	}
	return null;
}

/** Pulled issue priorities, from the provider. */
export const ISSUE_PRIORITIES = ["urgent", "high", "medium", "low"] as const;
export type IssuePriority = (typeof ISSUE_PRIORITIES)[number];

/** What `items.issue` holds for a pulled issue. */
export type PulledIssueFields = {
	priority?: IssuePriority;
	/** The label name from the source's Soort label group. */
	type?: string;
	/** The provider's state name. */
	state?: string;
};

/** The three examples of an empty connection page (W7b): they only prefill. */
export type SourceExample = {
	key: "notTriaged" | "recentlyTriaged" | "myOpen";
	section: SourceSection;
	filter: SourceFilter;
	unsure?: SourceUnsure;
};

export const SOURCE_EXAMPLES: readonly SourceExample[] = [
	{
		key: "notTriaged",
		section: "new",
		filter: {
			states: [`${STATE_TYPE_PREFIX}triage`],
			age: { field: "created", op: "olderThan", hours: 1 },
		},
	},
	{
		key: "recentlyTriaged",
		section: "triaged",
		filter: {
			states: [`${STATE_TYPE_PREFIX}unstarted`, `${STATE_TYPE_PREFIX}started`],
			age: { field: "updated", op: "within", hours: 7 * 24 },
		},
		unsure: { missing: ["priority"] },
	},
	{
		key: "myOpen",
		section: "triaged",
		filter: {
			assignee: "me",
			states: [
				`${STATE_TYPE_PREFIX}backlog`,
				`${STATE_TYPE_PREFIX}unstarted`,
				`${STATE_TYPE_PREFIX}started`,
			],
		},
	},
];

/** A source as the clients show it (Convex `sources.list`). */
export type SourceView = {
	id: string;
	connectionId: string;
	name: string;
	enabled: boolean;
	section: SourceSection;
	filter: SourceFilter;
	unsure?: SourceUnsure;
	fields?: SourceFields;
	lastSyncAt?: number;
	/** Set while the last sync failed. */
	lastError?: SourceError;
	lastCount?: number;
	lastUnsureCount?: number;
	/** Open rows this source has in Helm now. */
	openCount: number;
	createdAt: number;
};

/** What the form saves and tests. */
export type SourceDraft = {
	name: string;
	enabled: boolean;
	section: SourceSection;
	filter: SourceFilter;
	unsure?: SourceUnsure;
	fields?: SourceFields;
};

/** One row of a test, as Triaged would show it. */
export type SourceTestRow = {
	key: string;
	title: string;
	url: string;
	app?: string;
	tier?: "low" | "med" | "high";
	/** An `uncertainty` code; `parseUnsure` reads it. */
	uncertainty?: string;
	priority?: IssuePriority;
	type?: string;
	state?: string;
	createdAt: number;
};

/** "Test": how many match, how many of the first 200 are unsure, the top 5. */
export type SourceTest = {
	total: number;
	unsure: number;
	rows: SourceTestRow[];
};

/** The workspace as the token sees it, for the form's pickers. */
export type SourceCatalog = {
	viewerId: string;
	teams: { id: string; key: string; name: string }[];
	/** `teamIds`: the teams the project works in, when the provider says. */
	projects: { id: string; name: string; teamIds?: string[] }[];
	labels: {
		id: string;
		name: string;
		color: string;
		isGroup: boolean;
		parentId?: string;
		teamId?: string;
	}[];
	states: { id: string; name: string; type: string; teamId: string }[];
	users: { id: string; name: string }[];
};

/** Linear's state types, in workflow order, for "Alle teams" status presets. */
export const STATE_TYPES = [
	"triage",
	"backlog",
	"unstarted",
	"started",
	"completed",
	"canceled",
] as const;
export type StateType = (typeof STATE_TYPES)[number];

/** The words `ruleSentence` puts together; `messages.sources.rule`. */
export type RuleWords = {
	all: string;
	team: string;
	project: string;
	labels: string;
	excludeLabels: string;
	states: string;
	assigneeMe: string;
	assigneeNone: string;
	assignee: string;
	createdWithin: string;
	createdOlder: string;
	updatedWithin: string;
	updatedOlder: string;
	hour: string;
	hours: string;
	days: string;
	stateTypes: Record<StateType, string>;
	unknown: string;
	separator: string;
};

function fill(template: string, params: Record<string, string | number>) {
	return template.replace(/\{(\w+)\}/g, (match, key: string) =>
		key in params ? String(params[key]) : match,
	);
}

/** An age in words: whole days from 48 hours, else hours. */
export function ageAmount(
	hours: number,
	words: Pick<RuleWords, "hour" | "hours" | "days">,
) {
	if (hours === 1) return words.hour;
	return hours >= 48 && hours % 24 === 0
		? fill(words.days, { n: hours / 24 })
		: fill(words.hours, { n: hours });
}

/**
 * The rule in one line (W7 rows, V4 subs): every set field, names from the
 * catalog. Without a catalog (still loading, or the provider is down) ids
 * that cannot be named show as `words.unknown`.
 */
export function ruleSentence(
	filter: SourceFilter,
	catalog: SourceCatalog | undefined,
	words: RuleWords,
): string {
	const parts: string[] = [];
	const name = <T extends { id: string; name: string }>(
		list: T[] | undefined,
		id: string,
	) => list?.find((entry) => entry.id === id)?.name ?? words.unknown;
	const state = (value: string) =>
		value.startsWith(STATE_TYPE_PREFIX)
			? (words.stateTypes[value.slice(STATE_TYPE_PREFIX.length) as StateType] ??
				value.slice(STATE_TYPE_PREFIX.length))
			: name(catalog?.states, value);
	if (filter.team)
		parts.push(fill(words.team, { name: name(catalog?.teams, filter.team) }));
	if (filter.project)
		parts.push(
			fill(words.project, { name: name(catalog?.projects, filter.project) }),
		);
	if (filter.labels?.length)
		parts.push(
			fill(words.labels, {
				names: filter.labels.map((id) => name(catalog?.labels, id)).join(", "),
			}),
		);
	if (filter.excludeLabels?.length)
		parts.push(
			fill(words.excludeLabels, {
				names: filter.excludeLabels
					.map((id) => name(catalog?.labels, id))
					.join(", "),
			}),
		);
	if (filter.states?.length)
		parts.push(
			fill(words.states, { names: filter.states.map(state).join(", ") }),
		);
	if (filter.assignee === "me") parts.push(words.assigneeMe);
	else if (filter.assignee === "none") parts.push(words.assigneeNone);
	else if (filter.assignee)
		parts.push(
			fill(words.assignee, { name: name(catalog?.users, filter.assignee) }),
		);
	if (filter.age) {
		const key =
			`${filter.age.field}${filter.age.op === "within" ? "Within" : "Older"}` as
				| "createdWithin"
				| "createdOlder"
				| "updatedWithin"
				| "updatedOlder";
		parts.push(
			fill(words[key], { amount: ageAmount(filter.age.hours, words) }),
		);
	}
	return parts.length ? parts.join(words.separator) : words.all;
}

/** The `TwijfelReason` key a stored unsure code maps to, and its label. */
export function unsureView(
	uncertainty: string | undefined,
):
	| { unsure: "label"; unsureLabel: string }
	| { unsure: "noPriority" | "noProject" | "unassigned" | "noEstimate" }
	| undefined {
	const reason = parseUnsure(uncertainty);
	if (!reason) return undefined;
	if (reason.type === "label")
		return { unsure: "label", unsureLabel: reason.label };
	const keys = {
		priority: "noPriority",
		project: "noProject",
		assignee: "unassigned",
		estimate: "noEstimate",
	} as const;
	return { unsure: keys[reason.field] };
}

/**
 * The failing source the sync-failed banner (W9i) names: the first enabled
 * source with a `lastError` whose failure was not hidden.
 */
export function failingSource(
	sources: readonly SourceView[] | undefined,
	hidden: readonly string[] | ReadonlySet<string>,
): SourceView | undefined {
	const isHidden = (key: string) =>
		"has" in hidden ? hidden.has(key) : hidden.includes(key);
	return (sources ?? []).find(
		(s) => s.enabled && s.lastError && !isHidden(failingSourceKey(s)),
	);
}

/** "Verberg" hides this failure; a later, different failure shows again. */
export function failingSourceKey(
	source: Pick<SourceView, "id" | "lastError">,
): string {
	return `${source.id}:${source.lastError ?? ""}`;
}
