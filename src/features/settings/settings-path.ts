import { SETTINGS_TABS, type SettingsTab } from "./Settings";

/**
 * Path names under `/instellingen/` that point at a settings tab. The installed
 * iOS app opens `/instellingen/verbindingen` and `/instellingen/routes`
 * (APP-1093); the tab ids themselves work too.
 */
const TAB_BY_SLUG: Record<string, SettingsTab> = {
	meldingen: "notifications",
	verbindingen: "connections",
	"namens-jou": "delegation",
	secties: "sections",
	account: "account",
	"wat-is-er-nieuw": "whats-new",
};

/** The settings tab a `/instellingen/<slug>` link means, or none. */
export function settingsTabFromSlug(slug: string): SettingsTab | undefined {
	const key = slug.toLowerCase();
	if (SETTINGS_TABS.includes(key as SettingsTab)) return key as SettingsTab;
	return TAB_BY_SLUG[key];
}
