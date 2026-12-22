import { providerName } from "./connections.ts";
import { fmt } from "./i18n.ts";
import type { InboxMessages } from "./messages/inbox.ts";
import { SECTION_KEYS, type SectionKey } from "./sections.ts";

/**
 * Inbox filters (APP-1943, designs/filters/filters_final.md): kind, blocks
 * work, estimated time, wait, source, app and free-text search, shared by web
 * and iOS. Groups combine with "and"; the values inside one group with "or".
 */

const DAY = 24 * 60 * 60 * 1000;

/** "Snel" is at most this many minutes. */
export const QUICK_MINUTES = 5;

export type BlockingFilter = "yes" | "no";
export type TimeFilter = "quick" | "long";
export type AgeFilter = "day" | "week";

export type InboxFilters = {
	sections: SectionKey[];
	blocking?: BlockingFilter;
	time?: TimeFilter;
	age?: AgeFilter;
	sources: string[];
	apps: string[];
};

export const NO_FILTERS: InboxFilters = { sections: [], sources: [], apps: [] };

/** What a filter reads from one row: an item, or a live triage issue. */
export type FilterFacts = {
	section: SectionKey;
	blocksWork: boolean;
	estimateMinutes?: number;
	createdAt: number;
	source?: string;
	app?: string;
	/** Searched case-insensitively: title, ID, question, summary, details. */
	text: (string | undefined)[];
};

/** The name a row's source shows: the agent, or the provider of a pull. */
export function sourceName(
	origin:
		| { type: "mcp"; client: string }
		| { type: "pull"; provider: string }
		| { type: string },
): string | undefined {
	if ("client" in origin && origin.type === "mcp") return origin.client;
	if ("provider" in origin && origin.type === "pull")
		return providerName(origin.provider);
	return undefined;
}

export type FilterGroup =
	| "sections"
	| "blocking"
	| "time"
	| "age"
	| "sources"
	| "apps";

function matchesGroup(
	facts: FilterFacts,
	filters: InboxFilters,
	group: FilterGroup,
	now: number,
): boolean {
	switch (group) {
		case "sections":
			return (
				filters.sections.length === 0 ||
				filters.sections.includes(facts.section)
			);
		case "blocking":
			return (
				!filters.blocking || facts.blocksWork === (filters.blocking === "yes")
			);
		case "time": {
			if (!filters.time) return true;
			const minutes = facts.estimateMinutes;
			if (minutes === undefined) return false;
			return filters.time === "quick"
				? minutes <= QUICK_MINUTES
				: minutes > QUICK_MINUTES;
		}
		case "age": {
			if (!filters.age) return true;
			return now - facts.createdAt > (filters.age === "day" ? DAY : 7 * DAY);
		}
		case "sources":
			return (
				filters.sources.length === 0 ||
				(facts.source !== undefined && filters.sources.includes(facts.source))
			);
		case "apps":
			return (
				filters.apps.length === 0 ||
				(facts.app !== undefined && filters.apps.includes(facts.app))
			);
	}
}

const GROUPS: readonly FilterGroup[] = [
	"sections",
	"blocking",
	"time",
	"age",
	"sources",
	"apps",
];

export function matchesQuery(facts: FilterFacts, query: string): boolean {
	const q = query.trim().toLowerCase();
	if (!q) return true;
	return facts.text.some((part) => part?.toLowerCase().includes(q));
}

export function matchesFilters(
	facts: FilterFacts,
	filters: InboxFilters,
	query: string,
	now: number,
	skip?: FilterGroup,
): boolean {
	return (
		matchesQuery(facts, query) &&
		GROUPS.every(
			(group) => group === skip || matchesGroup(facts, filters, group, now),
		)
	);
}

/** Keeps the rows that pass every filter and the search. */
export function applyFilters<T>(
	rows: readonly T[],
	facts: (row: T) => FilterFacts,
	filters: InboxFilters,
	query: string,
	now: number,
): T[] {
	return rows.filter((row) => matchesFilters(facts(row), filters, query, now));
}

/** How many filter values are on, for the "Filter {n}" button. */
export function activeFilterCount(filters: InboxFilters): number {
	return (
		filters.sections.length +
		filters.sources.length +
		filters.apps.length +
		(filters.blocking ? 1 : 0) +
		(filters.time ? 1 : 0) +
		(filters.age ? 1 : 0)
	);
}

export function hasFilters(filters: InboxFilters, query = ""): boolean {
	return activeFilterCount(filters) > 0 || query.trim() !== "";
}

export type FacetOption<V> = { value: V; count: number };

export type Facets = {
	sections: FacetOption<SectionKey>[];
	blocking: Record<BlockingFilter, number>;
	time: Record<TimeFilter, number>;
	age: Record<AgeFilter, number>;
	sources: FacetOption<string>[];
	apps: FacetOption<string>[];
	/**
	 * Whether Blokkeert werk and Tijd can split this list: some row blocks
	 * work or has an estimate, or a value is chosen. Pulled issues (Nieuw,
	 * Triaged) have neither, so those groups would only offer empty options.
	 */
	splits: { blocking: boolean; time: boolean };
};

/**
 * Per option, how many rows the list shows with that option on and every
 * other group as it is (the search included). Sections, sources and apps
 * list what occurs in the rows plus any chosen value, so a saved value that
 * no longer occurs stays visible with 0.
 */
export function facets(
	all: readonly FilterFacts[],
	filters: InboxFilters,
	query: string,
	now: number,
): Facets {
	// Search once per row, and each group's pool once: the counts then only
	// test one group per row.
	const searched = query.trim()
		? all.filter((facts) => matchesQuery(facts, query))
		: all;
	const pools = new Map<FilterGroup, readonly FilterFacts[]>();
	const pool = (group: FilterGroup) => {
		let rows = pools.get(group);
		if (!rows) {
			rows = searched.filter((facts) =>
				GROUPS.every(
					(other) =>
						other === group || matchesGroup(facts, filters, other, now),
				),
			);
			pools.set(group, rows);
		}
		return rows;
	};
	const count = (group: FilterGroup, patch: Partial<InboxFilters>) => {
		const next = { ...filters, ...patch };
		return pool(group).filter((facts) => matchesGroup(facts, next, group, now))
			.length;
	};
	const listed = <V extends string>(
		values: V[],
		chosen: V[],
		group: FilterGroup,
		patch: (value: V) => Partial<InboxFilters>,
	): FacetOption<V>[] =>
		[...new Set([...values, ...chosen])].map((value) => ({
			value,
			count: count(group, patch(value)),
		}));

	const sectionsHere = SECTION_KEYS.filter((section) =>
		all.some((facts) => facts.section === section),
	);
	const sources = [
		...new Set(all.flatMap((facts) => (facts.source ? [facts.source] : []))),
	].sort((a, b) => a.localeCompare(b));
	const apps = [
		...new Set(all.flatMap((facts) => (facts.app ? [facts.app] : []))),
	].sort((a, b) => a.localeCompare(b));

	return {
		sections: listed(sectionsHere, filters.sections, "sections", (s) => ({
			sections: [s],
		})).sort(
			(a, b) => SECTION_KEYS.indexOf(a.value) - SECTION_KEYS.indexOf(b.value),
		),
		blocking: {
			yes: count("blocking", { blocking: "yes" }),
			no: count("blocking", { blocking: "no" }),
		},
		time: {
			quick: count("time", { time: "quick" }),
			long: count("time", { time: "long" }),
		},
		age: {
			day: count("age", { age: "day" }),
			week: count("age", { age: "week" }),
		},
		sources: listed(sources, filters.sources, "sources", (s) => ({
			sources: [s],
		})),
		apps: listed(apps, filters.apps, "apps", (a) => ({ apps: [a] })),
		splits: {
			blocking:
				filters.blocking !== undefined || all.some((facts) => facts.blocksWork),
			time:
				filters.time !== undefined ||
				all.some((facts) => facts.estimateMinutes !== undefined),
		},
	};
}

/** Adds the value when it is off, removes it when it is on. */
export function toggle<V>(values: readonly V[], value: V): V[] {
	return values.includes(value)
		? values.filter((v) => v !== value)
		: [...values, value];
}

/** One removable chip per active value, in the order of the groups. */
export type ActiveChip =
	| { group: "sections"; value: SectionKey }
	| { group: "blocking"; value: BlockingFilter }
	| { group: "time"; value: TimeFilter }
	| { group: "age"; value: AgeFilter }
	| { group: "sources"; value: string }
	| { group: "apps"; value: string };

export function activeChips(filters: InboxFilters): ActiveChip[] {
	return [
		...filters.sections.map((value) => ({ group: "sections", value }) as const),
		...(filters.blocking
			? [{ group: "blocking", value: filters.blocking } as const]
			: []),
		...(filters.time ? [{ group: "time", value: filters.time } as const] : []),
		...(filters.age ? [{ group: "age", value: filters.age } as const] : []),
		...filters.sources.map((value) => ({ group: "sources", value }) as const),
		...filters.apps.map((value) => ({ group: "apps", value }) as const),
	];
}

export function removeChip(
	filters: InboxFilters,
	chip: ActiveChip,
): InboxFilters {
	switch (chip.group) {
		case "sections":
			return {
				...filters,
				sections: filters.sections.filter((v) => v !== chip.value),
			};
		case "sources":
			return {
				...filters,
				sources: filters.sources.filter((v) => v !== chip.value),
			};
		case "apps":
			return { ...filters, apps: filters.apps.filter((v) => v !== chip.value) };
		default: {
			const { [chip.group]: _removed, ...rest } = filters;
			return { ...rest, sections: filters.sections } as InboxFilters;
		}
	}
}

/**
 * Storage key per account, list and device: Beslissen, Doen and each section
 * page keep their own filters, and another account on the same device never
 * sees them (agent and app names can be private).
 */
export function filtersStorageKey(user: string, list: string): string {
	return `helm.filters.v1.${user}.${list}`;
}

/**
 * At most this many sources or apps are kept. The values come from the inbox
 * itself, so the limit only guards against a corrupt saved value.
 */
export const MAX_VALUES = 1000;

const strings = (value: unknown, max: number): string[] =>
	Array.isArray(value)
		? [
				...new Set(
					value.filter(
						(v): v is string =>
							typeof v === "string" && v.length > 0 && v.length <= 200,
					),
				),
			].slice(0, max)
		: [];

/** Reads saved filters; anything unknown or malformed is dropped. */
export function parseFilters(raw: string | null | undefined): InboxFilters {
	if (!raw) return NO_FILTERS;
	let data: unknown;
	try {
		data = JSON.parse(raw);
	} catch {
		return NO_FILTERS;
	}
	if (!data || typeof data !== "object") return NO_FILTERS;
	const record = data as Record<string, unknown>;
	const pick = <V extends string>(value: unknown, allowed: readonly V[]) =>
		allowed.includes(value as V) ? (value as V) : undefined;
	const filters: InboxFilters = {
		sections: strings(record.sections, SECTION_KEYS.length).filter(
			(s): s is SectionKey => (SECTION_KEYS as readonly string[]).includes(s),
		),
		sources: strings(record.sources, MAX_VALUES),
		apps: strings(record.apps, MAX_VALUES),
	};
	const blocking = pick(record.blocking, ["yes", "no"] as const);
	const time = pick(record.time, ["quick", "long"] as const);
	const age = pick(record.age, ["day", "week"] as const);
	if (blocking) filters.blocking = blocking;
	if (time) filters.time = time;
	if (age) filters.age = age;
	return filters;
}

export function serializeFilters(filters: InboxFilters): string {
	return JSON.stringify(filters);
}

/** A chip's text, the same on web and iOS. */
export function chipLabel(
	chip: ActiveChip,
	messages: Pick<InboxMessages, "sections" | "inboxFilters">,
): string {
	const f = messages.inboxFilters;
	switch (chip.group) {
		case "sections":
			return messages.sections[chip.value];
		case "blocking":
			return f.blockingChip[chip.value];
		case "time":
			return f.timeChip[chip.value];
		case "age":
			return f.ageChip[chip.value];
		case "sources":
			return fmt(f.sourceChip, { name: chip.value });
		case "apps":
			return fmt(f.appChip, { name: chip.value });
	}
}
