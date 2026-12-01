import { fmt, type Locale, plural } from "@helm/core/i18n";
import { MESSAGES } from "@helm/core/messages";
import { waitLabel } from "@helm/core/model";

export type ViewText = ReturnType<typeof viewText>;

/**
 * Copy in the user's Helm language (`profiles.locale`, sent with every
 * result), not the host's: the card reads like the app.
 */
export function viewText(locale: Locale) {
	const m = MESSAGES[locale];
	return {
		locale,
		m,
		v: m.mcpViews,
		fmt,
		plural: (
			count: number,
			forms: { one: string; other: string },
			params: Record<string, string | number> = {},
		) => plural(locale, count, forms, params),
		wait: (since: number, now: number) => waitLabel(since, now, locale),
		time: (at: number) =>
			new Intl.DateTimeFormat(locale, {
				hour: "2-digit",
				minute: "2-digit",
			}).format(new Date(at)),
	};
}
