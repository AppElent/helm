/**
 * Locale helpers shared by web, Convex and mobile. Copied from the toolkit's
 * i18n standard (`docs/standards/i18n/examples/core.ts`), bound to Helm's two
 * languages.
 */
export const SUPPORTED_LOCALES = ["nl", "en"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

/** Helm is a Dutch product first: a reader with no matching language gets Dutch. */
export const FALLBACK_LOCALE: Locale = "nl";

export function isLocale<L extends string>(
	locales: readonly L[],
	value: unknown,
): value is L {
	return (locales as readonly unknown[]).includes(value);
}

/**
 * Resolve the active locale: explicit choice first, then the first
 * Accept-Language (or device) entry matching a supported locale, then the
 * fallback.
 */
export function resolveLocale<L extends string>(
	locales: readonly L[],
	fallback: L,
	explicit: string | undefined,
	acceptLanguage: string | undefined,
): L {
	if (isLocale(locales, explicit)) return explicit;
	if (acceptLanguage) {
		for (const part of acceptLanguage.split(",")) {
			const tag = part.split(";")[0]?.trim().toLowerCase();
			if (!tag) continue;
			for (const locale of locales) {
				if (tag === locale || tag.startsWith(`${locale}-`)) return locale;
			}
		}
	}
	return fallback;
}

/** Interpolate {name} placeholders. Unknown placeholders are left as-is. */
export function fmt(
	template: string,
	params: Record<string, string | number>,
): string {
	return template.replace(/\{(\w+)\}/g, (match, key: string) =>
		key in params ? String(params[key]) : match,
	);
}

/**
 * The saved language to apply on this device, or `undefined` to leave the
 * screen as it is. Only a change of the saved value moves the screen, so a
 * choice that is still being saved is not undone by the old saved value.
 */
export function savedLocaleToApply<L extends string>(
	lastSeen: L | undefined,
	saved: L | undefined,
): L | undefined {
	return saved !== undefined && saved !== lastSeen ? saved : undefined;
}

/** A count form: `one` for exactly one, `other` for the rest (nl and en). */
export type PluralForms = { one: string; other: string };

/**
 * Pick the count form for `count` and fill `{count}` and any other placeholders.
 * Dutch and English both use `one` only for exactly 1. Not `Intl.PluralRules`:
 * Hermes on the phone does not have it, so it would crash there.
 */
export function plural(
	_locale: string,
	count: number,
	forms: PluralForms,
	params: Record<string, string | number> = {},
): string {
	return fmt(count === 1 ? forms.one : forms.other, { ...params, count });
}
