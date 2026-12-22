/**
 * Sends notifications through Expo's push service (APP-2016). `lib/push.ts`
 * decides what goes out and queues `send` in the mutation that opened the
 * item. `send` posts the messages and reads the tickets back; a phone Expo
 * says is gone (`DeviceNotRegistered`) loses its token at once from the
 * ticket, or from the receipt `checkReceipts` reads a quarter of an hour
 * later. A batch Expo did not take (no answer, too many requests, a server
 * error) is posted again three times over about ten minutes; after that the
 * job fails, so `jobFailures` reports it to Sentry.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";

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
	data: v.object({ itemId: v.optional(v.string()) }),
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

export const send = internalAction({
	args: { messages: v.array(messageValidator), attempt: v.number() },
	returns: v.null(),
	handler: async (ctx, { messages, attempt }) => {
		const gone = new Set<string>();
		const receipts: { id: string; token: string }[] = [];
		const again: (typeof messages)[number][] = [];
		let lastError = "";
		for (let i = 0; i < messages.length; i += SEND_CHUNK) {
			const chunk = messages.slice(i, i + SEND_CHUNK);
			let status: number | null = null;
			let tickets: Ticket[] | undefined;
			try {
				const response = await fetch(EXPO_SEND, {
					method: "POST",
					headers: headers(),
					body: JSON.stringify(chunk),
					signal: AbortSignal.timeout(TIMEOUT_MS),
				});
				status = response.status;
				if (response.ok)
					tickets = ((await response.json()) as { data?: Ticket[] }).data;
			} catch {
				// No answer, a timeout or a body that is not JSON: post again.
			}
			if (!tickets) {
				lastError = `Expo push answered ${status ?? "nothing"}`;
				if (retryable(status)) again.push(...chunk);
				continue;
			}
			chunk.forEach((message, index) => {
				const ticket = tickets[index];
				if (ticket?.status === "ok")
					receipts.push({ id: ticket.id, token: message.to });
				else if (ticket?.details?.error === "DeviceNotRegistered")
					gone.add(message.to);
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
			if (delay === undefined) throw new Error(lastError);
			await ctx.scheduler.runAfter(delay, internal.push.send, {
				messages: again,
				attempt: attempt + 1,
			});
		}
		return null;
	},
});

/** Reads the receipts of sent messages; forgets the tokens of gone phones. */
export const checkReceipts = internalAction({
	args: { receipts: v.array(v.object({ id: v.string(), token: v.string() })) },
	returns: v.null(),
	handler: async (ctx, { receipts }) => {
		const gone = new Set<string>();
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
				if (
					receipt?.status === "error" &&
					receipt.details?.error === "DeviceNotRegistered"
				)
					gone.add(token);
			}
		}
		if (gone.size)
			await ctx.runMutation(internal.push.forgetTokens, { tokens: [...gone] });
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
