import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	agent,
	clearEnv,
	ERIC,
	postAs,
	setup,
	setupEnv,
	stubClerkJwks,
	type T,
} from "../test/helm";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";

/**
 * Worst-case rows against Convex's real transaction limits (APP-2120): items
 * of about 170 KB (every text field full, twelve links and twelve refs with
 * the longest URL a normalized URL may be, an encrypted callback), answers with 4,000-character notes and 2,000-character
 * results in three-byte characters, long runs of equal timestamps.
 */
const asker = agent("helm:write");
const delegate = agent("helm:write", ERIC.subject, "client_delegate");
const WIDE = "€"; // Three bytes in UTF-8.
/** The longest URL `webUrl` keeps: 2,048 characters after normalization. */
const LONG_URL = `https://a.com/${"a".repeat(2048 - "https://a.com/".length)}`;
const START = new Date("2026-12-21T09:00:00Z").getTime();

beforeEach(() => {
	vi.useFakeTimers({ now: START });
	setupEnv();
	stubClerkJwks();
});
afterEach(() => {
	clearEnv();
	vi.useRealTimers();
});

async function base(t: T) {
	await postAs(t, delegate, { dedupeKey: "seen", agent: "Studio" });
	const { item } = await postAs(t, asker, { dedupeKey: "base" });
	const doc = await t.run((ctx) => ctx.db.get(item.id));
	if (!doc) throw new Error("missing item");
	return doc;
}

/** Inserts large copies of `source`, a few per transaction. */
async function bigItems(
	t: T,
	source: Doc<"items">,
	count: number,
	fields: (i: number) => Partial<Doc<"items">>,
) {
	const { _id, _creationTime, ...rest } = source;
	const ids: Id<"items">[] = [];
	for (let done = 0; done < count; done += 20)
		await t.run(async (ctx) => {
			for (let i = done; i < Math.min(count, done + 20); i++)
				ids.push(
					await ctx.db.insert("items", {
						...rest,
						summary: WIDE.repeat(4000),
						details: WIDE.repeat(20000),
						why: WIDE.repeat(1000),
						question: WIDE.repeat(1000),
						title: WIDE.repeat(200),
						uncertainty: WIDE.repeat(1000),
						options: Array.from({ length: 6 }, (_, k) => ({
							label: `${k} ${WIDE.repeat(58)}`,
							consequence: WIDE.repeat(300),
						})),
						links: Array.from({ length: 12 }, () => ({
							label: WIDE.repeat(200),
							url: LONG_URL,
						})),
						refs: Array.from({ length: 12 }, () => ({
							kind: "issue" as const,
							provider: WIDE.repeat(40),
							externalId: WIDE.repeat(200),
							url: LONG_URL,
							headSha: "f".repeat(40),
						})),
						callback: { urlCipher: "c".repeat(2900), host: "a.com" },
						...fields(i),
					}),
				);
		});
	return ids;
}

/** Ten large answers per item; the newest counts unless `superseded`. */
async function bigAnswers(
	t: T,
	itemIds: Id<"items">[],
	via: Doc<"answers">["via"],
	at: (i: number) => number,
) {
	for (const [i, itemId] of itemIds.entries())
		await t.run(async (ctx) => {
			for (let k = 0; k < 10; k++)
				await ctx.db.insert("answers", {
					owner: ERIC.subject,
					itemId,
					choice: "Helm",
					choiceIndex: 0,
					comment: WIDE.repeat(4000),
					via: k === 9 ? via : "app",
					at: at(i) - (9 - k),
					...(k < 9 ? { supersededAt: at(i) } : {}),
					waiting: false,
					ack: { outcome: "done", result: WIDE.repeat(2000), at: at(i) },
				});
		});
}

it("keeps Beantwoord, its section filter and Namens jou under the read limit", async () => {
	const t = setup(true);
	const source = await base(t);
	const newer = await bigItems(t, source, 50, (i) => ({
		status: "answered",
		updatedAt: START + 100_000 + i,
	}));
	await bigAnswers(t, newer, "delegate", (i) => START + 100_000 + i);
	await bigItems(t, source, 40, (i) => ({
		status: "resolved",
		updatedAt: START + i,
	}));
	const eric = t.withIdentity(ERIC);
	expect(await eric.query(api.items.listAnswered, {})).toHaveLength(50);
	expect(
		await eric.query(api.items.listAnswered, { behalf: true }),
	).toHaveLength(50);
	expect(
		(await eric.query(api.items.listAnswered, { section: "design" })).length,
	).toBe(0);
	expect((await eric.query(api.answers.listBehalf, {})).length).toBeGreaterThan(
		0,
	);
});

it("reads through a long run of equal timestamps within the limit", async () => {
	const t = setup(true);
	const source = await base(t);
	// 130 large items posted by an agent and closed in the same millisecond:
	// more than the agent picker reads.
	await bigItems(t, source, 130, () => ({
		status: "answered",
		createdAt: START + 1,
		updatedAt: START + 1,
		section: "design",
	}));
	const eric = t.withIdentity(ERIC);
	expect(
		await eric.query(api.items.listAnswered, { section: "choice" }),
	).toEqual(expect.any(Array));
	expect(await eric.query(api.delegation.options, {})).toMatchObject({
		agents: expect.any(Array),
	});
	expect(await eric.query(api.items.listAnswered, {})).toHaveLength(50);
});

it("gives smaller Beantwoord pages as the start of larger ones", async () => {
	const t = setup();
	const source = await base(t);
	// Equal update times across statuses: the newer insert comes first.
	await bigItems(t, source, 3, (i) => ({
		status: i === 1 ? "resolved" : "answered",
		updatedAt: START + 5,
	}));
	const eric = t.withIdentity(ERIC);
	const ids = async (limit: number) =>
		(await eric.query(api.items.listAnswered, { limit })).map(
			(row) => row.item.id,
		);
	const three = await ids(3);
	expect(await ids(1)).toEqual(three.slice(0, 1));
	expect(await ids(2)).toEqual(three.slice(0, 2));
});
