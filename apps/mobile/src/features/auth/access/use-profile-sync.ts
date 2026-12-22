import { type Locale, savedLocaleToApply } from "@helm/core/i18n";
import { useMutation } from "convex/react";
import { getCalendars } from "expo-localization";
import { useEffect, useRef, useState } from "react";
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
	userId?: string,
) {
	const { locale, explicit, setLocale } = useI18n();
	const ensure = useMutation(api.profiles.ensure);
	const asked = useRef(false);
	/** The account this phone has seen a profile for. */
	const [seen, setSeen] = useState<string | undefined>(undefined);
	const seenHere = seen !== undefined && seen === userId;
	const lastSaved = useRef<Locale | undefined>(undefined);

	useEffect(() => {
		// Once this app has seen the profile, never create it again: a
		// deletion elsewhere (APP-1953) must not be undone by this phone.
		if (profile && seen !== userId) setSeen(userId);
		if (profile === null && !asked.current && !seenHere) {
			asked.current = true;
			const timezone = getCalendars()[0]?.timeZone ?? undefined;
			ensure({ locale: deviceLocale(), timezone, name }).catch(() => {
				asked.current = false;
			});
		}
	}, [profile, ensure, name, userId, seen, seenHere]);

	const saved = profile?.locale;
	useEffect(() => {
		const next = savedLocaleToApply(lastSaved.current, saved);
		lastSaved.current = saved ?? lastSaved.current;
		// Following the system and already showing that language: keep "Systeem".
		if (next && (explicit || next !== locale)) setLocale(next);
	}, [saved, setLocale, explicit, locale]);

	/** The profile this phone saw is gone: the Helm data was deleted. */
	return { deleted: profile === null && seenHere };
}
