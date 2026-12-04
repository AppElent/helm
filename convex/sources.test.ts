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
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { renderComment } from "./deliveries";
import { encryptSecret } from "./lib/crypto";
import {
	type LinearIssue,
	linearIssueFilter,
	QUERY_LIMITS,
} from "./lib/linear";
import { pulledRow } from "./lib/pull";

const WRITE = agent("helm:read helm:write");
const NOW = Date.UTC(2026, 11, 4, 12);
const HOUR = 3_600_000;

beforeEach(() => {
	setupEnv();
	process.env.LINEAR_OAUTH_CLIENT_ID = "client";
	process.env.LINEAR_OAUTH_CLIENT_SECRET = "secret";
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	clearEnv();
	delete process.env.LINEAR_OAUTH_CLIENT_ID;
	delete process.env.LINEAR_OAUTH_CLIENT_SECRET;
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function issue(n: number, overrides: Partial<LinearIssue> = {}): LinearIssue {
	return {
		id: `uuid-${n}`,
		identifier: `ENG-${n}`,
		title: `Issue ${n}`,
		url: `https://linear.app/acme/issue/ENG-${n}`,
		createdAt: new Date(NOW - (100 - n) * HOUR).toISOString(),
		updatedAt: new Date(NOW - HOUR).toISOString(),
		priority: 2,
		estimate: null,
		state: { name: "Triage", type: "triage" },
		project: { id: "p1", name: "Gather" },
		team: { id: "t1", key: "ENG", name: "Engineering" },
		assignee: null,
		labels: { nodes: [] },
		...overrides,
	};
}

type Linear = {
	/** Issues per GraphQL filter, keyed by the filter's JSON. */
	answer: (filter: unknown) => LinearIssue[] | "fail";
	status?: number;
	/** Ids per page of the counting query (Linear's is 250). */
	pageSize?: number;
	/** What the token endpoint answers; a fresh pair when unset. */
	tokenError?: { status: number; error: string };
	/** Runs before the token endpoint answers: another run's refresh. */
	beforeToken?: () => Promise<void>;
	calls: { query: string; variables: Record<string, unknown>; auth: string }[];
	tokenCalls: URLSearchParams[];
};

/** A fake Linear: GraphQL issues by filter, comments, labels and the token endpoint. */
function stubLinear(answer: Linear["answer"] = () => []): Linear {
	const linear: Linear = { answer, calls: [], tokenCalls: [] };
	const seen = new Map<string, LinearIssue>();
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: RequestInit) => {
			if (String(url) === "https://api.linear.app/oauth/token") {
				const body = new URLSearchParams(String(init.body));
				linear.tokenCalls.push(body);
				await linear.beforeToken?.();
				if (linear.tokenError)
					return Response.json(
						{ error: linear.tokenError.error },
						{ status: linear.tokenError.status },
					);
				return Response.json({
					access_token: "fresh-token",
					refresh_token: "fresh-refresh",
					expires_in: 86_400,
				});
			}
			const { query, variables } = JSON.parse(String(init.body));
			const headers = init.headers as Record<string, string>;
			linear.calls.push({
				query,
				variables,
				auth: headers.Authorization ?? "",
			});
			if (linear.status) return new Response("no", { status: linear.status });
			if (query.includes("SourceIds")) {
				const all = linear.answer(variables.filter);
				if (all === "fail") return new Response("no", { status: 500 });
				for (const one of all) seen.set(one.id, one);
				const start = Number(variables.after ?? 0);
				const size = linear.pageSize ?? 250;
				const more = start + size < all.length;
				return Response.json({
					data: {
						issues: {
							nodes: all
								.slice(start, start + size)
								.map(({ id, createdAt }) => ({ id, createdAt })),
							pageInfo: {
								hasNextPage: more,
								endCursor: more ? String(start + size) : null,
							},
						},
					},
				});
			}
			if (query.includes("SourceIssues"))
				return Response.json({
					data: {
						issues: {
							nodes: (variables.ids as string[]).flatMap((id) => {
								const one = seen.get(id);
								return one ? [one] : [];
							}),
						},
					},
				});
			if (query.includes("commentCreate"))
				return Response.json({
					data: { commentCreate: { success: true, comment: { id: "c1" } } },
				});
			if (query.includes("issueLabels(first: 50"))
				return Response.json({
					data: {
						issue: { id: variables.id, team: { id: "t1" } },
						issueLabels: {
							nodes: [{ id: "l-ok", isGroup: false, team: null }],
						},
					},
				});
			if (query.includes("issueAddLabel"))
				return Response.json({ data: { issueAddLabel: { success: true } } });
			return Response.json({ errors: [{ message: "unknown" }] });
		}),
	);
	return linear;
}

async function connectLinear(
	t: T,
	owner = ERIC.subject,
	expiresAt = NOW + 24 * HOUR,
): Promise<Id<"connections">> {
	const [connection] = await t.mutation(internal.connections.upsertOAuth, {
		owner,
		provider: "linear",
		kinds: ["issues"],
		account: "acme",
		scopes: ["read", "write"],
		secretCipher: await encryptSecret("stored-token"),
		refreshCipher: await encryptSecret("stored-refresh"),
		tokenExpiresAt: expiresAt,
	});
	if (!connection) throw new Error("no connection");
	return connection.id;
}

async function settle(t: T) {
	await t.finishAllScheduledFunctions(vi.runAllTimers);
}

async function openRows(t: T) {
	const rows = await t.withIdentity(ERIC).query(api.items.listOpen, {});
	return rows.filter((row) => row.origin.type === "pull");
}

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
		await expect(
			t.withIdentity(STRANGER).query(api.sources.list, {}),
		).rejects.toMatchObject({ data: { code: "notAllowed" } });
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
		).rejects.toMatchObject({ data: { code: "notAllowed" } });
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
		issues = [issue(1), issue(2)];
		await t.mutation(internal.sync.tick, {});
		await settle(t);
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
		// The run fails once, so jobFailures reports it to Sentry.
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
			input: { issueId: "uuid-1", body: "[Helm] Eric: Klopt. Pak ik op" },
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
