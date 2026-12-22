// Setup proposals (APP-1176): an agent proposes callbacks and routes, the
// user approves in the Helm app and Helm applies it all at once, or nothing.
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
import type { Id } from "./_generated/dataModel";

const AGENT = agent("helm:read helm:write", "user_eric", "client_factory");
const READ_ONLY = agent("helm:read", "user_eric", "client_factory");
const ANNAS_AGENT = agent("helm:read helm:write", "user_anna", "client_x");

beforeEach(setupEnv);
afterEach(clearEnv);

/** Eric's existing setup: one callback and one route that wakes it. */
async function existing(t: T) {
	const { connection, secret } = await t
		.withIdentity(ERIC)
		.action(api.connections.createCallback, {
			name: "OpenBot",
			url: "https://openbot.example.com/hook",
		});
	const routeId = await t.withIdentity(ERIC).mutation(api.routes.save, {
		name: "Keuzes",
		match: { section: "choice" },
		actions: [{ type: "callback.notify", connectionId: connection.id }],
	});
	return { connection, secret, routeId };
}

function proposal(
	routeId: Id<"routes">,
	_connectionId: Id<"connections">,
	overrides: Record<string, unknown> = {},
) {
	return {
		key: "setup:factory",
		title: "Set Helm up for the factory",
		why: "Only you change where answers go.",
		summary: "Adds the T3 factory callback and a test route.",
		app: "Helm",
		agent: "Factory",
		change: {
			connections: [
				{ ref: "c1", name: "T3 factory", url: "https://t3.example.com/wake" },
			],
			routes: [
				{
					op: "add" as const,
					name: "Testen",
					match: { section: "test" as const },
					actions: [
						{ type: "callback.notify" as const, connection: { ref: "c1" } },
					],
				},
				{
					op: "change" as const,
					routeId,
					actions: [
						{ type: "callback.notify" as const, connection: { ref: "c1" } },
					],
				},
			],
		},
		...overrides,
	};
}

async function propose(t: T, input: ReturnType<typeof proposal>) {
	return await t
		.withIdentity(AGENT)
		.action(api.setupProposals.propose, input as never);
}

async function table<N extends "connections" | "routes" | "answers" | "audit">(
	t: T,
	name: N,
) {
	return await t.run(async (ctx) => await ctx.db.query(name).collect());
}

describe("routes.overview (list_routes)", () => {
	it("lists routes with connection names for a reading agent, and no URL or secret", async () => {
		const t = setup();
		const { connection, secret } = await existing(t);
		const routes = await t
			.withIdentity(READ_ONLY)
			.query(api.routes.overview, {});
		expect(routes).toEqual([
			expect.objectContaining({
				name: "Keuzes",
				enabled: true,
				order: 0,
				actions: [
					{
						type: "callback.notify",
						connection: { id: connection.id, name: "OpenBot" },
					},
				],
			}),
		]);
		const text = JSON.stringify(routes);
		expect(text).not.toContain("openbot.example.com");
		expect(text).not.toContain(secret);
	});
});

describe("setupProposals.propose", () => {
	it("posts a setup item in Keuzes with Helm's own options and the snapshot", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		const result = await propose(t, proposal(routeId, connection.id));
		expect(result.created).toBe(true);
		expect(result.counts).toEqual({
			connectionsAdded: 1,
			routesAdded: 1,
			routesChanged: 1,
			routesDisabled: 0,
			total: 3,
		});
		expect(result.item).toMatchObject({
			kind: "setup",
			section: "choice",
			status: "open",
			options: [{ label: "Goedkeuren" }, { label: "Afwijzen" }],
			recommended: 0,
			origin: { type: "mcp", clientId: "client_factory", agent: "Factory" },
		});
		const card = await t
			.withIdentity(ERIC)
			.query(api.setupProposals.forItem, { itemId: result.item.id });
		expect(card).toMatchObject({
			state: "open",
			stale: null,
			before: [{ routeId, name: "Keuzes", enabled: true }],
			connectionNames: { [connection.id]: "OpenBot" },
		});
		// Proposing makes no secret and changes no connection or route.
		expect(await table(t, "connections")).toHaveLength(1);
		const [route] = await table(t, "routes");
		expect(route?.actions).toEqual([
			{ type: "callback.notify", connectionId: connection.id },
		]);
		const [log] = (await table(t, "audit")).filter(
			(row) => row.action === "setupProposed",
		);
		expect(log).toMatchObject({ actor: "agent:client_factory" });
	});

	it("is idempotent on its key and refuses the same key with another change", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		const first = await propose(t, proposal(routeId, connection.id));
		const again = await propose(t, proposal(routeId, connection.id));
		expect(again).toMatchObject({
			created: false,
			item: { id: first.item.id },
		});
		const other = proposal(routeId, connection.id);
		other.change.routes = other.change.routes.slice(0, 1);
		await expect(propose(t, other)).rejects.toMatchObject({
			data: { code: "dedupeKeyConflict" },
		});
	});

	it("refuses an empty change, another user's route and an unknown ref", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		await expect(
			propose(t, {
				...proposal(routeId, connection.id),
				change: { connections: [], routes: [] },
			}),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
		await expect(
			t.withIdentity(ANNAS_AGENT).action(api.setupProposals.propose, {
				...proposal(routeId, connection.id),
				change: { connections: [], routes: [{ op: "disable", routeId }] },
			}),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
		const unknownRef = proposal(routeId, connection.id);
		unknownRef.change.connections = [];
		await expect(propose(t, unknownRef)).rejects.toMatchObject({
			data: { code: "invalidInput" },
		});
	});

	it("refuses what a proposal may never hold: a new connection that is not a callback", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		// A ref on an issue action would mean proposing a Linear (OAuth) connection.
		await expect(
			propose(t, {
				...proposal(routeId, connection.id),
				change: {
					connections: [
						{ ref: "c1", name: "Linear", url: "https://linear.example.com" },
					],
					routes: [
						{
							op: "add",
							name: "Issues",
							match: {},
							actions: [{ type: "issue.comment", connection: { ref: "c1" } }],
						},
					],
				},
			} as never),
		).rejects.toMatchObject({ data: { code: "setupNotAllowed" } });
		expect(await table(t, "connections")).toHaveLength(1);
	});

	it("refuses a read-only agent, the app itself, and setup through post_item", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		await expect(
			t
				.withIdentity(READ_ONLY)
				.action(
					api.setupProposals.propose,
					proposal(routeId, connection.id) as never,
				),
		).rejects.toMatchObject({ data: { code: "connectedAppReadOnly" } });
		await expect(
			t
				.withIdentity(ERIC)
				.action(
					api.setupProposals.propose,
					proposal(routeId, connection.id) as never,
				),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
		await expect(
			postAs(t, AGENT, { kind: "setup", dedupeKey: "x" }),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
	});

	it("refuses a name that is already taken", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		const input = proposal(routeId, connection.id);
		input.change.connections[0] = {
			ref: "c1",
			name: "openbot",
			url: "https://t3.example.com/wake",
		};
		await expect(propose(t, input)).rejects.toMatchObject({
			data: { code: "nameTaken" },
		});
	});
});

describe("setupProposals.approve", () => {
	it("applies the whole change as the user and shows the secret once", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		const { item } = await propose(t, proposal(routeId, connection.id));
		const result = await t
			.withIdentity(ERIC)
			.action(api.setupProposals.approve, {
				itemId: item.id,
				comment: "Prima",
			});
		if (!result.applied) throw new Error("not applied");
		expect(result.secrets).toHaveLength(1);
		const [secret] = result.secrets;
		expect(secret).toMatchObject({
			name: "T3 factory",
			host: "t3.example.com",
		});
		const connections = await table(t, "connections");
		const added = connections.find((row) => row._id === secret?.connectionId);
		expect(added).toMatchObject({
			kind: "callback",
			auth: "signingSecret",
			status: "active",
			secretHint: secret?.secret.slice(-4),
		});
		expect(JSON.stringify(added)).not.toContain(secret?.secret);
		const routes = await table(t, "routes");
		expect(routes.find((r) => r._id === routeId)?.actions).toEqual([
			{ type: "callback.notify", connectionId: secret?.connectionId },
		]);
		expect(routes.find((r) => r.name === "Testen")).toMatchObject({
			order: 1,
			enabled: true,
			match: { section: "test" },
		});
		const [answer] = await table(t, "answers");
		expect(answer).toMatchObject({
			choice: "Goedkeuren",
			choiceIndex: 0,
			comment: "Prima",
			via: "app",
		});
		// The agent reads the result without any secret or URL.
		const read = await t
			.withIdentity(AGENT)
			.query(api.items.get, { itemId: item.id });
		expect(read.item.status).toBe("answered");
		expect(read.setup).toMatchObject({
			state: "applied",
			applied: {
				connections: [{ id: secret?.connectionId, name: "T3 factory" }],
				routes: [{ name: "Testen" }, { id: routeId, name: "Keuzes" }],
			},
		});
		const text = JSON.stringify(read);
		expect(text).not.toContain(secret?.secret);
		expect(text).not.toContain("t3.example.com/wake");
		// A second tap or device creates nothing.
		expect(
			await t
				.withIdentity(ERIC)
				.action(api.setupProposals.approve, { itemId: item.id }),
		).toEqual({ applied: false, reason: "itemClosed" });
		expect(await table(t, "connections")).toHaveLength(2);
	});

	it("is refused for connected apps and through the ordinary answer", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		const { item } = await propose(t, proposal(routeId, connection.id));
		await expect(
			t
				.withIdentity(AGENT)
				.action(api.setupProposals.approve, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		await expect(
			t.withIdentity(AGENT).mutation(api.items.answer, {
				itemId: item.id,
				choiceIndex: 0,
				itemVersion: item.updatedAt,
				via: "view",
			}),
		).rejects.toMatchObject({ data: { code: "openInHelm" } });
		await expect(
			t.withIdentity(ERIC).mutation(api.items.answer, {
				itemId: item.id,
				choiceIndex: 0,
				itemVersion: item.updatedAt,
			}),
		).rejects.toMatchObject({ data: { code: "openInHelm" } });
		await expect(
			t.withIdentity(AGENT).mutation(api.items.update, {
				itemId: item.id,
				patch: { options: [{ label: "Ja" }] },
			}),
		).rejects.toMatchObject({ data: { code: "setupNotAllowed" } });
		expect(await table(t, "answers")).toHaveLength(0);
	});

	it("refuses a stale proposal live and on apply, and writes nothing", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		const { item } = await propose(t, proposal(routeId, connection.id));
		await t.withIdentity(ERIC).mutation(api.routes.save, {
			routeId,
			name: "Keuzes",
			match: { section: "choice" },
			actions: [],
		});
		const card = await t
			.withIdentity(ERIC)
			.query(api.setupProposals.forItem, { itemId: item.id });
		expect(card?.stale).toMatchObject({
			reason: "routeChanged",
			name: "Keuzes",
		});
		const before = {
			connections: await table(t, "connections"),
			routes: await table(t, "routes"),
		};
		expect(
			await t
				.withIdentity(ERIC)
				.action(api.setupProposals.approve, { itemId: item.id }),
		).toEqual({ applied: false, reason: "routeChanged" });
		expect(await table(t, "connections")).toEqual(before.connections);
		expect(await table(t, "routes")).toEqual(before.routes);
		expect(await table(t, "answers")).toHaveLength(0);
		const read = await t
			.withIdentity(ERIC)
			.query(api.items.get, { itemId: item.id });
		expect(read.item.status).toBe("open");
		expect(
			(await table(t, "audit")).filter((row) => row.action === "setupRefused"),
		).toEqual([expect.objectContaining({ detail: "routeChanged" })]);
	});

	it("goes stale when a connection a kept action uses is revoked", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		// A match-only change: the route keeps its OpenBot action on apply.
		const { item } = await propose(
			t,
			proposal(routeId, connection.id, {
				change: {
					connections: [],
					routes: [{ op: "change" as const, routeId, match: {} }],
				},
			}),
		);
		await t.run(async (ctx) => {
			await ctx.db.patch(connection.id, { status: "revoked" });
		});
		const card = await t
			.withIdentity(ERIC)
			.query(api.setupProposals.forItem, { itemId: item.id });
		expect(card?.stale).toMatchObject({
			reason: "connectionChanged",
			name: "OpenBot",
		});
		const routes = await table(t, "routes");
		expect(
			await t
				.withIdentity(ERIC)
				.action(api.setupProposals.approve, { itemId: item.id }),
		).toEqual({ applied: false, reason: "connectionChanged" });
		expect(await table(t, "routes")).toEqual(routes);
	});

	it("goes stale when a proposed name is taken after the proposal", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		const { item } = await propose(t, proposal(routeId, connection.id));
		await t.withIdentity(ERIC).action(api.connections.createCallback, {
			name: "T3 Factory",
			url: "https://elsewhere.example.com/hook",
		});
		expect(
			await t
				.withIdentity(ERIC)
				.action(api.setupProposals.approve, { itemId: item.id }),
		).toEqual({ applied: false, reason: "nameTaken" });
		expect(await table(t, "routes")).toHaveLength(1);
	});
});

describe("setupProposals.reject", () => {
	it("closes the item and changes nothing, also when stale", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		const { item } = await propose(t, proposal(routeId, connection.id));
		await t.withIdentity(ERIC).mutation(api.routes.remove, { routeId });
		const answer = await t
			.withIdentity(ERIC)
			.mutation(api.setupProposals.reject, { itemId: item.id });
		expect(answer).toMatchObject({ choice: "Afwijzen", choiceIndex: 1 });
		expect(await table(t, "connections")).toHaveLength(1);
		expect(await table(t, "routes")).toHaveLength(0);
		const card = await t
			.withIdentity(ERIC)
			.query(api.setupProposals.forItem, { itemId: item.id });
		expect(card).toMatchObject({ state: "rejected", stale: null });
		await expect(
			t
				.withIdentity(ERIC)
				.mutation(api.setupProposals.reject, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });
		await expect(
			t.withIdentity(ERIC).mutation(api.items.reopen, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "itemClosed" } });
	});

	it("is refused for connected apps", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		const { item } = await propose(t, proposal(routeId, connection.id));
		await expect(
			t
				.withIdentity(AGENT)
				.mutation(api.setupProposals.reject, { itemId: item.id }),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
	});
});

describe("closed proposals (APP-1970)", () => {
	async function storedUrls(t: T) {
		const rows = await t.run((ctx) => ctx.db.query("setupProposals").collect());
		return rows.flatMap((row) => row.change.connections.map((c) => c.url));
	}

	it("keeps the full callback URL only while open", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		await propose(t, proposal(routeId, connection.id));
		expect(await storedUrls(t)).toEqual(["https://t3.example.com/wake"]);
	});

	it("keeps only the origin once approved", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		const { item } = await propose(t, proposal(routeId, connection.id));
		await t
			.withIdentity(ERIC)
			.action(api.setupProposals.approve, { itemId: item.id });
		expect(await storedUrls(t)).toEqual(["https://t3.example.com"]);
	});

	it("keeps only the origin once rejected", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		const { item } = await propose(t, proposal(routeId, connection.id));
		await t
			.withIdentity(ERIC)
			.mutation(api.setupProposals.reject, { itemId: item.id });
		expect(await storedUrls(t)).toEqual(["https://t3.example.com"]);
	});

	it("keeps only the origin once the agent resolves it", async () => {
		const t = setup();
		const { connection, routeId } = await existing(t);
		const { item } = await propose(t, proposal(routeId, connection.id));
		await t
			.withIdentity(AGENT)
			.mutation(api.items.resolve, { itemId: item.id, outcome: "obsolete" });
		expect(await storedUrls(t)).toEqual(["https://t3.example.com"]);
	});
});
