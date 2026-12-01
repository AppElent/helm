import type { SectionGroup, SectionKey } from "../view.ts";

/**
 * Nu, the sections, rows and states (designs/helm_final.md "Nu", "Sections",
 * "States"). Item text is the agent's and never appears here.
 */
const en = {
	sections: {
		design: "Design & data model",
		merge: "Merge",
		release: "Release",
		choice: "Decisions",
		feedback: "Feedback",
		test: "Test",
		hands: "By hand",
		new: "New",
		triaged: "Triaged",
	} satisfies Record<SectionKey, string>,
	sectionSubtitles: {
		design: "Designs and schema changes that need your approval.",
		merge:
			"PRs waiting for your yes. Helm sends your answer with the commit you saw.",
		release: "To production or the App Store.",
		choice: "Standalone decisions, with a recommendation.",
		feedback: "User feedback from Sentry.",
		test: "Only when it really has to be tested by hand.",
		hands: "What cannot be done through MCP.",
		new: "Issues the automatic triage could not place.",
		triaged:
			"The triage did this on its own. Only look where the agent is unsure.",
	} satisfies Record<SectionKey, string>,
	groups: {
		decide: "Decide",
		do: "Do",
		review: "Review",
	} satisfies Record<SectionGroup, string>,
	inbox: {
		title: "Now",
		waiting: { one: "{count} waiting on you", other: "{count} waiting on you" },
		oldest: "oldest {age}",
		blocking: { one: "{count} blocking work", other: "{count} blocking work" },
		waitGroups: {
			older: "Older than a week",
			week: "This week",
			recent: "Last 48 hours",
		},
		emptyTitle: "Nothing is waiting on you",
		emptyBody: "Updated at {time}.",
		viewTriaged: "View Triaged",
		search: "Search by ID or title",
		app: "App",
		allApps: "All apps",
		noMatches: "Nothing matches this search.",
	},
	row: {
		blocksWork: "blocks work",
		view: "View",
		minutes: "~{minutes} min",
		waitHours: "{value}h",
		waitDays: "{value}d",
		openStack: "Show the items in this stack",
		stackTitleMerge: "{count} merges in {app}",
		stackTitle: "{count} items in {section} · {app}",
		stackSummary: "advice: {label} · {min}–{max}h",
		stackSummaryNoAdvice: "{min}–{max}h",
		stackBlocking: "{count} blocking work",
		unsure: "Unsure",
		looksRight: "Looks right",
		adjust: "Adjust",
		goAhead: "Go ahead",
	},
	section: {
		waitingOnYou: "Waiting on you",
		alsoIn: "Also in {provider}, no question yet",
		earlierAnswered: {
			one: "{count} answered earlier in this section",
			other: "{count} answered earlier in this section",
		},
		empty: "Nothing in {section}.",
		viewAnswered: "View answered",
		unsureCount: "{count} unsure",
	},
	states: {
		providerDownTitle: "{provider} is not responding.",
		providerDownBody:
			"New and Triaged cannot load for a moment. Your items in Now are still here.",
		failedDeliveryTitle: "Your answer to {id} did not arrive.",
		failedDeliveryBody: "{error} The item is open again.",
		viewItem: "View item",
		hide: "Hide",
		loading: "Loading items",
	},
	providers: {
		linear: "Linear",
		github: "GitHub",
		sentry: "Sentry",
		webhook: "Webhook",
		t3: "T3 Code",
		openbot: "OpenBot",
	},
};

export type InboxMessages = typeof en;

const nl = {
	sections: {
		design: "Design & datamodel",
		merge: "Mergen",
		release: "Uitrollen",
		choice: "Keuzes",
		feedback: "Feedback",
		test: "Testen",
		hands: "Met de hand",
		new: "Nieuw",
		triaged: "Triaged",
	},
	sectionSubtitles: {
		design: "Ontwerpen en schemawijzigingen die jouw akkoord nodig hebben.",
		merge:
			"PR's die op jouw ja wachten. Helm stuurt je antwoord met de commit die je zag.",
		release: "Naar productie of de App Store.",
		choice: "Losse keuzes, met advies.",
		feedback: "Feedback van gebruikers uit Sentry.",
		test: "Alleen als het echt met de hand getest moet worden.",
		hands: "Wat niet via MCP kan.",
		new: "Issues waar de automatische triage niet uitkwam.",
		triaged: "De triage deed dit zelf. Kijk alleen waar de agent twijfelt.",
	},
	groups: {
		decide: "Beslissen",
		do: "Doen",
		review: "Bekijken",
	},
	inbox: {
		title: "Nu",
		waiting: { one: "{count} wacht op jou", other: "{count} wachten op jou" },
		oldest: "oudste {age}",
		blocking: {
			one: "{count} blokkeert werk",
			other: "{count} blokkeren werk",
		},
		waitGroups: {
			older: "Langer dan een week",
			week: "Deze week",
			recent: "Laatste 48 uur",
		},
		emptyTitle: "Niets wacht op jou",
		emptyBody: "Bijgewerkt om {time}.",
		viewTriaged: "Bekijk Triaged",
		search: "Zoek op ID of titel",
		app: "App",
		allApps: "Alle apps",
		noMatches: "Niets past bij deze zoekopdracht.",
	},
	row: {
		blocksWork: "blokkeert werk",
		view: "Bekijk",
		minutes: "~{minutes} min",
		waitHours: "{value}u",
		waitDays: "{value}d",
		openStack: "Toon de items in deze stapel",
		stackTitleMerge: "{count} merges in {app}",
		stackTitle: "{count} items in {section} · {app}",
		stackSummary: "advies: {label} · {min}–{max}u",
		stackSummaryNoAdvice: "{min}–{max}u",
		stackBlocking: "{count} blokkeert werk",
		unsure: "Twijfel",
		looksRight: "Klopt",
		adjust: "Pas aan",
		goAhead: "Ga door",
	},
	section: {
		waitingOnYou: "Wacht op jou",
		alsoIn: "Ook in {provider}, nog zonder vraag",
		earlierAnswered: {
			one: "{count} eerder beantwoord in deze sectie",
			other: "{count} eerder beantwoord in deze sectie",
		},
		empty: "Niets in {section}.",
		viewAnswered: "Bekijk beantwoord",
		unsureCount: "{count} twijfel",
	},
	states: {
		providerDownTitle: "{provider} antwoordt niet.",
		providerDownBody:
			"Nieuw en Triaged kunnen even niet laden. Je items in Nu staan er wel.",
		failedDeliveryTitle: "Je antwoord op {id} kwam niet aan.",
		failedDeliveryBody: "{error} Het item staat weer open.",
		viewItem: "Bekijk item",
		hide: "Verberg",
		loading: "Items laden",
	},
	providers: {
		linear: "Linear",
		github: "GitHub",
		sentry: "Sentry",
		webhook: "Webhook",
		t3: "T3 Code",
		openbot: "OpenBot",
	},
} satisfies InboxMessages;

export const inbox = { en, nl };
