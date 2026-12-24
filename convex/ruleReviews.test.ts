import type { Section, Tier } from "@helm/core/model";
import type { RuleStats } from "@helm/core/rule-review";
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
import type { Id } from "./_generated/dataModel";

const asker = agent("helm:write");
const delegate = agent("helm:write", ERIC.subject, "client_delegate");
const error = (code: string) => ({ data: { code } });
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
/** Monday 21 Dec 2026, 07:00 UTC: when the cron runs (08:00 in Amsterdam). */
const MONDAY = new Date("2026-12-21T07:00:00Z").getTime();
/** Monday 00:00 in Amsterdam: the start of the current owner-local week. */
const WEEK_START = new Date("2026-12-20T23:00:00Z").getTime();
/** The last completed week starts here. */
const LAST_WEEK = WEEK_START - WEEK;

beforeEach(() => {
	vi.useFakeTimers({ now: MONDAY });
	setupEnv();
	stubClerkJwks();
});
afterEach(() => {
	clearEnv();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

type RuleShape = {
	sections?: Section[];
	maxTier?: Tier;
	apps?: string[];
	type?: "agent" | "default";
	createdAt?: number;
	allowHighMerge?: boolean;
};

async function fixture() {
	const t = setup();
	const owner = t.withIdentity(ERIC);
	// The delegate posted once, so it can be picked in a rule.
	await postAs(t, delegate, { dedupeKey: "seen", agent: "Studio" });
	return { t, owner };
}

/** Inserts a rule straight away, created long ago unless told otherwise. */
async function rule(t: T, shape: RuleShape = {}, owner = ERIC.subject) {
	const createdAt = shape.createdAt ?? MONDAY - 10 * WEEK;
	return t.run((ctx) =>
		ctx.db.insert("delegationRules", {
			owner,
			name: `Rule ${Math.random()}`,
			answerer:
				shape.type === "default"
					? { type: "default", afterMinutes: 60 }
					: { type: "agent", clientId: delegate.client_id, name: "Studio" },
			match: {
				sections: shape.sections ?? ["choice"],
				maxTier: shape.maxTier ?? "low",
				...(shape.apps ? { apps: shape.apps } : {}),
			},
			allowHighMerge: shape.allowHighMerge ?? false,
			enabled: true,
			createdAt,
			updatedAt: createdAt,
		}),
	);
}

type Seed = { at: number; reversed?: boolean; app?: string; section?: Section };

/** Answers given under the rule at the given times, each on its own item. */
async function seed(
	t: T,
	ruleId: Id<"delegationRules">,
	answers: Seed[],
	owner = ERIC.subject,
) {
	await t.run(async (ctx) => {
		for (const [i, a] of answers.entries()) {
			const itemId = await ctx.db.insert("items", {
				owner,
				origin: { type: "mcp", clientId: asker.client_id },
				section: a.section ?? "choice",
				kind: "choice",
				title: `Item ${i}`,
				appKey: a.app,
				options: [{ label: "A" }, { label: "B" }],
				links: [],
				refs: [],
				blocksWork: false,
				dedupeKey: `seed-${ruleId}-${i}`,
				postHash: "x",
				status: "answered",
				createdAt: a.at,
				updatedAt: a.at,
			});
			await ctx.db.insert("answers", {
				owner,
				itemId,
				choice: "A",
				choiceIndex: 0,
				via: "delegate",
				ruleId,
				delegate: { clientId: delegate.client_id, name: "Studio" },
				reversedAt: a.reversed ? a.at + HOUR : undefined,
				supersededAt: a.reversed ? a.at + HOUR : undefined,
				at: a.at,
				waiting: false,
			});
		}
	});
}

/** `n` answers spread over a week starting at `start`. */
function spread(start: number, n: number, extra: Partial<Seed> = {}): Seed[] {
	return Array.from({ length: n }, (_, i) => ({
		at: start + DAY + i * HOUR,
		...extra,
	}));
}

/** Four quiet weeks before the last one. */
function quietMonth(lastWeekAnswers: number): Seed[] {
	return [
		...spread(LAST_WEEK - 3 * WEEK, 1),
		...spread(LAST_WEEK - 2 * WEEK, 1),
		...spread(LAST_WEEK - WEEK, 1),
		...spread(LAST_WEEK, lastWeekAnswers),
	];
}

/** The rules as the settings show them: each with its own stats query. */
async function listedWithStats(owner: ReturnType<T["withIdentity"]>) {
	const rules = await owner.query(api.delegation.list, {});
	return Promise.all(
		rules.map(async (r) => ({
			...r,
			stats: (await owner.query(api.delegation.stats, {
				id: r._id,
			})) as RuleStats,
		})),
	);
}

async function runCron(t: T) {
	await t.mutation(internal.ruleReviews.sweep, {});
	for (let i = 0; i < 3; i++) {
		vi.advanceTimersByTime(1);
		await t.finishInProgressScheduledFunctions();
	}
}

async function reviews(t: T) {
	return t.run(async (ctx) => {
		const rows = await ctx.db.query("ruleReviews").collect();
		return Promise.all(
			rows.map(async (row) => ({ row, item: await ctx.db.get(row.itemId) })),
		);
	});
}

it("counts answers and reversals per owner-local week and keeps an off rule's stats", async () => {
	const { t, owner } = await fixture();
	const id = await rule(t);
	await seed(t, id, [
		// Sunday 23:30 in Amsterdam: still last week.
		{ at: WEEK_START - 30 * 60_000, reversed: true },
		// Monday 00:10 in Amsterdam: this week.
		{ at: WEEK_START + 10 * 60_000 },
		{ at: WEEK_START + HOUR, reversed: true },
		// Five weeks ago: outside the four weeks.
		{ at: WEEK_START - 5 * WEEK },
	]);
	const [listed] = await listedWithStats(owner);
	expect(listed?.stats.weeks.map((w) => w.label)).toEqual([
		"2026-W49",
		"2026-W50",
		"2026-W51",
		"2026-W52",
	]);
	expect(listed?.stats.weeks.at(-1)).toMatchObject({
		answered: 2,
		reversed: 1,
	});
	expect(listed?.stats.weeks.at(-2)).toMatchObject({
		answered: 1,
		reversed: 1,
	});
	expect(listed?.stats).toMatchObject({
		answered: 3,
		reversed: 2,
		capped: false,
	});
	// An off rule matches nothing but keeps its history.
	await t.run((ctx) =>
		ctx.db.patch(id, { enabled: false, disabledAt: MONDAY }),
	);
	const [off] = await listedWithStats(owner);
	expect(off?.stats).toMatchObject({ answered: 3, reversed: 2 });
});

it("counts weeks in the owner's own time zone", async () => {
	const { t, owner } = await fixture();
	await t.run(async (ctx) => {
		const profile = await ctx.db
			.query("profiles")
			.withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", ERIC.subject))
			.unique();
		if (profile)
			await ctx.db.patch(profile._id, { timezone: "America/Los_Angeles" });
		else
			await ctx.db.insert("profiles", {
				clerkUserId: ERIC.subject,
				locale: "nl",
				timezone: "America/Los_Angeles",
				createdAt: MONDAY,
			});
	});
	const id = await rule(t);
	// Sunday 20 Dec 22:00 in Los Angeles: Monday 06:00 UTC, but last week there.
	await seed(t, id, [{ at: new Date("2026-12-21T06:00:00Z").getTime() }]);
	const [listed] = await listedWithStats(owner);
	// At Monday 07:00 UTC it is still Sunday in Los Angeles: week 51.
	expect(listed?.stats.weeks.at(-1)).toMatchObject({
		label: "2026-W51",
		answered: 1,
	});
});

it("caps the count at 1000 and reports it", async () => {
	const { t, owner } = await fixture();
	const id = await rule(t);
	await seed(
		t,
		id,
		Array.from({ length: 1001 }, (_, i) => ({ at: WEEK_START + i * 1000 })),
	);
	const [listed] = await listedWithStats(owner);
	expect(listed?.stats).toMatchObject({ answered: 1000, capped: true });
	// The cut runs through this week: every week up to it is a floor.
	expect(listed?.stats.weeks.map((w) => w.partial ?? false)).toEqual([
		true,
		true,
		true,
		true,
	]);
});

it("shows a delegate answer the user reversed as 1 of 1, with their own answer", async () => {
	const { t, owner } = await fixture();
	await owner.action(api.delegation.save, {
		name: "Design",
		answerer: {
			type: "agent",
			clientId: delegate.client_id,
			name: "Studio",
		},
		match: { sections: ["design"], maxTier: "high" },
		allowHighMerge: false,
	});
	const { item } = await postAs(t, asker, {
		dedupeKey: "design",
		kind: "design",
	});
	const answer = await t
		.withIdentity(delegate)
		.action(api.delegation.answerForUser, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
			reason: "Fits the brief.",
		});
	const doc = await t.run((ctx) => ctx.db.get(item.id));
	await owner.mutation(api.answers.reverse, {
		answerId: answer.id,
		itemVersion: doc?.updatedAt ?? 0,
		choiceIndex: 1,
	});
	const [listed] = await listedWithStats(owner);
	expect(listed?.stats.weeks.at(-1)).toMatchObject({
		answered: 1,
		reversed: 1,
	});
	const recent = await owner.query(api.delegation.recentAnswers, {
		id: listed?._id as Id<"delegationRules">,
	});
	expect(recent).toEqual([
		expect.objectContaining({
			id: answer.id,
			reversed: true,
			replacement: "Rudder",
			choice: "Helm",
		}),
	]);
	await expect(
		t
			.withIdentity(ANNA)
			.query(api.delegation.recentAnswers, { id: listed?._id as never }),
	).resolves.toEqual([]);
});

it("posts a widening once per rule and week, frozen, from Helm, and a retry adds nothing", async () => {
	const { t } = await fixture();
	const id = await rule(t, { maxTier: "low" });
	await seed(t, id, quietMonth(5));
	await runCron(t);
	await runCron(t);
	await t.mutation(internal.ruleReviews.postOne, { ruleId: id });
	const all = await reviews(t);
	expect(all).toHaveLength(1);
	const [{ row, item }] = all as [(typeof all)[number]];
	expect(row).toMatchObject({
		week: "2026-W51",
		stats: { answered: 5, reversed: 0, quietWeeks: 4 },
		proposal: { op: "widen", match: { maxTier: "med" } },
		before: { maxTier: "low" },
		state: "open",
	});
	expect(item).toMatchObject({
		origin: { type: "helm" },
		kind: "ruleReview",
		section: "choice",
		status: "open",
		recommended: 0,
		dedupeKey: `helm:ruleReview:${id}:2026-W51`,
	});
	expect(item?.title).toMatch(/^Weekvoorstel: /);
	expect(item?.options.map((o) => o.label)).toEqual([
		"Verruim: tot risico middel",
		"Houden",
		"Uitzetten",
	]);
});

it("skips quiet, young, inactive, neutral and disabled rules", async () => {
	const { t } = await fixture();
	// Four answers last week: one short of a widening.
	await seed(t, await rule(t), quietMonth(4));
	// Created three weeks ago: not four quiet weeks yet.
	await seed(
		t,
		await rule(t, { createdAt: LAST_WEEK - 2 * WEEK }),
		quietMonth(8),
	);
	// One reversal of three: below two.
	await seed(t, await rule(t, { maxTier: "high" }), [
		...spread(LAST_WEEK, 2),
		{ at: LAST_WEEK + DAY, reversed: true },
	]);
	// Two of eleven: below 20 %.
	await seed(t, await rule(t, { maxTier: "high" }), [
		...spread(LAST_WEEK, 9),
		...spread(LAST_WEEK, 2, { reversed: true }),
	]);
	// No answers last week.
	await seed(t, await rule(t), spread(LAST_WEEK - WEEK, 6));
	// Off.
	const off = await rule(t);
	await seed(t, off, quietMonth(9));
	await t.run((ctx) => ctx.db.patch(off, { enabled: false }));
	// A default rule at its widest: merge is never added.
	await seed(
		t,
		await rule(t, {
			type: "default",
			maxTier: "high",
			sections: ["choice", "feedback", "test"],
		}),
		quietMonth(7),
	);
	await runCron(t);
	expect(await reviews(t)).toEqual([]);
});

it("narrows by the shared app, by tier, and proposes turning off at low", async () => {
	const { t } = await fixture();
	const byApp = await rule(t, { maxTier: "high", apps: ["foundry", "gather"] });
	await seed(t, byApp, [
		...spread(LAST_WEEK, 3, { app: "gather" }),
		...spread(LAST_WEEK, 3, { app: "foundry", reversed: true }),
	]);
	const byTier = await rule(t, { maxTier: "med" });
	await seed(t, byTier, [
		...spread(LAST_WEEK, 8),
		{ at: LAST_WEEK + DAY, reversed: true, app: "a" },
		{ at: LAST_WEEK + DAY, reversed: true, app: "b" },
	]);
	const atLow = await rule(t, { maxTier: "low" });
	await seed(t, atLow, spread(LAST_WEEK, 2, { reversed: true }));
	await runCron(t);
	const all = await reviews(t);
	const of = (id: Id<"delegationRules">) =>
		all.find(({ row }) => row.ruleId === id);
	expect(of(byApp)?.row.proposal).toMatchObject({
		op: "narrow",
		match: { apps: ["gather"] },
		reason: { by: "app", name: "foundry", count: 3 },
	});
	expect(of(byApp)?.item?.options[0]?.label).toBe("Inperk: alleen gather");
	expect(of(byTier)?.row.proposal).toMatchObject({
		op: "narrow",
		match: { maxTier: "low" },
		reason: { by: "tier" },
	});
	expect(of(atLow)?.row.proposal).toEqual({
		op: "disable",
		reason: { count: 2 },
	});
	expect(of(atLow)?.item).toMatchObject({ recommended: 1 });
	expect(of(atLow)?.item?.options.map((o) => o.label)).toEqual([
		"Houden",
		"Uitzetten",
	]);
});

async function posted(t: T, shape: RuleShape = {}, answers = quietMonth(6)) {
	const id = await rule(t, shape);
	await seed(t, id, answers);
	await runCron(t);
	const found = (await reviews(t)).find(({ row }) => row.ruleId === id);
	if (!found?.item) throw new Error("no suggestion");
	return { ruleId: id, item: found.item };
}

it("applies, keeps or turns off, and records the decision", async () => {
	const { t, owner } = await fixture();
	const apply = await posted(t, { maxTier: "low" });
	const keep = await posted(t, { maxTier: "low" });
	const off = await posted(t, { maxTier: "low" });
	const decide = (
		p: Awaited<ReturnType<typeof posted>>,
		decision: "apply" | "keep" | "disable",
	) =>
		owner.action(api.ruleReviews.decide, {
			itemId: p.item._id,
			itemVersion: p.item.updatedAt,
			decision,
		});
	expect((await decide(apply, "apply")).choiceIndex).toBe(0);
	expect((await decide(keep, "keep")).choiceIndex).toBe(1);
	expect((await decide(off, "disable")).choiceIndex).toBe(2);
	const rules = await t.run((ctx) =>
		Promise.all([apply, keep, off].map((p) => ctx.db.get(p.ruleId))),
	);
	expect(rules.map((r) => [r?.match.maxTier, r?.enabled])).toEqual([
		["med", true],
		["low", true],
		["low", false],
	]);
	const card = await owner.query(api.ruleReviews.forItem, {
		itemId: apply.item._id,
	});
	expect(card).toMatchObject({ state: "applied", stale: false });
	const states = (await reviews(t)).map(({ row, item }) => [
		row.state,
		item?.status,
	]);
	expect(states).toEqual(
		expect.arrayContaining([
			["applied", "answered"],
			["kept", "answered"],
			["disabled", "answered"],
		]),
	);
	await expect(decide(keep, "keep")).rejects.toMatchObject(error("itemClosed"));
});

it("turns applying off once the rule changed, while keep and turn off still work", async () => {
	const { t, owner } = await fixture();
	const p = await posted(t, { maxTier: "low" });
	await t.run((ctx) => ctx.db.patch(p.ruleId, { updatedAt: MONDAY + 1 }));
	expect(
		await owner.query(api.ruleReviews.forItem, { itemId: p.item._id }),
	).toMatchObject({ stale: true, ruleUpdatedAt: MONDAY + 1 });
	const args = { itemId: p.item._id, itemVersion: p.item.updatedAt };
	await expect(
		owner.action(api.ruleReviews.decide, { ...args, decision: "apply" }),
	).rejects.toMatchObject(error("ruleReviewStale"));
	await owner.action(api.ruleReviews.decide, { ...args, decision: "keep" });
	expect((await t.run((ctx) => ctx.db.get(p.ruleId)))?.match.maxTier).toBe(
		"low",
	);
});

it("lets only the owner answer, in the Helm app", async () => {
	const { t, owner } = await fixture();
	const p = await posted(t, { maxTier: "low" });
	const args = {
		itemId: p.item._id,
		itemVersion: p.item.updatedAt,
		decision: "apply" as const,
	};
	await expect(
		t.withIdentity(ANNA).action(api.ruleReviews.decide, args),
	).rejects.toMatchObject(error("notFound"));
	await expect(
		t.withIdentity(ANNA).query(api.ruleReviews.forItem, { itemId: p.item._id }),
	).rejects.toMatchObject(error("notFound"));
	for (const client of [asker, delegate]) {
		await expect(
			t.withIdentity(client).action(api.ruleReviews.decide, args),
		).rejects.toMatchObject(error("connectedAppRefused"));
		await expect(
			t.withIdentity(client).mutation(api.items.answer, {
				itemId: p.item._id,
				itemVersion: p.item.updatedAt,
				choiceIndex: 0,
			}),
		).rejects.toMatchObject(error("openInHelm"));
	}
	// The app's own answer path refuses it too: only `decide` applies a change.
	await expect(
		owner.mutation(api.items.answer, {
			itemId: p.item._id,
			itemVersion: p.item.updatedAt,
			choiceIndex: 1,
		}),
	).rejects.toMatchObject(error("openInHelm"));
	// A delegate never matches a rule review.
	await expect(
		t.withIdentity(delegate).action(api.delegation.answerForUser, {
			itemId: p.item._id,
			itemVersion: p.item.updatedAt,
			choiceIndex: 1,
			reason: "Keep it.",
		}),
	).rejects.toMatchObject(error("delegateNotAllowed"));
});

it("asks a recent sign-in before a widening adds Mergen, and never grants high merges", async () => {
	const { t, owner } = await fixture();
	const p = await posted(t, {
		maxTier: "high",
		sections: ["choice", "feedback", "test"],
	});
	const args = {
		itemId: p.item._id,
		itemVersion: p.item.updatedAt,
		decision: "apply" as const,
	};
	expect(p.item.options[0]?.label).toBe("Verruim: ook Mergen");
	await expect(
		owner.action(api.ruleReviews.decide, args),
	).rejects.toMatchObject(error("recentSignInRequired"));
	await owner.action(api.ruleReviews.decide, {
		...args,
		sessionToken: await sessionToken({}),
	});
	const stored = await t.run((ctx) => ctx.db.get(p.ruleId));
	expect(stored?.match.sections).toEqual([
		"choice",
		"feedback",
		"test",
		"merge",
	]);
	expect(stored?.allowHighMerge).toBe(false);
});

it("closes a deleted rule's open suggestion as obsolete", async () => {
	const { t, owner } = await fixture();
	const p = await posted(t, { maxTier: "low" });
	await owner.mutation(api.delegation.remove, { id: p.ruleId });
	const [{ row, item }] = (await reviews(t)) as [
		Awaited<ReturnType<typeof reviews>>[number],
	];
	expect(row.state).toBe("obsolete");
	expect(item).toMatchObject({
		status: "resolved",
		outcome: { type: "obsolete" },
	});
	expect(
		await owner.query(api.ruleReviews.forItem, { itemId: p.item._id }),
	).toMatchObject({ rule: null, state: "obsolete", stale: false });
	// The rule's open detail reads nothing instead of throwing.
	expect(await owner.query(api.delegation.stats, { id: p.ruleId })).toBeNull();
	expect(
		await owner.query(api.delegation.recentAnswers, { id: p.ruleId }),
	).toEqual([]);
});

it("closes the suggestion's row when the owner resolves its item", async () => {
	const { t, owner } = await fixture();
	const p = await posted(t, { maxTier: "low" });
	await owner.mutation(api.items.resolve, {
		itemId: p.item._id,
		outcome: "obsolete",
	});
	const [{ row }] = (await reviews(t)) as [
		Awaited<ReturnType<typeof reviews>>[number],
	];
	expect(row.state).toBe("obsolete");
});

async function inZone(t: T, timezone: string) {
	await t.run(async (ctx) => {
		const profile = await ctx.db
			.query("profiles")
			.withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", ERIC.subject))
			.unique();
		if (profile) await ctx.db.patch(profile._id, { timezone });
		else
			await ctx.db.insert("profiles", {
				clerkUserId: ERIC.subject,
				locale: "nl",
				timezone,
				createdAt: MONDAY,
			});
	});
}

it("reviews every Los Angeles week across the spring DST change", async () => {
	const { t } = await fixture();
	await inZone(t, "America/Los_Angeles");
	const at = (iso: string) => new Date(iso).getTime();
	const id = await rule(t);
	await seed(t, id, [
		{ at: at("2027-02-10T18:00:00Z") },
		{ at: at("2027-02-17T18:00:00Z") },
		{ at: at("2027-02-24T18:00:00Z") },
		...spread(at("2027-03-02T08:00:00Z"), 6),
		...spread(at("2027-03-09T08:00:00Z"), 6),
	]);
	// Monday 8 March 07:00 UTC is still Sunday 23:00 in Los Angeles: the
	// week of 1 March is posted once its Sunday ends, not skipped.
	vi.setSystemTime(at("2027-03-08T07:00:00Z"));
	await runCron(t);
	expect(await reviews(t)).toHaveLength(0);
	// No second sweep: the deferred job itself posts at Monday 00:00 there.
	for (let i = 0; i < 3; i++) {
		vi.advanceTimersByTime(HOUR);
		await t.finishInProgressScheduledFunctions();
	}
	expect((await reviews(t)).map(({ row }) => row.week)).toEqual(["2027-W09"]);
	// After the clocks moved on 14 March, Monday 07:00 UTC is Monday 00:00.
	vi.setSystemTime(at("2027-03-15T07:00:00Z"));
	await runCron(t);
	expect((await reviews(t)).map(({ row }) => row.week).sort()).toEqual([
		"2027-W09",
		"2027-W10",
	]);
});

it("does not widen past a reversal among more answers than the cap", async () => {
	const { t, owner } = await fixture();
	const id = await rule(t, { maxTier: "low" });
	await seed(t, id, [
		...spread(LAST_WEEK - 3 * WEEK, 1),
		{ at: LAST_WEEK - 2 * WEEK + DAY, reversed: true },
		...spread(LAST_WEEK - WEEK, 1),
		...Array.from({ length: 1001 }, (_, i) => ({
			at: LAST_WEEK + DAY + i * 1000,
		})),
	]);
	await runCron(t);
	expect(await reviews(t)).toHaveLength(0);
	// The settings count it too, also with the answers capped.
	const [listed] = await listedWithStats(owner);
	expect(listed?.stats).toMatchObject({ capped: true, reversed: 1 });
});

it("does not narrow on a share it could not count", async () => {
	const { t } = await fixture();
	const id = await rule(t, { maxTier: "med" });
	// More answers than the cap and more reversals than their cap, last week.
	await seed(
		t,
		id,
		Array.from({ length: 1001 }, (_, i) => ({
			at: LAST_WEEK + DAY + i * 1000,
			reversed: i < 250,
		})),
	);
	await runCron(t);
	expect(await reviews(t)).toHaveLength(0);
});

it("counts a reversal behind older answers reversed inside the window", async () => {
	const { t } = await fixture();
	const id = await rule(t, { maxTier: "low" });
	const windowStart = LAST_WEEK - 3 * WEEK;
	await seed(t, id, [
		// Answered just before the window, reversed in it: more than the reversal cap.
		...Array.from({ length: 201 }, () => ({
			at: windowStart - HOUR,
			reversed: true,
		})),
		...spread(LAST_WEEK - 3 * WEEK, 1),
		...spread(LAST_WEEK - 2 * WEEK, 1),
		...spread(LAST_WEEK - WEEK, 1),
		...spread(LAST_WEEK, 4),
		{ at: LAST_WEEK + 6 * DAY, reversed: true },
	]);
	await runCron(t);
	expect(await reviews(t)).toEqual([]);
});

it("treats answers tied at the cap's cutoff as not all counted", async () => {
	const { t } = await fixture();
	const id = await rule(t, { maxTier: "med" });
	await seed(t, id, [
		// Two answers at the week's first instant, split by the cutoff.
		{ at: LAST_WEEK },
		{ at: LAST_WEEK },
		...Array.from({ length: 999 }, (_, i) => ({
			at: LAST_WEEK + DAY + i * 1000,
			reversed: i < 200,
		})),
	]);
	await runCron(t);
	expect(await reviews(t)).toEqual([]);
});

it("finds the shared app across more than fifty reversals", async () => {
	const { t } = await fixture();
	const id = await rule(t, { maxTier: "low", apps: ["foundry", "gather"] });
	await seed(t, id, [
		...spread(LAST_WEEK, 60, { app: "foundry", reversed: true }),
		...spread(LAST_WEEK, 40, { app: "gather" }),
	]);
	await runCron(t);
	const [review] = await reviews(t);
	expect(review?.row.proposal).toMatchObject({
		op: "narrow",
		match: { apps: ["gather"] },
		reason: { by: "app", name: "foundry", count: 60 },
	});
});

it("gives another owner's rule no stats", async () => {
	const { t } = await fixture();
	const id = await rule(t, { maxTier: "low" });
	await seed(t, id, quietMonth(6));
	expect(
		await t.withIdentity(ANNA).query(api.delegation.stats, { id }),
	).toBeNull();
});

it("narrows on a week read in full, past the reversal cap of older weeks", async () => {
	const { t } = await fixture();
	const id = await rule(t, { maxTier: "med" });
	await seed(t, id, [
		// Earlier weeks: more answers than the cap, more reversals than theirs.
		...Array.from({ length: 1001 }, (_, i) => ({
			at: LAST_WEEK - 3 * WEEK + DAY + i * 1000,
			reversed: i < 201,
		})),
		...spread(LAST_WEEK, 3),
		{ at: LAST_WEEK + 5 * DAY, reversed: true, app: "a" },
		{ at: LAST_WEEK + 5 * DAY, reversed: true, app: "b" },
	]);
	await runCron(t);
	const [review] = await reviews(t);
	expect(review?.row.proposal).toMatchObject({
		op: "narrow",
		match: { maxTier: "low" },
	});
});
