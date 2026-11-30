import { isDeliverableAction, LIMITS } from "@helm/core/model";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
	internalAction,
	internalMutation,
	mutation,
} from "./_generated/server";
import { requireAppCaller } from "./lib/auth";
import { decryptSecret, standardWebhookHeaders } from "./lib/crypto";
import { MAX_ATTEMPTS, RETRY_DELAYS_MS } from "./lib/deliveries";
import { appError } from "./lib/errors";
import { audit, publicDelivery, publicDeliveryValidator } from "./lib/items";

/** How long one callback may take before it counts as failed. */
const TIMEOUT_MS = 10_000;

/** How long a claimed attempt is reserved for its run: over the timeout. */
const CLAIM_MS = 11 * 60_000; // Past Convex's 10-minute action limit.

/**
 * Claims one attempt for one run and returns what it needs. Only the run
 * scheduled for this attempt number gets it, and only while no other run
 * holds it, so a late run and the sweep's run never both send.
 */
export const claim = internalMutation({
	args: { deliveryId: v.id("deliveries"), attempt: v.number() },
	handler: async (ctx, { deliveryId, attempt }) => {
		const delivery = await ctx.db.get(deliveryId);
		const now = Date.now();
		if (
			delivery?.state !== "pending" ||
			delivery.attempts !== attempt ||
			(delivery.claimedUntil ?? 0) > now
		)
			return null;
		const claimId = `${now}-${Math.random().toString(36).slice(2)}`;
		await ctx.db.patch(delivery._id, { claimedUntil: now + CLAIM_MS, claimId });
		const answer = await ctx.db.get(delivery.answerId);
		const item = await ctx.db.get(delivery.itemId);
		if (!answer || !item || answer.supersededAt !== undefined) return null;
		const connection = delivery.connectionId
			? await ctx.db.get(delivery.connectionId)
			: null;
		return {
			claimId,
			delivery,
			answer: { id: answer._id, at: answer.at },
			item: { id: item._id, callback: item.callback },
			connection:
				connection && connection.owner === delivery.owner
					? {
							status: connection.status,
							kind: connection.kind,
							urlCipher: connection.urlCipher,
							secretCipher: connection.secretCipher,
						}
					: null,
		};
	},
});

/** Records one attempt and schedules the next one when it failed. */
export const record = internalMutation({
	args: {
		deliveryId: v.id("deliveries"),
		/** The attempt and claim this run holds; any other result is dropped. */
		attempt: v.number(),
		claimId: v.string(),
		ok: v.boolean(),
		result: v.optional(v.string()),
		error: v.optional(v.string()),
		/** Retrying cannot help (no adapter, revoked connection). */
		final: v.optional(v.boolean()),
	},
	returns: v.null(),
	handler: async (ctx, args) => {
		const delivery = await ctx.db.get(args.deliveryId);
		if (
			delivery?.state !== "pending" ||
			delivery.attempts !== args.attempt ||
			delivery.claimId !== args.claimId
		)
			return null;
		const now = Date.now();
		const attempts = delivery.attempts + 1;
		if (args.ok) {
			await ctx.db.patch(delivery._id, {
				state: "done",
				attempts,
				result: args.result?.slice(0, LIMITS.result),
				lastError: undefined,
				nextAttemptAt: undefined,
				claimedUntil: undefined,
				claimId: undefined,
				updatedAt: now,
			});
			// The connection may have been removed while the request was out.
			const connection = delivery.connectionId
				? await ctx.db.get(delivery.connectionId)
				: null;
			if (connection)
				await ctx.db.patch(connection._id, {
					lastUsedAt: now,
					lastError: undefined,
				});
			await audit(ctx, {
				owner: delivery.owner,
				actor: "helm",
				action: "delivered",
				itemId: delivery.itemId,
				detail: delivery.action,
			});
			return null;
		}
		const error = (args.error ?? "Delivery failed").slice(0, LIMITS.result);
		const delay = RETRY_DELAYS_MS[attempts - 1];
		if (args.final || attempts >= MAX_ATTEMPTS || delay === undefined) {
			await ctx.db.patch(delivery._id, {
				state: "failed",
				attempts,
				lastError: error,
				nextAttemptAt: undefined,
				claimedUntil: undefined,
				claimId: undefined,
				updatedAt: now,
			});
			await audit(ctx, {
				owner: delivery.owner,
				actor: "helm",
				action: "deliveryFailed",
				itemId: delivery.itemId,
				detail: `${delivery.action}: ${error}`,
			});
			return null;
		}
		await ctx.db.patch(delivery._id, {
			attempts,
			lastError: error,
			nextAttemptAt: now + delay,
			claimedUntil: undefined,
			claimId: undefined,
			updatedAt: now,
		});
		await ctx.scheduler.runAfter(delay, internal.deliveries.run, {
			deliveryId: delivery._id,
			attempt: attempts,
		});
		return null;
	},
});

/**
 * Sends one delivery. A callback only says "item X has an answer"; the
 * asker reads the answer through MCP with its own token and never trusts
 * this body. Signed with Standard Webhooks when it goes to a callback
 * connection (which has a secret); a one-off item URL carries its own token.
 */
export const run = internalAction({
	args: { deliveryId: v.id("deliveries"), attempt: v.number() },
	returns: v.null(),
	handler: async (ctx, { deliveryId, attempt }) => {
		const loaded = await ctx.runMutation(internal.deliveries.claim, {
			deliveryId,
			attempt,
		});
		if (!loaded) return null;
		const { claimId, delivery, connection, item, answer } = loaded;
		const fail = (error: string, final = false) =>
			ctx.runMutation(internal.deliveries.record, {
				deliveryId,
				attempt,
				claimId,
				ok: false,
				error,
				final,
			});
		if (!isDeliverableAction(delivery.action)) {
			await fail("Helm cannot deliver this action yet.", true);
			return null;
		}
		let url: string | undefined;
		let secret: string | undefined;
		try {
			if (delivery.connectionId) {
				if (connection?.kind !== "callback") {
					await fail("The callback connection is gone.", true);
					return null;
				}
				if (connection.status === "revoked") {
					await fail("The callback connection was revoked.", true);
					return null;
				}
				url = connection.urlCipher
					? await decryptSecret(connection.urlCipher)
					: undefined;
				secret = connection.secretCipher
					? await decryptSecret(connection.secretCipher)
					: undefined;
			} else if (delivery.itemCallback && item.callback?.urlCipher) {
				url = await decryptSecret(item.callback.urlCipher);
			}
		} catch {
			await fail("Helm could not read the callback's stored secret.", true);
			return null;
		}
		if (!url) {
			await fail("The callback has no URL.", true);
			return null;
		}
		const body = JSON.stringify({
			type: "helm.item.answered",
			itemId: item.id,
			answerId: answer.id,
			answeredAt: new Date(answer.at).toISOString(),
		});
		const headers: Record<string, string> = {
			"Content-Type": "application/json",
			"User-Agent": "Helm-Webhooks/1",
		};
		if (secret)
			Object.assign(
				headers,
				await standardWebhookHeaders({
					secret,
					id: delivery._id,
					timestamp: Date.now(),
					body,
				}),
			);
		let response: Response;
		try {
			response = await fetch(url, {
				method: "POST",
				headers,
				body,
				redirect: "manual",
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
		} catch (error) {
			await fail(
				error instanceof Error && error.name === "TimeoutError"
					? "The callback did not answer within 10 seconds."
					: "The callback could not be reached.",
			);
			return null;
		}
		// Recorded outside the fetch's try: a failure to store a success must
		// not be mistaken for an unreachable callback.
		if (response.ok) {
			await ctx.runMutation(internal.deliveries.record, {
				deliveryId,
				attempt,
				claimId,
				ok: true,
				result: `HTTP ${response.status}`,
			});
			return null;
		}
		// 4xx other than 408/429 will not get better by retrying.
		const final =
			response.status >= 400 &&
			response.status < 500 &&
			response.status !== 408 &&
			response.status !== 429;
		await fail(`The callback answered HTTP ${response.status}.`, final);
		return null;
	},
});

/** "Opnieuw versturen": sends a failed delivery again, from attempt one. */
export const retry = mutation({
	args: { deliveryId: v.id("deliveries") },
	returns: publicDeliveryValidator,
	handler: async (ctx, { deliveryId }) => {
		const caller = await requireAppCaller(ctx);
		const delivery = await ctx.db.get(deliveryId);
		if (!delivery || delivery.owner !== caller.userId)
			throw appError("notFound");
		const answer = await ctx.db.get(delivery.answerId);
		if (delivery.state !== "failed" || !answer || answer.supersededAt)
			throw appError("itemClosed");
		const now = Date.now();
		await ctx.db.patch(delivery._id, {
			state: "pending",
			attempts: 0,
			nextAttemptAt: now,
			lastError: undefined,
			claimedUntil: undefined,
			claimId: undefined,
			updatedAt: now,
		});
		await ctx.scheduler.runAfter(0, internal.deliveries.run, {
			deliveryId,
			attempt: 0,
		});
		const updated = await ctx.db.get(delivery._id);
		if (!updated) throw appError("notFound");
		return publicDelivery(updated);
	},
});

/**
 * The hourly safety net: a pending delivery whose attempt is over an hour
 * late (its scheduled run was lost) is scheduled again. Bounded per run.
 */
export const sweep = internalMutation({
	args: {},
	returns: v.number(),
	handler: async (ctx) => {
		const late = await ctx.db
			.query("deliveries")
			.withIndex("by_state_next", (q) =>
				q.eq("state", "pending").lt("nextAttemptAt", Date.now() - 60 * 60_000),
			)
			.take(100);
		let scheduled = 0;
		for (const delivery of late) {
			// A run holding the attempt is not lost, only slow.
			if ((delivery.claimedUntil ?? 0) > Date.now()) continue;
			scheduled++;
			await ctx.db.patch(delivery._id, {
				nextAttemptAt: Date.now(),
				updatedAt: Date.now(),
			});
			await ctx.scheduler.runAfter(0, internal.deliveries.run, {
				deliveryId: delivery._id,
				attempt: delivery.attempts,
			});
		}
		return scheduled;
	},
});
