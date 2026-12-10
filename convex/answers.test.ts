import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	ANNA,
	agent,
	clearEnv,
	ERIC,
	postAs,
	STRANGER,
	setup,
	setupEnv,
} from "../test/helm";
import { api } from "./_generated/api";

const WRITE = agent("helm:read helm:write");
const OTHER_AGENT = agent(
	"helm:read helm:write",
	"user_eric",
	"client_openbot",
);
const READ = agent("helm:read");

beforeEach(setupEnv);
afterEach(clearEnv);

describe("answers.list", () => {
	it("refuses a signed-out caller and a stranger", async () => {
		const t = setup();
		await expect(t.query(api.answers.list, {})).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
		await expect(
			t.withIdentity(STRANGER).query(api.answers.list, {}),
		).rejects.toMatchObject({ data: { code: "notAllowed" } });
	});

	it("lists unacknowledged answers, optionally only for the agent's own items", async () => {
		const t = setup();
		const mine = await postAs(t, WRITE, { dedupeKey: "mine" });
		const theirs = await postAs(t, OTHER_AGENT, { dedupeKey: "theirs" });
		const eric = t.withIdentity(ERIC);
		await eric.mutation(api.items.answer, {
			itemId: mine.item.id,
			itemVersion: mine.item.updatedAt,
			choiceIndex: 0,
		});
		await eric.mutation(api.items.answer, {
			itemId: theirs.item.id,
			itemVersion: theirs.item.updatedAt,
			choiceIndex: 1,
		});

		const all = await t.withIdentity(READ).query(api.answers.list, {});
		expect(all.map((row) => row.item.dedupeKey)).toEqual(["mine", "theirs"]);
		const own = await t
			.withIdentity(WRITE)
			.query(api.answers.list, { mine: true });
		expect(own.map((row) => row.answer.choice)).toEqual(["Helm"]);
		expect(await t.withIdentity(ANNA).query(api.answers.list, {})).toEqual([]);
	});
});

describe("answers.ack and markFetched", () => {
	it("acknowledges an answer once, and a read-only agent cannot", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const answer = await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		await expect(
			t.mutation(api.answers.ack, { answerId: answer.id, outcome: "done" }),
		).rejects.toMatchObject({ data: { code: "signInRequired" } });
		await expect(
			t
				.withIdentity(READ)
				.mutation(api.answers.ack, { answerId: answer.id, outcome: "done" }),
		).rejects.toMatchObject({ data: { code: "connectedAppReadOnly" } });
		await expect(
			t
				.withIdentity(ANNA)
				.mutation(api.answers.ack, { answerId: answer.id, outcome: "done" }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		const acked = await t.withIdentity(WRITE).mutation(api.answers.ack, {
			answerId: answer.id,
			outcome: "done",
			result: "Merged as abc123",
		});
		expect(acked.ack).toMatchObject({
			outcome: "done",
			result: "Merged as abc123",
		});
		expect(acked.fetchedAt).toBeTypeOf("number");
		await expect(
			t
				.withIdentity(WRITE)
				.mutation(api.answers.ack, { answerId: answer.id, outcome: "failed" }),
		).rejects.toMatchObject({ data: { code: "answerNotDone" } });
		expect(await t.withIdentity(WRITE).query(api.answers.list, {})).toEqual([]);
		expect(
			await t.withIdentity(WRITE).query(api.answers.list, { state: "all" }),
		).toHaveLength(1);
		const history = await t
			.withIdentity(ERIC)
			.query(api.audit.forItem, { itemId: item.id });
		expect(history.map((row) => [row.actor, row.action])).toEqual([
			["agent:client_t3", "posted"],
			["user", "answered"],
			["agent:client_t3", "acknowledged"],
		]);
	});

	it("marks answers fetched only for the owner, once", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const answer = await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		await expect(
			t.mutation(api.answers.markFetched, { answerIds: [answer.id] }),
		).rejects.toMatchObject({ data: { code: "signInRequired" } });
		await t
			.withIdentity(ANNA)
			.mutation(api.answers.markFetched, { answerIds: [answer.id] });
		expect(
			(await t.withIdentity(ERIC).query(api.items.get, { itemId: item.id }))
				.answer?.fetchedAt,
		).toBeUndefined();
		await t
			.withIdentity(WRITE)
			.mutation(api.answers.markFetched, { answerIds: [answer.id] });
		expect(
			(await t.withIdentity(ERIC).query(api.items.get, { itemId: item.id }))
				.answer?.fetchedAt,
		).toBeTypeOf("number");
	});
});

describe("audit.forItem", () => {
	it("refuses a signed-out caller and another user's item", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		await expect(
			t.query(api.audit.forItem, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "signInRequired" } });
		await expect(
			t.withIdentity(ANNA).query(api.audit.forItem, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
	});

	it("leaves out synced rows and trims edited rows to field and value", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		await t.run(async (ctx) => {
			const row = await ctx.db.get(item.id);
			if (!row) throw new Error("item expected");
			const at = Date.now();
			const audit = (action: string, actor: string, detail: object) =>
				ctx.db.insert("audit", {
					owner: row.owner,
					actor,
					action,
					itemId: item.id,
					detail: JSON.stringify(detail),
					at,
				});
			await audit("synced", "helm", { linearAt: 1 });
			await audit("edited", "user", {
				field: "type",
				value: "Bug",
				linearAt: 2,
				rule: "src|type|g-type",
			});
			await audit("synced", "helm", { linearAt: 3 });
			await audit("delivered", "helm", { kind: "linear", linearAt: 4 });
			await ctx.db.insert("audit", {
				owner: row.owner,
				actor: "user",
				action: "edited",
				itemId: item.id,
				detail: "not json",
				at,
			});
		});
		const history = await t
			.withIdentity(ERIC)
			.query(api.audit.forItem, { itemId: item.id });
		expect(
			history.map(({ actor, action, detail }) => ({ actor, action, detail })),
		).toEqual([
			{ actor: "agent:client_t3", action: "posted", detail: undefined },
			{
				actor: "user",
				action: "edited",
				detail: JSON.stringify({ field: "type", value: "Bug" }),
			},
			{
				actor: "helm",
				action: "delivered",
				detail: JSON.stringify({ kind: "linear", linearAt: 4 }),
			},
			{ actor: "user", action: "edited", detail: undefined },
		]);
	});
});

describe("answers.list mine", () => {
	it("finds the agent's own waiting answer past many of another agent's", async () => {
		const t = setup();
		const eric = t.withIdentity(ERIC);
		for (let n = 0; n < 3; n++) {
			const { item } = await postAs(t, OTHER_AGENT, {
				dedupeKey: `other-${n}`,
			});
			await eric.mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
			});
		}
		const { item } = await postAs(t, WRITE, { dedupeKey: "mine" });
		await eric.mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 1,
		});
		const own = await t
			.withIdentity(WRITE)
			.query(api.answers.list, { mine: true, limit: 1 });
		expect(own.map((row) => row.item.dedupeKey)).toEqual(["mine"]);
	});
});
