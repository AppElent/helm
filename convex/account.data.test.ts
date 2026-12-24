// Delete Helm data and export it (APP-1953).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	ANNA,
	agent,
	clearEnv,
	ERIC,
	STRANGER,
	sessionToken,
	setup,
	setupEnv,
	stubClerkJwks,
	type T,
} from "../test/helm";
import { api, internal } from "./_generated/api";
import type { TableNames } from "./_generated/dataModel";
import { ACCOUNT_TABLES, OWNED_TABLES } from "./lib/accountData";
import { audit } from "./lib/items";

beforeEach(() => {
	setupEnv();
	stubClerkJwks();
});
afterEach(() => {
	clearEnv();
	vi.unstubAllGlobals();
});

const SECRETS = [
	"proposed-token",
	"secret-cipher",
	"url-cipher",
	"refresh-cipher",
	"callback-cipher",
	"push-token",
	"live-token",
	"public-key",
	"request-id",
	"install-1",
	"claim-1",
];

/** One row in every table the owner has, with secrets where they live. */
async function seed(t: T, owner: string, rows = 1) {
	await t.run(async (ctx) => {
		const now = Date.now();
		await ctx.db.insert("profiles", {
			clerkUserId: owner,
			name: `${owner} name`,
			locale: "nl",
			createdAt: now,
		});
		const connectionId = await ctx.db.insert("connections", {
			owner,
			kind: "callback",
			provider: "webhook",
			auth: "signingSecret",
			name: "Agent",
			urlCipher: "url-cipher",
			secretCipher: "secret-cipher",
			refreshCipher: "refresh-cipher",
			keyVersion: 1,
			secretHint: "abcd",
			status: "active",
			createdAt: now,
			updatedAt: now,
		});
		await ctx.db.insert("sources", {
			owner,
			connectionId,
			kind: "issueQuery",
			name: "Triage",
			enabled: true,
			filter: {},
			section: "triaged",
			cursor: "provider-cursor",
			createdAt: now,
			updatedAt: now,
		});
		const routeId = await ctx.db.insert("routes", {
			owner,
			name: "Notify",
			match: {},
			actions: [{ type: "callback.notify", connectionId }],
			order: 0,
			enabled: true,
			createdAt: now,
			updatedAt: now,
		});
		const ruleId = await ctx.db.insert("delegationRules", {
			owner,
			name: "Low",
			answerer: { type: "default", afterMinutes: 60 },
			match: { sections: ["design"], maxTier: "low" },
			allowHighMerge: false,
			enabled: true,
			createdAt: now,
			updatedAt: now,
		});
		await ctx.db.insert("settings", {
			owner,
			notifications: [],
			liveActivity: false,
			quietHours: { enabled: false, from: "22:00", to: "07:30" },
			hiddenSections: [],
			updatedAt: now,
		});
		await ctx.db.insert("devices", {
			owner,
			installationId: "install-1",
			name: "iPhone",
			pushToken: "push-token",
			liveActivityToken: "live-token",
			publicKey: "public-key",
			registeredAt: now,
			updatedAt: now,
			lastSeenAt: now,
		});
		await ctx.db.insert("usage", {
			owner,
			recentPosts: [now],
			syncAt: now,
		});
		for (let i = 0; i < rows; i++) {
			const itemId = await ctx.db.insert("items", {
				owner,
				origin: { type: "mcp", clientId: "client_t3" },
				section: "design",
				kind: "choice",
				title: `Item ${i}`,
				options: [{ label: "Yes" }],
				links: [],
				refs: [],
				callback: { urlCipher: "callback-cipher", host: "agent.example" },
				blocksWork: false,
				dedupeKey: `key-${i}`,
				postHash: "post-hash",
				status: "answered",
				createdAt: now,
				updatedAt: now,
			});
			await ctx.db.insert("openPosts", { owner, itemId });
			const answerId = await ctx.db.insert("answers", {
				owner,
				itemId,
				choice: "Yes",
				choiceIndex: 0,
				via: "app",
				at: now,
				waiting: true,
			});
			await ctx.db.insert("deliveries", {
				owner,
				answerId,
				itemId,
				action: "callback.notify",
				itemCallback: true,
				state: "pending",
				attempts: 0,
				claimId: "claim-1",
				createdAt: now,
				updatedAt: now,
			});
			await ctx.db.insert("audit", {
				owner,
				actor: "user",
				action: "answered",
				itemId,
				at: now,
			});
			if (i > 0) continue;
			await ctx.db.insert("notes", {
				owner,
				itemId,
				text: "Waarom zo?",
				at: now,
				waiting: true,
				clientId: "client_t3",
			});
			await ctx.db.insert("threadStarts", {
				owner,
				itemId,
				connectionId,
				state: "pending",
				requestId: "request-id",
				attempts: 1,
				requestedAt: now,
				createdAt: now,
				updatedAt: now,
			});
			await ctx.db.insert("setupProposals", {
				owner,
				itemId,
				change: {
					connections: [
						{
							ref: "c1",
							name: "Hook",
							url: "https://hooks.example.com/proposed-token",
						},
					],
					routes: [{ op: "disable", routeId }],
				},
				before: [],
				snapshot: { routes: [], connections: [] },
				state: "open",
				clientId: "client_t3",
				createdAt: now,
				updatedAt: now,
			});
			await ctx.db.insert("ruleReviews", {
				owner,
				itemId,
				ruleId,
				week: "2026-W51",
				stats: { answered: 1, reversed: 0, quietWeeks: 0 },
				before: { sections: ["design"], maxTier: "med" },
				proposal: {
					op: "narrow",
					match: { sections: ["design"], maxTier: "low" },
					reason: { by: "tier", count: 1 },
				},
				ruleUpdatedAt: now,
				state: "open",
				createdAt: now,
				updatedAt: now,
			});
		}
	});
}

/** How many rows `owner` has in each owned table. */
async function counts(t: T, owner: string) {
	return await t.run(async (ctx) => {
		const all: Partial<Record<TableNames, number>> = {};
		for (const table of OWNED_TABLES) {
			const treatment = ACCOUNT_TABLES[table];
			all[table] = (await treatment.owned(ctx.db, owner).collect()).length;
		}
		return all;
	});
}

async function exportAll(t: T, identity: typeof ERIC) {
	const client = t.withIdentity(identity);
	const tables: Record<string, unknown[]> = {};
	let cursor: { table: string; cursor: string | null } | undefined;
	for (let page = 0; page < 100; page++) {
		const result = await client.query(api.account.exportPage, {
			expectedSubject: identity.subject,
			cursor,
		});
		tables[result.table] = [...(tables[result.table] ?? []), ...result.rows];
		if (!result.next) return tables;
		cursor = result.next;
	}
	throw new Error("export did not end");
}

describe("account data registry", () => {
	it("covers every owned table, profiles last", () => {
		expect(OWNED_TABLES).toHaveLength(18);
		// A row goes before its edits: an edit in flight never finds a row
		// whose edits are gone (APP-1326).
		expect(OWNED_TABLES.indexOf("pullEdits")).toBeGreaterThan(
			OWNED_TABLES.indexOf("items"),
		);
		expect(OWNED_TABLES.at(-1)).toBe("profiles");
		expect(OWNED_TABLES.slice(0, 2)).toEqual(["sources", "connections"]);
	});
});

describe("account.exportPage", () => {
	it("refuses signed-out callers and connected apps", async () => {
		const t = setup();
		await expect(
			t.query(api.account.exportPage, { expectedSubject: ERIC.subject }),
		).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
		// Every signed-in account has its own Helm (APP-1946): a newcomer
		// exports only their own, empty, data.
		expect(
			await t
				.withIdentity(STRANGER)
				.query(api.account.exportPage, { expectedSubject: STRANGER.subject }),
		).toMatchObject({ rows: [] });
		await expect(
			t
				.withIdentity(agent("helm:read helm:write"))
				.query(api.account.exportPage, { expectedSubject: ERIC.subject }),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		await expect(
			t.withIdentity(ERIC).query(api.account.exportPage, {
				expectedSubject: ERIC.subject,
				cursor: { table: "jobFailureWatch", cursor: null },
			}),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
	});

	it("exports every owned table of the caller only, without secrets", async () => {
		const t = setup();
		await seed(t, ERIC.subject, 3);
		await seed(t, ANNA.subject);
		const tables = await exportAll(t, ERIC);
		expect(Object.keys(tables)).toEqual(OWNED_TABLES);
		expect(tables.items).toHaveLength(3);
		expect(tables.answers).toHaveLength(3);
		expect(tables.notes).toEqual([
			expect.objectContaining({ text: "Waarom zo?" }),
		]);
		expect(tables.profiles).toEqual([
			expect.objectContaining({ name: "user_eric name", locale: "nl" }),
		]);
		expect(tables.connections?.[0]).toMatchObject({ secretHint: "abcd" });
		expect(tables.items?.[0]).toMatchObject({
			callback: { host: "agent.example" },
		});
		const text = JSON.stringify(tables);
		for (const secret of SECRETS) expect(text).not.toContain(secret);
		expect(text).not.toContain('user_eric"');
		expect(text).not.toContain("user_anna");
		expect(text).not.toContain("provider-cursor");
		expect(text).not.toContain("post-hash");
	});

	it("refuses a page for another account than the one exporting", async () => {
		const t = setup();
		await seed(t, ERIC.subject);
		await seed(t, ANNA.subject);
		await expect(
			t.withIdentity(ANNA).query(api.account.exportPage, {
				expectedSubject: ERIC.subject,
				cursor: { table: "profiles", cursor: null },
			}),
		).rejects.toMatchObject({ data: { code: "accountChanged" } });
	});

	it("pages a table larger than one page", async () => {
		const t = setup();
		await seed(t, ERIC.subject, 150);
		const tables = await exportAll(t, ERIC);
		expect(tables.items).toHaveLength(150);
		expect(tables.audit).toHaveLength(150);
	});
});

describe("account.deleteData", () => {
	it("refuses signed-out callers, connected apps and another account", async () => {
		const t = setup();
		const token = await sessionToken({});
		const args = { expectedSubject: ERIC.subject, sessionToken: token };
		await expect(t.action(api.account.deleteData, args)).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
		await expect(
			t.withIdentity(STRANGER).action(api.account.deleteData, args),
		).rejects.toMatchObject({ data: { code: "accountChanged" } });
		await expect(
			t
				.withIdentity(agent("helm:read helm:write"))
				.action(api.account.deleteData, args),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		await seed(t, ANNA.subject);
		// Signed in as Anna, but the screen showed Eric: nothing is deleted.
		await expect(
			t.withIdentity(ANNA).action(api.account.deleteData, args),
		).rejects.toMatchObject({ data: { code: "accountChanged" } });
		expect((await counts(t, ANNA.subject)).items).toBe(1);
	});

	it("needs a sign-in in the last five minutes", async () => {
		const t = setup();
		await seed(t, ERIC.subject);
		const eric = t.withIdentity(ERIC);
		for (const token of [
			await sessionToken({ fva: [12, -1] }),
			await sessionToken({ sub: ANNA.subject }),
			"not-a-token",
		])
			await expect(
				eric.action(api.account.deleteData, {
					expectedSubject: ERIC.subject,
					sessionToken: token,
				}),
			).rejects.toMatchObject({ data: { code: "recentSignInRequired" } });
		expect((await counts(t, ERIC.subject)).profiles).toBe(1);
	});

	it("deletes every row of the caller and leaves another account untouched", async () => {
		const t = setup();
		await seed(t, ERIC.subject, 2);
		await seed(t, ANNA.subject, 2);
		const anna = await counts(t, ANNA.subject);
		const result = await t.withIdentity(ERIC).action(api.account.deleteData, {
			expectedSubject: ERIC.subject,
			sessionToken: await sessionToken({}),
		});
		expect(result).toEqual({ done: true });
		const left = await counts(t, ERIC.subject);
		for (const table of OWNED_TABLES) expect(left[table]).toBe(0);
		expect(await counts(t, ANNA.subject)).toEqual(anna);
		// A second run finds nothing and is done.
		expect(
			await t.withIdentity(ERIC).action(api.account.deleteData, {
				expectedSubject: ERIC.subject,
				sessionToken: await sessionToken({}),
			}),
		).toEqual({ done: true });
	});

	it("stops after a bounded run and resumes where it stopped", async () => {
		const t = setup();
		// 4 rows per item: 1 600 rows of items, answers, deliveries and audit,
		// more than one call's 25 batches of 200 would delete at 5 000.
		await seed(t, ERIC.subject, 1300);
		const eric = t.withIdentity(ERIC);
		const run = async () =>
			await eric.action(api.account.deleteData, {
				expectedSubject: ERIC.subject,
				sessionToken: await sessionToken({}),
			});
		expect(await run()).toEqual({ done: false });
		expect((await counts(t, ERIC.subject)).profiles).toBe(1);
		expect(await run()).toEqual({ done: true });
		const left = await counts(t, ERIC.subject);
		for (const table of OWNED_TABLES) expect(left[table]).toBe(0);
	});
});

describe("after deletion (accountDeletions)", () => {
	async function deleted() {
		const t = setup();
		await seed(t, ERIC.subject);
		await seed(t, ANNA.subject);
		expect(
			await t.withIdentity(ERIC).action(api.account.deleteData, {
				expectedSubject: ERIC.subject,
				sessionToken: await sessionToken({}),
			}),
		).toEqual({ done: true });
		return t;
	}

	it("tells every client, and refuses writes from open apps and agents", async () => {
		const t = await deleted();
		const eric = t.withIdentity(ERIC);
		expect(await eric.query(api.profiles.viewer, {})).toMatchObject({
			status: "allowed",
			profile: null,
			deleted: true,
		});
		const refused = { data: { code: "accountDeleted" } };
		await expect(
			eric.mutation(api.profiles.ensure, { locale: "nl" }),
		).rejects.toMatchObject(refused);
		await expect(
			eric.mutation(api.devices.register, {
				installationId: "phone-queued",
				pushToken: "queued-push-token",
			}),
		).rejects.toMatchObject(refused);
		await expect(
			eric.mutation(api.settings.update, { hiddenSections: ["design"] }),
		).rejects.toMatchObject(refused);
		await expect(
			t.mutation(internal.connections.upsertOAuth, {
				owner: ERIC.subject,
				provider: "github",
				kinds: ["issues", "code"],
				scopes: [],
				secretCipher: "late-oauth-cipher",
			}),
		).rejects.toMatchObject(refused);
		await expect(
			t.withIdentity(agent("helm:read helm:write")).action(api.items.post, {
				dedupeKey: "after-delete",
				kind: "choice",
				title: "Pick",
				agent: "T3",
			} as never),
		).rejects.toMatchObject(refused);
		const left = await counts(t, ERIC.subject);
		for (const table of OWNED_TABLES) expect(left[table]).toBe(0);
		// Anna is not affected.
		expect(
			await t.withIdentity(ANNA).query(api.profiles.viewer, {}),
		).toMatchObject({ deleted: false });
	});

	it("starts again only from the app, with an empty Helm", async () => {
		const t = await deleted();
		await expect(
			t
				.withIdentity(agent("helm:read helm:write"))
				.mutation(api.profiles.restart, { locale: "nl", deletedAt: 0 }),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		const eric = t.withIdentity(ERIC);
		const viewer = await eric.query(api.profiles.viewer, {});
		const deletedAt = viewer.status === "allowed" ? viewer.deletedAt : 0;
		expect(deletedAt).toEqual(expect.any(Number));
		await eric.mutation(api.profiles.restart, {
			locale: "en",
			name: "Eric",
			deletedAt: deletedAt ?? 0,
		});
		expect(await eric.query(api.profiles.viewer, {})).toMatchObject({
			deleted: false,
			profile: { locale: "en", name: "Eric" },
		});
		await eric.mutation(api.settings.update, { hiddenSections: ["design"] });
		expect((await counts(t, ERIC.subject)).items).toBe(0);
	});

	it("never lets a delayed restart clear a newer deletion", async () => {
		const t = await deleted();
		const eric = t.withIdentity(ERIC);
		await expect(
			eric.mutation(api.profiles.restart, { locale: "nl", deletedAt: 1 }),
		).rejects.toMatchObject({ data: { code: "accountDeleted" } });
		expect(await eric.query(api.profiles.viewer, {})).toMatchObject({
			deleted: true,
			profile: null,
		});
	});

	it("keeps no audit row logged after deletion", async () => {
		const t = await deleted();
		await t.run(async (ctx) => {
			await audit(ctx, {
				owner: ERIC.subject,
				actor: "agent:late",
				action: "delegateRefused",
				detail: "notFound",
			});
			await audit(ctx, {
				owner: ANNA.subject,
				actor: "agent:late",
				action: "delegateRefused",
			});
		});
		expect((await counts(t, ERIC.subject)).audit).toBe(0);
		expect((await counts(t, ANNA.subject)).audit).toBeGreaterThan(0);
	});
});

describe("large rows", () => {
	it("stops a deletion batch by size, not only by row count", async () => {
		const t = setup();
		await t.run(async (ctx) => {
			for (let i = 0; i < 4; i++)
				await ctx.db.insert("audit", {
					owner: ERIC.subject,
					actor: "user",
					action: "big",
					detail: "x".repeat(900_000),
					at: i,
				});
		});
		expect(
			await t.withIdentity(ERIC).mutation(internal.account.deleteBatch, {
				expectedSubject: ERIC.subject,
			}),
		).toEqual({ done: false });
		expect((await counts(t, ERIC.subject)).audit).toBe(2);
	});
});
