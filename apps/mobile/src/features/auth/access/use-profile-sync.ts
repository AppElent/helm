import { type Locale, savedLocaleToApply } from "@helm/core/i18n";
import { useMutation } from "convex/react";
import { getCalendars } from "expo-localization";
import { useEffect, useRef } from "react";
import { api } from "../../../convex/api";
import { deviceLocale, useI18n } from "../../../i18n";

type Profile = { locale: Locale } | null;

/**
 * Creates the profile on first sign-in (with this phone's own language and
 * time zone) and afterwards follows `profiles.locale`, the choice made on any
 * device. Only a change of the saved value moves the screen, so a choice
 * being saved here is not undone by the old value.
 */
export function useProfileSync(
	profile: Profile | undefined,
	name: string | undefined,
	/** The account deleted its Helm data (APP-1953): never create it here. */
	deleted = false,
) {
	const { locale, explicit, setLocale } = useI18n();
	const ensure = useMutation(api.profiles.ensure);
	const asked = useRef(false);
	const lastSaved = useRef<Locale | undefined>(undefined);

	useEffect(() => {
		// After a deletion only the user's own Start again creates it.
		if (profile === null && !asked.current && !deleted) {
			asked.current = true;
			const timezone = getCalendars()[0]?.timeZone ?? undefined;
			ensure({ locale: deviceLocale(), timezone, name }).catch(() => {
				asked.current = false;
			});
		}
	}, [profile, ensure, name, deleted]);

	const saved = profile?.locale;
	useEffect(() => {
		const next = savedLocaleToApply(lastSaved.current, saved);
		lastSaved.current = saved ?? lastSaved.current;
		// Following the system and already showing that language: keep "Systeem".
		if (next && (explicit || next !== locale)) setLocale(next);
	}, [saved, setLocale, explicit, locale]);
}
