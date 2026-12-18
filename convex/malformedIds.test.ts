// APP-1778: production Convex hides argument validation errors, so every id
// an agent types into a Helm MCP tool is text and is refused by Helm itself,
// with the same code as a missing or foreign id.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	agent,
	clearEnv,
	ERIC,
	postAs,
	setup,
	setupEnv,
	type T,
} from "../test/helm";
import { api } from "./_generated/api";

const POSTER = agent("helm:read helm:write", "user_eric", "client_openbot");
const OTHER = agent("helm:read helm:write", "user_eric", "client_t3");
const refused = (code: string) => ({ data: { code } });

beforeEach(setupEnv);
afterEach(clearEnv);

/** An open item and an answered one, so each id has one of the other table. */
async function fixture(t: T) {
	const { item } = await postAs(t, POSTER, { dedupeKey: "open" });
	const { item: answered } = await postAs(t, POSTER, { dedupeKey: "answered" });
	const answer = await t.withIdentity(ERIC).mutation(api.items.answer, {
		itemId: answered.id,
		itemVersion: answered.updatedAt,
		choiceIndex: 0,
	});
	return { item, answer };
}

describe("a malformed id", () => {
	it("is notFound for items.update, items.answer, attach and answerForUser", async () => {
		const t = setup();
		const { item, answer } = await fixture(t);
		for (const itemId of ["not-an-id", answer.id, ""]) {
			await expect(
				t
					.withIdentity(POSTER)
					.mutation(api.items.update, { itemId, patch: { title: "New" } }),
			).rejects.toMatchObject(refused("notFound"));
			await expect(
				t.withIdentity(ERIC).mutation(api.items.answer, {
					itemId,
					itemVersion: item.updatedAt,
					choiceIndex: 0,
				}),
			).rejects.toMatchObject(refused("notFound"));
			await expect(
				t.withIdentity(OTHER).mutation(api.items.answer, {
					itemId,
					itemVersion: item.updatedAt,
					choiceIndex: 0,
					via: "view",
				}),
			).rejects.toMatchObject(refused("notFound"));
			await expect(
				t.withIdentity(OTHER).mutation(api.threadStarts.attach, {
					itemId,
					requestId: "request",
					thread: { id: "thr_1", url: "t3-thread://v2/env/thr_1" },
					prompt: "Go",
				}),
			).rejects.toMatchObject(refused("notFound"));
			await expect(
				t.withIdentity(OTHER).action(api.delegation.answerForUser, {
					itemId,
					itemVersion: item.updatedAt,
					choiceIndex: 0,
					reason: "Fits.",
				}),
			).rejects.toMatchObject(refused("notFound"));
		}
		// Valid ids still work: the poster's own update lands.
		const updated = await t.withIdentity(POSTER).mutation(api.items.update, {
			itemId: item.id,
			patch: { title: "New" },
		});
		expect(updated.title).toBe("New");
	});

	it("is notFound for answers.ack", async () => {
		const t = setup();
		const { item, answer } = await fixture(t);
		for (const answerId of ["not-an-id", item.id]) {
			await expect(
				t
					.withIdentity(POSTER)
					.mutation(api.answers.ack, { answerId, outcome: "done" }),
			).rejects.toMatchObject(refused("notFound"));
		}
		const acked = await t
			.withIdentity(POSTER)
			.mutation(api.answers.ack, { answerId: answer.id, outcome: "done" });
		expect(acked.ack?.outcome).toBe("done");
	});

	it("is callbackInvalid as a callback connection on post and propose", async () => {
		const t = setup();
		const { item } = await fixture(t);
		for (const connectionId of ["not-an-id", item.id, ""]) {
			await expect(
				postAs(t, POSTER, {
					dedupeKey: `callback:${connectionId}`,
					callback: { connectionId },
				}),
			).rejects.toMatchObject(refused("callbackInvalid"));
			await expect(
				t.withIdentity(POSTER).action(api.setupProposals.propose, {
					key: `setup:${connectionId}`,
					title: "Set Helm up",
					callback: { connectionId },
					change: {
						connections: [
							{ ref: "c1", name: "Hook", url: "https://hook.example.com" },
						],
						routes: [],
					},
				}),
			).rejects.toMatchObject(refused("callbackInvalid"));
		}
		// A real callback connection still posts, and is stored typed.
		const { connection } = await t
			.withIdentity(ERIC)
			.action(api.connections.createCallback, {
				name: "OpenBot",
				url: "https://openbot.example.com/hook",
			});
		const posted = await postAs(t, POSTER, {
			dedupeKey: "callback:real",
			callback: { connectionId: connection.id },
		});
		expect(posted.item.callback?.connectionId).toBe(connection.id);
	});

	it("is invalidInput as a route or connection in a setup change, like an unknown one", async () => {
		const t = setup();
		const { item, answer } = await fixture(t);
		const propose = (key: string, routes: unknown[]) =>
			t.withIdentity(POSTER).action(api.setupProposals.propose, {
				key,
				title: "Set Helm up",
				change: { connections: [], routes: routes as never },
			});
		for (const id of ["not-an-id", item.id, answer.id]) {
			await expect(
				propose(`disable:${id}`, [{ op: "disable", routeId: id }]),
			).rejects.toMatchObject(refused("invalidInput"));
			await expect(
				propose(`change:${id}`, [{ op: "change", routeId: id, name: "X" }]),
			).rejects.toMatchObject(refused("invalidInput"));
			await expect(
				propose(`add:${id}`, [
					{
						op: "add",
						name: "Keuzes",
						match: { section: "choice" },
						actions: [{ type: "callback.notify", connection: { id } }],
					},
				]),
			).rejects.toMatchObject(refused("invalidInput"));
		}
	});

	it("is refused in the same order as an unknown route: a taken name comes first", async () => {
		const t = setup();
		await t.withIdentity(ERIC).action(api.connections.createCallback, {
			name: "OpenBot",
			url: "https://openbot.example.com/hook",
		});
		await expect(
			t.withIdentity(POSTER).action(api.setupProposals.propose, {
				key: "setup:taken",
				title: "Set Helm up",
				change: {
					connections: [
						{ ref: "c1", name: "OpenBot", url: "https://hook.example.com" },
					],
					routes: [{ op: "disable", routeId: "not-an-id" }],
				},
			}),
		).rejects.toMatchObject(refused("nameTaken"));
	});
});
