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
import {
	clearLinearEnv,
	connectLinear,
	issue,
	type Linear,
	NOW,
	openRows,
	setupLinearEnv,
	stubLinear,
} from "../test/linear";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { fromBase64, toBase64 } from "./lib/crypto";
import { deliveryCommentId } from "./lib/stableId";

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

describe("issue comments", () => {
	beforeEach(() => {
		setupLinearEnv();
		vi.setSystemTime(NOW);
	});
	afterEach(clearLinearEnv);

	/** Syncs issue ENG-1 into Nieuw and answers it through these actions. */
	async function answerIssueRow(
		t: T,
		linear: Linear,
		actions: (connectionId: Id<"connections">) => Doc<"routes">["actions"],
	) {
		const connectionId = await connectLinear(t);
		await t.withIdentity(ERIC).mutation(api.routes.save, {
			name: "Nieuw",
			match: { section: "new" },
			actions: actions(connectionId),
		});
		await t.withIdentity(ERIC).mutation(api.sources.save, {
			connectionId,
			name: "Nog niet getriaged",
			section: "new",
			filter: { states: ["type:triage"] },
		});
		await settle(t);
		const [row] = await openRows(t);
		if (!row) throw new Error("no row");
		linear.calls.length = 0;
		return row;
	}

	function commentCreates(linear: Linear) {
		return linear.calls
			.filter((c) => c.query.includes("commentCreate"))
			.map((c) => (c.variables.input as { id: string }).id);
	}

	it("posts one comment when the retry follows a timeout after Linear saved it", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const row = await answerIssueRow(t, linear, (connectionId) => [
			{ type: "issue.comment", connectionId },
		]);
		// Linear saves the comment, then neither its answer nor the check
		// that follows arrives: the first attempt fails and retries. Linear
		// stores the text reworded, so only the id can find it again.
		linear.dropAnswers = 2;
		linear.storeBody = (body) => `${body} (reworded)`;
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		const [delivery] = await deliveries(t);
		if (!delivery) throw new Error("no delivery");
		const id = await deliveryCommentId(delivery._id);
		expect(commentCreates(linear)).toEqual([id, id]);
		expect([...linear.comments.keys()]).toEqual([id]);
		expect(delivery).toMatchObject({
			state: "done",
			attempts: 2,
			result: `Comment ${id}`,
		});
	});

	it("retries when Linear refuses the duplicate id and the check times out", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const row = await answerIssueRow(t, linear, (connectionId) => [
			{ type: "issue.comment", connectionId },
		]);
		// Attempt 1: Linear saves the comment, the answer and the check are
		// lost. Attempt 2: Linear refuses the duplicate id, the check is lost
		// again. Attempt 3: the check finds the comment.
		linear.dropAnswers = 1;
		linear.dropLookups = 2;
		linear.storeBody = (body) => `${body} (reworded)`;
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		const [delivery] = await deliveries(t);
		if (!delivery) throw new Error("no delivery");
		const id = await deliveryCommentId(delivery._id);
		expect(commentCreates(linear)).toEqual([id, id, id]);
		expect([...linear.comments.keys()]).toEqual([id]);
		expect(delivery).toMatchObject({
			state: "done",
			attempts: 3,
			result: `Comment ${id}`,
		});
	});

	it("counts a timed-out comment that Linear saved as posted at once", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const row = await answerIssueRow(t, linear, (connectionId) => [
			{ type: "issue.comment", connectionId },
		]);
		linear.dropAnswers = 1;
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		expect(linear.comments.size).toBe(1);
		expect(await deliveries(t)).toEqual([
			expect.objectContaining({ state: "done", attempts: 1 }),
		]);
	});

	it("posts one comment per delivery on the same issue", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const row = await answerIssueRow(t, linear, (connectionId) => [
			{ type: "issue.comment", connectionId },
			{ type: "issue.comment", connectionId },
		]);
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		const ids = commentCreates(linear);
		expect(new Set(ids).size).toBe(2);
		expect(linear.comments.size).toBe(2);
		expect((await deliveries(t)).map((d) => d.state)).toEqual(["done", "done"]);
	});

	it("still fails at once when Linear does not know the issue", async () => {
		const t = setup();
		const row = await answerIssueRow(
			t,
			stubLinear(() => [issue(1)]),
			(connectionId) => [{ type: "issue.comment", connectionId }],
		);
		// A fresh fake Linear knows no issue, and no comment with the id.
		const linear = stubLinear();
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		expect(await deliveries(t)).toEqual([
			expect.objectContaining({
				state: "failed",
				attempts: 1,
				lastError: "The issue was not found.",
			}),
		]);
		expect(linear.calls.map((c) => c.query.includes("CommentById"))).toEqual([
			false,
			true,
		]);
	});

	/** The text the delivery sent in its first comment create. */
	function sentBody(linear: Linear): string {
		const call = linear.calls.find((c) => c.query.includes("commentCreate"));
		const body = (call?.variables.input as { body?: string } | undefined)?.body;
		if (!body) throw new Error("no comment sent");
		return body;
	}

	/**
	 * What an attempt from before Helm's own comment ids left behind when its
	 * answer was lost: a comment with an id Linear chose. Linear stores the
	 * text with its Markdown escaped.
	 */
	function earlierComment(linear: Linear, body: string, mine = true) {
		linear.comments.set("linear-chosen", {
			issueId: "uuid-1",
			body: body.replace(/[[\]]/g, "\\$&"),
			createdAt: Date.now(),
			mine,
		});
	}

	it("does not post again when a retry follows an attempt from before Helm's ids", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const row = await answerIssueRow(t, linear, (connectionId) => [
			{ type: "issue.comment", connectionId },
		]);
		linear.status = 500;
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
		});
		// Only the first attempt runs; it fails and waits for its retry.
		vi.advanceTimersByTime(1);
		await t.finishInProgressScheduledFunctions();
		earlierComment(linear, sentBody(linear));
		linear.status = undefined;
		linear.calls.length = 0;
		await settle(t);
		expect(commentCreates(linear)).toEqual([]);
		expect([...linear.comments.keys()]).toEqual(["linear-chosen"]);
		expect(await deliveries(t)).toEqual([
			expect.objectContaining({
				state: "done",
				attempts: 2,
				result: "Comment linear-chosen",
			}),
		]);
	});

	it("does not post again when a failed delivery from before Helm's ids is resent", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const row = await answerIssueRow(t, linear, (connectionId) => [
			{ type: "issue.comment", connectionId },
		]);
		linear.status = 500;
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		const [failed] = await deliveries(t);
		if (failed?.state !== "failed") throw new Error("not failed");
		earlierComment(linear, sentBody(linear));
		linear.status = undefined;
		linear.calls.length = 0;
		await t
			.withIdentity(ERIC)
			.mutation(api.deliveries.retry, { deliveryId: failed._id });
		await settle(t);
		expect(commentCreates(linear)).toEqual([]);
		expect(linear.comments.size).toBe(1);
		expect(await deliveries(t)).toEqual([
			expect.objectContaining({
				state: "done",
				result: "Comment linear-chosen",
			}),
		]);
	});

	it("still posts on a retry when the only matching comment is someone else's", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const row = await answerIssueRow(t, linear, (connectionId) => [
			{ type: "issue.comment", connectionId },
		]);
		linear.status = 500;
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
		});
		vi.advanceTimersByTime(1);
		await t.finishInProgressScheduledFunctions();
		earlierComment(linear, sentBody(linear), false);
		linear.status = undefined;
		linear.calls.length = 0;
		await settle(t);
		const [delivery] = await deliveries(t);
		if (!delivery) throw new Error("no delivery");
		const id = await deliveryCommentId(delivery._id);
		expect(commentCreates(linear)).toEqual([id]);
		expect(delivery).toMatchObject({ state: "done", result: `Comment ${id}` });
	});

	it("asks Linear for earlier comments only on a retry", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const row = await answerIssueRow(t, linear, (connectionId) => [
			{ type: "issue.comment", connectionId },
		]);
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		expect(linear.calls.some((c) => c.query.includes("IssueOwnComments"))).toBe(
			false,
		);
		expect(linear.comments.size).toBe(1);
	});
});
