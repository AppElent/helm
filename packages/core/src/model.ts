import { closesFence, type Fence, openingFence } from "./rich-text.ts";

/**
 * Helm's domain model, shared by Convex, the MCP server, web and iOS.
 *
 * The approved data model is "Helm: generic model and data model (proposal
 * v2)" on APP-1045, with v2.1 (generic providers, two languages), v2.2 (MCP
 * views) and v2.3 (the MCP surface). Convex validators in
 * `convex/lib/validators.ts` are built from these lists, so a value added here
 * is accepted everywhere at once.
 */

/** The fixed sections, in the order the design groups them. */
export const SECTIONS = [
	"design",
	"merge",
	"release",
	"choice",
	"feedback",
	"test",
	"hands",
	"new",
	"triaged",
] as const;
export type Section = (typeof SECTIONS)[number];

/** Beslissen · Doen · Bekijken (design decision 5). */
export const SECTION_GROUPS = {
	decide: ["design", "merge", "release", "choice", "feedback"],
	do: ["test", "hands"],
	review: ["new", "triaged"],
} as const satisfies Record<string, readonly Section[]>;

/**
 * What an item is. The kind decides how it may be answered; the section only
 * decides where it is shown. Design & datamodel holds two kinds.
 */
export const ITEM_KINDS = [
	"design",
	"datamodel",
	"merge",
	"release",
	"choice",
	"feedback",
	"test",
	"hands",
	"triage",
	/** A proposed set of callbacks and routes (APP-1176), from `propose_setup`. */
	"setup",
	"ruleReview",
	/**
	 * A Claude Code plan review and permission prompt (APP-1170), posted only
	 * by the Helm Claude Code plugin through `post_prompt`. Helm writes their
	 * options; see `PROMPT_KINDS`.
	 */
	"plan",
	"permission",
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** Where an item of each kind lands when the poster names no section. */
export const DEFAULT_SECTION: Record<ItemKind, Section> = {
	design: "design",
	datamodel: "design",
	merge: "merge",
	release: "release",
	choice: "choice",
	feedback: "feedback",
	test: "test",
	hands: "hands",
	triage: "triaged",
	setup: "choice",
	ruleReview: "choice",
	plan: "choice",
	permission: "choice",
};

/**
 * Claude Code prompts (APP-1170). Helm builds their title, question and
 * options in the owner's language; the plugin sends only the plan or the
 * command. They are answered in the Helm app alone, never by a rule.
 */
export const PROMPT_KINDS = [
	"plan",
	"permission",
] as const satisfies readonly ItemKind[];
export type PromptKind = (typeof PROMPT_KINDS)[number];

export function isPromptKind(kind: ItemKind): kind is PromptKind {
	return (PROMPT_KINDS as readonly ItemKind[]).includes(kind);
}

/**
 * Whether the user can send a note without an answer (APP-1833): only on an
 * open item an agent posted through MCP, where an agent reads notes. Claude
 * Code prompts and Helm's own rule reviews have no such agent.
 */
export function acceptsNotes(item: {
	kind: ItemKind;
	status: string;
	origin: { type: string };
}): boolean {
	return (
		item.status === "open" &&
		item.origin.type === "mcp" &&
		!isPromptKind(item.kind) &&
		item.kind !== "ruleReview"
	);
}

/**
 * The options of a prompt, by index. A plan's "Pas aan" and "Vraag terug"
 * need a note, because the note is what Claude reads.
 */
export const PROMPT_OPTIONS = {
	permission: { allow: 0, deny: 1 },
	plan: { approve: 0, change: 1, askBack: 2 },
} as const;

/**
 * A permission's tool and folder, from its summary (`Bash · ~/Developer/helm`,
 * written by `prompts.post`): the header and footer of its command block.
 */
export function promptHeader(summary: string | undefined): {
	tool: string;
	folder?: string;
} {
	const value = summary?.trim() ?? "";
	const at = value.indexOf(" · ");
	return at < 0
		? { tool: value }
		: { tool: value.slice(0, at), folder: value.slice(at + 3) };
}

/**
 * One line that tells prompts apart in an inbox row (APP-1838): the first
 * line of a permission's command, or the first line of a plan's text without
 * its Markdown marks. Undefined for other kinds or an empty body.
 */
export function promptPreview(item: {
	kind: ItemKind;
	details?: string;
}): string | undefined {
	if (!isPromptKind(item.kind)) return undefined;
	const lines = (item.details ?? "")
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
	if (item.kind === "permission") return lines[0];
	// Prefer the plan's first prose line; a plan of only code shows its code.
	let code: string | undefined;
	let fence: Fence | undefined;
	for (const line of lines) {
		if (fence) {
			if (closesFence(line, fence)) fence = undefined;
			else code ??= line;
			continue;
		}
		fence = openingFence(line);
		if (fence) continue;
		const text = line
			.replace(/^(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)/, "")
			.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
			.replace(/\*\*|__|`|(?<!\w)[*_]|[*_](?!\w)/g, "")
			.trim();
		if (text) return text;
	}
	return code;
}

/** Whether picking this option of a prompt needs a note. */
export function promptNoteRequired(
	kind: ItemKind,
	choiceIndex: number,
): boolean {
	return (
		kind === "plan" &&
		(choiceIndex === PROMPT_OPTIONS.plan.change ||
			choiceIndex === PROMPT_OPTIONS.plan.askBack)
	);
}

/**
 * Kinds that need the full Helm app to answer (v2.2): a merge or release
 * needs a recent sign-in or Face ID, and a design needs the full screen. MCP
 * views show "Open in Helm" for them and connected apps cannot answer them.
 */
export const APP_ONLY_KINDS = [
	"merge",
	"release",
	"design",
	"datamodel",
	"setup",
	"ruleReview",
	"plan",
	"permission",
] as const satisfies readonly ItemKind[];

export function isAppOnlyKind(kind: ItemKind): boolean {
	return (APP_ONLY_KINDS as readonly ItemKind[]).includes(kind);
}

/** Kinds whose answer needs a sign-in in the last five minutes. */
export const RECENT_SIGN_IN_KINDS = [
	"merge",
	"release",
] as const satisfies readonly ItemKind[];

export function needsRecentSignIn(kind: ItemKind): boolean {
	return (RECENT_SIGN_IN_KINDS as readonly ItemKind[]).includes(kind);
}

/** How long a sign-in counts as recent for a merge or release answer. */
export const RECENT_SIGN_IN_MS = 5 * 60 * 1000;

/** How far a Face ID signature's `signedAt` may be from the server clock. */
export const CONFIRMATION_MAX_SKEW_MS = 2 * 60 * 1000;

export const ITEM_STATUSES = [
	"open",
	"answered",
	"resolved",
	"withdrawn",
] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

/** Why an item was closed without an answer in Helm (`resolve_item`). */
export const RESOLVE_OUTCOMES = [
	"answeredElsewhere",
	"obsolete",
	"withdrawn",
] as const;
export type ResolveOutcome = (typeof RESOLVE_OUTCOMES)[number];

export const TIERS = ["low", "med", "high"] as const;
export type Tier = (typeof TIERS)[number];

/** What an item links to, by kind, never by brand (v2.1). */
export const REF_KINDS = ["issue", "pr", "thread", "design", "error"] as const;
export type RefKind = (typeof REF_KINDS)[number];

export type ItemRef = {
	kind: RefKind;
	/** `linear`, `github`, `t3`, `sentry`, `claude`… free text, lower case. */
	provider: string;
	/** The id people say out loud: `APP-123`, `AppElent/helm#4`, a thread id. */
	externalId: string;
	url?: string;
	/** Only on a `pr` ref: the commit the question is about. */
	headSha?: string;
};

export type ItemOption = {
	label: string;
	/** What happens when the user picks it, in one line. */
	consequence?: string;
	/**
	 * On a merge item, the one option that merges the PR. When the head moves,
	 * clients turn off only this option. A merge item has exactly one.
	 */
	merges?: boolean;
};

export type ItemLink = { label: string; url: string };

/** How a delivery of one answer went, per route action or callback. */
export const DELIVERY_STATES = ["pending", "done", "failed"] as const;
export type DeliveryState = (typeof DELIVERY_STATES)[number];

/** What a list row in Beantwoord shows: Verwerkt · Bezig · Niet aangekomen. */
export type AnswerState = "done" | "pending" | "failed";

/** How an agent reports back on an answer it acted on (`ack_answer`). */
export const ACK_OUTCOMES = ["done", "failed"] as const;
export type AckOutcome = (typeof ACK_OUTCOMES)[number];

/** Connections are typed by what they are; the provider is a choice (v2.1). */
export const CONNECTION_KINDS = [
	"issues",
	"code",
	"errors",
	"callback",
] as const;
export type ConnectionKind = (typeof CONNECTION_KINDS)[number];

export const CONNECTION_PROVIDERS = {
	issues: ["linear", "github"],
	code: ["github"],
	errors: ["sentry"],
	callback: ["webhook"],
} as const satisfies Record<ConnectionKind, readonly string[]>;
export type ConnectionProvider =
	(typeof CONNECTION_PROVIDERS)[ConnectionKind][number];

export const CONNECTION_AUTHS = ["oauth", "apiKey", "signingSecret"] as const;
export type ConnectionAuth = (typeof CONNECTION_AUTHS)[number];

export const CONNECTION_STATUSES = ["active", "error", "revoked"] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

export const SOURCE_KINDS = ["issueQuery", "errorFeedback"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** Generic route actions, each bound to a connection of the matching kind. */
export const ROUTE_ACTION_TYPES = [
	"issue.comment",
	"issue.label",
	"issue.state",
	"error.status",
	"callback.notify",
] as const;
export type RouteActionType = (typeof ROUTE_ACTION_TYPES)[number];

export const ROUTE_ACTION_CONNECTION_KIND: Record<
	RouteActionType,
	ConnectionKind
> = {
	"issue.comment": "issues",
	"issue.label": "issues",
	"issue.state": "issues",
	"error.status": "errors",
	"callback.notify": "callback",
};

/**
 * Route actions Helm can deliver in this version: callbacks, and a comment
 * or label on a Linear issue (APP-1096). The rest cannot be held by a route
 * yet, so no answer waits on a delivery that cannot happen.
 */
export const DELIVERABLE_ROUTE_ACTIONS = [
	"callback.notify",
	"issue.comment",
	"issue.label",
] as const satisfies readonly RouteActionType[];

export function isDeliverableAction(type: RouteActionType): boolean {
	return (DELIVERABLE_ROUTE_ACTIONS as readonly RouteActionType[]).includes(
		type,
	);
}

/** Who did something to an item (`audit.actor`). */
export type AuditAction =
	| "posted"
	| "updated"
	| "answered"
	| "reopened"
	| "resolved"
	| "delivered"
	| "deliveryFailed"
	| "acknowledged"
	| "threadRequested"
	| "threadAttached"
	| "setupProposed"
	| "setupApplied"
	| "setupRejected"
	| "setupRefused";

/**
 * What one account may hold or post (APP-1946). Every signed-in AppElent
 * account has its own Helm, so these keep one account from filling the
 * shared deployment. Far above a working inbox. Convex enforces them; items
 * pulled from issue sources count against `SOURCE_MAX_ENABLED` instead.
 * Enforced in `convex/lib/limits.ts` (APP-1946, APP-1961).
 */
export const USER_LIMITS = {
	/** Open items an agent or the app posted (not pulled issues). */
	openPosted: 200,
	/**
	 * New posted items in any rolling hour (`usage.recentPosts`); a repeated
	 * dedupeKey is free.
	 */
	postsPerHour: 120,
	/**
	 * Answers one item may get: each sends a signed callback, so reopening
	 * and answering again ends here (APP-1961).
	 */
	answersPerItem: 10,
	/** Notes without an answer one item may hold (APP-1833). */
	notesPerItem: 20,
	/** Callback connections (agents' webhooks). */
	callbacks: 20,
	/** Routes. */
	routes: 25,
	/** Delegation rules. */
	rules: 50,
	/** Registered iPhones; one more replaces the one seen longest ago. */
	devices: 10,
	/** At most one sync run of an account's sources starts per this. */
	syncCooldownMs: 60_000,
} as const;

/** Limits every writer shares; Convex enforces them. */
export const LIMITS = {
	title: 200,
	question: 1000,
	why: 1000,
	summary: 4000,
	details: 20000,
	uncertainty: 1000,
	app: 60,
	agent: 120,
	dedupeKey: 200,
	options: 6,
	optionLabel: 60,
	optionConsequence: 300,
	refs: 12,
	links: 12,
	refExternalId: 200,
	refProvider: 40,
	url: 2048,
	comment: 4000,
	result: 2000,
	name: 120,
	estimateMinutes: 24 * 60,
	listPage: 100,
	/** The filled-in prompt a T3 task writes back (APP-1099). */
	prompt: 20000,
} as const;

/** Wait buckets in Nu: over a week, 2 to 7 days, the last 48 hours. */
export type WaitGroup = "overWeek" | "thisWeek" | "last48h";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function waitGroup(createdAt: number, now: number): WaitGroup {
	const age = now - createdAt;
	if (age > 7 * DAY) return "overWeek";
	if (age > 2 * DAY) return "thisWeek";
	return "last48h";
}

/**
 * `<1 min` under a minute, `12 min` under an hour, `26u` / `26h` under 48
 * hours, otherwise `10d`, in both languages.
 */
export function waitLabel(
	createdAt: number,
	now: number,
	locale: "nl" | "en",
): string {
	const age = Math.max(0, now - createdAt);
	if (age < MINUTE) return "<1 min";
	if (age < HOUR) return `${Math.floor(age / MINUTE)} min`;
	if (age < 2 * DAY) {
		return `${Math.floor(age / HOUR)}${locale === "nl" ? "u" : "h"}`;
	}
	return `${Math.floor(age / DAY)}d`;
}

export const DEFAULT_MIN_MINUTES = 30;
export const DEFAULT_MAX_MINUTES = 10_080;
export const REVERSE_WINDOW_MS = 24 * 60 * 60 * 1000;

export function canonicalJson(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
	if (value && typeof value === "object") {
		const entries = Object.entries(value)
			.filter(([, field]) => field !== undefined)
			.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
		return `{${entries
			.map(([key, field]) => `${JSON.stringify(key)}:${canonicalJson(field)}`)
			.join(",")}}`;
	}
	return JSON.stringify(value);
}

/** Bind device approval to the complete draft, including the version on edits. */
export function deviceRuleMessage(args: unknown, signedAt: number) {
	return `helm-rule:v1:${signedAt}:${canonicalJson(args)}`;
}
