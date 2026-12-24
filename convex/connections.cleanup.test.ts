// Cleanup operators per callback, set in Verbindingen (APP-2173,
// designs/connections/cleanup_final.md): who may set them, which agents, and
// that one user's grant never reaches another user's items.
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
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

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
		const listed = await t.withIdentity(ERIC).query(api.connections.list, {});
		expect(listed.agents).toEqual([{ clientId: OPERATOR, name: "Operator" }]);

		const on = await allow(t, id);
		expect(on.cleanupAgents).toEqual([
			{ clientId: OPERATOR, name: "Operator" },
		]);
		// Again is a no-op, not a duplicate.
		expect((await allow(t, id)).cleanupAgents).toHaveLength(1);
		const off = await allow(t, id, OPERATOR, false);
		expect(off.cleanupAgents).toBeUndefined();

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
		expect((await allow(t, id, OPERATOR, false)).cleanupAgents).toBeUndefined();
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

	it("still honours the deprecated HELM_CLEANUP_OPERATOR fallback", async () => {
		const t = setup();
		const id = await callback(t, "Factory");
		const args = await request(t, id);
		vi.stubEnv("HELM_CLEANUP_OPERATOR", `${id}:${OPERATOR}`);
		expect(
			await t.withIdentity(ERIC_OPERATOR).mutation(api.items.resolve, args),
		).toMatchObject({ status: "resolved" });
	});
});
