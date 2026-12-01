import {
	createContext,
	type ReactNode,
	useContext,
	useState,
	useSyncExternalStore,
} from "react";
import type { HelmApi, HelmSnapshot } from "./api";
import { createFakeHelm } from "./fake";
import { demoState, emptyState, type HelmState } from "./seed";

export type { HelmApi, HelmSnapshot };

/**
 * The one data-access module of the web app. Screens read through `useHelm`
 * and act through `useHelmApi`; nothing else knows where the data lives.
 *
 * Until APP-1048 ships the Convex functions, this is the in-memory fake: a
 * development or test build starts with demo data (`?seed=empty` for a new
 * account), a production build with an empty account. Switching to Convex
 * replaces `createFakeHelm` in `HelmDataProvider` with an implementation
 * over `convex/react`.
 */
const HelmContext = createContext<HelmApi | null>(null);

function seedFromUrl(): HelmState {
	if (!import.meta.env.DEV) return emptyState();
	const seed =
		typeof location === "undefined"
			? null
			: new URLSearchParams(location.search).get("seed");
	return seed === "empty" ? emptyState() : demoState(Date.now());
}

export function HelmDataProvider({
	api,
	children,
}: {
	/** Tests pass their own fake; the app uses the default. */
	api?: HelmApi;
	children: ReactNode;
}) {
	const [value] = useState(() => api ?? createFakeHelm(seedFromUrl()));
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
