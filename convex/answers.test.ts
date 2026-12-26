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
	it("refuses a signed-out caller, and shows another account only its own", async () => {
		const t = setup();
		await expect(t.query(api.answers.list, {})).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
		expect(await t.withIdentity(STRANGER).query(api.answers.list, {})).toEqual(
			[],
		);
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

describe("acknowledging another agent's answer as the cleanup operator", () => {
	const client = "https://operator.test/client.json";
	const operator = agent("helm:read helm:write", ERIC.subject, client);
	const denied = { data: { code: "notFound" } };

	afterEach(() => vi.unstubAllEnvs());

	async function prepare() {
		const t = setup();
		const connectionId = await t.run((ctx) =>
			ctx.db.insert("connections", {
				owner: ERIC.subject,
				kind: "callback",
				provider: "webhook",
				auth: "signingSecret",
				name: "Factory",
				status: "active",
				createdAt: 0,
				updatedAt: 0,
				cleanupAgents: [{ clientId: client, name: "Operator" }],
			}),
		);
		async function answered(
			identity: Parameters<typeof postAs>[1],
			dedupeKey: string,
			callback?: { connectionId: typeof connectionId },
		) {
			const { item } = await postAs(t, identity, { dedupeKey, callback });
			const answer = await t.withIdentity(ERIC).mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				choiceIndex: 0,
			});
			return { item, answer };
		}
		const { item, answer } = await answered(WRITE, "theirs", { connectionId });
		const args = {
			answerId: answer.id,
			outcome: "done" as const,
			result: "  Merged as abc123, recorded on APP-1.  ",
		};
		const cleanup = t.withIdentity(operator);
		return { t, connectionId, answered, item, args, cleanup };
	}

	it("records done once with the evidence and the operator, without a delivery", async () => {
		const { t, item, args, cleanup } = await prepare();
		const deliveries = () =>
			t.run((ctx) => ctx.db.query("deliveries").collect());
		const before = await deliveries();
		const acked = await cleanup.mutation(api.answers.ack, args);
		expect(acked).toMatchObject({
			choice: "Helm",
			ack: { outcome: "done", result: args.result.trim() },
		});
		expect(await cleanup.query(api.answers.list, {})).toEqual([]);
		expect(await deliveries()).toHaveLength(before.length);
		const stored = await t.run((ctx) => ctx.db.get(args.answerId));
		expect(stored?.ack?.clientId).toBe(client);
		const history = await t
			.withIdentity(ERIC)
			.query(api.audit.forItem, { itemId: item.id });
		expect(history.map((row) => [row.actor, row.action])).toContainEqual([
			`agent:${client}`,
			"acknowledged",
		]);
		for (const identity of [operator, WRITE])
			await expect(
				t.withIdentity(identity).mutation(api.answers.ack, args),
			).rejects.toMatchObject({ data: { code: "answerNotDone" } });
	});

	it("requires evidence, and refuses failed and a superseded answer", async () => {
		const { t, args, cleanup } = await prepare();
		for (const result of [undefined, "   "])
			await expect(
				cleanup.mutation(api.answers.ack, { ...args, result }),
			).rejects.toMatchObject({ data: { code: "invalidInput" } });
		await expect(
			cleanup.mutation(api.answers.ack, { ...args, outcome: "failed" }),
		).rejects.toMatchObject(denied);
		await t.run((ctx) =>
			ctx.db.patch(args.answerId, { supersededAt: 1, waiting: false }),
		);
		await expect(cleanup.mutation(api.answers.ack, args)).rejects.toMatchObject(
			{ data: { code: "answerNotDone" } },
		);
	});

	it("needs an exact grant, the same owner, write access and an active callback", async () => {
		const { t, connectionId, args, cleanup } = await prepare();
		for (const [identity, code] of [
			[agent("helm:read", ERIC.subject, client), "connectedAppReadOnly"],
			[agent("helm:write", ANNA.subject, client), "notFound"],
			[OTHER_AGENT, "notFound"],
		] as const)
			await expect(
				t.withIdentity(identity).mutation(api.answers.ack, args),
			).rejects.toMatchObject({ data: { code } });
		// Without a grant on the callback, only the deprecated variable counts.
		await t.run((ctx) =>
			ctx.db.patch(connectionId, { cleanupAgents: undefined }),
		);
		for (const value of [
			undefined,
			"none",
			`other:${client}`,
			`${connectionId}:${client}x`,
		]) {
			vi.stubEnv("HELM_CLEANUP_OPERATOR", value);
			await expect(
				cleanup.mutation(api.answers.ack, args),
			).rejects.toMatchObject(denied);
		}
		vi.stubEnv("HELM_CLEANUP_OPERATOR", `${connectionId}:${client}`);
		for (const patch of [
			{ status: "revoked" as const },
			{ status: "active" as const, owner: ANNA.subject },
		]) {
			await t.run((ctx) => ctx.db.patch(connectionId, patch));
			await expect(
				cleanup.mutation(api.answers.ack, args),
			).rejects.toMatchObject(denied);
		}
	});

	it("leaves setup, app items and items without the callback alone", async () => {
		const { t, connectionId, answered, item, args, cleanup } = await prepare();
		const others = [
			await answered(ERIC, "from-app", { connectionId }),
			await answered(WRITE, "unbound"),
		];
		for (const { answer } of others)
			await expect(
				cleanup.mutation(api.answers.ack, { ...args, answerId: answer.id }),
			).rejects.toMatchObject(denied);
		await t.run((ctx) => ctx.db.patch(item.id, { kind: "setup" }));
		await expect(cleanup.mutation(api.answers.ack, args)).rejects.toMatchObject(
			denied,
		);
	});

	it("accepts several deprecated HELM_CLEANUP_OPERATOR pairs while the callback has no grants", async () => {
		const { t, connectionId, answered, args, cleanup } = await prepare();
		await t.run((ctx) =>
			ctx.db.patch(connectionId, { cleanupAgents: undefined }),
		);
		vi.stubEnv(
			"HELM_CLEANUP_OPERATOR",
			`${connectionId}:${client}, ${connectionId}:client_t3`,
		);
		const back = await answered(operator, "back", { connectionId });
		await cleanup.mutation(api.answers.ack, args);
		await t
			.withIdentity(WRITE)
			.mutation(api.answers.ack, { ...args, answerId: back.answer.id });
		expect(await cleanup.query(api.answers.list, {})).toEqual([]);
	});

	it("accepts several operators, so either agent can finish the other's", async () => {
		const { t, connectionId, answered, args, cleanup } = await prepare();
		await t.run((ctx) =>
			ctx.db.patch(connectionId, {
				cleanupAgents: [
					{ clientId: client, name: "Operator" },
					{ clientId: "client_t3", name: "T3" },
				],
			}),
		);
		const back = await answered(operator, "back", { connectionId });
		await cleanup.mutation(api.answers.ack, args);
		await t
			.withIdentity(WRITE)
			.mutation(api.answers.ack, { ...args, answerId: back.answer.id });
		expect(await cleanup.query(api.answers.list, {})).toEqual([]);
	});
});
