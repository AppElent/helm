/**
 * Push notifications (APP-2016): what the server sends when an item opens,
 * shared by Convex and the iPhone app. Delivery is Expo's push service, so the
 * phone registers an Expo push token, not the raw APNs token.
 */
import {
	isQuiet,
	type NotifyKey,
	notifyKeyFor,
	type QuietHours,
} from "./notification-settings.ts";
import type { SectionKey } from "./sections.ts";

const EXPO_PUSH_TOKEN = /^Expo(nent)?PushToken\[[^\]\s]{1,200}\]$/;

/** Whether `value` is an Expo push token (`ExponentPushToken[…]`). */
export function isExpoPushToken(value: string): boolean {
	return EXPO_PUSH_TOKEN.test(value);
}

/** One sync run opening more items than this sends one summary instead. */
export const PUSH_BURST = 3;

/** An item title in a notification is cut to this many characters. */
export const PUSH_BODY_MAX = 180;

/**
 * Minutes after local midnight at `now` in `timeZone` (an IANA name). An
 * unknown or missing zone counts as Europe/Amsterdam, Helm's default.
 */
export function localMinutes(
	now: number,
	timeZone: string | undefined,
): number {
	const format = (zone: string) =>
		new Intl.DateTimeFormat("en-GB", {
			timeZone: zone,
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		}).formatToParts(new Date(now));
	let parts: Intl.DateTimeFormatPart[];
	try {
		parts = format(timeZone || "Europe/Amsterdam");
	} catch {
		parts = format("Europe/Amsterdam");
	}
	const value = (type: string) =>
		Number(parts.find((part) => part.type === type)?.value ?? 0);
	return value("hour") * 60 + value("minute");
}

/** The parts of the `settings` row that decide a notification. */
export type PushSettings = {
	/** Sections switched on (`settings.notifications`). */
	sections: readonly SectionKey[];
	/** "Twijfel in Triaged" is on. */
	unsure: boolean;
	quietHours: QuietHours;
};

/**
 * The notification key an opened item falls under, or null when its owner
 * gets no notification for it: its section (or Twijfel for an unsure Triaged
 * row) is off, or it is quiet hours where the owner lives.
 */
export function pushKeyFor(
	item: { section: SectionKey; uncertainty?: string },
	settings: PushSettings,
	now: number,
	timeZone: string | undefined,
): NotifyKey | null {
	const key = notifyKeyFor(item.section, Boolean(item.uncertainty));
	if (key === null) return null;
	const on =
		key === "triagedUnsure"
			? settings.unsure
			: settings.sections.includes(key as SectionKey);
	if (!on) return null;
	if (isQuiet(settings.quietHours, localMinutes(now, timeZone))) return null;
	return key;
}

/** An item title as a notification body: one line, at most `PUSH_BODY_MAX`. */
export function pushBody(title: string): string {
	const line = title.replace(/\s+/g, " ").trim();
	// By code point, so an emoji is never cut in half.
	const chars = Array.from(line);
	return chars.length > PUSH_BODY_MAX
		? `${chars
				.slice(0, PUSH_BODY_MAX - 1)
				.join("")
				.trimEnd()}…`
		: line;
}
