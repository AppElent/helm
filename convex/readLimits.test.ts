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
