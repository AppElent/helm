import { type Section, TIERS, type Tier } from "./model.ts";

/**
 * Rule stats and the weekly suggestion (APP-1624, APP-1376 data model
 * "Weekly suggestion"): owner-local weeks, and the one-step proposal.
 */

const DEFAULT_ZONE = "Europe/Amsterdam";
const DAY_MS = 24 * 60 * 60 * 1000;

/** Weeks the stats and the widening look back over. */
export const STATS_WEEKS = 4;
/** Answers counted per rule before the count shows "1000+". */
export const STATS_CAP = 1000;
/** Reversal-free completed weeks before a widening. */
export const WIDEN_QUIET_WEEKS = 4;
/** Answers last week before a widening. */
export const WIDEN_MIN_ANSWERS = 5;
/** Reversals last week before a narrowing, and their share. */
export const NARROW_MIN_REVERSALS = 2;
export const NARROW_MIN_SHARE = 0.2;
/** The sections a widening adds, in order, once the tier is high (choice 4A). */
export const WIDEN_SECTIONS = ["choice", "feedback", "test", "merge"] as const;

type Parts = { year: number; month: number; day: number; weekday: number };

function partsIn(at: number, timeZone: string): Parts {
	const read = (zone: string) =>
		new Intl.DateTimeFormat("en-US", {
			timeZone: zone,
			year: "numeric",
			month: "numeric",
			day: "numeric",
			weekday: "short",
		}).formatToParts(new Date(at));
	let parts: Intl.DateTimeFormatPart[];
	try {
		parts = read(timeZone);
	} catch {
		parts = read(DEFAULT_ZONE);
	}
	const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
	return {
		year: Number(get("year")),
		month: Number(get("month")),
		day: Number(get("day")),
		weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(
			get("weekday"),
		),
	};
}

/** The zone's offset from UTC at `at`, in milliseconds. */
function offsetAt(at: number, timeZone: string): number {
	const read = (zone: string) =>
		new Intl.DateTimeFormat("en-US", {
			timeZone: zone,
			hourCycle: "h23",
			year: "numeric",
			month: "numeric",
			day: "numeric",
			hour: "numeric",
			minute: "numeric",
			second: "numeric",
		}).formatToParts(new Date(at));
	let parts: Intl.DateTimeFormatPart[];
	try {
		parts = read(timeZone);
	} catch {
		parts = read(DEFAULT_ZONE);
	}
	const n = (type: string) =>
		Number(parts.find((p) => p.type === type)?.value ?? 0);
	const local = Date.UTC(
		n("year"),
		n("month") - 1,
		n("day"),
		n("hour"),
		n("minute"),
		n("second"),
	);
	return local - Math.floor(at / 1000) * 1000;
}

/** Midnight at the start of a calendar day in the zone, as epoch ms. */
function midnight(
	year: number,
	month: number,
	day: number,
	timeZone: string,
): number {
	const guess = Date.UTC(year, month - 1, day);
	let at = guess - offsetAt(guess, timeZone);
	// Once more: the offset at the guess and at the answer differ across DST.
	at = guess - offsetAt(at, timeZone);
	return at;
}

/** ISO 8601 week label of a calendar date: "2026-W49". */
export function isoWeek(year: number, month: number, day: number): string {
	const date = new Date(Date.UTC(year, month - 1, day));
	const weekday = (date.getUTCDay() + 6) % 7;
	// The Thursday of this week decides the ISO year.
	date.setUTCDate(date.getUTCDate() - weekday + 3);
	const isoYear = date.getUTCFullYear();
	const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
	firstThursday.setUTCDate(
		firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3,
	);
	const week =
		1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * DAY_MS));
	return `${isoYear}-W${String(week).padStart(2, "0")}`;
}

/** One owner-local week: Monday 00:00 up to the next Monday 00:00. */
export type Week = { label: string; start: number; end: number };

/**
 * The owner-local weeks up to and including the one holding `now`, oldest
 * first. An unknown or missing zone counts as Europe/Amsterdam. Each week is
 * a calendar week, so one across a DST change is an hour shorter or longer.
 */
export function weeksUntil(
	now: number,
	timeZone: string | undefined,
	count: number,
): Week[] {
	const zone = timeZone || DEFAULT_ZONE;
	const today = partsIn(now, zone);
	const monday = new Date(
		Date.UTC(today.year, today.month - 1, today.day - today.weekday),
	);
	const weeks: Week[] = [];
	for (let i = count - 1; i >= 0; i--) {
		const day = (offset: number) => {
			const d = new Date(monday);
			d.setUTCDate(d.getUTCDate() + offset);
			return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()] as const;
		};
		const [y, m, d] = day(-7 * i);
		const [ny, nm, nd] = day(-7 * i + 7);
		weeks.push({
			label: isoWeek(y, m, d),
			start: midnight(y, m, d, zone),
			end: midnight(ny, nm, nd, zone),
		});
	}
	return weeks;
}

export type WeekCount = { answered: number; reversed: number };

/** The fields of a rule's `match` the proposal reads and changes. */
export type RuleMatch = {
	sections: Section[];
	maxTier: Tier;
	apps?: string[];
	askers?: string[];
};

/** What the weekly suggestion proposes; `null` is a neutral week: no item. */
export type RuleProposal =
	| { op: "widen"; match: RuleMatch }
	| {
			op: "narrow";
			match: RuleMatch;
			/** What the reversals shared, for the reason line. */
			reason: { by: "app" | "section" | "tier"; name?: string; count: number };
	  }
	| { op: "disable"; reason: { count: number } };

export type ProposalInput = {
	answerer: "agent" | "default";
	match: RuleMatch;
	/** The last completed week. */
	lastWeek: WeekCount;
	/** Completed weeks in a row, newest first, without a reversal, while the rule existed. */
	quietWeeks: number;
	/** App and section of each reversed answer of the last completed week. */
	reversals: { app?: string; section: Section }[];
};

/** The one-step change the weekly suggestion proposes (choice 4A). */
export function proposeRuleChange(input: ProposalInput): RuleProposal | null {
	const { match, lastWeek } = input;
	if (
		input.quietWeeks >= WIDEN_QUIET_WEEKS &&
		lastWeek.reversed === 0 &&
		lastWeek.answered >= WIDEN_MIN_ANSWERS
	) {
		const tier = TIERS.indexOf(match.maxTier);
		if (tier < TIERS.length - 1)
			return {
				op: "widen",
				match: { ...match, maxTier: TIERS[tier + 1] as Tier },
			};
		// A default answer never merges: the timer has no Face ID or head.
		const next = WIDEN_SECTIONS.find(
			(s) =>
				!match.sections.includes(s) &&
				(s !== "merge" || input.answerer === "agent"),
		);
		// Nothing left to widen: keeping the rule needs no question.
		if (!next) return null;
		return {
			op: "widen",
			match: { ...match, sections: [...match.sections, next] },
		};
	}
	const { reversed, answered } = lastWeek;
	if (reversed < NARROW_MIN_REVERSALS || reversed < answered * NARROW_MIN_SHARE)
		return null;
	const shared = <T>(values: T[]) =>
		values.length && values.every((v) => v === values[0])
			? values[0]
			: undefined;
	const app = shared(input.reversals.map((r) => r.app));
	if (app && match.apps && match.apps.length > 1 && match.apps.includes(app))
		return {
			op: "narrow",
			match: { ...match, apps: match.apps.filter((a) => a !== app) },
			reason: { by: "app", name: app, count: input.reversals.length },
		};
	const section = shared(input.reversals.map((r) => r.section));
	if (section && match.sections.length > 1 && match.sections.includes(section))
		return {
			op: "narrow",
			match: {
				...match,
				sections: match.sections.filter((s) => s !== section),
			},
			reason: { by: "section", name: section, count: input.reversals.length },
		};
	const tier = TIERS.indexOf(match.maxTier);
	if (tier > 0)
		return {
			op: "narrow",
			match: { ...match, maxTier: TIERS[tier - 1] as Tier },
			reason: { by: "tier", count: reversed },
		};
	return { op: "disable", reason: { count: reversed } };
}

/** Whether a change adds merge or release to a rule: it needs the confirmation. */
export function addsSensitive(before: RuleMatch, after: RuleMatch): boolean {
	return after.sections.some(
		(s) => (s === "merge" || s === "release") && !before.sections.includes(s),
	);
}

/** The catalog text `describeChange` needs (`Messages["ruleReview"]` and names). */
export type ChangeCopy = {
	upToTier: string;
	lowOnly: string;
	alsoSection: string;
	withoutSection: string;
	onlyApps: string;
	sections: Record<Section, string>;
	tiers: Record<Tier, string>;
};

function fill(template: string, values: Record<string, string>) {
	return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}

/**
 * The one changed field in words: "tot risico hoog", "ook Feedback",
 * "alleen gather", "zonder Mergen". Empty when nothing changed.
 */
export function describeChange(
	before: RuleMatch,
	after: RuleMatch,
	copy: ChangeCopy,
): string {
	if (after.maxTier !== before.maxTier)
		return after.maxTier === "low"
			? copy.lowOnly
			: fill(copy.upToTier, { tier: copy.tiers[after.maxTier] });
	const added = after.sections.find((s) => !before.sections.includes(s));
	if (added) return fill(copy.alsoSection, { section: copy.sections[added] });
	const dropped = before.sections.find((s) => !after.sections.includes(s));
	if (dropped)
		return fill(copy.withoutSection, { section: copy.sections[dropped] });
	if (after.apps && after.apps.join() !== (before.apps ?? []).join())
		return fill(copy.onlyApps, { apps: after.apps.join(", ") });
	return "";
}

/**
 * What the iPhone signs with Face ID to apply a proposal that adds Mergen
 * (`deviceRuleMessage` of this object), and what Convex checks.
 */
export function ruleReviewDeviceArgs(args: {
	itemId: string;
	itemVersion: number;
	decision: string;
}) {
	return {
		itemId: args.itemId,
		itemVersion: args.itemVersion,
		decision: args.decision,
	};
}
