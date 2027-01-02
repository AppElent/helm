import type { Locale } from "./i18n.ts";
import { account } from "./messages/account.ts";
import { inbox } from "./messages/inbox.ts";
import { item } from "./messages/item.ts";
import { mcp } from "./messages/mcp.ts";
import { type PhoneMessages, phone } from "./messages/phone.ts";
import { settings as prefs } from "./messages/settings.ts";
import { sources } from "./messages/sources.ts";
import { testData } from "./messages/test-data.ts";
import { whatsNew } from "./messages/whats-new.ts";

/**
 * Every piece of UI text in Helm, web and mobile alike, in one catalog.
 * Dutch is the product language; English is a full translation. `nl`
 * satisfies the English shape, so a missing key fails typecheck.
 */
const en = {
	delegationWeb: {
		title: "On your behalf",
		intro:
			"Who may answer for you, and which items. Without a rule, only you answer.",
		defaults: "Recommendation after a wait",
		agentsFoot: "An agent never answers a question it asked itself.",
		upToTier: "up to {tier}",
		lowOnly: "low only",
		offSince: "Off since {date}",
		since: "since {date}",
		emptyTitle: "No rules yet",
		emptyBody:
			"Without a rule, only you answer. A rule lets an agent, or the recommendation after a wait, answer items you choose.",
		emptyAction: "Create rule",
		newTitle: "New rule",
		who: "Who answers",
		anAgent: "An agent",
		agentFoot:
			"Only agents with their own MCP connection. An agent never answers a question it asked itself.",
		sections: "Sections",
		tier: "Up to risk",
		noTier: "An item without a risk counts as high.",
		apps: "Apps",
		askers: "Questions from",
		anyAgent: "Any agent",
		all: "All",
		highMerge: "Also high-risk merges",
		lockFootWeb:
			"You save a rule with Merge or Release after signing in again (last 5 minutes).",
		name: "Name",
		save: "Save",
		edit: "Edit rule",
		delete: "Delete rule",
		deleteFoot: 'Deleting keeps the answers; they then show "rule deleted".',
		ruleDeleted: "rule deleted",
		mark: "on your behalf",
		markAgent: "on your behalf · {agent}",
		reason: "Reason: {reason}",
		agent: "Agent",
		rule: "Rule",
		whoColumn: "Who",
		items: "Items",
		on: "On",
		chooseAgent: "Choose an agent",
		wait: "Wait in minutes (30–10,080)",
		waitLabel: "Recommendation after {n} min",
		confirm:
			"This rule includes {sections}. It will be saved as soon as you confirm.",
		confirmEnable: "Once you confirm, “{name}” will turn on immediately.",
		deleteTitle: "Delete “{name}”?",
		discard: "Discard changes",
		discardTitle: "Discard changes?",
		ruleName: "rule {name}",
		chosen: "{agent} chose {answer} on your behalf",
		editTitle: "Edit rule",
		selectApps: "Choose apps",
		selectAskers: "Choose agents",
		noAgents: "No agent has posted a question yet.",
		savePending: "Saving…",
	},
	delegationMobile: {
		title: "On your behalf",
		intro:
			"Who may answer for you, and which items. Without a rule, only you answer.",
		agents: "Agents",
		defaults: "Recommendation after a wait",
		add: "Add rule",
		agentsFoot: "An agent never answers a question it asked itself.",
		defaultsFoot:
			"Only for items whose agent asked for a default answer, and that have a recommendation.",
		enabledCount: "{n} on",
		agentAnswers: "{agent} answers",
		defaultAnswers: "The recommendation after {wait}",
		upToTier: "up to {tier}",
		lowOnly: "low only",
		allApps: "all apps",
		emptyTitle: "No rules yet",
		emptyBody:
			"Without a rule, only you answer. A rule lets an agent, or the recommendation after a wait, answer items you choose.",
		emptyAction: "Create rule",
		newTitle: "New rule",
		who: "Who answers",
		anAgent: "An agent",
		agentFoot:
			"Only agents with their own MCP connection. An agent never answers a question it asked itself.",
		sections: "Sections",
		sectionsCount: "{n} chosen",
		tier: "Up to risk",
		noTier: "An item without a risk counts as high.",
		apps: "Apps",
		askers: "Questions from",
		anyAgent: "Any agent",
		all: "All",
		highMerge: "Also high-risk merges",
		lockFoot: "You save a rule with Merge or Release with Face ID.",
		name: "Name",
		save: "Save",
		lastAnswers: "Recent answers",
		edit: "Edit rule",
		delete: "Delete rule",
		deleteFoot: 'Deleting keeps the answers. They then show "rule deleted".',
		ruleDeleted: "rule deleted",
		mark: "on your behalf",
		markAgent: "on your behalf · {agent}",
		byAgent: "{agent} chose {answer} on your behalf",
		meta: "{when} · rule {rule}",
		reason: "Reason: {reason}",
		low: "Low",
		med: "Medium",
		high: "High",
		cancel: "Cancel",
		discard: "Discard changes?",
		confirmRule: "Confirm the rule “{name}”.",
		minutes: "{n} min",
		waitLabel: "Wait in minutes",
		waitBounds: "Choose 30 to 10,080 minutes.",
		noAgent:
			"No connected agents yet. Have an agent post a question via MCP first.",
		sensitive: "Confirm with Face ID on a registered device.",
		enable: "Enable “{name}”",
		highHint: "Also choose High under Up to risk to allow high-risk merges.",
		since: "since {date}",
		offSince: "Off since {date}",
	},
	/** Answers on your behalf: reversal and default answers (APP-1623), web and iOS. */
	behalf: {
		row: "{n} answered on your behalf",
		last: "Latest: {what} by {agent}, {time}",
		view: "View",
		filter: "On your behalf",
		all: "All",
		listIntro:
			"Answered by an agent or by the recommendation. Tap to reverse; you can until 24 hours after the answer.",
		listFoot: "After 24 hours they are only in Answered, with the mark.",
		reversedGroup: "Reversed",
		timeLeft: "{time} left",
		auto: "auto {time}",
		markDefault: "recommendation after {wait}",
		byAgent: "{agent} chose {answer} on your behalf",
		byDefault: "Helm chose the recommendation {answer} on your behalf",
		meta: "{when} · rule {rule}",
		afterWait: "{when}, after {wait} without an answer · rule {rule}",
		commit: "commit {sha}",
		reason: "Reason: {reason}",
		until: "Possible until {when}",
		passed: "Reversing was possible until {when}.",
		reverse: "Reverse",
		reversedChip: "reversed",
		reverseIntro:
			"Choose your own answer. {agent} gets it as a new answer, with your note.",
		chosenBy: "chosen by {agent}",
		choose: "Choose",
		decideLater: "Decide later",
		laterHint: "The item returns to Now.",
		laterNoNote: "Your note is not sent with it.",
		note: "Note for the agent (optional)",
		acted:
			"The agent already acted: {ack} at {time}. Reversing does not undo that; the agent gets your answer to act on.",
		undoTitle: "Reversed · {answer}",
		undoLaterTitle: "Back to Now · {title}",
		undoBody: "Goes to {agent} in 5 s",
		undoLaterBody: "In 5 s · {agent} gets no new answer",
		undo: "Undo",
		yourAnswer: "Your answer",
		theAgent: "the agent",
		helm: "Helm",
		offline: "You are offline. Reversing works again once you are back online.",
		reverseCancelled:
			"Reversal of {name} not sent: you chose something else within 5 s. The answer on your behalf stays.",
		reverseLeft:
			"Reversal of {name} not sent: you left the app within 5 s. The answer on your behalf stays.",
		defaultRunning:
			"Helm picks “{answer}” at {time} unless you answer first (in {left}). Rule: {rule}.",
		defaultAuto: "Recommendation · automatic at {time}",
		defaultIgnored:
			"The agent asked for a default answer after {wait}. No rule of yours allows it, so Helm waits for you.",
		createRule: "Create rule",
		a11yMark:
			"Answered on your behalf by {agent}, {answer}, you can reverse until {when}.",
		a11yMarkFinal: "Answered on your behalf by {agent}, {answer}.",
		ackDone: "marked it done",
		youChose: "you: {answer}",
		backInNow: "back in Now",
		metaNoRule: "{when} · rule deleted",
		afterWaitNoRule: "{when}, after {wait} without an answer · rule deleted",
	},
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
		signedInAs: "Signed in as {email}",
		signOut: "Sign out",
		signOutOffline: {
			title: "Helm cannot be reached",
			body: "Signed out now, this iPhone may keep showing this account's notifications until someone signs in on it again.",
			anyway: "Sign out anyway",
			cancel: "Cancel",
		},
		errors: {
			invalidEmail: "Enter a valid email address.",
			invalidCode: "That code is not right. Check it and try again.",
			failed: "Signing in did not work. Please try again.",
			secondFactorUnsupported:
				"This account needs a second step the app cannot do yet. Sign in on the web instead.",
			socialIncomplete:
				"This account is not finished yet. Sign in on the web to complete it, then try again.",
			passwordTooShort: "Use at least 8 characters.",
			passwordPwned:
				"This password showed up in a data breach. Choose another one.",
			signUpFailed: "Creating your account did not work. Please try again.",
			passwordRejected:
				"This password is not accepted. Choose a different one.",
			passwordTooLong: "This password is too long. Choose a shorter one.",
			signUpIncomplete:
				"Your account still needs a detail the app cannot ask for. Finish it on the web, then sign in here.",
		},
		/** An email without an AppElent account yet (APP-2172). */
		newAccount: {
			subtitle:
				"There is no AppElent account for {email} yet. Choose a password to create one.",
			password: "Password",
			create: "Create account",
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
	/**
	 * Report a problem or suggest an improvement (APP-1834): the Melden
	 * entry, the Settings row, the item menu and Sentry's feedback form.
	 */
	feedback: {
		entry: "Report",
		row: "Report a problem or idea",
		choose: "What would you like to report?",
		problem: "Problem",
		problemHint: "Something is broken or not right.",
		improvement: "Improvement",
		improvementHint: "An idea to make Helm better.",
		more: "More",
		report: "Report a problem",
		hint: "You can also report from the ••• menu on an item, or by shaking your iPhone.",
		message: "What went wrong?",
		description: "Describe what you did and what you expected.",
		suggest: "Suggest an improvement",
		improvementMessage: "What could be better?",
		improvementDescription: "Describe what you would like and why.",
		submit: "Send report",
		cancel: "Cancel",
		add: "Add a screenshot",
		take: "Take a screenshot",
		remove: "Remove screenshot",
		/** Sentry's screenshot editor: its tools and its confirm button. */
		highlight: "Highlight",
		hide: "Hide",
		removeHighlight: "Remove",
		confirm: "Confirm",
		error: "Your report could not be sent. Please try again.",
		empty: "Write what you want to report first.",
		timeout: "Helm could not confirm that your report was sent.",
		forbidden: "Your report was refused. Please try again later.",
		success: "Thanks, your report was sent.",
		required: "(required)",
		unavailable: "Reporting is not available here. Please try again later.",
	},
	/** The restart prompt once an over-the-air update has downloaded. */
	appUpdate: {
		title: "Update ready",
		body: "Restart Helm to use the new version.",
		restart: "Restart",
		later: "Later",
	},
	/** A notification when an item opens (APP-2016); the body is the item's title. */
	push: {
		unsure: "Unsure in Triaged",
		summary: "{n} new items are waiting for you",
	},
	languages: {
		nl: "Nederlands",
		en: "English",
	} satisfies Record<Locale, string>,
	serverErrors: {
		signInRequired: "Sign in to continue.",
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
		delegateNotAllowed: "No enabled rule lets this agent answer this question.",
		delegateOwnItem: "An agent cannot answer its own question.",
		reverseClosed:
			"This answer can no longer be reversed: it is older than 24 hours, already reversed, or not given on your behalf.",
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
		providerRateLimited:
			"The issue tracker asks you to wait. Nothing was saved or changed. Try again later.",
		providerRevoked:
			"Access to the issue tracker was revoked. Connect again; your sources stay saved.",
		t3NotConnected: "No T3 connection yet. Connect T3 in Connections.",
		setupNotAllowed:
			"A setup proposal can only add callback connections and add, change or turn off routes. OAuth connections, secrets, devices and settings stay in the Helm app.",
		setupStale:
			"Something changed after this proposal. Nothing was applied; ask the agent to propose again.",
		promptNotAllowed:
			"Only the Helm plugin for Claude Code posts plan and permission prompts, through post_prompt. Nobody changes them after.",
		noteRequired:
			"Write a note first: Claude reads it as what to change or as your question.",
		accountChanged:
			"Another account is signed in now. Nothing more was deleted; check which account you use and try again.",
		accountDeleted:
			"This account deleted its Helm data. Nothing is saved until you choose Start again in Helm.",
		openItemsLimit:
			"Helm holds at most 200 open items per account. Answer or close some first.",
		postRateLimit:
			"Helm takes at most 120 new items per account per hour. Try again later.",
		sourcesLimit:
			"You can have at most 5 issue sources turned on. Turn one off first, or save this one turned off.",
		sourcesTotalLimit:
			"You can have at most 20 issue sources. Delete one first.",
		callbacksLimit:
			"You can have at most 20 callback connections. Delete one first.",
		cleanupAgentsLimit:
			"At most 20 agents may clean up on one callback. Turn one off first.",
		routesLimit: "You can have at most 25 routes. Delete one first.",
		rulesLimit:
			"You can have at most 50 rules for On your behalf. Delete one first.",
		reopenLimit:
			"This item was answered 10 times already, so it can't be reopened. Ask the agent to post a new item.",
		notesLimit:
			"This item holds at most 20 notes. Wait for the agent, or answer it.",
		noteDone: "The agent already handled this note.",
		testDataUnavailable: "Test data is not available for this account.",
	},
};

export type Messages = typeof en & HelmAreas;

/** Areas of the signed-in app, composed from `messages/` (one file per area). */
type HelmAreas = typeof account.en &
	typeof inbox.en &
	typeof item.en &
	typeof mcp.en &
	typeof sources.en &
	typeof testData.en &
	typeof whatsNew.en & { prefs: typeof prefs.en };

const nl = {
	delegationWeb: {
		title: "Namens jou",
		intro:
			"Wie mag voor jou antwoorden, en op welke items. Zonder regel antwoord alleen jij.",
		defaults: "Advies na wachttijd",
		agentsFoot: "Een agent beantwoordt nooit een vraag die hij zelf stelde.",
		upToTier: "tot {tier}",
		lowOnly: "alleen laag",
		offSince: "Uit sinds {date}",
		since: "sinds {date}",
		emptyTitle: "Nog geen regels",
		emptyBody:
			"Zonder regel antwoord alleen jij. Een regel laat een agent, of het advies na een wachttijd, antwoorden op items die jij kiest.",
		emptyAction: "Regel maken",
		newTitle: "Nieuwe regel",
		who: "Wie antwoordt",
		anAgent: "Een agent",
		agentFoot:
			"Alleen agents met een eigen MCP-koppeling. Een agent beantwoordt nooit een vraag die hij zelf stelde.",
		sections: "Secties",
		tier: "Tot risico",
		noTier: "Een item zonder risico telt als hoog.",
		apps: "Apps",
		askers: "Vragen van",
		anyAgent: "Elke agent",
		all: "Alle",
		highMerge: "Ook merges met risico hoog",
		lockFootWeb:
			"Een regel met Mergen of Uitrollen bewaar je na opnieuw inloggen (laatste 5 minuten).",
		name: "Naam",
		save: "Bewaar",
		edit: "Regel wijzigen",
		delete: "Regel verwijderen",
		deleteFoot:
			'Verwijderen houdt de antwoorden; ze tonen dan "regel verwijderd".',
		ruleDeleted: "regel verwijderd",
		mark: "namens jou",
		markAgent: "namens jou · {agent}",
		reason: "Reden: {reason}",
		agent: "Agent",
		rule: "Regel",
		whoColumn: "Wie",
		items: "Items",
		on: "Aan",
		chooseAgent: "Kies een agent",
		wait: "Wachttijd in minuten (30–10.080)",
		waitLabel: "Advies na {n} min",
		confirm:
			"Deze regel bevat {sections}. Na bevestiging wordt hij meteen bewaard.",
		confirmEnable: "Na bevestiging gaat de regel “{name}” meteen aan.",
		deleteTitle: "“{name}” verwijderen?",
		discard: "Wijzigingen weggooien",
		discardTitle: "Wijzigingen weggooien?",
		ruleName: "regel {name}",
		chosen: "{agent} koos {answer} namens jou",
		editTitle: "Regel wijzigen",
		selectApps: "Kies apps",
		selectAskers: "Kies agents",
		noAgents: "Er heeft nog geen agent een vraag gesteld.",
		savePending: "Bezig met bewaren…",
	},
	delegationMobile: {
		title: "Namens jou",
		intro:
			"Wie mag voor jou antwoorden, en op welke items. Zonder regel antwoord alleen jij.",
		agents: "Agents",
		defaults: "Advies na wachttijd",
		add: "Regel toevoegen",
		agentsFoot: "Een agent beantwoordt nooit een vraag die hij zelf stelde.",
		defaultsFoot:
			"Alleen voor items waar de agent om een standaardantwoord vroeg, en die een advies hebben.",
		enabledCount: "{n} aan",
		agentAnswers: "{agent} antwoordt",
		defaultAnswers: "Het advies na {wait}",
		upToTier: "tot {tier}",
		lowOnly: "alleen laag",
		allApps: "alle apps",
		emptyTitle: "Nog geen regels",
		emptyBody:
			"Zonder regel antwoord alleen jij. Een regel laat een agent, of het advies na een wachttijd, antwoorden op items die jij kiest.",
		emptyAction: "Regel maken",
		newTitle: "Nieuwe regel",
		who: "Wie antwoordt",
		anAgent: "Een agent",
		agentFoot:
			"Alleen agents met een eigen MCP-koppeling. Een agent beantwoordt nooit een vraag die hij zelf stelde.",
		sections: "Secties",
		sectionsCount: "{n} gekozen",
		tier: "Tot risico",
		noTier: "Een item zonder risico telt als hoog.",
		apps: "Apps",
		askers: "Vragen van",
		anyAgent: "Elke agent",
		all: "Alle",
		highMerge: "Ook merges met risico hoog",
		lockFoot: "Een regel met Mergen of Uitrollen bewaar je met Face ID.",
		name: "Naam",
		save: "Bewaar",
		lastAnswers: "Laatste antwoorden",
		edit: "Regel wijzigen",
		delete: "Regel verwijderen",
		deleteFoot:
			'Verwijderen houdt de antwoorden. Ze tonen dan "regel verwijderd".',
		ruleDeleted: "regel verwijderd",
		mark: "namens jou",
		markAgent: "namens jou · {agent}",
		byAgent: "{agent} koos {answer} namens jou",
		meta: "{when} · regel {rule}",
		reason: "Reden: {reason}",
		low: "Laag",
		med: "Middel",
		high: "Hoog",
		cancel: "Annuleer",
		discard: "Wijzigingen weggooien?",
		confirmRule: "Bevestig de regel “{name}”.",
		minutes: "{n} min",
		waitLabel: "Wachttijd in minuten",
		waitBounds: "Kies 30 tot 10.080 minuten.",
		noAgent:
			"Nog geen agent verbonden. Laat eerst een agent een vraag stellen via MCP.",
		sensitive: "Bevestig met Face ID op een geregistreerd toestel.",
		enable: "Regel “{name}” aanzetten",
		highHint:
			"Kies ook Hoog bij Tot risico om merges met hoog risico toe te staan.",
		since: "sinds {date}",
		offSince: "Uit sinds {date}",
	},
	behalf: {
		row: "{n} namens jou beantwoord",
		last: "Laatste: {what} door {agent}, {time}",
		view: "Bekijk",
		filter: "Namens jou",
		all: "Alles",
		listIntro:
			"Beantwoord door een agent of door het advies. Tik om terug te draaien; dat kan tot 24 uur na het antwoord.",
		listFoot: "Na 24 uur staan ze alleen nog in Beantwoord, met het teken.",
		reversedGroup: "Teruggedraaid",
		timeLeft: "nog {time}",
		auto: "auto {time}",
		markDefault: "advies na {wait}",
		byAgent: "{agent} koos {answer} namens jou",
		byDefault: "Helm koos het advies {answer} namens jou",
		meta: "{when} · regel {rule}",
		afterWait: "{when}, na {wait} zonder antwoord · regel {rule}",
		commit: "commit {sha}",
		reason: "Reden: {reason}",
		until: "Kan tot {when}",
		passed: "Terugdraaien kon tot {when}.",
		reverse: "Terugdraaien",
		reversedChip: "teruggedraaid",
		reverseIntro:
			"Kies je eigen antwoord. {agent} krijgt het als nieuw antwoord, met je notitie.",
		chosenBy: "gekozen door {agent}",
		choose: "Kies",
		decideLater: "Later beslissen",
		laterHint: "Het item komt terug in Nu.",
		laterNoNote: "Je notitie gaat niet mee.",
		note: "Notitie voor de agent (mag leeg)",
		acted:
			"De agent heeft al gehandeld: {ack} om {time}. Terugdraaien maakt dat niet ongedaan; de agent krijgt je antwoord om op te handelen.",
		undoTitle: "Teruggedraaid · {answer}",
		undoLaterTitle: "Terug in Nu · {title}",
		undoBody: "Gaat over 5 s naar {agent}",
		undoLaterBody: "Over 5 s · {agent} krijgt geen nieuw antwoord",
		undo: "Ongedaan",
		yourAnswer: "Jouw antwoord",
		theAgent: "de agent",
		helm: "Helm",
		offline: "Je bent offline. Terugdraaien kan weer zodra je online bent.",
		reverseCancelled:
			"Terugdraaien van {name} niet verstuurd: je koos binnen 5 s iets anders. Het antwoord namens jou blijft staan.",
		reverseLeft:
			"Terugdraaien van {name} niet verstuurd: je verliet de app binnen 5 s. Het antwoord namens jou blijft staan.",
		defaultRunning:
			"Helm kiest “{answer}” om {time} als jij niet eerder antwoordt (over {left}). Regel: {rule}.",
		defaultAuto: "Advies · automatisch om {time}",
		defaultIgnored:
			"De agent vroeg om een standaardantwoord na {wait}. Geen regel van jou staat dat toe, dus Helm wacht op jou.",
		createRule: "Regel maken",
		a11yMark:
			"Namens jou beantwoord door {agent}, {answer}, terugdraaien kan tot {when}.",
		a11yMarkFinal: "Namens jou beantwoord door {agent}, {answer}.",
		ackDone: "afgerond",
		youChose: "jij: {answer}",
		backInNow: "terug in Nu",
		metaNoRule: "{when} · regel verwijderd",
		afterWaitNoRule: "{when}, na {wait} zonder antwoord · regel verwijderd",
	},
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
		signedInAs: "Ingelogd als {email}",
		signOut: "Uitloggen",
		signOutOffline: {
			title: "Helm is niet bereikbaar",
			body: "Log je nu uit, dan kan deze iPhone de meldingen van dit account blijven tonen tot iemand er opnieuw op inlogt.",
			anyway: "Toch uitloggen",
			cancel: "Annuleren",
		},
		errors: {
			invalidEmail: "Vul een geldig e-mailadres in.",
			invalidCode:
				"Die code klopt niet. Controleer hem en probeer het opnieuw.",
			failed: "Inloggen lukte niet. Probeer het opnieuw.",
			secondFactorUnsupported:
				"Dit account heeft een tweede stap nodig die de app nog niet kan. Log in op het web.",
			socialIncomplete:
				"Dit account is nog niet af. Log in op het web om het af te maken en probeer het daarna opnieuw.",
			passwordTooShort: "Gebruik minstens 8 tekens.",
			passwordPwned:
				"Dit wachtwoord is uitgelekt bij een datalek. Kies een ander.",
			signUpFailed: "Je account maken lukte niet. Probeer het opnieuw.",
			passwordRejected:
				"Dit wachtwoord wordt niet geaccepteerd. Kies een ander.",
			passwordTooLong: "Dit wachtwoord is te lang. Kies een korter.",
			signUpIncomplete:
				"Je account mist nog een gegeven dat de app niet kan vragen. Maak het af op het web en log daarna hier in.",
		},
		newAccount: {
			subtitle:
				"Er is nog geen AppElent-account voor {email}. Kies een wachtwoord om er een te maken.",
			password: "Wachtwoord",
			create: "Account maken",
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
		entry: "Melden",
		row: "Probleem of idee melden",
		choose: "Wat wil je melden?",
		problem: "Probleem",
		problemHint: "Iets werkt niet of klopt niet.",
		improvement: "Verbetering",
		improvementHint: "Een idee om Helm beter te maken.",
		more: "Meer",
		report: "Probleem melden",
		hint: "Je kunt ook melden via het •••-menu op een item, of door je iPhone te schudden.",
		message: "Wat ging er mis?",
		description: "Beschrijf wat je deed en wat je verwachtte.",
		suggest: "Verbetering voorstellen",
		improvementMessage: "Wat kan er beter?",
		improvementDescription: "Beschrijf wat je zou willen en waarom.",
		submit: "Melding versturen",
		cancel: "Annuleren",
		add: "Screenshot toevoegen",
		take: "Screenshot maken",
		remove: "Screenshot verwijderen",
		highlight: "Markeren",
		hide: "Verbergen",
		removeHighlight: "Verwijderen",
		confirm: "Bevestigen",
		error: "Je melding kon niet worden verstuurd. Probeer het opnieuw.",
		empty: "Schrijf eerst wat je wilt melden.",
		timeout: "Helm kon niet bevestigen dat je melding is verstuurd.",
		forbidden: "Je melding werd geweigerd. Probeer het later opnieuw.",
		success: "Bedankt, je melding is verstuurd.",
		required: "(verplicht)",
		unavailable: "Melden kan hier niet. Probeer het later opnieuw.",
	},
	appUpdate: {
		title: "Update klaar",
		body: "Start Helm opnieuw om de nieuwe versie te gebruiken.",
		restart: "Opnieuw starten",
		later: "Later",
	},
	push: {
		unsure: "Twijfel in Triaged",
		summary: "{n} nieuwe items wachten op je",
	},
	languages: {
		nl: "Nederlands",
		en: "English",
	},
	serverErrors: {
		signInRequired: "Log in om verder te gaan.",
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
		delegateNotAllowed:
			"Geen actieve regel laat deze agent deze vraag beantwoorden.",
		delegateOwnItem: "Een agent kan zijn eigen vraag niet beantwoorden.",
		reverseClosed:
			"Dit antwoord kan niet meer worden teruggedraaid: het is ouder dan 24 uur, al teruggedraaid, of niet namens jou gegeven.",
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
		providerRateLimited:
			"Het issuesysteem vraagt je even te wachten. Er is niets bewaard of veranderd. Probeer het later opnieuw.",
		providerRevoked:
			"Toegang tot het issuesysteem is ingetrokken. Verbind opnieuw; je bronnen blijven bewaard.",
		t3NotConnected: "Nog geen T3-verbinding. Koppel T3 bij Verbindingen.",
		setupNotAllowed:
			"Een instelvoorstel kan alleen callbackverbindingen toevoegen en routes toevoegen, wijzigen of uitzetten. OAuth-verbindingen, geheimen, toestellen en instellingen blijven in de Helm-app.",
		setupStale:
			"Er is iets veranderd na dit voorstel. Er is niets toegepast; vraag de agent opnieuw voor te stellen.",
		promptNotAllowed:
			"Alleen de Helm-plugin voor Claude Code plaatst plan- en toestemmingsvragen, via post_prompt. Niemand wijzigt ze daarna.",
		noteRequired:
			"Schrijf eerst een notitie: Claude leest die als wat er anders moet of als je vraag.",
		accountChanged:
			"Er is nu een ander account ingelogd. Er is niets meer verwijderd; kijk welk account je gebruikt en probeer het opnieuw.",
		accountDeleted:
			"Dit account heeft zijn Helm-gegevens verwijderd. Er wordt niets bewaard tot je in Helm kiest voor Opnieuw beginnen.",
		openItemsLimit:
			"Helm bewaart hoogstens 200 open items per account. Beantwoord of sluit er eerst een paar.",
		postRateLimit:
			"Helm neemt hoogstens 120 nieuwe items per account per uur aan. Probeer het later opnieuw.",
		sourcesLimit:
			"Je kunt hoogstens 5 issuebronnen aan hebben. Zet er eerst een uit, of bewaar deze uitgeschakeld.",
		sourcesTotalLimit:
			"Je kunt hoogstens 20 issuebronnen hebben. Verwijder er eerst een.",
		callbacksLimit:
			"Je kunt hoogstens 20 callbackverbindingen hebben. Verwijder er eerst een.",
		cleanupAgentsLimit:
			"Hoogstens 20 agents mogen opruimen op één callback. Zet er eerst een uit.",
		routesLimit: "Je kunt hoogstens 25 routes hebben. Verwijder er eerst een.",
		rulesLimit:
			"Je kunt hoogstens 50 regels voor Namens jou hebben. Verwijder er eerst een.",
		reopenLimit:
			"Dit item is al 10 keer beantwoord en kan niet meer heropend worden. Vraag de agent om een nieuw item.",
		notesLimit:
			"Dit item heeft al 20 notities. Wacht op de agent, of geef antwoord.",
		noteDone: "De agent heeft deze notitie al afgehandeld.",
		testDataUnavailable: "Testdata is niet beschikbaar voor dit account.",
	},
} satisfies typeof en;

export const MESSAGES: Record<Locale, Messages> = {
	en: {
		...en,
		...account.en,
		...inbox.en,
		...item.en,
		...mcp.en,
		...sources.en,
		...testData.en,
		...whatsNew.en,
		prefs: prefs.en,
	},
	nl: {
		...nl,
		...account.nl,
		...inbox.nl,
		...item.nl,
		...mcp.nl,
		...sources.nl,
		...testData.nl,
		...whatsNew.nl,
		prefs: prefs.nl,
	},
};

/** The iPhone app's catalog: the shared areas, with the phone's areas on top. */
export type PhoneCatalog = Omit<Messages, keyof PhoneMessages> & PhoneMessages;

export const PHONE_MESSAGES: Record<Locale, PhoneCatalog> = {
	en: { ...MESSAGES.en, ...phone.en },
	nl: { ...MESSAGES.nl, ...phone.nl },
};
