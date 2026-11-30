import {
	FALLBACK_LOCALE,
	resolveLocale,
	SUPPORTED_LOCALES,
} from "@helm/core/i18n";
import { createServerFn } from "@tanstack/react-start";
import { getCookie, getRequestHeader } from "@tanstack/react-start/server";

/**
 * The locale of the first paint: the `lang` cookie (an explicit choice, kept in
 * step with `profiles.locale`), then Accept-Language, then Dutch.
 *
 * Written out rather than built by the standard's factory: TanStack Start only
 * registers `createServerFn(...).handler(...)` calls it finds in app source.
 * Returns `string` because a server function needs a concrete type; it is
 * always one of SUPPORTED_LOCALES.
 */
export const getSsrLocale = createServerFn({ method: "GET" }).handler(
	(): { locale: string } => ({
		locale: resolveLocale(
			SUPPORTED_LOCALES,
			FALLBACK_LOCALE,
			getCookie("lang"),
			getRequestHeader("accept-language"),
		),
	}),
);
