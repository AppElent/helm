import {
	type CatalogCache,
	createCatalogCache,
} from "@helm/core/catalog-cache";
import type { ConnectionsOverview, Route } from "@helm/core/connections";
import type {
	DeviceRegistration,
	DeviceSummary,
	LiveActivityTokenUpdate,
} from "@helm/core/devices";
import type { Locale } from "@helm/core/i18n";
import type {
	Answer,
	AnswerInput,
	Item,
	SignedConfirmation,
	TriageFields,
} from "@helm/core/items";
import type { NotificationSettings } from "@helm/core/notification-settings";
import { PREVIEW_TTL_MS, type RefPreview } from "@helm/core/ref-preview";
import type {
	RuleRecentAnswer,
	RuleReviewDecision,
	RuleReviewView,
	RuleStats,
} from "@helm/core/rule-review";
import type { SetupProposal } from "@helm/core/setup";
import type {
	SourceCatalog,
	SourceDraft,
	SourceTest,
	SourceView,
} from "@helm/core/sources";
import type { ItemNote } from "@helm/core/view";
import { createContext, type ReactNode, useContext, useState } from "react";
import type { Doc } from "../convex/api";

/** What "Bewaar" sends: the draft, for a new source or `sourceId`. */
export type SourceSaveInput = SourceDraft & {
	sourceId?: string;
	connectionId: string;
};

/** What "Test" runs: the unsaved rule, nothing is stored. */
export type SourceTestInput = Pick<
	SourceDraft,
	"section" | "filter" | "unsure" | "fields"
> & { connectionId: string };

export type Rule = Pick<
	Doc<"delegationRules">,
	| "_id"
	| "name"
	| "answerer"
	| "match"
	| "allowHighMerge"
	| "enabled"
	| "createdAt"
	| "updatedAt"
	| "disabledAt"
>;
export type RuleInput = Pick<
	Rule,
	"name" | "answerer" | "match" | "allowHighMerge"
> & { id?: Rule["_id"]; updatedAt?: number };
/**
 * "Terugdraaien" (APP-1623): the user's own choice, or `later` to send the
 * item back to Nu. A merge or release choice carries a Face ID confirmation
 * signed like an answer.
 */
export type ReverseInput = {
	answerId: string;
	itemId: string;
	/** The item's `version` as the user saw it. */
	itemVersion: number;
	note?: string;
	/** On a merge item: the head the user saw. */
	headSha?: string;
	confirmation?: SignedConfirmation;
} & (
	| { choiceIndex: number; later?: never }
	| { later: true; choiceIndex?: never }
);

/** An answer on the user's behalf from the last 24 hours (`answers.listBehalf`). */
export type BehalfEntry = {
	answer: Answer;
	item: Item;
	/** The user's own answer that reversed it, if any. */
	replacement: Answer | null;
};

export type RuleOptions = {
	agents: { clientId: string; name: string }[];
	apps: string[];
};

/**
 * The phone's one door to Helm's data. Screens read and write only through
 * `useHelmData()`; the Convex source (`convex-helm-data.ts`) in the app, the typed fake in
 * tests, is chosen in `app/(app)/_layout.tsx`.
 *
 * Read hooks return `undefined` while loading, like Convex `useQuery`.
 */
export type HelmActions = {
	saveRule(input: RuleInput, reason: string): Promise<boolean>;
	enableRule(rule: Rule, enabled: boolean, reason: string): Promise<void>;
	removeRule(id: Rule["_id"]): Promise<void>;
	/**
	 * Applies a weekly suggestion that adds Mergen (APP-1624) after Face ID,
	 * with no undo. False when Face ID was cancelled. Other choices go
	 * through `answer` by option position.
	 */
	decideRuleReview(input: {
		itemId: string;
		itemVersion: number;
		decision: RuleReviewDecision;
		reason: string;
	}): Promise<boolean>;
	/**
	 * Stores the answer; the server starts the deliveries. On a setup item
	 * (APP-1176) the first option approves and applies the change (refused
	 * with `setupStale` when it is out of date, its secrets go to
	 * `setup-secrets`), the second rejects it.
	 */
	answer(input: AnswerInput): Promise<void>;
	/** Sends a note without an answer (APP-1833); the item stays open. */
	addNote(input: { itemId: string; text: string }): Promise<void>;
	/**
	 * Reverses an answer given on the user's behalf, after the undo window.
	 * Refused with `reverseClosed`, `itemChanged`, `invalidOption`,
	 * `headMoved`, `recentSignInRequired` or `deviceSignatureInvalid`.
	 */
	reverse(input: ReverseInput): Promise<void>;
	/** Beantwoord › failed: put the question back (with a new head if there is one). */
	reopen(answerId: string): Promise<void>;
	/** Beantwoord › failed: retry the failed deliveries. */
	resend(answerId: string): Promise<void>;
	/** Triaged: write a field to the issue through the provider adapter. */
	updateTriage(
		itemId: string,
		fields: TriageFields & { app?: string },
	): Promise<void>;
	saveSettings(patch: Partial<NotificationSettings>): Promise<void>;
	registerDevice(registration: DeviceRegistration): Promise<void>;
	setLiveActivityToken(update: LiveActivityTokenUpdate): Promise<void>;
	removeDevice(installationId: string): Promise<void>;
	saveLocale(locale: Locale): Promise<void>;
	/** Routes › "Probeer met laatste antwoord": a delivery with `test: true`. */
	tryRoute(section: Route["section"]): Promise<void>;
	/**
	 * Sources (APP-1096). Failures carry a server code in `data.code`
	 * (`providerUnreachable`, `providerRevoked`, `invalidInput`, `notFound`,
	 * `actionUnavailable`); read it with `serverErrorCode`.
	 */
	saveSource(input: SourceSaveInput): Promise<string>;
	removeSource(sourceId: string): Promise<void>;
	testSource(input: SourceTestInput): Promise<SourceTest>;
	/** The pickers' catalog: teams, projects, labels, states and people. */
	sourceOptions(connectionId: string): Promise<SourceCatalog>;
	/** Pulls every source now. */
	syncNow(): Promise<void>;
	/** Removes the connection with its sources and their items. */
	removeConnection(connectionId: string): Promise<void>;
	/**
	 * The preview of a Linear issue or GitHub PR ref (APP-1944), read with the
	 * user's connection; `null` when Helm cannot read it.
	 */
	refPreview(ref: { kind: string; url: string }): Promise<RefPreview | null>;
};

export type HelmData = {
	useItems(): Item[] | undefined;
	/**
	 * Recently closed items (APP-1838): the 50 last changed, from the answered
	 * list. The detail of a prompt the terminal answered first can say so
	 * instead of "not found"; an older one is not found.
	 */
	useClosedItems(): Item[] | undefined;
	useAnswers(): Answer[] | undefined;
	/** Answers on the user's behalf from the last 24 hours, newest first. */
	useBehalf(): BehalfEntry[] | undefined;
	/**
	 * An item's current answer with its deliveries (skipped without an id):
	 * the detail of an answer Beantwoord's page no longer holds.
	 */
	useItemAnswer(itemId: string | undefined): Answer | null | undefined;
	/** The answers the user reversed on one item, oldest first. */
	useReversed(itemId: string): Answer[] | undefined;
	useSettings(): NotificationSettings | undefined;
	useDevices(): DeviceSummary[] | undefined;
	useConnections(): ConnectionsOverview | undefined;
	useRules(): Rule[] | undefined;
	/** A rule's newest answers, for its detail (V4). */
	useRuleAnswers(ruleId: string): RuleRecentAnswer[] | undefined;
	/** A rule's counts in the owner's weeks (APP-1624); null once it is gone. */
	useRuleStats(ruleId: string): RuleStats | null | undefined;
	/**
	 * One item's weekly rule suggestion (APP-1624), read by item id:
	 * `undefined` while loading, `null` when the item has none.
	 */
	useRuleReview(
		item: Pick<Item, "id" | "kind">,
	): RuleReviewView | null | undefined;
	useRuleOptions(): RuleOptions | undefined;
	useRoutes(): Route[] | undefined;
	/** Every issue source, in creation order. */
	useSources(): SourceView[] | undefined;
	/**
	 * The setup proposal of one item (APP-1176), read by item id: `undefined`
	 * while loading, `null` when the item has none.
	 */
	useSetupProposal(
		item: Pick<Item, "id" | "kind">,
	): SetupProposal | null | undefined;
	/**
	 * One item's notes without an answer (APP-1833), oldest first:
	 * `undefined` while loading.
	 */
	useItemNotes(itemId: string): ItemNote[] | undefined;
	useActions(): HelmActions;
	/** Name of the issue provider for banners ("Linear"), when one is unreachable. */
	useUnreachableProvider(): string | null;
};

const Context = createContext<HelmData | null>(null);
const CatalogContext = createContext<CatalogCache<SourceCatalog> | null>(null);
const PreviewContext = createContext<CatalogCache<RefPreview | null> | null>(
	null,
);

export function HelmDataProvider({
	source,
	children,
}: {
	source: HelmData;
	children: ReactNode;
}) {
	// One catalog cache per signed-in session: `AccessGate` mounts the app
	// per account, so a sign-out or another user drops it.
	const [catalogs] = useState(() => createCatalogCache<SourceCatalog>());
	const [previews] = useState(() =>
		createCatalogCache<RefPreview | null>({ ttlMs: PREVIEW_TTL_MS }),
	);
	return (
		<Context.Provider value={source}>
			<CatalogContext.Provider value={catalogs}>
				<PreviewContext.Provider value={previews}>
					{children}
				</PreviewContext.Provider>
			</CatalogContext.Provider>
		</Context.Provider>
	);
}

/** This session's link previews (APP-1944), keyed by link. */
export function usePreviewCache(): CatalogCache<RefPreview | null> {
	const previews = useContext(PreviewContext);
	if (!previews)
		throw new Error("usePreviewCache must be used within HelmDataProvider");
	return previews;
}

/**
 * This session's source catalogs (APP-1328): Triaged reads through it so a
 * repeat visit reuses the catalog; the source editor reads fresh instead.
 */
export function useCatalogCache(): CatalogCache<SourceCatalog> {
	const catalogs = useContext(CatalogContext);
	if (!catalogs)
		throw new Error("useCatalogCache must be used within HelmDataProvider");
	return catalogs;
}

export function useHelmData(): HelmData {
	const value = useContext(Context);
	if (!value)
		throw new Error("useHelmData must be used within HelmDataProvider");
	return value;
}

export function useSetupProposal(
	item: Pick<Item, "id" | "kind">,
): SetupProposal | null | undefined {
	return useHelmData().useSetupProposal(item);
}

export function useItemNotes(itemId: string): ItemNote[] | undefined {
	return useHelmData().useItemNotes(itemId);
}

export function useRuleReview(
	item: Pick<Item, "id" | "kind">,
): RuleReviewView | null | undefined {
	return useHelmData().useRuleReview(item);
}

export function useRuleAnswers(ruleId: string) {
	return useHelmData().useRuleAnswers(ruleId);
}

export function useRuleStats(ruleId: string) {
	return useHelmData().useRuleStats(ruleId);
}

export function useItems() {
	return useHelmData().useItems();
}

export function useItem(id: string): Item | null | undefined {
	const data = useHelmData();
	const items = data.useItems();
	const closed = data.useClosedItems();
	const open = items?.find((item) => item.id === id);
	if (open) return open;
	if (items === undefined || closed === undefined) return undefined;
	return (
		closed.find((item) => item.id === id && item.status !== "open") ?? null
	);
}

export function useAnswers() {
	return useHelmData().useAnswers();
}

/**
 * One answer by id: from Beantwoord, else one in Namens jou (an older page
 * of Beantwoord may not hold a recent one), else the current answer of
 * `itemId` when the caller knows its item (a rule's recent answers reach
 * past both lists). Its item's current answer comes with deliveries; a
 * reversed one only as Namens jou's summary.
 */
export function useAnswer(
	id: string,
	itemId?: string,
): Answer | null | undefined {
	const data = useHelmData();
	const answers = data.useAnswers();
	const behalf = data.useBehalf();
	const found = answers?.find((answer) => answer.id === id);
	const summary = found
		? undefined
		: behalf
				?.flatMap((entry) => [entry.answer, entry.replacement ?? []].flat())
				.find((answer) => answer.id === id);
	const full = data.useItemAnswer(
		found ? undefined : (summary?.itemId ?? itemId),
	);
	if (found) return found;
	if (answers === undefined || behalf === undefined) return undefined;
	if (!summary && !itemId) return null;
	if (full === undefined) return undefined;
	if (full?.id === id) return full;
	return summary ?? null;
}

export function useBehalf() {
	return useHelmData().useBehalf();
}

export function useReversed(itemId: string) {
	return useHelmData().useReversed(itemId);
}

export function useSettings() {
	return useHelmData().useSettings();
}

export function useDevices() {
	return useHelmData().useDevices();
}

export function useConnections() {
	return useHelmData().useConnections();
}

export function useRoutes() {
	return useHelmData().useRoutes();
}

export function useSources() {
	return useHelmData().useSources();
}

export function useUnreachableProvider() {
	return useHelmData().useUnreachableProvider();
}

export function useHelmActions(): HelmActions {
	return useHelmData().useActions();
}
