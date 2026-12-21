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

/**
 * Every signed-in account has its own Helm (APP-1946): no invite list, so
 * the owner scoping in every function is what keeps accounts apart. The web
 * app and the iPhone app both call Convex with the account's Clerk session
 * (an identity without `client_id`); an agent calls it through MCP with a
 * Clerk OAuth token for its user. Both must see and change only their own.
 */
const ANNA_AGENT = agent("helm:read helm:write", "user_anna", "client_anna");
const ERIC_AGENT = agent("helm:read helm:write");
const NOT_FOUND = { data: { code: "notFound" } };

beforeEach(setupEnv);
afterEach(clearEnv);

async function annasItem() {
	const t = setup();
	const { item } = await postAs(t, ANNA_AGENT, { dedupeKey: "anna-1" });
	return { t, item };
}

describe("accounts stay apart", () => {
	for (const [surface, eric] of [
		["the app (web and iOS)", ERIC],
		["an agent over MCP", ERIC_AGENT],
	] as const) {
		it(`keeps another account's items from ${surface}`, async () => {
			const { t, item } = await annasItem();
			const as = t.withIdentity(eric);
			expect(await as.query(api.items.listOpen, {})).toEqual([]);
			await expect(
				as.query(api.items.get, { itemId: item.id }),
			).rejects.toMatchObject(NOT_FOUND);
			await expect(
				as.mutation(api.items.answer, {
					itemId: item.id,
					itemVersion: item.updatedAt,
					choiceIndex: 0,
				}),
			).rejects.toMatchObject(NOT_FOUND);
			await expect(
				as.mutation(api.items.resolve, {
					itemId: item.id,
					outcome: "obsolete",
				}),
			).rejects.toMatchObject(NOT_FOUND);
			await expect(
				as.mutation(api.items.update, {
					itemId: item.id,
					patch: { title: "Mine now" },
				}),
			).rejects.toMatchObject(NOT_FOUND);
			// Anna's item is untouched and still hers.
			const own = await t
				.withIdentity(ANNA)
				.query(api.items.get, { itemId: item.id });
			expect(own.item).toMatchObject({ status: "open", title: "Pick a name" });
			expect(own.answer).toBeNull();
		});
	}

	it("keeps another account's answers from the app and from agents", async () => {
		const { t, item } = await annasItem();
		const answer = await t.withIdentity(ANNA).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		for (const eric of [ERIC, ERIC_AGENT]) {
			const as = t.withIdentity(eric);
			expect(await as.query(api.answers.list, { state: "all" })).toEqual([]);
			await expect(
				as.mutation(api.answers.ack, {
					answerId: answer.id,
					outcome: "done",
				}),
			).rejects.toMatchObject(NOT_FOUND);
		}
		expect(
			await t.withIdentity(ANNA_AGENT).query(api.answers.list, {}),
		).toHaveLength(1);
	});

	it("lets the same dedupeKey stand for a separate item per account", async () => {
		const { t, item } = await annasItem();
		const { item: erics, created } = await postAs(t, ERIC_AGENT, {
			dedupeKey: "anna-1",
		});
		expect(created).toBe(true);
		expect(erics.id).not.toBe(item.id);
	});

	it("gives a brand-new account an empty Helm, not an error", async () => {
		const { t } = await annasItem();
		const as = t.withIdentity(STRANGER);
		expect(await as.query(api.profiles.viewer, {})).toMatchObject({
			status: "allowed",
			userId: "user_stranger",
		});
		expect(await as.query(api.items.listOpen, {})).toEqual([]);
		expect(await as.query(api.answers.list, {})).toEqual([]);
		expect(await as.query(api.connections.status, {})).toEqual({
			connections: [],
			agents: [],
		});
	});
});
