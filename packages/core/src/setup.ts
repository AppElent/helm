import { fmt, type Locale, plural } from "./i18n.ts";
import type { Messages } from "./messages.ts";
import type { ItemKind, RouteActionType, Section } from "./model.ts";

/**
 * Setup proposals (APP-1176, designs/item/APP-1176-data-model.md and
 * designs/item/setup-proposal_final.md): an agent proposes callback
 * connections and routes as one `setup` item, and the user's approval in
 * the Helm app applies them as the user. Shared by Convex, MCP, web and iOS.
 */

/** What one proposal may hold. */
export const SETUP_LIMITS = { connections: 5, routes: 20 } as const;

export type SetupMatch = {
	section?: Section;
	kind?: ItemKind;
	origin?: "mcp" | "pull" | "app" | "helm";
	app?: string;
};

/** A route action whose connection is an existing one or one added in the same proposal. */
export type SetupProposedAction = {
	type: RouteActionType;
	connection: { id: string } | { ref: string };
	template?: { nl?: string; en?: string };
	value?: string;
};

export type SetupRouteOp =
	| {
			op: "add";
			name: string;
			match: SetupMatch;
			actions: SetupProposedAction[];
			enabled?: boolean;
	  }
	| {
			op: "change";
			routeId: string;
			name?: string;
			match?: SetupMatch;
			actions?: SetupProposedAction[];
	  }
	| { op: "disable"; routeId: string };

export type SetupChange = {
	connections: { ref: string; name: string; url: string }[];
	routes: SetupRouteOp[];
};

/** A changed or disabled route as it was when the agent proposed. */
export type SetupRouteBefore = {
	routeId: string;
	name: string;
	match: SetupMatch;
	actions: {
		type: RouteActionType;
		connectionId: string;
		template?: { nl?: string; en?: string };
		value?: string;
	}[];
	enabled: boolean;
};

export const SETUP_STATES = ["open", "applied", "rejected"] as const;
export type SetupState = (typeof SETUP_STATES)[number];

/** Why approving is off now; computed live, never stored. */
export type SetupStale =
	| { reason: "routeChanged"; name: string; at?: number }
	| { reason: "connectionChanged"; name: string }
	| { reason: "nameTaken"; name: string };

/** What the card reads (`setupProposals.forItem`). No secret, no URL of an existing connection. */
export type SetupProposal = {
	itemId: string;
	state: SetupState;
	change: SetupChange;
	before: SetupRouteBefore[];
	applied?: {
		connections: { id: string; name: string; secretHint?: string }[];
		routes: { id: string; name: string }[];
		at: number;
	};
	/** Names of the existing connections the change and `before` use, by id. */
	connectionNames: Record<string, string>;
	stale: SetupStale | null;
};

/** One new callback's secret, shown once after approving ("Webhook toegevoegd"). */
export type SetupSecret = {
	connectionId: string;
	name: string;
	host: string;
	secret: string;
};

export type SetupApproveResult =
	| { applied: true; secrets: SetupSecret[] }
	| { applied: false; reason: "itemClosed" | SetupStale["reason"] };

export type SetupCounts = {
	connectionsAdded: number;
	routesAdded: number;
	routesChanged: number;
	routesDisabled: number;
	total: number;
};

export function setupCounts(change: SetupChange): SetupCounts {
	const routesAdded = change.routes.filter((r) => r.op === "add").length;
	const routesChanged = change.routes.filter((r) => r.op === "change").length;
	const routesDisabled = change.routes.filter((r) => r.op === "disable").length;
	const connectionsAdded = change.connections.length;
	return {
		connectionsAdded,
		routesAdded,
		routesChanged,
		routesDisabled,
		total: connectionsAdded + routesAdded + routesChanged + routesDisabled,
	};
}

export type SetupMark = "added" | "changed" | "disabled";

/** A route action as a chip: kept, added (plus) or removed (struck through). */
export type SetupActionChip = {
	type: RouteActionType;
	/** The connection's name, or the label or state the action sets. */
	target?: string;
	/** The action's own text, in the reader's language; a changed text is a new chip. */
	template?: string;
	diff: "kept" | "added" | "removed";
};

export type SetupRow =
	| {
			group: "connections";
			key: string;
			mark: "added";
			name: string;
			url: string;
			/** After applying: the new connection's last four secret characters. */
			secretHint?: string;
	  }
	| {
			group: "routes";
			key: string;
			mark: SetupMark;
			name: string;
			/** Which items the route takes, after the change ("every item" when unset). */
			match: string;
			/** A changed route whose match changed: which items it took before. */
			matchWas?: string;
			actions: SetupActionChip[];
			/** Web's "was: …" column for a changed or disabled route. */
			was?: string;
			/** Disabled: the connections it no longer sends to. */
			noLongerSends?: string;
	  };

type SetupText = Pick<Messages, "routeActions" | "setup" | "sections">;

type FlatAction = {
	type: RouteActionType;
	connection: string;
	value?: string;
	template?: string;
};

function actionKey(action: FlatAction) {
	return `${action.type}|${action.connection}|${action.value ?? ""}|${action.template ?? ""}`;
}

/** An action's own text in the reader's language, else the other one. */
function templateText(
	template: { nl?: string; en?: string } | undefined,
	locale: Locale,
): string | undefined {
	if (!template) return undefined;
	const other = locale === "nl" ? "en" : "nl";
	return template[locale] || template[other] || undefined;
}

function matchKey(match: SetupMatch): string {
	return [match.section, match.kind, match.origin, match.app]
		.map((part) => part ?? "")
		.join("|");
}

/** Which items a route takes, as one line: "section Merge · app helm", or "every item". */
export function setupMatchText(m: SetupText, match: SetupMatch): string {
	const parts = [
		match.section
			? fmt(m.setup.matchSection, { value: m.sections[match.section] })
			: undefined,
		match.kind ? fmt(m.setup.matchKind, { value: match.kind }) : undefined,
		match.origin
			? fmt(m.setup.matchOrigin, { value: match.origin })
			: undefined,
		match.app ? fmt(m.setup.matchApp, { value: match.app }) : undefined,
	].filter((part): part is string => part !== undefined);
	return parts.length > 0 ? parts.join(" · ") : m.setup.matchAll;
}

/**
 * The change as the card's rows, Verbindingen first, then Routes in the
 * proposal's order. Names come from `connectionNames` and the proposal's own
 * new connections. A route row shows which items it takes (and took, when
 * that changed), and its actions with their own text, so a change to either
 * shows in the diff.
 */
export function setupRows(
	proposal: Pick<
		SetupProposal,
		"change" | "before" | "connectionNames" | "applied"
	>,
	m: SetupText,
	locale: Locale,
): SetupRow[] {
	const { change, before, connectionNames } = proposal;
	const refNames = new Map(change.connections.map((c) => [c.ref, c.name]));
	const nameOf = (connection: SetupProposedAction["connection"]) =>
		"ref" in connection
			? (refNames.get(connection.ref) ?? connection.ref)
			: (connectionNames[connection.id] ?? "?");
	const targetOf = (
		type: RouteActionType,
		connection: string,
		value?: string,
	) =>
		type === "callback.notify" || type === "issue.comment" ? connection : value;
	const chip = (
		a: FlatAction,
		diff: SetupActionChip["diff"],
	): SetupActionChip => ({
		type: a.type,
		target: targetOf(a.type, a.connection, a.value),
		...(a.template ? { template: a.template } : {}),
		diff,
	});
	const rows: SetupRow[] = change.connections.map((c, index) => ({
		group: "connections",
		key: `c:${c.ref}`,
		mark: "added",
		name: c.name,
		url: c.url,
		secretHint: proposal.applied?.connections[index]?.secretHint,
	}));
	for (const [index, op] of change.routes.entries()) {
		if (op.op === "add") {
			rows.push({
				group: "routes",
				key: `r:${index}`,
				mark: "added",
				name: op.name,
				match: setupMatchText(m, op.match),
				actions: op.actions.map((a) =>
					chip(
						{
							type: a.type,
							connection: nameOf(a.connection),
							value: a.value,
							template: templateText(a.template, locale),
						},
						"added",
					),
				),
			});
			continue;
		}
		const was = before.find((b) => b.routeId === op.routeId);
		const oldActions: FlatAction[] = (was?.actions ?? []).map((a) => ({
			type: a.type,
			connection: connectionNames[a.connectionId] ?? "?",
			value: a.value,
			template: templateText(a.template, locale),
		}));
		const wasText = was
			? setupWasText(m, was, connectionNames, locale)
			: undefined;
		if (op.op === "disable") {
			rows.push({
				group: "routes",
				key: `r:${index}`,
				mark: "disabled",
				name: was?.name ?? "?",
				match: was ? setupMatchText(m, was.match) : m.setup.matchAll,
				actions: oldActions.map((a) => chip(a, "removed")),
				was: wasText,
				noLongerSends: [...new Set(oldActions.map((a) => a.connection))].join(
					", ",
				),
			});
			continue;
		}
		const newActions: FlatAction[] = op.actions
			? op.actions.map((a) => ({
					type: a.type,
					connection: nameOf(a.connection),
					value: a.value,
					template: templateText(a.template, locale),
				}))
			: oldActions;
		const oldKeys = new Set(oldActions.map(actionKey));
		const newKeys = new Set(newActions.map(actionKey));
		const match = op.match ?? was?.match ?? {};
		const matchChanged =
			op.match !== undefined &&
			(!was || matchKey(op.match) !== matchKey(was.match));
		rows.push({
			group: "routes",
			key: `r:${index}`,
			mark: "changed",
			name: op.name ?? was?.name ?? "?",
			match: setupMatchText(m, match),
			...(matchChanged && was
				? { matchWas: setupMatchText(m, was.match) }
				: {}),
			actions: [
				...newActions.map((a) =>
					chip(a, oldKeys.has(actionKey(a)) ? "kept" : "added"),
				),
				...oldActions
					.filter((a) => !newKeys.has(actionKey(a)))
					.map((a) => chip(a, "removed")),
			],
			was: wasText,
		});
	}
	return rows;
}

/** A route action's chip text, as Routes (W6) shows it, with its own text when it has one. */
export function setupActionLabel(
	m: Pick<Messages, "routeActions" | "setup">,
	action: Pick<SetupActionChip, "type" | "target" | "template">,
): string {
	const label = fmt(m.routeActions[action.type], {
		target: action.target ?? "",
	});
	return action.template
		? fmt(m.setup.withTemplate, { action: label, text: action.template })
		: label;
}

/** A route as the "was: …" column reads it: its actions, or "off". */
export function setupWasText(
	m: Pick<Messages, "routeActions" | "setup">,
	route: SetupRouteBefore,
	connectionNames: Record<string, string>,
	locale: Locale,
): string {
	if (!route.enabled) return m.setup.disabled;
	if (route.actions.length === 0) return m.setup.noActions;
	return route.actions
		.map((a) =>
			setupActionLabel(m, {
				type: a.type,
				target:
					a.type === "callback.notify" || a.type === "issue.comment"
						? (connectionNames[a.connectionId] ?? "?")
						: a.value,
				template: templateText(a.template, locale),
			}),
		)
		.join(", ");
}

/** The row as one sentence for VoiceOver and screen readers. */
export function setupRowSentence(
	m: Pick<Messages, "routeActions" | "setup">,
	row: SetupRow,
): string {
	const mark = m.setup.markWords[row.mark];
	if (row.group === "connections")
		return fmt(m.setup.rowConnection, { mark, name: row.name, url: row.url });
	if (row.mark === "disabled")
		return fmt(m.setup.rowRoute, {
			mark,
			name: row.name,
			match: row.match,
			actions: fmt(m.setup.noLongerSends, {
				connection: row.noLongerSends ?? "",
			}),
		});
	const live = row.actions.filter((a) => a.diff !== "removed");
	const removed = row.actions.filter((a) => a.diff === "removed");
	const parts = [
		...live.map((a) => setupActionLabel(m, a)),
		...removed.map((a) =>
			fmt(m.setup.removedAction, { action: setupActionLabel(m, a) }),
		),
	];
	return fmt(m.setup.rowRoute, {
		mark,
		name: row.name,
		match: row.matchWas
			? fmt(m.setup.matchChanged, { match: row.match, was: row.matchWas })
			: row.match,
		actions: parts.length > 0 ? parts.join(", ") : m.setup.noActions,
	});
}

/** The group header's count: "1 nieuw · 3 gewijzigd · 1 uit". */
export function setupGroupCount(
	m: Pick<Messages, "setup">,
	counts: { added: number; changed?: number; disabled?: number },
): string {
	return [
		counts.added ? fmt(m.setup.countAdded, { n: counts.added }) : undefined,
		counts.changed
			? fmt(m.setup.countChanged, { n: counts.changed })
			: undefined,
		counts.disabled
			? fmt(m.setup.countDisabled, { n: counts.disabled })
			: undefined,
	]
		.filter(Boolean)
		.join(" · ");
}

/** "{n} wijzigingen", for the list row's subline. */
export function setupChangesText(
	locale: Locale,
	m: Pick<Messages, "setup">,
	total: number,
): string {
	return plural(locale, total, m.setup.changes);
}

/** How many rows show before "Toon alle {n} wijzigingen". */
export const SETUP_COLLAPSED_ROWS = 5;

/**
 * The card's state, by the design's numbers: `open` (1–4), `stale` (7),
 * `applied` (6), `rejected` (9).
 */
export type SetupCardState = "open" | "stale" | "applied" | "rejected";

export function setupCardState(
	proposal: Pick<SetupProposal, "state" | "stale">,
): SetupCardState {
	if (proposal.state === "applied") return "applied";
	if (proposal.state === "rejected") return "rejected";
	return proposal.stale ? "stale" : "open";
}
