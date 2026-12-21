import { fmt } from "@helm/core/i18n";
import { waitParts } from "@helm/core/inbox";
import { useEffect, useState } from "react";
import type { Locale, Messages } from "./i18n";

/**
 * Dates and waits in the reader's language (designs/helm_final.md
 * "Languages"): "29 nov 12:41" / "29 Nov 12:41", "26u" / "26h", "10d".
 */
const tag = (locale: Locale) => (locale === "nl" ? "nl-NL" : "en-GB");

export function formatTime(at: number, locale: Locale): string {
	return new Intl.DateTimeFormat(tag(locale), {
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	}).format(at);
}

export function formatDate(at: number, locale: Locale): string {
	return new Intl.DateTimeFormat(tag(locale), {
		day: "numeric",
		month: "short",
	})
		.format(at)
		.replace(".", "");
}

export function formatDateTime(at: number, locale: Locale): string {
	return `${formatDate(at, locale)} ${formatTime(at, locale)}`;
}

export function formatWait(
	createdAt: number,
	now: number,
	row: Messages["row"],
): { text: string; overdue: boolean } {
	const { value, unit, overdue } = waitParts(createdAt, now);
	return {
		text: fmt(unit === "h" ? row.waitHours : row.waitDays, { value }),
		overdue,
	};
}

/** The current time, refreshed every minute so waits stay true. */
export function useNow(intervalMs = 60_000): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const id = setInterval(() => setNow(Date.now()), intervalMs);
		return () => clearInterval(id);
	}, [intervalMs]);
	return now;
}
