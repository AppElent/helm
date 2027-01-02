/**
 * The items `testData.load` writes for an allowed account (APP-2270,
 * docs/standards/test-data.md), taken from the web demo (`src/lib/helm/seed.ts`).
 * Item text is Dutch, as an agent writes it; Helm never translates it.
 *
 * Every item is labelled twice, so it cannot pass for real work: its title
 * starts with `[Test]` and its app tag is `Testdata`. None has a callback, a
 * link or a ref with a URL, so nothing opens, previews or calls out of Helm.
 * Kinds that change Helm itself (setup, rule review, prompts) are left out.
 */
import type { ItemKind, Section, Tier } from "./model.ts";

/** The app tag of every test item: the app filter finds them all. */
export const TEST_DATA_APP = "Testdata";

/** The poster's name: "Gepost door Testdata". */
export const TEST_DATA_AGENT = "Testdata";

/**
 * The client id on a test item's origin. No OAuth client has it, so no
 * connected app ever reads an answer or a note as its own (`mine`).
 */
export const TEST_DATA_CLIENT_ID = "helm-test-data";

/** Prefix of every test item's `dedupeKey`. */
export const TEST_DATA_KEY_PREFIX = "test-data:";

export type TestDataItem = {
	/** Stable per fixture: the `dedupeKey` is `test-data:<key>`. */
	key: string;
	kind: Exclude<ItemKind, "setup" | "ruleReview" | "plan" | "permission">;
	section: Section;
	title: string;
	why: string;
	question?: string;
	summary?: string;
	details?: string;
	checks?: { id: string; scenario: string; expected: string }[];
	options: { label: string; consequence?: string }[];
	recommended?: number;
	tier?: Tier;
	blocksWork: boolean;
	estimateMinutes?: number;
	/** How long ago it was posted. */
	hoursAgo: number;
	/** Answered already: the option and when, so Beantwoord has rows too. */
	answer?: { choiceIndex: number; comment?: string; hoursAgo: number };
	/** Notes without an answer, oldest first. */
	notes?: string[];
};

const DAY = 24;

export const TEST_DATA_ITEMS: readonly TestDataItem[] = [
	{
		key: "release-gather",
		kind: "release",
		section: "release",
		title: "[Test] Gather naar de App Store",
		why: "Een release naar de App Store is voor iedereen zichtbaar en niet terug te draaien.",
		question: "Mag Gather nu naar productie en de App Store?",
		summary: "Build 1.4.0 (212) staat in TestFlight en is door de checks.",
		options: [
			{
				label: "Uitrollen",
				consequence: "Productie-deploy en inzending bij Apple.",
			},
			{ label: "Later", consequence: "Blijft in TestFlight." },
			{ label: "Niet doen", consequence: "De agent stopt deze release." },
		],
		recommended: 0,
		blocksWork: false,
		hoursAgo: 10 * DAY + 3,
	},
	{
		key: "hands-asc-key",
		kind: "hands",
		section: "hands",
		title: "[Test] App Store Connect en Apple-sleutels klaarzetten",
		why: "Alleen jij kunt inloggen bij Apple; dit kan niet via MCP.",
		question: "Kan nu al, zonder dat Gather naar de store gaat.",
		summary: "Nodig voor elke volgende iOS-release.",
		details:
			"1. Open App Store Connect › Gebruikers en toegang › Sleutels.\n2. Maak een sleutel met de rol App Manager.\n3. Zet hem in Infisical.\n4. Antwoord hier met Gedaan.",
		options: [{ label: "Gedaan" }, { label: "Probleem" }, { label: "Later" }],
		recommended: 0,
		blocksWork: true,
		estimateMinutes: 25,
		hoursAgo: 10 * DAY + 1,
	},
	{
		key: "test-fairway-login",
		kind: "test",
		section: "test",
		title: "[Test] Fairway web: inloggen met testaccount",
		why: "De Clerk-testmodus werkt niet in de preview; dit moet met een echt toestel.",
		question: "Gebouwd en klaar om op je toestel te testen.",
		checks: [
			{
				id: "login",
				scenario: "Log in met het testaccount.",
				expected: "Je ziet de startpagina.",
			},
			{
				id: "logout",
				scenario: "Log weer uit.",
				expected: "Je ziet het inlogscherm.",
			},
		],
		options: [
			{
				label: "Werkt",
				consequence: "De agent maakt de PR klaar voor review.",
			},
			{ label: "Probleem", consequence: "Zet in je notitie wat er misgaat." },
		],
		recommended: 0,
		blocksWork: false,
		estimateMinutes: 5,
		hoursAgo: 9 * DAY + 2,
	},
	{
		key: "choice-consent",
		kind: "choice",
		section: "choice",
		title: "[Test] Foundry web: toestemming bij aanmelden",
		why: "Juridische tekst; de agent kiest dit niet zelf.",
		question:
			"Nu toestemming vragen voor voorwaarden en privacy, of pas bij de eerste export?",
		options: [
			{
				label: "Bij aanmelden",
				consequence: "Eén extra vinkje in de aanmelding.",
			},
			{
				label: "Bij eerste export",
				consequence: "Aanmelden blijft kort; export vraagt het later.",
			},
		],
		blocksWork: false,
		hoursAgo: 6 * DAY + 4,
		notes: ["Wat zegt de privacyverklaring nu over exports?"],
	},
	{
		key: "feedback-csv-date",
		kind: "feedback",
		section: "feedback",
		title: "[Test] Export naar CSV mist de datum",
		why: "Gebruikersfeedback; jij beslist of het werk wordt.",
		question: '"Bij export staat de datum er niet bij, alleen de oefening."',
		options: [
			{ label: "Doen", consequence: "Wordt een issue in Foundry." },
			{ label: "Niet doen", consequence: "De feedback wordt genegeerd." },
			{ label: "Later" },
		],
		recommended: 0,
		blocksWork: false,
		hoursAgo: 3 * DAY + 2,
	},
	{
		key: "datamodel-notes-index",
		kind: "datamodel",
		section: "design",
		title: "[Test] Notities: index op vastgezette notities",
		tier: "low",
		why: "Een wijziging in het schema van productie vraagt jouw akkoord.",
		question:
			"Mag de nieuwe index `by_group_and_pinned` op `notes` gebouwd worden?",
		summary:
			"Bestaande data verandert niet. Convex bouwt de index bij de volgende deploy; er is geen migratie.",
		options: [
			{
				label: "Bouwen",
				consequence:
					"De index komt in het schema en gaat mee met de volgende deploy.",
			},
			{
				label: "Niet nu",
				consequence: "De lijst blijft met een filter zoeken.",
			},
		],
		recommended: 0,
		blocksWork: false,
		hoursAgo: 2 * DAY + 5,
	},
	{
		key: "choice-rpe",
		kind: "choice",
		section: "choice",
		title: "[Test] Foundry: waar komt RPE bij een set?",
		why: "Een ontwerpkeuze die je elke training ziet.",
		question: 'Nu achter "Meer". Advies: vaste kolom naast reps.',
		options: [
			{
				label: "Vaste kolom",
				consequence: "Altijd zichtbaar; de rij wordt iets breder.",
			},
			{ label: "Achter Meer", consequence: "Blijft zoals nu." },
		],
		recommended: 0,
		blocksWork: false,
		hoursAgo: 3 * DAY + 5,
		answer: { choiceIndex: 0, hoursAgo: 2 * DAY },
	},
	{
		key: "hands-clerk-secret",
		kind: "hands",
		section: "hands",
		title: "[Test] Client secret van Gather TV dev opnieuw maken",
		why: "Het geheim staat in een sessielog; alleen jij kunt het in de Clerk-console vervangen.",
		question: "De oude waarde staat in een sessielog.",
		details:
			"1. Open de Clerk-console van de dev-instantie.\n2. Maak een nieuw client secret voor Gather TV.\n3. Zet het in Infisical.",
		options: [{ label: "Gedaan" }, { label: "Probleem" }, { label: "Later" }],
		recommended: 0,
		blocksWork: false,
		estimateMinutes: 2,
		hoursAgo: 6 * DAY + 2,
		answer: {
			choiceIndex: 0,
			comment: "Nieuw secret staat in Infisical.",
			hoursAgo: 5 * DAY,
		},
	},
];
