import { isDeliverableAction, LIMITS } from "@helm/core/model";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
	internalAction,
	internalMutation,
	internalQuery,
	mutation,
} from "./_generated/server";
import { requireAppCaller } from "./lib/auth";
import { decryptSecret, standardWebhookHeaders } from "./lib/crypto";
import { MAX_ATTEMPTS, RETRY_DELAYS_MS } from "./lib/deliveries";
import { appError } from "./lib/errors";
import { audit, publicDelivery, publicDeliveryValidator } from "./lib/items";

/** How long one callback may take before it counts as failed. */
const TIMEOUT_MS = 10_000;

/** Everything one delivery attempt needs, read in one transaction. */
export const load = internalQuery({
	args: { deliveryId: v.id("deliveries") },
	handler: async (ctx, { deliveryId }) => {
		const delivery = await ctx.db.get(deliveryId);
		if (delivery?.state !== "pending") return null;
		const answer = await ctx.db.get(delivery.answerId);
		const item = await ctx.db.get(delivery.itemId);
		if (!answer || !item || answer.supersededAt !== undefined) return null;
		const connection = delivery.connectionId
			? await ctx.db.get(delivery.connectionId)
			: null;
		return {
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
		ok: v.boolean(),
		result: v.optional(v.string()),
		error: v.optional(v.string()),
		/** Retrying cannot help (no adapter, revoked connection). */
		final: v.optional(v.boolean()),
	},
	returns: v.null(),
	handler: async (ctx, args) => {
		const delivery = await ctx.db.get(args.deliveryId);
		if (delivery?.state !== "pending") return null;
		const now = Date.now();
		const attempts = delivery.attempts + 1;
		if (args.ok) {
			await ctx.db.patch(delivery._id, {
				state: "done",
				attempts,
				result: args.result?.slice(0, LIMITS.result),
				lastError: undefined,
				nextAttemptAt: undefined,
				updatedAt: now,
			});
			if (delivery.connectionId)
				await ctx.db.patch(delivery.connectionId, {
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
			updatedAt: now,
		});
		await ctx.scheduler.runAfter(delay, internal.deliveries.run, {
			deliveryId: delivery._id,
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
	args: { deliveryId: v.id("deliveries") },
	returns: v.null(),
	handler: async (ctx, { deliveryId }) => {
		const loaded = await ctx.runQuery(internal.deliveries.load, {
			deliveryId,
		});
		if (!loaded) return null;
		const { delivery, connection, item, answer } = loaded;
		const fail = (error: string, final = false) =>
			ctx.runMutation(internal.deliveries.record, {
				deliveryId,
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
		try {
			const response = await fetch(url, {
				method: "POST",
				headers,
				body,
				redirect: "manual",
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			if (response.ok) {
				await ctx.runMutation(internal.deliveries.record, {
					deliveryId,
					ok: true,
					result: `HTTP ${response.status}`,
				});
			} else {
				// 4xx other than 408/429 will not get better by retrying.
				const final =
					response.status >= 400 &&
					response.status < 500 &&
					response.status !== 408 &&
					response.status !== 429;
				await fail(`The callback answered HTTP ${response.status}.`, final);
			}
		} catch (error) {
			await fail(
				error instanceof Error && error.name === "TimeoutError"
					? "The callback did not answer within 10 seconds."
					: "The callback could not be reached.",
			);
		}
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
			updatedAt: now,
		});
		await ctx.scheduler.runAfter(0, internal.deliveries.run, { deliveryId });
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
		for (const delivery of late) {
			await ctx.db.patch(delivery._id, {
				nextAttemptAt: Date.now(),
				updatedAt: Date.now(),
			});
			await ctx.scheduler.runAfter(0, internal.deliveries.run, {
				deliveryId: delivery._id,
			});
		}
		return late.length;
	},
});
