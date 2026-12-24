import type { ExportCursor, ExportPage } from "@helm/core/account";
import type { Locale } from "@helm/core/i18n";
import type { RefPreview } from "@helm/core/ref-preview";
import type {
	RuleReviewDecision,
	RuleReviewView,
} from "@helm/core/rule-review";
import type { SetupProposal, SetupSecret } from "@helm/core/setup";
import type {
	SourceCatalog,
	SourceDraft,
	SourceTest,
	SourceView,
} from "@helm/core/sources";
import type {
	Answer,
	Connection,
	ConnectionKind,
	Device,
	Item,
	ItemNote,
	McpAgent,
	Provider,
	PrStatus,
	Route,
	RouteActionType,
	SectionKey,
	Settings,
	TriageField,
	TriageIssue,
} from "@helm/core/view";
import type { Doc } from "../../../convex/_generated/dataModel";

/**
 * Everything the web app reads from and asks of the backend, in one typed
 * surface. Today the in-memory fake implements it (`fake.ts`); with APP-1048
 * a Convex implementation takes its place in `index.tsx`, and no screen
 * changes. Every call acts for the signed-in user only.
 */
export type HelmSnapshot = {
	/** Open items. */
	items: Item[];
	/** Every item, so an answered one still opens from Beantwoord. */
	allItems: Item[];
	/**
	 * Issues for Nieuw and Triaged. `undefined` only while nothing can be
	 * shown; a failed source keeps its rows and shows in `sources` instead.
	 */
	issues: TriageIssue[] | undefined;
	/** Every issue source, in creation order (also on each connection). */
	sources: SourceView[];
	/** Live issues matching a section without an item yet. */
	unasked: (TriageIssue & { section: SectionKey })[];
	/** The provider behind the issues connection, for "Ook in {provider}". */
	issuesProvider: Provider | undefined;
	/** Code connection status per item id with a `pr` ref. */
	prStatus: Record<string, PrStatus>;
	answers: Answer[];
	dismissedFailures: string[];
	connections: Connection[];
	agents: McpAgent[];
	routes: Route[];
	settings: Settings;
	devices: Device[];
	/**
	 * Recent setup proposals by item id (APP-1176), for the inbox rows. Item
	 * detail reads its own with `getSetup`, which this list may not hold.
	 */
	setup: Record<string, SetupProposal>;
	/**
	 * The signing secrets of callbacks an approved setup just added, shown
	 * once ("Webhook toegevoegd"). Held only in this tab's memory.
	 */
	setupSecrets: SetupSecret[];
	/**
	 * Answers given on the user's behalf in the last 24 hours
	 * (`answers.listBehalf`), newest first: the quiet row in Nu and the
	 * "Teruggedraaid" group. The screens hide rows whose window passed by
	 * their own clock.
	 */
	behalf: BehalfAnswer[];
};

/** One answer on the user's behalf, its item, and the answer that reversed it. */
export type BehalfAnswer = {
	answer: Answer;
	item: Item;
	/** The user's own answer that replaced it; null when not reversed or sent back to Nu. */
	replacement: Answer | null;
};

/** "Terugdraaien" (APP-1623): a new choice, or "Later beslissen". */
export type ReverseArgs = {
	answerId: string;
	/** The item's `version` when the user chose; Convex refuses a newer item. */
	itemVersion?: number;
	note?: string;
	/** On a merge item: the PR head the user saw. */
	headSha?: string;
	/** A fresh Clerk session token: merge and release need a recent sign-in. */
	sessionToken?: string;
} & ({ optionId: string; later?: never } | { later: true; optionId?: never });

export type Rule = Pick<
	Doc<"delegationRules">,
	| "_id"
	| "name"
	| "answerer"
	| "match"
	| "allowHighMerge"
	| "enabled"
	| "updatedAt"
	| "createdAt"
	| "disabledAt"
> & { stats: RuleStats };
/** A rule's answers and reversals over the last 4 owner-local weeks, this week last (APP-1624). */
export type RuleStats = {
	weeks: { label: string; start: number; answered: number; reversed: number }[];
	answered: number;
	reversed: number;
	/** More than the count shows: "1000+". */
	capped: boolean;
};
/** "Laatste antwoorden" on the rule detail (V4). */
export type RuleRecentAnswer = {
	id: string;
	itemId: string;
	title: string;
	choice: string;
	via: Answer["via"];
	at: number;
	reversed: boolean;
	/** The user's own choice that replaced it; absent when sent back to Nu. */
	replacement?: string;
};
export type RuleDraft = Pick<
	Rule,
	"name" | "answerer" | "match" | "allowHighMerge"
> & { id?: Rule["_id"]; updatedAt?: number };
export type Delegation = {
	rules: Rule[];
	agents: { clientId: string; name: string }[];
	apps: string[];
};

export type HelmApi = {
	/** Only Settings needs these subscriptions. A null result indicates a failed read. */
	watchDelegation(listener: (data: Delegation | null) => void): () => void;
	saveRule(draft: RuleDraft, sessionToken?: string): Promise<void>;
	setRuleEnabled(
		rule: Rule,
		enabled: boolean,
		sessionToken?: string,
	): Promise<void>;
	removeRule(rule: Rule): Promise<void>;
	/** The rule's newest answers, for its detail; null on a failed read. */
	watchRuleAnswers(
		ruleId: string,
		listener: (answers: RuleRecentAnswer[] | null) => void,
	): () => void;
	/**
	 * One item's weekly rule suggestion (APP-1624), read by item id:
	 * `undefined` while it loads, `null` when the item has none.
	 */
	getRuleReview(itemId: string): RuleReviewView | null | undefined;
	watchRuleReview(itemId: string, listener: () => void): () => void;
	/**
	 * Answers a weekly suggestion directly, for the apply that adds Mergen:
	 * it needs `sessionToken`. Other choices go through `answer`.
	 */
	decideRuleReview(args: {
		itemId: string;
		itemVersion: number;
		decision: RuleReviewDecision;
		sessionToken?: string;
	}): Promise<void>;
	subscribe(listener: () => void): () => void;
	/** `undefined` until the first load. */
	getSnapshot(): HelmSnapshot | undefined;
	/** Test seam: make every call fail as if the network were down. */
	setOffline(offline: boolean): void;
	/**
	 * One item's setup proposal, read by item id (APP-1176), so an older open
	 * proposal still has its card: `undefined` while it loads, `null` when the
	 * item has none. `watchSetup` keeps it live and calls `listener` on change.
	 */
	getSetup(itemId: string): SetupProposal | null | undefined;
	watchSetup(itemId: string, listener: () => void): () => void;
	/**
	 * One item's notes without an answer (APP-1833), oldest first:
	 * `undefined` while they load. `watchNotes` keeps them live.
	 */
	getNotes(itemId: string): ItemNote[] | undefined;
	watchNotes(itemId: string, listener: () => void): () => void;
	/** Send a note without an answer; the item stays open. */
	addNote(args: { itemId: string; text: string }): Promise<void>;

	/**
	 * Answer an item. On a setup item the first option approves and applies
	 * the change (refused with `setupStale` when it is out of date), the
	 * second rejects it. Merge and release need a sign-in within 5 minutes:
	 * `recentSignInAt` for the screens, and `sessionToken` (a fresh Clerk
	 * session token) so the server can check it itself.
	 */
	answer(args: {
		itemId: string;
		optionId: string;
		note?: string;
		recentSignInAt?: number;
		sessionToken?: string;
		/** The item's `version` when the user chose; Convex refuses a newer item. */
		itemVersion?: number;
		/** The PR head the user saw; Convex refuses a moved head. */
		headSha?: string;
	}): Promise<string>;
	/** "Klopt" or "Ga door" on a live issue: writes to the issue. */
	answerIssue(args: {
		issueId: string;
		action: "confirm" | "goAhead";
	}): Promise<void>;
	editIssue(args: {
		issueId: string;
		field: TriageField;
		value: string;
	}): Promise<void>;
	/** Fetch every source again now. */
	retryIssues(): Promise<void>;

	/** Creates a source, or changes one with `sourceId`; resolves with its id. */
	saveSource(
		args: SourceDraft & { connectionId: string; sourceId?: string },
	): Promise<string>;
	/** Deletes the source and closes the rows it put in. */
	removeSource(sourceId: string): Promise<void>;
	/** Runs the form as it is now against the provider; stores nothing. */
	testSource(
		args: Omit<SourceDraft, "name" | "enabled"> & { connectionId: string },
	): Promise<SourceTest>;
	/** Teams, projects, labels, states and people for the form's pickers. */
	sourceOptions(connectionId: string): Promise<SourceCatalog>;
	/** Removes a connection with its sources and their rows. */
	removeConnection(connectionId: string): Promise<void>;
	/**
	 * The preview of a Linear issue or GitHub PR ref (APP-1944), read with the
	 * user's connection; `null` when Helm cannot read it.
	 */
	refPreview(ref: { kind: string; url: string }): Promise<RefPreview | null>;

	/** The user copied or closed a setup secret's sheet; it is gone for good. */
	dismissSetupSecret(connectionId: string): void;

	/**
	 * Beantwoord's "Namens jou" filter (`items.listAnswered` with `behalf`):
	 * every closed item once answered on the user's behalf, with its current
	 * answer. Subscribed only while Beantwoord shows; null on a failed read.
	 */
	watchBehalfAnswered(listener: (answers: Answer[] | null) => void): () => void;
	/**
	 * One item's current answer with its deliveries (`items.get`), for an
	 * answer detail past both answered pages. Null when the item has no
	 * answer or the read failed. Reopen and Resend find it while watched.
	 */
	watchItemAnswer(
		itemId: string,
		listener: (answer: Answer | null) => void,
	): () => void;
	/**
	 * The answers the user reversed on one item (`items.get`), oldest first,
	 * for the struck-through history above "Jouw antwoord".
	 */
	watchReversed(
		itemId: string,
		listener: (answers: Answer[]) => void,
	): () => void;
	/**
	 * Reverses an answer given on the user's behalf, after the screen's 5 s
	 * undo. A new choice on a merge or release needs `sessionToken`.
	 */
	reverse(args: ReverseArgs): Promise<void>;

	reopen(answerId: string): Promise<void>;
	resend(answerId: string): Promise<void>;
	dismissFailure(answerId: string): Promise<void>;

	setNotification(key: SectionKey | "unsure", on: boolean): Promise<void>;
	setLiveActivity(on: boolean): Promise<void>;
	setQuietHours(quietHours: Settings["quietHours"]): Promise<void>;
	/** "Open in T3" with the factory's runbook and repositories (APP-1960). */
	setT3Factory(on: boolean): Promise<void>;
	setSectionHidden(section: SectionKey, hidden: boolean): Promise<void>;
	removeDevice(id: string): Promise<void>;

	/** One page of the account export (APP-1953); start without a cursor. */
	exportPage(args: {
		expectedSubject: string;
		cursor?: ExportCursor;
	}): Promise<ExportPage>;
	/**
	 * One run of deleting the signed-in account's Helm data; repeat until
	 * `done`. `sessionToken` is a fresh Clerk session token after a recent
	 * sign-in; `expectedSubject` the Clerk user id the screen showed.
	 */
	deleteData(args: {
		expectedSubject: string;
		sessionToken: string;
	}): Promise<{ done: boolean }>;

	/** Starts OAuth with the provider; resolves with the connection id once back. */
	connect(args: { kind: ConnectionKind; provider: Provider }): Promise<string>;
	reconnect(id: string): Promise<void>;
	/** The secret is returned once and never again. */
	addWebhook(args: { name: string; url: string }): Promise<{ secret: string }>;
	revokeAgent(id: string): Promise<void>;

	saveTemplate(args: {
		section: SectionKey;
		actionId: string;
		template: Record<Locale, string>;
	}): Promise<void>;
	addRouteAction(args: {
		section: SectionKey;
		type: RouteActionType;
	}): Promise<void>;
	removeRouteAction(args: {
		section: SectionKey;
		actionId: string;
	}): Promise<void>;
	/** Sends the last answer again, marked as a test; resolves with the action count. */
	testRoute(section: SectionKey): Promise<number>;
};
