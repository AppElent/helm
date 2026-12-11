// "Prepare in T3" (APP-1099): the start request, its idempotency, the
// timeout, and the write-back's access rule.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	ANNA,
	agent,
	clearEnv,
	ERIC,
	postAs,
	STRANGER,
	setup,
	setupEnv,
	type T,
} from "../test/helm";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

/** The agent that posted the item. */
const POSTER = agent("helm:read helm:write", "user_eric", "client_openbot");
/** The T3 task that prepares it: another of Eric's connected apps. */
const T3_TASK = agent("helm:read helm:write", "user_eric", "client_t3");
const READ_ONLY = agent("helm:read", "user_eric", "client_t3");
const ANNAS_TASK = agent("helm:read helm:write", "user_anna", "client_t3");

const THREAD = {
	id: "thr_123",
	url: "t3-thread://v2/env_mac/thr_123",
	title: "Rotate the Sentry token",
};
const PROMPT = "Help Eric finish APP-1: Rotate the Sentry token.";

beforeEach(() => {
	setupEnv();
	vi.useFakeTimers();
});
afterEach(() => {
	clearEnv();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

type Call = { url: string; init: RequestInit; body: Record<string, string> };

function stubFetch(...statuses: number[]) {
	const calls: Call[] = [];
	const queue = [...statuses];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: RequestInit) => {
			calls.push({
				url: String(url),
				init,
				body: JSON.parse(String(init.body)),
			});
			return new Response("ok", { status: queue.shift() ?? 200 });
		}),
	);
	return calls;
}

/** Runs what is due now (the send), but not the 60 s timeout. */
async function runSends(t: T) {
	vi.advanceTimersByTime(1);
	await t.finishInProgressScheduledFunctions();
}

/** Runs everything, the timeout included. */
async function runAll(t: T) {
	await t.finishAllScheduledFunctions(vi.runAllTimers);
}

async function t3Connection(t: T, owner = "user_eric") {
	const { connection } = await t
		.withIdentity(owner === "user_eric" ? ERIC : { ...ERIC, subject: owner })
		.action(api.connections.createCallback, {
			name: "T3 start",
			url: "https://t3.example.com/hooks/start?token=abc",
		});
	await t.mutation(internal.connections.setPurpose, {
		owner,
		connectionId: connection.id,
		purpose: "threadStart",
	});
	return connection;
}

async function handsItem(t: T, overrides: Record<string, unknown> = {}) {
	const { item } = await postAs(t, POSTER, {
		dedupeKey: "APP-1:hands",
		kind: "hands",
		title: "Rotate the Sentry token",
		options: [{ label: "Gedaan" }, { label: "Probleem" }],
		recommended: 0,
		details: "1. Open Sentry\n2. Rotate the token",
		refs: [{ kind: "issue", provider: "linear", externalId: "APP-1" }],
		...overrides,
	});
	return item;
}

async function rows(t: T) {
	return await t.run((ctx) => ctx.db.query("threadStarts").collect());
}

describe("threadStarts.request", () => {
	it("refuses signed-out callers, strangers and connected apps", async () => {
		const t = setup();
		const item = await handsItem(t);
		await expect(
			t.action(api.threadStarts.request, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "signInRequired" } });
		await expect(
			t.withIdentity(STRANGER).action(api.threadStarts.request, {
				itemId: item.id,
			}),
		).rejects.toMatchObject({ data: { code: "notAllowed" } });
		await expect(
			t.withIdentity(T3_TASK).action(api.threadStarts.request, {
				itemId: item.id,
			}),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		await expect(t.query(api.threadStarts.list, {})).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
		await expect(
			t.withIdentity(T3_TASK).query(api.threadStarts.list, {}),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
	});

	it("needs a T3 start connection", async () => {
		const calls = stubFetch();
		const t = setup();
		const item = await handsItem(t);
		// An ordinary callback is not one.
		await t.withIdentity(ERIC).action(api.connections.createCallback, {
			name: "OpenBot",
			url: "https://openbot.example.com/hook",
		});
		expect(await t.withIdentity(ERIC).query(api.threadStarts.list, {})).toEqual(
			{ connected: false, starts: [] },
		);
		await expect(
			t.withIdentity(ERIC).action(api.threadStarts.request, {
				itemId: item.id,
			}),
		).rejects.toMatchObject({ data: { code: "t3NotConnected" } });
		await runAll(t);
		expect(calls).toHaveLength(0);
		expect(await rows(t)).toEqual([]);
	});

	it("is only for open manual items", async () => {
		stubFetch();
		const t = setup();
		await t3Connection(t);
		const { item: choice } = await postAs(t, POSTER);
		await expect(
			t.withIdentity(ERIC).action(api.threadStarts.request, {
				itemId: choice.id,
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		const hands = await handsItem(t);
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: hands.id,
			itemVersion: hands.updatedAt,
			choiceIndex: 0,
		});
		await expect(
			t.withIdentity(ERIC).action(api.threadStarts.request, {
				itemId: hands.id,
			}),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });
		const annas = await t.withIdentity(ANNAS_TASK).action(api.items.post, {
			dedupeKey: "anna:hands",
			kind: "hands",
			title: "Anna's step",
			options: [],
		});
		await expect(
			t.withIdentity(ERIC).action(api.threadStarts.request, {
				itemId: annas.item.id,
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
	});

	it("sends one signed request per item, whatever the taps", async () => {
		const calls = stubFetch();
		const t = setup();
		await t3Connection(t);
		const item = await handsItem(t);
		const eric = t.withIdentity(ERIC);
		const first = await eric.action(api.threadStarts.request, {
			itemId: item.id,
		});
		const second = await eric.action(api.threadStarts.request, {
			itemId: item.id,
		});
		expect(first).toEqual(second);
		expect(first).toMatchObject({ state: "pending", attempts: 1 });
		expect(first).not.toHaveProperty("requestId");
		await runSends(t);
		await eric.action(api.threadStarts.request, { itemId: item.id });
		await runSends(t);

		expect(calls).toHaveLength(1);
		const [call] = calls;
		expect(call?.url).toBe("https://t3.example.com/hooks/start?token=abc");
		expect(call?.body).toEqual({
			type: "helm.item.start_thread",
			itemId: item.id,
			requestId: expect.stringMatching(/^[0-9a-f]{32}$/),
			requestedAt: new Date(first.requestedAt).toISOString(),
		});
		const headers = call?.init.headers as Record<string, string>;
		expect(headers["webhook-signature"]).toMatch(/^v1,/);
		expect(headers["webhook-id"]).toBeTruthy();
		const [row] = await rows(t);
		expect(row?.requestId).toBe(call?.body.requestId);
		expect(await rows(t)).toHaveLength(1);
		expect(await eric.query(api.threadStarts.list, {})).toEqual({
			connected: true,
			starts: [first],
		});
	});

	it("fails after 60 s without a thread, and Opnieuw sends a new request", async () => {
		const calls = stubFetch();
		const t = setup();
		await t3Connection(t);
		const item = await handsItem(t);
		const eric = t.withIdentity(ERIC);
		await eric.action(api.threadStarts.request, { itemId: item.id });
		await runSends(t);
		expect(calls).toHaveLength(1);
		await runAll(t);
		expect((await rows(t))[0]).toMatchObject({
			state: "failed",
			lastError: "No thread within 60 seconds.",
		});
		const retried = await eric.action(api.threadStarts.request, {
			itemId: item.id,
		});
		expect(retried).toMatchObject({ state: "pending", attempts: 2 });
		await runSends(t);
		expect(calls).toHaveLength(2);
		expect(calls[1]?.body.requestId).not.toBe(calls[0]?.body.requestId);
		// The first request's id no longer attaches.
		await expect(
			t.withIdentity(T3_TASK).mutation(api.threadStarts.attach, {
				itemId: item.id,
				requestId: calls[0]?.body.requestId ?? "",
				thread: THREAD,
				prompt: PROMPT,
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
	});

	it("retries at once when Opnieuw comes before the timeout has run", async () => {
		const calls = stubFetch();
		const t = setup();
		await t3Connection(t);
		const item = await handsItem(t);
		const eric = t.withIdentity(ERIC);
		await eric.action(api.threadStarts.request, { itemId: item.id });
		await runSends(t);
		// The scheduled timeout is late: the row is still pending past its minute.
		vi.setSystemTime(Date.now() + 60_000);
		expect((await rows(t))[0]?.state).toBe("pending");
		const retried = await eric.action(api.threadStarts.request, {
			itemId: item.id,
		});
		expect(retried).toMatchObject({ state: "pending", attempts: 2 });
		await runSends(t);
		expect(calls).toHaveLength(2);
		expect(calls[1]?.body.requestId).not.toBe(calls[0]?.body.requestId);
	});

	it("fails at once when the webhook answers an error", async () => {
		stubFetch(500);
		const t = setup();
		await t3Connection(t);
		const item = await handsItem(t);
		await t
			.withIdentity(ERIC)
			.action(api.threadStarts.request, { itemId: item.id });
		await runSends(t);
		expect((await rows(t))[0]).toMatchObject({
			state: "failed",
			lastError: "The webhook answered HTTP 500.",
		});
	});

	it("does not send to a connection revoked after the tap", async () => {
		const calls = stubFetch();
		const t = setup();
		const connection = await t3Connection(t);
		const item = await handsItem(t);
		await t
			.withIdentity(ERIC)
			.action(api.threadStarts.request, { itemId: item.id });
		await t.run((ctx) =>
			ctx.db.patch(connection.id as Id<"connections">, { status: "revoked" }),
		);
		await runSends(t);
		expect(calls).toHaveLength(0);
		expect((await rows(t))[0]).toMatchObject({ state: "failed" });
	});

	it("still sends to the callback it was asked for when the mark moves after the tap", async () => {
		const calls = stubFetch();
		const t = setup();
		await t3Connection(t);
		const item = await handsItem(t);
		const eric = t.withIdentity(ERIC);
		const { connection: second } = await eric.action(
			api.connections.createCallback,
			{ name: "Second", url: "https://second.example.com/hook" },
		);
		await eric.action(api.threadStarts.request, { itemId: item.id });
		await eric.mutation(api.connections.setThreadStart, {
			connectionId: second.id,
			on: true,
		});
		await runSends(t);
		expect(calls.map((call) => new URL(call.url).host)).toEqual([
			"t3.example.com",
		]);
		expect((await rows(t))[0]?.state).toBe("pending");
	});

	it("still sends a request already under way when the T3 start is turned off", async () => {
		const calls = stubFetch();
		const t = setup();
		const connection = await t3Connection(t);
		const item = await handsItem(t);
		const eric = t.withIdentity(ERIC);
		await eric.action(api.threadStarts.request, { itemId: item.id });
		await eric.mutation(api.connections.setThreadStart, {
			connectionId: connection.id,
			on: false,
		});
		await runSends(t);
		expect(calls).toHaveLength(1);
		expect((await rows(t))[0]?.state).toBe("pending");
	});
});

describe("threadStarts.attach", () => {
	async function requested(t: T) {
		const calls = stubFetch();
		await t3Connection(t);
		const item = await handsItem(t);
		await t
			.withIdentity(ERIC)
			.action(api.threadStarts.request, { itemId: item.id });
		await runSends(t);
		return { item, requestId: calls[0]?.body.requestId ?? "" };
	}

	it("lets any of the owner's connected apps attach the thread with the request id", async () => {
		const t = setup();
		const { item, requestId } = await requested(t);
		const attached = await t
			.withIdentity(T3_TASK)
			.mutation(api.threadStarts.attach, {
				itemId: item.id,
				requestId,
				thread: THREAD,
				prompt: PROMPT,
			});
		expect(attached).toMatchObject({
			state: "ready",
			thread: THREAD,
			prompt: PROMPT,
		});
		const { item: after, threadStart } = await t
			.withIdentity(T3_TASK)
			.query(api.items.get, { itemId: item.id });
		expect(threadStart).toEqual(attached);
		expect(threadStart).not.toHaveProperty("requestId");
		expect(after.refs).toEqual([
			...item.refs,
			{
				kind: "thread",
				provider: "t3",
				externalId: THREAD.id,
				url: THREAD.url,
			},
		]);
		// Nothing else on the item changed, its answer version included.
		const { refs: _refs, ...rest } = after;
		const { refs: _r, ...before } = item;
		expect(rest).toEqual(before);
		const row = (await rows(t))[0];
		expect(row?.clientId).toBe("client_t3");
		const audit = await t.run((ctx) => ctx.db.query("audit").collect());
		expect(audit.map((entry) => [entry.actor, entry.action])).toEqual(
			expect.arrayContaining([
				["user", "threadRequested"],
				["agent:client_t3", "threadAttached"],
			]),
		);
		// The card then shows the thread; the timeout changes nothing.
		await runAll(t);
		expect((await rows(t))[0]?.state).toBe("ready");
		// The poster's own retry of its post still matches.
		const replay = await postAs(t, POSTER, {
			dedupeKey: "APP-1:hands",
			kind: "hands",
			title: "Rotate the Sentry token",
			options: [{ label: "Gedaan" }, { label: "Probleem" }],
			recommended: 0,
			details: "1. Open Sentry\n2. Rotate the token",
			refs: [{ kind: "issue", provider: "linear", externalId: "APP-1" }],
		});
		expect(replay.created).toBe(false);
	});

	it("returns the same write-back again unchanged and refuses another", async () => {
		const t = setup();
		const { item, requestId } = await requested(t);
		const task = t.withIdentity(T3_TASK);
		const args = { itemId: item.id, requestId, thread: THREAD, prompt: PROMPT };
		const first = await task.mutation(api.threadStarts.attach, args);
		expect(await task.mutation(api.threadStarts.attach, args)).toEqual(first);
		await expect(
			task.mutation(api.threadStarts.attach, {
				...args,
				thread: {
					...THREAD,
					id: "thr_other",
					url: "t3-thread://v2/env/thr_other",
				},
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		const { item: after } = await task.query(api.items.get, {
			itemId: item.id,
		});
		expect(after.refs.filter((ref) => ref.kind === "thread")).toHaveLength(1);
		// And a second tap does not start another thread.
		const again = await t
			.withIdentity(ERIC)
			.action(api.threadStarts.request, { itemId: item.id });
		expect(again).toEqual(first);
	});

	it("refuses without the right request id, owner, scope or item", async () => {
		const t = setup();
		const { item, requestId } = await requested(t);
		const args = { itemId: item.id, requestId, thread: THREAD, prompt: PROMPT };
		await expect(
			t.mutation(api.threadStarts.attach, args),
		).rejects.toMatchObject({ data: { code: "signInRequired" } });
		await expect(
			t.withIdentity(ERIC).mutation(api.threadStarts.attach, args),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await expect(
			t.withIdentity(READ_ONLY).mutation(api.threadStarts.attach, args),
		).rejects.toMatchObject({ data: { code: "connectedAppReadOnly" } });
		await expect(
			t.withIdentity(ANNAS_TASK).mutation(api.threadStarts.attach, args),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		for (const wrong of [
			"",
			"0".repeat(32),
			`${requestId}x`,
			requestId.slice(1),
		])
			await expect(
				t
					.withIdentity(T3_TASK)
					.mutation(api.threadStarts.attach, { ...args, requestId: wrong }),
			).rejects.toMatchObject({ data: { code: "notFound" } });
		// Only a T3 thread link, never another scheme.
		await expect(
			t.withIdentity(T3_TASK).mutation(api.threadStarts.attach, {
				...args,
				thread: { ...THREAD, url: "javascript:alert(1)" },
			}),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
		// An item without a request has nothing to attach to.
		const { item: other } = await postAs(t, POSTER, {
			dedupeKey: "APP-2:hands",
			kind: "hands",
			title: "Another step",
			options: [],
			recommended: undefined,
		});
		await expect(
			t
				.withIdentity(T3_TASK)
				.mutation(api.threadStarts.attach, { ...args, itemId: other.id }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		expect((await rows(t))[0]?.state).toBe("pending");
	});

	it("still attaches a thread that arrives after the timeout", async () => {
		const t = setup();
		const { item, requestId } = await requested(t);
		await runAll(t);
		expect((await rows(t))[0]?.state).toBe("failed");
		const attached = await t
			.withIdentity(T3_TASK)
			.mutation(api.threadStarts.attach, {
				itemId: item.id,
				requestId,
				thread: THREAD,
				prompt: PROMPT,
			});
		expect(attached.state).toBe("ready");
	});

	it("keeps the answer version, so Gedaan seen before the attach still lands", async () => {
		const t = setup();
		const { item, requestId } = await requested(t);
		const eric = t.withIdentity(ERIC);
		const { item: seen } = await eric.query(api.items.get, {
			itemId: item.id,
		});
		await t.withIdentity(T3_TASK).mutation(api.threadStarts.attach, {
			itemId: item.id,
			requestId,
			thread: THREAD,
			prompt: PROMPT,
		});
		await eric.mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: seen.updatedAt,
			choiceIndex: 0,
		});
		const { item: answered } = await eric.query(api.items.get, {
			itemId: item.id,
		});
		expect(answered.status).toBe("answered");
	});

	it("refuses once the item is answered", async () => {
		const t = setup();
		const { item, requestId } = await requested(t);
		const { item: current } = await t
			.withIdentity(ERIC)
			.query(api.items.get, { itemId: item.id });
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: current.updatedAt,
			choiceIndex: 0,
		});
		await expect(
			t.withIdentity(T3_TASK).mutation(api.threadStarts.attach, {
				itemId: item.id,
				requestId,
				thread: THREAD,
				prompt: PROMPT,
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
	});
});

describe("threadStarts.list", () => {
	it("lists the owner's start rows of open manual items only", async () => {
		stubFetch();
		const t = setup();
		await t3Connection(t);
		await t3Connection(t, "user_anna");
		const eric = t.withIdentity(ERIC);
		const open = await handsItem(t);
		const done = await handsItem(t, { dedupeKey: "APP-2:hands" });
		const first = await eric.action(api.threadStarts.request, {
			itemId: open.id,
		});
		await eric.action(api.threadStarts.request, { itemId: done.id });
		await eric.mutation(api.items.answer, {
			itemId: done.id,
			itemVersion: done.updatedAt,
			choiceIndex: 0,
		});
		const annas = await t.withIdentity(ANNAS_TASK).action(api.items.post, {
			dedupeKey: "anna:hands",
			kind: "hands",
			title: "Anna's step",
			options: [],
		});
		await t
			.withIdentity(ANNA)
			.action(api.threadStarts.request, { itemId: annas.item.id });
		expect(await rows(t)).toHaveLength(3);
		expect(await eric.query(api.threadStarts.list, {})).toEqual({
			connected: true,
			starts: [first],
		});
	});
});

describe("connections.setPurpose", () => {
	it("moves the mark, like the switch, and stays per owner", async () => {
		const t = setup();
		const first = await t3Connection(t);
		const { connection: second } = await t
			.withIdentity(ERIC)
			.action(api.connections.createCallback, {
				name: "Second",
				url: "https://second.example.com/hook",
			});
		await t.mutation(internal.connections.setPurpose, {
			owner: "user_eric",
			connectionId: second.id,
			purpose: "threadStart",
		});
		const { connections } = await t
			.withIdentity(ERIC)
			.query(api.connections.list, {});
		expect(connections.find((c) => c.id === first.id)?.purpose).toBeUndefined();
		expect(connections.find((c) => c.id === second.id)?.purpose).toBe(
			"threadStart",
		);
		await expect(
			t.mutation(internal.connections.setPurpose, {
				owner: "user_anna",
				connectionId: second.id,
				purpose: "threadStart",
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
	});
});
