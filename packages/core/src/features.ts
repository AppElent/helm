// Every Helm feature and the platforms it ships on (docs/standards/platform-parity.md).
// Types copied from the standard's features.ts. Pure data: no imports.
// scripts/feature-manifest.test.ts checks every route against this list.
// Platform goals: docs/adr/0001-platform-parity.md.

export type Platform = "web" | "mobile";

/**
 * parity: on both platforms. exclusive: on one platform by design.
 * pending-port: meant for both platforms (or for targetPlatforms), not on all
 * of them yet.
 */
export type FeatureStatus = "parity" | "exclusive" | "pending-port";

/**
 * floor: required on both platforms (sign-in, account, export, deletion, ...).
 * share-target: someone without the app may open it from a link.
 * product: everything else.
 */
export type FeatureKind = "floor" | "share-target" | "product";

export interface Feature {
	/** Stable kebab-case id. */
	readonly id: string;
	readonly kind: FeatureKind;
	readonly status: FeatureStatus;
	/** Platforms that ship the feature today. Empty only for a pending-port feature that exists nowhere yet. */
	readonly platforms: readonly Platform[];
	/**
	 * pending-port only: the platforms the feature is meant for, when not both
	 * (a reduced floor in the parity ADR). Defaults to both.
	 */
	readonly targetPlatforms?: readonly Platform[];
	/** Why the feature is not on both platforms. Required unless status is "parity". */
	readonly reason?: string;
	/** Web layout. Defaults to "responsive"; "large-screen" needs layoutReason. */
	readonly layout?: "responsive" | "large-screen";
	readonly layoutReason?: string;
	/**
	 * Route files owned by the feature, relative to each platform's route root
	 * and without extension. `*` matches within one path segment, `**` across
	 * segments: "recipes/**", "(app)/(tabs)/settings/*".
	 */
	readonly routes: {
		readonly web?: readonly string[];
		readonly mobile?: readonly string[];
	};
}

export const defineFeatures = <const T extends readonly Feature[]>(
	features: T,
): T => features;

const ADR = "docs/adr/0001-platform-parity.md";

export const FEATURES = defineFeatures([
	{
		id: "sign-in",
		kind: "floor",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: { web: ["sign-in"], mobile: ["sign-in", "sso-callback"] },
	},
	{
		id: "sign-up",
		kind: "floor",
		status: "pending-port",
		platforms: [],
		reason: `Every AppElent account has its own Helm (APP-1946): people sign in with an existing AppElent account, and there is no separate sign-up (${ADR}).`,
		routes: {},
	},
	{
		id: "password-reset",
		kind: "floor",
		status: "pending-port",
		platforms: [],
		reason: `Sign-in is by email code, so there is no Helm password to reset yet (${ADR}).`,
		routes: {},
	},
	{
		id: "now",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: { web: ["_app/index"], mobile: ["(app)/(tabs)/(nu)/index"] },
	},
	{
		id: "item-detail",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["_app/i.$itemId"],
			mobile: ["(app)/item/[id]", "(app)/voorbeeld"],
		},
	},
	{
		id: "sections",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["_app/sectie.$section"],
			mobile: ["(app)/(tabs)/secties/*"],
		},
	},
	{
		id: "section-filters",
		kind: "product",
		status: "pending-port",
		platforms: ["web"],
		reason: `Inbox filters and search (APP-1943) are on Beslissen and Doen on both platforms; a section page has them on the web only until APP-1976 brings them to iOS (${ADR}).`,
		routes: {},
	},
	{
		id: "answered",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["_app/beantwoord"],
			mobile: ["(app)/(tabs)/beantwoord/*"],
		},
	},
	{
		id: "settings",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: [
				"_app/instellingen",
				"instellingen.$tab",
				"_app/connections.$provider.callback",
			],
			mobile: ["(app)/instellingen/index", "(app)/instellingen/account"],
		},
	},
	{
		id: "notification-settings",
		kind: "product",
		status: "exclusive",
		platforms: ["mobile"],
		reason: `Push notifications and the Live Activity exist only on the phone; the web shows the same switches inside Instellingen (${ADR}).`,
		routes: { mobile: ["(app)/instellingen/meldingen"] },
	},
	{
		id: "live-activity",
		kind: "product",
		status: "exclusive",
		platforms: ["mobile"],
		reason: `An iOS Live Activity has no web counterpart (${ADR}).`,
		routes: {},
	},
	{
		id: "connections",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: [
				"_app/instellingen_.verbindingen.$connectionId.index",
				"_app/instellingen_.verbindingen.$connectionId.bronnen.nieuw",
				"_app/instellingen_.verbindingen.$connectionId.bronnen.$sourceId",
			],
			mobile: [
				"(app)/instellingen/verbindingen/**",
				"(app)/instellingen/bron/**",
			],
		},
	},
	{
		id: "delegation",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: { mobile: ["(app)/instellingen/namens-jou/*"] },
	},
	{
		id: "answer-routes",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: { mobile: ["(app)/instellingen/routes/**"] },
	},
	{
		id: "section-settings",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: { mobile: ["(app)/instellingen/secties"] },
	},
	{
		id: "whats-new",
		kind: "product",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			mobile: ["(app)/instellingen/wat-is-er-nieuw", "(app)/nieuw-in-helm"],
		},
	},
	{
		id: "language",
		kind: "floor",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {},
	},
	{
		id: "account-profile",
		kind: "floor",
		status: "pending-port",
		platforms: [],
		reason: `The scaffold shows the signed-in account only; editing comes with the Instellingen work (APP-1049, ${ADR}).`,
		routes: {},
	},
	{
		id: "account-deletion",
		kind: "floor",
		status: "parity",
		platforms: ["web", "mobile"],
		// Instellingen, Account, on both (APP-1953): Helm data only; the
		// shared AppElent account stays (the account portal deletes it).
		routes: {},
	},
	{
		id: "data-export",
		kind: "floor",
		status: "parity",
		platforms: ["web", "mobile"],
		// Instellingen, Account, on both (APP-1953).
		routes: {},
	},
	{
		id: "theme",
		kind: "floor",
		status: "pending-port",
		platforms: [],
		reason: `Both apps follow the system light or dark setting; a manual choice comes later (${ADR}).`,
		routes: {},
	},
	{
		id: "privacy",
		kind: "floor",
		status: "parity",
		platforms: ["web", "mobile"],
		routes: {
			web: ["privacy"],
			mobile: ["privacy", "(app)/instellingen/privacy"],
		},
	},
	{
		id: "mcp-server",
		kind: "product",
		status: "exclusive",
		platforms: ["web"],
		reason:
			"The MCP endpoint for agents, its OAuth discovery and /llms.txt are served by the web Worker; agents, not people, call them.",
		routes: { web: ["mcp", "[.]well-known/$", "llms[.]txt"] },
	},
]);
