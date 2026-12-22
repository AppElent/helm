import { useAuth } from "@clerk/expo";
import {
	type FilterFacts,
	filtersStorageKey,
	type InboxFilters,
	parseFilters,
	serializeFilters,
	sourceName,
} from "@helm/core/filters";
import type { InboxLane } from "@helm/core/inbox";
import type { Item } from "@helm/core/items";
import * as SecureStore from "expo-secure-store";
import { useCallback, useSyncExternalStore } from "react";

/**
 * The inbox filters per account and list, kept on this iPhone (APP-1943),
 * and the search per list, kept only in memory. One store, so the list, its
 * header and the tab badges read the same view. The filter sheet's open
 * state lives here too: the navigation bar opens it.
 */

const cache = new Map<string, InboxFilters>();
const queries = new Map<string, string>();
const sheet = new Map<InboxLane, boolean>();
const listeners = new Set<() => void>();
const emit = () => {
	for (const listener of listeners) listener();
};

/** Signed out: a key no account has. */
const NO_USER = "-";

const cacheKey = (user: string, lane: InboxLane) => `${user}|${lane}`;

function read(user: string, lane: InboxLane): InboxFilters {
	const key = cacheKey(user, lane);
	const known = cache.get(key);
	if (known) return known;
	let filters: InboxFilters;
	try {
		filters = parseFilters(
			SecureStore.getItem(filtersStorageKey(safeKey(user), lane)),
		);
	} catch {
		filters = parseFilters(null);
	}
	cache.set(key, filters);
	return filters;
}

/** SecureStore keys allow only letters, digits, ".", "-" and "_". */
const safeKey = (user: string) => user.replace(/[^\w.-]/g, "_");

export function setFilters(
	user: string,
	lane: InboxLane,
	filters: InboxFilters,
) {
	cache.set(cacheKey(user, lane), filters);
	try {
		SecureStore.setItem(
			filtersStorageKey(safeKey(user), lane),
			serializeFilters(filters),
		);
	} catch {
		// Not saved: the filters then last until the app restarts.
	}
	emit();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

function useUser(): string {
	return useAuth().userId ?? NO_USER;
}

export function useFilters(
	lane: InboxLane,
): [InboxFilters, (filters: InboxFilters) => void] {
	const user = useUser();
	const filters = useSyncExternalStore(subscribe, () => read(user, lane));
	const set = useCallback(
		(next: InboxFilters) => setFilters(user, lane, next),
		[user, lane],
	);
	return [filters, set];
}

/** The list's search: in memory only, so the tab badge can follow it. */
export function useQuery(lane: InboxLane): [string, (query: string) => void] {
	const user = useUser();
	const key = cacheKey(user, lane);
	const query = useSyncExternalStore(subscribe, () => queries.get(key) ?? "");
	const set = useCallback(
		(next: string) => {
			queries.set(key, next);
			emit();
		},
		[key],
	);
	return [query, set];
}

export function setFilterSheet(lane: InboxLane, open: boolean) {
	sheet.set(lane, open);
	emit();
}

export function useFilterSheet(lane: InboxLane): boolean {
	return useSyncExternalStore(subscribe, () => sheet.get(lane) ?? false);
}

/** What the filters read from an item. */
export function itemFacts(item: Item): FilterFacts {
	return {
		section: item.section,
		blocksWork: item.blocksWork,
		estimateMinutes: item.estimateMinutes,
		createdAt: item.createdAt,
		source: sourceName(item.origin),
		app: item.app,
		text: [
			item.title,
			item.displayId,
			item.question,
			item.summary,
			item.details,
		],
	};
}
