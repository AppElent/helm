import type { ConnectionsOverview, Route } from "@helm/core/connections";
import type { DeviceSummary } from "@helm/core/devices";
import type { Answer, Item } from "@helm/core/items";
import { MESSAGES } from "@helm/core/messages";
import {
	DEFAULT_NOTIFICATION_SETTINGS,
	type NotificationSettings,
} from "@helm/core/notification-settings";
import type { RuleReviewView } from "@helm/core/rule-review";
import type { SetupProposal } from "@helm/core/setup";
import {
	type SourceCatalog,
	type SourceTestRow,
	type SourceView,
	STATE_TYPE_PREFIX,
} from "@helm/core/sources";
import type { ItemNote } from "@helm/core/view";
import type { Rule } from "./helm-data";

/**
 * Dev-only sample data for the typed fake (fake-helm-data.ts), shaped like
 * what agents post. Item text is Dutch, as agents write in the user's locale.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type RuleRow = Omit<Rule, "stats">;
export type StoredRuleReview = Omit<RuleReviewView, "rule" | "stale">;

export type FakeState = {
	items: Item[];
	answers: Answer[];
	settings: NotificationSettings;
	devices: DeviceSummary[];
	connections: ConnectionsOverview;
	routes: Route[];
	/** Stored rules; the fake counts their stats when read. */
	rules: RuleRow[];
	/** Weekly rule suggestions by item id (APP-1624); `rule` and `stale` are live. */
	ruleReviews: Record<string, StoredRuleReview>;
	/** Answers on the user's behalf that they reversed (APP-1623). */
	reversedAnswers: Answer[];
	unreachableProvider: string | null;
	/** Issue sources (APP-1096), in creation order. */
	sources: SourceView[];
	/** Setup proposals by item id (APP-1176). */
	setup: Record<string, SetupProposal>;
	/** Notes without an answer (APP-1833). */
	notes?: ItemNote[];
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
			// A test round covers several issues (APP-1993).
			refs: [
				linear("APP-944", "In Review"),
				linear("APP-945", "In Review"),
				linear("APP-946", "Todo"),
				linear("APP-947", "Todo"),
			],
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
			options: [{ label: "Klopt" }],
			recommended: 0,
			refs: [linear("APP-1051", "Triage")],
			blocksWork: false,
			status: "open",
			createdAt: now - 6 * HOUR,
			version: 1,
			origin: { type: "pull", provider: "Linear" },
			triage: { priority: "medium", type: "Chore" },
		},
		{
			id: "it_triaged_unsure",
			displayId: "APP-1040",
			section: "triaged",
			kind: "triage",
			title: "Offline modus voor de boodschappenlijst",
			uncertainty: "label:twijfel",
			options: [{ label: "Klopt" }, { label: "Ga door" }],
			recommended: 0,
			app: "Gather",
			refs: [linear("APP-1040", "Backlog")],
			blocksWork: false,
			status: "open",
			createdAt: now - 30 * HOUR,
			version: 1,
			origin: { type: "pull", provider: "Linear" },
			triage: { priority: "low", risk: "high", type: "Feature" },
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
			triage: { priority: "low", risk: "low", type: "Feature" },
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
			triage: { priority: "high", risk: "med", type: "Bug" },
		},
		{
			id: SETUP_ITEM_ID,
			displayId: "setup",
			section: "choice",
			kind: "setup",
			title: "Helm instellen voor de T3-fabriek",
			why: "Alleen jij bepaalt waar antwoorden heen gaan en welke agents Helm wekt.",
			summary:
				"Voegt de T3-fabriek toe als callback en laat Testen en Keuzes hem wekken.",
			options: [{ label: "Goedkeuren" }, { label: "Afwijzen" }],
			recommended: 0,
			app: "Helm",
			refs: [],
			blocksWork: false,
			status: "open",
			createdAt: now - 2 * HOUR,
			version: 1,
			origin: { type: "mcp", client: "T3 Code" },
		},
	];
}

export const SETUP_ITEM_ID = "it_setup_t3";

/** A setup proposal from T3 (APP-1176): one callback, one new route, one change. */
export function fakeSetup(): SetupProposal {
	return {
		itemId: SETUP_ITEM_ID,
		state: "open",
		change: {
			connections: [
				{
					ref: "c1",
					name: "T3 factory",
					url: "https://t3.example.com/hooks/helm",
				},
			],
			routes: [
				{
					op: "add",
					name: "Testen naar T3",
					match: { section: "test" },
					actions: [{ type: "callback.notify", connection: { ref: "c1" } }],
				},
				{
					op: "change",
					routeId: "r_choice",
					actions: [
						{ type: "callback.notify", connection: { id: "c_cb_t3" } },
						{ type: "callback.notify", connection: { ref: "c1" } },
					],
				},
			],
		},
		before: [
			{
				routeId: "r_choice",
				name: "Keuzes",
				match: { section: "choice" },
				actions: [
					{ type: "callback.notify", connectionId: "c_cb_t3" },
					{ type: "callback.notify", connectionId: "c_cb_openbot" },
				],
				enabled: true,
			},
		],
		connectionNames: { c_cb_t3: "T3", c_cb_openbot: "OpenBot" },
		stale: null,
	};
}

function answers(now: number): Answer[] {
	return [
		{
			id: "an_merge_960",
			itemId: "it_merge_960",
			item: {
				title: "Weekoverzicht in de agenda",
				displayId: "APP-960",
				refs: [linear("APP-960", "Done")],
				section: "merge",
				kind: "merge",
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
				refs: [linear("APP-920", "Done")],
				section: "test",
				kind: "test",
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
				// Several issues: "APP-1012 +2" (APP-2003).
				refs: [
					linear("APP-1012", "Done"),
					linear("APP-1013", "Done"),
					linear("APP-1014", "Done"),
				],
				section: "design",
				kind: "design",
				app: "Helm",
			},
			choice: "Akkoord",
			note: "Graag met een QR-code.",
			// Older than 24 hours: the reversal window has passed (N6).
			via: "delegate",
			delegate: { clientId: "ag_t3", name: "T3 Code" },
			rule: { id: "rule_design", name: "Ontwerp voor Helm" },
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
				// No issue: History names it by its title alone (APP-2003).
				displayId: "ld_old",
				refs: [],
				section: "choice",
				kind: "choice",
				app: "Fairway",
			},
			choice: "Systeemletter",
			at: now - 4 * DAY,
			deliveries: [
				{
					id: "d7",
					action: "callback.notify",
					target: "Callback T3",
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

/** The Linear connection's issue sources: one per section, one switched off. */
function sources(now: number): SourceView[] {
	return [
		{
			id: "src_not_triaged",
			connectionId: "c_linear",
			name: "Nog niet getriaged",
			enabled: true,
			section: "new",
			filter: {
				states: [`${STATE_TYPE_PREFIX}triage`],
				age: { field: "created", op: "olderThan", hours: 1 },
			},
			fields: { app: { from: "project" } },
			lastSyncAt: now - 4 * 60_000,
			lastCount: 1,
			openCount: 1,
			createdAt: now - 3 * DAY,
		},
		{
			id: "src_this_week",
			connectionId: "c_linear",
			name: "Deze week getriaged",
			enabled: true,
			section: "triaged",
			filter: {
				team: "team_app",
				excludeLabels: ["lbl_needs_triage", "lbl_blocked"],
				states: ["st_todo", "st_progress"],
				age: { field: "updated", op: "within", hours: 7 * 24 },
			},
			unsure: { labels: ["lbl_twijfel"], missing: ["priority"] },
			fields: {
				app: { from: "labelPrefix", prefix: "app:" },
				type: { labelGroup: "lbl_group_type" },
			},
			lastSyncAt: now - 4 * 60_000,
			lastCount: 31,
			lastUnsureCount: 1,
			openCount: 3,
			createdAt: now - 2 * DAY,
		},
		{
			id: "src_my_open",
			connectionId: "c_linear",
			name: "Mijn open issues",
			enabled: false,
			section: "triaged",
			filter: {
				assignee: "me",
				states: [
					`${STATE_TYPE_PREFIX}backlog`,
					`${STATE_TYPE_PREFIX}unstarted`,
					`${STATE_TYPE_PREFIX}started`,
				],
			},
			openCount: 0,
			createdAt: now - DAY,
		},
	];
}

/** What the fake Linear workspace offers the form's pickers. */
export const FAKE_CATALOG: SourceCatalog = {
	viewerId: "usr_eric",
	teams: [
		{ id: "team_app", key: "APP", name: "AppElent" },
		{ id: "team_ops", key: "OPS", name: "Operations" },
	],
	projects: [
		{ id: "prj_helm", name: "Helm" },
		{ id: "prj_gather", name: "Gather" },
		{ id: "prj_foundry", name: "Foundry" },
	],
	labels: [
		{ id: "lbl_twijfel", name: "twijfel", color: "#F2A93B", isGroup: false },
		{ id: "lbl_design", name: "design", color: "#8E6CEF", isGroup: false },
		{
			id: "lbl_needs_triage",
			name: "needs-triage",
			color: "#CF4336",
			isGroup: false,
		},
		{ id: "lbl_blocked", name: "blocked", color: "#57606C", isGroup: false },
		{ id: "lbl_group_app", name: "App", color: "#1E9A5C", isGroup: true },
		{
			id: "lbl_app_helm",
			name: "app:helm",
			color: "#1E9A5C",
			isGroup: false,
			parentId: "lbl_group_app",
		},
		{
			id: "lbl_app_gather",
			name: "app:gather",
			color: "#1E9A5C",
			isGroup: false,
			parentId: "lbl_group_app",
		},
		{ id: "lbl_group_type", name: "Type", color: "#3B82F6", isGroup: true },
		{
			id: "lbl_type_bug",
			name: "Bug",
			color: "#CF4336",
			isGroup: false,
			parentId: "lbl_group_type",
		},
		{
			id: "lbl_type_feature",
			name: "Feature",
			color: "#3B82F6",
			isGroup: false,
			parentId: "lbl_group_type",
		},
		{ id: "lbl_group_risk", name: "Risk", color: "#F2A93B", isGroup: true },
	],
	states: [
		{ id: "st_triage", name: "Triage", type: "triage", teamId: "team_app" },
		{ id: "st_backlog", name: "Backlog", type: "backlog", teamId: "team_app" },
		{ id: "st_todo", name: "Todo", type: "unstarted", teamId: "team_app" },
		{
			id: "st_progress",
			name: "In Progress",
			type: "started",
			teamId: "team_app",
		},
		{ id: "st_done", name: "Done", type: "completed", teamId: "team_app" },
		{ id: "st_ops_todo", name: "To do", type: "unstarted", teamId: "team_ops" },
	],
	users: [
		{ id: "usr_eric", name: "Eric" },
		{ id: "usr_openbot", name: "OpenBot" },
	],
};

/** A test's rows, unsure first, as `sources.test` returns them. */
export function fakeTestRows(now: number, unsure: boolean): SourceTestRow[] {
	const row = (
		key: string,
		title: string,
		patch: Partial<SourceTestRow>,
		ageDays: number,
	): SourceTestRow => ({
		key,
		title,
		url: `https://linear.app/appelent/issue/${key}`,
		createdAt: now - ageDays * DAY,
		...patch,
	});
	return [
		row(
			"APP-1121",
			"Gather: boodschappenlijst deelt geen hoeveelheden",
			{
				app: "Gather",
				priority: "medium",
				state: "Todo",
				uncertainty: unsure ? "label:twijfel" : undefined,
			},
			6,
		),
		row(
			"APP-1118",
			"Foundry: rustdag telt mee in weekvolume",
			{
				app: "Foundry",
				state: "In Progress",
				uncertainty: unsure ? "missing:priority" : undefined,
			},
			5,
		),
		row(
			"APP-1113",
			"Helm: lege staat voor Beantwoord",
			{ app: "Helm", priority: "medium", state: "Todo" },
			4,
		),
		row(
			"APP-1109",
			"Fairway: scorekaart onthoudt de laatste baan niet",
			{
				app: "Fairway",
				priority: "high",
				type: "Bug",
				tier: "med",
				state: "Todo",
			},
			3,
		),
		row(
			"APP-1104",
			"Arcade: geluid blijft aan na pauze",
			{ app: "Arcade", priority: "low", state: "Backlog" },
			2,
		),
	];
}

/**
 * `providerDown`: Linear does not answer and a source's last sync failed
 * (the W9i banner). `sourceRevoked`: access to Linear was revoked.
 * `prompts`: Claude Code prompts on top of the default data (APP-1897).
 * `code`: a choice whose summary and details hold commands to copy (APP-1995).
 * `behalf`: answers on your behalf and default answers (APP-1623): one to
 * reverse from a delegate, one from the recommendation the agent already
 * acted on, one reversed, an item with a running default and one whose
 * default no rule allows.
 */
export type FakeScenario =
	| "default"
	| "empty"
	| "providerDown"
	| "sourceRevoked"
	| "prompts"
	| "code"
	| "behalf"
	| "images"
	| "rules";

export const FAKE_SCENARIOS: readonly FakeScenario[] = [
	"default",
	"empty",
	"providerDown",
	"sourceRevoked",
	"prompts",
	"code",
	"behalf",
	"images",
	"rules",
];

/**
 * A choice with a long command in its summary and a fenced block in its
 * details (APP-1995), inline code in its question and a long value that ends
 * a sentence (APP-2013).
 */
function codeItem(now: number): Item {
	return {
		id: "it_code_b4ckf1",
		displayId: "b4ckf1",
		section: "choice",
		kind: "choice",
		title: "Backfill nu of na de release?",
		question: "Wanneer draaien we `migrations:backfillUsage` op `dev`?",
		why: "De backfill raakt alle accounts op dev; jij kiest het moment.",
		summary:
			"De migratie staat klaar. Draai `pnpm exec convex run migrations:backfillUsage --batch 50` op dev om hem te testen, of wacht tot na de release.",
		details: [
			"## Zo test je hem",
			"```sh",
			"pnpm install --frozen-lockfile",
			"pnpm exec convex run migrations:backfillUsage --batch 50 \\",
			"  && pnpm exec convex run migrations:checkUsage",
			"```",
			"Kort: `pnpm verify` blijft groen.",
			"Bestaande data blijft in `usage_by_account_and_day_and_updatedAt`.",
		].join("\n"),
		options: [{ label: "Nu" }, { label: "Na de release" }],
		app: "helm",
		refs: [],
		blocksWork: false,
		status: "open",
		createdAt: now - 35 * 60_000,
		version: 1,
		origin: { type: "mcp", client: "T3" },
	};
}

/**
 * A PR hand-off with screenshots (APP-1836), for the image viewer: three
 * that load and one image link that never does.
 */
function imagesItem(now: number): Item {
	return {
		id: "merge-screens",
		displayId: "m3rg3s",
		section: "merge",
		kind: "merge",
		title: "Nieuwe inboxkaart mergen",
		question: "Mergen?",
		why: "De kaart verandert wat je elke dag ziet.",
		summary: "De inboxkaart toont nu de wachttijd en het aantal issues.",
		details: [
			"Voor en na:",
			"![Voor](https://picsum.photos/id/1015/1200/800)",
			"![Na, licht](https://picsum.photos/id/1016/800/1600)",
			"![Na, donker](https://picsum.photos/id/1018/1200/800)",
		].join("\n"),
		options: [{ label: "Mergen" }, { label: "Niet nu" }],
		links: [{ label: "Telefoon", url: "https://example.com/helm/missing.png" }],
		app: "helm",
		refs: [],
		blocksWork: false,
		status: "open",
		createdAt: now - 25 * 60_000,
		version: 1,
		origin: { type: "mcp", client: "T3" },
	};
}

/**
 * Claude Code prompts (APP-1838, APP-1897): a permission and a plan waiting,
 * and a permission the terminal answered first. Fields and Dutch text as
 * `convex/prompts.ts` posts them.
 */
function promptItems(now: number): Item[] {
	const m = MESSAGES.nl.prompt;
	const session = {
		kind: "thread" as const,
		provider: "claude",
		externalId: "session-app-1897",
		url: "",
	};
	const permission = (
		id: string,
		details: string,
		extra: Partial<Item> = {},
	): Item => ({
		id,
		// No issue ref: rows show a short id, as convex-mapping.ts does.
		displayId: id.slice(-6),
		section: "choice",
		kind: "permission",
		title: m.permission.titleCommand,
		question: m.permission.question,
		why: m.permission.why,
		summary: "Bash · ~/Developer/helm",
		details,
		options: [
			{ label: m.permission.allow, consequence: m.permission.allowConsequence },
			{ label: m.permission.deny, consequence: m.permission.denyConsequence },
		],
		app: "helm",
		refs: [session],
		blocksWork: true,
		status: "open",
		createdAt: now - 3 * 60_000,
		version: 1,
		origin: { type: "mcp", client: "Claude Code" },
		...extra,
	});
	return [
		permission(
			"it_prompt_q8m4b2",
			"pnpm exec vitest run packages/core/src/model.test.ts --reporter=verbose && pnpm --filter @helm/mobile test",
		),
		permission("it_prompt_k2p9x7", "", {
			kind: "plan",
			title: m.plan.title,
			question: m.plan.question,
			why: m.plan.why,
			summary: undefined,
			details:
				'## Inboxrijen voor prompts\n\n1. Toon de opdracht of de eerste planregel in de rij.\n2. Voeg `promptPreview` toe aan `@helm/core/model`:\n\n```ts\nexport function promptPreview(item: PromptItem) {\n  if (item.kind === "permission") {\n    return firstLine(item.details);\n  }\n  return firstProse(item.details) ?? firstCode(item.details);\n}\n```',
			options: [
				{ label: m.plan.approve, consequence: m.plan.approveConsequence },
				{ label: m.plan.change, consequence: m.plan.changeConsequence },
				{ label: m.plan.askBack, consequence: m.plan.askBackConsequence },
			],
			createdAt: now - 8 * 60_000,
		}),
		permission(
			"it_prompt_t5r3w1",
			"git push origin feat/app-1838-plugin-follow-ups",
			{
				status: "resolved",
				outcome: "answeredElsewhere",
				closedAt: now - 60_000,
				createdAt: now - 2 * 60_000,
			},
		),
	];
}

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
		refs: answer.item.refs,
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
		rules:
			scenario === "empty"
				? []
				: [
						{
							_id: "rule_design" as Rule["_id"],
							name: "Ontwerp voor Helm",
							answerer: { type: "agent", clientId: "ag_t3", name: "T3 Code" },
							match: { sections: ["design"], maxTier: "high", apps: ["Helm"] },
							allowHighMerge: false,
							enabled: true,
							createdAt: now - 5 * DAY,
							updatedAt: now - 5 * DAY,
						},
					],
		ruleReviews: {},
		reversedAnswers: [],
		unreachableProvider: null,
		sources: sources(now),
		setup: { [SETUP_ITEM_ID]: fakeSetup() },
	};
	const failing = (error: SourceView["lastError"]) =>
		base.sources.map((source, index) =>
			index === 1 ? { ...source, lastError: error } : source,
		);
	if (scenario === "empty")
		return { ...base, items: [], answers: [], sources: [], setup: {} };
	if (scenario === "providerDown")
		return {
			...base,
			unreachableProvider: "Linear",
			sources: failing("unreachable"),
		};
	if (scenario === "prompts")
		return { ...base, items: [...promptItems(now), ...base.items] };
	if (scenario === "code")
		return { ...base, items: [codeItem(now), ...base.items] };
	if (scenario === "images")
		return { ...base, items: [imagesItem(now), ...base.items] };
	if (scenario === "behalf") {
		const behalf = behalfState(now);
		return {
			...base,
			items: [...behalf.items, ...base.items],
			answers: [...behalf.answers, ...base.answers],
			reversedAnswers: behalf.reversedAnswers,
			rules: [...base.rules, ...behalf.rules],
		};
	}
	if (scenario === "rules") {
		const behalf = behalfState(now);
		const rules = rulesState(now);
		return {
			...base,
			items: [...rules.items, ...behalf.items, ...base.items],
			answers: [...rules.answers, ...behalf.answers, ...base.answers],
			reversedAnswers: behalf.reversedAnswers,
			rules: [...base.rules, ...behalf.rules],
			ruleReviews: rules.ruleReviews,
		};
	}
	if (scenario === "sourceRevoked")
		return {
			...base,
			connections: {
				...base.connections,
				connections: base.connections.connections.map((connection) =>
					connection.id === "c_linear"
						? { ...connection, status: "revoked", revokedAt: now - HOUR }
						: connection,
				),
			},
			sources: failing("revoked"),
		};
	return base;
}

const RULE_HOE = { id: "rule_hoe", name: "HoE: kleine merges en keuzes" };
const RULE_WAIT = { id: "rule_wait", name: "Advies na 4 uur" };
const HOE = { clientId: "ag_hoe", name: "Claude HoE" };

/** An answered item and its snapshot in one go, for the `behalf` scenario. */
function answered(
	item: Omit<Item, "status" | "blocksWork" | "version"> & { version?: number },
): Item {
	return { blocksWork: false, version: 2, ...item, status: "answered" };
}

function snapshot(item: Item): Answer["item"] {
	return {
		title: item.title,
		displayId: item.displayId,
		refs: item.refs,
		section: item.section,
		kind: item.kind,
		app: item.app,
		options: item.options,
		recommended: item.recommended,
		version: item.version,
		createdAt: item.createdAt,
	};
}

/** Answers on your behalf and default answers (APP-1623), N1–N7 and D1–D3. */
function behalfState(
	now: number,
): Pick<FakeState, "items" | "answers" | "reversedAnswers" | "rules"> {
	const merge = answered({
		id: "it_behalf_merge",
		displayId: "APP-1360",
		section: "merge",
		kind: "merge",
		title: "Gather: ingrediënten sorteren op gang",
		question: "Mergen op 9f3c1e2?",
		options: [
			{
				label: "Mergen",
				merges: true,
				consequence: "De agent merget 9f3c1e2.",
			},
			{ label: "Niet nu", consequence: "De PR blijft open." },
		],
		recommended: 0,
		app: "Gather",
		refs: [linear("APP-1360"), pr("AppElent/gather", 212, "9f3c1e2")],
		tier: "low",
		createdAt: now - 3 * HOUR,
		origin: { type: "mcp", client: "T3 Code" },
	});
	const exportChoice = answered({
		id: "it_behalf_export",
		displayId: "APP-1399",
		section: "choice",
		kind: "choice",
		title: "Helm: CSV of JSON export?",
		question: "Welk formaat voor de export?",
		options: [
			{ label: "CSV", consequence: "Opent in elke spreadsheet." },
			{ label: "JSON", consequence: "Houdt de structuur van je data." },
		],
		recommended: 1,
		app: "Helm",
		refs: [linear("APP-1399")],
		tier: "low",
		createdAt: now - 7 * HOUR,
		origin: { type: "mcp", client: "Claude (factory)" },
		defaultAnswer: { afterMinutes: 240, ruleId: RULE_WAIT.id },
	});
	const copySets = answered({
		id: "it_behalf_sets",
		displayId: "APP-1385",
		section: "merge",
		kind: "merge",
		title: "Foundry: sets kopiëren",
		question: "Mergen op 4be01a7?",
		options: [
			{
				label: "Mergen",
				merges: true,
				consequence: "De agent merget 4be01a7.",
			},
			{ label: "Niet nu", consequence: "De PR blijft open." },
		],
		recommended: 0,
		app: "Foundry",
		refs: [linear("APP-1385"), pr("AppElent/foundry", 88, "4be01a7")],
		tier: "low",
		version: 3,
		createdAt: now - 9 * HOUR,
		origin: { type: "mcp", client: "T3 Code" },
	});
	const running: Item = {
		id: "it_behalf_week",
		displayId: "APP-1402",
		section: "choice",
		kind: "choice",
		title: "Foundry: weekoverzicht standaard op maandag?",
		question: "Week laten beginnen op maandag of zondag?",
		why: "Het is een productkeuze: de meeste gebruikers zitten in Europa, maar Strava begint op zondag.",
		options: [
			{ label: "Maandag", consequence: "ISO-week, zoals de rest van de app." },
			{ label: "Zondag", consequence: "Zoals Strava." },
		],
		recommended: 0,
		app: "Foundry",
		refs: [linear("APP-1402")],
		tier: "low",
		blocksWork: false,
		status: "open",
		createdAt: now - 2 * HOUR,
		version: 1,
		origin: { type: "mcp", client: "Claude (factory)" },
		defaultAnswer: {
			afterMinutes: 240,
			at: now + 2 * HOUR,
			ruleId: RULE_WAIT.id,
		},
	};
	const ignored: Item = {
		...running,
		id: "it_behalf_units",
		displayId: "APP-1404",
		title: "Foundry: kilo of pond als standaard?",
		question: "Welke eenheid toont de app standaard?",
		why: "Raakt elk gewicht in de app.",
		options: [
			{ label: "Kilo", consequence: "Zoals in Europa." },
			{ label: "Pond", consequence: "Zoals in de VS." },
		],
		refs: [linear("APP-1404")],
		app: "Foundry",
		createdAt: now - 90 * 60_000,
		defaultAnswer: { afterMinutes: 60, ignored: "noRule" },
	};
	const delivered = (id: string, at: number) => [
		{
			id,
			action: "callback.notify" as const,
			target: "Callback T3 factory",
			state: "done" as const,
			at,
			result: "200 OK",
		},
	];
	const reversedOld: Answer = {
		id: "an_behalf_sets_agent",
		itemId: copySets.id,
		item: snapshot(copySets),
		choice: "Mergen",
		choiceIndex: 0,
		via: "delegate",
		delegate: HOE,
		rule: RULE_HOE,
		reversed: true,
		note: "CI groen, risico laag.",
		headSha: "4be01a7",
		at: now - 6 * HOUR,
		deliveries: [],
	};
	return {
		items: [running, ignored, merge, exportChoice, copySets],
		answers: [
			{
				id: "an_behalf_merge",
				itemId: merge.id,
				item: snapshot(merge),
				choice: "Mergen",
				choiceIndex: 0,
				via: "delegate",
				delegate: HOE,
				rule: RULE_HOE,
				note: "CI groen, 3 bestanden, risico laag, het ontwerp is goedgekeurd (APP-1360).",
				headSha: "9f3c1e2",
				at: now - 70 * 60_000,
				pulledViaMcpAt: now - 69 * 60_000,
				deliveries: delivered("d_behalf_1", now - 70 * 60_000),
			},
			{
				id: "an_behalf_export",
				itemId: exportChoice.id,
				item: snapshot(exportChoice),
				choice: "JSON",
				choiceIndex: 1,
				via: "default",
				rule: RULE_WAIT,
				at: now - 3 * HOUR,
				ack: {
					outcome: "done",
					result: "export gebouwd",
					at: now - 3 * HOUR + 10 * 60_000,
				},
				deliveries: delivered("d_behalf_2", now - 3 * HOUR),
			},
			{
				id: "an_behalf_sets_you",
				itemId: copySets.id,
				item: snapshot(copySets),
				choice: "Niet nu",
				choiceIndex: 1,
				via: "app",
				reverses: reversedOld.id,
				note: "Eerst de lege lijst testen.",
				at: now - 5 * HOUR,
				deliveries: delivered("d_behalf_3", now - 5 * HOUR),
			},
		],
		reversedAnswers: [reversedOld],
		rules: [
			{
				_id: RULE_HOE.id as Rule["_id"],
				name: RULE_HOE.name,
				answerer: { type: "agent", ...HOE },
				match: { sections: ["merge", "choice"], maxTier: "low" },
				allowHighMerge: false,
				enabled: true,
				createdAt: now - 10 * DAY,
				updatedAt: now - 10 * DAY,
			},
			{
				_id: RULE_WAIT.id as Rule["_id"],
				name: RULE_WAIT.name,
				answerer: { type: "default", afterMinutes: 240 },
				match: { sections: ["choice"], maxTier: "med" },
				allowHighMerge: false,
				enabled: true,
				createdAt: now - 10 * DAY,
				updatedAt: now - 10 * DAY,
			},
		],
	};
}

export const RULE_REVIEW_ITEM_ID = "it_rule_review";

/**
 * Stats per rule and the weekly suggestion (APP-1624, K1): four quiet weeks
 * of HoE answers, and an open suggestion to widen it to risk medium.
 */
function rulesState(
	now: number,
): Pick<FakeState, "items" | "answers" | "ruleReviews"> {
	const history: Answer[] = [2, 3, 4, 8, 9, 10, 11, 12, 15, 16, 22].map(
		(daysAgo, index) => ({
			id: `an_hoe_${index}`,
			itemId: `it_hoe_${index}`,
			item: {
				title: `Gather: keuze ${index + 1} in de weekplanning`,
				displayId: `APP-${1500 + index}`,
				refs: [],
				section: "choice",
				kind: "choice",
				app: "Gather",
			},
			via: "delegate",
			delegate: HOE,
			rule: RULE_HOE,
			choice: "Zoals voorgesteld",
			choiceIndex: 0,
			at: now - daysAgo * DAY,
			deliveries: [],
		}),
	);
	const monday = now - DAY;
	const match = { sections: ["merge", "choice"], maxTier: "low" } as const;
	const review: Item = {
		id: RULE_REVIEW_ITEM_ID,
		displayId: "regel",
		section: "choice",
		kind: "ruleReview",
		title: `Weekvoorstel: ${RULE_HOE.name}`,
		question: "Deze regel houden, verruimen of inperken?",
		why: "Met deze regel antwoorden agents namens jou. Alleen jij past hem aan.",
		options: [
			{ label: "Verruim: tot risico middel" },
			{ label: "Houden", consequence: "Er verandert niets." },
			{ label: "Uitzetten", consequence: "De regel gaat uit." },
		],
		recommended: 0,
		refs: [],
		blocksWork: false,
		status: "open",
		createdAt: monday,
		version: monday,
		origin: { type: "mcp", client: "Helm" },
	};
	return {
		items: [review],
		answers: history,
		ruleReviews: {
			[RULE_REVIEW_ITEM_ID]: {
				itemId: RULE_REVIEW_ITEM_ID,
				ruleId: RULE_HOE.id,
				week: "",
				stats: { answered: 5, reversed: 0, quietWeeks: 4 },
				before: { sections: [...match.sections], maxTier: match.maxTier },
				proposal: {
					op: "widen",
					match: { sections: [...match.sections], maxTier: "med" },
				},
				state: "open",
				ruleUpdatedAt: now - 10 * DAY,
				createdAt: monday,
				updatedAt: monday,
			},
		},
	};
}
