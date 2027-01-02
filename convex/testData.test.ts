import { SECTIONS } from "@helm/core/model";
import { TEST_DATA_ITEMS } from "@helm/core/test-data";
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
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
	isTestDataEmail,
	parseTestDataEmails,
	testDataAllowed,
} from "./lib/auth";

/** Eric signed in to the Helm app with a verified email on the list. */
const TESTER = { ...ERIC, email: "Eric@Example.com", emailVerified: true };
/** Anna, also on the list. */
const SECOND = { ...ANNA, email: "anna@example.com", emailVerified: true };
/** Someone signed in whose email is not on the list. */
const OFF_LIST = { ...ANNA, email: "other@example.com", emailVerified: true };
/** Eric's agent, with every Helm scope. */
const WRITE = agent("helm:read helm:write");
const LIST = " eric@example.com , ANNA@example.com ,";

beforeEach(() => {
	setupEnv();
	process.env.TEST_DATA_EMAILS = LIST;
});
afterEach(() => {
	clearEnv();
	delete process.env.TEST_DATA_EMAILS;
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

async function testItems(t: T, owner = "user_eric") {
	return await t.run((ctx) =>
		ctx.db
			.query("items")
			.withIndex("by_owner_isTestData", (q) =>
				q.eq("owner", owner).eq("isTestData", true),
			)
			.collect(),
	);
}

async function table<
	N extends "answers" | "notes" | "deliveries" | "audit" | "openPosts",
>(t: T, name: N) {
	return await t.run((ctx) => ctx.db.query(name).collect());
}

function identity(fields: Record<string, unknown>) {
	return { auth: { getUserIdentity: async () => fields as never } } as never;
}

describe("the test-data gate", () => {
	it("parses the list: trimmed, lowercase, blanks dropped", () => {
		expect(parseTestDataEmails(LIST)).toEqual([
			"eric@example.com",
			"anna@example.com",
		]);
		expect(parseTestDataEmails(undefined)).toEqual([]);
		expect(parseTestDataEmails("")).toEqual([]);
		expect(parseTestDataEmails(",")).toEqual([]);
	});

	it("matches a listed email whatever its case or whitespace, and nothing else", () => {
		expect(isTestDataEmail("eric@example.com", LIST)).toBe(true);
		expect(isTestDataEmail("  ERIC@Example.COM ", LIST)).toBe(true);
		expect(isTestDataEmail("other@example.com", LIST)).toBe(false);
		expect(isTestDataEmail(undefined, LIST)).toBe(false);
		expect(isTestDataEmail(" ", LIST)).toBe(false);
		expect(isTestDataEmail("eric@example.com", undefined)).toBe(false);
		expect(isTestDataEmail("eric@example.com", "")).toBe(false);
		expect(isTestDataEmail("eric@example.com", ",")).toBe(false);
	});

	it("needs a verified email from the Helm app itself", async () => {
		const base = { subject: "user_eric", email: "eric@example.com" };
		expect(
			await testDataAllowed(identity({ ...base, emailVerified: true }), LIST),
		).toBe(true);
		expect(await testDataAllowed(identity(base), LIST)).toBe(false);
		expect(
			await testDataAllowed(identity({ ...base, emailVerified: false }), LIST),
		).toBe(false);
		expect(
			await testDataAllowed(
				identity({ subject: "user_eric", emailVerified: true }),
				LIST,
			),
		).toBe(false);
		expect(
			await testDataAllowed(
				identity({
					...base,
					emailVerified: true,
					client_id: "client_t3",
					scope: "helm:read helm:write",
				}),
				LIST,
			),
		).toBe(false);
		expect(
			await testDataAllowed(
				{ auth: { getUserIdentity: async () => null } } as never,
				LIST,
			),
		).toBe(false);
		expect(
			await testDataAllowed(identity({ ...base, emailVerified: true }), ","),
		).toBe(false);
	});
});

describe("testData functions", () => {
	it("says available only to a listed account", async () => {
		const t = setup();
		expect(await t.query(api.testData.availability, {})).toEqual({
			available: false,
		});
		expect(
			await t.withIdentity(OFF_LIST).query(api.testData.availability, {}),
		).toEqual({ available: false });
		expect(
			await t.withIdentity(ERIC).query(api.testData.availability, {}),
		).toEqual({ available: false });
		expect(
			await t.withIdentity(TESTER).query(api.testData.availability, {}),
		).toEqual({ available: true });
		// Revoked with ",": off again.
		process.env.TEST_DATA_EMAILS = ",";
		expect(
			await t.withIdentity(TESTER).query(api.testData.availability, {}),
		).toEqual({ available: false });
	});

	it("refuses load and clear off the list and to connected apps", async () => {
		const t = setup();
		const off = t.withIdentity(OFF_LIST);
		await expect(off.mutation(api.testData.load, {})).rejects.toThrow(
			/testDataUnavailable/,
		);
		await expect(off.mutation(api.testData.clear, {})).rejects.toThrow(
			/testDataUnavailable/,
		);
		const connected = t.withIdentity({
			...WRITE,
			email: "eric@example.com",
			emailVerified: true,
		});
		await expect(connected.mutation(api.testData.load, {})).rejects.toThrow(
			/connectedAppRefused/,
		);
		await expect(t.mutation(api.testData.load, {})).rejects.toThrow(
			/signInRequired/,
		);
		expect(await testItems(t)).toEqual([]);
		expect(await testItems(t, "user_anna")).toEqual([]);
	});

	it("loads labelled items with answers and notes, and twice leaves one set", async () => {
		const t = setup();
		const tester = t.withIdentity(TESTER);
		expect(await tester.mutation(api.testData.load, {})).toEqual({
			items: TEST_DATA_ITEMS.length,
		});
		await tester.mutation(api.testData.load, {});
		const items = await testItems(t);
		expect(items).toHaveLength(TEST_DATA_ITEMS.length);
		for (const item of items) {
			expect(item.title).toMatch(/^\[Test\] /);
			expect(item.app).toBe("Testdata");
			expect(item.callback).toBeUndefined();
			expect(item.refs).toEqual([]);
		}
		const answered = TEST_DATA_ITEMS.filter((f) => f.answer).length;
		const notes = TEST_DATA_ITEMS.flatMap((f) => f.notes ?? []).length;
		expect(await table(t, "answers")).toHaveLength(answered);
		expect(await table(t, "notes")).toHaveLength(notes);
		for (const row of [
			...(await table(t, "answers")),
			...(await table(t, "notes")),
		])
			expect(row.waiting).toBe(false);
		// Outside the account's open-item limit.
		expect(await table(t, "openPosts")).toEqual([]);
		// The inbox shows them.
		const open = await tester.query(api.items.listOpen, {});
		expect(open.filter((i) => i.title.startsWith("[Test]"))).toHaveLength(
			TEST_DATA_ITEMS.length - answered,
		);
	});

	it("clears only the caller's test items with what the user added, never real items or another account's test data", async () => {
		const t = setup();
		const tester = t.withIdentity(TESTER);
		const { item: real } = await postAs(t, WRITE);
		await tester.mutation(api.notes.add, { itemId: real.id, text: "Echt" });
		await tester.mutation(api.testData.load, {});
		await t.withIdentity(SECOND).mutation(api.testData.load, {});

		// What the user adds to a test item is test data too.
		const [open] = (await tester.query(api.items.listOpen, {})).filter(
			(i) => i.title.startsWith("[Test]") && i.kind === "choice",
		);
		if (!open) throw new Error("no open test item");
		await tester.mutation(api.items.answer, {
			itemId: open.id,
			itemVersion: open.updatedAt,
			choiceIndex: 1,
		});

		expect(await tester.mutation(api.testData.clear, {})).toEqual({
			items: TEST_DATA_ITEMS.length,
		});
		expect(await testItems(t)).toEqual([]);
		expect(await testItems(t, "user_anna")).toHaveLength(
			TEST_DATA_ITEMS.length,
		);
		const kept = await tester.query(api.items.get, { itemId: real.id });
		expect(kept.item.status).toBe("open");
		expect(kept.notes.map((n) => n.text)).toEqual(["Echt"]);
		const ericAnswers = (await table(t, "answers")).filter(
			(a) => a.owner === "user_eric",
		);
		expect(ericAnswers).toEqual([]);
		const itemIds = new Set(
			(await t.run((ctx) => ctx.db.query("items").collect())).map((i) => i._id),
		);
		for (const row of [
			...(await table(t, "notes")),
			...(await table(t, "audit")),
		])
			if (row.itemId) expect(itemIds.has(row.itemId as Id<"items">)).toBe(true);
	});
});

describe("test items trigger nothing outside Helm", () => {
	async function wired(t: T) {
		const eric = t.withIdentity(TESTER);
		const { connection } = await eric.action(api.connections.createCallback, {
			name: "Overal",
			url: "https://hooks.example.com/helm",
		});
		const now = Date.now();
		await t.run(async (ctx) => {
			// A route for every answer, a rule letting the agent answer
			// everything, and an iPhone with every notification on.
			await ctx.db.insert("routes", {
				owner: "user_eric",
				name: "Alles",
				match: {},
				actions: [
					{
						type: "callback.notify",
						connectionId: connection.id as Id<"connections">,
					},
				],
				order: 0,
				enabled: true,
				createdAt: now,
				updatedAt: now,
			});
			await ctx.db.insert("delegationRules", {
				owner: "user_eric",
				name: "Alles",
				answerer: { type: "agent", clientId: "client_t3", name: "T3" },
				match: { sections: [...SECTIONS], maxTier: "high" },
				allowHighMerge: true,
				enabled: true,
				createdAt: now,
				updatedAt: now,
			});
			await ctx.db.insert("settings", {
				owner: "user_eric",
				notifications: SECTIONS.map((section) => ({ section, since: 0 })),
				liveActivity: true,
				quietHours: { enabled: false, from: "22:00", to: "07:00" },
				hiddenSections: [],
				updatedAt: now,
			});
			await ctx.db.insert("devices", {
				owner: "user_eric",
				installationId: "iphone",
				pushToken: "ExponentPushToken[test]",
				registeredAt: now,
				updatedAt: now,
				lastSeenAt: now,
			});
		});
		return eric;
	}

	async function scheduled(t: T) {
		return await t.run((ctx) =>
			ctx.db.system.query("_scheduled_functions").collect(),
		);
	}

	it("answers and notes on a test item reach no route, callback, push or agent", async () => {
		vi.useFakeTimers();
		const fetches = vi.fn(async () => new Response("ok"));
		vi.stubGlobal("fetch", fetches);
		const t = setup();
		const eric = await wired(t);
		await eric.mutation(api.testData.load, {});
		expect(await scheduled(t)).toEqual([]);

		const open = (await eric.query(api.items.listOpen, {})).filter((i) =>
			i.title.startsWith("[Test]"),
		);
		const noted = open.find((i) => i.kind === "choice");
		if (!noted) throw new Error("no choice test item");
		const note = await eric.mutation(api.notes.add, {
			itemId: noted.id,
			text: "Vraag",
		});
		expect(note.waiting).toBe(false);
		for (const item of open.filter(
			(i) => i.kind !== "release" && i.kind !== "test",
		)) {
			await eric.mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
			});
		}
		// Stored acknowledged, so `list_answers` never hands them to an agent.
		for (const row of [
			...(await table(t, "answers")),
			...(await table(t, "notes")),
		])
			expect(row.waiting).toBe(false);
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await table(t, "deliveries")).toEqual([]);
		expect(await scheduled(t)).toEqual([]);
		expect(fetches).not.toHaveBeenCalled();

		// The control: a real item under the same wiring is delivered.
		const { item: real } = await postAs(t, WRITE);
		await eric.mutation(api.items.answer, {
			itemId: real.id,
			itemVersion: real.updatedAt,
			choiceIndex: 0,
		});
		expect(await table(t, "deliveries")).toHaveLength(1);
	});

	it("keeps test items away from connected apps", async () => {
		const t = setup();
		const eric = await wired(t);
		await eric.mutation(api.testData.load, {});
		const [open] = (await eric.query(api.items.listOpen, {})).filter((i) =>
			i.title.startsWith("[Test]"),
		);
		if (!open) throw new Error("no open test item");
		await eric.mutation(api.notes.add, { itemId: open.id, text: "Hoi" });
		const answered = (await testItems(t)).find((i) => i.status === "answered");
		if (!answered) throw new Error("no answered test item");

		const bot = t.withIdentity(WRITE);
		expect(await bot.query(api.items.listOpen, {})).toEqual([]);
		expect(await bot.query(api.items.counts, {})).toMatchObject({ open: 0 });
		expect(await bot.query(api.items.listAnswered, {})).toEqual([]);
		expect(await bot.query(api.answers.list, { state: "all" })).toEqual([]);
		expect(await bot.query(api.notes.list, { state: "all" })).toEqual([]);
		await expect(bot.query(api.items.get, { itemId: open.id })).rejects.toThrow(
			/notFound/,
		);
		await expect(
			bot.mutation(api.items.answer, {
				itemId: open.id,
				itemVersion: open.updatedAt,
				choiceIndex: 0,
				via: "view",
			}),
		).rejects.toThrow(/notFound/);
		await expect(
			bot.action(api.delegation.answerForUser, {
				itemId: open.id,
				itemVersion: open.updatedAt,
				choiceIndex: 0,
				reason: "Regel",
			}),
		).rejects.toThrow(/notFound/);
		await expect(
			bot.mutation(api.items.resolve, {
				itemId: open.id,
				outcome: "obsolete",
			} as never),
		).rejects.toThrow(/notFound/);
		const [answer] = await t.run((ctx) =>
			ctx.db
				.query("answers")
				.withIndex("by_item", (q) => q.eq("itemId", answered._id))
				.collect(),
		);
		if (!answer) throw new Error("no answer");
		await expect(
			bot.mutation(api.answers.ack, { answerId: answer._id, outcome: "done" }),
		).rejects.toThrow(/notFound/);
		// The app itself still sees every one of them.
		expect((await eric.query(api.items.counts, {})).open).toBeGreaterThan(0);
	});
});
