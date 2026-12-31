import {
	CONNECTION_PROVIDERS,
	type ConnectionKind,
	ITEM_STATUSES,
	LIMITS,
} from "@helm/core/model";
import { THREAD_START_PURPOSE } from "@helm/core/thread-start";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	action,
	internalMutation,
	type MutationCtx,
	mutation,
	query,
} from "./_generated/server";
import { refuseIfDeleted } from "./lib/accountDeletion";
import { recentAgents } from "./lib/agents";
import { requireAppCaller, requireCaller } from "./lib/auth";
import { callbackUrlOf } from "./lib/callbackUrl";
import { linearConfinement } from "./lib/confine";
import { encryptSecret, KEY_VERSION, newSigningSecret } from "./lib/crypto";
import { appError } from "./lib/errors";
import { actorOf, audit, effectiveCleanupAgents, text } from "./lib/items";
import { assertCanAddCallback } from "./lib/limits";
import { mergeDesc, pageFull } from "./lib/merge";
import {
	authorizeUrl,
	exchangeCode,
	OAUTH_PROVIDERS,
	type OAuthProvider,
	redirectUriAllowed,
	signState,
	verifyState,
} from "./lib/oauth";
import { closeSourceItems } from "./lib/sources";
import { nextStamp } from "./lib/stamps";
import { isLiveThreadStart } from "./lib/threadStarts";
import {
	connectionAuthValidator,
	connectionKindValidator,
	connectionPurposeValidator,
	connectionStatusValidator,
	delegateValidator,
} from "./lib/validators";

const publicConnectionValidator = v.object({
	id: v.id("connections"),
	kind: connectionKindValidator,
	provider: v.string(),
	auth: connectionAuthValidator,
	name: v.string(),
	account: v.optional(v.string()),
	status: connectionStatusValidator,
	lastError: v.optional(v.string()),
	/** The last four characters of the secret; the secret itself never leaves. */
	secretHint: v.optional(v.string()),
	lastUsedAt: v.optional(v.number()),
	/** `threadStart`: the callback "Prepare in T3" sends to (APP-1099). */
	purpose: v.optional(connectionPurposeValidator),
	/** A callback's cleanup operators (APP-2173). */
	cleanupAgents: v.optional(v.array(delegateValidator)),
	createdAt: v.number(),
	updatedAt: v.number(),
});

function publicConnection(
	row: Doc<"connections">,
	names?: ReadonlyMap<string, string>,
) {
	return {
		id: row._id,
		kind: row.kind,
		provider: row.provider,
		auth: row.auth,
		name: row.name,
		account: row.account,
		status: row.status,
		lastError: row.lastError,
		secretHint: row.secretHint,
		lastUsedAt: row.lastUsedAt,
		purpose: row.purpose,
		cleanupAgents:
			row.kind === "callback" ? effectiveCleanupAgents(row, names) : undefined,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	};
}

/** The caller's connections, grouped by the client per kind (Verbindingen). */
export const list = query({
	args: {},
	returns: v.object({
		connections: v.array(publicConnectionValidator),
		/** Open items with their own callback ("{n} open items hebben een eigen callback"). */
		openItemCallbacks: v.number(),
		callbackCountIncomplete: v.optional(v.boolean()),
	}),
	handler: async (ctx) => {
		const caller = await requireAppCaller(ctx);
		const rows = await ctx.db
			.query("connections")
			.withIndex("by_owner", (q) => q.eq("owner", caller.userId))
			.collect();
		// A partial count would misstate how many callbacks are open. Hide
		// the optional count on very large accounts if we cannot finish it.
		let openItemCallbacks = 0;
		for (const type of ["mcp", "app"] as const) {
			for await (const item of ctx.db
				.query("items")
				.withIndex("by_owner_status_origin_created", (q) =>
					q
						.eq("owner", caller.userId)
						.eq("status", "open")
						.eq("origin.type", type),
				)) {
				if (item.callback?.urlCipher) openItemCallbacks++;
				if (await pageFull(ctx))
					return {
						connections: rows.map((row) => publicConnection(row)),
						openItemCallbacks: 0,
						callbackCountIncomplete: true,
					};
			}
		}
		return {
			connections: rows.map((row) => publicConnection(row)),
			openItemCallbacks,
		};
	},
});

/**
 * The connected agents a callback's cleanup switches offer (APP-2173): those
 * that posted lately, exactly as `setCleanupAgent` accepts them. Apart from
 * `list`, so its bounded scan never adds to the reads Verbindingen and every
 * web snapshot need.
 */
export const cleanupAgents = query({
	args: {},
	returns: v.array(delegateValidator),
	handler: async (ctx) => {
		const caller = await requireAppCaller(ctx);
		return recentAgents(ctx, caller.userId);
	},
});

/** How many recent items `status` reads to name the agents that post. */
const AGENT_SCAN = 200;

/**
 * Connection status only, for the MCP view `show_connections` (M6): what is
 * connected and whether it works. Connected apps may read it with
 * `helm:read`; no secret, URL or provider error text leaves, and changing a
 * connection stays in the Helm app (`list` and the rest are app only).
 *
 * Ids are shown, so an agent can pass a callback's id as
 * `callback.connectionId` on `post_item` without the user copying it. That
 * is safe because `post_item` accepts only the caller's own callback
 * connection that is not revoked, and no other kind: an id lets the user's own connected apps ping the user's own
 * callback, signed, with an item id and no answer. The URL and secret stay
 * here.
 */
export const status = query({
	args: {},
	returns: v.object({
		connections: v.array(
			v.object({
				id: v.id("connections"),
				kind: connectionKindValidator,
				provider: v.string(),
				name: v.string(),
				account: v.optional(v.string()),
				status: connectionStatusValidator,
				lastUsedAt: v.optional(v.number()),
			}),
		),
		/**
		 * Agents that posted through MCP among the latest MCP posts, newest
		 * first: "lately", not every agent ever.
		 */
		agents: v.array(v.object({ name: v.string(), lastPostedAt: v.number() })),
	}),
	handler: async (ctx) => {
		const caller = await requireCaller(ctx);
		const rows = await ctx.db
			.query("connections")
			.withIndex("by_owner", (q) => q.eq("owner", caller.userId))
			.collect();
		// Other origins must not consume the read budget before the first
		// agent. Merge only MCP posts in lastPostedAt order.
		const recent = mergeDesc(
			ITEM_STATUSES.map((status) =>
				ctx.db
					.query("items")
					.withIndex("by_owner_status_origin_created", (q) =>
						q
							.eq("owner", caller.userId)
							.eq("status", status)
							.eq("origin.type", "mcp"),
					)
					.order("desc"),
			),
			(item: Doc<"items">) => ({
				value: item.createdAt,
				creation: item._creationTime,
			}),
		);
		const agents = new Map<string, number>();
		let scanned = 0;
		for await (const item of recent) {
			if (++scanned > AGENT_SCAN || (await pageFull(ctx))) break;
			if (item.origin.type !== "mcp") continue;
			const name = item.origin.agent ?? item.origin.clientId;
			agents.set(name, Math.max(agents.get(name) ?? 0, item.createdAt));
		}
		return {
			connections: rows.map((row) => ({
				id: row._id,
				kind: row.kind,
				provider: row.provider,
				name: row.name,
				account: row.account,
				status: row.status,
				lastUsedAt: row.lastUsedAt,
			})),
			agents: [...agents]
				.map(([name, lastPostedAt]) => ({ name, lastPostedAt }))
				.sort((a, b) => b.lastPostedAt - a.lastPostedAt),
		};
	},
});

const createdCallbackValidator = v.object({
	connection: publicConnectionValidator,
	/** Shown once ("Bewaar dit geheim nu"); Helm keeps only the cipher. */
	secret: v.string(),
});

/**
 * Adds a callback connection: an https webhook of an agent (an OpenBot
 * routine, any Standard Webhooks receiver). Helm generates the signing
 * secret and returns it this once.
 */
export const createCallback = action({
	args: { name: v.string(), url: v.string() },
	returns: createdCallbackValidator,
	handler: async (
		ctx,
		args,
	): Promise<Infer<typeof createdCallbackValidator>> => {
		const caller = await requireAppCaller(ctx);
		const name = text(args.name, LIMITS.name);
		if (!name) throw appError("invalidInput");
		const url = callbackUrlOf(args.url);
		const secret = newSigningSecret();
		const connection: Infer<typeof publicConnectionValidator> =
			await ctx.runMutation(internal.connections.insert, {
				owner: caller.userId,
				kind: "callback",
				provider: "webhook",
				auth: "signingSecret",
				name,
				account: url.host,
				urlCipher: await encryptSecret(url.href),
				secretCipher: await encryptSecret(secret),
				secretHint: secret.slice(-4),
			});
		return { connection, secret };
	},
});

/** "Maak een nieuw geheim": replaces a callback's signing secret, shown once. */
export const rotateSecret = action({
	args: { connectionId: v.id("connections") },
	returns: createdCallbackValidator,
	handler: async (
		ctx,
		{ connectionId },
	): Promise<Infer<typeof createdCallbackValidator>> => {
		const caller = await requireAppCaller(ctx);
		const secret = newSigningSecret();
		const connection: Infer<typeof publicConnectionValidator> =
			await ctx.runMutation(internal.connections.replaceSecret, {
				owner: caller.userId,
				connectionId,
				kind: "callback",
				secretCipher: await encryptSecret(secret),
				secretHint: secret.slice(-4),
			});
		return { connection, secret };
	},
});

const insertArgs = {
	owner: v.string(),
	kind: connectionKindValidator,
	provider: v.string(),
	auth: connectionAuthValidator,
	name: v.string(),
	account: v.optional(v.string()),
	scopes: v.optional(v.array(v.string())),
	urlCipher: v.optional(v.string()),
	secretCipher: v.optional(v.string()),
	secretHint: v.optional(v.string()),
};

/**
 * Inserts a connection whose name is free among the owner's connections of
 * that kind (`nameTaken` otherwise). Shared by `insert` and an applied setup
 * proposal (APP-1176), which adds callbacks inside its own mutation.
 */
export async function insertConnection(
	ctx: MutationCtx,
	args: Infer<ReturnType<typeof v.object<typeof insertArgs>>>,
): Promise<Doc<"connections">> {
	const sameKind = await ctx.db
		.query("connections")
		.withIndex("by_owner_kind", (q) =>
			q.eq("owner", args.owner).eq("kind", args.kind),
		)
		.collect();
	if (
		sameKind.some((row) => row.name.toLowerCase() === args.name.toLowerCase())
	)
		throw appError("nameTaken");
	if (args.kind === "callback") await assertCanAddCallback(ctx, args.owner);
	await refuseIfDeleted(ctx, args.owner);
	const id = await ctx.db.insert("connections", {
		...args,
		// A new callback grants no cleanup until a switch is turned on, never
		// through the deprecated `HELM_CLEANUP_OPERATOR` (APP-2232).
		...(args.kind === "callback" ? { cleanupAgents: [] } : {}),
		keyVersion: KEY_VERSION,
		status: "active",
		createdAt: Date.now(),
		updatedAt: nextStamp(args.kind, sameKind),
	});
	const row = await ctx.db.get(id);
	if (!row) throw appError("notFound");
	return row;
}

export const insert = internalMutation({
	args: insertArgs,
	returns: publicConnectionValidator,
	handler: async (ctx, args) =>
		publicConnection(await insertConnection(ctx, args)),
});

export const replaceSecret = internalMutation({
	args: {
		owner: v.string(),
		connectionId: v.id("connections"),
		kind: connectionKindValidator,
		secretCipher: v.string(),
		secretHint: v.optional(v.string()),
		account: v.optional(v.string()),
		scopes: v.optional(v.array(v.string())),
	},
	returns: publicConnectionValidator,
	handler: async (ctx, args) => {
		const row = await ctx.db.get(args.connectionId);
		if (!row || row.owner !== args.owner || row.kind !== args.kind)
			throw appError("notFound");
		const sameKind = await ctx.db
			.query("connections")
			.withIndex("by_owner_kind", (q) =>
				q.eq("owner", args.owner).eq("kind", args.kind),
			)
			.collect();
		await ctx.db.patch(row._id, {
			secretCipher: args.secretCipher,
			secretHint: args.secretHint,
			keyVersion: KEY_VERSION,
			account: args.account ?? row.account,
			scopes: args.scopes ?? row.scopes,
			status: "active",
			lastError: undefined,
			updatedAt: nextStamp(args.kind, sameKind),
		});
		const updated = await ctx.db.get(row._id);
		if (!updated) throw appError("notFound");
		return publicConnection(updated);
	},
});

/** Renames a connection. */
export const rename = mutation({
	args: { connectionId: v.id("connections"), name: v.string() },
	returns: publicConnectionValidator,
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		const row = await ctx.db.get(args.connectionId);
		if (!row || row.owner !== caller.userId) throw appError("notFound");
		const name = text(args.name, LIMITS.name);
		if (!name) throw appError("invalidInput");
		const sameKind = await ctx.db
			.query("connections")
			.withIndex("by_owner_kind", (q) =>
				q.eq("owner", caller.userId).eq("kind", row.kind),
			)
			.collect();
		if (
			sameKind.some(
				(other) =>
					other._id !== row._id &&
					other.name.toLowerCase() === name.toLowerCase(),
			)
		)
			throw appError("nameTaken");
		await ctx.db.patch(row._id, {
			name,
			updatedAt: nextStamp(row.kind, sameKind),
		});
		const updated = await ctx.db.get(row._id);
		if (!updated) throw appError("notFound");
		return publicConnection(updated);
	},
});

/**
 * Removes a connection and its secret. Refused while a route still uses it
 * (`connectionInUse`); its sources go with it.
 */
export const remove = mutation({
	args: { connectionId: v.id("connections") },
	returns: v.null(),
	handler: async (ctx, { connectionId }) => {
		const caller = await requireAppCaller(ctx);
		const row = await ctx.db.get(connectionId);
		if (!row || row.owner !== caller.userId) throw appError("notFound");
		const routes = await ctx.db
			.query("routes")
			.withIndex("by_owner_order", (q) => q.eq("owner", caller.userId))
			.collect();
		if (
			routes.some((route) =>
				route.actions.some((a) => a.connectionId === connectionId),
			)
		)
			throw appError("connectionInUse");
		const sources = await ctx.db
			.query("sources")
			.withIndex("by_connection", (q) => q.eq("connectionId", connectionId))
			.collect();
		// Its sources' issues leave Helm with them; Linear does not change.
		await closeSourceItems(
			ctx,
			caller.userId,
			sources.map((source) => source._id),
		);
		for (const source of sources) await ctx.db.delete(source._id);
		await ctx.db.delete(connectionId);
		if (row.kind === "callback") {
			// The removed row may have carried the last change. Another one takes
			// it over, so later stamps stay above it. Not a revoked one, as that
			// would move its revocation date; with only those left, the mark still
			// differs from every earlier one by its ids (`threadStartMark`).
			const callbacks = await ownerCallbacks(ctx, caller.userId);
			const heir = callbacks.find((other) => other.status !== "revoked");
			if (heir)
				await ctx.db.patch(heir._id, {
					updatedAt: nextStamp("callback", [...callbacks, row]),
				});
		}
		return null;
	},
});

/** How many cleanup operators one callback can have. */
const CLEANUP_AGENTS_MAX = 20;

/**
 * A cleanup switch in Verbindingen (APP-2173): allows or stops one of the
 * caller's connected agents to clean up after other agents on one of the
 * caller's callbacks. Only the Helm app calls it, never an agent, so no agent
 * can grant itself authority. Turning one on needs an active callback and an
 * agent returned by `cleanupAgents`, under the name Helm knows it by; turning one
 * off always works, so a grant can be withdrawn after its agent ages out of
 * that list or the callback is revoked. The first change copies what the
 * deprecated `HELM_CLEANUP_OPERATOR` granted on this callback, so from then
 * on the callback's own list alone decides, even when it is empty.
 */
export const setCleanupAgent = mutation({
	args: {
		connectionId: v.id("connections"),
		clientId: v.string(),
		on: v.boolean(),
	},
	returns: publicConnectionValidator,
	handler: async (ctx, { connectionId, clientId, on }) => {
		const caller = await requireAppCaller(ctx);
		if (!clientId || clientId.length > LIMITS.url)
			throw appError("invalidInput");
		const row = await ctx.db.get(connectionId);
		if (!row || row.owner !== caller.userId || row.kind !== "callback")
			throw appError("notFound");
		const agents = on ? await recentAgents(ctx, caller.userId) : [];
		const names = new Map(agents.map((a) => [a.clientId, a.name]));
		const current = effectiveCleanupAgents(row, names);
		const rest = current.filter((agent) => agent.clientId !== clientId);
		let next = rest;
		if (on) {
			if (row.status !== "active") throw appError("invalidInput");
			const name = names.get(clientId);
			if (name === undefined) throw appError("invalidInput");
			if (rest.length >= CLEANUP_AGENTS_MAX)
				throw appError("cleanupAgentsLimit");
			next = [...rest, { clientId, name }];
		}
		const changed =
			on !== current.some((agent) => agent.clientId === clientId) ||
			row.cleanupAgents === undefined;
		if (changed) {
			await ctx.db.patch(row._id, {
				cleanupAgents: next,
				// A revoked callback shows `updatedAt` as its revocation date.
				...(row.status === "revoked"
					? {}
					: {
							updatedAt: nextStamp(
								"callback",
								await ownerCallbacks(ctx, caller.userId),
							),
						}),
			});
			await audit(ctx, {
				owner: caller.userId,
				actor: actorOf(caller),
				action: on ? "cleanup.allow" : "cleanup.stop",
				detail: `${row._id}:${clientId}`,
			});
		}
		const updated = await ctx.db.get(row._id);
		if (!updated) throw appError("notFound");
		return publicConnection(updated, names);
	},
});

const providerValidator = v.union(v.literal("linear"), v.literal("github"));

// Check again on return: the team can change while consent is pending.
// The code exchange also reads the Linear workspace name.
function requireOAuthAllowed(
	userId: string,
	provider: OAuthProvider,
	redirectUri: string,
) {
	if (!redirectUriAllowed(provider, redirectUri))
		throw appError("invalidInput");
	if (provider === "linear" && linearConfinement(userId)?.teamId === null)
		throw appError("actionUnavailable");
}

/**
 * Starts connecting Linear or GitHub: the authorize URL to open (a redirect
 * on web, a system sheet on iOS). `redirectUri` is the web origin plus
 * `/connections/{provider}/callback`; the state binds the flow to the caller
 * and expires after ten minutes.
 */
export const oauthStart = action({
	args: { provider: providerValidator, redirectUri: v.string() },
	returns: v.object({ url: v.string() }),
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		requireOAuthAllowed(caller.userId, args.provider, args.redirectUri);
		const state = await signState({
			owner: caller.userId,
			provider: args.provider,
			expiresAt: Date.now() + 10 * 60_000,
		});
		return { url: authorizeUrl(args.provider, args.redirectUri, state) };
	},
});

/**
 * Finishes the flow on the callback page: exchanges the code, stores the
 * token encrypted, and creates the connection. One GitHub grant serves both
 * Issues and Code, so it creates both. Connecting again refreshes the token.
 */
export const oauthComplete = action({
	args: {
		provider: providerValidator,
		code: v.string(),
		state: v.string(),
		redirectUri: v.string(),
	},
	returns: v.array(publicConnectionValidator),
	handler: async (
		ctx,
		args,
	): Promise<Infer<typeof publicConnectionValidator>[]> => {
		const caller = await requireAppCaller(ctx);
		requireOAuthAllowed(caller.userId, args.provider, args.redirectUri);
		const state = await verifyState(args.state);
		if (
			!state ||
			state.owner !== caller.userId ||
			state.provider !== args.provider
		)
			throw appError("invalidInput");
		const grant = await exchangeCode(
			args.provider,
			args.code.slice(0, 500),
			args.redirectUri,
		);
		const secretCipher = await encryptSecret(grant.accessToken);
		const refreshCipher = grant.refreshToken
			? await encryptSecret(grant.refreshToken)
			: undefined;
		const kinds: ConnectionKind[] =
			args.provider === "github" ? ["issues", "code"] : ["issues"];
		return await ctx.runMutation(internal.connections.upsertOAuth, {
			owner: caller.userId,
			provider: args.provider,
			kinds,
			account: grant.account,
			scopes: grant.scopes,
			secretCipher,
			refreshCipher,
			tokenExpiresAt: grant.expiresAt,
		});
	},
});

export const upsertOAuth = internalMutation({
	args: {
		owner: v.string(),
		provider: v.string(),
		kinds: v.array(connectionKindValidator),
		account: v.optional(v.string()),
		scopes: v.array(v.string()),
		secretCipher: v.string(),
		refreshCipher: v.optional(v.string()),
		tokenExpiresAt: v.optional(v.number()),
	},
	returns: v.array(publicConnectionValidator),
	handler: async (ctx, args) => {
		// An OAuth exchange that finishes after deletion stores nothing.
		await refuseIfDeleted(ctx, args.owner);
		const now = Date.now();
		const ids: Id<"connections">[] = [];
		for (const kind of args.kinds) {
			const rows = await ctx.db
				.query("connections")
				.withIndex("by_owner_kind", (q) =>
					q.eq("owner", args.owner).eq("kind", kind),
				)
				.collect();
			const existing = rows.find(
				(row) => row.provider === args.provider && row.account === args.account,
			);
			const fields = {
				secretCipher: args.secretCipher,
				refreshCipher: args.refreshCipher,
				tokenExpiresAt: args.tokenExpiresAt,
				keyVersion: KEY_VERSION,
				scopes: args.scopes,
				status: "active" as const,
				lastError: undefined,
				updatedAt: now,
			};
			if (existing) {
				await ctx.db.patch(existing._id, fields);
				ids.push(existing._id);
				continue;
			}
			const base = `${args.provider === "github" ? "GitHub" : "Linear"}${args.account ? ` · ${args.account}` : ""}`;
			let name = base;
			for (let n = 2; rows.some((row) => row.name === name); n++)
				name = `${base} (${n})`;
			ids.push(
				await ctx.db.insert("connections", {
					owner: args.owner,
					kind,
					provider: args.provider,
					auth: "oauth",
					name,
					account: args.account,
					createdAt: now,
					...fields,
				}),
			);
		}
		const out = [];
		for (const id of ids) {
			const row = await ctx.db.get(id);
			if (row) out.push(publicConnection(row));
		}
		return out;
	},
});

/** Which providers each kind offers in this version (for "+ Verbinding"). */
export const providers = query({
	args: {},
	returns: v.array(
		v.object({
			kind: connectionKindValidator,
			providers: v.array(v.string()),
			oauth: v.array(v.string()),
		}),
	),
	handler: async (ctx) => {
		await requireAppCaller(ctx);
		return (Object.keys(CONNECTION_PROVIDERS) as ConnectionKind[]).map(
			(kind) => ({
				kind,
				providers: [...CONNECTION_PROVIDERS[kind]],
				oauth: [...CONNECTION_PROVIDERS[kind]].filter((p) =>
					(OAUTH_PROVIDERS as readonly string[]).includes(p),
				) as OAuthProvider[],
			}),
		);
	},
});

async function ownerCallbacks(ctx: MutationCtx, owner: string) {
	return await ctx.db
		.query("connections")
		.withIndex("by_owner_kind", (q) =>
			q.eq("owner", owner).eq("kind", "callback"),
		)
		.collect();
}

/**
 * Names one state of the owner's T3 start: the live callback, the last
 * change to any of the owner's callbacks, and which callbacks there are. The
 * live id alone would not do: a mark that moved away and came back would look
 * untouched to an old undo. Every write to a callback, its revocation
 * included, stamps later than all of them (`nextStamp`), so the newest date
 * only drops when its callback is removed (see `remove`); a removed id never
 * comes back, so the mark still never repeats (APP-1563).
 */
function threadStartMark(callbacks: Doc<"connections">[]): string {
	const live = callbacks.find(isLiveThreadStart)?._id ?? "none";
	const changedAt = Math.max(0, ...callbacks.map((row) => row.updatedAt));
	const ids = callbacks.map((row) => row._id).sort();
	return `${live}:${changedAt}:${ids.join(",")}`;
}

/**
 * Turns the "T3 start" on or off for one of `owner`'s callback connections
 * (APP-1099, APP-1209; designs/connections/t3-start_final.md). Turning one on
 * moves the mark in one step (design 2A): every other callback of the owner
 * loses `threadStart`, revoked ones included, so a red "was T3-start" goes
 * away once a new one is chosen. The server keeps at most one per owner. A
 * revoked callback cannot be turned on; one that is revoked while marked
 * keeps the mark but no longer counts (`threadStarts.startConnection`).
 *
 * Returns the callback as it now is, and `replaced`: the live (not revoked)
 * callback that lost the mark in this same transaction, or null. Turning on
 * names the one it moved from; turning off names this one if it was marked.
 * The toast and its undo use `replaced`, never what the client last
 * rendered, so quick switches in a row still undo to the right callback.
 *
 * `mark` names the state this call left (`threadStartMark`), and `expect` is
 * for undo: the `mark` of the undone save. When the owner's mark is another
 * by now, a newer choice was made since, here or on another device, even one
 * that ended on the same callback: nothing changes and `applied` is false.
 */
async function applyThreadStart(
	ctx: MutationCtx,
	owner: string,
	connectionId: Id<"connections">,
	on: boolean,
	expect?: string,
) {
	const row = await ctx.db.get(connectionId);
	if (!row || row.owner !== owner || row.kind !== "callback")
		throw appError("notFound");
	const callbacks = await ownerCallbacks(ctx, owner);
	const mark = threadStartMark(callbacks);
	if (expect !== undefined && expect !== mark)
		return {
			applied: false,
			mark,
			connection: publicConnection(row),
			replaced: null,
		};
	const now = nextStamp("callback", callbacks);
	let replaced: Doc<"connections"> | null = null;
	if (on) {
		if (row.status === "revoked") throw appError("invalidInput");
		for (const other of callbacks)
			if (other._id !== row._id && other.purpose === THREAD_START_PURPOSE) {
				// A revoked callback keeps its `updatedAt`: clients show it as the
				// revocation date.
				if (other.status === "revoked")
					await ctx.db.patch(other._id, { purpose: undefined });
				else {
					replaced = other;
					await ctx.db.patch(other._id, { purpose: undefined, updatedAt: now });
				}
			}
		if (row.purpose !== THREAD_START_PURPOSE)
			await ctx.db.patch(row._id, {
				purpose: THREAD_START_PURPOSE,
				updatedAt: now,
			});
	} else if (row.purpose !== undefined) {
		// As above: a revoked row keeps its revocation date.
		if (row.status === "revoked")
			await ctx.db.patch(row._id, { purpose: undefined });
		else {
			replaced = row;
			await ctx.db.patch(row._id, { purpose: undefined, updatedAt: now });
		}
	}
	const updated = await ctx.db.get(row._id);
	if (!updated) throw appError("notFound");
	return {
		applied: true,
		mark: threadStartMark(await ownerCallbacks(ctx, owner)),
		connection: publicConnection(updated),
		replaced: replaced ? publicConnection(replaced) : null,
	};
}

/**
 * The "T3-start" switch on a callback in Verbindingen (APP-1209): marks the
 * caller's callback as the one "Prepare in T3" sends to, moving the mark from
 * any other, or unmarks it. Undo calls it again for the previous callback,
 * with `expect` so it never overwrites a newer choice (`applyThreadStart`).
 */
export const setThreadStart = mutation({
	args: {
		connectionId: v.id("connections"),
		on: v.boolean(),
		/** Undo only: the `mark` the undone save returned. */
		expect: v.optional(v.string()),
	},
	returns: v.object({
		/** False when `expect` no longer holds: nothing changed. */
		applied: v.boolean(),
		/** The T3 start as this call left it, for the undo's `expect`. Opaque. */
		mark: v.string(),
		connection: publicConnectionValidator,
		/** The live callback that lost the mark in this call, for the toast and undo. */
		replaced: v.union(publicConnectionValidator, v.null()),
	}),
	handler: async (ctx, { connectionId, on, expect }) => {
		const caller = await requireAppCaller(ctx);
		return await applyThreadStart(ctx, caller.userId, connectionId, on, expect);
	},
});

/**
 * `setThreadStart` for a given owner, for `convex run` and tests: the same
 * rules, the mark moves.
 */
export const setPurpose = internalMutation({
	args: {
		owner: v.string(),
		connectionId: v.id("connections"),
		purpose: v.optional(connectionPurposeValidator),
	},
	returns: publicConnectionValidator,
	handler: async (ctx, { owner, connectionId, purpose }) =>
		(await applyThreadStart(ctx, owner, connectionId, purpose !== undefined))
			.connection,
});
