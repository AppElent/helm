import {
	FALLBACK_LOCALE,
	type Locale,
	SUPPORTED_LOCALES,
} from "@helm/core/i18n";
import { MESSAGES, type Messages } from "@helm/core/messages";
import { getLocales } from "expo-localization";
import * as SecureStore from "expo-secure-store";
import { createNativeI18n } from "./runtime";

export type { Locale, Messages };

const STORE_KEY = "helm.locale";

/**
 * Stored choice first, then the device languages, then Dutch. The stored value
 * mirrors `profiles.locale`, so the first frame after a restart is already in
 * the language the reader chose on any device.
 */
export const {
	config: i18nConfig,
	LocaleProvider,
	useI18n,
	useMessages,
} = createNativeI18n<Locale, Messages>({
	locales: SUPPORTED_LOCALES,
	fallback: FALLBACK_LOCALE,
	messages: MESSAGES,
	getDeviceLocales: () => getLocales(),
	readStoredLocale: () => SecureStore.getItem(STORE_KEY),
	writeStoredLocale: (locale) => SecureStore.setItem(STORE_KEY, locale),
});
