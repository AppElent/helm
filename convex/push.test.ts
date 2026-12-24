// Push notifications when an item opens (APP-2016).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	ANNA,
	agent,
	clearEnv,
	ERIC,
	postAs,
	setup,
	setupEnv,
	type T,
} from "../test/helm";
import { api, internal } from "./_generated/api";
import { queuePushes } from "./lib/push";
import { SEND_RETRY_DELAYS_MS } from "./push";

const WRITE = agent("helm:read helm:write");
/** 13:00 in Amsterdam. */
const NOW = Date.UTC(2026, 11, 22, 12, 0);
const TOKEN = "ExponentPushToken[eric-phone]";
const OTHER_TOKEN = "ExponentPushToken[eric-ipad]";

beforeEach(() => {
	setupEnv();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	clearEnv();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

async function register(
	t: T,
	pushToken: string,
	installationId = "install-1",
	who = ERIC,
) {
	return await t
		.withIdentity(who)
		.mutation(api.devices.register, { installationId, pushToken });
}

/** The push sends queued so far, with their messages. */
async function sends(t: T) {
	return await t.run(async (ctx) =>
		(await ctx.db.system.query("_scheduled_functions").collect())
			.filter((job) => job.name === "push:send")
			.map((job) => job.args[0] as { messages: Record<string, unknown>[] }),
	);
}

async function pushTokens(t: T) {
	return await t.run(async (ctx) =>
		(await ctx.db.query("devices").collect()).map((d) => d.pushToken ?? null),
	);
}

describe("an item that opens", () => {
	it("sends nothing while every section is off (the default)", async () => {
		const t = setup();
		await register(t, TOKEN);
		await postAs(t, WRITE);
		expect(await sends(t)).toEqual([]);
	});

	it("notifies each phone when its section is on, and the tap opens the item", async () => {
		const t = setup();
		await register(t, TOKEN);
		await register(t, OTHER_TOKEN, "install-2");
		await t.withIdentity(ERIC).mutation(api.settings.update, {
			notification: { section: "choice", enabled: true },
		});
		const { item } = await postAs(t, WRITE, { title: "Pick  a\nname" });
		const queued = await sends(t);
		expect(queued).toHaveLength(1);
		expect(queued[0].messages).toEqual([
			{
				to: TOKEN,
				title: "Keuzes",
				body: "Pick a name",
				sound: "default",
				data: { itemId: item.id },
			},
			expect.objectContaining({ to: OTHER_TOKEN }),
		]);
	});

	it("sends nothing for a section that is off", async () => {
		const t = setup();
		await register(t, TOKEN);
		await t.withIdentity(ERIC).mutation(api.settings.update, {
			notification: { section: "merge", enabled: true },
		});
		await postAs(t, WRITE);
		expect(await sends(t)).toEqual([]);
	});

	it("sends nothing in quiet hours where the owner lives", async () => {
		const t = setup();
		await register(t, TOKEN);
		await t.withIdentity(ERIC).mutation(api.settings.update, {
			notification: { section: "choice", enabled: true },
			quietHours: { enabled: true, from: "12:30", to: "13:30" },
		});
		await t.run(async (ctx) => {
			await ctx.db.insert("profiles", {
				clerkUserId: ERIC.subject,
				locale: "en",
				timezone: "Europe/Amsterdam",
				createdAt: NOW,
			});
		});
		await postAs(t, WRITE);
		expect(await sends(t)).toEqual([]);
		// Outside them it goes out, in the owner's language.
		await t.withIdentity(ERIC).mutation(api.settings.update, {
			quietHours: { enabled: true, from: "22:00", to: "07:30" },
		});
		await postAs(t, WRITE, { dedupeKey: "app-2:choice" });
		const queued = await sends(t);
		expect(queued).toHaveLength(1);
		expect(queued[0].messages[0]).toMatchObject({ title: "Decisions" });
	});

	it("sends one summary when a sync opens more than a few at once", async () => {
		const t = setup();
		await register(t, TOKEN);
		await t.withIdentity(ERIC).mutation(api.settings.update, {
			notification: { section: "choice", enabled: true },
		});
		const { item } = await postAs(t, WRITE);
		await t.run(async (ctx) => {
			const first = await ctx.db.get(item.id);
			if (!first) throw new Error("missing");
			await queuePushes(ctx, [first, first, first, first]);
		});
		const queued = await sends(t);
		expect(queued.at(-1)?.messages).toEqual([
			{
				to: TOKEN,
				title: "Keuzes",
				body: "4 nieuwe items wachten op je",
				sound: "default",
				data: { section: "choice" },
				items: [item.id, item.id, item.id, item.id],
			},
		]);
	});

	it("only reaches phones with an Expo push token", async () => {
		const t = setup();
		// An app from before APP-2016 registers the raw APNs token.
		const device = await register(t, "a1b2c3d4e5f6");
		expect(device.hasPush).toBe(false);
		await t.withIdentity(ERIC).mutation(api.settings.update, {
			notification: { section: "choice", enabled: true },
		});
		await postAs(t, WRITE);
		expect(await sends(t)).toEqual([]);
		expect((await register(t, TOKEN)).hasPush).toBe(true);
	});

	it("moves a token to the account that registers it last", async () => {
		const t = setup();
		await register(t, TOKEN);
		await register(t, TOKEN, "install-anna", ANNA);
		const rows = await t.run(async (ctx) =>
			(await ctx.db.query("devices").collect()).map((d) => [
				d.owner,
				d.pushToken ?? null,
			]),
		);
		expect(rows).toEqual([
			[ERIC.subject, null],
			[ANNA.subject, TOKEN],
		]);
	});
});

describe("a phone that changes hands", () => {
	it("stops the previous account's notifications when another signs in with alerts off", async () => {
		const t = setup();
		await register(t, TOKEN);
		await t
			.withIdentity(ANNA)
			.mutation(api.devices.register, { installationId: "install-1" });
		expect(await pushTokens(t)).toEqual([null, null]);
	});

	it("stops them on sign-out, keeping the device", async () => {
		const t = setup();
		await register(t, TOKEN);
		await t
			.withIdentity(ERIC)
			.mutation(api.devices.releasePush, { installationId: "install-1" });
		expect(await pushTokens(t)).toEqual([null]);
	});

	it("needs a signed-in caller to stop them", async () => {
		const t = setup();
		await register(t, TOKEN);
		await expect(
			t.mutation(api.devices.releasePush, { installationId: "install-1" }),
		).rejects.toThrow();
		expect(await pushTokens(t)).toEqual([TOKEN]);
	});

	it("keeps one row per token for the same account", async () => {
		const t = setup();
		await register(t, TOKEN);
		await register(t, TOKEN, "install-2");
		expect(await pushTokens(t)).toEqual([null, TOKEN]);
	});
});

describe("send", () => {
	function stubExpo(responses: (Response | Error)[]) {
		const fetchMock = vi.fn(async () => {
			const next = responses.shift();
			if (!next || next instanceof Error) throw next ?? new Error("none");
			return next;
		});
		vi.stubGlobal("fetch", fetchMock);
		return fetchMock;
	}

	/** Eric's open item and a message about it for `to`. */
	async function openItem(t: T) {
		await t.withIdentity(ERIC).mutation(api.settings.update, {
			notification: { section: "choice", enabled: true },
		});
		const { item } = await postAs(t, WRITE);
		return (to: string) => ({
			to,
			title: "Keuzes",
			body: "Pick a name",
			sound: "default" as const,
			data: { itemId: item.id as string },
		});
	}

	async function receiptJobs(t: T) {
		return await t.run(async (ctx) =>
			(await ctx.db.system.query("_scheduled_functions").collect())
				.filter((job) => job.name === "push:checkReceipts")
				.map((job) => job.args[0]),
		);
	}

	it("forgets a phone Expo says is gone, and reads receipts for the rest", async () => {
		const t = setup();
		await register(t, TOKEN);
		await register(t, OTHER_TOKEN, "install-2");
		const message = await openItem(t);
		stubExpo([
			Response.json({
				data: [
					{ status: "ok", id: "receipt-1" },
					{
						status: "error",
						message: "gone",
						details: { error: "DeviceNotRegistered" },
					},
				],
			}),
		]);
		await t.action(internal.push.send, {
			owner: ERIC.subject,
			messages: [message(TOKEN), message(OTHER_TOKEN)],
			attempt: 0,
		});
		expect(await pushTokens(t)).toEqual([TOKEN, null]);
		expect(await receiptJobs(t)).toEqual([
			{ receipts: [{ id: "receipt-1", token: TOKEN }] },
		]);
	});

	it("posts again when Expo does not take the batch, then fails the job", async () => {
		const t = setup();
		await register(t, TOKEN);
		const message = await openItem(t);
		stubExpo([new Response("busy", { status: 503 })]);
		await t.action(internal.push.send, {
			owner: ERIC.subject,
			messages: [message(TOKEN)],
			attempt: 0,
		});
		expect((await sends(t)).at(-1)).toEqual({
			owner: ERIC.subject,
			messages: [message(TOKEN)],
			attempt: 1,
		});
		stubExpo([new Error("offline")]);
		await expect(
			t.action(internal.push.send, {
				owner: ERIC.subject,
				messages: [message(TOKEN)],
				attempt: SEND_RETRY_DELAYS_MS.length,
			}),
		).rejects.toThrow("Expo push kept refusing");
	});

	it("drops a retry for a phone that changed hands, or an item that closed", async () => {
		const t = setup();
		await register(t, TOKEN);
		await register(t, OTHER_TOKEN, "install-2");
		const message = await openItem(t);
		// Between the 503 and the retry, Anna signs in on Eric's phone.
		await t
			.withIdentity(ANNA)
			.mutation(api.devices.register, { installationId: "install-1" });
		const fetchMock = stubExpo([
			Response.json({ data: [{ status: "ok", id: "receipt-2" }] }),
		]);
		await t.action(internal.push.send, {
			owner: ERIC.subject,
			messages: [message(TOKEN), message(OTHER_TOKEN)],
			attempt: 1,
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const posted = JSON.parse(
			(fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1]
				.body,
		);
		expect(posted.map((m: { to: string }) => m.to)).toEqual([OTHER_TOKEN]);
		// Once the item is answered, nothing goes out at all.
		await t.run(async (ctx) => {
			for (const item of await ctx.db.query("items").collect())
				await ctx.db.patch(item._id, { status: "answered" });
		});
		stubExpo([]);
		await t.action(internal.push.send, {
			owner: ERIC.subject,
			messages: [message(OTHER_TOKEN)],
			attempt: 1,
		});
	});

	it("drops a retry once the section is off or quiet hours began", async () => {
		const t = setup();
		await register(t, TOKEN);
		const message = await openItem(t);
		const fetchMock = stubExpo([]);
		await t.withIdentity(ERIC).mutation(api.settings.update, {
			quietHours: { enabled: true, from: "12:30", to: "13:30" },
		});
		await t.action(internal.push.send, {
			owner: ERIC.subject,
			messages: [message(TOKEN)],
			attempt: 1,
		});
		await t.withIdentity(ERIC).mutation(api.settings.update, {
			quietHours: { enabled: false, from: "12:30", to: "13:30" },
			notification: { section: "choice", enabled: false },
		});
		await t.action(internal.push.send, {
			owner: ERIC.subject,
			messages: [message(TOKEN)],
			attempt: 1,
		});
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("counts a summary's items still open on each attempt", async () => {
		const t = setup();
		await register(t, TOKEN);
		await openItem(t);
		const ids: string[] = [];
		for (const n of [1, 2, 3, 4])
			ids.push(
				(
					await postAs(t, WRITE, {
						dedupeKey: `app-${n + 10}:choice`,
						title: `Item ${n}`,
					})
				).item.id as string,
			);
		const summary = {
			to: TOKEN,
			title: "Keuzes",
			body: "4 nieuwe items wachten op je",
			sound: "default" as const,
			data: { section: "choice" as const },
			items: ids,
		};
		const fetchMock = stubExpo([
			Response.json({ data: [{ status: "ok", id: "receipt-3" }] }),
			Response.json({ data: [{ status: "ok", id: "receipt-4" }] }),
		]);
		const posted = (call: number) =>
			JSON.parse(
				(fetchMock.mock.calls[call] as unknown as [string, { body: string }])[1]
					.body,
			);
		const close = (id: string) =>
			t.run(async (ctx) => {
				const row = ctx.db.normalizeId("items", id);
				if (row) await ctx.db.patch(row, { status: "answered" });
			});
		await close(ids[0]);
		// One moved to another section (also on): no longer this summary's.
		await t.withIdentity(ERIC).mutation(api.settings.update, {
			notification: { section: "merge", enabled: true },
		});
		await t.run(async (ctx) => {
			const row = ctx.db.normalizeId("items", ids[3]);
			if (row) await ctx.db.patch(row, { section: "merge" });
		});
		await t.action(internal.push.send, {
			owner: ERIC.subject,
			messages: [summary],
			attempt: 1,
		});
		// The open item from before the burst does not count; no `items` sent.
		expect(posted(0)).toEqual([
			{
				to: TOKEN,
				title: "Keuzes",
				body: "2 nieuwe items wachten op je",
				sound: "default",
				data: { section: "choice" },
			},
		]);
		await close(ids[1]);
		await t.action(internal.push.send, {
			owner: ERIC.subject,
			messages: [summary],
			attempt: 1,
		});
		expect(posted(1)).toEqual([
			{
				to: TOKEN,
				title: "Keuzes",
				body: "Item 3",
				sound: "default",
				data: { itemId: ids[2] },
			},
		]);
		await close(ids[2]);
		await t.action(internal.push.send, {
			owner: ERIC.subject,
			messages: [summary],
			attempt: 1,
		});
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("fails the job on a refusal that a retry will not fix", async () => {
		const t = setup();
		await register(t, TOKEN);
		const message = await openItem(t);
		const queued = (await sends(t)).length;
		stubExpo([new Response("bad", { status: 400 })]);
		await expect(
			t.action(internal.push.send, {
				owner: ERIC.subject,
				messages: [message(TOKEN)],
				attempt: 0,
			}),
		).rejects.toThrow("Expo push answered 400");
		// No retry queued.
		expect(await sends(t)).toHaveLength(queued);
		stubExpo([
			Response.json({
				data: [
					{
						status: "error",
						message: "secret",
						details: { error: "InvalidCredentials" },
					},
				],
			}),
		]);
		await expect(
			t.action(internal.push.send, {
				owner: ERIC.subject,
				messages: [message(TOKEN)],
				attempt: 0,
			}),
		).rejects.toThrow(/^Expo push ticket InvalidCredentials$/);
		expect(await pushTokens(t)).toEqual([TOKEN]);
		// Text Expo puts where a code belongs never reaches the message.
		stubExpo([
			Response.json({
				data: [
					{
						status: "error",
						details: { error: "ExponentPushToken[abc] for Anna" },
					},
				],
			}),
		]);
		await expect(
			t.action(internal.push.send, {
				owner: ERIC.subject,
				messages: [message(TOKEN)],
				attempt: 0,
			}),
		).rejects.toThrow(/^Expo push ticket unknown$/);
	});

	it("forgets a phone a receipt says is gone, and reports other receipt errors", async () => {
		const t = setup();
		await register(t, TOKEN);
		stubExpo([
			Response.json({
				data: {
					"receipt-1": {
						status: "error",
						details: { error: "DeviceNotRegistered" },
					},
					"receipt-2": {
						status: "error",
						details: { error: "InvalidCredentials" },
					},
					// One too many at once: lost, but nobody's fault.
					"receipt-3": {
						status: "error",
						details: { error: "MessageRateExceeded" },
					},
				},
			}),
		]);
		await expect(
			t.action(internal.push.checkReceipts, {
				receipts: [
					{ id: "receipt-1", token: TOKEN },
					{ id: "receipt-2", token: OTHER_TOKEN },
					{ id: "receipt-3", token: OTHER_TOKEN },
				],
			}),
		).rejects.toThrow(/^Expo push receipt InvalidCredentials$/);
		expect(await pushTokens(t)).toEqual([null]);
	});
});
