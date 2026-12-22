/**
 * "Wat is er nieuw" (APP-1958): the releases from appelent.nl's feed in
 * Instellingen, and the release this build runs once after an update. Web and
 * iOS share this catalog; the feed's own text comes in both languages.
 */
const en = {
	whatsNew: {
		title: "What's new",
		hint: "Per version, from appelent.nl",
		version: "Version {version}",
		webRelease: "On the web",
		currentPhone: "this version",
		currentWeb: "on the web now",
		fixed: "Fixed",
		loading: "Loading what's new…",
		empty: "Nothing to show yet.",
		unavailable: "What's new won't load right now.",
		everything: "Everything on appelent.nl",
		noticeTitle: "New in Helm",
		allReleases: "All versions",
		gotIt: "Got it",
		done: "Done",
	},
};

const nl = {
	whatsNew: {
		title: "Wat is er nieuw",
		hint: "Per versie, van appelent.nl",
		version: "Versie {version}",
		webRelease: "Op het web",
		currentPhone: "deze versie",
		currentWeb: "nu op het web",
		fixed: "Opgelost",
		loading: "Wat er nieuw is laden…",
		empty: "Nog niets te melden.",
		unavailable: "Wat er nieuw is, laadt nu niet.",
		everything: "Alles op appelent.nl",
		noticeTitle: "Nieuw in Helm",
		allReleases: "Alle versies",
		gotIt: "Begrepen",
		done: "Klaar",
	},
} satisfies typeof en;

export const whatsNew = { en, nl };
