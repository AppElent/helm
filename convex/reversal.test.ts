import { REVERSE_WINDOW_MS, type Section, USER_LIMITS } from "@helm/core/model";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	ANNA,
	agent,
	clearEnv,
	ERIC,
	postAs,
	sessionToken,
	setup,
	setupEnv,
	stubClerkJwks,
	type T,
} from "../test/helm";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";

const asker = agent("helm:write");
const delegate = agent("helm:write", ERIC.subject, "client_delegate");
const error = (code: string) => ({ data: { code } });
const MIN = 60_000;
const START = new Date("2026-12-21T09:00:00Z").getTime();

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
const timerRule = (afterMinutes: number, name = `Timer ${afterMinutes}`) => ({
	...agentRule,
	name,
	answerer: { type: "default" as const, afterMinutes },
});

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

async function fixture() {
	const t = setup();
	const owner = t.withIdentity(ERIC);
	const client = t.withIdentity(delegate);
	// The delegate has posted once, so the owner can pick it in a rule.
	await postAs(t, delegate, { dedupeKey: "seen", agent: "Studio" });
	return { t, owner, client };
}

async function itemDoc(t: T, id: Id<"items">) {
	const doc = await t.run((ctx) => ctx.db.get(id));
	if (!doc) throw new Error("missing item");
	return doc;
}

/** Moves the clock to `untilMs` and runs every job due by then. */
async function runJobs(t: T, untilMs: number) {
	vi.advanceTimersByTime(Math.max(0, untilMs - Date.now()));
	await t.finishInProgressScheduledFunctions();
}

/** Runs the scheduled re-decide pages after a rule change. */
async function sweep(t: T) {
	for (let i = 0; i < 4; i++) {
		vi.advanceTimersByTime(1);
		await t.finishInProgressScheduledFunctions();
	}
}

async function delegated(fixtureT: Awaited<ReturnType<typeof fixture>>) {
	const { t, owner, client } = fixtureT;
	await owner.action(api.delegation.save, agentRule);
	const { item } = await postAs(t, asker, { dedupeKey: "q" });
	const answer = await client.action(api.delegation.answerForUser, {
		itemId: item.id,
		itemVersion: item.updatedAt,
		choiceIndex: 0,
		reason: "Matches the brief.",
	});
	return { item, answer };
}

async function version(t: T, id: Id<"items">) {
	return (await itemDoc(t, id)).updatedAt;
}

it("validates defaultAfter and keeps the post hash of posts without it", async () => {
	const { t } = await fixture();
	for (const defaultAfter of [29, 30.5, 10_081])
		await expect(
			postAs(t, asker, { dedupeKey: "bad", defaultAfter }),
		).rejects.toMatchObject(error("invalidInput"));
	const first = await postAs(t, asker, { dedupeKey: "plain" });
	const doc = await itemDoc(t, first.item.id);
	expect(doc.defaultAnswer).toBeUndefined();
	expect((await postAs(t, asker, { dedupeKey: "plain" })).created).toBeFalsy();
	await expect(
		postAs(t, asker, { dedupeKey: "plain", defaultAfter: 60 }),
	).rejects.toMatchObject(error("dedupeKeyConflict"));
	const timed = await postAs(t, asker, {
		dedupeKey: "timed",
		defaultAfter: 60,
	});
	expect(
		(await postAs(t, asker, { dedupeKey: "timed", defaultAfter: 60 })).created,
	).toBe(false);
	expect(timed.item.defaultAnswer).toEqual({
		afterMinutes: 60,
		ignored: "noRule",
	});
});

it("explains why Helm will not answer: no rule, no recommendation, merge", async () => {
	const { t, owner } = await fixture();
	await owner.action(api.delegation.save, timerRule(30));
	const none = await postAs(t, asker, {
		dedupeKey: "norec",
		defaultAfter: 30,
		recommended: undefined,
	});
	expect(none.item.defaultAnswer?.ignored).toBe("noRecommendation");
	const merge = await postAs(t, asker, {
		dedupeKey: "merge",
		kind: "merge",
		section: "choice",
		defaultAfter: 30,
		options: [{ label: "Mergen", merges: true }, { label: "Niet" }],
		refs: [
			{
				kind: "pr",
				provider: "github",
				externalId: "AppElent/helm#1",
				headSha: "a".repeat(40),
			},
		],
	});
	expect(merge.item.defaultAnswer?.ignored).toBe("kindNotAllowed");
	const design = await postAs(t, asker, {
		dedupeKey: "design",
		kind: "design",
		defaultAfter: 30,
	});
	expect(design.item.defaultAnswer?.ignored).toBe("noRule");
});

it("uses the shortest matching rule and the longer wait, measured from creation", async () => {
	const { t, owner } = await fixture();
	await owner.action(api.delegation.save, timerRule(240));
	await owner.action(api.delegation.save, timerRule(90));
	const { item } = await postAs(t, asker, { dedupeKey: "q", defaultAfter: 60 });
	const [shortest] = (await owner.query(api.delegation.list, {})).filter(
		(r) => r.name === "Timer 90",
	);
	expect(item.defaultAnswer).toMatchObject({
		afterMinutes: 60,
		ruleId: shortest._id,
		at: item.createdAt + 90 * MIN,
	});
	// A longer poster wait wins over the rule's.
	const long = await postAs(t, asker, { dedupeKey: "l", defaultAfter: 120 });
	expect(long.item.defaultAnswer?.at).toBe(long.item.createdAt + 120 * MIN);
	// update_item recomputes from creation, not from the update.
	vi.setSystemTime(START + 10 * MIN);
	const updated = await t.withIdentity(asker).mutation(api.items.update, {
		itemId: item.id,
		patch: { defaultAfter: 180 },
	});
	expect(updated.defaultAnswer?.at).toBe(item.createdAt + 180 * MIN);
	// Exactly one pending job per item.
	const jobs = await t.run((ctx) =>
		ctx.db.system.query("_scheduled_functions").collect(),
	);
	const pending = jobs.filter(
		(j) =>
			j.name.includes("answerByDefault") &&
			j.state.kind === "pending" &&
			(j.args[0] as { itemId: string }).itemId === item.id,
	);
	expect(pending).toHaveLength(1);
});

it("answers once by default with the recommendation, and audits it", async () => {
	const { t, owner } = await fixture();
	await owner.action(api.delegation.save, timerRule(30));
	const { item } = await postAs(t, asker, { dedupeKey: "q", defaultAfter: 30 });
	await runJobs(t, START + 29 * MIN);
	expect((await itemDoc(t, item.id)).status).toBe("open");
	await runJobs(t, START + 31 * MIN);
	const got = await owner.query(api.items.get, { itemId: item.id });
	expect(got.item.status).toBe("answered");
	expect(got.answer).toMatchObject({
		via: "default",
		choiceIndex: 0,
		rule: { name: "Timer 30" },
	});
	const audit = await t.run((ctx) => ctx.db.query("audit").collect());
	expect(audit).toContainEqual(
		expect.objectContaining({ action: "answeredByDefault", actor: "helm" }),
	);
	const answers = await t.run((ctx) =>
		ctx.db
			.query("answers")
			.withIndex("by_item", (q) => q.eq("itemId", item.id))
			.collect(),
	);
	expect(answers).toHaveLength(1);
});

it("lets the user's answer win and makes stale jobs no-ops", async () => {
	const { t, owner } = await fixture();
	const ruleId = await owner.action(api.delegation.save, timerRule(30));
	const { item } = await postAs(t, asker, { dedupeKey: "q", defaultAfter: 30 });
	const at = item.defaultAnswer?.at ?? 0;
	await owner.mutation(api.items.answer, {
		itemId: item.id,
		itemVersion: item.updatedAt,
		choiceIndex: 1,
	});
	// The job was cancelled; even run by hand it finds the item answered.
	await t.mutation(internal.delegation.answerByDefault, {
		itemId: item.id,
		ruleId,
		at,
	});
	await runJobs(t, START + 60 * MIN);
	const got = await owner.query(api.items.get, { itemId: item.id });
	expect(got.answer).toMatchObject({ via: "app", choiceIndex: 1 });

	// Revoked rule: switching it off cancels the job and explains why.
	const second = await postAs(t, asker, { dedupeKey: "r", defaultAfter: 30 });
	const [rule] = await owner.query(api.delegation.list, {});
	await owner.action(api.delegation.setEnabled, {
		id: rule._id,
		updatedAt: rule.updatedAt,
		enabled: false,
	});
	await sweep(t);
	expect((await itemDoc(t, second.item.id)).defaultAnswer).toEqual({
		afterMinutes: 30,
		ignored: "noRule",
	});
	await t.mutation(internal.delegation.answerByDefault, {
		itemId: second.item.id,
		ruleId,
		at: second.item.defaultAnswer?.at ?? 0,
	});
	expect((await itemDoc(t, second.item.id)).status).toBe("open");

	// Missing recommendation: removing it stops the default.
	const [off] = await owner.query(api.delegation.list, {});
	await owner.action(api.delegation.setEnabled, {
		id: off._id,
		updatedAt: off.updatedAt,
		enabled: true,
	});
	await sweep(t);
	const armed = await itemDoc(t, second.item.id);
	expect(armed.defaultAnswer?.at).toBeDefined();
	await t.withIdentity(asker).mutation(api.items.update, {
		itemId: second.item.id,
		patch: { options: [{ label: "Helm" }, { label: "Rudder" }] },
	});
	const unarmed = await itemDoc(t, second.item.id);
	expect(unarmed.defaultAnswer?.ignored).toBe("noRecommendation");
	await t.mutation(internal.delegation.answerByDefault, {
		itemId: second.item.id,
		ruleId,
		at: armed.defaultAnswer?.at ?? 0,
	});
	expect((await itemDoc(t, second.item.id)).status).toBe("open");

	// Deleting the rule re-decides too.
	const third = await postAs(t, asker, { dedupeKey: "s", defaultAfter: 30 });
	expect(third.item.defaultAnswer?.ruleId).toBe(ruleId);
	await owner.mutation(api.delegation.remove, { id: ruleId });
	await sweep(t);
	expect((await itemDoc(t, third.item.id)).defaultAnswer).toEqual({
		afterMinutes: 30,
		ignored: "noRule",
	});
});

it("points Namens jou at the item's current answer after a reopen", async () => {
	const f = await fixture();
	const { t, owner } = f;
	const { item, answer } = await delegated(f);
	const reversal = await owner.mutation(api.answers.reverse, {
		answerId: answer.id,
		itemVersion: await version(t, item.id),
		choiceIndex: 1,
	});
	await owner.mutation(api.items.reopen, { itemId: item.id });
	const later = await owner.mutation(api.items.answer, {
		itemId: item.id,
		itemVersion: await version(t, item.id),
		choiceIndex: 0,
	});
	const [row] = await owner.query(api.answers.listBehalf, {});
	expect(row?.answer.id).toBe(answer.id);
	expect(row?.replacement?.id).toBe(later.id);
	expect(row?.replacement?.id).not.toBe(reversal.answer?.id);
});

it("reverses only the owner's current delegate answer within 24 hours, inclusive", async () => {
	const f = await fixture();
	const { t, owner, client } = f;
	const { item, answer } = await delegated(f);
	const args = async () => ({
		answerId: answer.id,
		itemVersion: await version(t, item.id),
		choiceIndex: 1,
	});
	await expect(
		t.withIdentity(ANNA).mutation(api.answers.reverse, await args()),
	).rejects.toMatchObject(error("notFound"));
	await expect(
		client.mutation(api.answers.reverse, await args()),
	).rejects.toMatchObject(error("connectedAppRefused"));
	await expect(
		owner.mutation(api.answers.reverse, { ...(await args()), choiceIndex: 0 }),
	).rejects.toMatchObject(error("invalidOption"));
	await expect(
		owner.mutation(api.answers.reverse, { ...(await args()), later: true }),
	).rejects.toMatchObject(error("invalidInput"));
	await expect(
		owner.mutation(api.answers.reverse, { ...(await args()), itemVersion: 1 }),
	).rejects.toMatchObject(error("itemChanged"));
	// Exactly at the edge still counts.
	vi.setSystemTime(answer.at + REVERSE_WINDOW_MS);
	const result = await owner.mutation(api.answers.reverse, {
		...(await args()),
		note: "Liever Rudder.",
	});
	expect(result.answer).toMatchObject({
		via: "app",
		choiceIndex: 1,
		reverses: answer.id,
		comment: "Liever Rudder.",
	});
	expect(result.agentActed).toBe(false);
	const got = await owner.query(api.items.get, { itemId: item.id });
	expect(got.item.status).toBe("answered");
	expect(got.answer?.id).toBe(result.answer?.id);
	expect(got.reversed).toEqual([
		expect.objectContaining({
			id: answer.id,
			reversed: true,
			superseded: true,
		}),
	]);
	// The replacement goes to the asker: its own unacknowledged answer.
	const mine = await t
		.withIdentity(asker)
		.query(api.answers.list, { mine: true });
	expect(mine.map((r) => r.answer.id)).toEqual([result.answer?.id]);
	// Twice, or the user's own answer: closed.
	await expect(
		owner.mutation(api.answers.reverse, await args()),
	).rejects.toMatchObject(error("reverseClosed"));
	await expect(
		owner.mutation(api.answers.reverse, {
			answerId: result.answer?.id ?? "",
			itemVersion: await version(t, item.id),
			choiceIndex: 0,
		}),
	).rejects.toMatchObject(error("reverseClosed"));
	const audit = await t.run((ctx) => ctx.db.query("audit").collect());
	expect(audit).toContainEqual(
		expect.objectContaining({ action: "answerReversed", detail: answer.id }),
	);
});

it("refuses a reversal just past 24 hours", async () => {
	const f = await fixture();
	const { t, owner } = f;
	const { item, answer } = await delegated(f);
	vi.setSystemTime(answer.at + REVERSE_WINDOW_MS + 1);
	await expect(
		owner.mutation(api.answers.reverse, {
			answerId: answer.id,
			itemVersion: await version(t, item.id),
			choiceIndex: 1,
		}),
	).rejects.toMatchObject(error("reverseClosed"));
	// The quiet row drops it too.
	expect((await owner.query(api.answers.listBehalf, {})).length).toBe(0);
});

it("cancels the old answer's deliveries and sends the replacement with reverses", async () => {
	const f = await fixture();
	const { t, owner, client } = f;
	await owner.action(api.delegation.save, agentRule);
	const { item } = await postAs(t, asker, {
		dedupeKey: "cb",
		callback: { url: "https://hooks.example.com/helm" },
	});
	const answer = await client.action(api.delegation.answerForUser, {
		itemId: item.id,
		itemVersion: item.updatedAt,
		choiceIndex: 0,
		reason: "Fits.",
	});
	const result = await owner.mutation(api.answers.reverse, {
		answerId: answer.id,
		itemVersion: await version(t, item.id),
		choiceIndex: 1,
	});
	const deliveries = await t.run((ctx) =>
		ctx.db
			.query("deliveries")
			.filter((q) => q.eq(q.field("itemId"), item.id))
			.collect(),
	);
	expect(deliveries.find((d) => d.answerId === answer.id)).toMatchObject({
		state: "failed",
		lastError: "Cancelled: the answer was reversed.",
	});
	expect(deliveries.find((d) => d.answerId === result.answer?.id)?.state).toBe(
		"pending",
	);
	const sent: string[] = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (_url: string, init: RequestInit) => {
			sent.push(String(init.body));
			return new Response("ok");
		}),
	);
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	expect(sent).toHaveLength(1);
	expect(JSON.parse(sent[0])).toMatchObject({
		answerId: result.answer?.id,
		reverses: answer.id,
	});
});

it("decides later: reopens without re-arming the reversed default rule", async () => {
	const { t, owner } = await fixture();
	await owner.action(api.delegation.save, timerRule(30));
	const { item } = await postAs(t, asker, { dedupeKey: "q", defaultAfter: 30 });
	await runJobs(t, START + 31 * MIN);
	const { answer } = await owner.query(api.items.get, { itemId: item.id });
	if (!answer) throw new Error("no default answer");
	await t.withIdentity(asker).mutation(api.answers.ack, {
		answerId: answer.id,
		outcome: "done",
		result: "Renamed",
	});
	const result = await owner.mutation(api.answers.reverse, {
		answerId: answer.id,
		itemVersion: await version(t, item.id),
		later: true,
	});
	expect(result.answer).toBeNull();
	expect(result.agentActed).toBe(true);
	expect(result.item.status).toBe("open");
	expect(result.item.defaultAnswer).toEqual({
		afterMinutes: 30,
		ignored: "takenOver",
	});
	await runJobs(t, START + 600 * MIN);
	expect((await itemDoc(t, item.id)).status).toBe("open");
	// The stats see a reversal.
	const stored = await t.run((ctx) => ctx.db.get(answer.id));
	expect(stored?.reversedAt).toBeDefined();
	// Answered later as usual: Namens jou points at that answer.
	await owner.mutation(api.items.answer, {
		itemId: item.id,
		itemVersion: await version(t, item.id),
		choiceIndex: 1,
	});
	const [row] = await owner.query(api.answers.listBehalf, {});
	expect(row?.answer.id).toBe(answer.id);
	expect(row?.replacement).toMatchObject({ via: "app", choiceIndex: 1 });
	expect(row?.replacement?.reverses).toBeUndefined();
});

it("never answers by default after the user took over: later, other rules, reopen", async () => {
	const f = await fixture();
	const { t, owner, client } = f;
	await owner.action(api.delegation.save, agentRule);
	await owner.action(api.delegation.save, timerRule(30));
	await owner.action(api.delegation.save, timerRule(60));
	// A delegate answers at 10 minutes; "Later" at 2 hours must not let the
	// 30-minute timer answer at once.
	const { item } = await postAs(t, asker, { dedupeKey: "q", defaultAfter: 30 });
	vi.advanceTimersByTime(10 * MIN);
	const answer = await client.action(api.delegation.answerForUser, {
		itemId: item.id,
		itemVersion: await version(t, item.id),
		choiceIndex: 0,
		reason: "Fits.",
	});
	vi.advanceTimersByTime(110 * MIN);
	await owner.mutation(api.answers.reverse, {
		answerId: answer.id,
		itemVersion: await version(t, item.id),
		later: true,
	});
	await runJobs(t, START + 600 * MIN);
	const after = await itemDoc(t, item.id);
	expect(after.status).toBe("open");
	expect(after.defaultAnswer?.ignored).toBe("takenOver");
	// Nor may the delegate answer it again.
	await expect(
		client.action(api.delegation.answerForUser, {
			itemId: item.id,
			itemVersion: await version(t, item.id),
			choiceIndex: 0,
			reason: "Again.",
		}),
	).rejects.toMatchObject(error("delegateNotAllowed"));

	// The user reopens their own answer: the timer stays off too.
	const own = await postAs(t, asker, { dedupeKey: "own", defaultAfter: 30 });
	await owner.mutation(api.items.answer, {
		itemId: own.item.id,
		itemVersion: own.item.updatedAt,
		choiceIndex: 1,
	});
	vi.advanceTimersByTime(120 * MIN);
	await owner.mutation(api.items.reopen, { itemId: own.item.id });
	await runJobs(t, Date.now() + 120 * MIN);
	expect((await itemDoc(t, own.item.id)).status).toBe("open");
	// An ordinary reopen is no reversal: the delegate may still answer.
	const again = await client.action(api.delegation.answerForUser, {
		itemId: own.item.id,
		itemVersion: await version(t, own.item.id),
		choiceIndex: 0,
		reason: "Fits.",
	});
	expect(again.via).toBe("delegate");
});

it("re-decides a full inbox in pages after a rule change", async () => {
	const { t, owner } = await fixture();
	const ruleId = await owner.action(api.delegation.save, timerRule(30));
	const ids: Id<"items">[] = [];
	for (let i = 0; i < 40; i++)
		ids.push(
			(await postAs(t, asker, { dedupeKey: `p${i}`, defaultAfter: 30 })).item
				.id,
		);
	await owner.mutation(api.delegation.remove, { id: ruleId });
	const states = async () =>
		Promise.all(ids.map(async (id) => (await itemDoc(t, id)).defaultAnswer));
	// The rule change reads no items itself; scheduled pages decide them.
	expect((await states()).filter((d) => d?.ignored === "noRule")).toHaveLength(
		0,
	);
	await sweep(t);
	for (const id of ids)
		expect((await itemDoc(t, id)).defaultAnswer?.ignored).toBe("noRule");
});

it("decides again when a job's rule wait changed behind its back", async () => {
	const { t, owner } = await fixture();
	const ruleId = await owner.action(api.delegation.save, timerRule(30));
	const { item } = await postAs(t, asker, { dedupeKey: "q", defaultAfter: 30 });
	const at = item.defaultAnswer?.at ?? 0;
	// A rule change the sweep did not reach: the old job must not answer.
	await t.run(async (ctx) => {
		const rule = await ctx.db.get(ruleId);
		if (rule?.answerer.type !== "default") throw new Error("no rule");
		await ctx.db.patch(ruleId, {
			answerer: { ...rule.answerer, afterMinutes: 240 },
		});
	});
	vi.advanceTimersByTime(31 * MIN);
	await t.mutation(internal.delegation.answerByDefault, {
		itemId: item.id,
		ruleId,
		at,
	});
	const doc = await itemDoc(t, item.id);
	expect(doc.status).toBe("open");
	expect(doc.defaultAnswer?.at).toBe(doc.createdAt + 240 * MIN);
	await runJobs(t, START + 241 * MIN);
	expect((await itemDoc(t, item.id)).status).toBe("answered");
});

it("lets an attempt that is out finish honestly, without retries, after a reversal", async () => {
	const { t, owner, client } = await fixture();
	await owner.action(api.delegation.save, agentRule);
	const { item } = await postAs(t, asker, {
		dedupeKey: "cb",
		callback: { url: "https://hooks.example.com/helm" },
	});
	const answer = await client.action(api.delegation.answerForUser, {
		itemId: item.id,
		itemVersion: item.updatedAt,
		choiceIndex: 0,
		reason: "Fits.",
	});
	const [delivery] = await t.run((ctx) =>
		ctx.db
			.query("deliveries")
			.withIndex("by_answer", (q) => q.eq("answerId", answer.id))
			.collect(),
	);
	const claimed = await t.mutation(internal.deliveries.claim, {
		deliveryId: delivery._id,
		attempt: 0,
	});
	if (!claimed) throw new Error("not claimed");
	await owner.mutation(api.answers.reverse, {
		answerId: answer.id,
		itemVersion: await version(t, item.id),
		later: true,
	});
	expect((await t.run((ctx) => ctx.db.get(delivery._id)))?.state).toBe(
		"pending",
	);
	await t.mutation(internal.deliveries.record, {
		deliveryId: delivery._id,
		attempt: 0,
		claimId: claimed.claimId,
		ok: false,
		error: "HTTP 503",
	});
	expect(await t.run((ctx) => ctx.db.get(delivery._id))).toMatchObject({
		state: "failed",
		lastError: "Cancelled: the answer was withdrawn. Last attempt: HTTP 503",
	});
	// `list_answers` with state "all" still shows the reversed answer.
	const all = await t
		.withIdentity(asker)
		.query(api.answers.list, { state: "all" });
	expect(all.find((row) => row.answer.id === answer.id)?.answer).toMatchObject({
		reversed: true,
	});
	const waiting = await t.withIdentity(asker).query(api.answers.list, {});
	expect(waiting.find((row) => row.answer.id === answer.id)).toBeUndefined();
});

it("counts a failed-delivery reopen of a delegate answer as reversed", async () => {
	const f = await fixture();
	const { t, owner } = f;
	const { item, answer } = await delegated(f);
	// Without a failed delivery a reopen is only a reopen, and the answer
	// leaves the list of answers on the user's behalf.
	await owner.mutation(api.items.reopen, { itemId: item.id });
	expect((await t.run((ctx) => ctx.db.get(answer.id)))?.reversedAt).toBe(
		undefined,
	);
	const behalf = await owner.query(api.answers.listBehalf, {});
	expect(behalf.find((row) => row.answer.id === answer.id)).toBeUndefined();
	const { client } = f;
	const cb = await postAs(t, asker, {
		dedupeKey: "cb",
		callback: { url: "https://hooks.example.com/helm" },
	});
	const failed = await client.action(api.delegation.answerForUser, {
		itemId: cb.item.id,
		itemVersion: cb.item.updatedAt,
		choiceIndex: 0,
		reason: "Fits.",
	});
	await t.run(async (ctx) => {
		const rows = await ctx.db
			.query("deliveries")
			.withIndex("by_answer", (q) => q.eq("answerId", failed.id))
			.collect();
		for (const row of rows) await ctx.db.patch(row._id, { state: "failed" });
	});
	await owner.mutation(api.items.reopen, { itemId: cb.item.id });
	const stored = await t.run((ctx) => ctx.db.get(failed.id));
	expect(stored).toMatchObject({ supersededAt: expect.any(Number) });
	expect(stored?.reversedAt).toBeDefined();
	const audit = await t.run((ctx) => ctx.db.query("audit").collect());
	expect(audit).toContainEqual(
		expect.objectContaining({ action: "answerReversed", detail: failed.id }),
	);
	// A user's own answer reopened is not a reversal.
	const own = await postAs(t, asker, { dedupeKey: "own" });
	const mine = await owner.mutation(api.items.answer, {
		itemId: own.item.id,
		itemVersion: own.item.updatedAt,
		choiceIndex: 0,
	});
	await owner.mutation(api.items.reopen, { itemId: own.item.id });
	expect(
		(await t.run((ctx) => ctx.db.get(mine.id)))?.reversedAt,
	).toBeUndefined();
});

it("lists answers on the user's behalf for the quiet row and the filter", async () => {
	const f = await fixture();
	const { t, owner, client } = f;
	const { item, answer } = await delegated(f);
	await owner.mutation(api.items.answer, {
		itemId: (await postAs(t, asker, { dedupeKey: "mine" })).item.id,
		itemVersion: await version(
			t,
			(await postAs(t, asker, { dedupeKey: "mine" })).item.id,
		),
		choiceIndex: 0,
	});
	let rows = await owner.query(api.answers.listBehalf, {});
	expect(rows.map((r) => r.answer.id)).toEqual([answer.id]);
	expect(rows[0].replacement).toBeNull();
	await expect(client.query(api.answers.listBehalf, {})).rejects.toMatchObject(
		error("connectedAppRefused"),
	);
	expect(await t.withIdentity(ANNA).query(api.answers.listBehalf, {})).toEqual(
		[],
	);
	const result = await owner.mutation(api.answers.reverse, {
		answerId: answer.id,
		itemVersion: await version(t, item.id),
		choiceIndex: 1,
	});
	rows = await owner.query(api.answers.listBehalf, {});
	expect(rows[0]).toMatchObject({
		answer: { reversed: true },
		replacement: { id: result.answer?.id },
	});
	const filtered = await owner.query(api.items.listAnswered, { behalf: true });
	expect(filtered.map((r) => r.item.id)).toEqual([item.id]);
	expect((await owner.query(api.items.listAnswered, {})).length).toBe(2);
	vi.setSystemTime(answer.at + REVERSE_WINDOW_MS + 1);
	expect(await owner.query(api.answers.listBehalf, {})).toEqual([]);
});

it("needs a recent sign-in to reverse a merge into merging", async () => {
	const { t, owner, client } = await fixture();
	const headSha = "a".repeat(40);
	await owner.action(api.delegation.save, {
		...agentRule,
		match: { sections: ["merge"] as Section[], maxTier: "med" as const },
		sessionToken: await sessionToken({}),
	});
	const { item } = await postAs(t, asker, {
		dedupeKey: "m",
		kind: "merge",
		tier: "low",
		options: [{ label: "Stop" }, { label: "Mergen", merges: true }],
		refs: [
			{
				kind: "pr",
				provider: "github",
				externalId: "AppElent/helm#9",
				headSha,
			},
		],
	});
	const answer = await client.action(api.delegation.answerForUser, {
		itemId: item.id,
		itemVersion: item.updatedAt,
		choiceIndex: 0,
		reason: "CI is red.",
		headSha,
	});
	const args = async () => ({
		answerId: answer.id,
		itemVersion: await version(t, item.id),
		choiceIndex: 1,
		headSha,
	});
	await expect(
		owner.mutation(api.answers.reverse, await args()),
	).rejects.toMatchObject(error("recentSignInRequired"));
	await expect(
		owner.mutation(api.answers.reverse, {
			...(await args()),
			headSha: "b".repeat(40),
		}),
	).rejects.toMatchObject(error("headMoved"));
	const result = await owner.action(api.answers.reverseSignedIn, {
		...(await args()),
		sessionToken: await sessionToken({}),
	});
	expect(result.answer).toMatchObject({
		choiceIndex: 1,
		headSha,
		reverses: answer.id,
	});
});

/** Earlier answers to the item that no longer count, straight in the table. */
async function earlierAnswers(t: T, itemId: Id<"items">, count: number) {
	await t.run(async (ctx) => {
		const item = await ctx.db.get(itemId);
		if (!item) throw new Error("missing item");
		for (let i = 0; i < count; i++)
			await ctx.db.insert("answers", {
				owner: item.owner,
				itemId,
				choice: item.options[0]?.label ?? "",
				choiceIndex: 0,
				via: "app",
				at: START - (i + 1) * MIN,
				supersededAt: START,
				waiting: false,
			});
	});
}

it("reverses an item's tenth answer, given on the user's behalf, but no further", async () => {
	const f = await fixture();
	const { t, owner, client } = f;
	await owner.action(api.delegation.save, agentRule);
	for (const later of [false, true]) {
		const { item } = await postAs(t, asker, { dedupeKey: `ten-${later}` });
		await earlierAnswers(t, item.id, USER_LIMITS.answersPerItem - 1);
		const tenth = await client.action(api.delegation.answerForUser, {
			itemId: item.id,
			itemVersion: await version(t, item.id),
			choiceIndex: 0,
			reason: "Fits.",
		});
		const result = await owner.mutation(api.answers.reverse, {
			answerId: tenth.id,
			itemVersion: await version(t, item.id),
			...(later ? { later: true } : { choiceIndex: 1 }),
		});
		expect(result.item.status).toBe(later ? "open" : "answered");
	}
	// An eleventh answer on the user's behalf cannot be reversed: the cap
	// allows the one reversal past it, never a loop.
	const { item } = await postAs(t, asker, { dedupeKey: "eleven" });
	await earlierAnswers(t, item.id, USER_LIMITS.answersPerItem);
	const eleventh = await client.action(api.delegation.answerForUser, {
		itemId: item.id,
		itemVersion: await version(t, item.id),
		choiceIndex: 0,
		reason: "Fits.",
	});
	await expect(
		owner.mutation(api.answers.reverse, {
			answerId: eleventh.id,
			itemVersion: await version(t, item.id),
			choiceIndex: 1,
		}),
	).rejects.toMatchObject(error("reopenLimit"));
});

it("holds the replacement's delivery until the reversed answer's attempt is back", async () => {
	const { t, owner, client } = await fixture();
	await owner.action(api.delegation.save, agentRule);
	const { item } = await postAs(t, asker, {
		dedupeKey: "order",
		callback: { url: "https://hooks.example.com/helm" },
	});
	const answer = await client.action(api.delegation.answerForUser, {
		itemId: item.id,
		itemVersion: item.updatedAt,
		choiceIndex: 0,
		reason: "Fits.",
	});
	const deliveriesOf = (answerId: Id<"answers">) =>
		t.run((ctx) =>
			ctx.db
				.query("deliveries")
				.withIndex("by_answer", (q) => q.eq("answerId", answerId))
				.collect(),
		);
	const [old] = await deliveriesOf(answer.id);
	const claimed = await t.mutation(internal.deliveries.claim, {
		deliveryId: old._id,
		attempt: 0,
	});
	if (!claimed) throw new Error("not claimed");
	const result = await owner.mutation(api.answers.reverse, {
		answerId: answer.id,
		itemVersion: await version(t, item.id),
		choiceIndex: 1,
	});
	if (!result.answer) throw new Error("no replacement");
	const [replacement] = await deliveriesOf(result.answer.id);
	// The route moved to another connection that reaches the same place: the
	// replacement still waits behind the old attempt.
	await t.run(async (ctx) => {
		const moved = await ctx.db.insert("connections", {
			owner: old.owner,
			kind: "issues",
			provider: "linear",
			auth: "oauth",
			name: "Linear",
			status: "active",
			createdAt: 0,
			updatedAt: 0,
		});
		await ctx.db.patch(replacement._id, {
			connectionId: moved,
			itemCallback: false,
		});
	});
	// The old attempt is still out: the replacement waits behind it.
	expect(
		await t.mutation(internal.deliveries.claim, {
			deliveryId: replacement._id,
			attempt: 0,
		}),
	).toBeNull();
	const waiting = await t.run((ctx) => ctx.db.get(replacement._id));
	expect(waiting).toMatchObject({ state: "pending", attempts: 0 });
	expect(waiting?.nextAttemptAt).toBeGreaterThan(Date.now());
	expect(waiting?.claimId).toBeUndefined();
	await t.mutation(internal.deliveries.record, {
		deliveryId: old._id,
		attempt: 0,
		claimId: claimed.claimId,
		ok: true,
		result: "HTTP 200",
	});
	// Back: the replacement goes now.
	expect(
		await t.mutation(internal.deliveries.claim, {
			deliveryId: replacement._id,
			attempt: 0,
		}),
	).not.toBeNull();
});

/** Copies of an item, answered on the user's behalf, newer than `after`. */
async function behalfCopies(
	t: T,
	source: Id<"items">,
	count: number,
	after: number,
	patch: (i: number) => Partial<Doc<"answers">>,
	itemPatch: Partial<Doc<"items">> = {},
) {
	await t.run(async (ctx) => {
		const item = await ctx.db.get(source);
		if (!item) throw new Error("missing item");
		const { _id, _creationTime, ...fields } = item;
		for (let i = 0; i < count; i++) {
			const at = after + (i + 1) * 1000;
			const itemId = await ctx.db.insert("items", {
				...fields,
				...itemPatch,
				status: "answered",
				updatedAt: at,
			});
			await ctx.db.insert("answers", {
				owner: item.owner,
				itemId,
				choice: item.options[0]?.label ?? "",
				choiceIndex: 0,
				via: "delegate",
				at,
				waiting: false,
				...patch(i),
			});
		}
	});
}

it("fills Namens jou past newer answers that were plainly reopened", async () => {
	const f = await fixture();
	const { t, owner } = f;
	const { item, answer } = await delegated(f);
	// Far more plainly reopened answers than one page, all newer.
	await behalfCopies(t, item.id, 300, answer.at, () => ({
		supersededAt: answer.at + 500_000,
	}));
	const rows = await owner.query(api.answers.listBehalf, {});
	expect(rows.map((row) => row.answer.id)).toEqual([answer.id]);
});

it("fills the Namens jou filter of one section past newer items of others", async () => {
	const f = await fixture();
	const { t, owner } = f;
	const { item, answer } = await delegated(f);
	// Far more than a page of newer answers on the user's behalf, in another
	// section.
	await behalfCopies(t, item.id, 300, answer.at, () => ({}), {
		section: "design",
	});
	const choice = await owner.query(api.items.listAnswered, {
		behalf: true,
		section: "choice",
	});
	expect(choice.map((row) => row.item.id)).toEqual([item.id]);
	const all = await owner.query(api.items.listAnswered, { behalf: true });
	expect(all).toHaveLength(50);
	// Beantwoord itself finds it past the newer rows too.
	const answered = await owner.query(api.items.listAnswered, {
		section: "choice",
	});
	expect(answered.map((row) => row.item.id)).toContain(item.id);
	// Its page is never larger than 50.
	expect(
		await owner.query(api.items.listAnswered, { limit: 100 }),
	).toHaveLength(50);
});

it("holds a later answer behind a withdrawn answer's attempt: after later, and after reopening the replacement", async () => {
	const { t, owner, client } = await fixture();
	await owner.action(api.delegation.save, agentRule);
	const deliveriesOf = (answerId: Id<"answers">) =>
		t.run((ctx) =>
			ctx.db
				.query("deliveries")
				.withIndex("by_answer", (q) => q.eq("answerId", answerId))
				.collect(),
		);
	for (const path of ["later", "reopen"] as const) {
		const { item } = await postAs(t, asker, {
			dedupeKey: `seq-${path}`,
			callback: { url: "https://hooks.example.com/helm" },
		});
		const answer = await client.action(api.delegation.answerForUser, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
			reason: "Fits.",
		});
		const [old] = await deliveriesOf(answer.id);
		const claimed = await t.mutation(internal.deliveries.claim, {
			deliveryId: old._id,
			attempt: 0,
		});
		if (!claimed) throw new Error("not claimed");
		if (path === "later") {
			await owner.mutation(api.answers.reverse, {
				answerId: answer.id,
				itemVersion: await version(t, item.id),
				later: true,
			});
		} else {
			await owner.mutation(api.answers.reverse, {
				answerId: answer.id,
				itemVersion: await version(t, item.id),
				choiceIndex: 1,
			});
			await owner.mutation(api.items.reopen, { itemId: item.id });
		}
		// The user's next answer carries no `reverses`.
		const next = await owner.mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: await version(t, item.id),
			choiceIndex: 0,
		});
		expect(next.reverses).toBeUndefined();
		const [pending] = await deliveriesOf(next.id);
		expect(
			await t.mutation(internal.deliveries.claim, {
				deliveryId: pending._id,
				attempt: 0,
			}),
		).toBeNull();
		await t.mutation(internal.deliveries.record, {
			deliveryId: old._id,
			attempt: 0,
			claimId: claimed.claimId,
			ok: true,
			result: "HTTP 200",
		});
		expect(
			await t.mutation(internal.deliveries.claim, {
				deliveryId: pending._id,
				attempt: 0,
			}),
		).not.toBeNull();
	}
});
