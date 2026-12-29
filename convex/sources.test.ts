import { USER_LIMITS } from "@helm/core/model";
// Issue sources and the Linear pull (APP-1096), against a fake Linear API.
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
import {
	clearLinearEnv,
	connectLinear,
	HOUR,
	issue,
	NOW,
	openRows,
	settle,
	setupLinearEnv,
	stubLinear,
} from "../test/linear";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { renderComment } from "./deliveries";
import { encryptSecret } from "./lib/crypto";
import {
	linearIssueFilter,
	linearRequest,
	QUERY_LIMITS,
	type RateGate,
	rateLimitRetryAt,
} from "./lib/linear";
import { pulledRow } from "./lib/pull";
import {
	BACKOFF_BASE_MS,
	BACKOFF_HEADER_MAX_MS,
	BACKOFF_MAX_MS,
	backoffDelay,
} from "./sync";

const WRITE = agent("helm:read helm:write");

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
 * An answered Nieuw row whose comment to Linear failed ("Niet aangekomen"),
 * with a Triaged source ready to match the issue once `triage()` runs.
 */
async function answerNotArrived(t: T) {
	let triaged = false;
	const linear = stubLinear((filter) =>
		JSON.stringify(filter).includes("triage") === !triaged ? [issue(1)] : [],
	);
	const connectionId = await connectLinear(t);
	await t.withIdentity(ERIC).mutation(api.routes.save, {
		name: "Nieuw",
		match: { section: "new" },
		actions: [{ type: "issue.comment", connectionId }],
	});
	await t.withIdentity(ERIC).mutation(api.sources.save, {
		connectionId,
		name: "Onlangs getriaged",
		section: "triaged",
		filter: { states: ["type:started"] },
	});
	await t
		.withIdentity(ERIC)
		.mutation(api.sources.save, { connectionId, ...NIEUW });
	await settle(t);
	const [row] = await openRows(t);
	if (!row) throw new Error("no row");
	await t.withIdentity(ERIC).mutation(api.items.answer, {
		itemId: row.id,
		itemVersion: row.updatedAt,
		choiceIndex: 0,
	});
	const deliveryIds = await t.run(async (ctx) => {
		const all = await ctx.db.query("deliveries").collect();
		for (const delivery of all)
			await ctx.db.patch(delivery._id, {
				state: "failed",
				nextAttemptAt: undefined,
			});
		return all.map((delivery) => delivery._id);
	});
	expect(deliveryIds.length).toBeGreaterThan(0);
	return {
		linear,
		itemId: row.id,
		deliveryIds,
		triage: () => {
			triaged = true;
		},
	};
}

const RULE = {
	section: "new" as const,
	filter: { states: ["type:triage"] },
};
const NIEUW = { name: "Nog niet getriaged", ...RULE };

describe("sources access", () => {
	it("refuses signed-out callers, strangers and connected apps", async () => {
		const t = setup();
		stubLinear();
		const connectionId = await connectLinear(t);
		await expect(t.query(api.sources.list, {})).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
		// Another account sees only its own sources, and none of Eric's.
		expect(await t.withIdentity(STRANGER).query(api.sources.list, {})).toEqual(
			[],
		);
		await expect(
			t.withIdentity(WRITE).mutation(api.sources.save, {
				connectionId,
				...NIEUW,
			}),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		await expect(
			t.action(api.sources.test, { connectionId, ...RULE }),
		).rejects.toMatchObject({ data: { code: "signInRequired" } });
		await expect(
			t.withIdentity(STRANGER).action(api.sources.options, { connectionId }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await expect(t.mutation(api.sources.syncNow, {})).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
	});

	it("uses only the owner's own connection", async () => {
		const t = setup();
		const linear = stubLinear();
		const erics = await connectLinear(t);
		await expect(
			t.withIdentity(ANNA).mutation(api.sources.save, {
				connectionId: erics,
				...NIEUW,
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await expect(
			t.withIdentity(ANNA).action(api.sources.test, {
				connectionId: erics,
				...RULE,
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		expect(linear.calls).toHaveLength(0);
		const id = await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId: erics, ...NIEUW });
		await expect(
			t.withIdentity(ANNA).mutation(api.sources.remove, { sourceId: id }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		expect(await t.withIdentity(ANNA).query(api.sources.list, {})).toEqual([]);
	});
});

describe("sync", () => {
	it("fills Nieuw within one run, and repeated runs add no duplicates", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(2), issue(1)]);
		const connectionId = await connectLinear(t);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		let rows = await openRows(t);
		expect(rows.map((r) => r.refs[0]?.externalId)).toEqual(["ENG-1", "ENG-2"]);
		expect(rows[0]).toMatchObject({
			section: "new",
			kind: "triage",
			app: "Gather",
			dedupeKey: "linear:uuid-1",
			origin: { type: "pull", externalId: "uuid-1" },
			refs: [
				{
					kind: "issue",
					provider: "linear",
					externalId: "ENG-1",
					url: "https://linear.app/acme/issue/ENG-1",
				},
			],
			waitingSince: Date.parse(issue(1).createdAt),
		});
		expect(linear.calls[0]?.auth).toBe("Bearer stored-token");
		expect(linear.calls[0]?.variables.filter).toEqual(
			linearIssueFilter({ states: ["type:triage"] }, NOW),
		);
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		rows = await openRows(t);
		expect(rows).toHaveLength(2);
		const [source] = await t.withIdentity(ERIC).query(api.sources.list, {});
		expect(source).toMatchObject({ lastCount: 2, openCount: 2 });
		expect(source?.lastSyncAt).toBeGreaterThanOrEqual(NOW);
		expect(source?.lastError).toBeUndefined();
	});

	it("closes an issue that no longer matches, and opens it again when it does", async () => {
		const t = setup();
		let issues = [issue(1), issue(2)];
		stubLinear(() => issues);
		const connectionId = await connectLinear(t);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		issues = [issue(2)];
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		expect((await openRows(t)).map((r) => r.refs[0]?.externalId)).toEqual([
			"ENG-2",
		]);
		// With Nieuw notifications on, the reopened row notifies (APP-2016).
		await t.withIdentity(ERIC).mutation(api.devices.register, {
			installationId: "install-1",
			pushToken: "ExponentPushToken[eric-phone]",
		});
		await t.withIdentity(ERIC).mutation(api.settings.update, {
			notification: { section: "new", enabled: true },
		});
		issues = [issue(1), issue(2)];
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		const pushes = await t.run(async (ctx) =>
			(await ctx.db.system.query("_scheduled_functions").collect())
				// Only first attempts: Expo is not stubbed here, so it retries.
				.filter((job) => job.name === "push:send" && job.args[0].attempt === 0)
				.map((job) =>
					job.args[0].messages.map((m: { body: string }) => m.body),
				),
		);
		expect(pushes).toEqual([[issue(1).title]]);
		expect(await openRows(t)).toHaveLength(2);
		const all = await t.run((ctx) => ctx.db.query("items").collect());
		expect(all).toHaveLength(2);
	});

	it("moves an issue between sections, and Nieuw wins over Triaged", async () => {
		const t = setup();
		let nieuw = [issue(1)];
		stubLinear((filter) =>
			JSON.stringify(filter).includes("triage") ? nieuw : [issue(1), issue(2)],
		);
		const connectionId = await connectLinear(t);
		await t.withIdentity(ERIC).mutation(api.sources.save, {
			connectionId,
			name: "Onlangs getriaged",
			section: "triaged",
			filter: { states: ["type:started"] },
			unsure: { missing: ["estimate"] },
		});
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		let rows = await openRows(t);
		expect(rows.map((r) => [r.refs[0]?.externalId, r.section])).toEqual([
			["ENG-1", "new"],
			["ENG-2", "triaged"],
		]);
		expect(rows[1]?.uncertainty).toBe("missing:estimate");
		nieuw = [];
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		rows = await openRows(t);
		expect(rows.map((r) => [r.refs[0]?.externalId, r.section])).toEqual([
			["ENG-1", "triaged"],
			["ENG-2", "triaged"],
		]);
		const items = await t.run((ctx) => ctx.db.query("items").collect());
		expect(items).toHaveLength(2);
	});

	it("keeps the rows already shown and records the error when a sync fails", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const connectionId = await connectLinear(t);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		linear.status = 500;
		vi.setSystemTime(NOW + 5 * 60_000);
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		expect(await openRows(t)).toHaveLength(1);
		const [source] = await t.withIdentity(ERIC).query(api.sources.list, {});
		expect(source?.lastError).toBe("unreachable");
		expect(source?.lastSyncAt).toBeLessThan(NOW + 5 * 60_000);
		// The run fails once, so it reaches Sentry.
		const jobs = await t.run((ctx) =>
			ctx.db.system.query("_scheduled_functions").collect(),
		);
		const failedRuns = jobs.filter(
			(job) => job.name.includes("runOwner") && job.state.kind === "failed",
		);
		expect(failedRuns).toHaveLength(1);
		vi.setSystemTime(NOW + 10 * 60_000);
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		const again = await t.run((ctx) =>
			ctx.db.system.query("_scheduled_functions").collect(),
		);
		expect(
			again.filter(
				(job) => job.name.includes("runOwner") && job.state.kind === "failed",
			),
		).toHaveLength(1);
	});

	it("marks the connection revoked when Linear refuses the token", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		linear.status = 401;
		const connectionId = await connectLinear(t);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		const [source] = await t.withIdentity(ERIC).query(api.sources.list, {});
		expect(source?.lastError).toBe("revoked");
		const { connections } = await t
			.withIdentity(ERIC)
			.query(api.connections.list, {});
		expect(connections[0]?.status).toBe("revoked");
	});

	it("refreshes an expired token and stores the new pair", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const connectionId = await connectLinear(t, ERIC.subject, NOW - HOUR);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		expect(linear.tokenCalls).toHaveLength(1);
		expect(linear.tokenCalls[0]?.get("grant_type")).toBe("refresh_token");
		expect(linear.tokenCalls[0]?.get("refresh_token")).toBe("stored-refresh");
		expect(linear.calls[0]?.auth).toBe("Bearer fresh-token");
		const row = await t.run((ctx) => ctx.db.get(connectionId));
		expect(row?.tokenExpiresAt).toBe(NOW + 86_400_000);
		expect(JSON.stringify(row)).not.toContain("fresh-token");
	});

	it("closes a source's rows when it is turned off or deleted", async () => {
		const t = setup();
		stubLinear(() => [issue(1)]);
		const connectionId = await connectLinear(t);
		const sourceId = await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		await t.withIdentity(ERIC).mutation(api.sources.save, {
			sourceId,
			connectionId,
			...NIEUW,
			enabled: false,
		});
		expect(await openRows(t)).toHaveLength(0);
		await t.withIdentity(ERIC).mutation(api.sources.save, {
			sourceId,
			connectionId,
			...NIEUW,
			enabled: true,
		});
		await settle(t);
		expect(await openRows(t)).toHaveLength(1);
		await t.withIdentity(ERIC).mutation(api.sources.remove, { sourceId });
		await settle(t);
		expect(await openRows(t)).toHaveLength(0);
		expect(await t.withIdentity(ERIC).query(api.sources.list, {})).toEqual([]);
	});

	it("leaves an answered row answered", async () => {
		const t = setup();
		stubLinear(() => [issue(1)]);
		const connectionId = await connectLinear(t);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		const [row] = await openRows(t);
		if (!row) throw new Error("no row");
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
		});
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		expect(await openRows(t)).toHaveLength(0);
	});
});

describe("sync limits and races", () => {
	it("counts every match but reads only the oldest 200 in full", async () => {
		const t = setup();
		const many = Array.from({ length: 450 }, (_, i) => issue(450 - i));
		const linear = stubLinear(() => many);
		linear.pageSize = 100;
		const connectionId = await connectLinear(t);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		const rows = await t.run((ctx) =>
			ctx.db
				.query("items")
				.filter((q) => q.eq(q.field("status"), "open"))
				.collect(),
		);
		expect(rows).toHaveLength(200);
		const keys = new Set(rows.map((r) => r.refs[0]?.externalId));
		expect(keys.has("ENG-1")).toBe(true);
		expect(keys.has("ENG-200")).toBe(true);
		expect(keys.has("ENG-201")).toBe(false);
		const detail = linear.calls.filter((c) => c.query.includes("SourceIssues"));
		expect(detail).toHaveLength(4);
		const [source] = await t.withIdentity(ERIC).query(api.sources.list, {});
		expect(source?.lastCount).toBe(450);
	});

	it("keeps each query under Linear's complexity limit", () => {
		// 0.1 per property, 1 per object, connections multiply by `first`.
		const label = 1 + 2 * 0.1 + (1 + 2 * 0.1);
		const issueCost =
			1 + 8 * 0.1 + 1.2 + 1.2 + 1.3 + 1.1 + QUERY_LIMITS.ISSUE_LABELS * label;
		expect(QUERY_LIMITS.DETAIL_PAGE * issueCost).toBeLessThan(10_000);
		expect(QUERY_LIMITS.ID_PAGE * (1 + 2 * 0.1)).toBeLessThan(10_000);
	});

	it("changes nothing when a run finds the same issues", async () => {
		const t = setup();
		stubLinear(() => [
			issue(1, {
				labels: {
					nodes: [
						{ id: "l1", name: "Bug", parent: { id: "g", name: "Soort" } },
					],
				},
			}),
		]);
		const connectionId = await connectLinear(t);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		const [before] = await openRows(t);
		vi.setSystemTime(NOW + 5 * 60_000);
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		const [after] = await openRows(t);
		expect(after?.updatedAt).toBe(before?.updatedAt);
	});

	it("keeps a failing Nieuw source's row in Nieuw while Triaged still matches", async () => {
		const t = setup();
		let nieuwFails = false;
		stubLinear((filter) =>
			JSON.stringify(filter).includes("triage")
				? nieuwFails
					? "fail"
					: [issue(1)]
				: [issue(1)],
		);
		const connectionId = await connectLinear(t);
		await t.withIdentity(ERIC).mutation(api.sources.save, {
			connectionId,
			name: "Onlangs getriaged",
			section: "triaged",
			filter: { states: ["type:started"] },
		});
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		expect((await openRows(t)).map((r) => r.section)).toEqual(["new"]);
		nieuwFails = true;
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		expect((await openRows(t)).map((r) => r.section)).toEqual(["new"]);
	});

	it("moves an answered Nieuw row to Triaged once the issue matches there", async () => {
		const t = setup();
		let triaged = false;
		stubLinear((filter) =>
			JSON.stringify(filter).includes("triage") === !triaged ? [issue(1)] : [],
		);
		const connectionId = await connectLinear(t);
		await t.withIdentity(ERIC).mutation(api.sources.save, {
			connectionId,
			name: "Onlangs getriaged",
			section: "triaged",
			filter: { states: ["type:started"] },
		});
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		const [row] = await openRows(t);
		if (!row) throw new Error("no row");
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
		});
		triaged = true;
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		expect(
			(await openRows(t)).map((r) => [r.refs[0]?.externalId, r.section]),
		).toEqual([["ENG-1", "triaged"]]);
	});

	it("keeps a row answered as often as one item may be closed when it moves (APP-1961)", async () => {
		const t = setup();
		let triaged = false;
		stubLinear((filter) =>
			JSON.stringify(filter).includes("triage") === !triaged ? [issue(1)] : [],
		);
		const connectionId = await connectLinear(t);
		await t.withIdentity(ERIC).mutation(api.sources.save, {
			connectionId,
			name: "Onlangs getriaged",
			section: "triaged",
			filter: { states: ["type:started"] },
		});
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		const [row] = await openRows(t);
		if (!row) throw new Error("no row");
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
		});
		// Nine earlier answers, each superseded by a reopen.
		await t.run(async (ctx) => {
			const [answer] = await ctx.db.query("answers").collect();
			if (!answer) throw new Error("no answer");
			const { _id, _creationTime, ...copy } = answer;
			for (let i = 1; i < USER_LIMITS.answersPerItem; i++)
				await ctx.db.insert("answers", {
					...copy,
					supersededAt: NOW,
					waiting: false,
				});
		});
		triaged = true;
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		expect(await openRows(t)).toEqual([]);
	});

	it("does not revoke when another run already refreshed the token", async () => {
		const t = setup();
		stubLinear();
		const connectionId = await connectLinear(t);
		await t.mutation(internal.sync.markRevoked, {
			connectionId,
			usedRefreshCipher: "an older refresh token",
		});
		const row = await t.run((ctx) => ctx.db.get(connectionId));
		expect(row?.status).toBe("active");
	});

	it("revokes only on invalid_grant, not on a client error", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		linear.tokenError = { status: 400, error: "invalid_client" };
		const connectionId = await connectLinear(t, ERIC.subject, NOW - HOUR);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		let row = await t.run((ctx) => ctx.db.get(connectionId));
		expect(row?.status).toBe("active");
		linear.tokenError = { status: 400, error: "invalid_grant" };
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		row = await t.run((ctx) => ctx.db.get(connectionId));
		expect(row?.status).toBe("revoked");
	});

	it("uses the token a concurrent refresh stored instead of revoking", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const connectionId = await connectLinear(t, ERIC.subject, NOW + 60_000);
		linear.tokenError = { status: 400, error: "invalid_grant" };
		linear.beforeToken = async () => {
			const row = await t.run((ctx) => ctx.db.get(connectionId));
			await t.mutation(internal.sync.storeToken, {
				connectionId,
				usedRefreshCipher: row?.refreshCipher ?? "",
				secretCipher: await encryptSecret("winner-token"),
				refreshCipher: await encryptSecret("winner-refresh"),
				tokenExpiresAt: NOW + 24 * HOUR,
			});
			linear.beforeToken = undefined;
		};
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		const row = await t.run((ctx) => ctx.db.get(connectionId));
		expect(row?.status).toBe("active");
		expect(linear.calls.find((c) => c.query.includes("SourceIds"))?.auth).toBe(
			"Bearer winner-token",
		);
		expect(await openRows(t)).toHaveLength(1);
	});

	it("does not revoke a refused refresh right at expiry", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		linear.tokenError = { status: 400, error: "invalid_grant" };
		const connectionId = await connectLinear(t, ERIC.subject, NOW + 60_000);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		const row = await t.run((ctx) => ctx.db.get(connectionId));
		expect(row?.status).toBe("active");
		const [source] = await t.withIdentity(ERIC).query(api.sources.list, {});
		expect(source?.lastError).toBe("unreachable");
	});

	it("keeps an answered row whose answer did not reach Linear", async () => {
		const t = setup();
		const { linear, triage } = await answerNotArrived(t);
		triage();
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		expect(await openRows(t)).toHaveLength(0);
		const answers = await t.run((ctx) => ctx.db.query("answers").collect());
		expect(answers[0]?.supersededAt).toBeUndefined();
		expect(linear.calls.some((c) => c.query.includes("SourceIds"))).toBe(true);
	});

	it('moves that row once "Opnieuw versturen" delivers the answer', async () => {
		const t = setup();
		const { triage, deliveryIds } = await answerNotArrived(t);
		triage();
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		expect(await openRows(t)).toHaveLength(0);
		for (const deliveryId of deliveryIds)
			await t.withIdentity(ERIC).mutation(api.deliveries.retry, { deliveryId });
		await settle(t);
		const states = await t.run(async (ctx) =>
			(await ctx.db.query("deliveries").collect()).map((d) => d.state),
		);
		expect(states.every((state) => state === "done")).toBe(true);
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		expect(
			(await openRows(t)).map((r) => [r.refs[0]?.externalId, r.section]),
		).toEqual([["ENG-1", "triaged"]]);
		const answers = await t.run((ctx) => ctx.db.query("answers").collect());
		expect(answers[0]?.supersededAt).toBeDefined();
	});

	it('moves that row at the next run after "Item heropenen"', async () => {
		const t = setup();
		const { triage, itemId } = await answerNotArrived(t);
		triage();
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		expect(await openRows(t)).toHaveLength(0);
		await t.withIdentity(ERIC).mutation(api.items.reopen, { itemId });
		expect((await openRows(t)).map((r) => r.section)).toEqual(["new"]);
		await t.mutation(internal.sync.tick, {});
		await settle(t);
		expect(
			(await openRows(t)).map((r) => [r.refs[0]?.externalId, r.section]),
		).toEqual([["ENG-1", "triaged"]]);
	});

	it("keeps $ patterns in a note as typed", () => {
		expect(
			renderComment("[Helm] {name}: {choice}. {note}", {
				name: "Eric",
				choice: "Ja",
				note: "costs $$5 and $& here",
			}),
		).toBe("[Helm] Eric: Ja. costs $$5 and $& here");
	});
});

describe("Linear rate limits (APP-1197)", () => {
	const MIN = 60_000;

	async function backoff(t: T, connectionId: Id<"connections">) {
		const row = await t.run((ctx) => ctx.db.get(connectionId));
		return { until: row?.backoffUntil, ms: row?.backoffMs };
	}

	async function failedRuns(t: T) {
		const jobs = await t.run((ctx) =>
			ctx.db.system.query("_scheduled_functions").collect(),
		);
		return jobs.filter(
			(job) => job.name.includes("runOwner") && job.state.kind === "failed",
		).length;
	}

	async function run(t: T, at: number) {
		vi.setSystemTime(at);
		await t.mutation(internal.sync.tick, {});
		await settle(t);
	}

	it("stops calling Linear, keeps the rows and waits until Linear's reset time", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1), issue(2), issue(3)]);
		linear.pageSize = 1;
		const connectionId = await connectLinear(t);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		expect(await openRows(t)).toHaveLength(3);

		const reset = NOW + 25 * MIN;
		linear.rateLimit = {
			status: 429,
			after: 1,
			headers: { "X-RateLimit-Complexity-Reset": String(reset) },
		};
		linear.calls.length = 0;
		await run(t, NOW + 5 * MIN);
		// One page went through, the next was refused, and the run stopped:
		// no third page and no detail request.
		expect(linear.calls).toHaveLength(2);
		expect(await openRows(t)).toHaveLength(3);
		const [source] = await t.withIdentity(ERIC).query(api.sources.list, {});
		expect(source?.lastError).toBe("rateLimited");
		expect(source?.lastSyncAt).toBeLessThan(NOW + 5 * MIN);
		expect((await backoff(t, connectionId)).until).toBe(reset);
		expect(await failedRuns(t)).toBe(1);

		// Until the reset time, runs do not ask Linear and report no new failure.
		linear.calls.length = 0;
		await run(t, NOW + 10 * MIN);
		await run(t, NOW + 20 * MIN);
		expect(linear.calls).toHaveLength(0);
		expect(await openRows(t)).toHaveLength(3);
		expect(await failedRuns(t)).toBe(1);

		// The first good run after it clears the error and the back-off.
		linear.rateLimit = undefined;
		await run(t, NOW + 30 * MIN);
		expect(linear.calls.length).toBeGreaterThan(0);
		const [after] = await t.withIdentity(ERIC).query(api.sources.list, {});
		expect(after?.lastError).toBeUndefined();
		expect(after?.lastSyncAt).toBeGreaterThanOrEqual(NOW + 30 * MIN);
		expect(await backoff(t, connectionId)).toEqual({
			until: undefined,
			ms: undefined,
		});
	});

	it("stops the connection's other sources in the same run", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const connectionId = await connectLinear(t);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await t.withIdentity(ERIC).mutation(api.sources.save, {
			connectionId,
			name: "Onlangs getriaged",
			section: "triaged",
			filter: { states: ["type:started"] },
		});
		await settle(t);
		// One source's id page goes through, the other source's is refused;
		// the first then skips its detail request.
		linear.rateLimit = { status: 400, after: 1 };
		linear.calls.length = 0;
		await run(t, NOW + 5 * MIN);
		const sources = await t.withIdentity(ERIC).query(api.sources.list, {});
		expect(sources.map((source) => source.lastError)).toEqual([
			"rateLimited",
			"rateLimited",
		]);
		expect(linear.calls).toHaveLength(2);
		expect(linear.calls.some((c) => c.query.includes("SourceIssues"))).toBe(
			false,
		);
	});

	it("doubles the wait without a reset time, up to an hour", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const connectionId = await connectLinear(t);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		linear.rateLimit = { status: 400 };
		let at = NOW + 5 * MIN;
		const waits: (number | undefined)[] = [];
		for (let i = 0; i < 4; i++) {
			await run(t, at);
			const { until, ms } = await backoff(t, connectionId);
			waits.push(ms);
			at = (until ?? at) + MIN;
		}
		expect(waits).toEqual([10 * MIN, 20 * MIN, 40 * MIN, 60 * MIN]);
		expect(await failedRuns(t)).toBe(1);
	});

	it("keeps the latest retry time when requests in flight are refused in any order", async () => {
		for (const order of [
			["reset", "none"],
			["none", "reset"],
		]) {
			const answers = order.map((kind) =>
				Response.json(
					{
						errors: [{ message: "slow", extensions: { code: "RATELIMITED" } }],
					},
					{
						status: 429,
						headers:
							kind === "reset"
								? { "X-RateLimit-Complexity-Reset": String(NOW + 40 * MIN) }
								: {},
					},
				),
			);
			vi.stubGlobal(
				"fetch",
				vi.fn(async () => answers.shift()),
			);
			const gate: RateGate = {};
			await Promise.allSettled([
				linearRequest("token", "query A", {}, gate),
				linearRequest("token", "query B", {}, gate),
			]);
			expect(gate.limited?.retryAt).toBe(NOW + 40 * MIN);
		}
	});

	it("reports one failure when a skipped run follows a partly refused one", async () => {
		const t = setup();
		const linear = stubLinear(() => []);
		const connectionId = await connectLinear(t);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await t.withIdentity(ERIC).mutation(api.sources.save, {
			connectionId,
			name: "Onlangs getriaged",
			section: "triaged",
			filter: { states: ["type:started"] },
		});
		await settle(t);
		const failedBefore = await failedRuns(t);
		// One source's only request goes through, the other's is refused.
		linear.rateLimit = { status: 429, after: 1 };
		await run(t, NOW + 5 * MIN);
		const errors = (await t.withIdentity(ERIC).query(api.sources.list, {})).map(
			(source) => source.lastError,
		);
		expect(errors.filter((e) => e === "rateLimited")).toHaveLength(1);
		expect(await failedRuns(t)).toBe(failedBefore + 1);
		// The next run asks nothing and adds no Sentry event.
		linear.calls.length = 0;
		await run(t, NOW + 10 * MIN);
		expect(linear.calls).toHaveLength(0);
		expect(await failedRuns(t)).toBe(failedBefore + 1);
	});

	it("starts the doubled wait at 10 minutes after a wait Linear set", async () => {
		const t = setup();
		stubLinear(() => []);
		const connectionId = await connectLinear(t);
		await t.mutation(internal.sync.markRateLimited, {
			connectionId,
			retryAt: NOW + 3 * HOUR,
		});
		expect(await backoff(t, connectionId)).toEqual({
			until: NOW + 3 * HOUR,
			ms: undefined,
		});
		vi.setSystemTime(NOW + 3 * HOUR + MIN);
		await t.mutation(internal.sync.markRateLimited, { connectionId });
		expect((await backoff(t, connectionId)).ms).toBe(BACKOFF_BASE_MS);
	});

	it("clears only the back-off a good run saw", async () => {
		const t = setup();
		stubLinear(() => []);
		const connectionId = await connectLinear(t);
		await t.mutation(internal.sync.markRateLimited, { connectionId });
		const first = await backoff(t, connectionId);
		// A newer run's longer wait is kept, not shortened or cleared.
		await t.mutation(internal.sync.markRateLimited, {
			connectionId,
			retryAt: NOW + 50 * MIN,
		});
		await t.mutation(internal.sync.markRateLimited, {
			connectionId,
			retryAt: NOW + 5 * MIN,
		});
		expect((await backoff(t, connectionId)).until).toBe(NOW + 50 * MIN);
		await t.mutation(internal.sync.clearBackoff, {
			connectionId,
			sawUntil: first.until,
		});
		expect((await backoff(t, connectionId)).until).toBe(NOW + 50 * MIN);
		await t.mutation(internal.sync.clearBackoff, {
			connectionId,
			sawUntil: NOW + 50 * MIN,
		});
		expect(await backoff(t, connectionId)).toEqual({
			until: undefined,
			ms: undefined,
		});
	});

	it("reads Linear's wait from Retry-After or a reset header, within bounds", () => {
		const headers = (h: Record<string, string>) => new Headers(h);
		expect(rateLimitRetryAt(headers({ "Retry-After": "120" }), NOW)).toBe(
			NOW + 120_000,
		);
		expect(
			rateLimitRetryAt(
				headers({
					"X-RateLimit-Requests-Reset": String(NOW + 5 * MIN),
					"X-RateLimit-Complexity-Reset": String(NOW + 9 * MIN),
				}),
				NOW,
			),
		).toBe(NOW + 9 * MIN);
		expect(
			rateLimitRetryAt(
				headers({ "X-RateLimit-Requests-Reset": String(NOW - MIN) }),
				NOW,
			),
		).toBeUndefined();
		expect(
			rateLimitRetryAt(
				headers({ "Retry-After": new Date(NOW + 2 * MIN).toUTCString() }),
				NOW,
			),
		).toBe(NOW + 2 * MIN);
		// Linear's own time stands, also past an hour; only a bad value is cut.
		expect(backoffDelay(NOW, NOW + 3 * HOUR, undefined)).toBe(3 * HOUR);
		expect(backoffDelay(NOW, NOW + 30 * HOUR, undefined)).toBe(
			BACKOFF_HEADER_MAX_MS,
		);
		expect(backoffDelay(NOW, NOW + 1000, undefined)).toBe(MIN);
		expect(backoffDelay(NOW, undefined, undefined)).toBe(BACKOFF_BASE_MS);
		expect(backoffDelay(NOW, undefined, 40 * MIN)).toBe(BACKOFF_MAX_MS);
	});
});

describe("test and options", () => {
	it("tests the unsaved form, unsure first, and stores nothing", async () => {
		const t = setup();
		stubLinear(() => [issue(1, { priority: 3 }), issue(2, { priority: 0 })]);
		const connectionId = await connectLinear(t);
		const result = await t.withIdentity(ERIC).action(api.sources.test, {
			connectionId,
			section: "triaged",
			filter: {},
			unsure: { missing: ["priority"] },
		});
		expect(result.total).toBe(2);
		expect(result.unsure).toBe(1);
		expect(result.rows.map((r) => [r.key, r.uncertainty])).toEqual([
			["ENG-2", "missing:priority"],
			["ENG-1", undefined],
		]);
		expect(await t.run((ctx) => ctx.db.query("items").collect())).toEqual([]);
		expect(await t.run((ctx) => ctx.db.query("sources").collect())).toEqual([]);
	});

	it("says when Linear does not answer or access is gone", async () => {
		const t = setup();
		const linear = stubLinear();
		const connectionId = await connectLinear(t);
		linear.status = 503;
		await expect(
			t.withIdentity(ERIC).action(api.sources.test, { connectionId, ...RULE }),
		).rejects.toMatchObject({ data: { code: "providerUnreachable" } });
		linear.status = 401;
		await expect(
			t.withIdentity(ERIC).action(api.sources.options, { connectionId }),
		).rejects.toMatchObject({ data: { code: "providerRevoked" } });
	});

	it("says Linear asks to wait when it rate-limits a manual action (APP-2203)", async () => {
		const t = setup();
		const linear = stubLinear();
		const connectionId = await connectLinear(t);
		linear.rateLimit = { status: 400 };
		await expect(
			t.withIdentity(ERIC).action(api.sources.test, { connectionId, ...RULE }),
		).rejects.toMatchObject({ data: { code: "providerRateLimited" } });
		await expect(
			t.withIdentity(ERIC).action(api.sources.options, { connectionId }),
		).rejects.toMatchObject({ data: { code: "providerRateLimited" } });
	});
});

describe("answers on issue rows", () => {
	it("comments on the Linear issue through the section's route", async () => {
		const t = setup();
		const linear = stubLinear(() => [issue(1)]);
		const connectionId = await connectLinear(t);
		await t.withIdentity(ERIC).mutation(api.profiles.ensure, {
			name: "Eric",
			locale: "nl",
		});
		await t.withIdentity(ERIC).mutation(api.routes.save, {
			name: "Nieuw",
			match: { section: "new" },
			actions: [
				{
					type: "issue.comment",
					connectionId,
					template: { nl: "[Helm] {name}: {choice}. {note}" },
				},
				{ type: "issue.label", connectionId, value: "helm-ok" },
			],
		});
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		const [row] = await openRows(t);
		if (!row) throw new Error("no row");
		await t.withIdentity(ERIC).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
			comment: "Pak ik op",
		});
		await settle(t);
		const comment = linear.calls.find((c) => c.query.includes("commentCreate"));
		expect(comment?.variables).toEqual({
			input: {
				id: expect.stringMatching(/^[0-9a-f-]{36}$/),
				issueId: "uuid-1",
				body: "[Helm] Eric: Klopt. Pak ik op",
			},
		});
		const label = linear.calls.find((c) => c.query.includes("issueAddLabel"));
		expect(label?.variables).toEqual({ id: "uuid-1", labelId: "l-ok" });
		const deliveries = await t.run((ctx) =>
			ctx.db.query("deliveries").collect(),
		);
		expect(deliveries.map((d) => [d.action, d.state])).toEqual([
			["issue.comment", "done"],
			["issue.label", "done"],
		]);
	});
});

describe("pulled rows", () => {
	it("reads App, Soort, Risico and the unsure label from the source's fields", () => {
		const row = pulledRow(
			issue(7, {
				priority: 1,
				labels: {
					nodes: [
						{ id: "a", name: "app:helm", parent: null },
						{ id: "b", name: "Bug", parent: { id: "g-type", name: "Type" } },
						{
							id: "c",
							name: "Risk high",
							parent: { id: "g-risk", name: "Risk" },
						},
						{ id: "d", name: "twijfel", parent: null },
					],
				},
			}),
			{
				section: "triaged",
				unsure: { labels: ["d"], missing: ["estimate"] },
				fields: {
					app: { from: "labelPrefix", prefix: "app:" },
					type: { labelGroup: "g-type" },
					risk: { labelGroup: "g-risk" },
				},
			},
		);
		expect(row).toMatchObject({
			app: "Helm",
			tier: "high",
			uncertainty: "label:twijfel",
			issue: { priority: "urgent", type: "Bug", state: "Triage" },
		});
	});

	it("puts no unsure reason on Nieuw rows", () => {
		const row = pulledRow(issue(1, { priority: 0 }), {
			section: "new",
			unsure: { missing: ["priority"] },
		});
		expect(row.uncertainty).toBeUndefined();
	});

	it("builds the Linear filter from every set field", () => {
		expect(
			linearIssueFilter(
				{
					team: "t1",
					labels: ["l1"],
					excludeLabels: ["l2"],
					assignee: "none",
					age: { field: "created", op: "olderThan", hours: 1 },
				},
				NOW,
			),
		).toEqual({
			and: [
				{ team: { id: { eq: "t1" } } },
				{ labels: { some: { id: { in: ["l1"] } } } },
				{ labels: { every: { id: { nin: ["l2"] } } } },
				{ state: { type: { nin: ["completed", "canceled"] } } },
				{ assignee: { null: true } },
				{ createdAt: { lt: new Date(NOW - HOUR).toISOString() } },
			],
		});
	});
});
