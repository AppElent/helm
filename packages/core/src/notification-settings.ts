import type { SectionKey } from "./sections.ts";

/**
 * The `settings` row's notification part (data model v2): one toggle per
 * section, all off by default, plus the Live Activity and quiet hours.
 */
export const NOTIFY_KEYS = [
	"design",
	"merge",
	"release",
	"choice",
	"feedback",
	"test",
	"hands",
	"new",
	"triagedUnsure",
] as const satisfies readonly (SectionKey | "triagedUnsure")[];

export type NotifyKey = (typeof NOTIFY_KEYS)[number];

export type QuietHours = {
	enabled: boolean;
	/** "HH:MM", local time of the profile's timezone. */
	from: string;
	to: string;
};

export type NotificationSettings = {
	/** When each section was turned on; absent means off. */
	sections: Partial<Record<NotifyKey, number>>;
	liveActivity: boolean;
	quietHours: QuietHours;
	/** Sections hidden from Nu and the navigation. */
	hiddenSections: SectionKey[];
	/** "Open in T3" with the factory's runbook and repositories (APP-1960). */
	t3Factory: boolean;
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
	sections: {},
	liveActivity: false,
	quietHours: { enabled: false, from: "22:00", to: "07:30" },
	hiddenSections: [],
	t3Factory: false,
};

/** Whether anything needs the iOS notification permission. */
export function wantsPushPermission(settings: NotificationSettings): boolean {
	return Object.keys(settings.sections).length > 0 || settings.liveActivity;
}

/** The setting key that governs an item's notification. */
export function notifyKeyFor(
	section: SectionKey,
	unsure: boolean,
): NotifyKey | null {
	if (section === "triaged") return unsure ? "triagedUnsure" : null;
	return section;
}

function minutes(value: string): number | null {
	const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
	if (!match) return null;
	return Number(match[1]) * 60 + Number(match[2]);
}

/** Whether `localMinutes` (minutes after local midnight) falls in quiet hours. */
export function isQuiet(quiet: QuietHours, localMinutes: number): boolean {
	if (!quiet.enabled) return false;
	const from = minutes(quiet.from);
	const to = minutes(quiet.to);
	if (from === null || to === null || from === to) return false;
	return from < to
		? localMinutes >= from && localMinutes < to
		: localMinutes >= from || localMinutes < to;
}

/** "HH:MM" moved by `step` minutes, wrapping around midnight. */
export function shiftTime(value: string, step: number): string {
	const base = minutes(value) ?? 0;
	const next = (((base + step) % 1440) + 1440) % 1440;
	const h = String(Math.floor(next / 60)).padStart(2, "0");
	const m = String(next % 60).padStart(2, "0");
	return `${h}:${m}`;
}
