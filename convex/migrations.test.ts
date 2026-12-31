// The deploy's migration series (convex/migrations.ts): `runAll` to
// success, and `copyCleanupGrants` (APP-2232) over callbacks before and
// after, with a second run that changes nothing.
import migrationsTest from "@convex-dev/migrations/test";
import { defineTestApp } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	agent,
	clearEnv,
	ERIC,
	postAs,
	setup,
	setupEnv,
	type T,
} from "../test/helm";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { migrations, runAll, status } from "./migrations";
import schema from "./schema";

beforeEach(() => {
	setupEnv();
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	clearEnv();
});

const OPERATOR = "https://operator.test/client.json";
const POSTER = agent("helm:read helm:write");
const ERIC_OPERATOR = agent("helm:read helm:write", ERIC.subject, OPERATOR);

function start() {
	const t = setup();
	migrationsTest.register(t);
	return t;
}

/** A callback from before APP-2232, whose list was never set. */
async function callback(t: T, name: string) {
	const { connection } = await t
		.withIdentity(ERIC)
		.action(api.connections.createCallback, {
			name,
			url: `https://${name.toLowerCase()}.example.com/hook`,
		});
	await t.run((ctx) =>
		ctx.db.patch(connection.id, { cleanupAgents: undefined }),
	);
	return connection.id;
}

/** Runs the migration through all its batches; `reset` starts it over. */
async function copy(t: T, reset = false) {
	await t.run((ctx) =>
		migrations.runOne(ctx, internal.migrations.copyCleanupGrants, { reset }),
	);
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	const [status] = await t.query(internal.migrations.status, {});
	return status;
}

async function grants(t: T, id: Id<"connections">) {
	return (await t.run((ctx) => ctx.db.get(id)))?.cleanupAgents;
}

describe("copyCleanupGrants", () => {
	it("copies the deprecated grants onto each callback once, under Helm's names", async () => {
		const t = start();
		const factory = await callback(t, "Factory");
		const quiet = await callback(t, "Quiet");
		const revoked = await callback(t, "Old");
		const chosen = await callback(t, "Chosen");
		const emptied = await callback(t, "Emptied");
		await t.run(async (ctx) => {
			await ctx.db.patch(revoked, { status: "revoked", updatedAt: 5 });
			await ctx.db.patch(chosen, {
				cleanupAgents: [{ clientId: "client_kept", name: "Kept" }],
			});
			await ctx.db.patch(emptied, { cleanupAgents: [] });
		});
		await postAs(t, ERIC_OPERATOR, { dedupeKey: "hello", agent: "Operator" });
		vi.stubEnv(
			"HELM_CLEANUP_OPERATOR",
			[factory, revoked, chosen, emptied]
				.flatMap((id) => [`${id}:${OPERATOR}`, `${id}:client_unknown`])
				.concat(`${factory}:${OPERATOR}`)
				.join(","),
		);
		const before = await t.run((ctx) => ctx.db.get(revoked));

		expect((await copy(t))?.state).toBe("success");
		expect(await grants(t, factory)).toEqual([
			{ clientId: OPERATOR, name: "Operator" },
			{ clientId: "client_unknown", name: "client_unknown" },
		]);
		expect(await grants(t, quiet)).toEqual([]);
		// A revoked callback grants nothing, and keeps its revocation date.
		expect(await t.run((ctx) => ctx.db.get(revoked))).toEqual({
			...before,
			cleanupAgents: [],
		});
		// A list chosen in Verbindingen, even an empty one, stays as it is.
		expect(await grants(t, chosen)).toEqual([
			{ clientId: "client_kept", name: "Kept" },
		]);
		expect(await grants(t, emptied)).toEqual([]);

		const log = await t.run((ctx) => ctx.db.query("audit").collect());
		expect(
			log
				.filter((row) => row.action === "cleanup.migrate")
				.map((row) => [row.actor, row.detail]),
		).toEqual([
			["helm", `${factory}:${OPERATOR}`],
			["helm", `${factory}:client_unknown`],
		]);

		// A second run changes nothing, and the variable no longer decides.
		const rows = await t.run((ctx) => ctx.db.query("connections").collect());
		expect((await copy(t, true))?.state).toBe("success");
		expect(await t.run((ctx) => ctx.db.query("connections").collect())).toEqual(
			rows,
		);
		vi.stubEnv("HELM_CLEANUP_OPERATOR", `${quiet}:${OPERATOR}`);
		expect(await grants(t, quiet)).toEqual([]);
	});

	it("keeps the copied grant working without the variable", async () => {
		const t = start();
		const id = await callback(t, "Factory");
		const { item } = await postAs(t, POSTER, {
			dedupeKey: "request",
			callback: { connectionId: id },
		});
		vi.stubEnv("HELM_CLEANUP_OPERATOR", `${id}:${OPERATOR}`);
		await copy(t);
		vi.stubEnv("HELM_CLEANUP_OPERATOR", "none");
		expect(
			await t.withIdentity(ERIC_OPERATOR).mutation(api.items.resolve, {
				itemId: item.id,
				itemVersion: item.updatedAt,
				note: "Superseded",
				outcome: "obsolete",
			}),
		).toMatchObject({ status: "resolved" });
	});

	it("is the series runAll runs", async () => {
		const t = start();
		await callback(t, "Factory");
		await t.mutation(internal.migrations.runAll, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await t.query(internal.migrations.status, {})).toMatchObject([
			{ name: "migrations:copyCleanupGrants", state: "success" },
		]);
	});
});

it("lists only the series, not a completed migration from outside it", async () => {
	const { createTest, internal: fns } = defineTestApp({
		schema,
		components: { migrations: migrationsTest },
	}).defineModules({
		migrations: {
			status,
			runAll,
			copyCleanupGrants: migrations.define({
				table: "connections",
				migrateOne: () => {},
			}),
			// A test-only stand-in for a retired migration.
			retired: migrations.define({ table: "items", migrateOne: () => {} }),
		},
	});
	const t = createTest();
	const result = await t.run((ctx) =>
		migrations.runOne(ctx, fns.migrations.retired),
	);
	expect(result.state).toBe("success");
	expect((await t.query(fns.migrations.status, {})).map((m) => m.name)).toEqual(
		["migrations:copyCleanupGrants"],
	);
});
