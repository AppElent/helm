import type { Locale } from "@helm/core/i18n";
import { useMutation } from "convex/react";
import { getCalendars } from "expo-localization";
import { useEffect, useRef } from "react";
import { api } from "../../../convex/api";
import { useI18n } from "../../../i18n";

type Profile = { locale: Locale } | null;

/**
 * Creates the profile on first sign-in (with this phone's language and time
 * zone) and afterwards follows `profiles.locale`, the choice made on any device.
 */
export function useProfileSync(
	profile: Profile | undefined,
	name: string | undefined,
) {
	const { locale, setLocale } = useI18n();
	const ensure = useMutation(api.profiles.ensure);
	const asked = useRef(false);

	useEffect(() => {
		if (profile === null && !asked.current) {
			asked.current = true;
			const timezone = getCalendars()[0]?.timeZone ?? undefined;
			ensure({ locale, timezone, name }).catch(() => {
				asked.current = false;
			});
		}
	}, [profile, ensure, locale, name]);

	useEffect(() => {
		if (profile && profile.locale !== locale) setLocale(profile.locale);
	}, [profile, locale, setLocale]);
}
