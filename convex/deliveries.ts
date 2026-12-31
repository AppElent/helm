import { MESSAGES } from "@helm/core/messages";
import { isDeliverableAction, LIMITS } from "@helm/core/model";
import type { FunctionReturnType } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalMutation,
	mutation,
} from "./_generated/server";
import { requireAppCaller } from "./lib/auth";
import { linearConfinement } from "./lib/confine";
import { decryptSecret, standardWebhookHeaders } from "./lib/crypto";
import { MAX_ATTEMPTS, RETRY_DELAYS_MS } from "./lib/deliveries";
import { appError } from "./lib/errors";
import { audit, publicDelivery, publicDeliveryValidator } from "./lib/items";
import {
	addLabelToIssue,
	commentOnIssue,
	issueTeamId,
	ProviderError,
} from "./lib/linear";
import { deliveryCommentId } from "./lib/stableId";
import { issuesToken } from "./lib/tokens";

/**
 * The issue an issue action writes to: the provider id of a pulled issue,
 * else the key on the item's first issue ref (Linear accepts both).
 */
function issueIdOf(item: Doc<"items">): string | undefined {
	if (item.origin.type === "pull") return item.origin.externalId;
	return item.refs.find((ref) => ref.kind === "issue")?.externalId;
}

/** `{name}`, `{choice}` and `{note}` in a route's comment template. */
export function renderComment(
	template: string,
	values: { name: string; choice: string; note?: string },
): string {
	return (
		template
			// Function replacers: user text with `$&` or `$$` stays as typed.
			.replace(/\{name\}/g, () => values.name)
			.replace(/\{choice\}/g, () => values.choice)
			.replace(/\{note\}/g, () => values.note ?? "")
			.replace(/[ \t]+$/gm, "")
			.trim()
	);
}

/**
 * Who a callback delivery reaches: its connection, or the item's own
 * one-off URL. Route and item deliveries to one connection share it.
 */
function callbackReceiver(delivery: Doc<"deliveries">): string {
	return delivery.connectionId ?? (delivery.itemCallback ? "item" : "none");
}

/** How long one callback may take before it counts as failed. */
const TIMEOUT_MS = 10_000;

/** Why a delivery stopped: its answer was reversed or the item reopened. */
const WITHDRAWN = "Cancelled: the answer was withdrawn.";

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
		const answer = await ctx.db.get(delivery.answerId);
		const item = await ctx.db.get(delivery.itemId);
		if (
			!answer ||
			!item ||
			item.owner !== delivery.owner ||
			answer.owner !== delivery.owner ||
			answer.itemId !== item._id ||
			(delivery.event === "reversed"
				? delivery.action !== "callback.notify" ||
					(!delivery.itemCallback && !delivery.connectionId) ||
					answer.reversedAt === undefined
				: answer.supersededAt !== undefined)
		) {
			// Withdrawn while this attempt was out (`withdrawAnswer` leaves a
			// claimed delivery alone): nothing more is sent.
			await ctx.db.patch(delivery._id, {
				state: "failed",
				lastError: WITHDRAWN,
				nextAttemptAt: undefined,
				claimedUntil: undefined,
				claimId: undefined,
				updatedAt: now,
			});
			return null;
		}
		// One receiver hears about one item in order: a withdrawal waits for
		// an answer still out to it, and a later answer waits through the
		// withdrawal's retries. The receiver is the item's own callback or a
		// callback connection, whichever path (item or route) reaches it.
		// Deliveries of one event of one answer do not wait for each other.
		if (delivery.action === "callback.notify") {
			const receiver = callbackReceiver(delivery);
			let first: Doc<"deliveries"> | undefined;
			for (const itemCallback of [true, false]) {
				const pending = await ctx.db
					.query("deliveries")
					.withIndex("by_item_callback_state", (q) =>
						q
							.eq("itemId", item._id)
							.eq("itemCallback", itemCallback)
							.eq("state", "pending"),
					)
					.collect();
				for (const other of pending)
					if (
						other._creationTime < delivery._creationTime &&
						other.action === "callback.notify" &&
						other.owner === delivery.owner &&
						callbackReceiver(other) === receiver &&
						(other.answerId !== delivery.answerId ||
							other.event !== delivery.event) &&
						(!first || other._creationTime < first._creationTime)
					)
						first = other;
			}
			if (first) {
				const nextAttemptAt = Math.max(
					now + TIMEOUT_MS,
					first.nextAttemptAt ?? 0,
				);
				if ((delivery.nextAttemptAt ?? 0) <= now) {
					await ctx.db.patch(deliveryId, { nextAttemptAt });
					await ctx.scheduler.runAt(nextAttemptAt, internal.deliveries.run, {
						deliveryId,
						attempt,
					});
				}
				return null;
			}
		}
		// A timed-out comment can land after a negative lookup. Include every
		// earlier comment delivery, even across route changes. A manual retry
		// resets attempts and claimId, so neither proves the request never left.
		const replaced = [];
		if (delivery.action === "issue.comment") {
			const prior = await ctx.db
				.query("deliveries")
				.withIndex("by_item_callback_state", (q) =>
					q.eq("itemId", item._id).eq("itemCallback", false),
				)
				.collect();
			for (const row of prior) {
				if (
					row.owner === delivery.owner &&
					row.answerId !== answer._id &&
					row.action === "issue.comment"
				)
					replaced.push(row._id);
			}
		}
		const claimId = `${now}-${Math.random().toString(36).slice(2)}`;
		await ctx.db.patch(delivery._id, { claimedUntil: now + CLAIM_MS, claimId });
		const connection = delivery.connectionId
			? await ctx.db.get(delivery.connectionId)
			: null;
		const route = delivery.routeId ? await ctx.db.get(delivery.routeId) : null;
		const routeAction = route?.actions.find(
			(a) =>
				a.type === delivery.action && a.connectionId === delivery.connectionId,
		);
		const profile = await ctx.db
			.query("profiles")
			.withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", delivery.owner))
			.unique();
		return {
			claimId,
			delivery,
			answer: {
				id: answer._id,
				at: answer.at,
				reversedAt: answer.reversedAt,
				choice: answer.choice,
				comment: answer.comment,
				reverses: answer.reverses,
				replaced,
			},
			item: {
				id: item._id,
				callback: item.callback,
				issueId: issueIdOf(item),
			},
			routeAction: routeAction
				? { template: routeAction.template, value: routeAction.value }
				: null,
			profile: { name: profile?.name, locale: profile?.locale ?? "nl" },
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
		const withdrawn =
			delivery.event !== "reversed" &&
			(await ctx.db.get(delivery.answerId))?.supersededAt !== undefined;
		const failure = args.error ?? "Delivery failed";
		// Keep the real error too: a timeout may still have reached the receiver.
		const error = (
			withdrawn ? `${WITHDRAWN} Last attempt: ${failure}` : failure
		).slice(0, LIMITS.result);
		const delay = RETRY_DELAYS_MS[attempts - 1];
		if (
			withdrawn ||
			args.final ||
			attempts >= MAX_ATTEMPTS ||
			delay === undefined
		) {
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
 * Sends one delivery. A callback only signals an answer or reversal; the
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
		if (
			delivery.action === "issue.comment" ||
			delivery.action === "issue.label"
		) {
			const outcome = await deliverIssueAction(ctx, loaded);
			if (outcome.ok)
				await ctx.runMutation(internal.deliveries.record, {
					deliveryId,
					attempt,
					claimId,
					ok: true,
					result: outcome.result,
				});
			else await fail(outcome.error, outcome.final);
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
		const body = JSON.stringify(
			delivery.event === "reversed" && answer.reversedAt !== undefined
				? {
						type: "helm.item.reversed",
						itemId: item.id,
						answerId: answer.id,
						reversedAt: new Date(answer.reversedAt).toISOString(),
					}
				: {
						type: "helm.item.answered",
						itemId: item.id,
						answerId: answer.id,
						answeredAt: new Date(answer.at).toISOString(),
						// The user replaced an answer given on their behalf: act again.
						...(answer.reverses ? { reverses: answer.reverses } : {}),
					},
		);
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
		if (
			delivery.state !== "failed" ||
			!answer ||
			(delivery.event !== "reversed" && answer.supersededAt !== undefined)
		)
			throw appError("itemClosed");
		// A terminal failure released the queue. Never replay a withdrawal
		// manually after the user has answered again.
		if (delivery.event === "reversed") {
			const latest = await ctx.db
				.query("answers")
				.withIndex("by_item", (q) => q.eq("itemId", delivery.itemId))
				.order("desc")
				.first();
			if (latest?._id !== answer._id) throw appError("itemClosed");
		}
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

type Claimed = NonNullable<
	FunctionReturnType<typeof internal.deliveries.claim>
>;

/**
 * Writes an answer to the issue behind the item: a comment from the route's
 * template in the user's language, or a label by name. Linear only for now.
 */
async function deliverIssueAction(
	ctx: ActionCtx,
	{ delivery, connection, item, answer, routeAction, profile }: Claimed,
): Promise<
	{ ok: true; result: string } | { ok: false; error: string; final: boolean }
> {
	if (!delivery.connectionId || connection?.kind !== "issues")
		return { ok: false, error: "The issues connection is gone.", final: true };
	if (connection.status === "revoked")
		return {
			ok: false,
			error: "Access to the issue tracker was revoked.",
			final: true,
		};
	if (!item.issueId)
		return {
			ok: false,
			error: "This item has no issue to write to.",
			final: true,
		};
	// The dev test identity writes only to issues in its test team now
	// (`lib/confine.ts`), whichever issue an agent named on the item.
	const confinement = linearConfinement(delivery.owner);
	const messages = MESSAGES[profile.locale].sources.linearWrite;
	if (confinement && !confinement.teamId)
		return {
			ok: false,
			error: messages.denied,
			final: true,
		};
	try {
		const { provider, token } = await issuesToken(
			ctx,
			delivery.owner,
			delivery.connectionId,
		);
		if (provider !== "linear")
			return {
				ok: false,
				error: `Helm cannot write to ${provider} issues yet.`,
				final: true,
			};
		if (delivery.action === "issue.label") {
			const label = routeAction?.value?.trim();
			if (!label)
				return { ok: false, error: "The route names no label.", final: true };
			const added = await addLabelToIssue(
				token,
				item.issueId,
				label,
				confinement?.teamId ?? undefined,
			);
			if (added === "outsideTeam")
				return {
					ok: false,
					error: messages.outsideTeam,
					final: true,
				};
			return added === "added"
				? { ok: true, result: `Label ${label}` }
				: {
						ok: false,
						error: `Label "${label}" does not exist in Linear.`,
						final: true,
					};
		}
		if (
			confinement &&
			(await issueTeamId(token, item.issueId)) !== confinement.teamId
		)
			return {
				ok: false,
				error: messages.outsideTeam,
				final: true,
			};
		const template =
			routeAction?.template?.[profile.locale] ||
			routeAction?.template?.nl ||
			routeAction?.template?.en ||
			MESSAGES[profile.locale].sources.comment.template;
		let body = renderComment(template, {
			name: profile.name || MESSAGES[profile.locale].sources.comment.anonymous,
			choice: answer.choice,
			note: answer.comment,
		});
		if (answer.replaced.length) {
			const ids = await Promise.all(answer.replaced.map(deliveryCommentId));
			body += `\n\n${MESSAGES[profile.locale].sources.comment.replaces} (${ids.join(", ")})`;
		}
		const id = await commentOnIssue(
			token,
			item.issueId,
			body,
			await deliveryCommentId(delivery._id),
		);
		return { ok: true, result: `Comment ${id}` };
	} catch (error) {
		if (error instanceof ProviderError) {
			if (error.failure === "revoked")
				return {
					ok: false,
					error: "Access to the issue tracker was revoked.",
					final: true,
				};
			if (error.failure === "invalidRule")
				return { ok: false, error: "The issue was not found.", final: true };
		}
		return {
			ok: false,
			error: "The issue tracker could not be reached.",
			final: false,
		};
	}
}
