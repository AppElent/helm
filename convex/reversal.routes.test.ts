import type { Section } from "@helm/core/model";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	ANNA,
	agent,
	clearEnv,
	ERIC,
	postAs,
	setup,
	setupEnv,
	stubClerkJwks,
	type T,
} from "../test/helm";
import { clearLinearEnv, connectLinear, setupLinearEnv } from "../test/linear";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

// APP-2252: Decide later also tells the callback connections a route
// notified for the withdrawn answer.

const asker = agent("helm:write");
const delegate = agent("helm:write", ERIC.subject, "client_delegate");
const error = (code: string) => ({ data: { code } });
const START = new Date("2026-12-21T09:00:00Z").getTime();
const ITEM_URL = "https://item.example.com/helm";

const agentRule = {
	name: "Keuzes",
	answerer: {
		type: "agent" as const,
		clientId: delegate.client_id,
		name: "Studio",
	},
	match: { sections: ["choice"] as Section[], maxTier: "high" as const },
	allowHighMerge: false,
};

beforeEach(() => {
	vi.useFakeTimers({ now: START });
	setupEnv();
	stubClerkJwks();
});
afterEach(() => {
	clearEnv();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

type Sent = { url: string; type: string; answerId: string };

/** Records every callback by URL; `status` picks each response. */
function stubFetch(
	status: (sent: Sent[]) => number = () => 200,
	during?: (sent: Sent[]) => Promise<void>,
) {
	const sent: Sent[] = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: RequestInit) => {
			const body = JSON.parse(String(init.body));
			sent.push({ url, type: body.type, answerId: body.answerId });
			await during?.(sent);
			return new Response("ok", { status: status(sent) });
		}),
	);
	return sent;
}

async function fixture() {
	const t = setup(true);
	const owner = t.withIdentity(ERIC);
	const client = t.withIdentity(delegate);
	await postAs(t, delegate, { dedupeKey: "seen", agent: "Studio" });
	await owner.action(api.delegation.save, agentRule);
	const connect = async (name: string, who = ERIC) =>
		(
			await t.withIdentity(who).action(api.connections.createCallback, {
				name,
				url: `https://${name}.example.com/helm`,
			})
		).connection.id as Id<"connections">;
	const route = (connectionId: Id<"connections">, routeId?: Id<"routes">) =>
		owner.mutation(api.routes.save, {
			...(routeId ? { routeId } : {}),
			name: "Keuzes",
			match: { section: "choice" as const },
			actions: [{ type: "callback.notify" as const, connectionId }],
		});
	const ask = async (callback?: Record<string, unknown>) => {
		const { item } = await postAs(t, asker, {
			dedupeKey: `q-${Math.random()}`,
			...(callback ? { callback } : {}),
		});
		const answer = await client.action(api.delegation.answerForUser, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
			reason: "Fits.",
		});
		return { item, answer };
	};
	const later = async (answerId: Id<"answers">, itemId: Id<"items">) =>
		owner.mutation(api.answers.reverse, {
			answerId,
			itemVersion: await version(t, itemId),
			later: true,
			note: "private draft",
		});
	const answerAgain = async (itemId: Id<"items">) =>
		owner.mutation(api.items.answer, {
			itemId,
			itemVersion: await version(t, itemId),
			choiceIndex: 1,
		});
	return { t, owner, connect, route, ask, later, answerAgain };
}

async function version(t: T, id: Id<"items">) {
	const doc = await t.run((ctx) => ctx.db.get(id));
	if (!doc) throw new Error("missing item");
	return doc.updatedAt;
}

const drain = (t: T) => t.finishAllScheduledFunctions(vi.runAllTimers);

const rowsOf = (t: T, answerId: Id<"answers">) =>
	t.run((ctx) =>
		ctx.db
			.query("deliveries")
			.withIndex("by_answer", (q) => q.eq("answerId", answerId))
			.collect(),
	);

const byUrl = (sent: Sent[], url: string) =>
	sent.filter((s) => s.url === url).map((s) => `${s.type}:${s.answerId}`);

it.each(["route", "item", "both", "overlap", "neither"] as const)(
	"withdraws once per receiver: %s",
	async (shape) => {
		const f = await fixture();
		const routed = await f.connect("routed");
		const own = await f.connect("own");
		if (shape !== "item" && shape !== "neither") await f.route(routed);
		const callback =
			shape === "item"
				? { url: ITEM_URL }
				: shape === "both"
					? { connectionId: own }
					: shape === "overlap"
						? { connectionId: routed }
						: undefined;
		const sent = stubFetch();
		const { item, answer } = await f.ask(callback);
		await drain(f.t);
		await f.later(answer.id, item.id);
		await drain(f.t);
		const answered = `helm.item.answered:${answer.id}`;
		const reversed = `helm.item.reversed:${answer.id}`;
		const routedUrl = "https://routed.example.com/helm";
		const ownUrl = "https://own.example.com/helm";
		const expected: Record<string, string[]> = {
			route: [answered, reversed],
			item: [],
			both: [answered, reversed],
			// The original went by both paths; the withdrawal goes once.
			overlap: [answered, answered, reversed],
			neither: [],
		};
		expect(byUrl(sent, routedUrl)).toEqual(expected[shape]);
		expect(byUrl(sent, ownUrl)).toEqual(
			shape === "both" ? [answered, reversed] : [],
		);
		expect(byUrl(sent, ITEM_URL)).toEqual(
			shape === "item" ? [answered, reversed] : [],
		);
		if (shape === "neither") expect(sent).toEqual([]);
		const rows = await rowsOf(f.t, answer.id);
		expect(rows.every((row) => row.state === "done")).toBe(true);
		expect(rows.filter((row) => row.event === "reversed")).toHaveLength(
			shape === "neither" ? 0 : shape === "both" ? 2 : 1,
		);
	},
);

it("withdraws to the original receivers, not today's routes", async () => {
	const f = await fixture();
	const first = await f.connect("first");
	const second = await f.connect("second");
	const routeId = await f.route(first);
	const sent = stubFetch();
	const { item, answer } = await f.ask();
	await drain(f.t);
	await f.route(second, routeId);
	await f.later(answer.id, item.id);
	await drain(f.t);
	expect(byUrl(sent, "https://first.example.com/helm")).toEqual([
		`helm.item.answered:${answer.id}`,
		`helm.item.reversed:${answer.id}`,
	]);
	expect(byUrl(sent, "https://second.example.com/helm")).toEqual([]);
});

it("skips receivers that lost access or are someone else's", async () => {
	const f = await fixture();
	const revoked = await f.connect("revoked");
	const annas = await f.connect("annas", ANNA);
	await f.route(revoked);
	const sent = stubFetch();
	const { item, answer } = await f.ask();
	await drain(f.t);
	await f.t.run((ctx) => ctx.db.patch(revoked, { status: "revoked" }));
	// A delivery naming another account's connection never reaches it.
	await f.t.run(async (ctx) => {
		const [row] = await ctx.db
			.query("deliveries")
			.withIndex("by_answer", (q) => q.eq("answerId", answer.id))
			.collect();
		if (!row) throw new Error("missing delivery");
		const { _id, _creationTime, ...fields } = row;
		await ctx.db.insert("deliveries", { ...fields, connectionId: annas });
	});
	await f.later(answer.id, item.id);
	await drain(f.t);
	expect(
		(await rowsOf(f.t, answer.id)).filter((row) => row.event === "reversed"),
	).toEqual([]);
	expect(sent.filter((s) => s.type === "helm.item.reversed")).toEqual([]);
});

it.each(["queued", "retried"] as const)(
	"withdraws an original that may have left: %s",
	async (history) => {
		const f = await fixture();
		const routed = await f.connect("routed");
		await f.route(routed);
		const { item, answer } = await f.ask();
		const [original] = await rowsOf(f.t, answer.id);
		if (!original) throw new Error("missing delivery");
		// A manual retry resets attempts and the claim: no proof it never left.
		if (history === "retried") {
			await f.t.run((ctx) =>
				ctx.db.patch(original._id, {
					state: "failed",
					attempts: 6,
					lastError: "The callback did not answer within 10 seconds.",
				}),
			);
			await f.owner.mutation(api.deliveries.retry, {
				deliveryId: original._id,
			});
		}
		await f.later(answer.id, item.id);
		const sent = stubFetch();
		await drain(f.t);
		expect(byUrl(sent, "https://routed.example.com/helm")).toEqual([
			`helm.item.reversed:${answer.id}`,
		]);
	},
);

it("does not replay issue actions", async () => {
	setupLinearEnv();
	try {
		const f = await fixture();
		const routed = await f.connect("routed");
		const issues = await connectLinear(f.t, ERIC.subject, START + 60 * 60_000);
		await f.owner.mutation(api.routes.save, {
			name: "Keuzes",
			match: { section: "choice" as const },
			actions: [
				{ type: "issue.comment" as const, connectionId: issues },
				{ type: "callback.notify" as const, connectionId: routed },
			],
		});
		const { item } = await postAs(f.t, asker, {
			refs: [{ kind: "issue", provider: "linear", externalId: "ENG-1" }],
		});
		const answer = await f.t
			.withIdentity(delegate)
			.action(api.delegation.answerForUser, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
				reason: "Fits.",
			});
		// Both went out.
		await f.t.run(async (ctx) => {
			for (const row of await ctx.db.query("deliveries").collect())
				await ctx.db.patch(row._id, { state: "done", attempts: 1 });
		});
		await f.later(answer.id, item.id);
		const reversals = (await rowsOf(f.t, answer.id)).filter(
			(row) => row.event === "reversed",
		);
		expect(reversals).toEqual([
			expect.objectContaining({
				action: "callback.notify",
				connectionId: routed,
				itemCallback: false,
				state: "pending",
			}),
		]);
	} finally {
		clearLinearEnv();
	}
});

it.each(["route", "overlap"] as const)(
	"orders the withdrawal after an answer still out and before the next: %s",
	async (shape) => {
		const f = await fixture();
		const routed = await f.connect("routed");
		await f.route(routed);
		let next: Id<"answers"> | undefined;
		let asked: Awaited<ReturnType<typeof f.ask>> | undefined;
		const sent = stubFetch(
			() => 200,
			async (calls) => {
				// While the first answer is still out, Decide later and answer again.
				if (calls.length !== 1 || !asked) return;
				await f.later(asked.answer.id, asked.item.id);
				next = (await f.answerAgain(asked.item.id)).id;
			},
		);
		asked = await f.ask(
			shape === "overlap" ? { connectionId: routed } : undefined,
		);
		await drain(f.t);
		const { answer } = asked;
		const twice = (line: string) =>
			shape === "overlap" ? [line, line] : [line];
		expect(byUrl(sent, "https://routed.example.com/helm")).toEqual([
			// Overlap: both paths of each answer are out together.
			...twice(`helm.item.answered:${answer.id}`),
			`helm.item.reversed:${answer.id}`,
			...twice(`helm.item.answered:${next}`),
		]);
	},
);

it.each(["route", "overlap via route", "overlap via item"] as const)(
	"holds the withdrawal while the original is out, then the next answer: %s",
	async (shape) => {
		const f = await fixture();
		const routed = await f.connect("routed");
		await f.route(routed);
		const { item, answer } = await f.ask(
			shape === "route" ? undefined : { connectionId: routed },
		);
		const claim = (deliveryId: Id<"deliveries">, attempt = 0) =>
			f.t.mutation(internal.deliveries.claim, { deliveryId, attempt });
		const done = (deliveryId: Id<"deliveries">, claimId: string) =>
			f.t.mutation(internal.deliveries.record, {
				deliveryId,
				attempt: 0,
				claimId,
				ok: true,
				result: "HTTP 200",
			});
		const originals = await rowsOf(f.t, answer.id);
		const held = originals.find(
			(row) => row.itemCallback === (shape === "overlap via item"),
		);
		if (!held) throw new Error("missing original");
		const out = await claim(held._id);
		if (!out) throw new Error("original not claimed");
		await f.later(answer.id, item.id);
		const withdrawals = (await rowsOf(f.t, answer.id)).filter(
			(row) => row.event === "reversed",
		);
		expect(withdrawals).toHaveLength(1);
		const [withdrawal] = withdrawals;
		if (!withdrawal) throw new Error("missing withdrawal");
		expect(withdrawal.itemCallback).toBe(shape !== "route");
		expect(await claim(withdrawal._id)).toBeNull();
		await done(held._id, out.claimId);
		// The next answer waits behind the withdrawal.
		const next = await f.answerAgain(item.id);
		const nextRows = await rowsOf(f.t, next.id);
		expect(nextRows).toHaveLength(shape === "route" ? 1 : 2);
		const sending = await claim(withdrawal._id);
		if (!sending) throw new Error("withdrawal still held");
		for (const row of nextRows) expect(await claim(row._id)).toBeNull();
		await done(withdrawal._id, sending.claimId);
		for (const row of nextRows) {
			const run = await claim(row._id);
			expect(run).not.toBeNull();
		}
	},
);

it("retries a route withdrawal before the next answer and never after it", async () => {
	const f = await fixture();
	const routed = await f.connect("routed");
	await f.route(routed);
	const sent = stubFetch((calls) => (calls.length === 2 ? 503 : 200));
	const { item, answer } = await f.ask();
	await drain(f.t);
	await f.later(answer.id, item.id);
	const next = await f.answerAgain(item.id);
	await drain(f.t);
	expect(byUrl(sent, "https://routed.example.com/helm")).toEqual([
		`helm.item.answered:${answer.id}`,
		`helm.item.reversed:${answer.id}`,
		`helm.item.reversed:${answer.id}`,
		`helm.item.answered:${next.id}`,
	]);
	const withdrawal = (await rowsOf(f.t, answer.id)).find(
		(row) => row.event === "reversed",
	);
	if (!withdrawal) throw new Error("missing withdrawal");
	expect(withdrawal).toMatchObject({ state: "done", attempts: 2 });
	await f.t.run((ctx) => ctx.db.patch(withdrawal._id, { state: "failed" }));
	await expect(
		f.owner.mutation(api.deliveries.retry, { deliveryId: withdrawal._id }),
	).rejects.toMatchObject(error("itemClosed"));
});
