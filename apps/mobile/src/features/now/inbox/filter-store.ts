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
 * The inbox filters per list, kept on this iPhone (APP-1943). One store, so
 * the list, its header and the tab badges read the same filters. The filter
 * sheet's open state lives here too: the navigation bar opens it.
 */

const cache = new Map<InboxLane, InboxFilters>();
const sheet = new Map<InboxLane, boolean>();
const listeners = new Set<() => void>();
const emit = () => {
	for (const listener of listeners) listener();
};

function read(lane: InboxLane): InboxFilters {
	const known = cache.get(lane);
	if (known) return known;
	let filters: InboxFilters;
	try {
		filters = parseFilters(SecureStore.getItem(filtersStorageKey(lane)));
	} catch {
		filters = parseFilters(null);
	}
	cache.set(lane, filters);
	return filters;
}

export function setFilters(lane: InboxLane, filters: InboxFilters) {
	cache.set(lane, filters);
	try {
		SecureStore.setItem(filtersStorageKey(lane), serializeFilters(filters));
	} catch {
		// Not saved: the filters then last until the app restarts.
	}
	emit();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function useFilters(
	lane: InboxLane,
): [InboxFilters, (filters: InboxFilters) => void] {
	const filters = useSyncExternalStore(subscribe, () => read(lane));
	const set = useCallback(
		(next: InboxFilters) => setFilters(lane, next),
		[lane],
	);
	return [filters, set];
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
