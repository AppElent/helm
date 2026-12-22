/**
 * What the view tools return, shared by the tools (Worker) and the views (the
 * iframe bundle). Plain JSON only; times are epoch milliseconds so the view
 * formats them in the user's language.
 */
import type { Locale } from "@helm/core/i18n";
import type {
	ConnectionKind,
	ConnectionStatus,
	ItemKind,
	ItemStatus,
	RefKind,
	RouteActionType,
	Section,
} from "@helm/core/model";
import type { SetupCounts, SetupState } from "@helm/core/setup";

export const VIEW_NAMES = ["item", "inbox", "connections"] as const;
export type ViewName = (typeof VIEW_NAMES)[number];

export function viewUri(view: ViewName) {
	return `ui://helm/${view}`;
}

/** What every view result carries besides its own content. */
type ViewBase = {
	/** `profiles.locale`: views follow the user's Helm language, not the host's. */
	locale: Locale;
	/** The Helm web app, for "Open in Helm" (the MCP endpoint's own origin). */
	helmUrl: string;
	/** The token has `helm:write`. */
	canWrite: boolean;
	/** The user's name, for the model context after an answer. */
	userName?: string;
	/** Server time when the result was made. */
	now: number;
};

export type ViewRef = {
	kind: RefKind;
	provider: string;
	externalId: string;
	url?: string;
	headSha?: string;
};

export type ViewItem = {
	id: string;
	/** The first issue and how many more (APP-2003); absent without one. */
	issues?: { first: string; more: number };
	section: Section;
	kind: ItemKind;
	status: ItemStatus;
	title: string;
	app?: string;
	why?: string;
	question?: string;
	options: { label: string; consequence?: string }[];
	recommended?: number;
	refs: ViewRef[];
	links: { label: string; url: string }[];
	blocksWork: boolean;
	estimateMinutes?: number;
	/** The agent's name, or its client id. Absent for pulled items. */
	agent?: string;
	waitingSince: number;
	/** The version an answer must name (`items.answer` `itemVersion`). */
	updatedAt: number;
	/** Kinds that cannot be answered from the card. */
	appOnly: boolean;
	outcome?: "answeredElsewhere" | "obsolete" | "withdrawn";
};

export type ViewAnswer = {
	choice: string;
	choiceIndex: number;
	comment?: string;
	at: number;
	via: string;
	delegate?: { clientId: string; name: string };
	rule?: { id: string; name: string };
	/** The route actions and callbacks this answer goes to. */
	actions: RouteActionType[];
};

/** A setup item's change in brief (APP-1176); the full card is in Helm. */
export type ViewSetup = {
	summary?: string;
	counts: SetupCounts;
	state: SetupState;
	stale: boolean;
};

export type ItemCardResult = ViewBase & {
	view: "item";
	item: ViewItem;
	answer?: ViewAnswer;
	setup?: ViewSetup;
};

export type InboxItem = {
	id: string;
	/** The first issue and how many more (APP-2003); absent without one. */
	issues?: { first: string; more: number };
	title: string;
	app?: string;
	waitingSince: number;
	blocksWork: boolean;
};

export type InboxSection = {
	key: Section;
	open: number;
	blocking: number;
	/** Triaged only: items marked unsure (Twijfel). */
	unsure: number;
	/** The three oldest. */
	items: InboxItem[];
};

export type InboxResult = ViewBase & {
	view: "inbox";
	open: number;
	blocking: number;
	oldest?: number;
	/** In the order Beslissen · Doen · Bekijken; empty sections are left out. */
	sections: InboxSection[];
	/** The section asked for, when the call named one. */
	section?: Section;
};

export type ViewConnection = {
	/** Pass a callback's id as `callback.connectionId` on `post_item`. */
	id: string;
	kind: ConnectionKind;
	provider: string;
	name: string;
	account?: string;
	status: ConnectionStatus;
	lastUsedAt?: number;
};

export type ConnectionsResult = ViewBase & {
	view: "connections";
	needsAttention: number;
	connections: ViewConnection[];
	agents: { name: string; lastPostedAt: number }[];
};

export type ViewResult = ItemCardResult | InboxResult | ConnectionsResult;

/** A failed tool's error code, which the views tell apart. */
export type ViewToolError = { error: { code: string } };
