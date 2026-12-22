import {
	isDeliverableAction,
	LIMITS,
	ROUTE_ACTION_CONNECTION_KIND,
} from "@helm/core/model";
import { SETUP_LIMITS, setupCounts } from "@helm/core/setup";
import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { callbackUrlOf } from "./callbackUrl";
import { appError } from "./errors";
import { requiredText, text } from "./items";
import {
	type proposedChangeValidator,
	routeActionValidator,
	routeMatchValidator,
	type setupBeforeValidator,
	setupChangeValidator,
	type setupSnapshotValidator,
	setupStaleValidator,
	setupStateValidator,
} from "./validators";

/**
 * Setup proposals (APP-1176, designs/item/APP-1176-data-model.md): the
 * checks on a proposed change, its snapshot, and the live staleness the card
 * and the apply share.
 */

export type SetupChange = Infer<typeof setupChangeValidator>;
/** A change as the agent sent it, with ids still text. */
export type ProposedChange = Infer<typeof proposedChangeValidator>;
type ProposedOp = ProposedChange["routes"][number];
type ProposedAction = Extract<ProposedOp, { op: "add" }>["actions"][number];
type RouteMatch = Infer<typeof routeMatchValidator>;
type SetupStale = Infer<typeof setupStaleValidator>;
type Ctx = QueryCtx | MutationCtx;

/** The most actions a route holds, as `routes.save` allows. */
const MAX_ACTIONS = 10;
/** A proposal's local key for a new connection ("c1"). */
const MAX_REF = 40;

function invalid() {
	return appError("invalidInput");
}

function cleanMatch(match: RouteMatch): RouteMatch {
	return { ...match, app: text(match.app, LIMITS.app) };
}

function cleanAction(
	action: ProposedAction,
	refs: Set<string>,
): ProposedAction {
	let connection: ProposedAction["connection"];
	if ("ref" in action.connection) {
		// A ref names a callback this proposal adds; any other kind would
		// mean proposing an OAuth or API-key connection, which stays in Helm.
		if (action.type !== "callback.notify") throw appError("setupNotAllowed");
		const ref = action.connection.ref.trim();
		if (!refs.has(ref)) throw invalid();
		connection = { ref };
	} else connection = { id: action.connection.id };
	if (!isDeliverableAction(action.type)) throw appError("actionUnavailable");
	return {
		type: action.type,
		connection,
		template: action.template && {
			nl: text(action.template.nl, LIMITS.comment),
			en: text(action.template.en, LIMITS.comment),
		},
		value: text(action.value, LIMITS.name),
	};
}

function cleanActions(actions: ProposedAction[], refs: Set<string>) {
	if (actions.length > MAX_ACTIONS) throw invalid();
	return actions.map((action) => cleanAction(action, refs));
}

const lower = (value: string) => value.toLowerCase();

/**
 * Trims and bounds a proposed change without reading the database, so the
 * post hash covers the change as it is stored. Refuses an empty change, one
 * over a limit, duplicate refs, names or routes, and a ref no new
 * connection carries.
 */
export function normalizeChange(change: ProposedChange): ProposedChange {
	if (
		change.connections.length > SETUP_LIMITS.connections ||
		change.routes.length > SETUP_LIMITS.routes ||
		change.connections.length + change.routes.length === 0
	)
		throw invalid();
	const refs = new Set<string>();
	const names = new Set<string>();
	const connections = change.connections.map((connection) => {
		const ref = requiredText(connection.ref, MAX_REF);
		const name = requiredText(connection.name, LIMITS.name);
		if (refs.has(ref) || names.has(lower(name))) throw invalid();
		refs.add(ref);
		names.add(lower(name));
		return { ref, name, url: callbackUrlOf(connection.url).href };
	});
	const touched = new Set<string>();
	const routeNames = new Set<string>();
	const routes = change.routes.map((op): ProposedOp => {
		if (op.op === "add") {
			const name = requiredText(op.name, LIMITS.name);
			if (routeNames.has(lower(name))) throw invalid();
			routeNames.add(lower(name));
			return {
				op: "add",
				name,
				match: cleanMatch(op.match),
				actions: cleanActions(op.actions, refs),
				enabled: op.enabled,
			};
		}
		if (touched.has(op.routeId)) throw invalid();
		touched.add(op.routeId);
		if (op.op === "disable") return { op: "disable", routeId: op.routeId };
		if (
			op.name === undefined &&
			op.match === undefined &&
			op.actions === undefined
		)
			throw invalid();
		const name =
			op.name === undefined ? undefined : requiredText(op.name, LIMITS.name);
		if (name !== undefined) {
			if (routeNames.has(lower(name))) throw invalid();
			routeNames.add(lower(name));
		}
		return {
			op: "change",
			routeId: op.routeId,
			name,
			match: op.match && cleanMatch(op.match),
			actions: op.actions && cleanActions(op.actions, refs),
		};
	});
	return { connections, routes };
}

/**
 * The change with its ids typed for storage. Run after `checkChange`, which
 * refuses an id that is no route or connection id like an unknown one
 * (`invalidInput`); this refuses the same way if called on its own.
 */
export function typedChange(ctx: Ctx, change: ProposedChange): SetupChange {
	const unknown = (): never => {
		throw invalid();
	};
	const routeId = (id: string) => ctx.db.normalizeId("routes", id) ?? unknown();
	const action = (item: ProposedAction) => {
		const { connection } = item;
		if ("ref" in connection) return { ...item, connection };
		const id = ctx.db.normalizeId("connections", connection.id) ?? unknown();
		return { ...item, connection: { id } };
	};
	return {
		connections: change.connections,
		routes: change.routes.map((op): SetupChange["routes"][number] => {
			if (op.op === "add") return { ...op, actions: op.actions.map(action) };
			if (op.op === "disable")
				return { op: "disable", routeId: routeId(op.routeId) };
			return {
				...op,
				routeId: routeId(op.routeId),
				actions: op.actions?.map(action),
			};
		}),
	};
}

async function ownerRoutes(ctx: Ctx, owner: string) {
	return await ctx.db
		.query("routes")
		.withIndex("by_owner_order", (q) => q.eq("owner", owner))
		.collect();
}

async function ownerCallbacks(ctx: Ctx, owner: string) {
	return await ctx.db
		.query("connections")
		.withIndex("by_owner_kind", (q) =>
			q.eq("owner", owner).eq("kind", "callback"),
		)
		.collect();
}

/**
 * Checks a normalized change against the owner's routes and connections now,
 * and returns what the proposal stores with it: each changed or disabled
 * route as it is (`before`) and what must stay true to apply (`snapshot`).
 * Ids are still the agent's text here, so a malformed one is refused in the
 * same order and with the same code as an unknown one.
 */
export async function checkChange(
	ctx: Ctx,
	owner: string,
	change: ProposedChange,
): Promise<{
	before: Infer<typeof setupBeforeValidator>[];
	snapshot: Infer<typeof setupSnapshotValidator>;
}> {
	const callbacks = await ownerCallbacks(ctx, owner);
	for (const connection of change.connections)
		if (callbacks.some((row) => lower(row.name) === lower(connection.name)))
			throw appError("nameTaken");
	const routes = await ownerRoutes(ctx, owner);
	const before: Infer<typeof setupBeforeValidator>[] = [];
	const used = new Map<Id<"connections">, Doc<"connections">>();
	for (const op of change.routes) {
		let actions: ProposedAction[] = [];
		if (op.op === "add") {
			if (routes.some((route) => lower(route.name) === lower(op.name)))
				throw appError("nameTaken");
			actions = op.actions;
		} else {
			const route = routes.find((row) => row._id === op.routeId);
			if (!route) throw invalid();
			if (op.op === "disable" && !route.enabled) throw invalid();
			before.push({
				routeId: route._id,
				name: route.name,
				match: route.match,
				actions: route.actions,
				enabled: route.enabled,
			});
			if (op.op === "change") {
				const name = op.name;
				if (
					name !== undefined &&
					routes.some(
						(other) =>
							other._id !== route._id && lower(other.name) === lower(name),
					)
				)
					throw appError("nameTaken");
				// Without `actions` the route keeps its own on apply, so their
				// connections are checked and snapshotted like proposed ones.
				actions =
					op.actions ??
					route.actions.map((action) => ({
						type: action.type,
						connection: { id: action.connectionId },
					}));
			}
		}
		for (const action of actions) {
			if (!("id" in action.connection)) continue;
			const id = ctx.db.normalizeId("connections", action.connection.id);
			const connection = id && (used.get(id) ?? (await ctx.db.get(id)));
			if (!connection || connection.owner !== owner) throw invalid();
			if (connection.kind !== ROUTE_ACTION_CONNECTION_KIND[action.type])
				throw appError("notFound");
			if (connection.status === "revoked") throw invalid();
			used.set(connection._id, connection);
		}
	}
	return {
		before,
		snapshot: {
			routes: before.map((route) => ({
				routeId: route.routeId,
				updatedAt:
					routes.find((row) => row._id === route.routeId)?.updatedAt ?? 0,
			})),
			connections: [...used.values()].map((connection) => ({
				connectionId: connection._id,
				status: connection.status,
			})),
		},
	};
}

/**
 * Why the proposal cannot be applied now, or null: the first of a touched
 * route that is gone or changed, a used connection that is gone, revoked or
 * newly in error, and a proposed name that is now taken. Never stored.
 */
export async function staleOf(
	ctx: Ctx,
	owner: string,
	proposal: Pick<Doc<"setupProposals">, "change" | "before" | "snapshot">,
): Promise<SetupStale | null> {
	for (const snap of proposal.snapshot.routes) {
		const route = await ctx.db.get(snap.routeId);
		if (!route || route.owner !== owner || route.updatedAt !== snap.updatedAt)
			return {
				reason: "routeChanged",
				name:
					route?.name ??
					proposal.before.find((b) => b.routeId === snap.routeId)?.name ??
					"",
				at: route?.updatedAt,
			};
	}
	for (const snap of proposal.snapshot.connections) {
		const connection = await ctx.db.get(snap.connectionId);
		if (
			!connection ||
			connection.owner !== owner ||
			(connection.status !== snap.status && connection.status !== "active")
		)
			return { reason: "connectionChanged", name: connection?.name ?? "" };
	}
	const callbacks = await ownerCallbacks(ctx, owner);
	for (const connection of proposal.change.connections)
		if (callbacks.some((row) => lower(row.name) === lower(connection.name)))
			return { reason: "nameTaken", name: connection.name };
	const routes = await ownerRoutes(ctx, owner);
	for (const op of proposal.change.routes) {
		const name = op.op === "disable" ? undefined : op.name;
		if (name === undefined) continue;
		const self = op.op === "change" ? op.routeId : undefined;
		if (
			routes.some(
				(route) => route._id !== self && lower(route.name) === lower(name),
			)
		)
			return { reason: "nameTaken", name };
	}
	return null;
}

export async function proposalOf(
	ctx: Ctx,
	itemId: Id<"items">,
): Promise<Doc<"setupProposals"> | null> {
	return await ctx.db
		.query("setupProposals")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.first();
}

/** A URL's scheme and host only; nothing when it does not parse. */
function originOf(url: string): string {
	try {
		return new URL(url).origin;
	} catch {
		return "";
	}
}

/**
 * The change as a closed proposal keeps it (APP-1970): each proposed callback
 * URL shrinks to its origin, because a URL can carry a token. Approving has
 * already stored the full URL encrypted on its connection.
 */
export function closedChange(change: SetupChange): SetupChange {
	return {
		...change,
		connections: change.connections.map((connection) => ({
			...connection,
			url: originOf(connection.url),
		})),
	};
}

/** Closing a setup item without approve or reject (`resolve_item`) forgets its URLs too. */
export async function forgetProposedUrls(
	ctx: MutationCtx,
	itemId: Id<"items">,
	now: number,
): Promise<void> {
	const row = await proposalOf(ctx, itemId);
	if (!row || row.change.connections.length === 0) return;
	await ctx.db.patch(row._id, {
		change: closedChange(row.change),
		updatedAt: now,
	});
}

const publicChangeValidator = setupChangeValidator;

/** What the card reads: no secret, and no URL beyond the proposed ones. */
export const publicSetupValidator = v.object({
	itemId: v.id("items"),
	state: setupStateValidator,
	change: publicChangeValidator,
	before: v.array(
		v.object({
			routeId: v.id("routes"),
			name: v.string(),
			match: routeMatchValidator,
			actions: v.array(routeActionValidator),
			enabled: v.boolean(),
		}),
	),
	applied: v.optional(
		v.object({
			connections: v.array(
				v.object({
					id: v.id("connections"),
					name: v.string(),
					secretHint: v.optional(v.string()),
				}),
			),
			routes: v.array(v.object({ id: v.id("routes"), name: v.string() })),
			at: v.number(),
		}),
	),
	/** Names of the existing connections the change and `before` use. */
	connectionNames: v.record(v.id("connections"), v.string()),
	stale: v.union(setupStaleValidator, v.null()),
});

async function appliedOf(ctx: Ctx, row: Doc<"setupProposals">) {
	if (!row.applied) return undefined;
	const connections = [];
	for (const id of row.applied.connectionIds) {
		const connection = await ctx.db.get(id);
		connections.push({
			id,
			name: connection?.name ?? "",
			secretHint: connection?.secretHint,
		});
	}
	const routes = [];
	for (const id of row.applied.routeIds) {
		const route = await ctx.db.get(id);
		routes.push({ id, name: route?.name ?? "" });
	}
	return { connections, routes, at: row.applied.at };
}

/** Live staleness counts only while both the item and the proposal are open. */
async function liveStale(
	ctx: Ctx,
	owner: string,
	row: Doc<"setupProposals">,
	item: Doc<"items"> | null,
) {
	if (row.state !== "open" || item?.status !== "open") return null;
	return await staleOf(ctx, owner, row);
}

export async function publicSetup(
	ctx: Ctx,
	owner: string,
	row: Doc<"setupProposals">,
	item: Doc<"items"> | null,
): Promise<Infer<typeof publicSetupValidator>> {
	const ids = new Set<Id<"connections">>();
	for (const op of row.change.routes)
		if (op.op !== "disable")
			for (const action of op.actions ?? [])
				if ("id" in action.connection) ids.add(action.connection.id);
	for (const route of row.before)
		for (const action of route.actions) ids.add(action.connectionId);
	const connectionNames: Record<Id<"connections">, string> = {};
	for (const id of ids) {
		const connection = await ctx.db.get(id);
		if (connection && connection.owner === owner)
			connectionNames[id] = connection.name;
	}
	return {
		itemId: row.itemId,
		state: row.state,
		change: row.change,
		before: row.before,
		applied: await appliedOf(ctx, row),
		connectionNames,
		stale: await liveStale(ctx, owner, row, item),
	};
}

/** What `get_item` adds for an agent: never a URL or a secret. */
export const agentSetupValidator = v.object({
	state: setupStateValidator,
	stale: v.union(setupStaleValidator, v.null()),
	counts: v.object({
		connectionsAdded: v.number(),
		routesAdded: v.number(),
		routesChanged: v.number(),
		routesDisabled: v.number(),
		total: v.number(),
	}),
	applied: v.optional(
		v.object({
			connections: v.array(
				v.object({ id: v.id("connections"), name: v.string() }),
			),
			routes: v.array(v.object({ id: v.id("routes"), name: v.string() })),
			at: v.number(),
		}),
	),
});

export async function agentSetupOf(
	ctx: Ctx,
	owner: string,
	itemId: Id<"items">,
): Promise<Infer<typeof agentSetupValidator> | null> {
	const row = await proposalOf(ctx, itemId);
	if (!row || row.owner !== owner) return null;
	const applied = await appliedOf(ctx, row);
	return {
		state: row.state,
		stale: await liveStale(ctx, owner, row, await ctx.db.get(itemId)),
		counts: setupCounts(row.change),
		applied: applied && {
			connections: applied.connections.map(({ id, name }) => ({ id, name })),
			routes: applied.routes,
			at: applied.at,
		},
	};
}
