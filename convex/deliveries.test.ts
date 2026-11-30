import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	agent,
	clearEnv,
	ERIC,
	postAs,
	setup,
	setupEnv,
	type T,
} from "../test/helm";
import { api, internal } from "./_generated/api";
import { fromBase64, toBase64 } from "./lib/crypto";

const WRITE = agent("helm:read helm:write");

beforeEach(() => {
	setupEnv();
	vi.useFakeTimers();
});
afterEach(() => {
	clearEnv();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function stubFetch(...statuses: number[]) {
	const calls: { url: string; init: RequestInit }[] = [];
	const queue = [...statuses];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: RequestInit) => {
			calls.push({ url: String(url), init });
			return new Response("ok", { status: queue.shift() ?? 200 });
		}),
	);
	return calls;
}

async function settle(t: T) {
	await t.finishAllScheduledFunctions(vi.runAllTimers);
}

async function deliveries(t: T) {
	return await t.run((ctx) => ctx.db.query("deliveries").collect());
}

describe("deliveries", () => {
	it("wakes the asker at the item's own callback with only the item id", async () => {
		const calls = stubFetch(200);
		const t = setup();
		const url = "https://hooks.example.com/t3/wake?token=abc";
		const { item } = await postAs(t, WRITE, { callback: { url } });
		const answer = await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 1,
			comment: "secret note",
		});
		await settle(t);
		expect(calls).toHaveLength(1);
		expect(calls[0]?.url).toBe(url);
		const body = JSON.parse(String(calls[0]?.init.body));
		expect(body).toMatchObject({
			type: "helm.item.answered",
			itemId: item.id,
			answerId: answer.id,
		});
		// The asker reads the answer through MCP; the body never carries it.
		expect(String(calls[0]?.init.body)).not.toContain("secret note");
		expect(String(calls[0]?.init.body)).not.toContain("Rudder");
		const [delivery] = await deliveries(t);
		expect(delivery).toMatchObject({
			state: "done",
			attempts: 1,
			itemCallback: true,
		});
		const got = await t
			.withIdentity(ERIC)
			.query(api.items.get, { itemId: item.id });
		expect(got.deliveries).toEqual([
			expect.objectContaining({ state: "done", action: "callback.notify" }),
		]);
	});

	it("signs a callback connection's webhook with Standard Webhooks", async () => {
		const calls = stubFetch(200);
		const t = setup();
		const { connection, secret } = await t
			.withIdentity(ERIC)
			.action(api.connections.createCallback, {
				name: "OpenBot Designer",
				url: "https://openbot.example.com/routines/helm",
			});
		expect(secret).toMatch(/^whsec_/);
		expect(connection).toMatchObject({
			kind: "callback",
			secretHint: secret.slice(-4),
			account: "openbot.example.com",
		});
		const stored = await t.run((ctx) => ctx.db.query("connections").collect());
		expect(JSON.stringify(stored)).not.toContain(secret);
		expect(JSON.stringify(stored)).not.toContain("routines/helm");

		const { item } = await postAs(t, WRITE, {
			callback: { connectionId: connection.id },
		});
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		expect(calls).toHaveLength(1);
		const headers = calls[0]?.init.headers as Record<string, string>;
		const body = String(calls[0]?.init.body);
		const key = await crypto.subtle.importKey(
			"raw",
			fromBase64(secret.replace("whsec_", "")),
			{ name: "HMAC", hash: "SHA-256" },
			false,
			["sign"],
		);
		const expected = toBase64(
			new Uint8Array(
				await crypto.subtle.sign(
					"HMAC",
					key,
					new TextEncoder().encode(
						`${headers["webhook-id"]}.${headers["webhook-timestamp"]}.${body}`,
					),
				),
			),
		);
		expect(headers["webhook-signature"]).toBe(`v1,${expected}`);
	});

	it("runs the matching route's actions and retries a failed callback", async () => {
		const calls = stubFetch(503, 500, 200);
		const t = setup();
		const { connection } = await t
			.withIdentity(ERIC)
			.action(api.connections.createCallback, {
				name: "Router",
				url: "https://router.example.com/helm",
			});
		await t.withIdentity(ERIC).mutation(api.routes.save, {
			name: "Keuzes",
			match: { section: "choice" },
			actions: [{ type: "callback.notify", connectionId: connection.id }],
		});
		const { item } = await postAs(t, WRITE);
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		expect(calls).toHaveLength(3);
		const [delivery] = await deliveries(t);
		expect(delivery).toMatchObject({
			state: "done",
			attempts: 3,
			itemCallback: false,
		});
		const [route] = await t.withIdentity(ERIC).query(api.routes.list, {});
		expect(route?.lastWeek).toEqual({ done: 1, failed: 0 });
	});

	it("stops at a client error, and can be sent again from the app", async () => {
		const calls = stubFetch(404, 200);
		const t = setup();
		const { item } = await postAs(t, WRITE, {
			callback: { url: "https://hooks.example.com/gone" },
		});
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		const [failed] = await deliveries(t);
		expect(failed).toMatchObject({
			state: "failed",
			attempts: 1,
			lastError: "The callback answered HTTP 404.",
		});
		const [answered] = await t
			.withIdentity(ERIC)
			.query(api.items.listAnswered, {});
		expect(answered?.state).toBe("failed");
		await expect(
			t.withIdentity(WRITE).mutation(api.deliveries.retry, {
				deliveryId: failed?._id,
			}),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		await t
			.withIdentity(ERIC)
			.mutation(api.deliveries.retry, { deliveryId: failed?._id });
		await settle(t);
		expect(calls).toHaveLength(2);
		const [retried] = await deliveries(t);
		expect(retried?.state).toBe("done");
	});

	it("gives up after the last retry", async () => {
		const calls = stubFetch(500, 500, 500, 500, 500, 500, 500);
		const t = setup();
		const { item } = await postAs(t, WRITE, {
			callback: { url: "https://hooks.example.com/down" },
		});
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		expect(calls).toHaveLength(6);
		const [delivery] = await deliveries(t);
		expect(delivery).toMatchObject({ state: "failed", attempts: 6 });
	});

	it("answers without a route or callback deliver nothing", async () => {
		const calls = stubFetch();
		const t = setup();
		const { item } = await postAs(t, WRITE);
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		expect(calls).toEqual([]);
		expect(await deliveries(t)).toEqual([]);
	});
});

describe("deliveries.sweep", () => {
	it("schedules a pending delivery whose run was lost", async () => {
		const calls = stubFetch(200);
		const t = setup();
		const { item } = await postAs(t, WRITE, {
			callback: { url: "https://hooks.example.com/late" },
		});
		const answer = await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		// Simulate a lost run: the delivery is pending and two hours late.
		await t.run(async (ctx) => {
			const [delivery] = await ctx.db.query("deliveries").collect();
			await ctx.db.patch(delivery?._id, {
				nextAttemptAt: Date.now() - 2 * 60 * 60_000,
			});
		});
		await settle(t);
		expect(calls).toHaveLength(1);
		await t.run(async (ctx) => {
			const [delivery] = await ctx.db.query("deliveries").collect();
			await ctx.db.patch(delivery?._id, {
				state: "pending",
				nextAttemptAt: Date.now() - 2 * 60 * 60_000,
			});
		});
		expect(await t.mutation(internal.deliveries.sweep, {})).toBe(1);
		await settle(t);
		expect(calls).toHaveLength(2);
		expect(answer.id).toBeTruthy();
	});
});

describe("delivery claims", () => {
	it("sends one attempt once, however many runs it gets", async () => {
		const calls = stubFetch(200, 200);
		const t = setup();
		const { item } = await postAs(t, WRITE, {
			callback: { url: "https://hooks.example.com/once" },
		});
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		const [delivery] = await deliveries(t);
		// A late original run and the sweep's run of the same attempt.
		await Promise.all([
			t.action(internal.deliveries.run, {
				deliveryId: delivery!._id,
				attempt: 0,
			}),
			t.action(internal.deliveries.run, {
				deliveryId: delivery!._id,
				attempt: 0,
			}),
		]);
		await settle(t);
		expect(calls).toHaveLength(1);
		expect((await deliveries(t))[0]).toMatchObject({
			state: "done",
			attempts: 1,
		});
	});

	it("records a success even when the connection went while it was out", async () => {
		const t = setup();
		const { connection } = await t
			.withIdentity(ERIC)
			.action(api.connections.createCallback, {
				name: "Gone",
				url: "https://gone.example.com/hook",
			});
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => {
				await t.run((ctx) => ctx.db.delete(connection.id));
				return new Response("ok", { status: 200 });
			}),
		);
		const { item } = await postAs(t, WRITE, {
			callback: { connectionId: connection.id },
		});
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		expect((await deliveries(t))[0]).toMatchObject({ state: "done" });
	});

	it("refuses callback hosts that map to private addresses", async () => {
		const t = setup();
		for (const url of [
			"https://127.0.0.1.nip.io/hook",
			"https://100.64.0.1/hook",
			"https://printer.home.arpa/hook",
			"https://2130706433/hook",
			"https://127.0.0.1.nip.io./hook",
		])
			await expect(
				postAs(t, WRITE, { dedupeKey: url, callback: { url } }),
			).rejects.toMatchObject({
				data: { code: "callbackInvalid" },
			});
	});
});
