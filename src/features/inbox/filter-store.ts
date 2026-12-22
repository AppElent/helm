import {
	applyFilters,
	type FilterFacts,
	filtersStorageKey,
	hasFilters,
	type InboxFilters,
	NO_FILTERS,
	parseFilters,
	serializeFilters,
	sourceName,
} from "@helm/core/filters";
import type { InboxRow } from "@helm/core/inbox";
import { issueKeys } from "@helm/core/issue-refs";
import { displayId } from "@helm/core/view";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useNow } from "../../lib/format";
import type { HelmSnapshot } from "../../lib/helm";
import { useSession } from "../../lib/session";
import { useAnswerQueue } from "../answering/answer-queue";
import { type ListSource, rowsFor } from "./rows";

/**
 * The inbox filters per account and list, kept in this browser (APP-1943),
 * and the search per list, kept only in memory. One store, so the list, the
 * sidebar counts and K/J in an item read the same view.
 */

const filterCache = new Map<string, InboxFilters>();
const queries = new Map<string, string>();
const listeners = new Set<() => void>();
const emit = () => {
	for (const listener of listeners) listener();
};

/** Signed out or in a test without an account: a key no account has. */
const NO_USER = "-";

const cacheKey = (user: string, list: string) => `${user}|${list}`;

function readFilters(user: string, list: string): InboxFilters {
	const key = cacheKey(user, list);
	const known = filterCache.get(key);
	if (known) return known;
	let filters = NO_FILTERS;
	try {
		filters = parseFilters(
			globalThis.localStorage?.getItem(filtersStorageKey(user, list)),
		);
	} catch {
		// Storage can be missing or blocked; the filters then last this visit.
	}
	filterCache.set(key, filters);
	return filters;
}

export function setFilters(user: string, list: string, filters: InboxFilters) {
	filterCache.set(cacheKey(user, list), filters);
	try {
		globalThis.localStorage?.setItem(
			filtersStorageKey(user, list),
			serializeFilters(filters),
		);
	} catch {
		// See readFilters().
	}
	emit();
}

function setQuery(user: string, list: string, query: string) {
	queries.set(cacheKey(user, list), query);
	emit();
}

/** Forgets the cached filters and every search, e.g. between tests. */
export function resetFilterStore() {
	filterCache.clear();
	queries.clear();
	emit();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

function useUser(): string {
	return useSession().userId ?? NO_USER;
}

export function useFilters(
	list: string,
): [InboxFilters, (filters: InboxFilters) => void] {
	const user = useUser();
	const filters = useSyncExternalStore(
		subscribe,
		() => readFilters(user, list),
		() => NO_FILTERS,
	);
	const set = useCallback(
		(next: InboxFilters) => setFilters(user, list, next),
		[user, list],
	);
	return [filters, set];
}

/** The list's search: in memory only, shared by the list and its counts. */
export function useQuery(list: string): [string, (query: string) => void] {
	const user = useUser();
	const key = cacheKey(user, list);
	const query = useSyncExternalStore(
		subscribe,
		() => queries.get(key) ?? "",
		() => "",
	);
	const set = useCallback(
		(next: string) => setQuery(user, list, next),
		[user, list],
	);
	return [query, set];
}

export type ListView = {
	/** Every row the list could show (answers in flight left out). */
	all: InboxRow[];
	/** The rows that pass the filters and the search. */
	rows: InboxRow[];
	filters: InboxFilters;
	query: string;
	filtered: boolean;
	setFilters: (filters: InboxFilters) => void;
	setQuery: (query: string) => void;
};

/**
 * What a list shows with its filters and search applied: the list itself,
 * its sidebar count and K/J in an item use this one view. `keep` is the open
 * item: while its answer is pending it stays in the list, so the item can
 * move on to the next one. It never escapes the filters or the search.
 */
export function useListView(
	snapshot: HelmSnapshot | undefined | null,
	source: ListSource,
	keep?: string,
): ListView {
	const queue = useAnswerQueue();
	const now = useNow();
	const [filters, setFilters] = useFilters(source);
	const [query, setQuery] = useQuery(source);
	const all = useMemo(
		() =>
			snapshot
				? rowsFor(snapshot, source).filter(
						(row) => row.id === keep || !queue.isBusy(row.id),
					)
				: [],
		[snapshot, source, queue, keep],
	);
	const rows = useMemo(
		() => applyFilters(all, rowFacts, filters, query, now),
		[all, filters, query, now],
	);
	return {
		all,
		rows,
		filters,
		query,
		filtered: hasFilters(filters, query),
		setFilters,
		setQuery,
	};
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
				// Every linked issue, not only the first (APP-1993).
				...issueKeys(item.refs),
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
		// Not `reason`: it holds the issue state and provider, which iOS does
		// not search; Bron filters on the provider.
		text: [issue.title, issue.externalId],
	};
}
