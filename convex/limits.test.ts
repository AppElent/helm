// Per-account limits (APP-1946): every signed-in account has its own Helm.
import { USER_LIMITS } from "@helm/core/model";
import { SOURCE_MAX_ENABLED } from "@helm/core/sources";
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
import {
	clearLinearEnv,
	connectLinear,
	NOW,
	setupLinearEnv,
	stubLinear,
} from "../test/linear";
import { api } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";

const WRITE = agent("helm:read helm:write");
const ANNA_AGENT = agent("helm:read helm:write", "user_anna", "client_anna");
const MINUTE = 60_000;

beforeEach(() => {
	setupEnv();
	setupLinearEnv();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	clearEnv();
	clearLinearEnv();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

/** Copies Eric's first posted item `count` times with the given fields. */
async function seed(
	t: T,
	count: number,
	fields: Partial<Doc<"items">> = {},
): Promise<void> {
	const { item } = await postAs(t, WRITE, { dedupeKey: "seed" });
	await t.run(async (ctx) => {
		const doc = await ctx.db.get(item.id);
		if (!doc) throw new Error("missing");
		const { _id, _creationTime, ...row } = doc;
		// The seed itself is one of the `count`.
		await ctx.db.patch(doc._id, fields);
		for (let i = 1; i < count; i++)
			await ctx.db.insert("items", {
				...row,
				...fields,
				dedupeKey: `seed-${i}`,
			});
	});
}

const PROMPT = {
	dedupeKey: "prompt-1",
	kind: "permission" as const,
	body: "rm -rf build",
	tool: "Bash",
	sessionId: "session-1",
};

describe("open posted items per account", () => {
	it("refuses one more post at the cap, and only for that account", async () => {
		const t = setup();
		await seed(t, USER_LIMITS.openPosted, { createdAt: NOW - 2 * 60 * MINUTE });
		await expect(
			postAs(t, WRITE, { dedupeKey: "one-more" }),
		).rejects.toMatchObject({ data: { code: "openItemsLimit" } });
		await expect(
			t.withIdentity(WRITE).mutation(api.prompts.post, PROMPT),
		).rejects.toMatchObject({ data: { code: "openItemsLimit" } });
		// A retry of an earlier post still returns its item.
		expect(await postAs(t, WRITE, { dedupeKey: "seed" })).toMatchObject({
			created: false,
		});
		// Anna's Helm is her own.
		expect(await postAs(t, ANNA_AGENT, { dedupeKey: "anna" })).toMatchObject({
			created: true,
		});
	});

	it("counts only open items, so closing one makes room", async () => {
		const t = setup();
		await seed(t, USER_LIMITS.openPosted, { createdAt: NOW - 2 * 60 * MINUTE });
		const [first] = await t.withIdentity(ERIC).query(api.items.listOpen, {});
		if (!first) throw new Error("missing");
		await t.withIdentity(WRITE).mutation(api.items.resolve, {
			itemId: first.id,
			outcome: "obsolete",
		});
		expect(await postAs(t, WRITE, { dedupeKey: "room" })).toMatchObject({
			created: true,
		});
	});
	it("refuses to reopen an answered item at the cap", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE, { dedupeKey: "answered" });
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		await seed(t, USER_LIMITS.openPosted, {
			createdAt: NOW - 2 * 60 * MINUTE,
		});
		await expect(
			t.withIdentity(ERIC).mutation(api.items.reopen, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "openItemsLimit" } });
	});
});

describe("posts per hour per account", () => {
	it("refuses a post after the hourly number, closed items included", async () => {
		const t = setup();
		await seed(t, USER_LIMITS.postsPerHour, {
			status: "resolved",
			createdAt: NOW - 30 * MINUTE,
		});
		await expect(
			postAs(t, WRITE, { dedupeKey: "burst" }),
		).rejects.toMatchObject({ data: { code: "postRateLimit" } });
		expect(await postAs(t, ANNA_AGENT, { dedupeKey: "anna" })).toMatchObject({
			created: true,
		});
	});

	it("takes posts again once the hour has passed", async () => {
		const t = setup();
		await seed(t, USER_LIMITS.postsPerHour, {
			status: "resolved",
			createdAt: NOW - 30 * MINUTE,
		});
		vi.setSystemTime(NOW + 31 * MINUTE);
		expect(await postAs(t, WRITE, { dedupeKey: "later" })).toMatchObject({
			created: true,
		});
	});
});

describe("enabled issue sources per account", () => {
	const SOURCE = {
		section: "new" as const,
		filter: { states: ["type:triage"] },
	};

	it("refuses one more enabled source, and still saves one turned off", async () => {
		const t = setup();
		stubLinear();
		const connectionId = await connectLinear(t);
		const eric = t.withIdentity(ERIC);
		for (let i = 0; i < SOURCE_MAX_ENABLED; i++)
			await eric.mutation(api.sources.save, {
				connectionId,
				name: `Source ${i}`,
				...SOURCE,
			});
		await expect(
			eric.mutation(api.sources.save, {
				connectionId,
				name: "One more",
				...SOURCE,
			}),
		).rejects.toMatchObject({ data: { code: "sourcesLimit" } });
		const off = await eric.mutation(api.sources.save, {
			connectionId,
			name: "Off",
			enabled: false,
			...SOURCE,
		});
		// Turning it on is refused too; editing an enabled one is not.
		await expect(
			eric.mutation(api.sources.save, {
				sourceId: off,
				connectionId,
				name: "Off",
				enabled: true,
				...SOURCE,
			}),
		).rejects.toMatchObject({ data: { code: "sourcesLimit" } });
		const [enabled] = (await eric.query(api.sources.list, {})).filter(
			(s) => s.enabled,
		);
		if (!enabled) throw new Error("missing");
		await eric.mutation(api.sources.save, {
			sourceId: enabled.id,
			connectionId,
			name: "Renamed",
			...SOURCE,
		});
		// Anna's sources are counted on their own.
		const annas = await connectLinear(t, ANNA.subject);
		await t.withIdentity(ANNA).mutation(api.sources.save, {
			connectionId: annas,
			name: "Anna's",
			...SOURCE,
		});
	});
});
