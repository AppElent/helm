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
	/** An active callback's cleanup switches (APP-2173). */
	cleanup?: CleanupSwitch[];
};

/**
 * One "Mag opruimen" switch under a callback: a connected agent (APP-2173).
 * `name` is what the agent posts under, so two clients can share it; then
 * `label` adds the client id, which tells them apart.
 */
export type CleanupSwitch = {
	clientId: string;
	name: string;
	label: string;
	on: boolean;
};

/**
 * A callback's cleanup switches: every agent Helm offers, then any agent
 * still allowed that aged out of that list, so it can be turned off. Only an
 * active callback has them: cleanup counts on no other.
 */
export function cleanupSwitches(
	connection: {
		kind: string;
		status: string;
		cleanupAgents?: readonly { clientId: string; name: string }[];
	},
	agents: readonly { clientId: string; name: string }[],
): CleanupSwitch[] | undefined {
	if (connection.kind !== "callback" || connection.status !== "active")
		return undefined;
	const allowed = connection.cleanupAgents ?? [];
	const on = new Set(allowed.map((agent) => agent.clientId));
	const offered = new Set(agents.map((agent) => agent.clientId));
	const rows = [
		...agents.map(({ clientId, name }) => ({
			clientId,
			name,
			on: on.has(clientId),
		})),
		...allowed
			.filter((agent) => !offered.has(agent.clientId))
			.map(({ clientId, name }) => ({ clientId, name, on: true })),
	];
	const count = new Map<string, number>();
	for (const row of rows) count.set(row.name, (count.get(row.name) ?? 0) + 1);
	return rows.map((row) => ({
		...row,
		label:
			(count.get(row.name) ?? 0) > 1 && row.name !== row.clientId
				? `${row.name} (${row.clientId})`
				: row.name,
	}));
}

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
