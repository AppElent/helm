import type { Locale } from "./i18n.ts";
import { SECTIONS, type Section } from "./model.ts";
import type { SourceView } from "./sources.ts";

/**
 * What the web app shows, as served by the typed fake in `src/lib/helm`.
 * The stored model lives in `model.ts` (APP-1048); this view adds what the
 * screens need on top of it: option ids, live PR status, answer snapshots,
 * triage issues and connection details. Item text is written by the agent in
 * the user's locale and never translated by Helm.
 */

/** The fixed sections, in the order Beslissen · Doen · Bekijken. */
export const SECTION_KEYS = SECTIONS;
export type SectionKey = Section;

export const SECTION_GROUPS = ["decide", "do", "review"] as const;
export type SectionGroup = (typeof SECTION_GROUPS)[number];

/** What an agent asks for; `design` and `datamodel` both live in Design & datamodel. */
export type ItemKind =
	| "design"
	| "datamodel"
	| "merge"
	| "release"
	| "choice"
	| "feedback"
	| "test"
	| "hands"
	/** A setup proposal: callbacks and routes an agent proposes (APP-1176). */
	| "setup"
	| "ruleReview"
	/** Claude Code prompts (APP-1170). */
	| "plan"
	| "permission";

export type RefKind = "issue" | "pr" | "thread" | "design" | "error";

export type ConnectionKind = "issues" | "code" | "errors" | "callback";
export type Provider =
	| "linear"
	| "github"
	| "sentry"
	| "webhook"
	| "t3"
	| "openbot";

/** A pointer to something outside Helm (data model v2.1 `items.refs`). */
export type Ref = {
	kind: RefKind;
	provider: Provider;
	externalId: string;
	url: string;
	/** Issue state as the provider names it, for the link subline. */
	state?: string;
	/** `pr` only: the repository and the head the question was asked about. */
	repo?: string;
	headSha?: string;
	/** Free extra for the subline, such as a thread's status. */
	note?: string;
};

export type ItemOption = {
	/**
	 * Stable within the item; the answer carries it. The stored model names
	 * options by index, so with Convex this is the index as a string.
	 */
	id: string;
	label: string;
	consequence?: string;
	/** On a merge item: the option that merges, turned off when the head moved. */
	merges?: boolean;
};

export type ItemOrigin =
	| { type: "mcp"; client: string }
	| { type: "pull"; provider: Provider };

export type ItemStatus = "open" | "answered" | "resolved" | "withdrawn";

export type Item = {
	id: string;
	origin: ItemOrigin;
	section: SectionKey;
	kind: ItemKind;
	title: string;
	/** App or project tag, for example "Gather". */
	app?: string;
	why?: string;
	summary?: string;
	/** Markdown. For `hands`, numbered steps; backtick values copy on tap (APP-1941). */
	checks?: import("./test-checks").TestCheck[];
	details?: string;
	question?: string;
	options: ItemOption[];
	/** The id of the recommended option. */
	recommended?: string;
	/** Why the agent is unsure (Twijfel). */
	uncertainty?: string;
	links: { label: string; url: string }[];
	refs: Ref[];
	/** Risk tier when the agent gave one. */
	tier?: "low" | "med" | "high";
	hasCallback: boolean;
	blocksWork: boolean;
	estimateMinutes?: number;
	status: ItemStatus;
	/** The item's own `createdAt`, or the source's for pulled items. */
	createdAt: number;
	/**
	 * The stored item's version (Convex `updatedAt`). An answer sends back the
	 * version the user saw, so an item changed since then is refused.
	 */
	version?: number;
	/** When a resolved item closed, and why (`resolve_item`). */
	closedAt?: number;
	outcome?: "answeredElsewhere" | "obsolete" | "withdrawn";
	/** The poster asked for a default answer (`defaultAfter`, APP-1623). */
	defaultAnswer?: DefaultAnswer;
};

/**
 * What Helm made of a poster's `defaultAfter`: when it answers with the
 * recommendation and under which rule, or why it will not.
 */
export type DefaultAnswer = {
	afterMinutes: number;
	at?: number;
	ruleId?: string;
	ignored?: "noRule" | "noRecommendation" | "kindNotAllowed" | "takenOver";
};

/** How an answer came: the user (app, Face ID, a view) or on their behalf. */
export type AnswerVia =
	| "app"
	| "device"
	| "view"
	| "elicitation"
	| "delegate"
	| "default";

/** Live PR status from the Code connection, for the item's `pr` ref. */
export type PrStatus = {
	ci: "passing" | "failing" | "running";
	mergeable: boolean;
	/** The PR's head now; differs from the ref's `headSha` when it moved. */
	head: string;
};

export type DeliveryState = "pending" | "done" | "failed";

export type RouteActionType =
	| "issue.comment"
	| "issue.label"
	| "issue.state"
	| "error.status"
	| "callback.notify";

export type Delivery = {
	id: string;
	action: RouteActionType;
	provider: Provider;
	/** The connection or callback name, for the row label. */
	target: string;
	state: DeliveryState;
	at: number;
	result?: string;
	lastError?: string;
};

export type Answer = {
	/** Absent in old fixtures; treat as the user's own answer. */
	via?: AnswerVia;
	delegate?: { clientId: string; name: string };
	rule?: { id: string; name: string };
	/** The user reversed this answer given on their behalf (APP-1623). */
	reversed?: boolean;
	/** On the user's own answer: the answer on their behalf it replaced. */
	reverses?: string;
	/** What the asker reported back with `ack_answer`. */
	ack?: { outcome: "done" | "failed"; result?: string; at: number };
	id: string;
	itemId: string;
	/** A snapshot, so Beantwoord still reads after the item is resolved. */
	item: Pick<Item, "title" | "section" | "app" | "refs" | "options">;
	choice: string;
	/** Index of the chosen option in the item's options (APP-1838). */
	checkResults?: import("./test-checks").CheckSnapshot[];
	choiceIndex: number;
	note?: string;
	headSha?: string;
	at: number;
	deliveries: Delivery[];
	/** When an agent listed the answer over MCP. */
	pulledViaMcpAt?: number;
};

/**
 * A note the user sent without an answer (APP-1833): the item stays open,
 * and the posting agent reads it and replies with `ack_note`.
 */
export type ItemNote = {
	id: string;
	itemId: string;
	text: string;
	at: number;
	/** True until the agent acknowledged it. */
	waiting: boolean;
	/** When an agent first listed it over MCP. */
	fetchedAt?: number;
	/** The agent's acknowledgement, with its optional one-line reply. */
	ack?: { result?: string; at: number };
};

/** A live issue from the issues connection, shown in Nieuw and Triaged. */
export type TriageIssue = {
	id: string;
	provider: Provider;
	externalId: string;
	url: string;
	title: string;
	/** One line on where the issue stands. */
	reason: string;
	scope: "new" | "triaged";
	app?: string;
	priority?: TriagePriority;
	risk?: TriageRisk;
	/** A `TriageType`, or a pulled issue's label from the source's Soort group. */
	type?: string;
	/** Set when the agent is unsure; Triaged shows these under Twijfel. */
	unsure?: TwijfelReason;
	/** With `unsure: "label"`: the label that made the issue unsure. */
	unsureLabel?: string;
	/** Pulled issues: the source that put the issue here. */
	sourceId?: string;
	/** The source reads App from the team, so Triaged cannot change it. */
	appLocked?: boolean;
	/** The source has no label group for Soort, so Triaged cannot change it. */
	typeLocked?: boolean;
	/** The source has no label group for Risico, so Triaged cannot change it. */
	riskLocked?: boolean;
	/** ready-for-human: the action is "Ga door" instead of "Klopt". */
	waitsOnUser: boolean;
	createdAt: number;
};

export const TRIAGE_PRIORITIES = ["urgent", "high", "medium", "low"] as const;
export type TriagePriority = (typeof TRIAGE_PRIORITIES)[number];
export const TRIAGE_RISKS = ["low", "med", "high"] as const;
export type TriageRisk = (typeof TRIAGE_RISKS)[number];
export const TRIAGE_TYPES = ["feature", "improvement", "bug", "chore"] as const;
export type TriageType = (typeof TRIAGE_TYPES)[number];
export type TwijfelReason =
	| "riskVsPriority"
	| "noApp"
	| "noType"
	| "waitsOnYou"
	| "needsDesign"
	// A source's unsure rule (designs/sources/sources_final.md).
	| "label"
	| "noPriority"
	| "noProject"
	| "unassigned"
	| "noEstimate";

/** The reason chip's text: `label {name}` names the label. */
export function unsureText(
	reasons: Record<TwijfelReason, string>,
	issue: Pick<TriageIssue, "unsure" | "unsureLabel">,
): string {
	if (!issue.unsure) return "";
	return reasons[issue.unsure].replace("{name}", issue.unsureLabel ?? "");
}

export type TriageField = "app" | "priority" | "risk" | "type";

export type ConnectionStatus = "active" | "error" | "revoked";

export type Connection = {
	id: string;
	kind: ConnectionKind;
	provider: Provider;
	/** Workspace, org or webhook name. */
	account: string;
	status: ConnectionStatus;
	/** When access was revoked, for "toegang ingetrokken op {date}". */
	revokedAt?: number;
	lastSyncAt?: number;
	lastSyncFailed?: boolean;
	/** Served by another connection's OAuth grant (GitHub Issues and Code). */
	viaSharedGrant?: boolean;
	/** Repositories or projects the grant reaches. */
	scopeCount?: number;
	/** Callback: the last four characters of the signing secret. */
	secretLast4?: string;
	lastDeliveryAt?: number;
	sources: Source[];
	/** An active callback's cleanup switches (APP-2173), as `cleanupSwitches` builds them. */
	cleanup?: { clientId: string; name: string; label: string; on: boolean }[];
};

/** An issue source on its connection (APP-1096); see `@helm/core/sources`. */
export type Source = SourceView;

export type McpAgent = {
	id: string;
	client: string;
	itemCount: number;
	lastPostedAt: number;
};

export type RouteAction = {
	id: string;
	type: RouteActionType;
	provider: Provider;
	/** Connection name for callbacks; label or state for issue edits. */
	target?: string;
	/** Comment templates, one per language. */
	template?: Record<Locale, string>;
};

export type Route = {
	section: SectionKey;
	actions: RouteAction[];
	delivered7d: number;
	failed7d: number;
};

export type Settings = {
	/** Per section: when notifications were switched on; absent means off. */
	notifications: Partial<Record<SectionKey | "unsure", number>>;
	liveActivity: boolean;
	quietHours: { enabled: boolean; from: string; to: string };
	hiddenSections: SectionKey[];
	/** "Open in T3" with the factory's runbook and repositories (APP-1960). */
	t3Factory: boolean;
};

export type Device = {
	id: string;
	name: string;
	lastSeenAt: number;
};

/** The id shown in rows and breadcrumbs: the issue ref, else the item id. */
export function displayId(item: Pick<Item, "refs" | "id">): string {
	const issue = item.refs.find((ref) => ref.kind === "issue");
	return issue?.externalId ?? item.id;
}

export function prRef(item: Pick<Item, "refs">): Ref | undefined {
	return item.refs.find((ref) => ref.kind === "pr");
}

/** The PR head a merge answer pins: the first `pr` ref with one, as Convex does. */
export function prHead(item: {
	refs: readonly { kind: string; headSha?: string }[];
}): string | undefined {
	return item.refs.find((ref) => ref.kind === "pr" && ref.headSha)?.headSha;
}
