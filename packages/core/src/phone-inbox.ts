import { fmt } from "./i18n.ts";
import type { Answer, DeliveryState, Item } from "./items.ts";
import { allowsOneTap, SECTION_KEYS, type SectionKey } from "./sections.ts";

/**
 * Pure inbox rules from designs/helm_final.md ("Nu", "Row anatomy",
 * "Answering flow", "Beantwoord"), shared by web and mobile.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type WaitGroupKey = "older" | "week" | "recent";

/** "Langer dan een week" (>7 d), "Deze week" (2–7 d), "Laatste 48 uur". */
export function waitGroup(createdAt: number, now: number): WaitGroupKey {
	const age = now - createdAt;
	if (age > 7 * DAY) return "older";
	if (age >= 2 * DAY) return "week";
	return "recent";
}

export type WaitLabel = { value: number; unit: "h" | "d"; overdue: boolean };

/** `{h}u` under 48 hours, otherwise `{d}d`; overdue (red) past 7 days. */
export function waitLabel(createdAt: number, now: number): WaitLabel {
	const age = Math.max(0, now - createdAt);
	if (age < 2 * DAY) {
		return { value: Math.floor(age / HOUR), unit: "h", overdue: false };
	}
	return {
		value: Math.floor(age / DAY),
		unit: "d",
		overdue: age > 7 * DAY,
	};
}

/** Nu shows every open item, except Triaged items without doubt. */
export function isInNow(item: Item): boolean {
	if (item.status !== "open") return false;
	if (item.section === "triaged") return Boolean(item.uncertainty);
	return true;
}

/** Whether the PR moved after the question was asked (G2). */
export function headMoved(item: Item): boolean {
	const asked = item.refs.find((ref) => ref.kind === "pr")?.headSha;
	const current = item.pr?.currentHeadSha;
	return Boolean(asked && current && asked !== current);
}

/** The head a merge answer pins to: the one the user saw. */
export function askedHeadSha(item: Item): string | undefined {
	return item.refs.find((ref) => ref.kind === "pr" && ref.headSha)?.headSha;
}

/** Whether an option can be chosen now (merge is off while the head moved). */
export function optionEnabled(item: Item, index: number): boolean {
	if (item.section !== "merge" || !headMoved(item)) return true;
	return !item.options[index]?.merges;
}

const SHORT_SECONDARY = 10;

export type RowAction =
	| { type: "oneTap"; primary: number; secondary?: number }
	| { type: "open" };

/** The trailing control of a row (Row anatomy, 5). */
export function rowAction(item: Item): RowAction {
	const primary = item.recommended;
	if (
		primary === undefined ||
		!item.options[primary] ||
		!allowsOneTap(item.section) ||
		headMoved(item)
	) {
		return { type: "open" };
	}
	const secondary = item.options.findIndex(
		(option, index) =>
			index !== primary && option.label.length <= SHORT_SECONDARY,
	);
	return secondary >= 0
		? { type: "oneTap", primary, secondary }
		: { type: "oneTap", primary };
}

export type NowRow =
	| { type: "item"; item: Item }
	| {
			type: "stack";
			key: string;
			section: SectionKey;
			app: string;
			items: Item[];
	  };

export type NowGroup = { key: WaitGroupKey; count: number; rows: NowRow[] };

const GROUP_ORDER: WaitGroupKey[] = ["older", "week", "recent"];

function byOldest(a: Item, b: Item): number {
	return a.createdAt - b.createdAt || a.id.localeCompare(b.id);
}

/**
 * Nu: oldest first, grouped by wait, and two or more items with the same
 * section and app in one group collapse into a stack at the oldest one's place.
 */
export function buildNow(items: Item[], now: number): NowGroup[] {
	const open = items.filter(isInNow).sort(byOldest);
	const groups: NowGroup[] = [];
	for (const key of GROUP_ORDER) {
		const members = open.filter(
			(item) => waitGroup(item.createdAt, now) === key,
		);
		if (members.length === 0) continue;
		const buckets = new Map<string, Item[]>();
		for (const item of members) {
			if (!item.app) continue;
			const bucket = `${item.section}|${item.app}`;
			buckets.set(bucket, [...(buckets.get(bucket) ?? []), item]);
		}
		const rows: NowRow[] = [];
		const placed = new Set<string>();
		for (const item of members) {
			const bucket = item.app ? `${item.section}|${item.app}` : null;
			const siblings = bucket ? buckets.get(bucket) : undefined;
			if (bucket && item.app && siblings && siblings.length >= 2) {
				if (placed.has(bucket)) continue;
				placed.add(bucket);
				rows.push({
					type: "stack",
					key: `${key}|${bucket}`,
					section: item.section,
					app: item.app,
					items: siblings,
				});
			} else {
				rows.push({ type: "item", item });
			}
		}
		groups.push({ key, count: members.length, rows });
	}
	return groups;
}

export type NowHeader = {
	count: number;
	oldest: Item | null;
	blocking: number;
};

export function nowHeader(items: Item[]): NowHeader {
	const open = items.filter(isInNow).sort(byOldest);
	return {
		count: open.length,
		oldest: open[0] ?? null,
		blocking: open.filter((item) => item.blocksWork).length,
	};
}

export type NowFilter =
	| { type: "all" }
	| { type: "blocking" }
	| { type: "section"; section: SectionKey };

export type FilterChip = { filter: NowFilter; count: number };

/** Alles · Blokkeert (when > 0) · each section with items, most first. */
export function filterChips(items: Item[]): FilterChip[] {
	const open = items.filter(isInNow);
	const chips: FilterChip[] = [{ filter: { type: "all" }, count: open.length }];
	const blocking = open.filter((item) => item.blocksWork).length;
	if (blocking > 0)
		chips.push({ filter: { type: "blocking" }, count: blocking });
	const counts = SECTION_KEYS.map((section) => ({
		section,
		count: open.filter((item) => item.section === section).length,
	}))
		.filter((entry) => entry.count > 0)
		.sort((a, b) => b.count - a.count);
	for (const { section, count } of counts) {
		chips.push({ filter: { type: "section", section }, count });
	}
	return chips;
}

export function applyFilter(items: Item[], filter: NowFilter): Item[] {
	switch (filter.type) {
		case "all":
			return items;
		case "blocking":
			return items.filter((item) => item.blocksWork);
		case "section":
			return items.filter((item) => item.section === filter.section);
	}
}

/** Hours range of a stack's subline; `stackWaitText` writes it out. */
export function stackWaitRange(items: Item[], now: number): [number, number] {
	const hours = items.map((item) =>
		Math.floor(Math.max(0, now - item.createdAt) / HOUR),
	);
	return [Math.min(...hours), Math.max(...hours)];
}

/**
 * A stack's wait as text: "4u" when every item waited as long, else "2–9u".
 * `messages` holds the two templates of the caller's catalog.
 */
export function stackWaitText(
	[min, max]: [number, number],
	messages: { stackWaitRange: string; stackWaitOne: string },
): string {
	return min === max
		? fmt(messages.stackWaitOne, { n: min })
		: fmt(messages.stackWaitRange, { min, max });
}

/**
 * The row title without a leading copy of the item's own ID, so
 * "APP-1096: Welke regel…" reads "Welke regel…"; the ID stays in the meta
 * line. A title that is only the ID stays as it is.
 */
export function rowTitle(title: string, displayId: string): string {
	if (!displayId) return title;
	const id = displayId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	// "APP-1: x", "APP-1 — x", "[APP-1] x" or "[APP-1]: x".
	const prefix = new RegExp(
		`^\\s*(?:\\[${id}\\]\\s*[:\\-–—]?|${id}\\s*[:\\-–—])\\s*`,
		"i",
	);
	const rest = title.replace(prefix, "");
	return rest.trim() ? rest : title;
}

/** Beantwoord state: Niet aangekomen if any delivery failed, Bezig while any is pending. */
export function answerState(answer: Pick<Answer, "deliveries">): DeliveryState {
	if (answer.deliveries.some((delivery) => delivery.state === "failed"))
		return "failed";
	if (answer.deliveries.some((delivery) => delivery.state === "pending"))
		return "pending";
	return "done";
}

export type DayKey =
	| { type: "today" }
	| { type: "yesterday" }
	| { type: "date"; at: number };

function startOfDay(at: number, offsetMinutes: number): number {
	const shifted = at - offsetMinutes * 60_000;
	return shifted - (((shifted % DAY) + DAY) % DAY);
}

/**
 * Beantwoord grouped by day, newest first. `offsetMinutes` is
 * `Date#getTimezoneOffset()` of the reader.
 */
export function groupAnswersByDay(
	answers: Answer[],
	now: number,
	offsetMinutes: number,
): { day: DayKey; answers: Answer[] }[] {
	const today = startOfDay(now, offsetMinutes);
	const sorted = [...answers].sort((a, b) => b.at - a.at);
	const groups: { start: number; day: DayKey; answers: Answer[] }[] = [];
	for (const answer of sorted) {
		const start = startOfDay(answer.at, offsetMinutes);
		let group = groups.find((entry) => entry.start === start);
		if (!group) {
			const day: DayKey =
				start === today
					? { type: "today" }
					: start === today - DAY
						? { type: "yesterday" }
						: { type: "date", at: answer.at };
			group = { start, day, answers: [] };
			groups.push(group);
		}
		group.answers.push(answer);
	}
	return groups.map(({ day, answers: list }) => ({ day, answers: list }));
}

/** The newest answer whose delivery failed and is not dismissed: the S5 banner. */
export function failedDeliveryBanner(
	answers: Answer[],
	dismissed: ReadonlySet<string>,
): Answer | null {
	return (
		[...answers]
			.sort((a, b) => b.at - a.at)
			.find(
				(answer) =>
					answerState(answer) === "failed" && !dismissed.has(answer.id),
			) ?? null
	);
}

/** A run of step text: plain, `**bold**`, or a `` `code` `` span. */
export type InlineSegment = { kind: "text" | "bold" | "code"; value: string };

/** Splits step text on `**bold**` and backtick code; anything else stays plain. */
export function inlineSegments(text: string): InlineSegment[] {
	const segments: InlineSegment[] = [];
	const pattern = /`([^`]+)`|\*\*([^*]+)\*\*/g;
	let last = 0;
	for (const match of text.matchAll(pattern)) {
		const start = match.index ?? 0;
		if (start > last)
			segments.push({ kind: "text", value: text.slice(last, start) });
		segments.push(
			match[1] !== undefined
				? { kind: "code", value: match[1] }
				: { kind: "bold", value: match[2] ?? "" },
		);
		last = start + match[0].length;
	}
	if (last < text.length)
		segments.push({ kind: "text", value: text.slice(last) });
	return segments;
}

/** One numbered step: readable text, its segments, and the command to copy. */
export type HandsStep = {
	/** The step without markdown markers, nothing cut out. */
	text: string;
	segments: InlineSegment[];
	/** The longest code span: the command the Copy button copies. */
	code?: string;
};

/** Numbered steps of a hands-on item: one per `1.` line of `details`. */
export function handsSteps(details: string | undefined): HandsStep[] {
	if (!details) return [];
	return details
		.split("\n")
		.map((line) => /^\s*\d+[.)]\s+(.*)$/.exec(line)?.[1]?.trim())
		.filter((line): line is string => Boolean(line))
		.map((raw) => {
			const segments = inlineSegments(raw);
			const text = segments.map((segment) => segment.value).join("");
			const code = segments
				.filter((segment) => segment.kind === "code")
				.reduce<string | undefined>(
					(longest, segment) =>
						segment.value.length > (longest?.length ?? 0)
							? segment.value
							: longest,
					undefined,
				);
			return code ? { text, segments, code } : { text, segments };
		});
}

/** Links in the design's order: issue, pr, thread, design, error. */
export function orderedRefs(item: Item): Item["refs"] {
	const order = ["issue", "pr", "thread", "design", "error"];
	return [...item.refs].sort(
		(a, b) => order.indexOf(a.kind) - order.indexOf(b.kind),
	);
}
