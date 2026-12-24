/**
 * Sends notifications through Expo's push service (APP-2016). `lib/push.ts`
 * decides what goes out and queues `send` in the mutation that opened the
 * item. `send` posts the messages and reads the tickets back; a phone Expo
 * says is gone (`DeviceNotRegistered`) loses its token at once from the
 * ticket, or from the receipt `checkReceipts` reads a quarter of an hour
 * later. Each attempt first drops messages no longer due (`stillDue`). A
 * batch Expo did not take (no answer, too many requests, a server error) is
 * posted again three times over about ten minutes. Any other refusal (bad
 * credentials, a malformed answer) and a batch still refused after the last
 * try fail the job, so the incident inbox forwards it to Sentry.
 */

import { fmt } from "@helm/core/i18n";
import { MESSAGES } from "@helm/core/messages";
import type { Section } from "@helm/core/model";
import { pushBody, pushKeyFor } from "@helm/core/push";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
} from "./_generated/server";
import { pushContext } from "./lib/push";
import { sectionValidator } from "./lib/validators";

const EXPO_SEND = "https://exp.host/--/api/v2/push/send";
const EXPO_RECEIPTS = "https://exp.host/--/api/v2/push/getReceipts";

/** Expo's own limits per request. */
const SEND_CHUNK = 100;
const RECEIPT_CHUNK = 300;

/** Expo asks for a wait before reading receipts; it keeps them for a day. */
export const RECEIPT_DELAY_MS = 15 * 60_000;

/** The waits before posting a batch again that Expo did not take. */
export const SEND_RETRY_DELAYS_MS = [30_000, 120_000, 480_000] as const;

const TIMEOUT_MS = 10_000;

const messageValidator = v.object({
	to: v.string(),
	title: v.string(),
	body: v.string(),
	sound: v.literal("default"),
	data: v.object({
		itemId: v.optional(v.string()),
		section: v.optional(sectionValidator),
	}),
	items: v.optional(v.array(v.string())),
});

type Ticket =
	| { status: "ok"; id: string }
	| { status: "error"; message?: string; details?: { error?: string } };

type Receipt =
	| { status: "ok" }
	| { status: "error"; message?: string; details?: { error?: string } };

function headers() {
	return {
		Accept: "application/json",
		"Accept-Encoding": "gzip, deflate",
		"Content-Type": "application/json",
	};
}

/** Whether a failed request is worth posting again: no answer, 429 or 5xx. */
function retryable(status: number | null): boolean {
	return status === null || status === 429 || status >= 500;
}

/** Ticket and receipt errors worth another try (Expo's error guidance). */
const TRANSIENT = new Set(["MessageRateExceeded"]);
/**
 * Expo's documented ticket and receipt error codes. A failure message names
 * one of these or `unknown`, never other text from Expo's answer, because the
 * message reaches Sentry (APP-2171).
 */
const EXPO_ERRORS = new Set([
	"DeviceNotRegistered",
	"InvalidCredentials",
	"MessageTooBig",
	"MessageRateExceeded",
	"MismatchSenderId",
]);

function expoError(code: unknown): string {
	return typeof code === "string" && EXPO_ERRORS.has(code) ? code : "unknown";
}

/**
 * Of `messages`, the ones still due: the token is on one of `owner`'s
 * devices now, the section is still switched on and it is not quiet hours,
 * and the item (or, for a summary, one in its section) is still open. A
 * retry runs minutes later, when any of that may have changed.
 */
export const stillDue = internalQuery({
	args: { owner: v.string(), messages: v.array(messageValidator) },
	returns: v.array(messageValidator),
	handler: async (ctx, { owner, messages }) => {
		const context = await pushContext(ctx, owner);
		if (!context) return [];
		const { settings, profile } = context;
		const now = Date.now();
		const allowed = (item: { section: Section; uncertainty?: string }) =>
			pushKeyFor(item, settings, now, profile?.timezone) !== null;
		const tokens = new Set(
			(
				await ctx.db
					.query("devices")
					.withIndex("by_owner", (q) => q.eq("owner", owner))
					.collect()
			).flatMap((device) => (device.pushToken ? [device.pushToken] : [])),
		);
		const due: typeof messages = [];
		for (const message of messages) {
			if (!tokens.has(message.to)) continue;
			const { itemId, section } = message.data;
			if (itemId) {
				const id = ctx.db.normalizeId("items", itemId);
				const item = id ? await ctx.db.get(id) : null;
				if (item?.owner !== owner || item.status !== "open") continue;
				if (!allowed(item)) continue;
			} else if (section && message.items) {
				// A summary counts its items still open; one left goes out as itself.
				const open: Doc<"items">[] = [];
				for (const raw of message.items) {
					const id = ctx.db.normalizeId("items", raw);
					const item = id ? await ctx.db.get(id) : null;
					if (
						item?.owner === owner &&
						item.status === "open" &&
						item.section === section &&
						allowed(item)
					)
						open.push(item);
				}
				if (open.length === 0) continue;
				if (open.length === 1) {
					due.push({
						to: message.to,
						title: message.title,
						body: pushBody(open[0].title),
						sound: message.sound,
						data: { itemId: open[0]._id },
					});
					continue;
				}
				due.push({
					...message,
					body: fmt(MESSAGES[profile?.locale ?? "nl"].push.summary, {
						n: open.length,
					}),
				});
				continue;
			} else continue;
			due.push(message);
		}
		return due;
	},
});

export const send = internalAction({
	args: {
		owner: v.string(),
		messages: v.array(messageValidator),
		attempt: v.number(),
	},
	returns: v.null(),
	handler: async (ctx, { owner, messages: queued, attempt }) => {
		const messages = await ctx.runQuery(internal.push.stillDue, {
			owner,
			messages: queued,
		});
		const gone = new Set<string>();
		const receipts: { id: string; token: string }[] = [];
		const again: (typeof messages)[number][] = [];
		/** Only Expo's status or error codes: never a token or a title. */
		const failures = new Set<string>();
		for (let i = 0; i < messages.length; i += SEND_CHUNK) {
			const chunk = messages.slice(i, i + SEND_CHUNK);
			let status: number | null = null;
			let tickets: Ticket[] | undefined;
			try {
				const response = await fetch(EXPO_SEND, {
					method: "POST",
					headers: headers(),
					body: JSON.stringify(chunk.map(({ items: _, ...sent }) => sent)),
					signal: AbortSignal.timeout(TIMEOUT_MS),
				});
				status = response.status;
				if (response.ok) {
					const data = ((await response.json()) as { data?: unknown }).data;
					if (Array.isArray(data) && data.length === chunk.length)
						tickets = data as Ticket[];
				}
			} catch {
				// No answer, a timeout or a body that is not JSON.
			}
			if (!tickets) {
				if (retryable(status)) again.push(...chunk);
				else failures.add(`Expo push answered ${status ?? "nothing"}`);
				continue;
			}
			chunk.forEach((message, index) => {
				const ticket = tickets[index];
				if (ticket?.status === "ok") {
					receipts.push({ id: ticket.id, token: message.to });
					return;
				}
				const code = expoError(ticket?.details?.error);
				if (code === "DeviceNotRegistered") gone.add(message.to);
				else if (TRANSIENT.has(code)) again.push(message);
				else failures.add(`Expo push ticket ${code}`);
			});
		}
		if (gone.size)
			await ctx.runMutation(internal.push.forgetTokens, { tokens: [...gone] });
		if (receipts.length)
			await ctx.scheduler.runAfter(
				RECEIPT_DELAY_MS,
				internal.push.checkReceipts,
				{ receipts },
			);
		if (again.length) {
			const delay = SEND_RETRY_DELAYS_MS[attempt];
			if (delay === undefined) failures.add("Expo push kept refusing");
			else
				await ctx.scheduler.runAfter(delay, internal.push.send, {
					owner,
					messages: again,
					attempt: attempt + 1,
				});
		}
		// A failed job is what reaches Sentry: an expired APNs key would
		// otherwise leave every phone silent unseen.
		if (failures.size) throw new Error([...failures].sort().join("; "));
		return null;
	},
});

/** Reads the receipts of sent messages; forgets the tokens of gone phones. */
export const checkReceipts = internalAction({
	args: { receipts: v.array(v.object({ id: v.string(), token: v.string() })) },
	returns: v.null(),
	handler: async (ctx, { receipts }) => {
		const gone = new Set<string>();
		const failures = new Set<string>();
		for (let i = 0; i < receipts.length; i += RECEIPT_CHUNK) {
			const chunk = receipts.slice(i, i + RECEIPT_CHUNK);
			const response = await fetch(EXPO_RECEIPTS, {
				method: "POST",
				headers: headers(),
				body: JSON.stringify({ ids: chunk.map((r) => r.id) }),
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			if (!response.ok)
				throw new Error(`Expo receipts answered ${response.status}`);
			const data =
				((await response.json()) as { data?: Record<string, Receipt> }).data ??
				{};
			for (const { id, token } of chunk) {
				const receipt = data[id];
				if (receipt?.status !== "error") continue;
				const code = expoError(receipt.details?.error);
				if (code === "DeviceNotRegistered") gone.add(token);
				// Too many to this phone at once: that one is lost, no fault.
				else if (!TRANSIENT.has(code))
					failures.add(`Expo push receipt ${code}`);
			}
		}
		if (gone.size)
			await ctx.runMutation(internal.push.forgetTokens, { tokens: [...gone] });
		if (failures.size) throw new Error([...failures].sort().join("; "));
		return null;
	},
});

/** Drops push tokens Expo says belong to no installed app any more. */
export const forgetTokens = internalMutation({
	args: { tokens: v.array(v.string()) },
	returns: v.null(),
	handler: async (ctx, { tokens }) => {
		for (const token of new Set(tokens)) {
			const devices = await ctx.db
				.query("devices")
				.withIndex("by_pushToken", (q) => q.eq("pushToken", token))
				.collect();
			for (const device of devices)
				await ctx.db.patch(device._id, {
					pushToken: undefined,
					updatedAt: Date.now(),
				});
		}
		return null;
	},
});
