import { USER_LIMITS } from "@helm/core/model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	ANNA,
	agent,
	clearEnv,
	ERIC,
	postAs,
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

describe("notes without an answer (APP-1833)", () => {
	it("saves a note on an open item without answering it, and the agent reads it as waiting", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const eric = t.withIdentity(ERIC);
		const note = await eric.mutation(api.notes.add, {
			itemId: item.id,
			text: "  Dit wil ik niet zo  ",
		});
		expect(note).toMatchObject({ text: "Dit wil ik niet zo", waiting: true });

		const read = await t
			.withIdentity(WRITE)
			.query(api.items.get, { itemId: item.id });
		expect(read.item.status).toBe("open");
		expect(read.answer).toBeNull();
		expect(read.notes).toEqual([note]);
		expect(read.deliveries).toEqual([]);

		const listed = await t
			.withIdentity(WRITE)
			.query(api.notes.list, { mine: true });
		expect(listed.map((row) => [row.note.text, row.item.id])).toEqual([
			["Dit wil ik niet zo", item.id],
		]);
		expect(
			await t.withIdentity(WRITE).query(api.answers.list, { mine: true }),
		).toEqual([]);
		// Another agent's `mine` and another account see nothing.
		expect(
			await t.withIdentity(OTHER_AGENT).query(api.notes.list, { mine: true }),
		).toEqual([]);
		expect(await t.withIdentity(ANNA).query(api.notes.list, {})).toEqual([]);
	});

	it("keeps several notes in order and lists only the waiting ones by default", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const eric = t.withIdentity(ERIC);
		const first = await eric.mutation(api.notes.add, {
			itemId: item.id,
			text: "Eerste",
		});
		const second = await eric.mutation(api.notes.add, {
			itemId: item.id,
			text: "Tweede",
		});
		expect(second.at).toBeGreaterThan(first.at);
		const agentT = t.withIdentity(WRITE);
		expect(
			(await agentT.query(api.notes.list, {})).map((row) => row.note.text),
		).toEqual(["Eerste", "Tweede"]);

		await agentT.mutation(api.notes.markFetched, { noteIds: [first.id] });
		const acked = await agentT.mutation(api.notes.ack, {
			noteId: first.id,
			result: "Antwoord in de details",
		});
		expect(acked).toMatchObject({
			waiting: false,
			ack: { result: "Antwoord in de details" },
		});
		expect(acked.fetchedAt).toBeTypeOf("number");
		expect(
			(await agentT.query(api.notes.list, {})).map((row) => row.note.text),
		).toEqual(["Tweede"]);
		expect(
			(await agentT.query(api.notes.list, { state: "all" })).map(
				(row) => row.note.text,
			),
		).toEqual(["Eerste", "Tweede"]);
		// Once only.
		await expect(
			agentT.mutation(api.notes.ack, { noteId: first.id }),
		).rejects.toMatchObject({ data: { code: "noteDone" } });
		// The history keeps both, with the reply.
		const notes = await eric.query(api.notes.forItem, { itemId: item.id });
		expect(notes.map((n) => [n.text, n.waiting, n.ack?.result])).toEqual([
			["Eerste", false, "Antwoord in de details"],
			["Tweede", true, undefined],
		]);
	});

	it("lets only the posting agent acknowledge, and not with a read-only grant", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const note = await t
			.withIdentity(ERIC)
			.mutation(api.notes.add, { itemId: item.id, text: "Vraag" });
		await expect(
			t.withIdentity(OTHER_AGENT).mutation(api.notes.ack, { noteId: note.id }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await expect(
			t.withIdentity(READ).mutation(api.notes.ack, { noteId: note.id }),
		).rejects.toMatchObject({ data: { code: "connectedAppReadOnly" } });
		await expect(
			t.withIdentity(ANNA).mutation(api.notes.ack, { noteId: note.id }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		// The user's own Helm session cannot reply as if an agent did.
		await expect(
			t.withIdentity(ERIC).mutation(api.notes.ack, {
				noteId: note.id,
				result: "Gedaan",
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await expect(
			t.withIdentity(WRITE).mutation(api.notes.ack, { noteId: "nope" }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		// Acknowledging leaves the item open and unanswered.
		await t.withIdentity(WRITE).mutation(api.notes.ack, { noteId: note.id });
		const read = await t
			.withIdentity(WRITE)
			.query(api.items.get, { itemId: item.id });
		expect(read.item.status).toBe("open");
		expect(read.answer).toBeNull();
	});

	it("shows an item's notes and marks them fetched only for its owner", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const note = await t
			.withIdentity(ERIC)
			.mutation(api.notes.add, { itemId: item.id, text: "Alleen voor Eric" });
		await expect(
			t.withIdentity(ANNA).query(api.notes.forItem, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await t
			.withIdentity(ANNA)
			.mutation(api.notes.markFetched, { noteIds: [note.id] });
		await expect(
			t.withIdentity(READ).mutation(api.notes.markFetched, {
				noteIds: [note.id],
			}),
		).rejects.toMatchObject({ data: { code: "connectedAppReadOnly" } });
		const stored = await t.run((ctx) => ctx.db.get(note.id));
		expect(stored?.fetchedAt).toBeUndefined();
	});

	it("refuses notes from agents, on closed items, empty ones and past the limit", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const eric = t.withIdentity(ERIC);
		await expect(
			t
				.withIdentity(WRITE)
				.mutation(api.notes.add, { itemId: item.id, text: "Namens Eric" }),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		await expect(
			eric.mutation(api.notes.add, { itemId: item.id, text: "   " }),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
		await expect(
			t
				.withIdentity(ANNA)
				.mutation(api.notes.add, { itemId: item.id, text: "Hoi" }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		for (let i = 0; i < USER_LIMITS.notesPerItem; i++)
			await eric.mutation(api.notes.add, { itemId: item.id, text: `${i}` });
		await expect(
			eric.mutation(api.notes.add, { itemId: item.id, text: "Te veel" }),
		).rejects.toMatchObject({ data: { code: "notesLimit" } });

		const other = await postAs(t, WRITE, { dedupeKey: "closed" });
		await eric.mutation(api.items.answer, {
			itemId: other.item.id,
			itemVersion: other.item.updatedAt,
			choiceIndex: 0,
		});
		await expect(
			eric.mutation(api.notes.add, { itemId: other.item.id, text: "Te laat" }),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });
	});

	it("keeps an answer with a note as before, apart from notes", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE);
		const eric = t.withIdentity(ERIC);
		await eric.mutation(api.notes.add, { itemId: item.id, text: "Eerst dit" });
		const answer = await eric.mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 1,
			comment: "Probleem met de naam",
		});
		expect(answer).toMatchObject({
			choiceIndex: 1,
			comment: "Probleem met de naam",
		});
		const read = await t
			.withIdentity(WRITE)
			.query(api.items.get, { itemId: item.id });
		expect(read.item.status).toBe("answered");
		expect(read.answer?.comment).toBe("Probleem met de naam");
		expect(read.notes.map((n) => n.text)).toEqual(["Eerst dit"]);
		const answers = await t
			.withIdentity(WRITE)
			.query(api.answers.list, { mine: true });
		expect(answers.map((row) => row.answer.comment)).toEqual([
			"Probleem met de naam",
		]);
	});

	it("lets the cleanup operator acknowledge another agent's note only with evidence", async () => {
		const t = setup();
		const client = "https://operator.test/client.json";
		const operator = t.withIdentity(
			agent("helm:read helm:write", ERIC.subject, client),
		);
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
			}),
		);
		vi.stubEnv("HELM_CLEANUP_OPERATOR", `${connectionId}:${client}`);
		try {
			const { item } = await postAs(t, WRITE, { callback: { connectionId } });
			const note = await t
				.withIdentity(ERIC)
				.mutation(api.notes.add, { itemId: item.id, text: "Klopt dit?" });
			await expect(
				operator.mutation(api.notes.ack, { noteId: note.id }),
			).rejects.toMatchObject({ data: { code: "invalidInput" } });
			const acked = await operator.mutation(api.notes.ack, {
				noteId: note.id,
				result: "Beantwoord in APP-1",
			});
			expect(acked.ack?.result).toBe("Beantwoord in APP-1");
		} finally {
			vi.unstubAllEnvs();
			setupEnv();
		}
	});
});
