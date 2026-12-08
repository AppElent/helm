import type { SetupProposal } from "@helm/core/setup";
import type { Item } from "@helm/core/view";
import { useConvex } from "convex/react";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useState,
	useSyncExternalStore,
} from "react";
import { isE2E } from "../env";
import type { HelmApi, HelmSnapshot } from "./api";
import { createConvexHelm } from "./convex";
import { createFakeHelm } from "./fake";
import { demoState, emptyState, type HelmState, sourceScenario } from "./seed";

export type { HelmApi, HelmSnapshot };

/**
 * The one data-access module of the web app. Screens read through `useHelm`
 * and act through `useHelmApi`; nothing else knows where the data lives.
 *
 * The app runs on Convex (`convex.ts`). The in-memory fake serves only the
 * Playwright build (`--mode e2e`, demo data; `?seed=empty` for a new
 * account) and unit tests, which pass their own `api`.
 */
const HelmContext = createContext<HelmApi | null>(null);

function seedFromUrl(): HelmState {
	const params =
		typeof location === "undefined"
			? new URLSearchParams()
			: new URLSearchParams(location.search);
	const seed = params.get("seed");
	const now = Date.now();
	const state =
		seed === "empty"
			? emptyState()
			: ((seed ? sourceScenario(seed, now) : undefined) ?? demoState(now));
	// `?t3=none`: no T3 start connection, for the card's state 7 (APP-1099).
	return params.get("t3") === "none" ? { ...state, t3Connected: false } : state;
}

export function HelmDataProvider({
	api,
	children,
}: {
	/** Tests pass their own fake; the app uses the default. */
	api?: HelmApi;
	children: ReactNode;
}) {
	if (api)
		return <HelmContext.Provider value={api}>{children}</HelmContext.Provider>;
	return isE2E ? (
		<FakeData>{children}</FakeData>
	) : (
		<ConvexData>{children}</ConvexData>
	);
}

function FakeData({ children }: { children: ReactNode }) {
	const [value] = useState(() => createFakeHelm(seedFromUrl()));
	return <HelmContext.Provider value={value}>{children}</HelmContext.Provider>;
}

function ConvexData({ children }: { children: ReactNode }) {
	const client = useConvex();
	const [value] = useState(() => createConvexHelm(client));
	return <HelmContext.Provider value={value}>{children}</HelmContext.Provider>;
}

export function useHelmApi(): HelmApi {
	const api = useContext(HelmContext);
	if (!api) throw new Error("useHelmApi must be used inside HelmDataProvider");
	return api;
}

/** The signed-in user's Helm data; `undefined` while it first loads. */
export function useHelm(): HelmSnapshot | undefined {
	const api = useHelmApi();
	return useSyncExternalStore(api.subscribe, api.getSnapshot, () => undefined);
}

/**
 * The setup proposal of one item (APP-1176), read by item id: `undefined`
 * while it loads, `null` when the item is not a setup item or has none.
 */
export function useSetupProposal(
	item: Pick<Item, "id" | "kind">,
): SetupProposal | null | undefined {
	const api = useHelmApi();
	const itemId = item.kind === "setup" ? item.id : undefined;
	const subscribe = useCallback(
		(listener: () => void) =>
			itemId ? api.watchSetup(itemId, listener) : () => undefined,
		[api, itemId],
	);
	return useSyncExternalStore(
		subscribe,
		() => (itemId ? api.getSetup(itemId) : null),
		() => undefined,
	);
}
