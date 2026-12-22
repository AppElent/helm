import { serverErrorCode } from "@helm/core/errors";
import { MESSAGES } from "@helm/core/messages";
import { LIMITS } from "@helm/core/model";
import { setupCounts } from "@helm/core/setup";
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	action,
	internalMutation,
	internalQuery,
	mutation,
	query,
} from "./_generated/server";
import { insertConnection } from "./connections";
import { appKeyOf, cleanContent, nextVersion } from "./items";
import { refuseIfDeleted } from "./lib/accountDeletion";
import { requireAppCaller, requireCaller } from "./lib/auth";
import { callbackUrlOf, storedCallbackOf } from "./lib/callbackUrl";
import {
	canonicalJson,
	encryptSecret,
	newSigningSecret,
	sha256Hex,
} from "./lib/crypto";
import { scheduleDeliveries } from "./lib/deliveries";
import { appError } from "./lib/errors";
import {
	audit,
	ownCallback,
	ownItem,
	publicAnswer,
	publicAnswerValidator,
	publicItem,
	publicItemValidator,
	requiredText,
	text,
} from "./lib/items";
import {
	admitPost,
	assertRoutesFit,
	closedPost,
	openedPost,
} from "./lib/limits";
import { queuePushes } from "./lib/push";
import {
	checkChange,
	closedChange,
	normalizeChange,
	proposalOf,
	publicSetup,
	publicSetupValidator,
	staleOf,
	typedChange,
} from "./lib/setup";
import {
	linkValidator,
	postedCallbackValidator,
	proposedChangeValidator,
	refValidator,
	sectionValidator,
	setupChangeValidator,
	type setupStaleValidator,
	tierValidator,
} from "./lib/validators";
import { checkActions } from "./routes";

/**
 * Setup proposals (APP-1176, designs/item/APP-1176-data-model.md, approved
 * by Eric on 8 Dec 2026). An agent proposes callback connections and routes
 * as one `setup` item (`propose`, MCP `propose_setup`); the user approves it
 * in the Helm app and Helm applies the whole change as the user, or rejects
 * it and nothing changes. Connected apps still never write connections or
 * routes themselves: `requireAppCaller` guards approving and rejecting.
 */

const countsValidator = v.object({
	connectionsAdded: v.number(),
	routesAdded: v.number(),
	routesChanged: v.number(),
	routesDisabled: v.number(),
	total: v.number(),
});

const proposeResult = v.object({
	item: publicItemValidator,
	/** False when the key matched an earlier proposal with the same input. */
	created: v.boolean(),
	counts: countsValidator,
});

/** The fields an agent writes on the item, as on `post_item`, minus options. */
const proposeContent = {
	title: v.string(),
	app: v.optional(v.string()),
	why: v.optional(v.string()),
	summary: v.optional(v.string()),
	question: v.optional(v.string()),
	links: v.optional(v.array(linkValidator)),
	refs: v.optional(v.array(refValidator)),
	tier: v.optional(tierValidator),
	blocksWork: v.optional(v.boolean()),
};

/**
 * Posts a setup proposal (MCP `propose_setup`), for connected apps with
 * `helm:write`. Idempotent on `key` like `post_item`: the same key and input
 * return the same item; the same key with other input fails with
 * `dedupeKeyConflict`. Never makes or returns a secret: Helm makes those
 * only when the user approves.
 */
export const propose = action({
	args: {
		key: v.string(),
		section: v.optional(sectionValidator),
		...proposeContent,
		agent: v.optional(v.string()),
		callback: v.optional(
			v.object({
				url: v.optional(v.string()),
				/** Any text: `ownCallback` refuses a malformed id. */
				connectionId: v.optional(v.string()),
			}),
		),
		change: proposedChangeValidator,
	},
	returns: proposeResult,
	handler: async (ctx, args): Promise<Infer<typeof proposeResult>> => {
		const caller = await requireCaller(ctx);
		// Only an agent proposes; the user sets Helm up in Verbindingen.
		if (!caller.clientId) throw appError("invalidInput");
		const dedupeKey = requiredText(args.key, LIMITS.dedupeKey);
		const change = normalizeChange(args.change);
		const { options: _options, ...content } = cleanContent(
			{ ...args, details: undefined, uncertainty: undefined },
			"setup",
		);
		const section = args.section ?? "choice";
		const agent = text(args.agent, LIMITS.agent);
		const callback = args.callback
			? await storedCallbackOf(args.callback)
			: undefined;
		const postHash = await sha256Hex(
			canonicalJson({
				kind: "setup",
				section,
				...content,
				agent,
				callback: args.callback,
				change,
			}),
		);
		return await ctx.runMutation(internal.setupProposals.insert, {
			owner: caller.userId,
			clientId: caller.clientId,
			agent,
			dedupeKey,
			section,
			content,
			callback,
			change,
			postHash,
		});
	},
});

export const insert = internalMutation({
	args: {
		owner: v.string(),
		clientId: v.string(),
		agent: v.optional(v.string()),
		dedupeKey: v.string(),
		section: sectionValidator,
		content: v.object({
			...proposeContent,
			details: v.optional(v.string()),
			uncertainty: v.optional(v.string()),
			recommended: v.optional(v.number()),
			estimateMinutes: v.optional(v.number()),
			links: v.array(linkValidator),
			refs: v.array(refValidator),
			blocksWork: v.boolean(),
		}),
		callback: v.optional(postedCallbackValidator),
		change: proposedChangeValidator,
		postHash: v.string(),
	},
	returns: proposeResult,
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query("items")
			.withIndex("by_owner_dedupeKey", (q) =>
				q.eq("owner", args.owner).eq("dedupeKey", args.dedupeKey),
			)
			.unique();
		if (existing) {
			if (existing.postHash !== args.postHash || existing.kind !== "setup")
				throw appError("dedupeKeyConflict");
			return {
				item: publicItem(existing),
				created: false,
				counts: setupCounts(args.change),
			};
		}
		await admitPost(ctx, args.owner);
		const callback = await ownCallback(ctx, args.owner, args.callback);
		const { before, snapshot } = await checkChange(
			ctx,
			args.owner,
			args.change,
		);
		const change = typedChange(ctx, args.change);
		const profile = await ctx.db
			.query("profiles")
			.withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", args.owner))
			.unique();
		// The options are Helm's own, in the owner's language, never the agent's.
		const m = MESSAGES[profile?.locale ?? "nl"].setup;
		const now = Date.now();
		await refuseIfDeleted(ctx, args.owner);
		const itemId = await ctx.db.insert("items", {
			owner: args.owner,
			origin: { type: "mcp", clientId: args.clientId, agent: args.agent },
			kind: "setup",
			section: args.section,
			...args.content,
			options: [{ label: m.approve }, { label: m.reject }],
			recommended: 0,
			appKey: appKeyOf(args.content.app),
			callback,
			dedupeKey: args.dedupeKey,
			postHash: args.postHash,
			status: "open",
			createdAt: now,
			updatedAt: now,
		});
		await ctx.db.insert("setupProposals", {
			owner: args.owner,
			itemId,
			change,
			before,
			snapshot,
			state: "open",
			clientId: args.clientId,
			createdAt: now,
			updatedAt: now,
		});
		await audit(ctx, {
			owner: args.owner,
			actor: `agent:${args.clientId}`,
			action: "setupProposed",
			itemId,
			detail: args.agent,
		});
		const item = await ctx.db.get(itemId);
		if (!item) throw appError("notFound");
		await openedPost(ctx, item);
		await queuePushes(ctx, [item]);
		return {
			item: publicItem(item),
			created: true,
			counts: setupCounts(args.change),
		};
	},
});

/** The card on item detail: the change, the state and live staleness. App only. */
export const forItem = query({
	args: { itemId: v.id("items") },
	returns: v.union(publicSetupValidator, v.null()),
	handler: async (ctx, { itemId }) => {
		const caller = await requireAppCaller(ctx);
		const item = await ownItem(ctx, caller.userId, itemId);
		const row = await proposalOf(ctx, item._id);
		if (!row || row.owner !== caller.userId) return null;
		return await publicSetup(ctx, caller.userId, row, item);
	},
});

/** How many recent proposals the apps keep live, newest first. */
const LIST_RECENT = 50;

/** The caller's recent proposals, for the apps' item lists; detail reads `forItem`. App only. */
export const list = query({
	args: {},
	returns: v.array(publicSetupValidator),
	handler: async (ctx) => {
		const caller = await requireAppCaller(ctx);
		const rows = await ctx.db
			.query("setupProposals")
			.withIndex("by_owner", (q) => q.eq("owner", caller.userId))
			.order("desc")
			.take(LIST_RECENT);
		return await Promise.all(
			rows.map(async (row) =>
				publicSetup(ctx, caller.userId, row, await ctx.db.get(row.itemId)),
			),
		);
	},
});

export const load = internalQuery({
	args: { owner: v.string(), itemId: v.id("items") },
	returns: v.union(
		v.object({
			open: v.boolean(),
			proposalId: v.id("setupProposals"),
			connections: setupChangeValidator.fields.connections,
		}),
		v.null(),
	),
	handler: async (ctx, { owner, itemId }) => {
		const item = await ctx.db.get(itemId);
		if (!item || item.owner !== owner || item.kind !== "setup") return null;
		const row = await proposalOf(ctx, itemId);
		if (!row || row.owner !== owner) return null;
		return {
			open: item.status === "open" && row.state === "open",
			proposalId: row._id,
			connections: row.change.connections,
		};
	},
});

const approveResult = v.union(
	v.object({
		applied: v.literal(true),
		/** One per new callback, shown once ("Webhook toegevoegd"); never stored. */
		secrets: v.array(
			v.object({
				connectionId: v.id("connections"),
				name: v.string(),
				host: v.string(),
				secret: v.string(),
			}),
		),
	}),
	v.object({
		applied: v.literal(false),
		reason: v.union(
			v.literal("itemClosed"),
			v.literal("routeChanged"),
			v.literal("connectionChanged"),
			v.literal("nameTaken"),
		),
	}),
);

/**
 * "Goedkeuren": applies the whole change as the user, after the client's
 * 5 s undo. An action, because a real signing secret needs randomness a
 * mutation cannot have: it makes and encrypts each new callback's secret
 * first, then one internal mutation (`apply`) rechecks the snapshot and
 * writes everything, or throws `setupStale` and writes nothing. App only.
 */
export const approve = action({
	args: { itemId: v.id("items"), comment: v.optional(v.string()) },
	returns: approveResult,
	handler: async (
		ctx,
		{ itemId, comment },
	): Promise<Infer<typeof approveResult>> => {
		const caller = await requireAppCaller(ctx);
		const loaded = await ctx.runQuery(internal.setupProposals.load, {
			owner: caller.userId,
			itemId,
		});
		if (!loaded) throw appError("notFound");
		if (!loaded.open) return { applied: false, reason: "itemClosed" };
		// Outside the transaction nothing is written; the plain secrets stay
		// in this action's memory only.
		const made = [];
		for (const connection of loaded.connections) {
			const url = callbackUrlOf(connection.url);
			const secret = newSigningSecret();
			made.push({
				name: connection.name,
				host: url.host,
				secret,
				cipher: {
					account: url.host,
					urlCipher: await encryptSecret(url.href),
					secretCipher: await encryptSecret(secret),
					secretHint: secret.slice(-4),
				},
			});
		}
		let connectionIds: Id<"connections">[];
		try {
			connectionIds = await ctx.runMutation(internal.setupProposals.apply, {
				owner: caller.userId,
				itemId,
				proposalId: loaded.proposalId,
				comment,
				connections: made.map((m) => m.cipher),
			});
		} catch (error) {
			const code = serverErrorCode(error);
			if (code === "itemClosed")
				return { applied: false, reason: "itemClosed" };
			if (code !== "setupStale") throw error;
			const reason = staleReasonOf(error);
			await ctx.runMutation(internal.setupProposals.refuse, {
				owner: caller.userId,
				itemId,
				reason,
			});
			return { applied: false, reason };
		}
		return {
			applied: true,
			secrets: made.map((m, index) => ({
				connectionId: connectionIds[index] as Id<"connections">,
				name: m.name,
				host: m.host,
				secret: m.secret,
			})),
		};
	},
});

type StaleReason = Infer<typeof setupStaleValidator>["reason"];

function staleReasonOf(error: unknown): StaleReason {
	const data =
		error instanceof ConvexError
			? (error.data as { reason?: unknown })
			: typeof error === "object" && error !== null && "data" in error
				? ((error as { data: { reason?: unknown } }).data ?? {})
				: {};
	return data.reason === "connectionChanged" || data.reason === "nameTaken"
		? data.reason
		: "routeChanged";
}

/** The one transaction of an approve: all of the change, or nothing. */
export const apply = internalMutation({
	args: {
		owner: v.string(),
		itemId: v.id("items"),
		proposalId: v.id("setupProposals"),
		comment: v.optional(v.string()),
		connections: v.array(
			v.object({
				account: v.string(),
				urlCipher: v.string(),
				secretCipher: v.string(),
				secretHint: v.string(),
			}),
		),
	},
	returns: v.array(v.id("connections")),
	handler: async (ctx, args) => {
		const item = await ctx.db.get(args.itemId);
		if (!item || item.owner !== args.owner || item.kind !== "setup")
			throw appError("notFound");
		const row = await ctx.db.get(args.proposalId);
		if (!row || row.owner !== args.owner || row.itemId !== item._id)
			throw appError("notFound");
		if (item.status !== "open" || row.state !== "open")
			throw appError("itemClosed");
		const stale = await staleOf(ctx, args.owner, row);
		if (stale)
			throw new ConvexError({ code: "setupStale", reason: stale.reason });
		if (args.connections.length !== row.change.connections.length)
			throw appError("invalidInput");
		const refIds = new Map<string, Id<"connections">>();
		const connectionIds: Id<"connections">[] = [];
		for (const [index, proposed] of row.change.connections.entries()) {
			const made = args.connections[index] as (typeof args.connections)[number];
			const connection = await insertConnection(ctx, {
				owner: args.owner,
				kind: "callback",
				provider: "webhook",
				auth: "signingSecret",
				name: proposed.name,
				...made,
			});
			refIds.set(proposed.ref, connection._id);
			connectionIds.push(connection._id);
		}
		const actionsOf = (
			actions: {
				type: Doc<"routes">["actions"][number]["type"];
				connection: { id: Id<"connections"> } | { ref: string };
				template?: { nl?: string; en?: string };
				value?: string;
			}[],
		): Doc<"routes">["actions"] =>
			actions.map((a) => {
				const connectionId =
					"id" in a.connection ? a.connection.id : refIds.get(a.connection.ref);
				if (!connectionId) throw appError("invalidInput");
				return {
					type: a.type,
					connectionId,
					template: a.template,
					value: a.value,
				};
			});
		const now = Date.now();
		const existing = await ctx.db
			.query("routes")
			.withIndex("by_owner_order", (q) => q.eq("owner", args.owner))
			.collect();
		let order = existing.reduce((max, r) => Math.max(max, r.order + 1), 0);
		assertRoutesFit(
			existing.length,
			row.change.routes.filter((op) => op.op === "add").length,
		);
		await refuseIfDeleted(ctx, args.owner);
		const routeIds: Id<"routes">[] = [];
		for (const op of row.change.routes) {
			if (op.op === "add") {
				const actions = actionsOf(op.actions);
				await checkActions(ctx, args.owner, actions);
				routeIds.push(
					await ctx.db.insert("routes", {
						owner: args.owner,
						name: op.name,
						match: op.match,
						actions,
						enabled: op.enabled ?? true,
						order: order++,
						createdAt: now,
						updatedAt: now,
					}),
				);
				continue;
			}
			const route = await ctx.db.get(op.routeId);
			if (!route || route.owner !== args.owner) throw appError("notFound");
			if (op.op === "disable") {
				await ctx.db.patch(route._id, { enabled: false, updatedAt: now });
			} else {
				const actions = op.actions ? actionsOf(op.actions) : route.actions;
				await checkActions(ctx, args.owner, actions);
				await ctx.db.patch(route._id, {
					name: op.name ?? route.name,
					match: op.match ?? route.match,
					actions,
					updatedAt: now,
				});
			}
			routeIds.push(route._id);
		}
		const option = item.options[0];
		if (!option) throw appError("invalidOption");
		const answerId = await ctx.db.insert("answers", {
			owner: args.owner,
			itemId: item._id,
			choice: option.label,
			choiceIndex: 0,
			comment: text(args.comment, LIMITS.comment),
			via: "app",
			at: now,
			waiting: true,
			clientId: item.origin.type === "mcp" ? item.origin.clientId : undefined,
		});
		await ctx.db.patch(item._id, {
			status: "answered",
			answeredAt: now,
			updatedAt: nextVersion(item),
		});
		await closedPost(ctx, item._id);
		await ctx.db.patch(row._id, {
			state: "applied",
			applied: { connectionIds, routeIds, at: now },
			change: closedChange(row.change),
			updatedAt: now,
		});
		await audit(ctx, {
			owner: args.owner,
			actor: "user",
			action: "setupApplied",
			itemId: item._id,
			detail: `${connectionIds.length} connections, ${routeIds.length} routes`,
		});
		await scheduleDeliveries(ctx, { ...item, status: "answered" }, answerId);
		return connectionIds;
	},
});

/** An approve that found the proposal stale: logged, nothing else changes. */
export const refuse = internalMutation({
	args: {
		owner: v.string(),
		itemId: v.id("items"),
		reason: v.union(
			v.literal("routeChanged"),
			v.literal("connectionChanged"),
			v.literal("nameTaken"),
		),
	},
	returns: v.null(),
	handler: async (ctx, { owner, itemId, reason }) => {
		await audit(ctx, {
			owner,
			actor: "user",
			action: "setupRefused",
			itemId,
			detail: reason,
		});
		return null;
	},
});

/**
 * "Afwijzen": closes the item with the reject answer and changes no
 * connection or route. A stale proposal can still be rejected. App only.
 */
export const reject = mutation({
	args: { itemId: v.id("items"), comment: v.optional(v.string()) },
	returns: publicAnswerValidator,
	handler: async (ctx, { itemId, comment }) => {
		const caller = await requireAppCaller(ctx);
		const item = await ownItem(ctx, caller.userId, itemId);
		if (item.kind !== "setup") throw appError("notFound");
		const row = await proposalOf(ctx, item._id);
		if (!row || row.owner !== caller.userId) throw appError("notFound");
		if (item.status !== "open" || row.state !== "open")
			throw appError("itemClosed");
		const option = item.options[1];
		if (!option) throw appError("invalidOption");
		const now = Date.now();
		const answerId = await ctx.db.insert("answers", {
			owner: caller.userId,
			itemId: item._id,
			choice: option.label,
			choiceIndex: 1,
			comment: text(comment, LIMITS.comment),
			via: "app",
			at: now,
			waiting: true,
			clientId: item.origin.type === "mcp" ? item.origin.clientId : undefined,
		});
		await ctx.db.patch(item._id, {
			status: "answered",
			answeredAt: now,
			updatedAt: nextVersion(item),
		});
		await closedPost(ctx, item._id);
		await ctx.db.patch(row._id, {
			state: "rejected",
			change: closedChange(row.change),
			updatedAt: now,
		});
		await audit(ctx, {
			owner: caller.userId,
			actor: "user",
			action: "setupRejected",
			itemId: item._id,
		});
		await scheduleDeliveries(ctx, { ...item, status: "answered" }, answerId);
		const stored = await ctx.db.get(answerId);
		if (!stored) throw appError("notFound");
		return await publicAnswer(ctx, stored);
	},
});
