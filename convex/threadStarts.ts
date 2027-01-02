import { LIMITS } from "@helm/core/model";
import { t3ThreadUrl } from "@helm/core/ref-url";
import { THREAD_START_TIMEOUT_MS } from "@helm/core/thread-start";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	action,
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "./_generated/server";
import { refuseIfDeleted } from "./lib/accountDeletion";
import { requireAppCaller, requireCaller } from "./lib/auth";
import { decryptSecret, standardWebhookHeaders } from "./lib/crypto";
import { appError } from "./lib/errors";
import { audit, ownItem, requiredText, text } from "./lib/items";
import {
	isLiveThreadStart,
	publicThreadStart,
	publicThreadStartValidator,
	threadStartOf,
} from "./lib/threadStarts";
import { startedThreadValidator } from "./lib/validators";

/**
 * "Prepare in T3" (APP-1099; designs/item/APP-1099-data-model.md, approved
 * by Eric on 4 Dec 2026). A tap on a manual (`hands`) item sends one signed
 * request to the owner's "T3 start" callback connection: a T3 webhook task
 * on Eric's Mac. The task reads the item through MCP (never from the body),
 * creates an idle thread, and writes the thread and the filled-in prompt
 * back with `attach_thread`, repeating the request id it was sent. Nothing
 * is sent to the thread: Eric starts it himself.
 */

/** How long the webhook may take to answer before the request fails. */
const SEND_TIMEOUT_MS = 10_000;

/** The owner's live "T3 start" connection, if any. */
async function startConnection(
	ctx: QueryCtx | MutationCtx,
	owner: string,
): Promise<Doc<"connections"> | null> {
	const callbacks = await ctx.db
		.query("connections")
		.withIndex("by_owner_kind", (q) =>
			q.eq("owner", owner).eq("kind", "callback"),
		)
		.collect();
	return callbacks.find(isLiveThreadStart) ?? null;
}

/** An open manual item of the owner's, or the keyed reason it is not one. */
async function openHandsItem(
	ctx: QueryCtx | MutationCtx,
	owner: string,
	itemId: Id<"items">,
): Promise<Doc<"items">> {
	const item = await ownItem(ctx, owner, itemId);
	// A test item never reaches T3 (APP-2270).
	if (item.kind !== "hands" || item.isTestData) throw appError("notFound");
	if (item.status !== "open") throw appError("itemClosed");
	return item;
}

/**
 * The card's data for every open manual item: whether the owner has a "T3
 * start" connection, and each item's start request. App only.
 */
export const list = query({
	args: {},
	returns: v.object({
		connected: v.boolean(),
		starts: v.array(publicThreadStartValidator),
	}),
	handler: async (ctx) => {
		const caller = await requireAppCaller(ctx);
		// The owner's start rows, newest first, joined back to their items: a
		// row of an answered or closed item has no card. The same cap as the
		// inbox: a card shows only on an item it lists.
		const rows = await ctx.db
			.query("threadStarts")
			.withIndex("by_owner", (q) => q.eq("owner", caller.userId))
			.order("desc")
			.take(LIMITS.listPage * 5);
		const starts = [];
		for (const row of rows) {
			const item = await ctx.db.get(row.itemId);
			if (
				item?.owner !== caller.userId ||
				item.kind !== "hands" ||
				item.status !== "open"
			)
				continue;
			starts.push(publicThreadStart(row));
		}
		return {
			connected: (await startConnection(ctx, caller.userId)) !== null,
			starts,
		};
	},
});

/** 128 random bits as hex, from the platform's CSPRNG. */
function newRequestId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
		"",
	);
}

/**
 * "Voorbereiden in T3" and "Opnieuw". Idempotent per item: while a request is
 * pending, or once its thread is there, a tap returns the row unchanged and
 * sends nothing. Only a failed request, or a pending one past its minute, is
 * sent again, with a new request id.
 * An action, so the request id comes from real randomness. App only.
 */
export const request = action({
	args: { itemId: v.id("items") },
	returns: publicThreadStartValidator,
	handler: async (
		ctx,
		{ itemId },
	): Promise<Infer<typeof publicThreadStartValidator>> => {
		const caller = await requireAppCaller(ctx);
		return await ctx.runMutation(internal.threadStarts.begin, {
			owner: caller.userId,
			itemId,
			requestId: newRequestId(),
		});
	},
});

export const begin = internalMutation({
	args: { owner: v.string(), itemId: v.id("items"), requestId: v.string() },
	returns: publicThreadStartValidator,
	handler: async (ctx, { owner, itemId, requestId }) => {
		const item = await openHandsItem(ctx, owner, itemId);
		const existing = await threadStartOf(ctx, item._id);
		const now = Date.now();
		// A pending request past its minute counts as failed even when the
		// scheduled timeout has not run yet, so a tap then retries it at once.
		const stale =
			existing?.state === "pending" &&
			existing.requestedAt + THREAD_START_TIMEOUT_MS <= now;
		if (existing && existing.state !== "failed" && !stale)
			return publicThreadStart(existing);
		const connection = await startConnection(ctx, owner);
		if (!connection) throw appError("t3NotConnected");
		const fields = {
			connectionId: connection._id,
			state: "pending" as const,
			requestId,
			requestedAt: now,
			lastError: undefined,
			updatedAt: now,
		};
		let id: Id<"threadStarts">;
		if (existing) {
			id = existing._id;
			await ctx.db.patch(id, { ...fields, attempts: existing.attempts + 1 });
		} else {
			await refuseIfDeleted(ctx, owner);
			id = await ctx.db.insert("threadStarts", {
				owner,
				itemId: item._id,
				attempts: 1,
				createdAt: now,
				...fields,
			});
		}
		await ctx.scheduler.runAfter(0, internal.threadStarts.send, {
			threadStartId: id,
			requestId,
		});
		await ctx.scheduler.runAfter(
			THREAD_START_TIMEOUT_MS,
			internal.threadStarts.timeout,
			{ threadStartId: id, requestId },
		);
		await audit(ctx, {
			owner,
			actor: "user",
			action: "threadRequested",
			itemId: item._id,
		});
		const row = await ctx.db.get(id);
		if (!row) throw appError("notFound");
		return publicThreadStart(row);
	},
});

/** What `send` needs, while this request is still the pending one. */
export const loadForSend = internalQuery({
	args: { threadStartId: v.id("threadStarts"), requestId: v.string() },
	handler: async (ctx, { threadStartId, requestId }) => {
		const row = await ctx.db.get(threadStartId);
		if (row?.state !== "pending" || row.requestId !== requestId) return null;
		const connection = await ctx.db.get(row.connectionId);
		return {
			itemId: row.itemId,
			attempts: row.attempts,
			requestedAt: row.requestedAt,
			connection:
				connection && connection.owner === row.owner
					? {
							kind: connection.kind,
							status: connection.status,
							urlCipher: connection.urlCipher,
							secretCipher: connection.secretCipher,
						}
					: null,
		};
	},
});

/**
 * Sends one start request: once, no retries. The body says only which item
 * and which request; the T3 task reads the item through MCP and never trusts
 * this body. Signed with Standard Webhooks with the connection's secret.
 */
export const send = internalAction({
	args: { threadStartId: v.id("threadStarts"), requestId: v.string() },
	returns: v.null(),
	handler: async (ctx, { threadStartId, requestId }) => {
		const loaded = await ctx.runQuery(internal.threadStarts.loadForSend, {
			threadStartId,
			requestId,
		});
		if (!loaded) return null;
		const fail = (error: string) =>
			ctx.runMutation(internal.threadStarts.fail, {
				threadStartId,
				requestId,
				error,
			});
		const { connection } = loaded;
		// The mark is not checked again: a request already under way stays with
		// the callback `begin` chose, also when the mark has moved since
		// (APP-1209, "Server behaviour").
		if (connection?.kind !== "callback") {
			await fail("The T3 start connection is gone.");
			return null;
		}
		if (connection.status === "revoked") {
			await fail("The T3 start connection was revoked.");
			return null;
		}
		let url: string | undefined;
		let secret: string | undefined;
		try {
			url = connection.urlCipher
				? await decryptSecret(connection.urlCipher)
				: undefined;
			secret = connection.secretCipher
				? await decryptSecret(connection.secretCipher)
				: undefined;
		} catch {
			await fail("Helm could not read the connection's stored secret.");
			return null;
		}
		if (!url || !secret) {
			await fail("The T3 start connection has no URL or secret.");
			return null;
		}
		const body = JSON.stringify({
			type: "helm.item.start_thread",
			itemId: loaded.itemId,
			requestId,
			requestedAt: new Date(loaded.requestedAt).toISOString(),
		});
		const headers = {
			"Content-Type": "application/json",
			"User-Agent": "Helm-Webhooks/1",
			...(await standardWebhookHeaders({
				secret,
				id: `${threadStartId}_${loaded.attempts}`,
				timestamp: Date.now(),
				body,
			})),
		};
		let response: Response;
		try {
			response = await fetch(url, {
				method: "POST",
				headers,
				body,
				redirect: "manual",
				signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
			});
		} catch (error) {
			await fail(
				error instanceof Error && error.name === "TimeoutError"
					? "The webhook did not answer within 10 seconds."
					: "The webhook could not be reached.",
			);
			return null;
		}
		if (!response.ok)
			await fail(`The webhook answered HTTP ${response.status}.`);
		return null;
	},
});

/** Marks this request failed, unless a newer one or the thread came first. */
export const fail = internalMutation({
	args: {
		threadStartId: v.id("threadStarts"),
		requestId: v.string(),
		error: v.string(),
	},
	returns: v.null(),
	handler: async (ctx, { threadStartId, requestId, error }) => {
		const row = await ctx.db.get(threadStartId);
		if (row?.state !== "pending" || row.requestId !== requestId) return null;
		await ctx.db.patch(row._id, {
			state: "failed",
			lastError: error.slice(0, LIMITS.result),
			updatedAt: Date.now(),
		});
		return null;
	},
});

/** 60 s after a request: still pending means no thread came back. */
export const timeout = internalMutation({
	args: { threadStartId: v.id("threadStarts"), requestId: v.string() },
	returns: v.null(),
	handler: async (ctx, { threadStartId, requestId }) => {
		const row = await ctx.db.get(threadStartId);
		if (row?.state !== "pending" || row.requestId !== requestId) return null;
		await ctx.db.patch(row._id, {
			state: "failed",
			lastError: "No thread within 60 seconds.",
			updatedAt: Date.now(),
		});
		return null;
	},
});

/**
 * The T3 task's write-back (MCP `attach_thread`): the idle thread and the
 * filled-in prompt. The one exception to "only the poster changes an item":
 * any of the owner's connected apps that knows the current request id may
 * attach a thread, and nothing else. It writes only the start row and one
 * `thread` ref on the item. Refused alike (`notFound`) for another user's
 * item, an item that is not an open manual item, and a wrong or old request
 * id. A write-back after the timeout still lands: the thread exists, so
 * showing it beats orphaning it. Once a thread is attached, the same
 * write-back again returns it unchanged and any other is refused.
 */
export const attach = mutation({
	args: {
		/** Any text: see `ownItem`. */
		itemId: v.string(),
		requestId: v.string(),
		thread: startedThreadValidator,
		prompt: v.string(),
	},
	returns: publicThreadStartValidator,
	handler: async (ctx, args) => {
		const caller = await requireCaller(ctx);
		// Connected apps only: the app has no reason to fake a write-back.
		if (!caller.clientId) throw appError("notFound");
		const item = await ownItem(ctx, caller, args.itemId);
		const row = await threadStartOf(ctx, item._id);
		if (
			item.kind !== "hands" ||
			item.status !== "open" ||
			!row ||
			!sameSecret(row.requestId, args.requestId)
		)
			throw appError("notFound");
		const thread = {
			id: requiredText(args.thread.id, LIMITS.refExternalId),
			url: t3ThreadUrl(args.thread.url.trim()) ?? invalid(),
			title: text(args.thread.title, LIMITS.title),
		};
		const prompt = requiredText(args.prompt, LIMITS.prompt);
		if (row.state === "ready") {
			if (row.thread?.id === thread.id && row.thread.url === thread.url)
				return publicThreadStart(row);
			throw appError("notFound");
		}
		const now = Date.now();
		await ctx.db.patch(row._id, {
			state: "ready",
			thread,
			prompt,
			readyAt: now,
			clientId: caller.clientId,
			lastError: undefined,
			updatedAt: now,
		});
		const known = item.refs.some(
			(ref) => ref.kind === "thread" && ref.externalId === thread.id,
		);
		// A full ref list keeps its refs; the card still shows the thread.
		// `updatedAt` stays: it is the version an answer repeats, and an added
		// thread ref changes nothing Eric answers, so his "Gedaan" with the
		// version he saw before it must not fail with `itemChanged` (APP-1210).
		// No delivery reads it; clients see the ref through their live query.
		if (!known && item.refs.length < LIMITS.refs)
			await ctx.db.patch(item._id, {
				refs: [
					...item.refs,
					{
						kind: "thread",
						provider: "t3",
						externalId: thread.id,
						url: thread.url,
					},
				],
			});
		await audit(ctx, {
			owner: caller.userId,
			actor: `agent:${caller.clientId}`,
			action: "threadAttached",
			itemId: item._id,
			detail: thread.id,
		});
		const updated = await ctx.db.get(row._id);
		if (!updated) throw appError("notFound");
		return publicThreadStart(updated);
	},
});

function invalid(): never {
	throw appError("invalidInput");
}

/** Compares two request ids without an early exit on the first difference. */
function sameSecret(expected: string, given: string): boolean {
	const a = new TextEncoder().encode(expected);
	const b = new TextEncoder().encode(given.slice(0, 256));
	let diff = a.length ^ b.length;
	for (let i = 0; i < a.length; i++) diff |= a[i] ^ (b[i] ?? 0);
	return diff === 0;
}
