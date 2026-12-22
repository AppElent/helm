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
import { issueKeys } from "@helm/core/issue-refs";
import type { Item } from "@helm/core/items";
import type { SectionKey } from "@helm/core/sections";
import * as SecureStore from "expo-secure-store";
import { useCallback, useSyncExternalStore } from "react";

/**
 * The inbox filters per account and list, kept on this iPhone (APP-1943),
 * and the search per list, kept only in memory. One store, so the list, its
 * header and the tab badges read the same view. Each section page keeps
 * its own filters (APP-1976), under the section key, as on web. The filter sheet's open
 * state lives here too: the navigation bar opens it.
 */

/** A list with its own filters: Beslissen, Doen, or one section page. */
export type FilterList = InboxLane | SectionKey;

const cache = new Map<string, InboxFilters>();
const queries = new Map<string, string>();
const sheet = new Map<FilterList, boolean>();
const listeners = new Set<() => void>();
const emit = () => {
	for (const listener of listeners) listener();
};

/** Signed out: a key no account has. */
const NO_USER = "-";

const cacheKey = (user: string, list: FilterList) => `${user}|${list}`;

function read(user: string, list: FilterList): InboxFilters {
	const key = cacheKey(user, list);
	const known = cache.get(key);
	if (known) return known;
	let filters: InboxFilters;
	try {
		filters = parseFilters(
			SecureStore.getItem(filtersStorageKey(safeKey(user), list)),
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
	list: FilterList,
	filters: InboxFilters,
) {
	cache.set(cacheKey(user, list), filters);
	try {
		SecureStore.setItem(
			filtersStorageKey(safeKey(user), list),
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
	list: FilterList,
): [InboxFilters, (filters: InboxFilters) => void] {
	const user = useUser();
	const filters = useSyncExternalStore(subscribe, () => read(user, list));
	const set = useCallback(
		(next: InboxFilters) => setFilters(user, list, next),
		[user, list],
	);
	return [filters, set];
}

/** The list's search: in memory only, so the tab badge can follow it. */
export function useQuery(list: FilterList): [string, (query: string) => void] {
	const user = useUser();
	const key = cacheKey(user, list);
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

export function setFilterSheet(list: FilterList, open: boolean) {
	sheet.set(list, open);
	emit();
}

export function useFilterSheet(list: FilterList): boolean {
	return useSyncExternalStore(subscribe, () => sheet.get(list) ?? false);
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
			// Every linked issue, not only the first (APP-1993).
			...issueKeys(item.refs),
			item.question,
			item.summary,
			item.details,
		],
	};
}
