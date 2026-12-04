/**
 * Issue sources: which issues Helm pulls into Nieuw and Triaged, with rules
 * the user sets per source (APP-1096, designs/sources/sources_final.md,
 * approved 4 Dec 2026). Shared by Convex, web and iOS. Nothing here assumes
 * one team, label set or workflow.
 */

/** The sections a source can fill. */
export const SOURCE_SECTIONS = ["new", "triaged"] as const;
export type SourceSection = (typeof SOURCE_SECTIONS)[number];

/** At most this many issues per source, oldest first (design decision 6). */
export const SOURCE_MAX_ISSUES = 200;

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

/** Sync failures, stored in `sources.lastError` and shown in plain words. */
export const SOURCE_ERRORS = [
	"unreachable",
	"revoked",
	"invalidRule",
	"unsupported",
] as const;
export type SourceError = (typeof SOURCE_ERRORS)[number];

export function isSourceError(value: unknown): value is SourceError {
	return (
		typeof value === "string" &&
		(SOURCE_ERRORS as readonly string[]).includes(value)
	);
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
