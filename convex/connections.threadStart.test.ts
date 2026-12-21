// The "T3-start" switch on a callback in Verbindingen (APP-1209,
// designs/connections/t3-start_final.md): mark, unmark, move, revoked and
// another owner's connection.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

beforeEach(setupEnv);
afterEach(() => {
	vi.useRealTimers();
	clearEnv();
});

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

async function revoke(t: T, id: Id<"connections">, updatedAt = Date.now()) {
	await t.run(async (ctx) => {
		await ctx.db.patch(id, { status: "revoked", updatedAt });
	});
}

async function updatedAt(t: T, id: Id<"connections">) {
	return await t.run(async (ctx) => (await ctx.db.get(id))?.updatedAt);
}

describe("connections.setThreadStart", () => {
	it("marks and unmarks the caller's callback", async () => {
		const t = setup();
		const id = await callback(t, "OpenBot");
		expect(await connected(t)).toBe(false);

		const marked = await t
			.withIdentity(ERIC)
			.mutation(api.connections.setThreadStart, { connectionId: id, on: true });
		expect(marked.connection.purpose).toBe("threadStart");
		expect(marked.replaced).toBeNull();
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
		expect(unmarked.connection.purpose).toBeUndefined();
		// Turning off names this one, so the toast's undo turns it back on.
		expect(unmarked.replaced?.id).toBe(id);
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

	it("names the callback it replaced, even when switches follow each other quickly", async () => {
		// A marked; B and C are turned on before the client sees B's result.
		// Each call reports the one it took the mark from, so the last toast
		// names B and its undo goes back to B, not to A (APP-1209 review).
		const t = setup();
		const a = await callback(t, "OpenBot");
		const b = await callback(t, "T3");
		const c = await callback(t, "Third");
		const eric = t.withIdentity(ERIC);
		await eric.mutation(api.connections.setThreadStart, {
			connectionId: a,
			on: true,
		});
		const toB = await eric.mutation(api.connections.setThreadStart, {
			connectionId: b,
			on: true,
		});
		const toC = await eric.mutation(api.connections.setThreadStart, {
			connectionId: c,
			on: true,
		});
		expect(toB.replaced).toMatchObject({ id: a, name: "OpenBot" });
		expect(toC.replaced).toMatchObject({ id: b, name: "T3" });
		expect(toC.connection.id).toBe(c);
	});

	it("reports a move even when no mark was rendered yet", async () => {
		const t = setup();
		const b = await callback(t, "OpenBot");
		const c = await callback(t, "T3");
		const eric = t.withIdentity(ERIC);
		const toB = await eric.mutation(api.connections.setThreadStart, {
			connectionId: b,
			on: true,
		});
		const toC = await eric.mutation(api.connections.setThreadStart, {
			connectionId: c,
			on: true,
		});
		expect(toB.replaced).toBeNull();
		expect(toC.replaced?.id).toBe(b);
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
		const revokedAt = Date.now() - 86_400_000;
		await revoke(t, first, revokedAt);
		// A revoked T3 start keeps its mark ("was T3-start") but does not count.
		expect((await purposes(t))[first]).toBe("threadStart");
		expect(await connected(t)).toBe(false);
		await expect(
			eric.mutation(api.connections.setThreadStart, {
				connectionId: first,
				on: true,
			}),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });

		const moved = await eric.mutation(api.connections.setThreadStart, {
			connectionId: second,
			on: true,
		});
		expect(await purposes(t)).toEqual({
			[first]: undefined,
			[second]: "threadStart",
		});
		// A revoked T3 start was not live: no move toast, nothing to undo to.
		expect(moved.replaced).toBeNull();
		// Its `updatedAt` is the revocation date clients show: left as it was.
		expect(await updatedAt(t, first)).toBe(revokedAt);
		expect(await connected(t)).toBe(true);
	});

	it("keeps the revocation date when a revoked T3 start is turned off", async () => {
		// The switch was rendered before the callback was revoked.
		const t = setup();
		const id = await callback(t, "OpenBot");
		const eric = t.withIdentity(ERIC);
		await eric.mutation(api.connections.setThreadStart, {
			connectionId: id,
			on: true,
		});
		const revokedAt = Date.now() - 86_400_000;
		await revoke(t, id, revokedAt);
		const off = await eric.mutation(api.connections.setThreadStart, {
			connectionId: id,
			on: false,
		});
		expect(off.replaced).toBeNull();
		expect(await purposes(t)).toEqual({ [id]: undefined });
		expect(await updatedAt(t, id)).toBe(revokedAt);
	});

	describe("undo (expect)", () => {
		async function three() {
			const t = setup();
			const a = await callback(t, "OpenBot");
			const b = await callback(t, "T3");
			const c = await callback(t, "Third");
			const set = (
				connectionId: Id<"connections">,
				on: boolean,
				expect?: string,
			) =>
				t.withIdentity(ERIC).mutation(api.connections.setThreadStart, {
					connectionId,
					on,
					expect,
				});
			const live = async () =>
				Object.entries(await purposes(t))
					.filter(([, purpose]) => purpose)
					.map(([id]) => id);
			await set(a, true);
			return { t, a, b, c, set, live };
		}

		it("undoes a move and a turn-off while nothing changed since", async () => {
			const { a, b, set, live } = await three();
			const moved = await set(b, true);
			expect((await set(a, true, moved.mark)).applied).toBe(true);
			expect(await live()).toEqual([a]);
			const off = await set(a, false);
			expect((await set(a, true, off.mark)).applied).toBe(true);
			expect(await live()).toEqual([a]);
		});

		it("still undoes after a delivery went out to a callback", async () => {
			const { t, a, b, set, live } = await three();
			const moved = await set(b, true);
			await t.run((ctx) => ctx.db.patch(b, { lastUsedAt: Date.now() }));
			expect((await set(a, true, moved.mark)).applied).toBe(true);
			expect(await live()).toEqual([a]);
		});

		it("changes nothing once a newer save moved the mark", async () => {
			const { a, b, c, set, live } = await three();
			const moved = await set(b, true);
			await set(c, true);
			expect(await set(a, true, moved.mark)).toMatchObject({
				applied: false,
				replaced: null,
			});
			expect(await live()).toEqual([c]);
		});

		it("changes nothing once the mark moved away and came back", async () => {
			const { a, b, c, set, live } = await three();
			const moved = await set(b, true);
			await set(c, true);
			await set(b, true);
			expect((await set(a, true, moved.mark)).applied).toBe(false);
			expect(await live()).toEqual([b]);
		});

		it("changes nothing after a turn-off once another was turned on, or on and off", async () => {
			const { a, b, set, live } = await three();
			const off = await set(a, false);
			await set(b, true);
			expect((await set(a, true, off.mark)).applied).toBe(false);
			expect(await live()).toEqual([b]);
			await set(b, false);
			expect((await set(a, true, off.mark)).applied).toBe(false);
			expect(await live()).toEqual([]);
		});

		it("changes nothing once the mark was turned off, revoked or removed after a move", async () => {
			const { t, a, b, set, live } = await three();
			const toB = await set(b, true);
			await set(b, false);
			expect((await set(a, true, toB.mark)).applied).toBe(false);
			expect(await live()).toEqual([]);

			await set(a, true);
			const again = await set(b, true);
			const at = await updatedAt(t, b);
			await revoke(t, b, at);
			expect((await set(a, true, again.mark)).applied).toBe(false);
			expect(await live()).toEqual([b]);

			await t.run((ctx) => ctx.db.patch(b, { status: "active" }));
			await t.run((ctx) => ctx.db.delete(b));
			expect((await set(a, true, again.mark)).applied).toBe(false);
			expect(await live()).toEqual([]);
		});
	});

	describe("undo after another change to the callbacks, all in one millisecond", () => {
		async function pair() {
			vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
			const t = setup();
			const eric = t.withIdentity(ERIC);
			const a = await callback(t, "OpenBot");
			const b = await callback(t, "T3");
			const set = (
				connectionId: Id<"connections">,
				on: boolean,
				expect?: string,
			) =>
				eric.mutation(api.connections.setThreadStart, {
					connectionId,
					on,
					expect,
				});
			await set(a, true);
			return { t, eric, a, b, set };
		}

		it("changes nothing once the newest callback was turned on, off and removed", async () => {
			const { t, eric, a, b, set } = await pair();
			const off = await set(a, false);
			await set(b, true);
			await set(b, false);
			await eric.mutation(api.connections.remove, { connectionId: b });
			expect((await set(a, true, off.mark)).applied).toBe(false);
			expect(await purposes(t)).toEqual({ [a]: undefined });
		});

		it("keeps a revoked callback's date when another one is removed", async () => {
			const { t, eric, a, b } = await pair();
			await revoke(t, a, 1_000);
			await eric.mutation(api.connections.remove, { connectionId: b });
			expect(await updatedAt(t, a)).toBe(1_000);
		});

		// APP-1563: a revoked callback that gets a new secret is active again. Its
		// revocation and the removal of a newer callback must not bring back a
		// mark an old undo still holds.
		const revokeAt = (t: T, id: Id<"connections">, now: number) => {
			vi.setSystemTime(now);
			return t.mutation(internal.sync.markRevoked, { connectionId: id });
		};

		it("changes nothing once the callback was revoked, another removed and the secret replaced", async () => {
			const { t, eric, a, b, set } = await pair();
			const off = await set(a, false);
			const offAt = (await updatedAt(t, a)) ?? 0;
			await set(b, true);
			await set(b, false);
			// The clock catches up to just below the turn-off's stamp.
			await revokeAt(t, a, offAt - 1);
			await eric.mutation(api.connections.remove, { connectionId: b });
			await eric.action(api.connections.rotateSecret, { connectionId: a });
			expect((await set(a, true, off.mark)).applied).toBe(false);
			expect(await purposes(t)).toEqual({ [a]: undefined });
		});

		it("changes nothing when the other callback was removed before the revocation", async () => {
			const { t, eric, a, b, set } = await pair();
			const off = await set(a, false);
			const offAt = (await updatedAt(t, a)) ?? 0;
			await set(b, true);
			await set(b, false);
			await eric.mutation(api.connections.remove, { connectionId: b });
			await revokeAt(t, a, offAt - 1);
			await eric.action(api.connections.rotateSecret, { connectionId: a });
			expect((await set(a, true, off.mark)).applied).toBe(false);
			expect(await purposes(t)).toEqual({ [a]: undefined });
		});

		it("changes nothing once a newer callback that carried the mark's date was removed", async () => {
			// Turning off a revoked T3 start stamps nothing: its mark carries the
			// date of another callback, which then goes.
			const { t, eric, a, b, set } = await pair();
			await revokeAt(t, a, Date.now());
			await eric.mutation(api.connections.rename, {
				connectionId: b,
				name: "T3 Code",
			});
			const off = await set(a, false);
			await eric.mutation(api.connections.remove, { connectionId: b });
			await eric.action(api.connections.rotateSecret, { connectionId: a });
			expect((await set(a, true, off.mark)).applied).toBe(false);
			expect(await purposes(t)).toEqual({ [a]: undefined });
		});

		it("dates a revocation as it happens, after every earlier change", async () => {
			const { t, a, b, set } = await pair();
			await set(b, true);
			const before = Math.max(
				(await updatedAt(t, a)) ?? 0,
				(await updatedAt(t, b)) ?? 0,
			);
			await revokeAt(t, a, Date.now());
			expect(await updatedAt(t, a)).toBe(before + 1);
		});

		it("changes nothing once a callback was renamed, added or got a new secret", async () => {
			const { t, eric, a, b, set } = await pair();
			const changes = [
				() =>
					eric.mutation(api.connections.rename, {
						connectionId: b,
						name: "T3 Code",
					}),
				() => callback(t, "Third"),
				() => eric.action(api.connections.rotateSecret, { connectionId: b }),
			];
			for (const change of changes) {
				await set(a, true);
				const moved = await set(b, true);
				await change();
				expect((await set(a, true, moved.mark)).applied).toBe(false);
				expect((await purposes(t))[b]).toBe("threadStart");
			}
		});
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
