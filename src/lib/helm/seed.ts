import type { RuleReviewView } from "@helm/core/rule-review";
import type { SetupProposal } from "@helm/core/setup";
import type {
	Answer,
	Connection,
	Device,
	Item,
	ItemNote,
	McpAgent,
	PrStatus,
	Ref,
	Route,
	SectionKey,
	Settings,
	TriageIssue,
} from "@helm/core/view";
import type { Rule } from "./api";

/**
 * Demo data for the in-memory fake (until APP-1048 lands), shaped like the
 * approved canvas so every state can be seen. Item text is Dutch, as an
 * agent writes it for a Dutch user; Helm never translates it.
 */
/** A rule as stored; the fake adds its stats when it reads. */
export type RuleRow = Omit<Rule, "stats">;

export type HelmState = {
	items: Item[];
	issues: TriageIssue[];
	/** Live issues that match a section but have no item yet. */
	unasked: (TriageIssue & { section: SectionKey })[];
	prStatus: Record<string, PrStatus>;
	answers: Answer[];
	dismissedFailures: string[];
	connections: Connection[];
	agents: McpAgent[];
	routes: Route[];
	settings: Settings;
	devices: Device[];
	issuesReachable: boolean;
	/** Setup proposals (APP-1176). */
	setup: SetupProposal[];
	/** Notes without an answer (APP-1833). */
	notes?: ItemNote[];
	/** Rules for "Namens jou" (APP-1376); the fake starts with none. */
	rules?: RuleRow[];
	/** Weekly rule suggestions (APP-1624); `rule` and `stale` are live in the fake. */
	ruleReviews?: Omit<RuleReviewView, "rule" | "stale">[];
	/** Answers on the user's behalf that the user reversed (APP-1623). */
	reversedAnswers?: Answer[];
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const issue = (id: string, state = "In Review"): Ref => ({
	kind: "issue",
	provider: "linear",
	externalId: id,
	url: `https://linear.app/appelent/issue/${id}`,
	state,
});
const pr = (repo: string, n: number, headSha: string): Ref => ({
	kind: "pr",
	provider: "github",
	externalId: String(n),
	url: `https://github.com/AppElent/${repo}/pull/${n}`,
	repo: `AppElent/${repo}`,
	headSha,
});
const thread: Ref = {
	kind: "thread",
	provider: "t3",
	externalId: "thread",
	url: "t3-thread://v2/local/thread",
	note: "wacht op jou",
};

const T3 = { type: "mcp", client: "T3 Code" } as const;
const HOE = { type: "mcp", client: "OpenBot · Head of Engineering" } as const;

function mergeItem(
	now: number,
	id: string,
	title: string,
	n: number,
	sha: string,
	hoursAgo: number,
	extra: Partial<Item> = {},
): Item {
	return {
		id,
		origin: T3,
		section: "merge",
		kind: "merge",
		title,
		app: "Gather",
		why: "Na een merge gaat dit door tot productie. Dat doet de fabriek alleen na jouw ja.",
		question: `PR #${n} mergen op \`${sha}\`?`,
		summary: "Alle checks zijn groen na de rebase op main.",
		details: `- ${10 + (n % 7)} checks groen\n- ${3 + (n % 5)} bestanden\n- geen migratie`,
		options: [
			{
				id: "merge",
				label: "Mergen",
				consequence: `Squash-merge #${n} op ${sha}, door tot productie.`,
			},
			{
				id: "later",
				label: "Niet nu",
				consequence: "De PR blijft open. Zet in je notitie wat eerst moet.",
			},
		],
		recommended: "merge",
		links: [{ label: "Preview", url: `https://gather-pr-${n}.appelent.dev` }],
		refs: [issue(id.toUpperCase()), pr("gather", n, sha), thread],
		hasCallback: true,
		blocksWork: false,
		status: "open",
		createdAt: now - hoursAgo * HOUR,
		...extra,
	};
}

export function demoState(now: number): HelmState {
	const items: Item[] = [
		{
			id: "app-10",
			origin: HOE,
			section: "release",
			kind: "release",
			title: "Gather naar de App Store",
			app: "Gather",
			why: "Een release naar de App Store is voor iedereen zichtbaar en niet terug te draaien.",
			question: "Mag Gather nu naar productie en de App Store?",
			summary: "Build 1.4.0 (212) staat in TestFlight en is door de checks.",
			options: [
				{
					id: "release",
					label: "Uitrollen",
					consequence: "Productie-deploy en inzending bij Apple.",
				},
				{ id: "later", label: "Later", consequence: "Blijft in TestFlight." },
				{
					id: "no",
					label: "Niet doen",
					consequence: "De agent stopt deze release.",
				},
			],
			recommended: "release",
			links: [],
			refs: [issue("APP-10", "In Progress")],
			hasCallback: false,
			blocksWork: false,
			status: "open",
			createdAt: now - 10 * DAY - 3 * HOUR,
		},
		{
			id: "app-19",
			origin: HOE,
			section: "hands",
			kind: "hands",
			title: "App Store Connect en Apple-sleutels klaarzetten",
			app: "Gather",
			why: "Alleen jij kunt inloggen bij Apple; dit kan niet via MCP.",
			question: "Kan nu al, zonder dat Gather naar de store gaat.",
			summary: "Nodig voor elke volgende iOS-release.",
			details:
				"1. Open App Store Connect › Gebruikers en toegang › Sleutels.\n2. Maak een sleutel met de rol App Manager.\n3. Zet hem in Infisical: `infisical secrets set ASC_API_KEY --path /gather`\n4. Antwoord hier met Gedaan.",
			options: [
				{ id: "done", label: "Gedaan" },
				{ id: "t3", label: "Laat T3 het doen" },
				{ id: "problem", label: "Probleem" },
				{ id: "later", label: "Later" },
			],
			recommended: "done",
			links: [
				{
					label: "App Store Connect",
					url: "https://appstoreconnect.apple.com",
				},
			],
			refs: [issue("APP-19", "Todo")],
			hasCallback: false,
			blocksWork: true,
			estimateMinutes: 25,
			status: "open",
			createdAt: now - 10 * DAY - HOUR,
		},
		{
			id: "app-14",
			origin: HOE,
			section: "release",
			kind: "release",
			title: "Fairway naar de App Store",
			app: "Fairway",
			why: "Een release naar de App Store is voor iedereen zichtbaar.",
			question: "Mag Fairway nu naar de App Store?",
			options: [
				{ id: "release", label: "Uitrollen" },
				{ id: "later", label: "Later" },
				{ id: "no", label: "Niet doen" },
			],
			recommended: "release",
			links: [],
			refs: [issue("APP-14", "In Progress")],
			hasCallback: false,
			blocksWork: false,
			status: "open",
			createdAt: now - 9 * DAY - 5 * HOUR,
		},
		{
			id: "app-505",
			origin: T3,
			section: "test",
			kind: "test",
			title: "Fairway web: inloggen met testaccount",
			app: "Fairway",
			why: "De Clerk-testmodus werkt niet in de preview; dit moet met een echt toestel.",
			question: "Gebouwd en klaar om op je toestel te testen.",
			options: [
				{
					id: "works",
					label: "Werkt",
					consequence: "De agent maakt de PR klaar voor review.",
				},
				{
					id: "problem",
					label: "Probleem",
					consequence: "Zet in je notitie wat er misgaat.",
				},
				{ id: "later", label: "Later" },
			],
			recommended: "works",
			links: [{ label: "Preview", url: "https://fairway-pr-88.appelent.dev" }],
			// A test round covers several issues (APP-1993).
			refs: [
				issue("APP-505", "In Review"),
				issue("APP-506", "In Review"),
				issue("APP-507", "Todo"),
				issue("APP-508", "Todo"),
				thread,
			],
			hasCallback: true,
			blocksWork: false,
			estimateMinutes: 5,
			status: "open",
			createdAt: now - 9 * DAY - 2 * HOUR,
		},
		{
			id: "app-54",
			origin: HOE,
			section: "release",
			kind: "release",
			title: "Foundry 1.0 naar de App Store",
			app: "Foundry",
			why: "Een release naar de App Store is voor iedereen zichtbaar.",
			question: "Mag Foundry 1.0 nu naar de App Store?",
			options: [
				{ id: "release", label: "Uitrollen" },
				{ id: "later", label: "Later" },
				{ id: "no", label: "Niet doen" },
			],
			recommended: "release",
			links: [],
			refs: [issue("APP-54", "In Progress")],
			hasCallback: false,
			blocksWork: false,
			status: "open",
			createdAt: now - 9 * DAY - HOUR,
		},
		{
			id: "app-736",
			origin: T3,
			section: "choice",
			kind: "choice",
			title: "Foundry web: toestemming bij aanmelden",
			app: "Foundry",
			why: "Juridische tekst; de agent kiest dit niet zelf.",
			question:
				"Nu toestemming vragen voor voorwaarden en privacy, of pas bij de eerste export?",
			options: [
				{
					id: "now",
					label: "Bij aanmelden",
					consequence: "Eén extra vinkje in de aanmelding.",
				},
				{
					id: "export",
					label: "Bij eerste export",
					consequence: "Aanmelden blijft kort; export vraagt het later.",
				},
			],
			links: [],
			refs: [issue("APP-736", "Todo"), thread],
			hasCallback: true,
			blocksWork: false,
			status: "open",
			createdAt: now - 6 * DAY - 4 * HOUR,
		},
		{
			id: "app-642",
			origin: T3,
			section: "hands",
			kind: "hands",
			title: "Client secret van Gather TV dev opnieuw maken",
			app: "Gather",
			why: "Het geheim staat in een sessielog; alleen jij kunt het in de Clerk-console vervangen.",
			question: "De oude waarde staat in een sessielog.",
			details:
				"1. Open de Clerk-console van de dev-instantie.\n2. Maak een nieuw client secret voor Gather TV.\n3. `infisical secrets set CLERK_TV_SECRET --path /gather`",
			options: [
				{ id: "done", label: "Gedaan" },
				{ id: "t3", label: "Laat T3 het doen" },
				{ id: "problem", label: "Probleem" },
				{ id: "later", label: "Later" },
			],
			recommended: "done",
			links: [],
			refs: [
				issue("APP-642", "Todo"),
				{
					kind: "thread",
					provider: "t3",
					externalId: "thr-642",
					url: "t3-thread://v2/local/thr-642",
				},
			],
			hasCallback: false,
			blocksWork: false,
			estimateMinutes: 2,
			status: "open",
			createdAt: now - 6 * DAY - 2 * HOUR,
		},
		{
			id: "app-219",
			origin: T3,
			section: "choice",
			kind: "choice",
			title: "Foundry: waar komt RPE bij een set?",
			app: "Foundry",
			why: "Een ontwerpkeuze die je elke training ziet.",
			question: 'Nu achter "Meer". Advies: vaste kolom naast reps.',
			options: [
				{
					id: "column",
					label: "Vaste kolom",
					consequence: "Altijd zichtbaar; de rij wordt iets breder.",
				},
				{ id: "more", label: "Achter Meer", consequence: "Blijft zoals nu." },
			],
			recommended: "column",
			links: [],
			refs: [issue("APP-219", "Todo")],
			hasCallback: false,
			blocksWork: false,
			status: "open",
			createdAt: now - 3 * DAY - 5 * HOUR,
		},
		{
			id: "fb-41",
			origin: { type: "pull", provider: "sentry" },
			section: "feedback",
			kind: "feedback",
			title: "Export naar CSV mist de datum",
			app: "Foundry",
			why: "Gebruikersfeedback; jij beslist of het werk wordt.",
			question: '"Bij export staat de datum er niet bij, alleen de oefening."',
			options: [
				{ id: "do", label: "Doen", consequence: "Wordt een issue in Foundry." },
				{
					id: "no",
					label: "Niet doen",
					consequence: "Feedback wordt genegeerd in Sentry.",
				},
				{ id: "later", label: "Later" },
			],
			recommended: "do",
			links: [],
			refs: [
				{
					kind: "error",
					provider: "sentry",
					externalId: "FOUNDRY-3K",
					url: "https://appelent.sentry.io/feedback",
				},
			],
			hasCallback: false,
			blocksWork: false,
			status: "open",
			createdAt: now - 3 * DAY - 2 * HOUR,
		},
		{
			id: "app-761",
			origin: T3,
			section: "design",
			kind: "datamodel",
			title: "Notities: index op vastgezette notities",
			app: "Gather",
			tier: "low",
			why: "Een wijziging in het schema van productie vraagt jouw akkoord.",
			question:
				"Mag de nieuwe index `by_group_and_pinned_and_deletedAt_and_updatedAt` op `notes` gebouwd worden?",
			summary:
				"Bestaande data: verandert niet. Convex bouwt de index bij de volgende deploy; er is geen migratie.\nVastgezette notities worden nu per groep met een filter opgezocht. Met de index laadt de lijst direct, ook bij honderden notities.",
			options: [
				{
					id: "build",
					label: "Bouwen",
					consequence:
						"De index komt in het schema en gaat mee met de volgende deploy.",
				},
				{
					id: "later",
					label: "Niet nu",
					consequence:
						"De lijst blijft werken zoals nu, trager bij veel notities.",
				},
			],
			recommended: "build",
			links: [],
			refs: [
				{
					kind: "design",
					provider: "github",
					externalId: "datamodel",
					url: "https://github.com/AppElent/gather",
				},
				pr("gather", 702, "51d0c3e"),
				issue("APP-761", "In Review"),
				thread,
			],
			hasCallback: true,
			blocksWork: true,
			status: "open",
			createdAt: now - 25 * HOUR,
		},
		mergeItem(
			now,
			"app-333",
			"Herinneringen bij afspraken",
			711,
			"eba57b54",
			26,
			{
				blocksWork: true,
				question: "PR #711 opnieuw mergen op `eba57b54`?",
				summary:
					"Afspraken krijgen een herinnering 15 minuten en 1 uur van tevoren. Na de rebase op main zijn alle checks weer groen.",
			},
		),
		mergeItem(
			now,
			"app-343",
			"Agenda toont maaltijden en taken",
			707,
			"3f2a1c9",
			26,
		),
		mergeItem(now, "app-356", "Groep verlaten", 715, "a07c4d1", 22),
		mergeItem(now, "app-361", "Gedeelde kosten", 718, "c88e210", 20),
		{
			...mergeItem(
				now,
				"app-740",
				"Foundry: sets dupliceren",
				233,
				"77ab02e",
				5,
			),
			app: "Foundry",
			refs: [issue("APP-740"), pr("foundry", 233, "77ab02e")],
			hasCallback: false,
		},
		demoSetupItem(now),
	];

	const issues: TriageIssue[] = [
		{
			id: "t-832",
			provider: "linear",
			externalId: "APP-832",
			url: "https://linear.app/appelent/issue/APP-832",
			title: "Arcade 2FA sign-in: live check met een echt toestel",
			reason: "Gaat pas door na jouw ja op de PR",
			scope: "triaged",
			app: "Arcade Club",
			priority: "low",
			risk: "high",
			type: "improvement",
			unsure: "riskVsPriority",
			waitsOnUser: false,
			createdAt: now - 6 * DAY,
		},
		{
			id: "t-1044",
			provider: "linear",
			externalId: "APP-1044",
			url: "https://linear.app/appelent/issue/APP-1044",
			title: "Convex-fouten in de client komen niet in Sentry",
			reason: "Triage is niet compleet",
			scope: "triaged",
			priority: "medium",
			risk: "med",
			type: "improvement",
			unsure: "noApp",
			waitsOnUser: false,
			createdAt: now - 30 * HOUR,
		},
		{
			id: "t-1014",
			provider: "linear",
			externalId: "APP-1014",
			url: "https://linear.app/appelent/issue/APP-1014",
			title: "Clerk: betaalde functies uitzetten in dev en staging",
			reason: "Een agent stopte hier en wacht op jouw besluit",
			scope: "triaged",
			app: "Developer Home",
			priority: "high",
			risk: "med",
			unsure: "waitsOnYou",
			waitsOnUser: true,
			createdAt: now - 4 * DAY,
		},
		{
			id: "t-1047",
			provider: "linear",
			externalId: "APP-1047",
			url: "https://linear.app/appelent/issue/APP-1047",
			title: "Helm 0: scaffold AppElent/helm",
			reason: "Wacht op jouw besluit; app ontbreekt",
			scope: "triaged",
			priority: "urgent",
			risk: "med",
			type: "feature",
			unsure: "noApp",
			waitsOnUser: true,
			createdAt: now - 10 * HOUR,
		},
		...[
			[
				"APP-1031",
				"Gather: boodschappenlijst sorteren op winkel",
				"Gather",
				"medium",
				"low",
				"feature",
			],
			[
				"APP-1025",
				"Foundry: grafiek voor 1RM per oefening",
				"Foundry",
				"low",
				"low",
				"feature",
			],
			[
				"APP-1019",
				"Fairway: scorekaart offline bewaren",
				"Fairway",
				"high",
				"med",
				"bug",
			],
			[
				"APP-1012",
				"Developer Home: runbook voor Helm",
				"Developer Home",
				"low",
				"low",
				"chore",
			],
		].map(
			([id, title, app, priority, risk, type], index): TriageIssue => ({
				id: `t-${id}`,
				provider: "linear",
				externalId: id as string,
				url: `https://linear.app/appelent/issue/${id}`,
				title: title as string,
				reason: "Getrieerd door de agent",
				scope: "triaged",
				app,
				priority: priority as TriageIssue["priority"],
				risk: risk as TriageIssue["risk"],
				type: type as TriageIssue["type"],
				waitsOnUser: false,
				createdAt: now - (2 + index * 3) * DAY,
			}),
		),
		{
			id: "t-g12",
			provider: "github",
			externalId: "GATHER-12",
			url: "https://github.com/AppElent/gather/issues/12",
			title: "Pushmeldingen komen dubbel binnen",
			reason: "Geen label dat bij een app past",
			scope: "new",
			waitsOnUser: false,
			createdAt: now - 7 * HOUR,
		},
	];

	const failedAt = now - 2 * HOUR;
	const answers: Answer[] = [
		{
			id: "ans-350",
			itemId: "app-350",
			item: {
				title: "Notities: regels naar boodschappen",
				section: "merge",
				app: "Gather",
				refs: [issue("APP-350", "Done")],
				options: [{ id: "merge", label: "Mergen" }],
			},
			choice: "Mergen",
			choiceIndex: 0,
			at: now - 40 * 60_000,
			deliveries: [
				{
					id: "d1",
					action: "issue.comment",
					provider: "linear",
					target: "Linear",
					state: "done",
					at: now - 39 * 60_000,
					result: "Opmerking op APP-350",
				},
				{
					id: "d2",
					action: "callback.notify",
					provider: "webhook",
					target: "OpenBot",
					state: "done",
					at: now - 39 * 60_000,
					result: "200 OK",
				},
			],
			pulledViaMcpAt: now - 38 * 60_000,
		},
		{
			id: "ans-g8",
			itemId: "gather-8",
			item: {
				title: "Add household chores module",
				section: "choice",
				app: "Gather",
				refs: [
					{
						kind: "issue",
						provider: "github",
						externalId: "GATHER-8",
						url: "https://github.com/AppElent/gather/issues/8",
					},
				],
				options: [{ id: "later", label: "Later" }],
			},
			choice: "Later",
			choiceIndex: 0,
			at: now - 62 * 60_000,
			deliveries: [
				{
					id: "d3",
					action: "issue.comment",
					provider: "github",
					target: "GitHub",
					state: "pending",
					at: now - 62 * 60_000,
				},
			],
		},
		{
			id: "ans-343",
			itemId: "app-343",
			item: {
				title: "Agenda toont maaltijden en taken",
				section: "merge",
				app: "Gather",
				// Several issues: rows and banners say "APP-343 +2" (APP-2003).
				refs: [issue("APP-343"), issue("APP-344"), issue("APP-345")],
				options: [{ id: "merge", label: "Mergen" }],
			},
			choice: "Mergen",
			choiceIndex: 0,
			headSha: "3f2a1c9",
			at: failedAt,
			deliveries: [
				{
					id: "d4",
					action: "issue.comment",
					provider: "linear",
					target: "Linear",
					state: "done",
					at: failedAt,
					result: "Opmerking op APP-343",
				},
				{
					id: "d5",
					action: "callback.notify",
					provider: "webhook",
					target: "OpenBot",
					state: "failed",
					at: failedAt + 15 * 60_000,
					lastError:
						"GitHub weigerde de merge: de PR veranderde na je ja (nu 9c1e0a2).",
				},
			],
		},
		{
			id: "ans-298",
			itemId: "app-298",
			item: {
				title: "Foundry: kilo's of ponden als standaard",
				section: "choice",
				app: "Foundry",
				// No issue: History names it by its title alone (APP-2003).
				refs: [],
				options: [{ id: "kg", label: "Kilo's" }],
			},
			choice: "Kilo's",
			choiceIndex: 0,
			note: "Ponden alleen als instelling.",
			at: now - 27 * HOUR,
			deliveries: [],
			pulledViaMcpAt: now - 26 * HOUR,
		},
		{
			// Triaged writes fields directly in the issue: no route, so no deliveries.
			id: "ans-1096",
			itemId: "app-1096",
			item: {
				title: "Helm: Nieuw en Triaged vullen vanuit Linear",
				section: "triaged",
				app: "Developer Home",
				refs: [issue("APP-1096", "Triaged")],
				options: [{ id: "confirm", label: "Klopt" }],
			},
			choice: "Klopt",
			choiceIndex: 0,
			at: now - 28 * HOUR,
			deliveries: [],
		},
	];

	return {
		items,
		issues,
		unasked: [
			{
				id: "t-1046",
				provider: "linear",
				externalId: "APP-1046",
				url: "https://linear.app/appelent/issue/APP-1046",
				title: "Helm design: inbox, 9 secties, item, instellingen",
				reason: "needs-design · Designer werkt eraan",
				scope: "triaged",
				app: "Developer Home",
				waitsOnUser: false,
				createdAt: now - 2 * HOUR,
				section: "design",
			},
		],
		prStatus: {
			"app-333": { ci: "passing", mergeable: true, head: "eba57b54" },
			"app-343": { ci: "passing", mergeable: true, head: "9c1e0a2" },
			"app-356": { ci: "running", mergeable: true, head: "a07c4d1" },
			"app-361": { ci: "passing", mergeable: true, head: "c88e210" },
			"app-740": { ci: "failing", mergeable: false, head: "77ab02e" },
			"app-761": { ci: "passing", mergeable: true, head: "51d0c3e" },
		},
		answers,
		dismissedFailures: [],
		connections: [
			{
				id: "c-linear",
				kind: "issues",
				provider: "linear",
				account: "AppElent",
				status: "active",
				lastSyncAt: now - 9 * 60_000,
				sources: [
					{
						id: "s1",
						connectionId: "c-linear",
						name: "Nog niet getriaged",
						enabled: true,
						section: "new",
						filter: {
							states: ["type:triage"],
							age: { field: "created", op: "olderThan", hours: 1 },
						},
						lastSyncAt: now - 9 * 60_000,
						lastCount: 3,
						openCount: 3,
						createdAt: now - 30 * DAY,
					},
					{
						id: "s2",
						connectionId: "c-linear",
						name: "Onlangs getriaged",
						enabled: true,
						section: "triaged",
						filter: {
							states: ["type:unstarted", "type:started"],
							age: { field: "updated", op: "within", hours: 21 * 24 },
						},
						unsure: { missing: ["priority"] },
						lastSyncAt: now - 9 * 60_000,
						lastCount: 6,
						lastUnsureCount: 2,
						openCount: 6,
						createdAt: now - 29 * DAY,
					},
				],
			},
			{
				id: "c-gh-issues",
				kind: "issues",
				provider: "github",
				account: "AppElent",
				status: "active",
				viaSharedGrant: true,
				scopeCount: 6,
				sources: [],
			},
			{
				id: "c-gh-code",
				kind: "code",
				provider: "github",
				account: "AppElent",
				status: "active",
				sources: [],
			},
			{
				id: "c-sentry",
				kind: "errors",
				provider: "sentry",
				account: "appelent",
				status: "revoked",
				revokedAt: now - 14 * HOUR,
				lastSyncFailed: true,
				sources: [],
			},
			{
				id: "c-openbot",
				kind: "callback",
				provider: "webhook",
				account: "OpenBot",
				status: "active",
				secretLast4: "a91f",
				lastDeliveryAt: now - 50 * 60_000,
				sources: [],
			},
		],
		agents: [
			{
				id: "ag-t3",
				client: "T3 Code",
				itemCount: 31,
				lastPostedAt: now - 2 * HOUR,
			},
			{
				id: "ag-hoe",
				client: "OpenBot · Head of Engineering",
				itemCount: 9,
				lastPostedAt: now - 5 * HOUR,
			},
		],
		routes: demoRoutes(),
		settings: {
			notifications: { release: Date.UTC(2026, 10, 30, 9) },
			liveActivity: true,
			quietHours: { enabled: true, from: "22:00", to: "07:30" },
			hiddenSections: [],
			t3Factory: true,
		},
		devices: [{ id: "dev-1", name: "iPhone", lastSeenAt: now - 12 * 60_000 }],
		issuesReachable: true,
		setup: [demoSetup()],
		notes: [
			{
				id: "note-1",
				itemId: "app-19",
				text: "Moet de sleutel bij het Admin- of het Developer-account?",
				at: now - 3 * HOUR,
				waiting: false,
				fetchedAt: now - 2.5 * HOUR,
				ack: {
					result: "Admin; staat nu bij stap 2 in de details.",
					at: now - 2 * HOUR,
				},
			},
			{
				id: "note-2",
				itemId: "app-19",
				text: "Let ook op de vervaldatum van het oude certificaat.",
				at: now - 20 * 60_000,
				waiting: true,
			},
		],
	};
}

/**
 * A setup proposal from T3 (APP-1176): one new callback, one new route and
 * the Keuzes route that also wakes it. Its item is `demoSetupItem`.
 */
export function demoSetup(): SetupProposal {
	return {
		itemId: "setup-1",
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
					routeId: "r-choice",
					actions: [
						{
							type: "issue.comment",
							connection: { id: "c-linear" },
							template: { ...COMMENT },
						},
						{ type: "callback.notify", connection: { ref: "c1" } },
					],
				},
			],
		},
		before: [
			{
				routeId: "r-choice",
				name: "Keuzes",
				match: { section: "choice" },
				actions: [
					{
						type: "issue.comment",
						connectionId: "c-linear",
						template: { ...COMMENT },
					},
				],
				enabled: true,
			},
		],
		connectionNames: { "c-linear": "Linear" },
		stale: null,
	};
}

export function demoSetupItem(now: number): Item {
	return {
		id: "setup-1",
		origin: { type: "mcp", client: "T3 Code" },
		section: "choice",
		kind: "setup",
		title: "Helm instellen voor de T3-fabriek",
		app: "Helm",
		why: "Alleen jij bepaalt waar antwoorden heen gaan en welke agents Helm wekt.",
		summary:
			"Voegt de T3-fabriek toe als callback en laat Testen en Keuzes hem wekken.",
		options: [
			{ id: "approve", label: "Goedkeuren" },
			{ id: "reject", label: "Afwijzen" },
		],
		recommended: "approve",
		links: [],
		refs: [],
		hasCallback: false,
		blocksWork: false,
		status: "open",
		createdAt: now - 2 * HOUR,
	};
}

const COMMENT = {
	nl: "[Helm] {naam}: {keuze}. {notitie}",
	en: "[Helm] {name}: {choice}. {note}",
};

function demoRoutes(): Route[] {
	const comment = (id: string, provider: "linear" | "github" = "linear") => ({
		id,
		type: "issue.comment" as const,
		provider,
		template: { ...COMMENT },
	});
	const callback = (id: string) => ({
		id,
		type: "callback.notify" as const,
		provider: "webhook" as const,
		target: "OpenBot",
	});
	return [
		{
			section: "design",
			actions: [
				comment("r1"),
				{
					id: "r2",
					type: "issue.label",
					provider: "linear",
					target: "ready-for-agent",
				},
			],
			delivered7d: 6,
			failed7d: 0,
		},
		{
			section: "merge",
			actions: [comment("r3"), callback("r4")],
			delivered7d: 23,
			failed7d: 1,
		},
		{
			section: "release",
			actions: [comment("r5"), callback("r6")],
			delivered7d: 4,
			failed7d: 0,
		},
		{
			section: "choice",
			actions: [comment("r7")],
			delivered7d: 9,
			failed7d: 0,
		},
		{
			section: "feedback",
			actions: [{ id: "r8", type: "error.status", provider: "sentry" }],
			delivered7d: 3,
			failed7d: 0,
		},
		{
			section: "test",
			actions: [
				comment("r10"),
				{ id: "r11", type: "issue.state", provider: "linear", target: "Todo" },
			],
			delivered7d: 5,
			failed7d: 0,
		},
		{
			section: "hands",
			actions: [comment("r12"), callback("r13")],
			delivered7d: 7,
			failed7d: 0,
		},
	];
}

/** A new account: nothing posted yet, so Nu shows onboarding. */
export function emptyState(): HelmState {
	return {
		items: [],
		issues: [],
		unasked: [],
		prStatus: {},
		answers: [],
		dismissedFailures: [],
		connections: [],
		agents: [],
		routes: [],
		settings: {
			notifications: {},
			liveActivity: false,
			quietHours: { enabled: false, from: "22:00", to: "07:30" },
			hiddenSections: [],
			t3Factory: false,
		},
		devices: [],
		issuesReachable: true,
		setup: [],
	};
}

/**
 * The demo with an issue-source state to look at (APP-1096), for
 * `?seed=<name>` in the Playwright build: `no-source` (Linear connected,
 * nothing pulled yet: W7b, W9h), `source-failed` (a failing and a disabled
 * source: W7, W9e, W9i) and `linear-revoked` (Test says revoked: W9d).
 * `prompts` adds Claude Code prompts (APP-1838): two open, and one the
 * terminal answered first. `hands` adds a hands item whose steps name values
 * in their sentences, short and long (APP-1941). `code` adds a choice whose
 * summary and details hold commands to copy (APP-1995). `images` adds a
 * merge with four screenshots, one that fails to load (APP-1836).
 */
export function sourceScenario(
	name: string,
	now: number,
): HelmState | undefined {
	const demo = demoState(now);
	const linear = (change: (c: Connection) => Connection) =>
		demo.connections.map((c) => (c.id === "c-linear" ? change(c) : c));
	if (name === "no-source")
		return {
			...demo,
			issues: [],
			unasked: [],
			connections: linear((c) => ({ ...c, sources: [] })),
		};
	if (name === "source-failed")
		return {
			...demo,
			connections: linear((c) => ({
				...c,
				sources: [
					...c.sources,
					{
						id: "s3",
						connectionId: "c-linear",
						name: "Klantmeldingen",
						enabled: true,
						section: "new",
						filter: {
							project: "p-support",
							labels: ["l-bug"],
							assignee: "none",
						},
						lastSyncAt: now - 14 * 60_000,
						lastError: "invalidRule",
						lastCount: 7,
						openCount: 7,
						createdAt: now - 12 * DAY,
					},
					{
						id: "s4",
						connectionId: "c-linear",
						name: "Oude bugs",
						enabled: false,
						section: "triaged",
						filter: {
							labels: ["l-bug"],
							age: { field: "created", op: "olderThan", hours: 30 * 24 },
						},
						lastCount: 0,
						openCount: 0,
						createdAt: now - 10 * DAY,
					},
				],
			})),
		};
	if (name === "prompts")
		return { ...demo, items: [...promptItems(now), ...demo.items] };
	if (name === "hands")
		return { ...demo, items: [spotifyItem(now), ...demo.items] };
	if (name === "code")
		return { ...demo, items: [codeItem(now), ...demo.items] };
	if (name === "images")
		return { ...demo, items: [imagesItem(now), ...demo.items] };
	if (name === "behalf") return behalfScenario(demo, now);
	if (name === "rules") return rulesScenario(demo, now);
	if (name === "linear-revoked")
		return {
			...demo,
			connections: linear((c) => ({
				...c,
				status: "revoked",
				revokedAt: now - 2 * HOUR,
			})),
		};
	return undefined;
}

/** The Arcade Club item of 21 Dec 2026, for the `hands` scenario (APP-1941). */
function spotifyItem(now: number): Item {
	return {
		id: "hands-spotify",
		origin: { type: "mcp", client: "T3" },
		section: "hands",
		kind: "hands",
		title: "Spotify-app aanmaken",
		app: "Arcade Club",
		why: "Alleen jij kunt inloggen bij Spotify en secrets in Infisical zetten.",
		question: "Maak de Spotify-app en zet de sleutels in Infisical.",
		details: [
			"1. Open de [Spotify developer dashboard](https://developer.spotify.com/dashboard) en klik **Create app**: naam `Arcade Club content`, redirect URI `http://127.0.0.1:8888/callback`, vink **Web API** aan.",
			"2. Open de app › **Settings** en kopieer de Client ID en het Client secret.",
			"3. Zet in Infisical, omgeving dev, map /arcade-club het secret `spotify-client-id` met de Client ID.",
			"4. Of zet het Client secret in de terminal: `infisical secrets set spotify-client-secret --env=dev --path=/arcade-club` en plak het als hij erom vraagt.",
			"",
			"Klaar als: dev › /arcade-club heeft `spotify-client-id` en `spotify-client-secret`.",
		].join("\n"),
		options: [
			{ id: "done", label: "Gedaan" },
			{ id: "problem", label: "Probleem" },
			{ id: "later", label: "Later" },
		],
		recommended: "done",
		links: [],
		refs: [],
		hasCallback: false,
		blocksWork: false,
		estimateMinutes: 5,
		status: "open",
		createdAt: now - 20 * 60_000,
	};
}

/** A choice whose question, summary and details hold code, for the `code` scenario (APP-1995, APP-2013). */
function codeItem(now: number): Item {
	return {
		id: "choice-backfill",
		origin: { type: "mcp", client: "T3" },
		section: "choice",
		kind: "choice",
		title: "Backfill nu of na de release?",
		app: "Helm",
		why: "De backfill raakt alle accounts op dev; jij kiest het moment.",
		question: "Wanneer draaien we `migrations:backfillUsage` op `dev`?",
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
		options: [
			{ id: "now", label: "Nu" },
			{ id: "later", label: "Na de release" },
		],
		recommended: "now",
		links: [],
		refs: [],
		hasCallback: false,
		blocksWork: false,
		status: "open",
		createdAt: now - 35 * 60_000,
	};
}

/**
 * A PR hand-off with before and after screenshots, for the `images` scenario
 * (APP-1836). The e2e spec serves the example.com images; `missing.png`
 * never loads.
 */
function imagesItem(now: number): Item {
	return {
		id: "merge-screens",
		origin: { type: "mcp", client: "T3" },
		section: "merge",
		kind: "merge",
		title: "Nieuwe inboxkaart mergen",
		app: "Helm",
		why: "De kaart verandert wat je elke dag ziet.",
		question: "Mergen?",
		summary: "De inboxkaart toont nu de wachttijd en het aantal issues.",
		details: [
			"Voor en na, licht en donker:",
			"![Voor, licht](https://example.com/helm/before-light.png)",
			"![Na, licht](https://example.com/helm/after-light.png)",
			"![Na, donker](https://example.com/helm/after-dark.png)",
		].join("\n"),
		options: [
			{ id: "merge", label: "Mergen" },
			{ id: "later", label: "Niet nu" },
		],
		recommended: "merge",
		links: [
			{ label: "Telefoon", url: "https://example.com/helm/missing.png" },
			{ label: "PR #42", url: "https://github.com/AppElent/helm/pull/42" },
		],
		refs: [],
		hasCallback: false,
		blocksWork: false,
		status: "open",
		createdAt: now - 25 * 60_000,
	};
}

/** Claude Code prompts for the `prompts` scenario (APP-1838). */
function promptItems(now: number): Item[] {
	const CLAUDE = { type: "mcp", client: "Claude Code" } as const;
	const permission = (
		id: string,
		details: string,
		extra: Partial<Item> = {},
	): Item => ({
		id,
		origin: CLAUDE,
		section: "choice",
		kind: "permission",
		title: "Claude wil een opdracht uitvoeren",
		app: "helm",
		why: "Claude Code heeft jouw toestemming hiervoor nodig.",
		question: "Toestaan?",
		summary: "Bash · ~/Developer/helm",
		details,
		options: [
			{
				id: "0",
				label: "Sta toe",
				consequence: "Eenmalig, voor deze opdracht.",
			},
			{ id: "1", label: "Weiger", consequence: "Je notitie is de reden." },
		],
		recommended: undefined,
		links: [],
		refs: [],
		hasCallback: false,
		blocksWork: false,
		status: "open",
		createdAt: now - 3 * 60_000,
		...extra,
	});
	return [
		permission(
			"prompt-1",
			"pnpm exec vitest run packages/core/src/model.test.ts --reporter=verbose && pnpm --filter @helm/mobile test",
		),
		{
			...permission("prompt-2", ""),
			kind: "plan",
			title: "Claude heeft een plan klaar",
			question: "Akkoord met dit plan?",
			why: "Claude Code begint pas als jij het plan goedkeurt.",
			summary: undefined,
			details:
				'## Inboxrijen voor prompts\n\n1. Toon de opdracht of de eerste planregel in de rij.\n2. Voeg `promptPreview` toe aan `@helm/core/model`:\n\n```ts\nexport function promptPreview(item: PromptItem) {\n  if (item.kind === "permission") {\n    return firstLine(item.details);\n  }\n  return firstProse(item.details) ?? firstCode(item.details);\n}\n```',
			options: [
				{
					id: "0",
					label: "Akkoord",
					consequence: "Claude begint aan het plan.",
				},
				{
					id: "1",
					label: "Pas aan",
					consequence: "Je notitie zegt wat anders moet.",
				},
				{
					id: "2",
					label: "Vraag terug",
					consequence: "Claude antwoordt op je vraag.",
				},
			],
			createdAt: now - 8 * 60_000,
		},
		permission("prompt-3", "git push origin feat/app-1838-plugin-follow-ups", {
			status: "resolved",
			outcome: "answeredElsewhere",
			closedAt: now - 60_000,
			createdAt: now - 2 * 60_000,
		}),
	];
}

const MIN = 60_000;
const HOE_AGENT = { clientId: "ag-hoe", name: "Claude HoE" };

/**
 * "Namens jou" (APP-1623, `?seed=behalf`): answers an agent or the
 * recommendation gave on the user's behalf (one acted on, one reversed, one
 * past its 24 hours), an open item with a running default and one whose
 * default no rule allows.
 */
export function behalfScenario(demo: HelmState, now: number): HelmState {
	const rules: RuleRow[] = [
		{
			_id: "rule-hoe" as Rule["_id"],
			name: "HoE keuzes",
			answerer: { type: "agent", ...HOE_AGENT },
			match: { sections: ["choice", "merge"], maxTier: "med" },
			allowHighMerge: false,
			enabled: true,
			createdAt: now - 20 * DAY,
			updatedAt: now - 20 * DAY,
		},
		{
			_id: "rule-default" as Rule["_id"],
			name: "Advies na 2 uur",
			answerer: { type: "default", afterMinutes: 120 },
			match: { sections: ["choice", "test"], maxTier: "low" },
			allowHighMerge: false,
			enabled: true,
			createdAt: now - 12 * DAY,
			updatedAt: now - 12 * DAY,
		},
	];
	const choiceItem = (
		id: string,
		title: string,
		app: string,
		options: [string, string][],
		extra: Partial<Item> = {},
	): Item => ({
		id,
		origin: HOE,
		section: "choice",
		kind: "choice",
		title,
		app,
		why: "Dit raakt hoe gebruikers de app ervaren; daar beslis jij over.",
		question: `${title}?`,
		options: options.map(([label, consequence], index) => ({
			id: String(index),
			label,
			consequence,
		})),
		recommended: "0",
		links: [],
		refs: [],
		tier: "low",
		hasCallback: true,
		blocksWork: false,
		status: "answered",
		createdAt: now - 3 * HOUR,
		version: 1,
		...extra,
	});
	const items: Item[] = [
		choiceItem(
			"beh-units",
			"Foundry: kilo's of ponden in het logboek",
			"Foundry",
			[
				["Kilo's", "Het logboek toont kg; ponden alleen als instelling."],
				["Ponden", "Het logboek toont lb voor iedereen."],
				["Allebei", "Elke set toont beide eenheden."],
			],
			{ refs: [issue("APP-1388", "In Progress")], createdAt: now - 70 * MIN },
		),
		choiceItem(
			"beh-copy",
			"Gather: lege lijst zegt 'Nog niets'",
			"Gather",
			[
				["Nog niets", "Kort en vriendelijk."],
				["Leeg", "Neutraal, zoals de rest van de app."],
			],
			{
				origin: T3,
				section: "test",
				kind: "test",
				refs: [issue("APP-1402")],
				createdAt: now - 5 * HOUR,
				defaultAnswer: {
					afterMinutes: 120,
					at: now - 3 * HOUR,
					ruleId: "rule-default",
				},
			},
		),
		choiceItem(
			"beh-sort",
			"Gather: boodschappen sorteren op winkelpad",
			"Gather",
			[
				["Op winkelpad", "Volgt de indeling van de winkel."],
				["Alfabetisch", "Zoals nu."],
			],
			{ refs: [issue("APP-1377")], createdAt: now - 6 * HOUR },
		),
		mergeItem(
			now,
			"app-1360",
			"Gather: deelknop in de lijstkop",
			418,
			"b7e91d2",
			34,
			{ status: "answered", tier: "low", version: 1 },
		),
		choiceItem(
			"beh-default",
			"Foundry: rustdag na drie trainingen",
			"Foundry",
			[
				[
					"Rustdag voorstellen",
					"De app stelt na drie trainingen een rustdag voor.",
				],
				["Niets voorstellen", "Zoals nu."],
			],
			{
				origin: T3,
				status: "open",
				refs: [issue("APP-1411")],
				createdAt: now - 73 * MIN,
				defaultAnswer: {
					afterMinutes: 120,
					at: now + 47 * MIN,
					ruleId: "rule-default",
				},
			},
		),
		choiceItem(
			"beh-ignored",
			"Gather: herinnering voor de weekplanning",
			"Gather",
			[
				["Zondagavond", "Een melding om 19:00 op zondag."],
				["Geen herinnering", "Zoals nu."],
			],
			{
				origin: T3,
				status: "open",
				tier: "med",
				refs: [issue("APP-1415")],
				createdAt: now - 25 * MIN,
				defaultAnswer: { afterMinutes: 60, ignored: "noRule" },
			},
		),
	];
	const snap = (item: Item): Answer["item"] => ({
		title: item.title,
		section: item.section,
		app: item.app,
		refs: item.refs,
		options: item.options,
	});
	const byId = (id: string) => items.find((i) => i.id === id) as Item;
	const rule = (r: RuleRow) => ({ id: r._id as string, name: r.name });
	const [hoeRule, defaultRule] = rules as [RuleRow, RuleRow];
	const sortAnswer: Answer = {
		id: "ans-beh-sort",
		itemId: "beh-sort",
		item: snap(byId("beh-sort")),
		via: "delegate",
		delegate: HOE_AGENT,
		rule: rule(hoeRule),
		reversed: true,
		choice: "Alfabetisch",
		choiceIndex: 1,
		note: "Zo werkt het nu al; geen klachten.",
		at: now - 5 * HOUR,
		deliveries: [],
	};
	const answers: Answer[] = [
		{
			id: "ans-beh-units",
			itemId: "beh-units",
			item: snap(byId("beh-units")),
			via: "delegate",
			delegate: HOE_AGENT,
			rule: rule(hoeRule),
			choice: "Kilo's",
			choiceIndex: 0,
			note: "Alle andere schermen tonen al kg; dit houdt het gelijk.",
			ack: {
				outcome: "done",
				result: "PR #431 geopend",
				at: now - 8 * MIN,
			},
			at: now - 12 * MIN,
			deliveries: [
				{
					id: "d-beh-1",
					action: "callback.notify",
					provider: "webhook",
					target: "OpenBot",
					state: "done",
					at: now - 11 * MIN,
					result: "200 OK",
				},
			],
		},
		{
			id: "ans-beh-copy",
			itemId: "beh-copy",
			item: snap(byId("beh-copy")),
			via: "default",
			rule: rule(defaultRule),
			choice: "Nog niets",
			choiceIndex: 0,
			at: now - 3 * HOUR,
			deliveries: [],
		},
		{
			id: "ans-beh-sort-2",
			itemId: "beh-sort",
			item: snap(byId("beh-sort")),
			via: "app",
			reverses: sortAnswer.id,
			choice: "Op winkelpad",
			choiceIndex: 0,
			note: "Probeer het op winkelpad; we kijken na een week.",
			at: now - 4 * HOUR,
			deliveries: [],
		},
		{
			id: "ans-beh-merge",
			itemId: "app-1360",
			item: snap(byId("app-1360")),
			via: "delegate",
			delegate: HOE_AGENT,
			rule: rule(hoeRule),
			choice: "Mergen",
			choiceIndex: 0,
			headSha: "b7e91d2",
			note: "Checks groen, risico laag, alleen UI.",
			at: now - 30 * HOUR,
			deliveries: [],
		},
	];
	return {
		...demo,
		items: [...items, ...demo.items],
		answers: [...answers, ...demo.answers],
		reversedAnswers: [sortAnswer],
		rules,
	};
}

const TEST_AGENT = { clientId: "ag-test", name: "Test" };

/**
 * Stats per rule and the weekly suggestion (APP-1624, `?seed=rules`): the
 * Test connection answered a design item on the user's behalf today, a rule
 * with four quiet weeks carries an open suggestion to widen, and one carries
 * a suggestion the user changed the rule under.
 */
export function rulesScenario(demo: HelmState, now: number): HelmState {
	const rules: RuleRow[] = [
		{
			_id: "rule-test" as Rule["_id"],
			name: "Ontwerp door Test",
			answerer: { type: "agent", ...TEST_AGENT },
			match: { sections: ["design"], maxTier: "med" },
			allowHighMerge: false,
			enabled: true,
			createdAt: now - 3 * DAY,
			updatedAt: now - 3 * DAY,
		},
		{
			_id: "rule-hoe" as Rule["_id"],
			name: "HoE keuzes",
			answerer: { type: "agent", ...HOE_AGENT },
			match: { sections: ["choice", "test"], maxTier: "med" },
			allowHighMerge: false,
			enabled: true,
			createdAt: now - 60 * DAY,
			updatedAt: now - 40 * DAY,
		},
		{
			_id: "rule-copy" as Rule["_id"],
			name: "Teksten na 2 uur",
			answerer: { type: "default", afterMinutes: 120 },
			match: { sections: ["choice"], maxTier: "low" },
			allowHighMerge: false,
			enabled: true,
			createdAt: now - 50 * DAY,
			// Edited after the suggestion was posted: the suggestion is stale.
			updatedAt: now - 2 * HOUR,
		},
	];
	const design: Item = {
		id: "rule-design",
		origin: { type: "mcp", client: TEST_AGENT.name },
		section: "design",
		kind: "choice",
		title: "Helm: kaartkop met of zonder app-icoon",
		app: "Helm",
		why: "Dit raakt hoe elke kaart eruitziet.",
		question: "Welke kaartkop?",
		options: [
			{
				id: "0",
				label: "Met icoon",
				consequence: "Het app-icoon staat links in de kop.",
			},
			{
				id: "1",
				label: "Zonder icoon",
				consequence: "Alleen de app-naam, zoals nu.",
			},
		],
		recommended: "0",
		links: [],
		refs: [issue("APP-1650")],
		tier: "low",
		hasCallback: true,
		blocksWork: false,
		status: "answered",
		createdAt: now - 40 * MIN,
		version: 1,
	};
	const snap = (item: Item): Answer["item"] => ({
		title: item.title,
		section: item.section,
		app: item.app,
		refs: item.refs,
		options: item.options,
	});
	const ref = (r: RuleRow) => ({ id: r._id as string, name: r.name });
	const [testRule, hoeRule, copyRule] = rules as [RuleRow, RuleRow, RuleRow];
	// HoE: answers spread over the last four weeks, none reversed.
	const history: Answer[] = [3, 4, 5, 8, 9, 10, 11, 12, 15, 16, 22, 23].map(
		(daysAgo, i) => ({
			id: `ans-hoe-${i}`,
			itemId: `hoe-${i}`,
			item: {
				title: `Gather: keuze ${i + 1} in de weekplanning`,
				section: "choice",
				app: "Gather",
				refs: [],
				options: [{ id: "0", label: "Zoals voorgesteld" }],
			},
			via: "delegate",
			delegate: HOE_AGENT,
			rule: ref(hoeRule),
			choice: "Zoals voorgesteld",
			choiceIndex: 0,
			at: now - daysAgo * DAY,
			deliveries: [],
		}),
	);
	const answers: Answer[] = [
		{
			id: "ans-rule-design",
			itemId: design.id,
			item: snap(design),
			via: "delegate",
			delegate: TEST_AGENT,
			rule: ref(testRule),
			choice: "Met icoon",
			choiceIndex: 0,
			note: "Past bij de andere kaarten.",
			at: now - 30 * MIN,
			deliveries: [],
		},
		...history,
	];
	const review = (
		id: string,
		rule: RuleRow,
		label: string,
		postedAt: number,
	): Item => ({
		id,
		origin: { type: "mcp", client: "Helm" },
		section: "choice",
		kind: "ruleReview",
		title: `Weekvoorstel: ${rule.name}`,
		question: "Wat doe je met deze regel?",
		why: "Met deze regel antwoorden agents namens jou. Alleen jij past hem aan.",
		options: [
			{ id: "0", label },
			{
				id: "1",
				label: "Houden",
				consequence: "Er verandert niets.",
			},
			{
				id: "2",
				label: "Uitzetten",
				consequence: "De regel gaat uit.",
			},
		],
		recommended: "0",
		links: [],
		refs: [],
		hasCallback: false,
		blocksWork: false,
		status: "open",
		createdAt: postedAt,
		version: 1,
	});
	const monday = now - 1 * DAY;
	return {
		...demo,
		items: [
			review("rr-hoe", hoeRule, "Verruim: tot risico hoog", monday),
			review("rr-copy", copyRule, "Verruim: tot risico middel", monday),
			design,
			...demo.items,
		],
		answers: [...answers, ...demo.answers],
		rules,
		ruleReviews: [
			{
				itemId: "rr-hoe",
				ruleId: hoeRule._id,
				week: "",
				stats: { answered: 5, reversed: 0, quietWeeks: 4 },
				before: hoeRule.match,
				proposal: { op: "widen", match: { ...hoeRule.match, maxTier: "high" } },
				state: "open",
				ruleUpdatedAt: hoeRule.updatedAt,
				createdAt: monday,
				updatedAt: monday,
			},
			{
				itemId: "rr-copy",
				ruleId: copyRule._id,
				week: "",
				stats: { answered: 6, reversed: 0, quietWeeks: 4 },
				before: copyRule.match,
				proposal: { op: "widen", match: { ...copyRule.match, maxTier: "med" } },
				state: "open",
				ruleUpdatedAt: now - 10 * DAY,
				createdAt: monday,
				updatedAt: monday,
			},
		],
	};
}
