import type { SectionKey } from "./sections.ts";
import type { AnswerVia, DefaultAnswer } from "./view.ts";

/**
 * The client-side shape of Helm's items and answers (data model v2 and v2.1 on
 * APP-1045). Both apps read these through their data-access module; the
 * Convex functions of APP-1048 return them. Item text (title, question,
 * options, …) is written by the agent in the user's locale and never
 * translated by Helm.
 */

export type ItemKind =
	| "design"
	| "datamodel"
	| "merge"
	| "release"
	| "test"
	| "hands"
	| "choice"
	| "feedback"
	| "triage"
	/** A setup proposal: callbacks and routes an agent proposes (APP-1176). */
	| "setup"
	| "ruleReview"
	/** Claude Code prompts (APP-1170). */
	| "plan"
	| "permission";

export type ItemStatus = "open" | "answered" | "resolved" | "withdrawn";

export type ItemOption = {
	label: string;
	consequence?: string;
	/** On a merge item: the option that merges the PR. It is off while the head moved (G2). */
	merges?: boolean;
};

export type RefKind = "issue" | "pr" | "thread" | "design" | "error";

export type ItemRef = {
	kind: RefKind;
	/** Provider name as shown to the user ("Linear", "GitHub", "T3", "Sentry"). */
	provider: string;
	externalId: string;
	url: string;
	/** Issue state, for `issue` refs. */
	state?: string;
	/** `owner/repo`, for `pr` refs. */
	repo?: string;
	/** The commit the question was asked about, for `pr` refs. */
	headSha?: string;
};

/** Live status of a `pr` ref, from the Code connection. */
export type PrStatus = "passing" | "failing" | "running" | "notMergeable";

export type ItemOrigin =
	| { type: "mcp"; client: string }
	| {
			type: "pull";
			provider: string;
			/** The source that put the issue here. */
			sourceId?: string;
	  };

export type TriageFields = {
	priority?: string;
	risk?: string;
	type?: string;
};

export type Item = {
	id: string;
	/** What rows show in mono: the issue key when there is one, else a short id. */
	displayId: string;
	section: SectionKey;
	kind: ItemKind;
	title: string;
	question?: string;
	why?: string;
	summary?: string;
	/** Markdown. For `hands`, numbered steps; backtick values copy on tap (APP-1941). */
	checks?: import("./test-checks").TestCheck[];
	details?: string;
	/** For `datamodel`: the "Bestaande data" line. */
	existingData?: string;
	options: ItemOption[];
	/** Index into `options`. */
	recommended?: number;
	/** Set on Triaged items the agent is unsure about; drives "Twijfel". */
	uncertainty?: string;
	app?: string;
	refs: ItemRef[];
	links?: { label: string; url: string }[];
	tier?: "low" | "med" | "high";
	blocksWork: boolean;
	estimateMinutes?: number;
	status: ItemStatus;
	/** When a resolved item closed, and why (`resolve_item`). */
	closedAt?: number;
	outcome?: "answeredElsewhere" | "obsolete" | "withdrawn";
	/** Item creation, or the source's creation time for pulled items. */
	createdAt: number;
	/** The server's `updatedAt`: an answer names the version it saw (`itemChanged`). */
	version: number;
	origin: ItemOrigin;
	/** Code-connection state for the `pr` ref, when there is one. */
	pr?: { status?: PrStatus; currentHeadSha?: string; number?: number };
	triage?: TriageFields;
	/** "issue.comment, callback.notify" for the footer. */
	routeActions?: RouteActionKind[];
	/** The poster asked for a default answer (`defaultAfter`, APP-1623). */
	defaultAnswer?: DefaultAnswer;
};

export type DeliveryState = "pending" | "done" | "failed";

export type RouteActionKind =
	| "issue.comment"
	| "issue.label"
	| "issue.state"
	| "error.status"
	| "callback.notify";

export type Delivery = {
	id: string;
	action: RouteActionKind;
	/** Target as shown: "APP-1050", "Callback T3". */
	target: string;
	state: DeliveryState;
	at?: number;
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
	/**
	 * A snapshot, so Beantwoord still reads after the item is resolved. The
	 * options, version and creation time let the user reverse an answer
	 * given on their behalf (APP-1623).
	 */
	item: Pick<
		Item,
		"title" | "displayId" | "refs" | "section" | "kind" | "app"
	> &
		Partial<Pick<Item, "options" | "recommended" | "version" | "createdAt">>;
	choice: string;
	/** Index of the chosen option, when the server sent it. */
	checkResults?: import("./test-checks").CheckSnapshot[];
	choiceIndex?: number;
	note?: string;
	headSha?: string;
	at: number;
	deliveries: Delivery[];
	/** When an agent fetched it through MCP `list_answers`. */
	pulledViaMcpAt?: number;
};

/** What the client sends; the server adds owner, time and deliveries. */
export type AnswerInput = {
	checkResults?: import("./test-checks").CheckResult[];
	itemId: string;
	/** Index into the item's `options`, as Convex stores it. */
	choiceIndex: number;
	/** The item's `version` when the user chose. */
	itemVersion: number;
	note?: string;
	/** For merge items: the head the user saw. */
	headSha?: string;
	/** For merge and release: a Face ID–signed confirmation (see devices.ts). */
	confirmation?: SignedConfirmation;
};

export type SignedConfirmation = {
	installationId: string;
	signedAt: number;
	/** Base64 DER ECDSA P-256 SHA-256 signature over `deviceAnswerMessage`. */
	signature: string;
};
