import {
	type FilterFacts,
	filtersStorageKey,
	type InboxFilters,
	NO_FILTERS,
	parseFilters,
	serializeFilters,
	sourceName,
} from "@helm/core/filters";
import type { InboxRow } from "@helm/core/inbox";
import { displayId } from "@helm/core/view";
import { useCallback, useSyncExternalStore } from "react";

/**
 * The inbox filters per list, kept in this browser (APP-1943). One store, so
 * the list and the sidebar counts read the same filters. Search text is not
 * kept: it lives in the list's own state.
 */

const cache = new Map<string, InboxFilters>();
const listeners = new Set<() => void>();

function read(list: string): InboxFilters {
	const known = cache.get(list);
	if (known) return known;
	let filters = NO_FILTERS;
	try {
		filters = parseFilters(
			globalThis.localStorage?.getItem(filtersStorageKey(list)),
		);
	} catch {
		// Storage can be missing or blocked; the filters then last this visit.
	}
	cache.set(list, filters);
	return filters;
}

export function setFilters(list: string, filters: InboxFilters) {
	cache.set(list, filters);
	try {
		globalThis.localStorage?.setItem(
			filtersStorageKey(list),
			serializeFilters(filters),
		);
	} catch {
		// See read().
	}
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function useFilters(
	list: string,
): [InboxFilters, (filters: InboxFilters) => void] {
	const filters = useSyncExternalStore(
		subscribe,
		() => read(list),
		() => NO_FILTERS,
	);
	const set = useCallback(
		(next: InboxFilters) => setFilters(list, next),
		[list],
	);
	return [filters, set];
}

/** What the filters read from a web row. */
export function rowFacts(row: InboxRow): FilterFacts {
	if (row.type === "item") {
		const { item } = row;
		return {
			section: item.section,
			blocksWork: item.blocksWork,
			estimateMinutes: item.estimateMinutes,
			createdAt: item.createdAt,
			source: sourceName(item.origin),
			app: item.app,
			text: [
				item.title,
				displayId(item),
				item.question,
				item.summary,
				item.details,
			],
		};
	}
	const { issue } = row;
	return {
		section: issue.scope,
		blocksWork: false,
		createdAt: issue.createdAt,
		source: sourceName({ type: "pull", provider: issue.provider }),
		app: issue.app,
		text: [issue.title, issue.externalId, issue.reason],
	};
}
