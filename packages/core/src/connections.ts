import type { RouteActionKind } from "./items.ts";
import type { SectionKey } from "./sections.ts";

/**
 * Connections and routes as the settings screens read them (data model v2.1:
 * connections typed by kind, providers a choice within the kind). Secrets
 * never reach a client; a callback shows only its last four characters.
 */
export const CONNECTION_KINDS = [
	"issues",
	"code",
	"errors",
	"callback",
] as const;

export type ConnectionKind = (typeof CONNECTION_KINDS)[number];

/** Providers as people write them; the server stores them lower case. */
export const PROVIDER_NAMES: Readonly<Record<string, string>> = {
	linear: "Linear",
	github: "GitHub",
	sentry: "Sentry",
	webhook: "Webhook",
};

/**
 * A provider's name as people write it; an unknown one as given. Provider
 * strings come from stored rows, so only own keys count: `constructor` or
 * `__proto__` must not resolve to something on `Object.prototype`.
 */
export function providerName(provider: string): string {
	const key = provider.toLowerCase();
	return Object.hasOwn(PROVIDER_NAMES, key)
		? (PROVIDER_NAMES[key] ?? provider)
		: provider;
}

export type ConnectionStatus = "active" | "error" | "revoked";

export type Connection = {
	id: string;
	kind: ConnectionKind;
	/** "Linear", "GitHub", "Sentry", "Webhook". */
	provider: string;
	/** Workspace, org or callback name. */
	account: string;
	status: ConnectionStatus;
	/** When `status` is `revoked`. */
	revokedAt?: number;
	/** When `status` is `error`: the last pull failed. */
	syncFailed?: boolean;
	/** Pulled sources, for issues and errors: "Haalt op → {section}: {filter}". */
	sources?: { section: SectionKey; filter: string }[];
	/** Callbacks: the signing secret's last four characters. */
	secretLast4?: string;
	lastDeliveryAt?: number;
	/** True for the second row a shared OAuth grant serves (GitHub Issues + Code). */
	sharedGrant?: boolean;
	/**
	 * Callback: "Prepare in T3" sends here (APP-1209). A revoked one keeps the
	 * mark ("was T3-start") but no longer counts.
	 */
	t3Start?: boolean;
};

export type AgentClient = {
	id: string;
	name: string;
	itemCount: number;
	lastAt: number;
};

export type ConnectionsOverview = {
	connections: Connection[];
	agents: AgentClient[];
	/** Open items that carry their own callback. */
	perItemCallbacks: number;
	mcpUrl: string;
};

export type RouteAction = {
	kind: RouteActionKind;
	/** Provider mark on the chip ("Linear", "GitHub", "Sentry"). */
	provider?: string;
	/** For `issue.label`. */
	label?: string;
	/** For `issue.state`. */
	state?: string;
	/** For `callback.notify`. */
	name?: string;
	/** Template or target, shown in the route detail. */
	template?: string;
};

export type Route = {
	section: SectionKey;
	actions: RouteAction[];
	/** Nieuw and Triaged write their fields straight into the issue. */
	fixed: boolean;
	delivered7d: number;
	failed7d: number;
};
