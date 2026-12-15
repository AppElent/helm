import type { Locale } from "./i18n.ts";
import { inbox } from "./messages/inbox.ts";
import { item } from "./messages/item.ts";
import { mcp } from "./messages/mcp.ts";
import { type PhoneMessages, phone } from "./messages/phone.ts";
import { settings as prefs } from "./messages/settings.ts";
import { sources } from "./messages/sources.ts";

/**
 * Every piece of UI text in Helm, web and mobile alike, in one catalog.
 * Dutch is the product language; English is a full translation. `nl`
 * satisfies the English shape, so a missing key fails typecheck.
 */
const en = {
	app: {
		name: "Helm",
		tagline: "Decisions that are waiting for you",
	},
	common: {
		loading: "Loading…",
		retry: "Try again",
		reload: "Reload",
		error: "Something went wrong. Please try again.",
	},
	nav: {
		now: "Decisions",
		actions: "Actions",
		settings: "Settings",
		answered: "History",
		primary: "Main navigation",
		menu: "Menu",
		closeMenu: "Close menu",
	},
	auth: {
		title: "Sign in to Helm",
		subtitle: "Use your AppElent account.",
		email: "Email address",
		sendCode: "Email me a code",
		codeSent: "We sent a code to {email}.",
		code: "Code",
		verify: "Sign in",
		otherEmail: "Use another email address",
		secondFactor: {
			totp: "Enter the code from your authenticator app.",
			phone_code: "We sent a second code to your phone.",
			email_code: "We sent a second code to your email address.",
		},
		stalledTitle: "Still connecting",
		stalledBody:
			"Your session is taking longer than usual to reach the server. Reload to try again.",
		notAllowedTitle: "No access yet",
		notAllowedBody:
			"Helm is invite-only for now, and this account is not on the list. Ask Eric for an invite.",
		signedInAs: "Signed in as {email}",
		signOut: "Sign out",
		errors: {
			invalidEmail: "Enter a valid email address.",
			invalidCode: "That code is not right. Check it and try again.",
			failed: "Signing in did not work. Please try again.",
			secondFactorUnsupported:
				"This account needs a second step the app cannot do yet. Sign in on the web instead.",
			socialIncomplete:
				"This account is not finished yet. Sign in on the web to complete it, then try again.",
		},
		or: "or",
		continueWithMicrosoft: "Continue with Microsoft",
	},
	now: {
		title: "Decisions",
		emptyTitle: "No decisions waiting",
		noActions: "No actions waiting",
		emptyBody:
			"When an agent needs a decision or a hand from you, it shows up here.",
	},
	settings: {
		title: "Settings",
		language: {
			title: "Language",
			hint: "Helm uses this language on all your devices.",
			saveFailed: "Your language could not be saved. Please try again.",
		},
		account: {
			title: "Account",
		},
	},
	/** Report a problem: the Settings row and Sentry's feedback form. */
	feedback: {
		report: "Report a problem",
		hint: "Elsewhere in Helm, you can also shake your iPhone.",
		message: "What went wrong?",
		description: "Describe what you did and what you expected.",
		submit: "Send report",
		cancel: "Cancel",
		add: "Add a screenshot",
		take: "Take a screenshot",
		remove: "Remove screenshot",
		error: "Your report could not be sent. Please try again.",
		success: "Thanks, your report was sent.",
		required: "(required)",
		unavailable:
			"Reporting a problem is not available here. Please try again later.",
	},
	/** The restart prompt once an over-the-air update has downloaded. */
	appUpdate: {
		title: "Update ready",
		body: "Restart Helm to use the new version.",
		restart: "Restart",
		later: "Later",
	},
	languages: {
		nl: "Nederlands",
		en: "English",
	} satisfies Record<Locale, string>,
	serverErrors: {
		signInRequired: "Sign in to continue.",
		notAllowed: "This account does not have access to Helm.",
		profileMissing: "Your profile is not set up yet. Reload the page.",
		connectedAppNoAccess: "This connected app has no access to Helm.",
		connectedAppReadOnly: "This connected app has read-only access to Helm.",
		connectedAppRefused: "Connected apps cannot do this. Use the Helm app.",
		notFound: "Not found. It may have been removed, or it is not yours.",
		invalidInput: "Some of the input is not valid.",
		dedupeKeyConflict:
			"An item with this dedupeKey already exists with other content. Use update_item, or a new key.",
		itemClosed: "This item is no longer open.",
		itemNotAnswered: "This item has no answer to undo.",
		invalidOption: "That option is not one of this item's options.",
		headMoved:
			"The pull request changed after this question. Merging stays off until the agent asks again.",
		openInHelm: "Answer this one in the Helm app.",
		recentSignInRequired:
			"Confirm it's you first: merging and releasing need a sign-in in the last 5 minutes.",
		deviceSignatureInvalid: "Face ID could not confirm this answer. Try again.",
		deviceUnknown: "This device is not registered. Sign in again on it.",
		callbackInvalid:
			"The callback needs an https URL or one of your callback connections.",
		connectionInUse:
			"A route still uses this connection. Change the route first.",
		actionUnavailable:
			"Helm cannot deliver this action yet. Callbacks and issue comments and labels work for now.",
		nameTaken: "You already have one with this name.",
		answerNotDone:
			"Only an answer that is not acknowledged yet can be acknowledged.",
		encryptionUnavailable:
			"Helm cannot store secrets right now. Try again later.",
		itemChanged:
			"This item changed while you were looking at it. Check it again and answer.",
		mergeOptionInvalid:
			"A merge item needs exactly one option with merges: true, and other items none.",
		providerUnreachable:
			"The issue tracker does not answer. Nothing was saved or changed. Try again soon.",
		providerRevoked:
			"Access to the issue tracker was revoked. Connect again; your sources stay saved.",
		t3NotConnected: "No T3 connection yet. Connect T3 in Connections.",
		setupNotAllowed:
			"A setup proposal can only add callback connections and add, change or turn off routes. OAuth connections, secrets, devices and settings stay in the Helm app.",
		setupStale:
			"Something changed after this proposal. Nothing was applied; ask the agent to propose again.",
	},
};

export type Messages = typeof en & HelmAreas;

/** Areas of the signed-in app, composed from `messages/` (one file per area). */
type HelmAreas = typeof inbox.en &
	typeof item.en &
	typeof mcp.en &
	typeof sources.en & { prefs: typeof prefs.en };

const nl = {
	app: {
		name: "Helm",
		tagline: "Beslissingen die op jou wachten",
	},
	common: {
		loading: "Laden…",
		retry: "Opnieuw proberen",
		reload: "Opnieuw laden",
		error: "Er ging iets mis. Probeer het opnieuw.",
	},
	nav: {
		now: "Beslissen",
		actions: "Doen",
		settings: "Instellingen",
		answered: "Geschiedenis",
		primary: "Hoofdnavigatie",
		menu: "Menu",
		closeMenu: "Menu sluiten",
	},
	auth: {
		title: "Inloggen bij Helm",
		subtitle: "Gebruik je AppElent-account.",
		email: "E-mailadres",
		sendCode: "Mail me een code",
		codeSent: "We hebben een code gestuurd naar {email}.",
		code: "Code",
		verify: "Inloggen",
		otherEmail: "Ander e-mailadres gebruiken",
		secondFactor: {
			totp: "Vul de code uit je authenticator-app in.",
			phone_code: "We hebben een tweede code naar je telefoon gestuurd.",
			email_code: "We hebben een tweede code naar je e-mailadres gestuurd.",
		},
		stalledTitle: "Nog aan het verbinden",
		stalledBody:
			"Je sessie doet er langer dan normaal over om de server te bereiken. Laad opnieuw om het nog eens te proberen.",
		notAllowedTitle: "Nog geen toegang",
		notAllowedBody:
			"Helm werkt voorlopig alleen op uitnodiging, en dit account staat niet op de lijst. Vraag Eric om een uitnodiging.",
		signedInAs: "Ingelogd als {email}",
		signOut: "Uitloggen",
		errors: {
			invalidEmail: "Vul een geldig e-mailadres in.",
			invalidCode:
				"Die code klopt niet. Controleer hem en probeer het opnieuw.",
			failed: "Inloggen lukte niet. Probeer het opnieuw.",
			secondFactorUnsupported:
				"Dit account heeft een tweede stap nodig die de app nog niet kan. Log in op het web.",
			socialIncomplete:
				"Dit account is nog niet af. Log in op het web om het af te maken en probeer het daarna opnieuw.",
		},
		or: "of",
		continueWithMicrosoft: "Doorgaan met Microsoft",
	},
	now: {
		title: "Beslissen",
		emptyTitle: "Geen open beslissingen",
		noActions: "Geen open acties",
		emptyBody:
			"Als een agent een beslissing of hulp van je nodig heeft, zie je dat hier.",
	},
	settings: {
		title: "Instellingen",
		language: {
			title: "Taal",
			hint: "Helm gebruikt deze taal op al je apparaten.",
			saveFailed: "Je taal kon niet worden opgeslagen. Probeer het opnieuw.",
		},
		account: {
			title: "Account",
		},
	},
	feedback: {
		report: "Probleem melden",
		hint: "Buiten Instellingen kun je ook je iPhone schudden.",
		message: "Wat ging er mis?",
		description: "Beschrijf wat je deed en wat je verwachtte.",
		submit: "Melding versturen",
		cancel: "Annuleren",
		add: "Screenshot toevoegen",
		take: "Screenshot maken",
		remove: "Screenshot verwijderen",
		error: "Je melding kon niet worden verstuurd. Probeer het opnieuw.",
		success: "Bedankt, je melding is verstuurd.",
		required: "(verplicht)",
		unavailable:
			"Een probleem melden kan hier niet. Probeer het later opnieuw.",
	},
	appUpdate: {
		title: "Update klaar",
		body: "Start Helm opnieuw om de nieuwe versie te gebruiken.",
		restart: "Opnieuw starten",
		later: "Later",
	},
	languages: {
		nl: "Nederlands",
		en: "English",
	},
	serverErrors: {
		signInRequired: "Log in om verder te gaan.",
		notAllowed: "Dit account heeft geen toegang tot Helm.",
		profileMissing:
			"Je profiel is nog niet aangemaakt. Laad de pagina opnieuw.",
		connectedAppNoAccess: "Deze gekoppelde app heeft geen toegang tot Helm.",
		connectedAppReadOnly: "Deze gekoppelde app mag Helm alleen lezen.",
		connectedAppRefused:
			"Gekoppelde apps kunnen dit niet. Gebruik de Helm-app.",
		notFound: "Niet gevonden. Het is misschien weg, of het is niet van jou.",
		invalidInput: "Een deel van de invoer klopt niet.",
		dedupeKeyConflict:
			"Er bestaat al een item met deze dedupeKey en andere inhoud. Gebruik update_item, of een nieuwe sleutel.",
		itemClosed: "Dit item staat niet meer open.",
		itemNotAnswered: "Dit item heeft geen antwoord om terug te draaien.",
		invalidOption: "Die optie hoort niet bij dit item.",
		headMoved:
			"De PR is veranderd na deze vraag. Mergen staat uit tot de agent opnieuw vraagt.",
		openInHelm: "Beantwoord dit in de Helm-app.",
		recentSignInRequired:
			"Bevestig eerst dat jij het bent: voor mergen en uitrollen moet je de laatste 5 minuten zijn ingelogd.",
		deviceSignatureInvalid:
			"Face ID kon dit antwoord niet bevestigen. Probeer het opnieuw.",
		deviceUnknown: "Dit toestel is niet geregistreerd. Log er opnieuw op in.",
		callbackInvalid:
			"De callback heeft een https-URL of een van je callbackverbindingen nodig.",
		connectionInUse:
			"Een route gebruikt deze verbinding nog. Pas eerst de route aan.",
		actionUnavailable:
			"Helm kan deze actie nog niet afleveren. Voorlopig werken callbacks en opmerkingen en labels op issues.",
		nameTaken: "Je hebt er al een met deze naam.",
		answerNotDone:
			"Alleen een antwoord dat nog niet is afgehandeld kan worden afgehandeld.",
		encryptionUnavailable:
			"Helm kan nu geen geheimen bewaren. Probeer het later opnieuw.",
		itemChanged:
			"Dit item is veranderd terwijl je keek. Bekijk het opnieuw en antwoord dan.",
		mergeOptionInvalid:
			"Een merge-item heeft precies één optie met merges: true nodig, en andere items geen.",
		providerUnreachable:
			"Het issuesysteem antwoordt niet. Er is niets bewaard of veranderd. Probeer het zo opnieuw.",
		providerRevoked:
			"Toegang tot het issuesysteem is ingetrokken. Verbind opnieuw; je bronnen blijven bewaard.",
		t3NotConnected: "Nog geen T3-verbinding. Koppel T3 bij Verbindingen.",
		setupNotAllowed:
			"Een instelvoorstel kan alleen callbackverbindingen toevoegen en routes toevoegen, wijzigen of uitzetten. OAuth-verbindingen, geheimen, toestellen en instellingen blijven in de Helm-app.",
		setupStale:
			"Er is iets veranderd na dit voorstel. Er is niets toegepast; vraag de agent opnieuw voor te stellen.",
	},
} satisfies typeof en;

export const MESSAGES: Record<Locale, Messages> = {
	en: {
		...en,
		...inbox.en,
		...item.en,
		...mcp.en,
		...sources.en,
		prefs: prefs.en,
	},
	nl: {
		...nl,
		...inbox.nl,
		...item.nl,
		...mcp.nl,
		...sources.nl,
		prefs: prefs.nl,
	},
};

/** The iPhone app's catalog: the shared areas, with the phone's areas on top. */
export type PhoneCatalog = Omit<Messages, keyof PhoneMessages> & PhoneMessages;

export const PHONE_MESSAGES: Record<Locale, PhoneCatalog> = {
	en: { ...MESSAGES.en, ...phone.en },
	nl: { ...MESSAGES.nl, ...phone.nl },
};
