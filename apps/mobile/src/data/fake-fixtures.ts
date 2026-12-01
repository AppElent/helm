import type { ConnectionsOverview, Route } from "@helm/core/connections";
import type { DeviceSummary } from "@helm/core/devices";
import type { Answer, Item } from "@helm/core/items";
import {
	DEFAULT_NOTIFICATION_SETTINGS,
	type NotificationSettings,
} from "@helm/core/notification-settings";

/**
 * Dev-only sample data for the typed fake (fake-helm-data.ts), shaped like
 * what agents post. Item text is Dutch, as agents write in the user's locale.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type FakeState = {
	items: Item[];
	answers: Answer[];
	settings: NotificationSettings;
	devices: DeviceSummary[];
	connections: ConnectionsOverview;
	routes: Route[];
	unreachableProvider: string | null;
};

const linear = (id: string, state = "In Review") => ({
	kind: "issue" as const,
	provider: "Linear",
	externalId: id,
	url: `https://linear.app/appelent/issue/${id}`,
	state,
});

const pr = (repo: string, n: number, headSha: string) => ({
	kind: "pr" as const,
	provider: "GitHub",
	externalId: String(n),
	url: `https://github.com/${repo}/pull/${n}`,
	repo,
	headSha,
});

const thread = {
	kind: "thread" as const,
	provider: "T3",
	externalId: "thread",
	url: "t3-thread://v2/local/thread",
};

function items(now: number): Item[] {
	return [
		{
			id: "it_merge_gather_212",
			displayId: "APP-981",
			section: "merge",
			kind: "merge",
			title: "Boodschappenlijst delen met huisgenoten",
			question: "Mergen op 9f3c2a1?",
			why: "Hoog risico: raakt de toegangsregels van gedeelde lijsten. Alleen jij mag dat goedkeuren.",
			summary:
				"Review groen (Opus en Sol), CI groen, schermafbeeldingen in de PR. Eén restpunt: e-mailuitnodigingen volgen in APP-990.",
			details:
				"**Wat verandert**\n\nNieuwe tabel `listShares`, een uitnodigingsflow en een gedeeld icoon in de lijst.",
			options: [
				{
					label: "Mergen",
					merges: true,
					consequence: "De agent merget 9f3c2a1 en rolt uit naar staging.",
				},
				{
					label: "Niet nu",
					consequence: "De PR blijft open; de agent vraagt het later opnieuw.",
				},
			],
			recommended: 0,
			app: "Gather",
			refs: [linear("APP-981"), pr("AppElent/gather", 212, "9f3c2a1"), thread],
			tier: "high",
			blocksWork: true,
			status: "open",
			createdAt: now - 26 * HOUR,
			version: 1,
			origin: { type: "mcp", client: "OpenBot" },
			pr: { status: "passing", currentHeadSha: "9f3c2a1", number: 212 },
			routeActions: ["issue.comment", "callback.notify"],
		},
		{
			id: "it_merge_gather_215",
			displayId: "APP-984",
			section: "merge",
			kind: "merge",
			title: "Recepten importeren vanaf een URL",
			question: "Mergen op 4d81be0?",
			why: "Nieuwe afhankelijkheid voor het uitlezen van receptsites (middel risico).",
			summary: "Review groen, CI groen. Getest met tien receptsites.",
			options: [
				{
					label: "Mergen",
					merges: true,
					consequence: "De agent merget 4d81be0.",
				},
				{ label: "Niet nu", consequence: "De PR blijft open." },
			],
			recommended: 0,
			app: "Gather",
			refs: [linear("APP-984"), pr("AppElent/gather", 215, "4d81be0"), thread],
			tier: "med",
			blocksWork: false,
			status: "open",
			createdAt: now - 20 * HOUR,
			version: 1,
			origin: { type: "mcp", client: "T3 Code" },
			pr: { status: "passing", currentHeadSha: "4d81be0", number: 215 },
			routeActions: ["issue.comment", "callback.notify"],
		},
		{
			id: "it_merge_foundry_88",
			displayId: "APP-930",
			section: "merge",
			kind: "merge",
			title: "Barcodescanner op de nieuwe camera-API",
			question: "Mergen op a1b2c3d?",
			why: "Raakt de native camera; kan de geïnstalleerde app breken.",
			summary: "Review groen. Na de vraag is er nog een commit gepusht.",
			options: [
				{
					label: "Mergen",
					merges: true,
					consequence: "De agent merget a1b2c3d.",
				},
				{ label: "Niet nu", consequence: "De PR blijft open." },
			],
			recommended: 0,
			app: "Foundry",
			refs: [linear("APP-930"), pr("AppElent/foundry", 88, "a1b2c3d")],
			tier: "high",
			blocksWork: false,
			status: "open",
			createdAt: now - 3 * DAY,
			version: 1,
			origin: { type: "mcp", client: "T3 Code" },
			pr: { status: "running", currentHeadSha: "e4f5a6b", number: 88 },
		},
		{
			id: "it_datamodel_devices",
			displayId: "APP-1048",
			section: "design",
			kind: "datamodel",
			title: "Datamodel: tabel devices met Face ID-sleutel",
			question: "Akkoord met de tabel devices?",
			why: "Schemawijziging met een beveiligingssleutel per toestel; dat beslis jij.",
			existingData: "verandert niet; de tabel is nieuw.",
			summary:
				"Eén rij per iPhone: pushtoken, Live Activity-token en de publieke sleutel uit de Secure Enclave.",
			options: [
				{
					label: "Akkoord",
					consequence: "De agent bouwt de tabel en de functies.",
				},
				{ label: "Niet nu", consequence: "De agent wacht op je notitie." },
			],
			recommended: 0,
			app: "Helm",
			refs: [
				linear("APP-1048", "In Progress"),
				{
					kind: "design",
					provider: "Linear",
					externalId: "datamodel",
					url: "https://linear.app/appelent/document/helm-generic-model-and-data-model-proposal-v2-for-erics-approval-28fd82afb665",
				},
			],
			blocksWork: true,
			status: "open",
			createdAt: now - 4 * DAY,
			version: 1,
			origin: { type: "mcp", client: "OpenBot" },
		},
		{
			id: "it_release_foundry",
			displayId: "APP-901",
			section: "release",
			kind: "release",
			title: "Foundry 1.4 naar de App Store",
			question: "Foundry 1.4 (build 57) indienen voor review?",
			why: "Een release naar gebruikers gaat alleen met jouw ja.",
			summary: "TestFlight sinds vrijdag, geen crashes, twee testers akkoord.",
			options: [
				{ label: "Uitrollen", consequence: "Build 57 gaat naar Apple-review." },
				{
					label: "Later",
					consequence: "Over drie dagen vraagt de agent het opnieuw.",
				},
				{ label: "Niet doen", consequence: "De release wordt geannuleerd." },
			],
			recommended: 0,
			app: "Foundry",
			refs: [linear("APP-901", "Ready to release")],
			blocksWork: false,
			status: "open",
			createdAt: now - 9 * DAY,
			version: 1,
			origin: { type: "mcp", client: "OpenBot" },
		},
		{
			id: "it_hands_apns",
			displayId: "APP-1050",
			section: "hands",
			kind: "hands",
			title: "APNs-sleutel koppelen in EAS",
			question: "Koppel de bestaande APNs-sleutel aan Helm in EAS.",
			why: "Dit kan niet via MCP: EAS vraagt je Apple-login.",
			details:
				"1. Open expo.dev › Helm › Credentials › iOS\n2. Kies Push Notifications › Use existing key\n3. Kies sleutel `4R59CB88J6`\n4. Draai `eas credentials` niet opnieuw; de agent controleert het",
			options: [
				{ label: "Gedaan", consequence: "De agent controleert de koppeling." },
				{
					label: "Laat T3 het doen",
					consequence: "Een T3-thread probeert het met de MCP.",
				},
				{ label: "Probleem", consequence: "Beschrijf het in de notitie." },
				{ label: "Later", consequence: "Morgen weer bovenaan." },
			],
			recommended: 0,
			app: "Helm",
			refs: [linear("APP-1050", "In Progress")],
			blocksWork: true,
			estimateMinutes: 10,
			status: "open",
			createdAt: now - 5 * HOUR,
			version: 1,
			origin: { type: "mcp", client: "T3 Code" },
		},
		{
			id: "it_test_arcade",
			displayId: "APP-944",
			section: "test",
			kind: "test",
			title: "Dobbelspel op de iPad testen",
			question: "Werkt het dobbelspel op een echte iPad?",
			why: "De simulator toont geen trilfeedback; dat moet op een toestel.",
			options: [
				{ label: "Werkt", consequence: "De agent sluit het issue." },
				{ label: "Probleem", consequence: "Beschrijf het in de notitie." },
				{ label: "Later", consequence: "Morgen weer bovenaan." },
			],
			recommended: 0,
			app: "Arcade Club",
			refs: [linear("APP-944", "In Review")],
			blocksWork: false,
			estimateMinutes: 15,
			status: "open",
			createdAt: now - 12 * HOUR,
			version: 1,
			origin: { type: "mcp", client: "OpenBot" },
		},
		{
			id: "it_choice_gather",
			displayId: "APP-990",
			section: "choice",
			kind: "choice",
			title: "Uitnodigen voor gedeelde lijsten",
			question: "Hoe nodigt iemand een huisgenoot uit?",
			why: "Productkeuze die je later lastig terugdraait.",
			options: [
				{
					label: "Link",
					consequence: "Iedereen met de link kan meedoen; snelste.",
				},
				{
					label: "E-mail",
					consequence: "Alleen het e-mailadres kan meedoen; veiliger.",
				},
			],
			recommended: 1,
			app: "Gather",
			refs: [linear("APP-990", "Todo")],
			blocksWork: false,
			status: "open",
			createdAt: now - 2 * HOUR,
			version: 1,
			origin: { type: "mcp", client: "OpenBot" },
		},
		{
			id: "it_feedback_foundry",
			displayId: "FOUNDRY-3K",
			section: "feedback",
			kind: "feedback",
			title: "“Barcode scannen doet niets op mijn iPhone 12”",
			question: "Oppakken?",
			why: "Gebruikersfeedback uit Sentry; jij kiest wat de factory oppakt.",
			summary: "Drie meldingen deze week, allemaal iOS 26.1.",
			options: [
				{ label: "Doen", consequence: "Er komt een issue in Linear." },
				{
					label: "Niet doen",
					consequence: "De melding wordt genegeerd in Sentry.",
				},
				{ label: "Later", consequence: "Blijft staan." },
			],
			recommended: 0,
			app: "Foundry",
			refs: [
				{
					kind: "error",
					provider: "Sentry",
					externalId: "FOUNDRY-3K",
					url: "https://appelent.sentry.io/issues/",
				},
			],
			blocksWork: false,
			status: "open",
			createdAt: now - 4 * DAY - 2 * HOUR,
			version: 1,
			origin: { type: "pull", provider: "Sentry" },
		},
		{
			id: "it_new_backups",
			displayId: "APP-1051",
			section: "new",
			kind: "triage",
			title: "Back-ups van de NAS controleren",
			question: "Triage kon geen app kiezen.",
			uncertainty: "geen app",
			options: [{ label: "Klopt" }],
			recommended: 0,
			refs: [linear("APP-1051", "Triage")],
			blocksWork: false,
			status: "open",
			createdAt: now - 6 * HOUR,
			version: 1,
			origin: { type: "pull", provider: "Linear" },
			triage: { priority: "Medium", type: "Chore" },
		},
		{
			id: "it_triaged_unsure",
			displayId: "APP-1040",
			section: "triaged",
			kind: "triage",
			title: "Offline modus voor de boodschappenlijst",
			question: "Prio laag, maar risico hoog?",
			uncertainty: "risico ≠ prio",
			options: [{ label: "Klopt" }, { label: "Ga door" }],
			recommended: 0,
			app: "Gather",
			refs: [linear("APP-1040", "Backlog")],
			blocksWork: false,
			status: "open",
			createdAt: now - 30 * HOUR,
			version: 1,
			origin: { type: "pull", provider: "Linear" },
			triage: { priority: "Low", risk: "high", type: "Feature" },
		},
		{
			id: "it_triaged_ok_1",
			displayId: "APP-1038",
			section: "triaged",
			kind: "triage",
			title: "Donkere modus voor de scorekaart",
			options: [{ label: "Klopt" }, { label: "Ga door" }],
			recommended: 0,
			app: "Fairway",
			refs: [linear("APP-1038", "Todo")],
			blocksWork: false,
			status: "open",
			createdAt: now - 2 * DAY,
			version: 1,
			origin: { type: "pull", provider: "Linear" },
			triage: { priority: "Low", risk: "low", type: "Feature" },
		},
		{
			id: "it_triaged_ok_2",
			displayId: "APP-1036",
			section: "triaged",
			kind: "triage",
			title: "Crash bij het openen van een lege routine",
			options: [{ label: "Klopt" }, { label: "Ga door" }],
			recommended: 0,
			app: "Foundry",
			refs: [linear("APP-1036", "Todo")],
			blocksWork: false,
			status: "open",
			createdAt: now - 5 * DAY,
			version: 1,
			origin: { type: "pull", provider: "Linear" },
			triage: { priority: "High", risk: "med", type: "Bug" },
		},
	];
}

function answers(now: number): Answer[] {
	return [
		{
			id: "an_merge_960",
			itemId: "it_merge_960",
			item: {
				title: "Weekoverzicht in de agenda",
				displayId: "APP-960",
				section: "merge",
				app: "Gather",
			},
			choice: "Mergen",
			headSha: "77ac0de",
			at: now - 50 * 60_000,
			pulledViaMcpAt: now - 49 * 60_000,
			deliveries: [
				{
					id: "d1",
					action: "issue.comment",
					target: "APP-960",
					state: "done",
					at: now - 49 * 60_000,
					result: "Opmerking geplaatst",
				},
				{
					id: "d2",
					action: "callback.notify",
					target: "T3",
					state: "done",
					at: now - 49 * 60_000,
					result: "200 OK",
				},
			],
		},
		{
			id: "an_test_pending",
			itemId: "it_test_920",
			item: {
				title: "Widget op het beginscherm",
				displayId: "APP-920",
				section: "test",
				app: "Foundry",
			},
			choice: "Werkt",
			at: now - 3 * 60_000,
			deliveries: [
				{
					id: "d3",
					action: "issue.comment",
					target: "APP-920",
					state: "done",
					at: now - 3 * 60_000,
					result: "Opmerking geplaatst",
				},
				{
					id: "d4",
					action: "issue.state",
					target: "APP-920",
					state: "pending",
				},
			],
		},
		{
			id: "an_design_failed",
			itemId: "it_design_pairing",
			item: {
				title: "Ontwerp: koppelen van een tweede toestel",
				displayId: "APP-1012",
				section: "design",
				app: "Helm",
			},
			choice: "Akkoord",
			note: "Graag met een QR-code.",
			at: now - DAY - 2 * HOUR,
			deliveries: [
				{
					id: "d5",
					action: "issue.comment",
					target: "APP-1012",
					state: "done",
					at: now - DAY - 2 * HOUR,
					result: "Opmerking geplaatst",
				},
				{
					id: "d6",
					action: "callback.notify",
					target: "OpenBot Designer",
					state: "failed",
					at: now - DAY - HOUR,
					lastError: "De callback van OpenBot gaf vijf keer een time-out",
				},
			],
		},
		{
			id: "an_choice_old",
			itemId: "it_choice_old",
			item: {
				title: "Lettertype voor de scorekaart",
				displayId: "APP-899",
				section: "choice",
				app: "Fairway",
			},
			choice: "Systeemletter",
			at: now - 4 * DAY,
			deliveries: [
				{
					id: "d7",
					action: "issue.comment",
					target: "APP-899",
					state: "done",
					at: now - 4 * DAY,
					result: "Opmerking geplaatst",
				},
			],
		},
	];
}

function connections(now: number): ConnectionsOverview {
	return {
		connections: [
			{
				id: "c_linear",
				kind: "issues",
				provider: "Linear",
				account: "appelent",
				status: "active",
				sources: [
					{ section: "new", filter: "label triage-failed" },
					{ section: "triaged", filter: "laatste 21 dagen" },
				],
			},
			{
				id: "c_github_issues",
				kind: "issues",
				provider: "GitHub",
				account: "AppElent",
				status: "active",
				sharedGrant: true,
			},
			{
				id: "c_github_code",
				kind: "code",
				provider: "GitHub",
				account: "AppElent",
				status: "active",
			},
			{
				id: "c_sentry",
				kind: "errors",
				provider: "Sentry",
				account: "appelent",
				status: "revoked",
				revokedAt: now - 2 * DAY,
				sources: [{ section: "feedback", filter: "user feedback" }],
			},
			{
				id: "c_cb_t3",
				kind: "callback",
				provider: "Webhook",
				account: "T3",
				status: "active",
				secretLast4: "7f2a",
				lastDeliveryAt: now - 49 * 60_000,
			},
			{
				id: "c_cb_openbot",
				kind: "callback",
				provider: "Webhook",
				account: "OpenBot",
				status: "error",
				secretLast4: "c91e",
				lastDeliveryAt: now - DAY - HOUR,
			},
		],
		agents: [
			{
				id: "ag_openbot",
				name: "OpenBot",
				itemCount: 42,
				lastAt: now - 2 * HOUR,
			},
			{ id: "ag_t3", name: "T3 Code", itemCount: 17, lastAt: now - 5 * HOUR },
		],
		perItemCallbacks: 3,
		mcpUrl: "https://helm.appelent.nl/mcp",
	};
}

const comment = {
	kind: "issue.comment" as const,
	provider: "Linear",
	template: "[Helm] {naam}: {keuze}. {notitie}",
};

function routes(): Route[] {
	return [
		{
			section: "design",
			actions: [comment, { kind: "callback.notify", name: "OpenBot" }],
			fixed: false,
			delivered7d: 6,
			failed7d: 1,
		},
		{
			section: "merge",
			actions: [comment, { kind: "callback.notify", name: "T3" }],
			fixed: false,
			delivered7d: 14,
			failed7d: 0,
		},
		{
			section: "release",
			actions: [
				comment,
				{ kind: "issue.state", provider: "Linear", state: "Releasing" },
			],
			fixed: false,
			delivered7d: 2,
			failed7d: 0,
		},
		{
			section: "choice",
			actions: [comment],
			fixed: false,
			delivered7d: 5,
			failed7d: 0,
		},
		{
			section: "feedback",
			actions: [{ kind: "error.status", provider: "Sentry" }],
			fixed: false,
			delivered7d: 3,
			failed7d: 0,
		},
		{
			section: "test",
			actions: [
				comment,
				{ kind: "issue.label", provider: "Linear", label: "tested" },
			],
			fixed: false,
			delivered7d: 4,
			failed7d: 0,
		},
		{
			section: "hands",
			actions: [comment, { kind: "callback.notify", name: "T3" }],
			fixed: false,
			delivered7d: 3,
			failed7d: 0,
		},
		{ section: "new", actions: [], fixed: true, delivered7d: 0, failed7d: 0 },
		{
			section: "triaged",
			actions: [],
			fixed: true,
			delivered7d: 0,
			failed7d: 0,
		},
	];
}

export type FakeScenario = "default" | "empty" | "providerDown";

/** The answered item behind each sample answer, so "Item heropenen" has one to reopen. */
function answeredItem(answer: Answer): Item {
	const { section } = answer.item;
	return {
		id: answer.itemId,
		displayId: answer.item.displayId,
		section,
		kind:
			section === "design" || section === "merge" || section === "test"
				? section
				: "choice",
		title: answer.item.title,
		app: answer.item.app,
		// Room to reconsider after "Item heropenen".
		options: [answer.choice, "Niet nu"]
			.filter((label, index, all) => all.indexOf(label) === index)
			.map((label) => ({ label })),
		refs: [],
		blocksWork: false,
		status: "answered",
		createdAt: answer.at - DAY,
		version: 1,
		origin: { type: "mcp", client: "OpenBot" },
	};
}

export function fakeState(now: number, scenario: FakeScenario): FakeState {
	const sampleAnswers = answers(now);
	const base: FakeState = {
		items: [...items(now), ...sampleAnswers.map(answeredItem)],
		answers: sampleAnswers,
		settings: DEFAULT_NOTIFICATION_SETTINGS,
		devices: [
			{
				installationId: "this-device",
				name: "iPhone",
				lastSeenAt: now,
				current: true,
			},
			{
				installationId: "ipad",
				name: "iPad",
				lastSeenAt: now - 3 * DAY,
				current: false,
			},
		],
		connections: connections(now),
		routes: routes(),
		unreachableProvider: null,
	};
	if (scenario === "empty") return { ...base, items: [], answers: [] };
	if (scenario === "providerDown")
		return { ...base, unreachableProvider: "Linear" };
	return base;
}
