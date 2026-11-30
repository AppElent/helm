import {
	FALLBACK_LOCALE,
	type Locale,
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
