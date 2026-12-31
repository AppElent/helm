import {
	type AgentClient,
	type Connection,
	type ConnectionsOverview,
	cleanupSwitches,
	providerName,
	type Route,
} from "@helm/core/connections";
import type { DeviceSummary } from "@helm/core/devices";
import type {
	Answer,
	Delivery,
	Item,
	ItemOrigin,
	TriageFields,
} from "@helm/core/items";
import type {
	NotificationSettings,
	NotifyKey,
} from "@helm/core/notification-settings";
import { type SourceView, sourceErrorOf } from "@helm/core/sources";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { api } from "../convex/api";
import type { BehalfEntry } from "./helm-data";

/**
 * Pure mapping between the Convex functions (APP-1048) and the phone's model
 * in `@helm/core/items`. The hooks in `convex-helm-data.ts` call these, so
 * the mapping is tested without a backend.
 */

export type ServerItem = FunctionReturnType<typeof api.items.listOpen>[number];
export type AnsweredRow = FunctionReturnType<
	typeof api.items.listAnswered
>[number];
export type ItemDetail = FunctionReturnType<typeof api.items.get>;
export type BehalfRow = FunctionReturnType<
	typeof api.answers.listBehalf
>[number];
export type ServerAnswer = NonNullable<AnsweredRow["answer"]>;
export type ServerDelivery = AnsweredRow["deliveries"][number];
export type ServerSettings = FunctionReturnType<typeof api.settings.get>;
export type ServerDevice = FunctionReturnType<typeof api.devices.list>[number];
export type ServerConnections = FunctionReturnType<typeof api.connections.list>;
type ServerConnection = ServerConnections["connections"][number];
export type ServerRoute = FunctionReturnType<typeof api.routes.list>[number];
export type SettingsUpdate = FunctionArgs<typeof api.settings.update>;
export type ServerSource = FunctionReturnType<typeof api.sources.list>[number];

/** What rows show in mono: the issue key when there is one, else a short id. */
function displayId(item: ServerItem): string {
	const issue = item.refs.find((ref) => ref.kind === "issue");
	return issue?.externalId ?? item.id.slice(-6);
}

function origin(item: ServerItem): ItemOrigin {
	switch (item.origin.type) {
		case "mcp":
			return {
				type: "mcp",
				client: item.origin.agent ?? item.origin.clientId,
			};
		case "pull":
			return {
				type: "pull",
				provider: providerName(item.refs[0]?.provider ?? "Linear"),
				sourceId: item.origin.sourceId,
			};
		default:
			return { type: "mcp", client: "Helm" };
	}
}

/**
 * A pulled issue's row fields (W3, T1): priority and Soort from the issue,
 * Risico from the item's tier. Agents' items have none.
 */
function triage(item: ServerItem): TriageFields | undefined {
	if (item.origin.type !== "pull") return undefined;
	const fields: TriageFields = {
		priority: item.issue?.priority,
		risk: item.tier,
		type: item.issue?.type,
	};
	return Object.values(fields).some(Boolean) ? fields : undefined;
}

export function toItem(item: ServerItem): Item {
	return {
		id: item.id,
		displayId: displayId(item),
		// Merge and release always show in their own section, where the phone
		// asks for the Face ID the server requires for those kinds.
		section:
			item.kind === "merge" || item.kind === "release"
				? item.kind
				: item.section,
		kind: item.kind,
		title: item.title,
		question: item.question,
		why: item.why,
		summary: item.summary,
		checks: item.checks,
		details: item.checks ? item.originalDetails : item.details,
		options: item.options.map((option) => ({
			label: option.label,
			consequence: option.consequence,
			merges: option.merges,
		})),
		recommended: item.recommended,
		uncertainty: item.uncertainty,
		app: item.app,
		refs: item.refs.map((ref) => ({
			kind: ref.kind,
			provider: ref.provider,
			externalId: ref.externalId,
			url: ref.url ?? "",
			headSha: ref.headSha,
		})),
		links: item.links,
		tier: item.tier,
		blocksWork: item.blocksWork,
		estimateMinutes: item.estimateMinutes,
		status: item.status,
		closedAt: item.closedAt,
		outcome: item.outcome?.type,
		createdAt: item.waitingSince,
		version: item.updatedAt,
		origin: origin(item),
		triage: triage(item),
		// Additive (APP-1623): an older server sends none.
		defaultAnswer: item.defaultAnswer,
	};
}

function deliveryTarget(
	row: Pick<AnsweredRow, "item">,
	connectionId: string | undefined,
	connections: readonly ServerConnection[],
): string {
	const connection = connections.find((c) => c.id === connectionId);
	return connection?.name ?? row.item.callback?.host ?? "callback";
}

/**
 * One answer with a snapshot of its item. The fields of answers on your
 * behalf (APP-1623) are only read when present: an older server sends none.
 */
export function toAnswer(
	answer: ServerAnswer,
	serverItem: ServerItem,
	deliveries: readonly ServerDelivery[],
	target: (connectionId: string | undefined) => string,
): Answer {
	const item = toItem(serverItem);
	return {
		id: answer.id,
		itemId: item.id,
		item: {
			title: item.title,
			displayId: item.displayId,
			refs: item.refs,
			section: item.section,
			kind: item.kind,
			app: item.app,
			options: item.options,
			recommended: item.recommended,
			version: item.version,
			createdAt: serverItem.createdAt,
		},
		choice: answer.choice,
		checkResults: answer.checkResults,
		choiceIndex: answer.choiceIndex,
		via: answer.via,
		delegate: answer.delegate,
		rule: answer.rule,
		reversed: answer.reversed || undefined,
		reverses: answer.reverses,
		ack: answer.ack,
		note: answer.comment,
		headSha: answer.headSha,
		at: answer.at,
		deliveries: deliveries.map(
			(delivery): Delivery => ({
				id: delivery.id,
				action: delivery.action,
				target: target(delivery.connectionId),
				state: delivery.state,
				at: delivery.updatedAt,
				result: delivery.result,
				lastError: delivery.lastError,
			}),
		),
		pulledViaMcpAt: answer.fetchedAt,
	};
}

/** Beantwoord: rows with a current answer. Closed items without one drop out. */
export function toAnswers(
	rows: readonly AnsweredRow[],
	connections: readonly ServerConnection[],
): Answer[] {
	return rows.flatMap((row): Answer[] =>
		row.answer
			? [
					toAnswer(row.answer, row.item, row.deliveries, (id) =>
						deliveryTarget(row, id, connections),
					),
				]
			: [],
	);
}

/** An item's current answer with its deliveries, from `items.get`. */
export function toItemAnswer(
	detail: ItemDetail,
	connections: readonly ServerConnection[],
): Answer | null {
	return detail.answer
		? toAnswer(detail.answer, detail.item, detail.deliveries, (id) =>
				deliveryTarget(detail, id, connections),
			)
		: null;
}

/** "Namens jou" (N2): answers on your behalf, without their deliveries. */
export function toBehalf(rows: readonly BehalfRow[]): BehalfEntry[] {
	const none = () => "";
	return rows.map((row) => ({
		answer: toAnswer(row.answer, row.item, [], none),
		item: toItem(row.item),
		replacement: row.replacement
			? toAnswer(row.replacement, row.item, [], none)
			: null,
	}));
}

export function toSettings(settings: ServerSettings): NotificationSettings {
	const sections: NotificationSettings["sections"] = {};
	for (const { section, since } of settings.notifications) {
		// Triaged notifies only for unsure items (`notifyUnsure`).
		if (section !== "triaged") sections[section] = since;
	}
	if (settings.notifyUnsure !== null)
		sections.triagedUnsure = settings.notifyUnsure;
	return {
		sections,
		liveActivity: settings.liveActivity,
		quietHours: settings.quietHours,
		hiddenSections: settings.hiddenSections,
		t3Factory: settings.t3Factory,
	};
}

/** The `settings.update` calls that turn `current` into `current + patch`. */
export function settingsUpdates(
	current: NotificationSettings,
	patch: Partial<NotificationSettings>,
): SettingsUpdate[] {
	const updates: SettingsUpdate[] = [];
	if (patch.sections) {
		const keys = new Set([
			...Object.keys(current.sections),
			...Object.keys(patch.sections),
		] as NotifyKey[]);
		for (const key of keys) {
			const on = patch.sections[key] !== undefined;
			if (on === (current.sections[key] !== undefined)) continue;
			updates.push(
				key === "triagedUnsure"
					? { notifyUnsure: on }
					: { notification: { section: key, enabled: on } },
			);
		}
	}
	const rest: SettingsUpdate = {};
	if (patch.liveActivity !== undefined) rest.liveActivity = patch.liveActivity;
	if (patch.quietHours) rest.quietHours = patch.quietHours;
	if (patch.hiddenSections) rest.hiddenSections = patch.hiddenSections;
	if (patch.t3Factory !== undefined) rest.t3Factory = patch.t3Factory;
	if (Object.keys(rest).length > 0) updates.push(rest);
	return updates;
}

export function toDevices(
	devices: readonly ServerDevice[],
	installationId: string | null,
): DeviceSummary[] {
	return devices.map((device) => ({
		installationId: device.installationId,
		name: device.name ?? device.installationId,
		lastSeenAt: device.lastSeenAt,
		current: device.installationId === installationId,
	}));
}

/**
 * What tells a connection from its siblings: the workspace or org, and for a
 * callback its name (unique), as its `account` is only the URL's host.
 */
function accountOf(
	row: Pick<ServerConnection, "kind" | "account" | "name">,
): string {
	return row.kind === "callback" ? row.name : (row.account ?? row.name);
}

function toConnection(
	row: ServerConnection,
	offered: readonly { clientId: string; name: string }[] = [],
): Connection {
	return {
		id: row.id,
		kind: row.kind,
		provider: providerName(row.provider),
		account: accountOf(row),
		status: row.status,
		revokedAt: row.status === "revoked" ? row.updatedAt : undefined,
		syncFailed: row.status === "error",
		secretLast4: row.secretHint,
		lastDeliveryAt: row.kind === "callback" ? row.lastUsedAt : undefined,
		cleanup: cleanupSwitches(row, offered),
	};
}

/** The agents that posted the open items, newest first. */
function agents(items: readonly ServerItem[]): AgentClient[] {
	const byClient = new Map<string, AgentClient>();
	for (const item of items) {
		if (item.origin.type !== "mcp") continue;
		const id = item.origin.clientId;
		const current = byClient.get(id);
		byClient.set(id, {
			id,
			name: item.origin.agent ?? current?.name ?? id,
			itemCount: (current?.itemCount ?? 0) + 1,
			lastAt: Math.max(current?.lastAt ?? 0, item.createdAt),
		});
	}
	return [...byClient.values()].sort((a, b) => b.lastAt - a.lastAt);
}

export function toConnections(
	server: ServerConnections,
	openItems: readonly ServerItem[],
	mcpUrl: string,
	cleanupAgents: readonly { clientId: string; name: string }[] = [],
): ConnectionsOverview {
	return {
		connections: server.connections.map((row) =>
			toConnection(row, cleanupAgents),
		),
		agents: agents(openItems),
		perItemCallbacks: server.openItemCallbacks,
		mcpUrl,
	};
}

/** Routes for exactly one section, as Routes shows them (W6). */
export function toRoutes(
	routes: readonly ServerRoute[],
	connections: readonly ServerConnection[],
): Route[] {
	const bySection = new Map<Route["section"], ServerRoute[]>();
	for (const route of routes) {
		const { section, kind, origin, app } = route.match;
		if (!section || kind || origin || app) continue;
		bySection.set(section, [...(bySection.get(section) ?? []), route]);
	}
	return [...bySection].map(([section, mine]) => ({
		section,
		fixed: section === "new" || section === "triaged",
		actions: mine.flatMap((route) =>
			route.actions.map((action) => {
				const connection = connections.find(
					(c) => c.id === action.connectionId,
				);
				return {
					kind: action.type,
					provider: connection?.provider,
					name:
						action.type === "callback.notify" ? connection?.name : undefined,
					label: action.type === "issue.label" ? action.value : undefined,
					state: action.type === "issue.state" ? action.value : undefined,
					template: action.template?.nl ?? action.template?.en,
				};
			}),
		),
		delivered7d: mine.reduce((sum, route) => sum + route.lastWeek.done, 0),
		failed7d: mine.reduce((sum, route) => sum + route.lastWeek.failed, 0),
	}));
}

/** The issue provider to name in the "unreachable" banner, if one is failing. */
export function unreachableProvider(server: ServerConnections): string | null {
	const failing = server.connections.find(
		(c) => c.kind === "issues" && c.status === "error",
	);
	return failing ? providerName(failing.provider) : null;
}

/** Sources as the connection page and the form read them. */
export function toSources(rows: readonly ServerSource[]): SourceView[] {
	return rows.map((row) => ({
		id: row.id,
		connectionId: row.connectionId,
		name: row.name,
		enabled: row.enabled,
		section: row.section,
		filter: row.filter,
		unsure: row.unsure,
		fields: row.fields,
		lastSyncAt: row.lastSyncAt,
		// An unknown code still means the last sync failed.
		lastError: sourceErrorOf(row.lastError),
		lastCount: row.lastCount,
		lastUnsureCount: row.lastUnsureCount,
		openCount: row.openCount,
		createdAt: row.createdAt,
	}));
}
