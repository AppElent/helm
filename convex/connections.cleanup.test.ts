// Cleanup operators per callback, set in Verbindingen (APP-2173,
// designs/connections/cleanup_final.md): who may set them, which agents, and
// that one user's grant never reaches another user's items.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { modules } from "../test/convexModules";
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
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import * as agents from "./lib/agents";
import schema from "./schema";

beforeEach(setupEnv);
afterEach(() => {
	vi.unstubAllEnvs();
	clearEnv();
});

const OPERATOR = "https://operator.test/client.json";
const POSTER = agent("helm:read helm:write");
const ERIC_OPERATOR = agent("helm:read helm:write", ERIC.subject, OPERATOR);
const ANNA_POSTER = agent("helm:read helm:write", ANNA.subject, "client_anna");
const ANNA_OPERATOR = agent("helm:read helm:write", ANNA.subject, OPERATOR);
const notFound = { data: { code: "notFound" } };
const invalid = { data: { code: "invalidInput" } };

async function callback(t: T, name: string, who = ERIC) {
	const { connection } = await t
		.withIdentity(who)
		.action(api.connections.createCallback, {
			name,
			url: `https://${name.toLowerCase()}.example.com/hook`,
		});
	return connection.id;
}

/**
 * A callback from before APP-2232, whose list was never set; new callbacks
 * start with an empty one.
 */
async function legacyCallback(t: T) {
	const id = await callback(t, "Factory");
	expect((await t.run((ctx) => ctx.db.get(id)))?.cleanupAgents).toEqual([]);
	await t.run((ctx) => ctx.db.patch(id, { cleanupAgents: undefined }));
	return id;
}

/** The operator posts once, so Helm knows it as one of `who`'s agents. */
async function knownOperator(t: T, identity = ERIC_OPERATOR) {
	await postAs(t, identity, { dedupeKey: "operator-hello", agent: "Operator" });
}

async function allow(
	t: T,
	connectionId: Id<"connections">,
	clientId = OPERATOR,
	on = true,
	who = ERIC,
) {
	return await t
		.withIdentity(who)
		.mutation(api.connections.setCleanupAgent, { connectionId, clientId, on });
}

/** An agent's open request on Eric's callback, and how to retire it. */
async function request(t: T, connectionId: Id<"connections">, who = POSTER) {
	const { item } = await postAs(t, who, {
		dedupeKey: "request",
		callback: { connectionId },
	});
	return {
		itemId: item.id,
		itemVersion: item.updatedAt,
		note: "Superseded",
		outcome: "obsolete" as const,
	};
}

describe("connections.setCleanupAgent", () => {
	it("lists the agents, allows one with Helm's name for it and stops it again", async () => {
		const t = setup();
		const id = await callback(t, "Factory");
		await knownOperator(t);
		expect(
			await t.withIdentity(ERIC).query(api.connections.cleanupAgents, {}),
		).toEqual([{ clientId: OPERATOR, name: "Operator" }]);

		const on = await allow(t, id);
		expect(on.cleanupAgents).toEqual([
			{ clientId: OPERATOR, name: "Operator" },
		]);
		// Again is a no-op, not a duplicate.
		expect((await allow(t, id)).cleanupAgents).toHaveLength(1);
		const off = await allow(t, id, OPERATOR, false);
		expect(off.cleanupAgents).toEqual([]);

		const log = await t.run((ctx) => ctx.db.query("audit").collect());
		expect(
			log
				.filter((row) => row.action.startsWith("cleanup."))
				.map((row) => [row.actor, row.action, row.detail]),
		).toEqual([
			["user", "cleanup.allow", `${id}:${OPERATOR}`],
			["user", "cleanup.stop", `${id}:${OPERATOR}`],
		]);
	});

	it("can revoke a grant even if the agent scan fails", async () => {
		const t = setup();
		const id = await callback(t, "Factory");
		await knownOperator(t);
		await allow(t, id);
		const scan = vi
			.spyOn(agents, "recentAgents")
			.mockRejectedValue(new Error("scan failed"));
		try {
			expect((await allow(t, id, OPERATOR, false)).cleanupAgents).toEqual([]);
			expect(scan).not.toHaveBeenCalled();
		} finally {
			scan.mockRestore();
		}
	});

	it("lists the agents for the Helm app only, never for an agent", async () => {
		const t = setup();
		await knownOperator(t);
		await expect(
			t.query(api.connections.cleanupAgents, {}),
		).rejects.toMatchObject({ data: { code: "signInRequired" } });
		await expect(
			t.withIdentity(ERIC_OPERATOR).query(api.connections.cleanupAgents, {}),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		// Anna sees none of Eric's agents.
		expect(
			await t.withIdentity(ANNA).query(api.connections.cleanupAgents, {}),
		).toEqual([]);
	});

	it("is for the Helm app only, never for an agent", async () => {
		const t = setup();
		const id = await callback(t, "Factory");
		await knownOperator(t);
		const args = { connectionId: id, clientId: OPERATOR, on: true };
		await expect(
			t.mutation(api.connections.setCleanupAgent, args),
		).rejects.toMatchObject({ data: { code: "signInRequired" } });
		for (const identity of [ERIC_OPERATOR, POSTER])
			await expect(
				t
					.withIdentity(identity)
					.mutation(api.connections.setCleanupAgent, args),
			).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
	});

	it("refuses an unknown agent, another owner's callback and a revoked one, but always stops", async () => {
		const t = setup();
		const id = await callback(t, "Factory");
		await knownOperator(t);
		await expect(allow(t, id, "client_unknown")).rejects.toMatchObject(invalid);
		await expect(allow(t, id, OPERATOR, true, ANNA)).rejects.toMatchObject(
			notFound,
		);
		await allow(t, id);
		await t.run((ctx) => ctx.db.patch(id, { status: "revoked" }));
		await expect(allow(t, id, "client_t3")).rejects.toMatchObject(invalid);
		expect((await allow(t, id, OPERATOR, false)).cleanupAgents).toEqual([]);
	});

	it("only applies to callbacks", async () => {
		const t = setup();
		await knownOperator(t);
		const issues = await t.run((ctx) =>
			ctx.db.insert("connections", {
				owner: ERIC.subject,
				kind: "issues",
				provider: "linear",
				auth: "oauth",
				name: "Linear",
				status: "active",
				createdAt: 0,
				updatedAt: 0,
			}),
		);
		await expect(allow(t, issues)).rejects.toMatchObject(notFound);
	});
});

describe("cleaning up with a grant from Verbindingen", () => {
	it("lets the allowed agent retire another agent's request on that callback", async () => {
		const t = setup();
		const id = await callback(t, "Factory");
		await knownOperator(t);
		const args = await request(t, id);
		const cleanup = t.withIdentity(ERIC_OPERATOR);
		await expect(
			cleanup.mutation(api.items.resolve, args),
		).rejects.toMatchObject(notFound);
		await allow(t, id);
		expect(await cleanup.mutation(api.items.resolve, args)).toMatchObject({
			status: "resolved",
		});
	});

	it("is not carried to another callback of the same owner", async () => {
		const t = setup();
		const factory = await callback(t, "Factory");
		const other = await callback(t, "Other");
		await knownOperator(t);
		await allow(t, factory);
		const args = await request(t, other);
		await expect(
			t.withIdentity(ERIC_OPERATOR).mutation(api.items.resolve, args),
		).rejects.toMatchObject(notFound);
	});

	it("never lets one user's grant touch another user's items", async () => {
		const t = setup();
		const eric = await callback(t, "Factory");
		const anna = await callback(t, "Factory", ANNA);
		// Anna allows the operator client on her own callback.
		await knownOperator(t, ANNA_OPERATOR);
		await allow(t, anna, OPERATOR, true, ANNA);
		const args = await request(t, eric);
		// The same client acting for Eric has no grant from Eric…
		await expect(
			t.withIdentity(ERIC_OPERATOR).mutation(api.items.resolve, args),
		).rejects.toMatchObject(notFound);
		// …and acting for Anna it cannot reach Eric's item at all.
		await expect(
			t.withIdentity(ANNA_OPERATOR).mutation(api.items.resolve, args),
		).rejects.toMatchObject(notFound);
		// Eric cannot point his request at Anna's callback either.
		await expect(
			postAs(t, POSTER, { dedupeKey: "x", callback: { connectionId: anna } }),
		).rejects.toMatchObject({ data: { code: "callbackInvalid" } });
		// Anna's grant works for Anna's own items only.
		const annaArgs = await request(t, anna, ANNA_POSTER);
		await t.withIdentity(ANNA_OPERATOR).mutation(api.items.resolve, annaArgs);
		const ericOpen = await t.withIdentity(ERIC).query(api.items.listOpen, {});
		expect(ericOpen.map((item) => item.id)).toEqual([args.itemId]);
		// Eric cannot change Anna's grant.
		await expect(allow(t, anna, OPERATOR, false)).rejects.toMatchObject(
			notFound,
		);
	});

	it("shows the deprecated grants as on, and a switch turned off overrides them", async () => {
		const t = setup();
		const id = await legacyCallback(t);
		await knownOperator(t);
		vi.stubEnv("HELM_CLEANUP_OPERATOR", ` other:x, ${id}:${OPERATOR} ,${id}:`);
		const listed = await t.withIdentity(ERIC).query(api.connections.list, {});
		// `list` names a deprecated grant by its client id; the switch takes
		// Helm's name for the agent from `cleanupAgents`.
		expect(listed.connections[0]?.cleanupAgents).toEqual([
			{ clientId: OPERATOR, name: OPERATOR },
		]);
		const args = await request(t, id);
		const off = await allow(t, id, OPERATOR, false);
		expect(off.cleanupAgents).toEqual([]);
		await expect(
			t.withIdentity(ERIC_OPERATOR).mutation(api.items.resolve, args),
		).rejects.toMatchObject(notFound);
		// Turning it on again works from the callback's own list.
		await allow(t, id);
		vi.stubEnv("HELM_CLEANUP_OPERATOR", "none");
		expect(
			await t.withIdentity(ERIC_OPERATOR).mutation(api.items.resolve, args),
		).toMatchObject({ status: "resolved" });
	});

	it("keeps a revoked callback's revocation date when a grant is removed", async () => {
		const t = setup();
		const id = await callback(t, "Factory");
		await knownOperator(t);
		await allow(t, id);
		await t.run((ctx) => ctx.db.patch(id, { status: "revoked", updatedAt: 5 }));
		const off = await allow(t, id, OPERATOR, false);
		expect(off.updatedAt).toBe(5);
	});

	it("bounds the client id and says when a callback has too many operators", async () => {
		const t = setup();
		const id = await callback(t, "Factory");
		await expect(allow(t, id, "x".repeat(3000))).rejects.toMatchObject(invalid);
		await expect(allow(t, id, "")).rejects.toMatchObject(invalid);
		await knownOperator(t);
		await t.run((ctx) =>
			ctx.db.patch(id, {
				cleanupAgents: Array.from({ length: 20 }, (_, i) => ({
					clientId: `client_${i}`,
					name: `Agent ${i}`,
				})),
			}),
		);
		await expect(allow(t, id)).rejects.toMatchObject({
			data: { code: "cleanupAgentsLimit" },
		});
	});

	it("still honours the deprecated HELM_CLEANUP_OPERATOR fallback", async () => {
		const t = setup();
		const id = await legacyCallback(t);
		const args = await request(t, id);
		vi.stubEnv("HELM_CLEANUP_OPERATOR", `${id}:${OPERATOR}`);
		expect(
			await t.withIdentity(ERIC_OPERATOR).mutation(api.items.resolve, args),
		).toMatchObject({ status: "resolved" });
	});
});

describe("a large history", () => {
	/** Copies of `template` with `status` and the given fields, ten per write. */
	async function copies(
		t: T,
		template: Id<"items">,
		count: number,
		status: "open" | "answered" | "resolved" | "withdrawn",
		fields: (i: number) => Record<string, unknown> = () => ({}),
	) {
		for (let from = 0; from < count; from += 10)
			await t.run(async (ctx) => {
				const row = await ctx.db.get(template);
				if (!row) throw new Error("no template");
				const { _id, _creationTime, ...rest } = row;
				for (let i = from; i < Math.min(count, from + 10); i++)
					await ctx.db.insert("items", {
						...rest,
						dedupeKey: `${status}-${i}`,
						status,
						createdAt: rest.createdAt - count + i,
						...fields(i),
					});
			});
	}
	// 20,000 CJK characters are 60 KB, the summary another 12 KB.
	const large = () => ({
		details: "答".repeat(20_000),
		summary: "问".repeat(4_000),
	});

	it("keeps Verbindingen, the switches and the picker within Convex's read limit", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		const id = await callback(t, "Factory");
		await knownOperator(t);
		const { item } = await postAs(t, POSTER, { dedupeKey: "template" });
		// About 13 MB open and 4 MB of each closed status.
		await copies(t, item.id, 181, "open", large);
		for (const status of ["answered", "resolved", "withdrawn"] as const)
			await copies(t, item.id, 60, status, large);
		const eric = t.withIdentity(ERIC);
		expect(
			(await eric.query(api.connections.list, {})).connections,
		).toHaveLength(1);
		expect(
			(await eric.query(api.connections.cleanupAgents, {})).map(
				(agent) => agent.clientId,
			),
		).toContain(OPERATOR);
		expect((await allow(t, id)).cleanupAgents).toHaveLength(1);
		expect(await eric.query(api.delegation.options, {})).toMatchObject({
			agents: expect.any(Array),
		});
	}, 120_000);

	it("lets every agent the switches offer be allowed", async () => {
		const t = setup();
		const id = await callback(t, "Factory");
		const { item } = await postAs(t, POSTER, { dedupeKey: "template" });
		// The oldest of 101 open posts is the only one from this client.
		await copies(t, item.id, 101, "open", (i) =>
			i === 0
				? { origin: { type: "mcp", clientId: "client_old", agent: "Old" } }
				: {},
		);
		const offered = await t
			.withIdentity(ERIC)
			.query(api.connections.cleanupAgents, {});
		for (const { clientId } of offered)
			expect(
				(await allow(t, id, clientId)).cleanupAgents?.map((a) => a.clientId),
			).toContain(clientId);
	});

	it("keeps an agent whose only post was just resolved in the picker", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		const { item } = await postAs(t, POSTER, { dedupeKey: "template" });
		await copies(t, item.id, 70, "open", large);
		await copies(t, item.id, 1, "resolved", () => ({
			origin: { type: "mcp", clientId: "client_done", agent: "Done" },
		}));
		const { agents } = await t
			.withIdentity(ERIC)
			.query(api.delegation.options, {});
		expect(agents.map((agent) => agent.clientId)).toContain("client_done");
	}, 120_000);
});
