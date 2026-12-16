import {
	type CatalogCache,
	createCatalogCache,
} from "@helm/core/catalog-cache";
import type {
	Connection,
	ConnectionsOverview,
	Route,
} from "@helm/core/connections";
import type {
	DeviceRegistration,
	DeviceSummary,
	LiveActivityTokenUpdate,
} from "@helm/core/devices";
import type { Locale } from "@helm/core/i18n";
import type { Answer, AnswerInput, Item, TriageFields } from "@helm/core/items";
import type { NotificationSettings } from "@helm/core/notification-settings";
import type { SetupProposal } from "@helm/core/setup";
import type {
	SourceCatalog,
	SourceDraft,
	SourceTest,
	SourceView,
} from "@helm/core/sources";
import type { ThreadStart } from "@helm/core/thread-start";
import { createContext, type ReactNode, useContext, useState } from "react";
import type { Doc } from "../convex/api";

/** What "Bewaar" sends: the draft, for a new source or `sourceId`. */
export type SourceSaveInput = SourceDraft & {
	sourceId?: string;
	connectionId: string;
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
	 * Stores the answer; the server starts the deliveries. On a setup item
	 * (APP-1176) the first option approves and applies the change (refused
	 * with `setupStale` when it is out of date, its secrets go to
	 * `setup-secrets`), the second rejects it.
	 */
	answer(input: AnswerInput): Promise<void>;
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
	 * The "T3-start" switch on a callback (APP-1209): on moves the mark here
	 * from any other callback. Undo calls it again for `replaced`, with
	 * `expect`: the `mark` of the undone save. When the T3 start has changed
	 * since, the server changes nothing (no error).
	 */
	setThreadStart(
		connectionId: string,
		on: boolean,
		expect?: string,
	): Promise<T3StartChange>;
	/** "Voorbereiden in T3": ask the T3 task for an idle thread (APP-1099). */
	/** Returns the request as the server now has it; the card waits for it. */
	prepareThread(itemId: string): Promise<ThreadStart>;
};

/** The open manual items' T3 start requests, and whether T3 is connected. */
export type ThreadStarts = {
	connected: boolean;
	starts: Record<string, ThreadStart>;
};

export type HelmData = {
	useItems(): Item[] | undefined;
	useAnswers(): Answer[] | undefined;
	useSettings(): NotificationSettings | undefined;
	useDevices(): DeviceSummary[] | undefined;
	useConnections(): ConnectionsOverview | undefined;
	useRules(): Rule[] | undefined;
	useRuleOptions(): RuleOptions | undefined;
	useRoutes(): Route[] | undefined;
	/** Every issue source, in creation order. */
	useSources(): SourceView[] | undefined;
	useThreadStarts(): ThreadStarts | undefined;
	/**
	 * The setup proposal of one item (APP-1176), read by item id: `undefined`
	 * while loading, `null` when the item has none.
	 */
	useSetupProposal(
		item: Pick<Item, "id" | "kind">,
	): SetupProposal | null | undefined;
	useActions(): HelmActions;
	/** Name of the issue provider for banners ("Linear"), when one is unreachable. */
	useUnreachableProvider(): string | null;
};

const Context = createContext<HelmData | null>(null);
const CatalogContext = createContext<CatalogCache<SourceCatalog> | null>(null);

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
	return (
		<Context.Provider value={source}>
			<CatalogContext.Provider value={catalogs}>
				{children}
			</CatalogContext.Provider>
		</Context.Provider>
	);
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

export function useItems() {
	return useHelmData().useItems();
}

export function useItem(id: string): Item | null | undefined {
	const items = useHelmData().useItems();
	if (items === undefined) return undefined;
	return items.find((item) => item.id === id) ?? null;
}

export function useAnswers() {
	return useHelmData().useAnswers();
}

export function useAnswer(id: string): Answer | null | undefined {
	const answers = useHelmData().useAnswers();
	if (answers === undefined) return undefined;
	return answers.find((answer) => answer.id === id) ?? null;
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

export function useThreadStarts() {
	return useHelmData().useThreadStarts();
}

export function useHelmActions(): HelmActions {
	return useHelmData().useActions();
}
