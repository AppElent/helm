// The dev test identity's Linear limit (APP-1500): sources, sync, the
// pickers, comments and labels, against a fake Linear API. Field edits are
// in sources.edit.test.ts.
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
import {
	clearLinearEnv,
	connectLinear,
	issue,
	type Linear,
	NOW,
	openRows,
	settle,
	setupLinearEnv,
	stubLinear,
} from "../test/linear";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { linearConfinement } from "./lib/confine";

const TESTER = { subject: "user_test", issuer: "https://clerk.test" };
const TESTER_AGENT = agent("helm:read helm:write", "user_test");
const TEST_TEAM = "11111111-2222-4333-8444-555555555555";
const OTHER_TEAM = "99999999-8888-4777-8666-555555555555";
const VARIABLE = "HELM_TEST_USER_LINEAR_TEAM";

const NIEUW = {
	name: "Nog niet getriaged",
	section: "new" as const,
	filter: { states: ["type:triage"] },
};

/** Test-team issue `n`: key TEST-n. */
function testIssue(n: number) {
	return issue(n, {
		identifier: `TEST-${n}`,
		team: { id: TEST_TEAM, key: "TEST", name: "Helm test" },
	});
}

/** Issue `n` of Eric's own team: key APP-n. */
function otherIssue(n: number) {
	return issue(n, {
		identifier: `APP-${n}`,
		team: { id: OTHER_TEAM, key: "APP", name: "AppElent" },
	});
}

beforeEach(() => {
	setupEnv();
	setupLinearEnv();
	process.env.HELM_ALLOWED_USER_IDS = "user_eric, user_anna, user_test";
	process.env[VARIABLE] = `user_test:${TEST_TEAM}`;
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	clearEnv();
	clearLinearEnv();
	delete process.env[VARIABLE];
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

async function testerRows(t: T) {
	const rows = await t.withIdentity(TESTER).query(api.items.listOpen, {});
	return rows.filter((row) => row.origin.type === "pull");
}

function queries(linear: Linear, name: string) {
	return linear.calls.filter((c) => c.query.includes(name));
}

describe("linearConfinement", () => {
	it("confines only the paired user, and refuses a half-set pair", () => {
		delete process.env[VARIABLE];
		expect(linearConfinement("user_test")).toBeNull();
		process.env[VARIABLE] = ` user_test : ${TEST_TEAM} `;
		expect(linearConfinement("user_test")).toEqual({ teamId: TEST_TEAM });
		expect(linearConfinement("user_eric")).toBeNull();
		process.env[VARIABLE] = "user_test:";
		expect(linearConfinement("user_test")).toEqual({ teamId: null });
		expect(linearConfinement("user_eric")).toBeNull();
		process.env[VARIABLE] = "user_test:TEST";
		expect(linearConfinement("user_test")).toEqual({ teamId: null });
		// Not a pair: Helm cannot tell whom it meant, so it refuses everyone.
		process.env[VARIABLE] = "user_test";
		expect(linearConfinement("user_eric")).toEqual({ teamId: null });
		process.env[VARIABLE] = `:${TEST_TEAM}`;
		expect(linearConfinement("user_eric")).toEqual({ teamId: null });
	});
});

describe("sources of the test identity", () => {
	it("blocks Linear authorization and a pending callback when the team becomes invalid", async () => {
		const t = setup();
		const as = t.withIdentity(TESTER);
		const args = {
			provider: "linear" as const,
			redirectUri: "http://localhost:3000/connections/linear/callback",
		};
		const { url } = await as.action(api.connections.oauthStart, args);
		const state = new URL(url).searchParams.get("state") ?? "";
		const request = vi.fn();
		vi.stubGlobal("fetch", request);
		process.env[VARIABLE] = "user_test:";
		await expect(
			as.action(api.connections.oauthComplete, { ...args, state, code: "c" }),
		).rejects.toMatchObject({ data: { code: "actionUnavailable" } });
		await expect(
			as.action(api.connections.oauthStart, args),
		).rejects.toMatchObject({
			data: { code: "actionUnavailable" },
		});
		expect(request).not.toHaveBeenCalled();
	});

	it("saves and tests only a source that names the test team", async () => {
		const t = setup();
		const linear = stubLinear(() => [testIssue(1), otherIssue(2)]);
		const connectionId = await connectLinear(t, TESTER.subject);
		const as = t.withIdentity(TESTER);
		for (const filter of [
			{ ...NIEUW.filter, team: OTHER_TEAM },
			NIEUW.filter,
		]) {
			await expect(
				as.mutation(api.sources.save, { connectionId, ...NIEUW, filter }),
			).rejects.toMatchObject({ data: { code: "invalidInput" } });
			await expect(
				as.action(api.sources.test, {
					connectionId,
					section: "new",
					filter,
				}),
			).rejects.toMatchObject({ data: { code: "invalidInput" } });
		}
		expect(linear.calls).toEqual([]);
		expect(await t.run((ctx) => ctx.db.query("sources").collect())).toEqual([]);

		const filter = { ...NIEUW.filter, team: TEST_TEAM };
		const tested = await as.action(api.sources.test, {
			connectionId,
			section: "new",
			filter,
		});
		expect(tested.total).toBe(1);
		expect(tested.rows.map((row) => row.key)).toEqual(["TEST-1"]);
		await as.mutation(api.sources.save, { connectionId, ...NIEUW, filter });
		await settle(t);
		expect((await testerRows(t)).map((row) => row.refs[0]?.externalId)).toEqual(
			["TEST-1"],
		);
	});

	it("leaves other users' sources as they were", async () => {
		const t = setup();
		stubLinear(() => [otherIssue(1)]);
		const connectionId = await connectLinear(t);
		await t
			.withIdentity(ERIC)
			.mutation(api.sources.save, { connectionId, ...NIEUW });
		await settle(t);
		expect((await openRows(t)).map((row) => row.refs[0]?.externalId)).toEqual([
			"APP-1",
		]);
	});

	it("offers only the test team’s options even after 250 other states", async () => {
		const t = setup();
		const linear = stubLinear();
		const otherStates = Array.from({ length: 250 }, (_, i) => ({
			id: `s-app-${i}`,
			name: "Triage",
			team: OTHER_TEAM,
		}));
		linear.catalog = {
			teams: [
				{ id: TEST_TEAM, key: "TEST", name: "Helm test" },
				{ id: OTHER_TEAM, key: "APP", name: "AppElent" },
			],
			projects: [
				{ id: "p-test", name: "Helm test", teams: [TEST_TEAM] },
				{ id: "p-shared", name: "Shared", teams: [OTHER_TEAM, TEST_TEAM] },
				{ id: "p-app", name: "Helm", teams: [OTHER_TEAM] },
			],
			labels: [
				{ id: "l-test", name: "build", team: TEST_TEAM },
				{ id: "l-app", name: "build", team: OTHER_TEAM },
				{ id: "l-ws", name: "app:helm", team: null },
			],
			states: [
				...otherStates,
				{ id: "s-test", name: "Triage", team: TEST_TEAM },
			],
		};
		const connectionId = await connectLinear(t, TESTER.subject);
		const offered = await t
			.withIdentity(TESTER)
			.action(api.sources.options, { connectionId });
		expect(offered.users.map((x) => x.id)).toEqual(["member"]);
		expect(offered.teams.map((x) => x.id)).toEqual([TEST_TEAM]);
		expect(offered.projects).toEqual([
			{ id: "p-test", name: "Helm test", teamIds: [TEST_TEAM] },
			{ id: "p-shared", name: "Shared", teamIds: [TEST_TEAM] },
		]);
		expect(offered.labels.map((x) => x.id)).toEqual(["l-test", "l-ws"]);
		expect(offered.states).toEqual([
			{ id: "s-test", name: "Triage", type: "triage", teamId: TEST_TEAM },
		]);

		// Eric still sees the whole workspace.
		const eric = await connectLinear(t);
		const all = await t
			.withIdentity(ERIC)
			.action(api.sources.options, { connectionId: eric });
		expect(all.users.map((x) => x.id)).toEqual(["viewer"]);
		expect(all.teams).toHaveLength(2);
		expect(all.projects).toHaveLength(3);
		expect(all.states.map((x) => x.id)).toEqual(otherStates.map((x) => x.id));
	});

	it("refuses every Linear read when the team is not valid", async () => {
		const t = setup();
		const linear = stubLinear(() => [testIssue(1)]);
		const connectionId = await connectLinear(t, TESTER.subject);
		process.env[VARIABLE] = "user_test:not-a-team";
		const as = t.withIdentity(TESTER);
		await expect(
			as.action(api.sources.options, { connectionId }),
		).rejects.toMatchObject({ data: { code: "actionUnavailable" } });
		await expect(
			as.action(api.sources.test, {
				connectionId,
				section: "new",
				filter: { team: TEST_TEAM },
			}),
		).rejects.toMatchObject({ data: { code: "invalidInput" } });
		expect(linear.calls).toEqual([]);
	});
});

describe("sync for the test identity", () => {
	/** A source the test identity saved before the limit was set. */
	async function sourceBeforeLimit(
		t: T,
		connectionId: Id<"connections">,
		filter: Doc<"sources">["filter"],
	) {
		delete process.env[VARIABLE];
		await t
			.withIdentity(TESTER)
			.mutation(api.sources.save, { connectionId, ...NIEUW, filter });
		await settle(t);
		process.env[VARIABLE] = `user_test:${TEST_TEAM}`;
	}

	it("pulls nothing from a source saved before the limit, and closes its rows", async () => {
		const t = setup();
		const linear = stubLinear(() => [otherIssue(1)]);
		const connectionId = await connectLinear(t, TESTER.subject);
		await sourceBeforeLimit(t, connectionId, NIEUW.filter);
		expect(await testerRows(t)).toHaveLength(1);
		linear.calls.length = 0;
		await t.withIdentity(TESTER).mutation(api.sources.syncNow, {});
		await settle(t);
		expect(queries(linear, "SourceIds")).toEqual([]);
		expect(await testerRows(t)).toEqual([]);
		const [source] = await t.withIdentity(TESTER).query(api.sources.list, {});
		expect(source?.lastError).toBe("invalidRule");
	});

	it("keeps out an issue of another team that a test-team rule returns", async () => {
		const t = setup();
		stubLinear(() => [testIssue(1), otherIssue(2)]);
		const connectionId = await connectLinear(t, TESTER.subject);
		await t.withIdentity(TESTER).mutation(api.sources.save, {
			connectionId,
			...NIEUW,
			filter: { ...NIEUW.filter, team: TEST_TEAM },
		});
		await settle(t);
		expect((await testerRows(t)).map((row) => row.refs[0]?.externalId)).toEqual(
			["TEST-1"],
		);
	});

	it("reads nothing when the team is not valid", async () => {
		const t = setup();
		const linear = stubLinear(() => [testIssue(1)]);
		const connectionId = await connectLinear(t, TESTER.subject);
		await sourceBeforeLimit(t, connectionId, {
			...NIEUW.filter,
			team: TEST_TEAM,
		});
		expect(await testerRows(t)).toHaveLength(1);
		process.env[VARIABLE] = "user_test:";
		linear.calls.length = 0;
		await t.withIdentity(TESTER).mutation(api.sources.syncNow, {});
		await settle(t);
		expect(linear.calls).toEqual([]);
		expect(await testerRows(t)).toEqual([]);
	});
});

describe("comments and labels of the test identity", () => {
	async function deliveries(t: T) {
		return await t.run((ctx) => ctx.db.query("deliveries").collect());
	}

	/** A route that comments on and labels the issue behind an agent's item. */
	async function agentRoute(t: T) {
		const connectionId = await connectLinear(t, TESTER.subject);
		await t.withIdentity(TESTER).mutation(api.routes.save, {
			name: "Agents",
			match: { origin: "mcp" },
			actions: [
				{ type: "issue.comment", connectionId },
				{ type: "issue.label", connectionId, value: "helm-ok" },
			],
		});
		return connectionId;
	}

	async function answerAgentItem(t: T, key: string) {
		const { item } = await postAs(t, TESTER_AGENT, {
			dedupeKey: `item:${key}`,
			refs: [{ kind: "issue", provider: "linear", externalId: key }],
		});
		await t.withIdentity(TESTER).mutation(api.items.answer, {
			itemId: item.id,
			itemVersion: item.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
	}

	it("refuses an issue an agent named outside the test team, for good", async () => {
		const t = setup();
		const linear = stubLinear();
		linear.issueTeams.set("APP-7", OTHER_TEAM);
		await agentRoute(t);
		await answerAgentItem(t, "APP-7");
		expect(queries(linear, "commentCreate")).toEqual([]);
		expect(queries(linear, "issueAddLabel")).toEqual([]);
		expect(await deliveries(t)).toEqual([
			expect.objectContaining({
				action: "issue.comment",
				state: "failed",
				attempts: 1,
				lastError: "Dit issue valt buiten het Linear-team van dit account.",
			}),
			expect.objectContaining({
				action: "issue.label",
				state: "failed",
				attempts: 1,
				lastError: "Dit issue valt buiten het Linear-team van dit account.",
			}),
		]);
	});

	it("comments on and labels an issue in the test team", async () => {
		const t = setup();
		const linear = stubLinear(() => [testIssue(3)]);
		const connectionId = await agentRoute(t);
		// The fake knows the issue once a sync has read it.
		await t.withIdentity(TESTER).mutation(api.sources.save, {
			connectionId,
			...NIEUW,
			filter: { ...NIEUW.filter, team: TEST_TEAM },
		});
		await settle(t);
		await answerAgentItem(t, "TEST-3");
		expect(queries(linear, "commentCreate")).toHaveLength(1);
		expect(queries(linear, "issueAddLabel")).toHaveLength(1);
		expect((await deliveries(t)).map((d) => d.state)).toEqual(["done", "done"]);
	});

	it("refuses an issue that moved to another team after the last sync", async () => {
		const t = setup();
		const linear = stubLinear(() => [testIssue(1)]);
		const connectionId = await connectLinear(t, TESTER.subject);
		await t.withIdentity(TESTER).mutation(api.routes.save, {
			name: "Nieuw",
			match: { section: "new" },
			actions: [
				{ type: "issue.comment", connectionId },
				{ type: "issue.label", connectionId, value: "helm-ok" },
			],
		});
		await t.withIdentity(TESTER).mutation(api.sources.save, {
			connectionId,
			...NIEUW,
			filter: { ...NIEUW.filter, team: TEST_TEAM },
		});
		await settle(t);
		const [row] = await testerRows(t);
		if (!row) throw new Error("no row");
		linear.issueTeams.set("uuid-1", OTHER_TEAM);
		await t.withIdentity(TESTER).mutation(api.items.answer, {
			itemId: row.id,
			itemVersion: row.updatedAt,
			choiceIndex: 0,
		});
		await settle(t);
		expect(queries(linear, "commentCreate")).toEqual([]);
		expect(queries(linear, "issueAddLabel")).toEqual([]);
		expect((await deliveries(t)).map((d) => [d.state, d.attempts])).toEqual([
			["failed", 1],
			["failed", 1],
		]);
	});

	it("refuses every write when the team is not valid", async () => {
		const t = setup();
		const linear = stubLinear();
		linear.issueTeams.set("TEST-7", TEST_TEAM);
		await agentRoute(t);
		process.env[VARIABLE] = "user_test:";
		await answerAgentItem(t, "TEST-7");
		expect(linear.calls).toEqual([]);
		expect(await deliveries(t)).toEqual([
			expect.objectContaining({
				state: "failed",
				lastError: "Dit account mag geen wijzigingen aanbrengen in Linear.",
			}),
			expect.objectContaining({
				state: "failed",
				lastError: "Dit account mag geen wijzigingen aanbrengen in Linear.",
			}),
		]);
	});

	it("leaves Eric's comments unchecked", async () => {
		const t = setup();
		const linear = stubLinear(() => [otherIssue(1)]);
		const connectionId = await connectLinear(t);
		await t.withIdentity(ERIC).mutation(api.routes.save, {
			name: "Nieuw",
			match: { section: "new" },
			actions: [{ type: "issue.comment", connectionId }],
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
		await settle(t);
		expect(queries(linear, "IssueTeam")).toEqual([]);
		expect(queries(linear, "commentCreate")).toHaveLength(1);
	});
});
