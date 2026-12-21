import {
	FALLBACK_LOCALE,
	type Locale,
	resolveLocale,
	SUPPORTED_LOCALES,
} from "@helm/core/i18n";
import { MESSAGES, type Messages } from "@helm/core/messages";
import { createI18n } from "./runtime";

export type { Locale, Messages };

export const {
	config: i18nConfig,
	LocaleProvider,
	useI18n,
	useMessages,
	readClientLocale,
} = createI18n<Locale, Messages>({
	locales: SUPPORTED_LOCALES,
	fallback: FALLBACK_LOCALE,
	messages: MESSAGES,
});

/**
 * The browser's own language, ignoring the language cookie. A new profile
 * starts from it, so a choice made by the previous account in this browser
 * does not carry over to the next one.
 */
export function browserLocale(): Locale {
	return resolveLocale(
		SUPPORTED_LOCALES,
		FALLBACK_LOCALE,
		undefined,
		navigator.languages.join(","),
	);
}
