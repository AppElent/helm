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
				title: "Helm",
				body: "4 nieuwe items wachten op je",
				sound: "default",
				data: {},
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
	const message = (to: string) => ({
		to,
		title: "Keuzes",
		body: "Pick a name",
		sound: "default" as const,
		data: { itemId: "item-1" },
	});

	it("forgets a phone Expo says is gone, and reads receipts for the rest", async () => {
		const t = setup();
		await register(t, TOKEN);
		await register(t, OTHER_TOKEN, "install-2");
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
			messages: [message(TOKEN), message(OTHER_TOKEN)],
			attempt: 0,
		});
		expect(await pushTokens(t)).toEqual([TOKEN, null]);
		const jobs = await t.run(async (ctx) =>
			(await ctx.db.system.query("_scheduled_functions").collect()).filter(
				(job) => job.name === "push:checkReceipts",
			),
		);
		expect(jobs.map((job) => job.args[0])).toEqual([
			{ receipts: [{ id: "receipt-1", token: TOKEN }] },
		]);
	});

	it("posts again when Expo does not take the batch, then fails the job", async () => {
		const t = setup();
		stubExpo([new Response("busy", { status: 503 })]);
		await t.action(internal.push.send, {
			messages: [message(TOKEN)],
			attempt: 0,
		});
		const queued = await sends(t);
		expect(queued).toEqual([{ messages: [message(TOKEN)], attempt: 1 }]);
		stubExpo([new Error("offline")]);
		await expect(
			t.action(internal.push.send, {
				messages: [message(TOKEN)],
				attempt: SEND_RETRY_DELAYS_MS.length,
			}),
		).rejects.toThrow("Expo push answered nothing");
	});

	it("does not post again a batch Expo refused", async () => {
		const t = setup();
		stubExpo([new Response("bad", { status: 400 })]);
		await t.action(internal.push.send, {
			messages: [message(TOKEN)],
			attempt: 0,
		});
		expect(await sends(t)).toEqual([]);
	});

	it("forgets a phone a receipt says is gone", async () => {
		const t = setup();
		await register(t, TOKEN);
		stubExpo([
			Response.json({
				data: {
					"receipt-1": {
						status: "error",
						details: { error: "DeviceNotRegistered" },
					},
				},
			}),
		]);
		await t.action(internal.push.checkReceipts, {
			receipts: [{ id: "receipt-1", token: TOKEN }],
		});
		expect(await pushTokens(t)).toEqual([null]);
	});
});
