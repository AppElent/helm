import { fmt } from "./i18n.ts";
import { writesFieldsDirectly } from "./sections.ts";
import {
	type Answer,
	type DeliveryState,
	displayId,
	type Item,
	type ItemOption,
	type PrStatus,
	prRef,
	type SectionGroup,
	type SectionKey,
	type TriageIssue,
} from "./view.ts";

/**
 * The rules of Nu, the sections and answering (designs/helm_final.md), as
 * pure functions so web and iOS behave the same. No display strings here:
 * callers resolve keys in the message catalog.
 */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const SECTION_GROUP: Record<SectionKey, SectionGroup> = {
	design: "decide",
	merge: "decide",
	release: "decide",
	choice: "decide",
	feedback: "decide",
	test: "do",
	hands: "do",
	new: "review",
	triaged: "review",
};

/** Sections whose rows open the item instead of answering in one tap. */
const NO_ONE_TAP: readonly SectionKey[] = ["design", "release", "hands"];

/** Merge and release answers need a sign-in from the last 5 minutes. */
export const RECENT_SIGN_IN_MINUTES = 5;

export function needsRecentSignIn(section: SectionKey): boolean {
	return section === "merge" || section === "release";
}

export type WaitGroup = "older" | "week" | "recent";
export const WAIT_GROUPS: readonly WaitGroup[] = ["older", "week", "recent"];

/** Over 7 days, 2 to 7 days, or the last 48 hours. */
export function waitGroup(createdAt: number, now: number): WaitGroup {
	const age = now - createdAt;
	if (age > 7 * DAY) return "older";
	if (age >= 2 * DAY) return "week";
	return "recent";
}

/** "now" under a minute, then minutes, hours under 48 hours, then days. */
export type WaitUnit = "now" | "m" | "h" | "d";

export type WaitParts = { value: number; unit: WaitUnit; overdue: boolean };

/**
 * "<1 min" under a minute, "12 min" under an hour, "26u" under 48 hours,
 * otherwise "10d"; `overdue` past a week (shown red).
 */
export function waitParts(createdAt: number, now: number): WaitParts {
	const age = Math.max(0, now - createdAt);
	const overdue = age > 7 * DAY;
	if (age < MINUTE) return { value: 0, unit: "now", overdue };
	if (age < HOUR)
		return { value: Math.floor(age / MINUTE), unit: "m", overdue };
	if (age < 2 * DAY)
		return { value: Math.floor(age / HOUR), unit: "h", overdue };
	return { value: Math.floor(age / DAY), unit: "d", overdue };
}

/** The message template for a wait unit, from a set with all four steps. */
export function waitTemplate<T>(
	unit: WaitUnit,
	messages: { waitNow: T; waitMinutes: T; waitHours: T; waitDays: T },
): T {
	if (unit === "now") return messages.waitNow;
	if (unit === "m") return messages.waitMinutes;
	if (unit === "h") return messages.waitHours;
	return messages.waitDays;
}

/** A stack's wait: the oldest item picks the unit, both ends use it. */
export type StackWait = { unit: WaitUnit; min: number; max: number };

const UNIT_MS: Record<Exclude<WaitUnit, "now">, number> = {
	m: MINUTE,
	h: HOUR,
	d: DAY,
};

/**
 * The wait range of items created at `createdAts`: "<1 min" when all are
 * under a minute, else minutes, hours or days as `waitParts` picks for the
 * oldest, with the newest floored to that same unit.
 */
export function stackWait(createdAts: number[], now: number): StackWait {
	const { unit, value: max } = waitParts(Math.min(...createdAts), now);
	if (unit === "now") return { unit, min: 0, max: 0 };
	const newest = Math.max(0, now - Math.max(...createdAts));
	return { unit, min: Math.floor(newest / UNIT_MS[unit]), max };
}

export type StackWaitMessages<T> = {
	waitNow: T;
	waitMinutes: T;
	waitHours: T;
	waitDays: T;
	stackWaitMinutes: T;
	stackWaitHours: T;
	stackWaitDays: T;
};

/**
 * A stack's wait as text: one value ("4u", "12 min") when both ends match,
 * else a range in the unit ("2–9u", "5–40 min", "3–6d").
 */
export function stackWaitText(
	{ unit, min, max }: StackWait,
	messages: StackWaitMessages<string>,
): string {
	if (unit === "now" || min === max) {
		return fmt(waitTemplate(unit, messages), { value: max, n: max });
	}
	const range =
		unit === "m"
			? messages.stackWaitMinutes
			: unit === "h"
				? messages.stackWaitHours
				: messages.stackWaitDays;
	return fmt(range, { min, max });
}

export function headMoved(item: Pick<Item, "refs">, pr?: PrStatus): boolean {
	const sha = prRef(item)?.headSha;
	return Boolean(sha && pr && pr.head !== sha);
}

/**
 * True for the option a moved head switches off (the merge itself): the one
 * the agent marked `merges`, else the recommended one for older items.
 */
export function isMergeOption(
	item: Pick<Item, "kind" | "recommended" | "options">,
	option: ItemOption,
): boolean {
	if (item.kind !== "merge") return false;
	if (item.options.some((o) => o.merges)) return option.merges === true;
	return option.id === item.recommended;
}

/**
 * The trailing buttons of a row: the recommended option filled, and a short
 * second option outlined ("Niet nu", "Probleem", "Pas aan"). `null` means the
 * row shows "Bekijk" and opens the item.
 */
export function oneTapOptions(
	item: Item,
	pr?: PrStatus,
): { primary: ItemOption; secondary?: ItemOption } | null {
	if (NO_ONE_TAP.includes(item.section)) return null;
	// A setup proposal or weekly rule suggestion opens; its change is read
	// before it is approved.
	if (item.kind === "setup" || item.kind === "ruleReview") return null;
	if (headMoved(item, pr)) return null;
	const primary = item.options.find((o) => o.id === item.recommended);
	if (!primary) return null;
	const secondary = item.options.find(
		(o) => o.id !== primary.id && o.label.length <= 9,
	);
	return secondary ? { primary, secondary } : { primary };
}

/** A row in Nu or a section list: an agent's item, or a live triage issue. */
export type InboxRow =
	| { type: "item"; id: string; item: Item }
	| { type: "issue"; id: string; issue: TriageIssue };

export function rowCreatedAt(row: InboxRow): number {
	return row.type === "item" ? row.item.createdAt : row.issue.createdAt;
}

export function rowSection(row: InboxRow): SectionKey {
	return row.type === "item" ? row.item.section : row.issue.scope;
}

export function rowApp(row: InboxRow): string | undefined {
	return row.type === "item" ? row.item.app : row.issue.app;
}

export function rowDisplayId(row: InboxRow): string {
	return row.type === "item" ? displayId(row.item) : row.issue.externalId;
}

export function rowBlocksWork(row: InboxRow): boolean {
	return row.type === "item" && row.item.blocksWork;
}

export type InboxLane = "now" | "actions";

export function inboxLane(section: SectionKey): InboxLane {
	return SECTION_GROUP[section] === "do" ? "actions" : "now";
}

/** Provider records need an explicit question before they enter Decisions. */
export function issueInNow(issue: TriageIssue): boolean {
	return issue.unsure !== undefined;
}

export type RowStack = {
	type: "stack";
	id: string;
	section: SectionKey;
	app: string;
	rows: InboxRow[];
	/** Wait range, in the unit of the oldest item; see `stackWaitText`. */
	wait: StackWait;
	/** The shared recommendation, when every item has the same one. */
	recommendedLabel?: string;
	blocking: number;
};

export type NowGroup = {
	key: WaitGroup;
	count: number;
	entries: (InboxRow | RowStack)[];
};

/**
 * Nu: oldest first, in wait groups; two or more items of the same section
 * and app in one group collapse into a stack. Empty groups are left out.
 */
export function buildNowGroups(rows: InboxRow[], now: number): NowGroup[] {
	const sorted = [...rows].sort((a, b) => rowCreatedAt(a) - rowCreatedAt(b));
	return WAIT_GROUPS.map((key) => {
		const inGroup = sorted.filter(
			(row) => waitGroup(rowCreatedAt(row), now) === key,
		);
		const bucket = new Map<string, InboxRow[]>();
		for (const row of inGroup) {
			const app = rowApp(row);
			if (row.type !== "item" || !app) continue;
			const id = `${rowSection(row)}:${app}`;
			bucket.set(id, [...(bucket.get(id) ?? []), row]);
		}
		const placed = new Set<string>();
		const entries: (InboxRow | RowStack)[] = [];
		for (const row of inGroup) {
			const app = rowApp(row);
			const stackId = `${rowSection(row)}:${app}`;
			const members =
				row.type === "item" && app ? bucket.get(stackId) : undefined;
			if (!members || members.length < 2) {
				entries.push(row);
				continue;
			}
			if (placed.has(stackId)) continue;
			placed.add(stackId);
			entries.push(makeStack(stackId, members, now));
		}
		return { key, count: inGroup.length, entries };
	}).filter((group) => group.count > 0);
}

/**
 * The rows in the order a list shows them, stacks unfolded in place: Nu's
 * wait groups for an inbox, oldest first for a section. An item's K and J
 * walk this order, so the next item is the one below it on screen.
 */
export function displayOrder(
	rows: InboxRow[],
	now: number,
	grouped: boolean,
): InboxRow[] {
	if (!grouped) {
		return [...rows].sort((a, b) => rowCreatedAt(a) - rowCreatedAt(b));
	}
	return buildNowGroups(rows, now).flatMap((group) =>
		group.entries.flatMap((entry) =>
			"type" in entry && entry.type === "stack" ? entry.rows : [entry],
		),
	);
}

function makeStack(id: string, rows: InboxRow[], now: number): RowStack {
	const items = rows.flatMap((row) => (row.type === "item" ? [row.item] : []));
	const labels = new Set(
		items.map(
			(item) => item.options.find((o) => o.id === item.recommended)?.label,
		),
	);
	const [label] = [...labels];
	return {
		type: "stack",
		id,
		section: items[0]?.section ?? "choice",
		app: items[0]?.app ?? "",
		rows,
		wait: stackWait(
			items.map((item) => item.createdAt),
			now,
		),
		recommendedLabel: labels.size === 1 && label ? label : undefined,
		blocking: items.filter((item) => item.blocksWork).length,
	};
}

/** What `answerState` reads; web and iOS answers both fit. */
export type AnswerStateInput = {
	item: { section: SectionKey };
	deliveries: readonly { state: DeliveryState }[];
	pulledViaMcpAt?: number;
};

/**
 * Beantwoord's chip, the same on web and iOS: Niet aangekomen when any
 * delivery failed, Bezig while one is pending. An answer without deliveries
 * is Verwerkt in Nieuw and Triaged, which write fields directly in the issue,
 * and elsewhere once an agent fetched it over MCP.
 */
export function answerState(answer: AnswerStateInput): DeliveryState {
	if (answer.deliveries.some((d) => d.state === "failed")) return "failed";
	if (answer.deliveries.length === 0)
		return writesFieldsDirectly(answer.item.section) || answer.pulledViaMcpAt
			? "done"
			: "pending";
	return answer.deliveries.every((d) => d.state === "done")
		? "done"
		: "pending";
}

export type DayGroup = {
	day: "today" | "yesterday" | number;
	answers: Answer[];
};

/** Beantwoord: newest first, grouped by local day. */
export function groupAnswersByDay(answers: Answer[], now: number): DayGroup[] {
	const startOf = (t: number) => {
		const d = new Date(t);
		d.setHours(0, 0, 0, 0);
		return d.getTime();
	};
	const today = startOf(now);
	const yesterday = startOf(today - 1);
	const groups = new Map<number, Answer[]>();
	for (const answer of [...answers].sort((a, b) => b.at - a.at)) {
		const day = startOf(answer.at);
		groups.set(day, [...(groups.get(day) ?? []), answer]);
	}
	return [...groups.entries()].map(([day, list]) => ({
		day: day === today ? "today" : day === yesterday ? "yesterday" : day,
		answers: list,
	}));
}
