// The "T3-start" switch on a callback in Verbindingen (APP-1209,
// designs/connections/t3-start_final.md): mark, unmark, move, revoked and
// another owner's connection.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	ANNA,
	agent,
	clearEnv,
	ERIC,
	STRANGER,
	setup,
	setupEnv,
	type T,
} from "../test/helm";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

beforeEach(setupEnv);
afterEach(clearEnv);

async function callback(t: T, name: string, who = ERIC) {
	const { connection } = await t
		.withIdentity(who)
		.action(api.connections.createCallback, {
			name,
			url: `https://${name.toLowerCase()}.example.com/hook`,
		});
	return connection.id;
}

async function purposes(t: T, who = ERIC) {
	const { connections } = await t
		.withIdentity(who)
		.query(api.connections.list, {});
	return Object.fromEntries(connections.map((c) => [c.id, c.purpose]));
}

async function connected(t: T, who = ERIC) {
	return (await t.withIdentity(who).query(api.threadStarts.list, {})).connected;
}

async function revoke(t: T, id: Id<"connections">) {
	await t.run(async (ctx) => {
		await ctx.db.patch(id, { status: "revoked" });
	});
}

describe("connections.setThreadStart", () => {
	it("marks and unmarks the caller's callback", async () => {
		const t = setup();
		const id = await callback(t, "OpenBot");
		expect(await connected(t)).toBe(false);

		const marked = await t
			.withIdentity(ERIC)
			.mutation(api.connections.setThreadStart, { connectionId: id, on: true });
		expect(marked.purpose).toBe("threadStart");
		expect(await connected(t)).toBe(true);

		// Turning it on again changes nothing.
		await t
			.withIdentity(ERIC)
			.mutation(api.connections.setThreadStart, { connectionId: id, on: true });
		expect(await purposes(t)).toEqual({ [id]: "threadStart" });

		const unmarked = await t
			.withIdentity(ERIC)
			.mutation(api.connections.setThreadStart, {
				connectionId: id,
				on: false,
			});
		expect(unmarked.purpose).toBeUndefined();
		expect(await connected(t)).toBe(false);
	});

	it("moves the mark when a second callback is turned on, and back for undo", async () => {
		const t = setup();
		const first = await callback(t, "OpenBot");
		const second = await callback(t, "T3");
		const eric = t.withIdentity(ERIC);
		await eric.mutation(api.connections.setThreadStart, {
			connectionId: first,
			on: true,
		});
		await eric.mutation(api.connections.setThreadStart, {
			connectionId: second,
			on: true,
		});
		expect(await purposes(t)).toEqual({
			[first]: undefined,
			[second]: "threadStart",
		});
		// Undo: the previous one is turned on again.
		await eric.mutation(api.connections.setThreadStart, {
			connectionId: first,
			on: true,
		});
		expect(await purposes(t)).toEqual({
			[first]: "threadStart",
			[second]: undefined,
		});
	});

	it("refuses a revoked callback, and clears a revoked T3 start once another is chosen", async () => {
		const t = setup();
		const first = await callback(t, "OpenBot");
		const second = await callback(t, "T3");
		const eric = t.withIdentity(ERIC);
		await eric.mutation(api.connections.setThreadStart, {
			connectionId: first,
			on: true,
		});
		await revoke(t, first);
		// A revoked T3 start keeps its mark ("was T3-start") but does not count.
		expect((await purposes(t))[first]).toBe("threadStart");
		expect(await connected(t)).toBe(false);
		await expect(
			eric.mutation(api.connections.setThreadStart, {
				connectionId: first,
				on: true,
			}),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });

		await eric.mutation(api.connections.setThreadStart, {
			connectionId: second,
			on: true,
		});
		expect(await purposes(t)).toEqual({
			[first]: undefined,
			[second]: "threadStart",
		});
		expect(await connected(t)).toBe(true);
	});

	it("touches only the caller's own callbacks", async () => {
		const t = setup();
		const erics = await callback(t, "OpenBot");
		const annas = await callback(t, "Anna", ANNA);
		await t.withIdentity(ANNA).mutation(api.connections.setThreadStart, {
			connectionId: annas,
			on: true,
		});
		await expect(
			t.withIdentity(ANNA).mutation(api.connections.setThreadStart, {
				connectionId: erics,
				on: true,
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await expect(
			t.withIdentity(ERIC).mutation(api.connections.setThreadStart, {
				connectionId: annas,
				on: false,
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		// Eric's mark does not move Anna's.
		await t.withIdentity(ERIC).mutation(api.connections.setThreadStart, {
			connectionId: erics,
			on: true,
		});
		expect(await purposes(t, ANNA)).toEqual({ [annas]: "threadStart" });
		expect(await purposes(t)).toEqual({ [erics]: "threadStart" });
	});

	it("refuses other kinds, signed-out callers, strangers and connected apps", async () => {
		const t = setup();
		const id = await callback(t, "OpenBot");
		const issues = await t.run(
			async (ctx) =>
				await ctx.db.insert("connections", {
					owner: "user_eric",
					kind: "issues",
					provider: "linear",
					auth: "oauth",
					name: "Linear",
					status: "active",
					scopes: [],
					createdAt: Date.now(),
					updatedAt: Date.now(),
				}),
		);
		await expect(
			t.withIdentity(ERIC).mutation(api.connections.setThreadStart, {
				connectionId: issues,
				on: true,
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await expect(
			t.mutation(api.connections.setThreadStart, {
				connectionId: id,
				on: true,
			}),
		).rejects.toMatchObject({ data: { code: "signInRequired" } });
		await expect(
			t.withIdentity(STRANGER).mutation(api.connections.setThreadStart, {
				connectionId: id,
				on: true,
			}),
		).rejects.toMatchObject({ data: { code: "notAllowed" } });
		await expect(
			t
				.withIdentity(agent("helm:read helm:write"))
				.mutation(api.connections.setThreadStart, {
					connectionId: id,
					on: true,
				}),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		expect(await purposes(t)).toEqual({ [id]: undefined });
	});
});
