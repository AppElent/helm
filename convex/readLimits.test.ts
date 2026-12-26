import { ITEM_STATUSES, LIMITS } from "@helm/core/model";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	agent,
	clearEnv,
	decision,
	ERIC,
	postAs,
	setup,
	setupEnv,
	stubClerkJwks,
	type T,
} from "../test/helm";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { canonicalJson, sha256Hex } from "./lib/crypto";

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
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

async function base(t: T) {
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
	url = LONG_URL,
) {
	const { _id, _creationTime, ...rest } = source;
	const ids: Id<"items">[] = [];
	for (let done = 0; done < count; done += 10)
		await t.run(async (ctx) => {
			for (let i = done; i < Math.min(count, done + 10); i++)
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
							url,
						})),
						refs: Array.from({ length: 12 }, () => ({
							kind: "issue" as const,
							provider: WIDE.repeat(40),
							externalId: WIDE.repeat(200),
							url,
							headSha: "f".repeat(40),
						})),
						callback: { urlCipher: "c".repeat(2900), host: "a.com" },
						...fields(i),
					}),
				);
		});
	return ids;
}

it("bounds the first reads across all four statuses with legacy normalized URLs", async () => {
	const t = setup(true);
	const source = await base(t);
	await bigItems(
		t,
		source,
		40,
		(i) => ({
			status: ITEM_STATUSES[i % 4],
			createdAt: START + 1,
			appKey: ITEM_STATUSES[i % 4],
		}),
		new URL("https://a.com/" + WIDE.repeat(2000)).href,
	);
	const options = await t.withIdentity(ERIC).query(api.delegation.options, {});
	expect(options.apps).toEqual(expect.arrayContaining([...ITEM_STATUSES]));
	expect(options.agents).toContainEqual(
		expect.objectContaining({ clientId: asker.client_id }),
	);
});

it("validates a save with large posts, 49 wide rules and 100 historical askers", async () => {
	const t = setup(true);
	const source = await base(t);
	if (source.origin.type !== "mcp") throw new Error("Expected MCP post");
	const origin = source.origin;
	// Only one post by this agent, 65th newest, near the picker cutoff.
	await bigItems(t, source, 80, (i) => ({
		origin: i === 15 ? { ...origin, clientId: delegate.client_id } : origin,
		status: "answered",
		createdAt: START + 1 + i,
	}));
	const apps = Array.from({ length: 100 }, (_, i) =>
		String(i).padStart(LIMITS.app, WIDE),
	);
	const askers = apps.map((_, i) => "client_" + i);
	const rule = {
		name: "New",
		answerer: {
			type: "agent" as const,
			clientId: delegate.client_id,
			name: "Studio",
		},
		allowHighMerge: false,
		match: { sections: ["choice" as const], maxTier: "low" as const, apps },
	};
	await t.run(async (ctx) => {
		for (let i = 0; i < 49; i++)
			await ctx.db.insert("delegationRules", {
				...rule,
				answerer: { type: "default", afterMinutes: 60 },
				name: "rule" + i,
				owner: ERIC.subject,
				enabled: true,
				createdAt: START,
				updatedAt: START,
			});
		for (const clientId of askers)
			await ctx.db.insert("answers", {
				owner: ERIC.subject,
				itemId: source._id,
				clientId,
				choice: "Helm",
				choiceIndex: 0,
				comment: WIDE.repeat(4000),
				checkResults: [
					{
						id: "large",
						scenario: WIDE.repeat(1000),
						expected: WIDE.repeat(1000),
						result: "problem",
						comment: WIDE.repeat(4000),
					},
				],
				via: "app",
				at: START,
				waiting: false,
				ack: { outcome: "done", result: WIDE.repeat(2000), at: START },
			});
	});
	const owner = t.withIdentity(ERIC);
	const picker = await owner.query(api.delegation.options, {});
	expect(picker.agents.map((a) => a.clientId)).toContain(delegate.client_id);
	const save = (ids: string[]) =>
		owner.action(api.delegation.save, {
			...rule,
			match: { ...rule.match, askers: ids },
		});
	await expect(save([...askers.slice(1), "unknown"])).rejects.toMatchObject({
		data: { code: "invalidInput" },
	});
	await expect(save(askers)).resolves.toBeTruthy();
	expect(await owner.query(api.delegation.list, {})).toHaveLength(50);
});

it("checks stored link length after Unicode normalization", async () => {
	const t = setup(true);
	const prefix = "https://a.com/€";
	const url = prefix + "a".repeat(LIMITS.url - new URL(prefix).href.length);
	const post = (url: string) =>
		postAs(t, asker, {
			dedupeKey: String(url.length),
			links: [{ label: "link", url }],
		});
	await expect(post(url)).resolves.toBeTruthy();
	await expect(post(url + "a")).rejects.toMatchObject({
		data: { code: "invalidInput" },
	});
});

it("returns the original legacy post only for its exact payload", async () => {
	const t = setup(true);
	const url = "https://a.com/" + "€".repeat(240);
	const links = [{ label: "link", url }];
	const refs = [{ kind: "issue", provider: "linear", externalId: "A", url }];
	const { dedupeKey, ...content } = decision();
	const { item } = await postAs(t, asker);
	const normalized = new URL(url).href;
	const stored = {
		links: [{ label: "link", url: normalized }],
		refs: [
			{
				kind: "issue" as const,
				provider: "linear",
				externalId: "A",
				url: normalized,
			},
		],
	};
	const postHash = await sha256Hex(
		canonicalJson({
			...content,
			...stored,
			section: "choice",
			blocksWork: false,
		}),
	);
	await t.run((ctx) => ctx.db.patch(item.id, { ...stored, postHash }));
	const payload = { dedupeKey, links, refs };
	await expect(
		postAs(t, asker, { ...payload, replayOnly: true }),
	).resolves.toMatchObject({ created: false, item: { id: item.id } });
	await expect(
		postAs(t, asker, { dedupeKey: "missing", replayOnly: true }),
	).rejects.toMatchObject({ data: { code: "invalidInput" } });
	await expect(postAs(t, asker, payload)).resolves.toMatchObject({
		created: false,
		item: { id: item.id },
	});
	await expect(
		postAs(t, asker, { ...payload, title: "Different" }),
	).rejects.toMatchObject({ data: { code: "dedupeKeyConflict" } });
	await expect(
		postAs(t, asker, { ...payload, dedupeKey: "new" }),
	).rejects.toMatchObject({ data: { code: "invalidInput" } });
});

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

it("gives smaller Beantwoord pages as the start of larger ones", async () => {
	const t = setup(true);
	const source = await base(t);
	// Equal update times across statuses: the newer insert comes first.
	const inserted = await bigItems(t, source, 3, (i) => ({
		status: i === 1 ? "resolved" : "answered",
		updatedAt: START + 5,
	}));
	const eric = t.withIdentity(ERIC);
	const ids = async (limit: number) =>
		(await eric.query(api.items.listAnswered, { limit })).map(
			(row) => row.item.id,
		);
	const three = await ids(3);
	expect(three).toEqual(inserted.reverse());
	expect(await ids(1)).toEqual(three.slice(0, 1));
	expect(await ids(2)).toEqual(three.slice(0, 2));
});

it("loads connections and recent posting agents with 201 large open posts", async () => {
	const t = setup(true);
	const source = await base(t);
	await bigItems(t, source, 200, () => ({ updatedAt: START + 1 }));
	const owner = t.withIdentity(ERIC);
	expect(await owner.query(api.connections.list, {})).toMatchObject({
		connections: [],
		callbackCountIncomplete: true,
	});
	expect((await owner.query(api.connections.status, {})).agents).toContainEqual(
		expect.objectContaining({
			name:
				source.origin.type === "mcp"
					? (source.origin.agent ?? source.origin.clientId)
					: "",
		}),
	);
});

it("counts direct callbacks when the full set fits", async () => {
	const t = setup(true);
	const source = await base(t);
	await bigItems(t, source, 3, () => ({}));
	expect(await t.withIdentity(ERIC).query(api.connections.list, {})).toEqual({
		connections: [],
		openItemCallbacks: 3,
	});
});

it("budgets legacy URLs, answers and deliveries together across tied default and delegate answers", async () => {
	const t = setup(true);
	const source = await base(t);
	const ids = await bigItems(
		t,
		source,
		40,
		() => ({ status: "answered", updatedAt: START }),
		new URL("https://a.com/" + WIDE.repeat(2000)).href,
	);
	for (const [i, itemId] of ids.entries())
		await t.run(async (ctx) => {
			const answerId = await ctx.db.insert("answers", {
				owner: ERIC.subject,
				itemId,
				choice: "Helm",
				choiceIndex: 0,
				via: i % 2 ? "default" : "delegate",
				at: START,
				waiting: false,
				comment: WIDE.repeat(4000),
			});
			for (let j = 0; j < 26; j++)
				await ctx.db.insert("deliveries", {
					owner: ERIC.subject,
					itemId,
					answerId,
					action: "callback.notify",
					itemCallback: j === 0,
					state: "done",
					attempts: 1,
					result: WIDE.repeat(2000),
					createdAt: START,
					updatedAt: START,
				});
		});
	const owner = t.withIdentity(ERIC);
	const newest = ids.reverse();
	for (const behalf of [false, true]) {
		const rows = await owner.query(api.items.listAnswered, { behalf });
		expect(rows.length).toBeGreaterThan(0);
		expect(rows.length).toBeLessThan(ids.length);
		expect(rows.map((row) => row.item.id)).toEqual(
			newest.slice(0, rows.length),
		);
		expect(rows.every((row) => row.deliveries.length === 26)).toBe(true);
	}
	const rows = await owner.query(api.answers.listBehalf, {});
	expect(rows.length).toBeGreaterThan(0);
	expect(rows.map((row) => row.item.id)).toEqual(newest.slice(0, rows.length));
});

it("finds the posting agent behind 100 newer wide app posts", async () => {
	const t = setup(true);
	const source = await base(t);
	await bigItems(t, source, 100, () => ({
		origin: { type: "app" },
		createdAt: START + 1,
		updatedAt: START + 1,
	}));
	const { agents } = await t
		.withIdentity(ERIC)
		.query(api.connections.status, {});
	expect(agents).toEqual([
		{
			name:
				source.origin.type === "mcp"
					? (source.origin.agent ?? source.origin.clientId)
					: "",
			lastPostedAt: source.createdAt,
		},
	]);
});

it("orders tied behalf items by item creation even when answered in reverse order", async () => {
	const t = setup(true);
	const source = await base(t);
	const ids = await bigItems(t, source, 2, () => ({
		status: "answered",
		updatedAt: START,
	}));
	await bigAnswers(t, [...ids].reverse(), "delegate", () => START);
	for (const limit of [1, 2]) {
		const rows = await t
			.withIdentity(ERIC)
			.query(api.items.listAnswered, { behalf: true, limit });
		expect(rows.map((row) => row.item.id)).toEqual(
			[...ids].reverse().slice(0, limit),
		);
	}
});
