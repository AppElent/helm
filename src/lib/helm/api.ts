import type { Locale } from "@helm/core/i18n";
import type { SetupProposal, SetupSecret } from "@helm/core/setup";
import type {
	SourceCatalog,
	SourceDraft,
	SourceTest,
	SourceView,
} from "@helm/core/sources";
import type { ThreadStart } from "@helm/core/thread-start";
import type {
	Answer,
	Connection,
	ConnectionKind,
	Device,
	Item,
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
	/** "Prepare in T3" requests of open manual items, by item id (APP-1099). */
	threadStarts: Record<string, ThreadStart>;
	/** The user has a "T3 start" callback connection. */
	t3Connected: boolean;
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
};

/**
 * What one T3-start switch did: `replaced` is the live callback that lost the
 * mark in that same save (the one moved from, or this one when turned off),
 * so the toast and its undo never rely on a list rendered before it.
 */
export type T3StartChange = {
	replaced: Pick<Connection, "id" | "provider" | "account"> | null;
	/** The T3 start as this save left it: what its undo passes as `expect`. */
	mark: string;
};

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
>;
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
	 * The "T3-start" switch on a callback (APP-1209): on moves the mark here
	 * from any other callback. Undo calls it again for `replaced`, with
	 * `expect`: the `mark` of the undone save. When the T3 start has changed
	 * since, the server changes nothing (no error).
	 */
	setT3Start(
		connectionId: string,
		on: boolean,
		expect?: string,
	): Promise<T3StartChange>;
	/**
	 * "Voorbereiden in T3" and "Opnieuw" on a manual item: asks T3 for an
	 * idle thread with the standard prompt. Idempotent per item. Returns the
	 * request as the server now has it, so the card waits for that attempt.
	 */
	prepareThread(itemId: string): Promise<ThreadStart>;

	/** The user copied or closed a setup secret's sheet; it is gone for good. */
	dismissSetupSecret(connectionId: string): void;

	reopen(answerId: string): Promise<void>;
	resend(answerId: string): Promise<void>;
	dismissFailure(answerId: string): Promise<void>;

	setNotification(key: SectionKey | "unsure", on: boolean): Promise<void>;
	setLiveActivity(on: boolean): Promise<void>;
	setQuietHours(quietHours: Settings["quietHours"]): Promise<void>;
	setSectionHidden(section: SectionKey, hidden: boolean): Promise<void>;
	removeDevice(id: string): Promise<void>;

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
