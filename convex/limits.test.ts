// Per-account limits (APP-1946, APP-1961): every signed-in account has its own Helm.
import { USER_LIMITS } from "@helm/core/model";
import { SOURCE_MAX_ENABLED, SOURCE_MAX_TOTAL } from "@helm/core/sources";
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
import { api, internal } from "./_generated/api";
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

/**
 * Copies Eric's first posted item `count` times with the given fields. Open
 * copies get their `openPosts` marker, as a real post would.
 */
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
		if (fields.status && fields.status !== "open") {
			const marker = await ctx.db
				.query("openPosts")
				.withIndex("by_item", (q) => q.eq("itemId", doc._id))
				.unique();
			if (marker) await ctx.db.delete(marker._id);
		}
		for (let i = 1; i < count; i++) {
			const itemId = await ctx.db.insert("items", {
				...row,
				...fields,
				dedupeKey: `seed-${i}`,
			});
			if ((fields.status ?? "open") === "open")
				await ctx.db.insert("openPosts", { owner: row.owner, itemId });
		}
	});
}

/** Eric's `openPosts` markers. */
async function markers(t: T) {
	return await t.run(async (ctx) =>
		(
			await ctx.db
				.query("openPosts")
				.withIndex("by_owner", (q) => q.eq("owner", ERIC.subject))
				.collect()
		).map((row) => row.itemId),
	);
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
	/** Posts `count` items as Eric's agent and closes each one. */
	async function burst(t: T, count: number) {
		for (let i = 0; i < count; i++) {
			const { item } = await postAs(t, WRITE, { dedupeKey: `burst-${i}` });
			await t.withIdentity(WRITE).mutation(api.items.resolve, {
				itemId: item.id,
				outcome: "obsolete",
			});
		}
	}

	it("refuses a post after the hourly number, closed items included", async () => {
		const t = setup();
		await burst(t, USER_LIMITS.postsPerHour);
		await expect(
			postAs(t, WRITE, { dedupeKey: "one-more" }),
		).rejects.toMatchObject({ data: { code: "postRateLimit" } });
		// A retry of an earlier post is free.
		expect(await postAs(t, WRITE, { dedupeKey: "burst-0" })).toMatchObject({
			created: false,
		});
		expect(await postAs(t, ANNA_AGENT, { dedupeKey: "anna" })).toMatchObject({
			created: true,
		});
	});

	it("counts the posts of the last 60 minutes exactly", async () => {
		const t = setup();
		await postAs(t, WRITE, { dedupeKey: "first" });
		vi.setSystemTime(NOW + 59 * MINUTE);
		await burst(t, USER_LIMITS.postsPerHour - 1);
		// Just past the first hour, the last 60 minutes still hold 119 posts.
		vi.setSystemTime(NOW + 61 * MINUTE);
		let taken = 0;
		for (; taken < USER_LIMITS.postsPerHour; taken++) {
			const posted = await postAs(t, WRITE, { dedupeKey: `edge-${taken}` })
				.then(() => true)
				.catch(() => false);
			if (!posted) break;
		}
		expect(taken).toBe(1);
	});

	it("takes posts again once the hour has passed", async () => {
		const t = setup();
		await burst(t, USER_LIMITS.postsPerHour);
		vi.setSystemTime(NOW + 2 * 60 * MINUTE);
		expect(await postAs(t, WRITE, { dedupeKey: "later" })).toMatchObject({
			created: true,
		});
	});
});

describe("open posted item markers", () => {
	it("follow post, answer, reopen and resolve", async () => {
		const t = setup();
		const eric = t.withIdentity(ERIC);
		const { item } = await postAs(t, WRITE, { dedupeKey: "a" });
		expect(await markers(t)).toEqual([item.id]);
		await eric.mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		expect(await markers(t)).toEqual([]);
		await eric.mutation(api.items.reopen, { itemId: item.id });
		expect(await markers(t)).toEqual([item.id]);
		await t.withIdentity(WRITE).mutation(api.items.resolve, {
			itemId: item.id,
			outcome: "withdrawn",
		});
		expect(await markers(t)).toEqual([]);
	});

	it("follow a prompt through the sweep", async () => {
		const t = setup();
		const { item } = await t
			.withIdentity(WRITE)
			.mutation(api.prompts.post, PROMPT);
		expect(await markers(t)).toEqual([item.id]);
		vi.setSystemTime(NOW + 25 * 60 * MINUTE);
		expect(await t.mutation(internal.prompts.sweep, {})).toBe(1);
		expect(await markers(t)).toEqual([]);
	});

	it("leave items open before the markers out, and closing one is harmless", async () => {
		const t = setup();
		const { item } = await postAs(t, WRITE, { dedupeKey: "old" });
		await t.run(async (ctx) => {
			for (const row of await ctx.db.query("openPosts").collect())
				await ctx.db.delete(row._id);
		});
		await t.withIdentity(WRITE).mutation(api.items.resolve, {
			itemId: item.id,
			outcome: "obsolete",
		});
		expect(await markers(t)).toEqual([]);
	});
});

describe("reopen and answer", () => {
	it("ends after the answers one item may get", async () => {
		const t = setup();
		const eric = t.withIdentity(ERIC);
		const { item } = await postAs(t, WRITE, { dedupeKey: "loop" });
		for (let i = 0; i < USER_LIMITS.answersPerItem; i++) {
			const [open] = await eric.query(api.items.listOpen, {});
			if (!open) throw new Error("missing");
			await eric.mutation(api.items.answer, {
				itemId: item.id,
				itemVersion: open.updatedAt,
				choiceIndex: 0,
			});
			if (i < USER_LIMITS.answersPerItem - 1)
				await eric.mutation(api.items.reopen, { itemId: item.id });
		}
		await expect(
			eric.mutation(api.items.reopen, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "reopenLimit" } });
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

describe("rows per account", () => {
	it("refuses a source past the total, on or off", async () => {
		const t = setup();
		stubLinear();
		const connectionId = await connectLinear(t);
		const eric = t.withIdentity(ERIC);
		const SOURCE = {
			section: "new" as const,
			filter: { states: ["type:triage"] },
		};
		const first = await eric.mutation(api.sources.save, {
			connectionId,
			name: "First",
			enabled: false,
			...SOURCE,
		});
		await t.run(async (ctx) => {
			const row = await ctx.db.get(first);
			if (!row) throw new Error("missing");
			const { _id, _creationTime, ...copy } = row;
			for (let i = 1; i < SOURCE_MAX_TOTAL; i++)
				await ctx.db.insert("sources", { ...copy, name: `Copy ${i}` });
		});
		await expect(
			eric.mutation(api.sources.save, {
				connectionId,
				name: "One more",
				enabled: false,
				...SOURCE,
			}),
		).rejects.toMatchObject({ data: { code: "sourcesTotalLimit" } });
		// Editing one stays possible.
		await eric.mutation(api.sources.save, {
			sourceId: first,
			connectionId,
			name: "Renamed",
			enabled: false,
			...SOURCE,
		});
	});

	it("refuses a callback connection and a route past their caps", async () => {
		const t = setup();
		const eric = t.withIdentity(ERIC);
		const { connection } = await eric.action(api.connections.createCallback, {
			name: "Hook 0",
			url: "https://hooks.example.com/0",
		});
		await t.run(async (ctx) => {
			const row = await ctx.db.get(connection.id);
			if (!row) throw new Error("missing");
			const { _id, _creationTime, ...copy } = row;
			for (let i = 1; i < USER_LIMITS.callbacks; i++)
				await ctx.db.insert("connections", { ...copy, name: `Hook ${i}` });
		});
		await expect(
			eric.action(api.connections.createCallback, {
				name: "One more",
				url: "https://hooks.example.com/x",
			}),
		).rejects.toMatchObject({ data: { code: "callbacksLimit" } });

		const route = {
			match: { section: "merge" as const },
			actions: [
				{ type: "callback.notify" as const, connectionId: connection.id },
			],
		};
		for (let i = 0; i < USER_LIMITS.routes; i++)
			await eric.mutation(api.routes.save, { name: `Route ${i}`, ...route });
		await expect(
			eric.mutation(api.routes.save, { name: "One more", ...route }),
		).rejects.toMatchObject({ data: { code: "routesLimit" } });
	});

	it("refuses a delegation rule past the cap", async () => {
		const t = setup();
		const delegate = agent("helm:write", ERIC.subject, "client_delegate");
		await postAs(t, delegate, { dedupeKey: "delegate", agent: "Studio" });
		const eric = t.withIdentity(ERIC);
		const draft = {
			name: "Design",
			answerer: {
				type: "agent" as const,
				clientId: delegate.client_id,
				name: "Studio",
			},
			match: { sections: ["design" as const], maxTier: "low" as const },
			allowHighMerge: false,
		};
		const id = await eric.action(api.delegation.save, draft);
		await t.run(async (ctx) => {
			const row = await ctx.db.get(id);
			if (!row) throw new Error("missing");
			const { _id, _creationTime, ...copy } = row;
			for (let i = 1; i < USER_LIMITS.rules; i++)
				await ctx.db.insert("delegationRules", { ...copy, name: `Rule ${i}` });
		});
		await expect(
			eric.action(api.delegation.save, { ...draft, name: "One more" }),
		).rejects.toMatchObject({ data: { code: "rulesLimit" } });
	});

	it("brings an account already past the device cap back to it", async () => {
		const t = setup();
		const eric = t.withIdentity(ERIC);
		await eric.mutation(api.devices.register, { installationId: "first" });
		await t.run(async (ctx) => {
			const [row] = await ctx.db.query("devices").collect();
			if (!row) throw new Error("missing");
			const { _id, _creationTime, ...copy } = row;
			// The newest rows first, so the oldest falls outside a short read.
			for (let i = USER_LIMITS.devices + 1; i >= 1; i--)
				await ctx.db.insert("devices", {
					...copy,
					installationId: `old-${i}`,
					lastSeenAt: NOW - i * MINUTE,
				});
		});
		vi.setSystemTime(NOW + MINUTE);
		await eric.mutation(api.devices.register, { installationId: "new" });
		const ids = await t.run(async (ctx) =>
			(await ctx.db.query("devices").collect()).map(
				(row) => row.installationId,
			),
		);
		expect(ids).toHaveLength(USER_LIMITS.devices);
		expect(ids).toContain("new");
		expect(ids).not.toContain(`old-${USER_LIMITS.devices + 1}`);
	});

	it("keeps the devices seen most recently", async () => {
		const t = setup();
		const eric = t.withIdentity(ERIC);
		for (let i = 0; i <= USER_LIMITS.devices; i++) {
			vi.setSystemTime(NOW + i * MINUTE);
			await eric.mutation(api.devices.register, {
				installationId: `install-${i}`,
			});
		}
		const ids = await t.run(async (ctx) =>
			(await ctx.db.query("devices").collect()).map(
				(row) => row.installationId,
			),
		);
		expect(ids).toHaveLength(USER_LIMITS.devices);
		expect(ids).not.toContain("install-0");
	});
});

describe("sync requests", () => {
	async function runs(t: T) {
		return await t.run(async (ctx) =>
			(await ctx.db.system.query("_scheduled_functions").collect())
				.filter((job) => job.name.includes("runOwner"))
				// Seconds after NOW (convex-test adds a millisecond).
				.map((job) => Math.round((job.scheduledTime - NOW) / 1000)),
		);
	}

	it("run one at a time, and start the one asked for meanwhile after it", async () => {
		const t = setup();
		const owner = ERIC.subject;
		const startedAt = await t.mutation(internal.sync.beginRun, { owner });
		expect(startedAt).toBe(NOW);
		// The cron and the app ask while it runs: no second run starts.
		expect(await t.mutation(internal.sync.beginRun, { owner })).toBeNull();
		await t.withIdentity(ERIC).mutation(api.sources.syncNow, {});
		expect(await runs(t)).toEqual([]);
		// A run taken over as dead does not end the one going now.
		await t.mutation(internal.sync.finishRun, { owner, startedAt: NOW - 1 });
		expect(await runs(t)).toEqual([]);
		await t.mutation(internal.sync.finishRun, { owner, startedAt: NOW });
		expect(await runs(t)).toEqual([USER_LIMITS.syncCooldownMs / 1000]);
		expect(await t.mutation(internal.sync.beginRun, { owner })).not.toBeNull();
	});

	it("do not start a queued run for an account that deleted its data", async () => {
		const t = setup();
		await t.run(async (ctx) => {
			await ctx.db.insert("accountDeletions", {
				owner: ERIC.subject,
				deletedAt: NOW,
			});
		});
		expect(
			await t.mutation(internal.sync.beginRun, { owner: ERIC.subject }),
		).toBeNull();
		expect(await t.run((ctx) => ctx.db.query("usage").collect())).toEqual([]);
	});

	it("count the cool-down from when a late run started", async () => {
		const t = setup();
		const owner = ERIC.subject;
		await t.withIdentity(ERIC).mutation(api.sources.syncNow, {});
		vi.setSystemTime(NOW + 50_000);
		const startedAt = await t.mutation(internal.sync.beginRun, { owner });
		if (startedAt === null) throw new Error("not started");
		await t.withIdentity(ERIC).mutation(api.sources.syncNow, {});
		await t.mutation(internal.sync.finishRun, { owner, startedAt });
		expect((await runs(t)).at(-1)).toBe(50 + USER_LIMITS.syncCooldownMs / 1000);
	});

	it("put the cron and the app on one schedule", async () => {
		const t = setup();
		stubLinear();
		const connectionId = await connectLinear(t);
		await t.run(async (ctx) => {
			await ctx.db.insert("sources", {
				owner: ERIC.subject,
				connectionId,
				kind: "issueQuery",
				name: "Nieuw",
				enabled: true,
				section: "new",
				filter: { states: ["type:triage"] },
				createdAt: NOW,
				updatedAt: NOW,
			});
		});
		await t.mutation(internal.sync.tick, {});
		await t.withIdentity(ERIC).mutation(api.sources.syncNow, {});
		expect(await runs(t)).toEqual([0, USER_LIMITS.syncCooldownMs / 1000]);
	});

	it("start at most one run per cool-down, and never lose a request", async () => {
		const t = setup();
		const eric = t.withIdentity(ERIC);
		await eric.mutation(api.sources.syncNow, {});
		expect(await runs(t)).toEqual([0]);
		// Inside the cool-down: one run at its end, then nothing more.
		vi.setSystemTime(NOW + 10_000);
		await eric.mutation(api.sources.syncNow, {});
		await eric.mutation(api.sources.syncNow, {});
		expect(await runs(t)).toEqual([0, USER_LIMITS.syncCooldownMs / 1000]);
		// After the cool-down a request runs at once again.
		vi.setSystemTime(NOW + 3 * USER_LIMITS.syncCooldownMs);
		await eric.mutation(api.sources.syncNow, {});
		expect(await runs(t)).toHaveLength(3);
		expect((await runs(t)).at(-1)).toBe(
			(3 * USER_LIMITS.syncCooldownMs) / 1000,
		);
	});
});
