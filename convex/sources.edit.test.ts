// Triaged's field edits on pulled rows (APP-1198), against a fake Linear API.
import { SOURCE_MAX_ENABLED } from "@helm/core/sources";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { modules } from "../test/convexModules";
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
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { encryptSecret } from "./lib/crypto";
import {
	CLOCK_RULES,
	editRule,
	LEGACY_READS,
	legacyBudget,
	readClock,
	recordEdit,
	rowHistory,
} from "./lib/edits";
import schema from "./schema";

const NOW = Date.UTC(2026, 11, 4, 12);
const ISSUE = "uuid-1";
const TEAM = "t1";

beforeEach(() => {
	setupEnv();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	clearEnv();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

type Label = { id: string; name: string; parent?: string };

/** A fake Linear with one issue, its labels, label groups and projects. */
function stubLinear(issueLabels: Label[] = []) {
	const linear = {
		/** Every `issueUpdate` input, in order. */
		updates: [] as Record<string, unknown>[],
		/** Answer every request with this HTTP status instead. */
		status: undefined as number | undefined,
		requests: 0,
		/** The issue's `updatedAt` (ms): each update Linear takes moves it on. */
		clock: NOW,
		/** How far each update moves the clock; 0 stamps updates alike. */
		step: 1_000,
		/** Extra Soort labels, after Feature and Bug. */
		moreTypes: [] as Label[],
		/** Extra workspace labels, after the ones below. */
		moreLabels: [] as {
			id: string;
			name: string;
			isGroup: boolean;
			team: { id: string } | null;
		}[],
		/** Hold each update's response here instead of answering it. */
		hold: false,
		held: [] as (() => void)[],
		/** Every project with its teams; Linear filters a team's own. */
		projects: [
			{ id: "p-other-team", name: "Helm", teams: ["t2"] },
			{ id: "p-helm", name: "Helm", teams: [TEAM] },
		],
		/** The last query each request named, for the shape checks. */
		queries: [] as string[],
		/** The team the issue is in now, as the confined team check reads it. */
		issueTeam: TEAM as string | null,
	};
	const groups: Record<string, Label[]> = {
		"g-type": [
			{ id: "l-feature", name: "Feature" },
			{ id: "l-bug", name: "Bug" },
		],
		"g-risk": [
			{ id: "l-low", name: "Risico: laag" },
			{ id: "l-med", name: "Risico: midden" },
			{ id: "l-high", name: "Risico: hoog" },
		],
	};
	const workspaceLabels = [
		{ id: "l-app-helm", name: "app:helm", isGroup: false, team: null },
		{ id: "l-app-gather", name: "app:gather", isGroup: false, team: null },
		{
			id: "l-app-other",
			name: "app:foundry",
			isGroup: false,
			team: { id: "t2" },
		},
	];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (_url: string, init: RequestInit) => {
			linear.requests++;
			if (linear.status) return new Response("no", { status: linear.status });
			const { query, variables } = JSON.parse(String(init.body));
			linear.queries.push(query);
			const issue = {
				id: ISSUE,
				team: { id: TEAM },
				labels: {
					nodes: issueLabels.map((l) => ({
						id: l.id,
						name: l.name,
						parent: l.parent ? { id: l.parent } : null,
					})),
				},
			};
			if (query.includes("IssueTeam"))
				return Response.json({
					data: {
						issue: {
							id: ISSUE,
							team: linear.issueTeam ? { id: linear.issueTeam } : null,
						},
					},
				});
			if (query.includes("GroupLabels")) {
				// Linear types a label filter's id as ID, not String.
				if (!query.includes("$parent: ID!")) {
					return Response.json({
						errors: [{ message: "Variable type mismatch" }],
					});
				}
				// 250 a page, as the query asks.
				const children =
					variables.parent === "g-type"
						? [...(groups["g-type"] ?? []), ...linear.moreTypes]
						: groups[variables.parent];
				const all = children ?? [];
				const start = Number(variables.after ?? 0);
				const end = Math.min(start + 250, all.length);
				const issueLabels = {
					nodes: all.slice(start, end),
					pageInfo: { hasNextPage: end < all.length, endCursor: String(end) },
				};
				return Response.json({
					data: query.includes("MoreGroupLabels")
						? { issueLabels }
						: {
								issue,
								issueLabel: children ? { id: variables.group } : null,
								issueLabels,
							},
				});
			}
			if (query.includes("PrefixLabels")) {
				// 250 a page, as the query asks.
				const all = [...workspaceLabels, ...linear.moreLabels].filter((l) =>
					l.name.toLowerCase().startsWith(variables.prefix),
				);
				const start = Number(variables.after ?? 0);
				const end = Math.min(start + 250, all.length);
				const issueLabels = {
					nodes: all.slice(start, end),
					pageInfo: { hasNextPage: end < all.length, endCursor: String(end) },
				};
				return Response.json({
					data: query.includes("MorePrefixLabels")
						? { issueLabels }
						: { issue, issueLabels },
				});
			}
			if (query.includes("Projects")) {
				const nodes = linear.projects
					.filter(
						(p) =>
							p.teams.includes(TEAM) &&
							p.name.toLowerCase() === variables.name.toLowerCase(),
					)
					.slice(0, 50)
					.map(({ id, name }) => ({ id, name }));
				return Response.json({
					data: { issue: { ...issue, team: { projects: { nodes } } } },
				});
			}
			if (query.includes("IssueUpdate")) {
				// Linear takes the update now; its answer may come later.
				linear.updates.push(variables.input);
				linear.clock += linear.step;
				const updatedAt = new Date(linear.clock).toISOString();
				if (linear.hold)
					await new Promise<void>((resolve) => linear.held.push(resolve));
				return Response.json({
					data: { issueUpdate: { success: true, issue: { updatedAt } } },
				});
			}
			return Response.json({ errors: [{ message: "unknown" }] });
		}),
	);
	return linear;
}

/** Eric's Linear connection, a Triaged source with these fields, and one open row. */
async function pulledRow(
	t: T,
	fields?: Doc<"sources">["fields"],
	row: Partial<Doc<"items">> = {},
) {
	const secretCipher = await encryptSecret("stored-token");
	return await t.run(async (ctx) => {
		const connectionId = await ctx.db.insert("connections", {
			owner: ERIC.subject,
			kind: "issues",
			provider: "linear",
			auth: "oauth",
			name: "Linear",
			status: "active",
			secretCipher,
			tokenExpiresAt: NOW + 24 * 3_600_000,
			createdAt: NOW,
			updatedAt: NOW,
		});
		const sourceId = await ctx.db.insert("sources", {
			owner: ERIC.subject,
			connectionId,
			kind: "issueQuery",
			name: "Onlangs getriaged",
			enabled: true,
			section: "triaged",
			filter: {},
			fields,
			createdAt: NOW,
			updatedAt: NOW,
		});
		return await ctx.db.insert("items", {
			owner: ERIC.subject,
			origin: { type: "pull", sourceId, externalId: ISSUE },
			section: "triaged",
			kind: "triage",
			title: "Login breaks on iPad",
			app: "Gather",
			appKey: "gather",
			tier: "low",
			issue: { priority: "low", type: "Bug", state: "Todo" },
			options: [{ label: "Klopt" }],
			recommended: 0,
			links: [],
			refs: [
				{
					kind: "issue",
					provider: "linear",
					externalId: "ENG-1",
					url: "https://linear.app/acme/issue/ENG-1",
				},
			],
			blocksWork: false,
			dedupeKey: `linear:${ISSUE}`,
			postHash: "pull",
			status: "open",
			sourceCreatedAt: NOW - 60_000,
			createdAt: NOW,
			updatedAt: NOW,
			...row,
		});
	});
}

const GROUPS = {
	type: { labelGroup: "g-type" },
	risk: { labelGroup: "g-risk" },
};

function edit(
	t: T,
	itemId: Id<"items">,
	field: "app" | "priority" | "risk" | "type",
	value: string,
) {
	return t
		.withIdentity(ERIC)
		.action(api.sources.editIssue, { itemId, field, value });
}

/** A sync of the row's source that read the issue at `readAt`. */
async function sync(
	t: T,
	itemId: Id<"items">,
	priority: "low" | "high" | "urgent",
	readAt: number,
	more: {
		app?: string;
		sourceVersion?: number;
		startedAt?: number;
		/** Another source that matched the issue. */
		sourceId?: Id<"sources">;
		/** The run no longer found the issue. */
		gone?: boolean;
		/** The read reached the label cap. */
		labelsCut?: boolean;
		/** The Risico the snapshot reads; null for none. */
		tier?: "low" | "med" | "high" | null;
	} = {},
) {
	const item = await row(t, itemId);
	if (item.origin.type !== "pull") throw new Error("pulled row expected");
	await t.mutation(internal.sync.apply, {
		owner: ERIC.subject,
		startedAt: more.startedAt,
		results: [
			{
				sourceId: more.sourceId ?? item.origin.sourceId,
				provider: "linear",
				rows: more.gone
					? []
					: [
							{
								externalId: ISSUE,
								key: "ENG-1",
								url: "https://linear.app/acme/issue/ENG-1",
								title: item.title,
								app: more.app ?? "Gather",
								tier: more.tier === null ? undefined : (more.tier ?? "low"),
								issue: { priority, type: "Bug", state: "Todo" },
								sourceCreatedAt: NOW - 60_000,
								providerUpdatedAt: readAt,
								labelsCut: more.labelsCut,
							},
						],
				sourceVersion: more.sourceVersion,
			},
		],
	});
}

async function row(t: T, itemId: Id<"items">) {
	const item = await t.run((ctx) => ctx.db.get(itemId));
	if (!item) throw new Error("no row");
	return item;
}

describe("editIssue access", () => {
	it("refuses signed-out callers, strangers and connected apps", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t);
		const args = { itemId, field: "priority" as const, value: "high" };
		await expect(t.action(api.sources.editIssue, args)).rejects.toMatchObject({
			data: { code: "signInRequired" },
		});
		await expect(
			t.withIdentity(STRANGER).action(api.sources.editIssue, args),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await expect(
			t
				.withIdentity(agent("helm:read helm:write"))
				.action(api.sources.editIssue, args),
		).rejects.toMatchObject({ data: { code: "connectedAppRefused" } });
		expect(linear.requests).toBe(0);
	});

	it("treats another user's row and a closed row as not found", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t);
		await expect(
			t.withIdentity(ANNA).action(api.sources.editIssue, {
				itemId,
				field: "priority",
				value: "high",
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		const closed = await pulledRow(t, undefined, {
			status: "resolved",
			dedupeKey: "linear:closed",
		});
		await expect(edit(t, closed, "priority", "high")).rejects.toMatchObject({
			data: { code: "notFound" },
		});
		expect(linear.requests).toBe(0);
	});
});

describe("editIssue", () => {
	it("sets Linear's priority and shows it on the row", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t);
		await edit(t, itemId, "priority", "urgent");
		expect(linear.updates).toEqual([{ priority: 1 }]);
		const item = await row(t, itemId);
		expect(item.issue).toEqual({
			priority: "urgent",
			type: "Bug",
			state: "Todo",
		});
		expect(item.updatedAt).toBeGreaterThan(NOW);
		await edit(t, itemId, "priority", "medium");
		expect(linear.updates.at(-1)).toEqual({ priority: 3 });
	});

	it("swaps the Soort label within its group", async () => {
		const t = setup();
		const linear = stubLinear([
			{ id: "l-bug", name: "Bug", parent: "g-type" },
			{ id: "l-other", name: "Klant" },
		]);
		const itemId = await pulledRow(t, GROUPS);
		await edit(t, itemId, "type", "feature");
		expect(linear.updates).toEqual([
			{ addedLabelIds: ["l-feature"], removedLabelIds: ["l-bug"] },
		]);
		expect((await row(t, itemId)).issue?.type).toBe("Feature");
	});

	it("finds a Soort label past the first page of its group", async () => {
		const t = setup();
		const linear = stubLinear();
		linear.moreTypes = [
			...Array.from({ length: 300 }, (_, i) => ({
				id: `l-type-${i}`,
				name: `Type ${i}`,
			})),
			{ id: "l-incident", name: "Incident" },
		];
		const itemId = await pulledRow(t, GROUPS);
		await edit(t, itemId, "type", "Incident");
		expect(linear.updates[0]?.addedLabelIds).toEqual(["l-incident"]);
		// Every other label of the group comes off, also on later pages.
		expect(linear.updates[0]?.removedLabelIds).toHaveLength(302);
		expect((await row(t, itemId)).issue?.type).toBe("Incident");
	});

	it("swaps the Risico label by tier", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		await edit(t, itemId, "risk", "high");
		expect(linear.updates).toEqual([
			{ addedLabelIds: ["l-high"], removedLabelIds: ["l-low", "l-med"] },
		]);
		expect((await row(t, itemId)).tier).toBe("high");
	});

	it("refuses Soort and Risico when the source has no label group for them", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t, { app: { from: "project" } });
		await expect(edit(t, itemId, "type", "bug")).rejects.toMatchObject({
			data: { code: "actionUnavailable" },
		});
		await expect(edit(t, itemId, "risk", "high")).rejects.toMatchObject({
			data: { code: "actionUnavailable" },
		});
		expect(linear.requests).toBe(0);
		expect((await row(t, itemId)).tier).toBe("low");
	});

	it("moves the issue to the team's project with that name", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t, { app: { from: "project" } });
		await edit(t, itemId, "app", "helm");
		expect(linear.updates).toEqual([{ projectId: "p-helm" }]);
		expect(await row(t, itemId)).toMatchObject({ app: "Helm", appKey: "helm" });
	});

	it("finds the team's project among many projects and teams", async () => {
		const t = setup();
		const linear = stubLinear();
		const teams = Array.from({ length: 15 }, (_, i) => `t-${i}`);
		linear.projects = [
			// Thirty same-named projects of other teams come first.
			...Array.from({ length: 30 }, (_, i) => ({
				id: `p-${i}`,
				name: "Helm",
				teams: teams.slice(0, 14),
			})),
			// The issue's team is the twelfth of fifteen.
			{ id: "p-target", name: "Helm", teams: [...teams.slice(0, 11), TEAM] },
		];
		const itemId = await pulledRow(t, { app: { from: "project" } });
		await edit(t, itemId, "app", "HELM");
		expect(linear.updates).toEqual([{ projectId: "p-target" }]);
		// Linear filters the issue's team's projects, not the workspace's.
		const lookup = linear.queries.find((q) => q.includes("Projects")) ?? "";
		expect(lookup).toMatch(/team\s*{\s*projects\(/);
		expect(await row(t, itemId)).toMatchObject({ app: "Helm", appKey: "helm" });
	});

	it("takes a project name longer than the row keeps", async () => {
		const t = setup();
		const linear = stubLinear();
		const long = `Helm ${"x".repeat(150)}`;
		linear.projects = [{ id: "p-long", name: long, teams: [TEAM] }];
		const itemId = await pulledRow(t, { app: { from: "project" } });
		await edit(t, itemId, "app", long);
		expect(linear.updates).toEqual([{ projectId: "p-long" }]);
		expect((await row(t, itemId)).app).toBe(long.slice(0, 60));
	});

	it("swaps the App prefix label", async () => {
		const t = setup();
		const linear = stubLinear([
			{ id: "l-app-gather", name: "app:gather" },
			{ id: "l-keep", name: "Bug", parent: "g-type" },
		]);
		const itemId = await pulledRow(t, {
			app: { from: "labelPrefix", prefix: "app:" },
		});
		await edit(t, itemId, "app", "Helm");
		expect(linear.updates).toEqual([
			{ addedLabelIds: ["l-app-helm"], removedLabelIds: ["l-app-gather"] },
		]);
		expect(await row(t, itemId)).toMatchObject({ app: "Helm", appKey: "helm" });
		// Another team's label is not one this issue can carry.
		await expect(edit(t, itemId, "app", "Foundry")).rejects.toMatchObject({
			data: { code: "invalidInput" },
		});
	});

	it("finds a prefix label past the first page of 250", async () => {
		const t = setup();
		const linear = stubLinear();
		linear.moreLabels = [
			...Array.from({ length: 260 }, (_, i) => ({
				id: `l-app-${i}`,
				name: `app:other${i}`,
				isGroup: false,
				team: null,
			})),
			{ id: "l-app-late", name: "app:late", isGroup: false, team: null },
		];
		const itemId = await pulledRow(t, {
			app: { from: "labelPrefix", prefix: "app:" },
		});
		await edit(t, itemId, "app", "Late");
		expect(linear.updates[0]?.addedLabelIds).toEqual(["l-app-late"]);
		expect(
			linear.queries.filter((q) => q.includes("MorePrefixLabels")),
		).toHaveLength(1);
		expect((await row(t, itemId)).app).toBe("Late");
	});

	it("keeps App read-only when the source reads it from the team", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t, { app: { from: "team" } });
		await expect(edit(t, itemId, "app", "Helm")).rejects.toMatchObject({
			data: { code: "actionUnavailable" },
		});
		expect(linear.requests).toBe(0);
	});

	it("refuses a value Linear has no project or label for, and changes nothing", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		await expect(edit(t, itemId, "app", "Nope")).rejects.toMatchObject({
			data: { code: "invalidInput" },
		});
		await expect(edit(t, itemId, "type", "chore")).rejects.toMatchObject({
			data: { code: "invalidInput" },
		});
		await expect(edit(t, itemId, "priority", "soon")).rejects.toMatchObject({
			data: { code: "invalidInput" },
		});
		expect(linear.updates).toEqual([]);
		expect(await row(t, itemId)).toMatchObject({ app: "Gather", tier: "low" });
	});

	it("leaves the row as it was when Linear fails or access is gone", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		const before = await row(t, itemId);
		linear.status = 500;
		await expect(edit(t, itemId, "priority", "high")).rejects.toMatchObject({
			data: { code: "providerUnreachable" },
		});
		linear.status = 401;
		await expect(edit(t, itemId, "risk", "high")).rejects.toMatchObject({
			data: { code: "providerRevoked" },
		});
		expect(await row(t, itemId)).toEqual(before);
	});
});

describe("editIssue for the dev test identity (APP-1500)", () => {
	const TEST_TEAM = "11111111-2222-4333-8444-555555555555";
	const VARIABLE = "HELM_TEST_USER_LINEAR_TEAM";
	afterEach(() => {
		delete process.env[VARIABLE];
	});

	it("writes to an issue in the test team, read from Linear first", async () => {
		const t = setup();
		const linear = stubLinear();
		linear.issueTeam = TEST_TEAM;
		process.env[VARIABLE] = `${ERIC.subject}:${TEST_TEAM}`;
		const itemId = await pulledRow(t);
		await edit(t, itemId, "priority", "high");
		expect(linear.queries.map((q) => q.includes("IssueTeam"))).toEqual([
			true,
			false,
		]);
		expect(linear.updates).toEqual([{ priority: 2 }]);
		expect((await row(t, itemId)).issue?.priority).toBe("high");
	});

	it("refuses an issue that is in another team now", async () => {
		const t = setup();
		const linear = stubLinear();
		// The row came from a sync; the issue moved teams since.
		process.env[VARIABLE] = `${ERIC.subject}:${TEST_TEAM}`;
		const itemId = await pulledRow(t, { ...GROUPS, app: { from: "project" } });
		for (const team of [TEAM, null]) {
			linear.issueTeam = team;
			for (const [field, value] of [
				["app", "Helm"],
				["priority", "high"],
				["type", "Feature"],
				["risk", "high"],
			] as const)
				await expect(edit(t, itemId, field, value)).rejects.toMatchObject({
					data: { code: "actionUnavailable" },
				});
		}
		expect(linear.updates).toEqual([]);
		expect((await row(t, itemId)).issue?.priority).toBe("low");
	});

	it("refuses every edit, unread, when the team is not valid", async () => {
		const t = setup();
		const linear = stubLinear();
		linear.issueTeam = TEST_TEAM;
		process.env[VARIABLE] = `${ERIC.subject}:`;
		const itemId = await pulledRow(t);
		await expect(edit(t, itemId, "priority", "high")).rejects.toMatchObject({
			data: { code: "actionUnavailable" },
		});
		expect(linear.requests).toBe(0);
	});

	it("reads no team for a user it does not confine", async () => {
		const t = setup();
		const linear = stubLinear();
		process.env[VARIABLE] = `user_test:${TEST_TEAM}`;
		const itemId = await pulledRow(t);
		await edit(t, itemId, "priority", "high");
		expect(linear.queries.some((q) => q.includes("IssueTeam"))).toBe(false);
		expect(linear.updates).toEqual([{ priority: 2 }]);
	});
});

describe("overlapping edits of one issue", () => {
	/** Linear's labels after these updates, applied in this order. */
	function applied(start: string[], updates: Record<string, unknown>[]) {
		const labels = new Set(start);
		for (const update of updates) {
			for (const id of (update.removedLabelIds as string[] | undefined) ?? [])
				labels.delete(id);
			for (const id of update.addedLabelIds as string[]) labels.add(id);
		}
		return [...labels].sort();
	}

	it("leaves one Soort label, whichever edit Linear takes last", async () => {
		const t = setup();
		// Both edits read the issue before either wrote: it still has Bug.
		const linear = stubLinear([{ id: "l-bug", name: "Bug", parent: "g-type" }]);
		const itemId = await pulledRow(t, {
			type: { labelGroup: "g-type" },
		});
		await Promise.all([
			edit(t, itemId, "type", "Feature"),
			edit(t, itemId, "type", "Bug"),
		]);
		const [first, second] = linear.updates;
		if (!first || !second) throw new Error("two updates expected");
		expect(applied(["l-bug"], [first, second])).toHaveLength(1);
		expect(applied(["l-bug"], [second, first])).toHaveLength(1);
	});

	it("leaves one App prefix label, whichever edit Linear takes last", async () => {
		const t = setup();
		const linear = stubLinear([{ id: "l-app-gather", name: "app:gather" }]);
		const itemId = await pulledRow(t, {
			app: { from: "labelPrefix", prefix: "app:" },
		});
		await Promise.all([
			edit(t, itemId, "app", "Helm"),
			edit(t, itemId, "app", "Gather"),
		]);
		const [first, second] = linear.updates;
		if (!first || !second) throw new Error("two updates expected");
		expect(applied(["l-app-gather"], [first, second])).toHaveLength(1);
		expect(applied(["l-app-gather"], [second, first])).toHaveLength(1);
	});

	it("keeps the row on the edit Linear took last when answers cross", async () => {
		const t = setup();
		const linear = stubLinear([{ id: "l-bug", name: "Bug", parent: "g-type" }]);
		const itemId = await pulledRow(t, GROUPS);
		linear.hold = true;
		// Linear takes Feature, then Bug.
		const first = edit(t, itemId, "type", "Feature");
		await vi.waitFor(() => expect(linear.held).toHaveLength(1));
		const second = edit(t, itemId, "type", "Bug");
		await vi.waitFor(() => expect(linear.held).toHaveLength(2));
		// Bug's answer arrives first, Feature's after it.
		linear.held[1]?.();
		await second;
		expect((await row(t, itemId)).issue?.type).toBe("Bug");
		linear.held[0]?.();
		await first;
		expect((await row(t, itemId)).issue?.type).toBe("Bug");
		// Both edits are in the item's history, in the order they landed.
		const history = await t.withIdentity(ERIC).query(api.audit.forItem, {
			itemId,
		});
		expect(
			history
				.filter((entry) => entry.action === "edited")
				.map((entry) => JSON.parse(entry.detail ?? "{}").value),
		).toEqual(["Bug", "Feature"]);
	});

	it("orders each field on its own", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		linear.hold = true;
		const priority = edit(t, itemId, "priority", "urgent");
		await vi.waitFor(() => expect(linear.held).toHaveLength(1));
		const risk = edit(t, itemId, "risk", "high");
		await vi.waitFor(() => expect(linear.held).toHaveLength(2));
		// A newer Risico edit does not hold back an older Priority answer.
		linear.held[1]?.();
		await risk;
		linear.held[0]?.();
		await priority;
		expect(await row(t, itemId)).toMatchObject({
			tier: "high",
			issue: { priority: "urgent" },
		});
	});

	it("reads Linear again when two edits carry the same time", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		linear.hold = true;
		linear.step = 0;
		const first = edit(t, itemId, "priority", "urgent");
		await vi.waitFor(() => expect(linear.held).toHaveLength(1));
		const second = edit(t, itemId, "priority", "high");
		await vi.waitFor(() => expect(linear.held).toHaveLength(2));
		linear.held[1]?.();
		await second;
		linear.held[0]?.();
		await first;
		// Which Linear took last is unknown: the row waits for a sync.
		expect((await row(t, itemId)).issue?.priority).toBe("high");
		const jobs = await t.run((ctx) =>
			ctx.db.system.query("_scheduled_functions").collect(),
		);
		expect(jobs.map((job) => job.name)).toContain("sync:runOwner");
	});

	it("keeps an edit a running sync read before, and takes a newer read", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		// Linear stamps the edit NOW + 1s.
		await edit(t, itemId, "priority", "urgent");
		// Read before the edit, applied after it: the edit stays.
		await sync(t, itemId, "low", NOW);
		expect((await row(t, itemId)).issue?.priority).toBe("urgent");
		// Stamped like the edit: it holds the edit or was read before it.
		await sync(t, itemId, "low", NOW + 1_000);
		expect((await row(t, itemId)).issue?.priority).toBe("urgent");
		// Read after a later change in Linear: the sync wins.
		await sync(t, itemId, "high", NOW + 5_000);
		expect((await row(t, itemId)).issue?.priority).toBe("high");
	});

	it("keeps a newer sync when an edit's answer comes after it", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		linear.hold = true;
		const urgent = edit(t, itemId, "priority", "urgent");
		await vi.waitFor(() => expect(linear.held).toHaveLength(1));
		// Someone sets High in Linear; a sync shows it first.
		await sync(t, itemId, "high", NOW + 5_000);
		linear.held[0]?.();
		await urgent;
		expect((await row(t, itemId)).issue?.priority).toBe("high");
	});

	it("keeps a newer sync that changed nothing when an edit's answer comes after it", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		linear.hold = true;
		const urgent = edit(t, itemId, "priority", "urgent");
		await vi.waitFor(() => expect(linear.held).toHaveLength(1));
		// Someone sets Low back in Linear; the sync reads what the row shows.
		await sync(t, itemId, "low", NOW + 5_000);
		linear.held[0]?.();
		await urgent;
		expect((await row(t, itemId)).issue?.priority).toBe("low");
	});

	it("stops counting an App edit once the source reads App another way", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, { app: { from: "project" } });
		// Linear stamps the edit NOW + 1s.
		await edit(t, itemId, "app", "Helm");
		expect((await row(t, itemId)).app).toBe("Helm");
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const { sourceId } = item.origin;
		await t.run((ctx) =>
			ctx.db.patch(sourceId, { fields: { app: { from: "team" } } }),
		);
		// Stamped like the edit, but read under the new rule: the sync wins.
		await sync(t, itemId, "low", NOW + 1_000);
		expect((await row(t, itemId)).app).toBe("Gather");
	});

	it("leaves the row alone when the source changes while an edit runs", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t, { app: { from: "project" } });
		linear.hold = true;
		const helm = edit(t, itemId, "app", "Helm");
		await vi.waitFor(() => expect(linear.held).toHaveLength(1));
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const { sourceId } = item.origin;
		await t.run((ctx) =>
			ctx.db.patch(sourceId, { fields: { app: { from: "team" } } }),
		);
		linear.held[0]?.();
		await helm;
		expect((await row(t, itemId)).app).toBe("Gather");
	});

	it("keeps a newer sync when an older one lands after it", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		await edit(t, itemId, "priority", "urgent");
		await sync(t, itemId, "high", NOW + 5_000);
		// Read at NOW + 3s, applied last.
		await sync(t, itemId, "low", NOW + 3_000);
		expect((await row(t, itemId)).issue?.priority).toBe("high");
	});

	it("does not reopen a row from a read before the edit that closed it", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		await edit(t, itemId, "priority", "urgent");
		// A newer sync no longer matched the issue and closed the row.
		await t.run((ctx) =>
			ctx.db.patch(itemId, {
				status: "resolved",
				closedAt: NOW,
				outcome: { type: "obsolete" },
			}),
		);
		await sync(t, itemId, "low", NOW);
		expect((await row(t, itemId)).status).toBe("resolved");
		// Read after the edit: the issue matches again.
		await sync(t, itemId, "urgent", NOW + 5_000);
		expect((await row(t, itemId)).status).toBe("open");
	});

	it("ignores a run that read the source's older rule", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, { app: { from: "project" } });
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const { sourceId } = item.origin;
		await t.run((ctx) =>
			ctx.db.patch(sourceId, {
				fields: { app: { from: "team" } },
				updatedAt: NOW + 1,
			}),
		);
		await sync(t, itemId, "low", NOW + 5_000, {
			app: "Engineering",
			sourceVersion: NOW + 1,
		});
		// The run from before the change lands last.
		await sync(t, itemId, "low", NOW + 6_000, {
			app: "Helm",
			sourceVersion: NOW,
		});
		expect((await row(t, itemId)).app).toBe("Engineering");
	});

	it("shows an App edit again when the source reads App its old way again", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, { app: { from: "project" } });
		// Linear stamps the edit NOW + 1s.
		await edit(t, itemId, "app", "Helm");
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const { sourceId } = item.origin;
		const fields = (from: "project" | "team") =>
			t.run((ctx) => ctx.db.patch(sourceId, { fields: { app: { from } } }));
		await fields("team");
		await sync(t, itemId, "low", NOW + 1_000, { app: "Engineering" });
		expect((await row(t, itemId)).app).toBe("Engineering");
		await fields("project");
		// A snapshot stamped like the edit, read before it.
		await sync(t, itemId, "low", NOW + 1_000, { app: "Gather" });
		expect((await row(t, itemId)).app).toBe("Helm");
	});

	it("lets an older run neither close nor reopen what a newer run showed", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		await sync(t, itemId, "low", NOW + 5_000, { startedAt: NOW + 2_000 });
		// A run that started earlier, before the issue matched, lands last.
		await sync(t, itemId, "low", NOW, { startedAt: NOW + 1_000, gone: true });
		expect((await row(t, itemId)).status).toBe("open");
		// A newer run closes the row; an older matching one lands after it.
		await sync(t, itemId, "low", NOW + 6_000, {
			startedAt: NOW + 4_000,
			gone: true,
		});
		await sync(t, itemId, "low", NOW + 5_000, { startedAt: NOW + 3_000 });
		expect((await row(t, itemId)).status).toBe("resolved");
	});

	it("does not close a row edited after the run read Linear", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, { app: { from: "project" } });
		await edit(t, itemId, "app", "Helm");
		// The run started before the edit and no longer found the issue.
		await sync(t, itemId, "low", NOW, { startedAt: NOW - 1, gone: true });
		expect((await row(t, itemId)).status).toBe("open");
		// A run that started after the edit and misses it closes the row.
		await sync(t, itemId, "low", NOW + 5_000, {
			startedAt: NOW + 1,
			gone: true,
		});
		expect((await row(t, itemId)).status).toBe("resolved");
	});

	it("does not move a row edited after the run read Linear", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const { sourceId } = item.origin;
		const other = await t.run(async (ctx) => {
			const source = await ctx.db.get(sourceId);
			if (!source) throw new Error("no source");
			const { _id, _creationTime, ...rest } = source;
			return await ctx.db.insert("sources", {
				...rest,
				name: "Nieuw",
				section: "new",
			});
		});
		await edit(t, itemId, "priority", "urgent");
		// Only Nieuw matched when this run read Linear, before the edit.
		await sync(t, itemId, "low", NOW, {
			startedAt: NOW - 1,
			sourceId: other,
		});
		expect(await row(t, itemId)).toMatchObject({
			section: "triaged",
			origin: { sourceId },
		});
	});

	it("leaves two same-time edits to the next sync's read", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		linear.step = 0;
		linear.clock = NOW + 1_000;
		await edit(t, itemId, "priority", "urgent");
		await edit(t, itemId, "priority", "high");
		// Which Linear kept is unknown: the row stays until a sync reads it.
		expect((await row(t, itemId)).issue?.priority).toBe("urgent");
		// The sync stamped like both edits reads what Linear kept: High.
		await sync(t, itemId, "high", NOW + 1_000);
		expect((await row(t, itemId)).issue?.priority).toBe("high");
	});

	it("writes to the source the row has when the edit runs", async () => {
		const t = setup();
		const linear = stubLinear();
		const itemId = await pulledRow(t, { app: { from: "project" } });
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const { sourceId } = item.origin;
		await t.run((ctx) =>
			ctx.db.patch(sourceId, { fields: { app: { from: "team" } } }),
		);
		await expect(edit(t, itemId, "app", "Helm")).rejects.toMatchObject({
			data: { code: "actionUnavailable" },
		});
		expect(linear.requests).toBe(0);
	});
});

describe("App picker's projects", () => {
	it("reads every team of a project past the first page", async () => {
		const t = setup();
		const itemId = await pulledRow(t, { app: { from: "project" } });
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const { sourceId } = item.origin;
		const source = await t.run((ctx) => ctx.db.get(sourceId));
		if (!source) throw new Error("no source");
		// 25 projects; "p-wide" works in 120 teams, the issue's team last.
		const wide = [...Array.from({ length: 119 }, (_, i) => `t-${i}`), TEAM];
		const projects = [
			...Array.from({ length: 24 }, (_, i) => ({
				id: `p-${i}`,
				teams: [`t-${i}`],
			})),
			{ id: "p-wide", teams: wide },
		];
		const page = (teams: string[], after: number, first: number) => {
			const nodes = teams.slice(after, after + first).map((id) => ({ id }));
			const end = after + nodes.length;
			return {
				nodes,
				pageInfo: { hasNextPage: end < teams.length, endCursor: String(end) },
			};
		};
		const queries: string[] = [];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init: RequestInit) => {
				const { query, variables } = JSON.parse(String(init.body));
				queries.push(query);
				if (query.includes("query Catalog")) {
					const first = Number(
						/teams\(first: (\d+)\)\s*{\s*nodes\s*{\s*id\s*}\s*pageInfo/.exec(
							query,
						)?.[1],
					);
					return Response.json({
						data: {
							viewer: { id: "u1" },
							teams: { nodes: [{ id: TEAM, key: "ENG", name: "Eng" }] },
							projects: {
								nodes: projects.map((p) => ({
									id: p.id,
									name: p.id,
									teams: page(p.teams, 0, first),
								})),
							},
							issueLabels: { nodes: [] },
							workflowStates: { nodes: [] },
							users: { nodes: [] },
						},
					});
				}
				if (query.includes("ProjectTeams")) {
					const data: Record<string, unknown> = {};
					for (const key of Object.keys(variables).filter((k) =>
						k.startsWith("p"),
					)) {
						const i = key.slice(1);
						const project = projects.find((p) => p.id === variables[key]);
						const first = Number(/teams\(first: (\d+), after/.exec(query)?.[1]);
						data[key] = project
							? {
									teams: page(project.teams, Number(variables[`c${i}`]), first),
								}
							: null;
					}
					return Response.json({ data });
				}
				return Response.json({ errors: [{ message: "unknown" }] });
			}),
		);
		const catalog = await t
			.withIdentity(ERIC)
			.action(api.sources.options, { connectionId: source.connectionId });
		const target = catalog.projects.find((p) => p.id === "p-wide");
		expect(target?.teamIds).toEqual(wide);
		expect(catalog.projects).toHaveLength(25);
		// Only the wide project needed more pages.
		expect(queries.filter((q) => q.includes("ProjectTeams")).length).toBe(3);
	});

	it("reads projects and labels past the first 250", async () => {
		const t = setup();
		const itemId = await pulledRow(t, { app: { from: "project" } });
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const { sourceId } = item.origin;
		const source = await t.run((ctx) => ctx.db.get(sourceId));
		if (!source) throw new Error("no source");
		const projects = Array.from({ length: 600 }, (_, i) => ({
			id: `p-${i}`,
			name: `Project ${i}`,
			teams: {
				nodes: [{ id: TEAM }],
				pageInfo: { hasNextPage: false, endCursor: null },
			},
		}));
		const labels = Array.from({ length: 300 }, (_, i) => ({
			id: `l-${i}`,
			name: `Label ${i}`,
			color: "#999",
			isGroup: i === 299,
			parent: null,
			team: null,
		}));
		const pageOf = <T>(all: T[], after: unknown) => {
			const start = Number(after ?? 0);
			const end = Math.min(start + 250, all.length);
			return {
				nodes: all.slice(start, end),
				pageInfo: { hasNextPage: end < all.length, endCursor: String(end) },
			};
		};
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init: RequestInit) => {
				const { query, variables } = JSON.parse(String(init.body));
				if (query.includes("MoreProjects"))
					return Response.json({
						data: { projects: pageOf(projects, variables.after) },
					});
				if (query.includes("MoreLabels"))
					return Response.json({
						data: { issueLabels: pageOf(labels, variables.after) },
					});
				if (query.includes("query Catalog"))
					return Response.json({
						data: {
							viewer: { id: "u1" },
							teams: { nodes: [{ id: TEAM, key: "ENG", name: "Eng" }] },
							projects: pageOf(projects, 0),
							issueLabels: pageOf(labels, 0),
							workflowStates: { nodes: [] },
							users: { nodes: [] },
						},
					});
				return Response.json({ errors: [{ message: "unknown" }] });
			}),
		);
		const catalog = await t
			.withIdentity(ERIC)
			.action(api.sources.options, { connectionId: source.connectionId });
		expect(catalog.projects).toHaveLength(600);
		expect(catalog.projects.at(-1)).toMatchObject({
			id: "p-599",
			teamIds: [TEAM],
		});
		expect(catalog.labels).toHaveLength(300);
		expect(catalog.labels.find((l) => l.isGroup)?.id).toBe("l-299");
	});
});

describe("sync ordering as rows age (APP-1326)", () => {
	/** `ctx` whose audit queries count the documents they return. */
	function counting(ctx: MutationCtx) {
		const reads = { docs: 0, queries: 0 };
		const wrap = (query: object): object =>
			new Proxy(query, {
				get(target, key) {
					const value = Reflect.get(target, key);
					if (typeof value !== "function") return value;
					return (...args: unknown[]) => {
						const out = value.apply(target, args);
						if (key === "first" || key === "unique")
							return out.then((doc: unknown) => {
								if (doc) reads.docs++;
								return doc;
							});
						if (key === "take" || key === "collect")
							return out.then((docs: unknown[]) => {
								reads.docs += docs.length;
								return docs;
							});
						return out && typeof out === "object" && !("then" in out)
							? wrap(out)
							: out;
					};
				},
			});
		const db = new Proxy(ctx.db, {
			get(target, key) {
				if (key === "query")
					return (table: "audit") => {
						reads.queries++;
						return wrap(target.query(table));
					};
				return Reflect.get(target, key);
			},
		});
		return { ctx: { ...ctx, db } as MutationCtx, reads };
	}

	/** Linear takes an edit at `linearAt`; its answer reaches Helm now. */
	async function answer(
		t: T,
		itemId: Id<"items">,
		field: "app" | "priority" | "risk" | "type",
		value: string,
		linearAt: number,
		fields: Doc<"sources">["fields"] = GROUPS,
	) {
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		await t.mutation(internal.sources.applyEdit, {
			owner: ERIC.subject,
			itemId,
			field,
			value,
			linearAt,
			rule: editRule(item.origin.sourceId, fields, field),
		});
	}

	/** A row from before APP-1326: its order only in audit rows. */
	async function legacyHistory(
		t: T,
		itemId: Id<"items">,
		rows: { action: string; detail?: object }[],
	) {
		await t.run(async (ctx) => {
			for (const entry of rows)
				await ctx.db.insert("audit", {
					owner: ERIC.subject,
					actor: "helm",
					action: entry.action,
					itemId,
					detail: entry.detail && JSON.stringify(entry.detail),
					at: NOW,
				});
		});
	}

	it("reads no audit rows once the row keeps its order", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const { sourceId } = item.origin;
		const ruleOf = (field: "app" | "priority" | "risk" | "type") =>
			editRule(sourceId, GROUPS, field);
		// A long life in the audit history, from before APP-1326.
		const rows: { action: string; detail?: object }[] = [];
		for (let i = 0; i < 400; i++)
			rows.push(
				{ action: "delivered" },
				{ action: "synced", detail: { linearAt: NOW + i * 10 } },
				{
					action: "edited",
					detail: {
						field: "priority",
						value: i % 2 ? "high" : "low",
						linearAt: NOW + i * 10 + 5,
						rule: ruleOf("priority"),
					},
				},
			);
		await legacyHistory(t, itemId, rows);
		// A stale snapshot reads that history and leaves the row alone,
		// unwritten: the history is read again next time.
		await sync(t, itemId, "urgent", NOW + 3_000);
		expect((await row(t, itemId)).issue?.priority).toBe("low");
		expect(await clockOf(t, itemId)).toBeFalsy();
		// A sync that writes the row writes its clock with it.
		await sync(t, itemId, "urgent", NOW + 3_997);
		expect((await row(t, itemId)).issue?.priority).toBe("urgent");
		expect(await clockOf(t, itemId)).toMatchObject({
			syncedAt: NOW + 3_997,
			edits: [{ field: "priority", value: "high", linearAt: NOW + 3_995 }],
		});
		await t.run(async (ctx) => {
			const current = await ctx.db.get(itemId);
			if (!current) throw new Error("no row");
			const { ctx: counted, reads } = counting(ctx);
			const history = await rowHistory(
				counted,
				current,
				ruleOf,
				legacyBudget(),
				"all",
			);
			expect(history?.edits.get("priority")).toMatchObject({ value: "high" });
			expect(history?.syncedAt).toBe(NOW + 3_997);
			expect(reads).toEqual({ docs: 0, queries: 0 });
		});
		await sync(t, itemId, "urgent", NOW + 5_000);
		expect((await row(t, itemId)).issue?.priority).toBe("urgent");
	});

	it("keeps each field's newest edit behind many edits of another", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		await answer(t, itemId, "risk", "high", NOW + 1_000);
		for (let i = 0; i < 25; i++)
			await answer(
				t,
				itemId,
				"priority",
				i % 2 ? "high" : "urgent",
				NOW + 2_000 + i,
			);
		// A run that read low before the edit lands after all of them.
		await sync(t, itemId, "low", NOW + 500, { startedAt: NOW - 1 });
		expect((await row(t, itemId)).tier).toBe("high");
		// An older Risico answer that arrives late does not win either.
		await answer(t, itemId, "risk", "medium", NOW + 900);
		expect((await row(t, itemId)).tier).toBe("high");
	});

	it("keeps the newest edit of a field behind many late older answers", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		await answer(t, itemId, "risk", "high", NOW + 1_000);
		for (let i = 0; i < 15; i++)
			await answer(t, itemId, "risk", "medium", NOW + 100 + i);
		await sync(t, itemId, "low", NOW + 50, { startedAt: NOW - 1 });
		expect((await row(t, itemId)).tier).toBe("high");
	});

	it("keeps an edit's own time when an older answer arrives later", async () => {
		const t = setup();
		stubLinear();
		const fields = { app: { from: "project" as const } };
		const itemId = await pulledRow(t, fields);
		// Linear takes Helm at NOW + 1s; Helm records it at NOW.
		await answer(t, itemId, "app", "Helm", NOW + 1_000, fields);
		// A run starts, then an older answer arrives late.
		vi.setSystemTime(NOW + 10);
		await answer(t, itemId, "app", "Gather", NOW + 500, fields);
		// The run read the renamed project after the edit landed.
		await sync(t, itemId, "low", NOW + 1_000, {
			app: "Helm app",
			startedAt: NOW + 5,
		});
		expect((await row(t, itemId)).app).toBe("Helm app");
		// The late answer changes no kept edit (APP-2124): a run that started
		// before it can still close the row.
		await sync(t, itemId, "low", NOW + 1_000, {
			startedAt: NOW + 5,
			gone: true,
		});
		expect((await row(t, itemId)).status).toBe("resolved");
	});

	it("keeps an edit a same-time snapshot may have cut a label from", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		await edit(t, itemId, "risk", "high");
		// Read after the edit landed, but past the label cap: the Risico
		// label may be one it did not read.
		await sync(t, itemId, "low", NOW + 1_000, {
			startedAt: NOW + 1,
			labelsCut: true,
		});
		expect((await row(t, itemId)).tier).toBe("high");
	});

	it("keeps a project name past the label cap from a later run", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, { app: { from: "project" }, ...GROUPS });
		await edit(t, itemId, "app", "Helm");
		// The issue has many labels, but App comes from its project.
		await sync(t, itemId, "low", NOW + 1_000, {
			app: "Helm app",
			startedAt: NOW + 1,
			labelsCut: true,
		});
		expect((await row(t, itemId)).app).toBe("Helm app");
	});

	it("keeps edits recorded before the row kept its order", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const ruleOf = (field: "risk" | "priority") =>
			editRule(
				item.origin.type === "pull" ? item.origin.sourceId : "",
				GROUPS,
				field,
			);
		await t.run((ctx) => ctx.db.patch(itemId, { tier: "high" }));
		const rows: { action: string; detail?: object }[] = [
			{
				action: "edited",
				detail: {
					field: "risk",
					value: "high",
					linearAt: NOW + 1_000,
					rule: ruleOf("risk"),
				},
			},
		];
		for (let i = 0; i < 15; i++)
			rows.push({
				action: "edited",
				detail: {
					field: "priority",
					value: "urgent",
					linearAt: NOW + 2_000 + i,
					rule: ruleOf("priority"),
				},
			});
		await legacyHistory(t, itemId, rows);
		// A late older Risico answer, then an older run, after the deploy.
		await answer(t, itemId, "risk", "medium", NOW + 900);
		await sync(t, itemId, "low", NOW + 500, { startedAt: NOW - 1 });
		expect((await row(t, itemId)).tier).toBe("high");
		await sync(t, itemId, "low", NOW + 1_000, {
			startedAt: NOW + 1,
			labelsCut: true,
		});
		expect((await row(t, itemId)).tier).toBe("high");
	});

	/** Eric's sources, `per` pulled rows each, every row edited once. */
	async function fullAccount(
		t: T,
		per: number,
		row: Partial<Doc<"items">> = {},
		synced = 0,
	) {
		const sourceIds = await t.run(async (ctx) => {
			const connectionId = await ctx.db.insert("connections", {
				owner: ERIC.subject,
				kind: "issues",
				provider: "linear",
				auth: "oauth",
				name: "Linear",
				status: "active",
				createdAt: NOW,
				updatedAt: NOW,
			});
			const ids: Id<"sources">[] = [];
			for (let s = 0; s < SOURCE_MAX_ENABLED; s++)
				ids.push(
					await ctx.db.insert("sources", {
						owner: ERIC.subject,
						connectionId,
						kind: "issueQuery",
						name: `Bron ${s}`,
						enabled: true,
						section: "triaged",
						filter: {},
						fields: GROUPS,
						createdAt: NOW + s,
						updatedAt: NOW,
					}),
				);
			return ids;
		});
		// In batches, so the seeding stays within the transaction limits too.
		const batch = 20;
		for (const [s, sourceId] of sourceIds.entries())
			for (let from = 0; from < per; from += batch)
				await t.run(async (ctx) => {
					for (let i = from; i < Math.min(per, from + batch); i++) {
						const itemId = await ctx.db.insert("items", {
							owner: ERIC.subject,
							origin: { type: "pull", sourceId, externalId: `uuid-${s}-${i}` },
							section: "triaged",
							kind: "triage",
							title: "Issue",
							tier: "low",
							issue: { priority: "low", type: "Bug", state: "Todo" },
							options: [{ label: "Klopt" }],
							recommended: 0,
							links: [],
							refs: [],
							blocksWork: false,
							dedupeKey: `linear:uuid-${s}-${i}`,
							postHash: "pull",
							status: "open",
							sourceCreatedAt: NOW,
							createdAt: NOW,
							updatedAt: NOW,
							...row,
						});
						// From before APP-1326: the order only in the audit history.
						for (let k = 0; k < synced; k++)
							await ctx.db.insert("audit", {
								owner: ERIC.subject,
								actor: "helm",
								action: "synced",
								itemId,
								detail: JSON.stringify({ linearAt: NOW + k }),
								at: NOW,
							});
						await ctx.db.insert("audit", {
							owner: ERIC.subject,
							actor: "user",
							action: "edited",
							itemId,
							detail: JSON.stringify({
								field: "priority",
								value: "high",
								linearAt: NOW + 1_000,
								rule: editRule(sourceId, GROUPS, "priority"),
							}),
							at: NOW,
						});
					}
				});
		return sourceIds;
	}

	function fullRun(
		t: T,
		sourceIds: Id<"sources">[],
		per: number,
		readAt: number,
		startedAt: number,
	) {
		return t.mutation(internal.sync.apply, {
			owner: ERIC.subject,
			startedAt,
			results: sourceIds.map((sourceId, s) => ({
				sourceId,
				provider: "linear",
				sourceVersion: NOW,
				rows: Array.from({ length: per }, (_, i) => ({
					externalId: `uuid-${s}-${i}`,
					key: `ENG-${s}-${i}`,
					url: `https://linear.app/acme/issue/ENG-${s}-${i}`,
					title: `Issue at ${readAt}`,
					tier: "low" as const,
					issue: { priority: "low" as const, type: "Bug", state: "Todo" },
					sourceCreatedAt: NOW,
					providerUpdatedAt: readAt,
				})),
			})),
		});
	}

	/** Runs the scheduled background migration calls until none is left. */
	async function migrate(t: T) {
		const done = new Set<string>();
		for (;;) {
			const next = (await scheduledMigrations(t)).find(
				(job) => !done.has(job._id),
			);
			if (!next) return done.size;
			done.add(next._id);
			await t.mutation(
				internal.sync.migratePullClocks,
				next.args[0] as { owner: string; itemIds: Id<"items">[] },
			);
			if (done.size > 100) throw new Error("migration does not end");
		}
	}

	/** A full clock of wide Triaged edits on the row, one per rule. */
	async function recordEditsFor(
		ctx: MutationCtx,
		item: Doc<"items">,
		value: string,
	) {
		for (let rule = 0; rule < CLOCK_RULES; rule++) {
			const current = await ctx.db.get(item._id);
			if (!current) throw new Error("no row");
			await recordEdit(ctx, current, undefined, {
				rule: `rule-${rule}`,
				field: "type",
				value,
				linearAt: NOW + rule,
				at: NOW + rule,
			});
		}
	}

	/** A row's whole order, its edits included. */
	const clockOf = (t: T, itemId: Id<"items">) =>
		t.run(async (ctx) => {
			const item = await ctx.db.get(itemId);
			return item ? readClock(ctx, item) : undefined;
		});

	/** Every pulled row's whole order. */
	const clocks = (t: T) =>
		t.run(async (ctx) => {
			const items = await ctx.db.query("items").collect();
			return Promise.all(
				items
					.filter((item) => item.origin.type === "pull")
					.map((item) => readClock(ctx, item)),
			);
		});

	const scheduledMigrations = (t: T) =>
		t.run(async (ctx) =>
			(await ctx.db.system.query("_scheduled_functions").collect()).filter(
				(job) => job.name.includes("migratePullClocks"),
			),
		);

	it("applies full runs within Convex's transaction limits", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		stubLinear();
		const per = 200;
		// Long-lived rows: many syncs and an edit each, before APP-1326.
		const sourceIds = await fullAccount(t, per, {}, 80);
		// The first run reads what its budget allows; the rest of the rows stay
		// as they show and the background migration reads their histories.
		await fullRun(t, sourceIds, per, NOW + 2_000, NOW + 1);
		const first = await t.run((ctx) => ctx.db.query("items").collect());
		const shown = first.filter(
			(item) => item.title === `Issue at ${NOW + 2_000}`,
		);
		expect(shown.length).toBeGreaterThan(0);
		expect(shown.length).toBeLessThan(first.length);
		expect(await scheduledMigrations(t)).toHaveLength(1);
		expect(await migrate(t)).toBeGreaterThan(1);
		expect(
			(await clocks(t)).every(
				(clock) => clock?.edits.length === 1 && clock.legacyAfter === undefined,
			),
		).toBe(true);
		// The next run reads nothing but the rows, and shows them all.
		await fullRun(t, sourceIds, per, NOW + 3_000, NOW + 2);
		const items = await t.run((ctx) => ctx.db.query("items").collect());
		expect(
			items.every((item) => item.title === `Issue at ${NOW + 3_000}`),
		).toBe(true);
	}, 120_000);

	it("reopens a full account's rows within Convex's transaction limits", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		stubLinear();
		const per = 200;
		const sourceIds = await fullAccount(
			t,
			per,
			{
				status: "resolved",
				outcome: { type: "obsolete" },
				closedAt: NOW,
			},
			80,
		);
		await fullRun(t, sourceIds, per, NOW + 2_000, NOW + 1);
		await migrate(t);
		await fullRun(t, sourceIds, per, NOW + 3_000, NOW + 2);
		const items = await t.run((ctx) => ctx.db.query("items").collect());
		expect(items.every((item) => item.status === "open")).toBe(true);
		expect((await clocks(t)).every((clock) => clock?.edits.length === 1)).toBe(
			true,
		);
	}, 120_000);

	it("reads only the rows it was given, however many items the account has", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		await legacyHistory(
			t,
			itemId,
			Array.from({ length: LEGACY_READS + 1 }, (_, i) => ({
				action: "synced",
				detail: { linearAt: NOW - 5_000 + i },
			})),
		);
		await sync(t, itemId, "high", NOW, { startedAt: NOW + 1 });
		expect(await scheduledMigrations(t)).toHaveLength(1);
		// Large closed posts, more than one transaction could read.
		for (let b = 0; b < 9; b++)
			await t.run(async (ctx) => {
				for (let i = 0; i < 100; i++)
					await ctx.db.insert("items", {
						owner: ERIC.subject,
						origin: { type: "mcp", clientId: "c" },
						section: "choice",
						kind: "choice",
						title: "Request",
						details: "a".repeat(20_000),
						options: [{ label: "Ok" }],
						links: [],
						refs: [],
						blocksWork: false,
						dedupeKey: `a-${b}-${i}`,
						postHash: "posted",
						status: "resolved",
						outcome: { type: "obsolete" },
						createdAt: NOW,
						updatedAt: NOW,
					});
			});
		expect(await migrate(t)).toBe(1);
		expect((await row(t, itemId)).pullClock?.legacyAfter).toBeUndefined();
	}, 60_000);

	it("shows an edit recorded while the row's order was read, once read", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		stubLinear();
		const itemId = await pulledRow(t, GROUPS, { tier: undefined });
		await legacyHistory(
			t,
			itemId,
			Array.from({ length: LEGACY_READS }, (_, i) => ({
				action: "synced",
				detail: { linearAt: NOW - 5_000 + i },
			})),
		);
		await answer(t, itemId, "risk", "high", NOW);
		expect(await scheduledMigrations(t)).toHaveLength(1);
		await migrate(t);
		expect((await clockOf(t, itemId))?.edits[0]?.value).toBe("high");
		// Linear's snapshot, its label cut, otherwise as the row shows.
		for (let i = 1; i <= 2; i++)
			await sync(t, itemId, "low", NOW, {
				startedAt: NOW + i,
				labelsCut: true,
				tier: null,
			});
		expect((await row(t, itemId)).tier).toBe("high");
	}, 60_000);

	it("keeps when an answer was first recorded when it comes again", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		stubLinear();
		const fields = { app: { from: "project" as const } };
		const itemId = await pulledRow(t, fields, { app: "Helm", appKey: "helm" });
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const rule = editRule(item.origin.sourceId, fields, "app");
		await legacyHistory(t, itemId, [
			...Array.from({ length: LEGACY_READS }, (_, i) => ({
				action: "synced",
				detail: { linearAt: NOW - 5_000 + i },
			})),
			{
				action: "edited",
				detail: { field: "app", value: "Helm", linearAt: NOW, rule },
			},
		]);
		vi.setSystemTime(NOW + 10);
		await answer(t, itemId, "app", "Helm", NOW, fields);
		await migrate(t);
		// A run that started after the first answer holds a rename since.
		await sync(t, itemId, "low", NOW, { startedAt: NOW + 5, app: "Renamed" });
		const result = await row(t, itemId);
		expect({
			name: result.app,
			at: (await clockOf(t, itemId))?.edits[0]?.at,
		}).toEqual({
			name: "Renamed",
			at: NOW,
		});
	}, 60_000);

	describe("a retry that changes no kept edit (APP-2124)", () => {
		/** A second Triaged source in another section that also matches. */
		async function otherSource(t: T, itemId: Id<"items">) {
			const item = await row(t, itemId);
			if (item.origin.type !== "pull") throw new Error("pulled row expected");
			const { sourceId } = item.origin;
			const other = await t.run(async (ctx) => {
				const source = await ctx.db.get(sourceId);
				if (!source) throw new Error("no source");
				const { _id, _creationTime, ...rest } = source;
				return await ctx.db.insert("sources", {
					...rest,
					name: "Nieuw",
					section: "new",
				});
			});
			return { sourceId, other };
		}

		/** Answers `answers` in order, each 10 ms after the one before. */
		async function answers(
			t: T,
			itemId: Id<"items">,
			list: { value: string; linearAt: number }[],
		) {
			for (const [i, { value, linearAt }] of list.entries()) {
				vi.setSystemTime(NOW + 10 * i);
				await answer(t, itemId, "priority", value, linearAt);
			}
		}

		// High, then Urgent at the same Linear time; the sync starts after
		// both (NOW + 15) and Urgent comes again while it runs (NOW + 20).
		const tied = [
			{ value: "high", linearAt: NOW + 1_000 },
			{ value: "urgent", linearAt: NOW + 1_000 },
			{ value: "urgent", linearAt: NOW + 1_000 },
		];
		// Urgent, then a newer High; the older Urgent comes again (NOW + 20)
		// after the sync started (NOW + 15).
		const older = [
			{ value: "urgent", linearAt: NOW + 1_000 },
			{ value: "high", linearAt: NOW + 2_000 },
			{ value: "urgent", linearAt: NOW + 1_000 },
		];

		for (const [name, list] of [
			["a different value at a tied time", tied],
			["an older answer", older],
		] as const) {
			it(`closes the row after a retry of ${name}`, async () => {
				const t = setup();
				stubLinear();
				const itemId = await pulledRow(t, GROUPS);
				await answers(t, itemId, list);
				await sync(t, itemId, "low", NOW + 3_000, {
					startedAt: NOW + 15,
					gone: true,
				});
				expect((await row(t, itemId)).status).toBe("resolved");
			});

			it(`moves the row after a retry of ${name}`, async () => {
				const t = setup();
				stubLinear();
				const itemId = await pulledRow(t, GROUPS);
				const { other } = await otherSource(t, itemId);
				await answers(t, itemId, list);
				await sync(t, itemId, "high", NOW + 3_000, {
					startedAt: NOW + 15,
					sourceId: other,
				});
				expect(await row(t, itemId)).toMatchObject({
					section: "new",
					origin: { sourceId: other },
				});
			});
		}

		it("still keeps a row a new edit after the run started reaches", async () => {
			const t = setup();
			stubLinear();
			const itemId = await pulledRow(t, GROUPS);
			const { sourceId, other } = await otherSource(t, itemId);
			await answers(t, itemId, [
				{ value: "high", linearAt: NOW + 1_000 },
				{ value: "urgent", linearAt: NOW + 1_000 },
				// New at its time: the order now keeps it.
				{ value: "low", linearAt: NOW + 2_000 },
			]);
			await sync(t, itemId, "high", NOW + 3_000, {
				startedAt: NOW + 15,
				sourceId: other,
			});
			expect(await row(t, itemId)).toMatchObject({
				section: "triaged",
				origin: { sourceId },
			});
			await sync(t, itemId, "high", NOW + 3_000, {
				startedAt: NOW + 15,
				gone: true,
			});
			expect((await row(t, itemId)).status).toBe("open");
		});

		for (const [name, ambiguous] of [
			["", false],
			[" beside an ambiguous edit of another field", true],
		] as const)
			for (const run of ["closes", "moves"] as const)
				it(`${run} a row whose retry came during its migration${name}`, async () => {
					const t = convexTest({ schema, modules, transactionLimits: true });
					stubLinear();
					const itemId = await pulledRow(t, GROUPS);
					const { sourceId, other } = await otherSource(t, itemId);
					const ruleOf = (field: "priority" | "risk") =>
						editRule(sourceId, GROUPS, field);
					const tied = (value: string) => ({
						action: "edited",
						detail: {
							field: "priority",
							value,
							linearAt: NOW - 100,
							rule: ruleOf("priority"),
						},
					});
					await legacyHistory(t, itemId, [
						// In the migration's first part: Priority stays ambiguous.
						...(ambiguous ? [tied("high"), tied("urgent")] : []),
						...Array.from({ length: LEGACY_READS }, (_, i) => ({
							action: "synced",
							detail: { linearAt: NOW - 5_000 + i },
						})),
						// Recorded at NOW, like every legacy row here.
						{
							action: "edited",
							detail: {
								field: "risk",
								value: "high",
								linearAt: NOW,
								rule: ruleOf("risk"),
							},
						},
					]);
					vi.setSystemTime(NOW + 10);
					await answer(t, itemId, "risk", "high", NOW);
					await migrate(t);
					expect(await clockOf(t, itemId)).toMatchObject({ editedAt: NOW });
					// A run that started after the first answer, before the retry.
					await sync(t, itemId, "low", NOW, {
						startedAt: NOW + 5,
						...(run === "closes" ? { gone: true } : { sourceId: other }),
					});
					expect(await row(t, itemId)).toMatchObject(
						run === "closes"
							? { status: "resolved" }
							: { section: "new", origin: { sourceId: other } },
					);
				}, 60_000);
	});

	it("goes on reading a closed row's order after an edit answer", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		stubLinear();
		const itemId = await pulledRow(t, GROUPS, {
			status: "resolved",
			outcome: { type: "obsolete" },
			closedAt: NOW,
		});
		await legacyHistory(
			t,
			itemId,
			Array.from({ length: LEGACY_READS + 1 }, (_, i) => ({
				action: "synced",
				detail: { linearAt: NOW - 5_000 + i },
			})),
		);
		await answer(t, itemId, "risk", "high", NOW);
		expect(await scheduledMigrations(t)).toHaveLength(1);
		await migrate(t);
		expect((await row(t, itemId)).pullClock?.legacyAfter).toBeUndefined();
	}, 60_000);

	it("keeps a legacy edit behind many later audit rows", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const rule = editRule(item.origin.sourceId, GROUPS, "risk");
		await t.run((ctx) => ctx.db.patch(itemId, { tier: "high" }));
		await legacyHistory(t, itemId, [
			{
				action: "edited",
				detail: { field: "risk", value: "high", linearAt: NOW + 1_000, rule },
			},
			...Array.from({ length: 30 }, () => ({ action: "delivered" })),
		]);
		await sync(t, itemId, "low", NOW + 1_000, {
			startedAt: NOW + 1,
			labelsCut: true,
		});
		expect((await row(t, itemId)).tier).toBe("high");
	});

	it("keeps a legacy row a run that started before its edit no longer found", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		await legacyHistory(t, itemId, [
			{
				action: "edited",
				detail: {
					field: "risk",
					value: "high",
					linearAt: NOW + 1_000,
					rule: editRule(item.origin.sourceId, GROUPS, "risk"),
				},
			},
			...Array.from({ length: 30 }, () => ({ action: "delivered" })),
		]);
		await sync(t, itemId, "low", NOW + 1_000, { startedAt: NOW, gone: true });
		expect((await row(t, itemId)).status).toBe("open");
	});

	it("keeps a field's legacy edit behind many edits of another", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const { sourceId } = item.origin;
		await t.run((ctx) => ctx.db.patch(itemId, { tier: "high" }));
		await legacyHistory(t, itemId, [
			{
				action: "edited",
				detail: {
					field: "risk",
					value: "high",
					linearAt: NOW + 1_000,
					rule: editRule(sourceId, GROUPS, "risk"),
				},
			},
			...Array.from({ length: 25 }, (_, i) => ({
				action: "edited",
				detail: {
					field: "priority",
					value: "urgent",
					linearAt: NOW + 2_000 + i,
					rule: editRule(sourceId, GROUPS, "priority"),
				},
			})),
		]);
		await answer(t, itemId, "risk", "low", NOW + 900);
		expect((await row(t, itemId)).tier).toBe("high");
	});

	it("reads a history past one budget in the background, losing nothing", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		await t.run((ctx) => ctx.db.patch(itemId, { tier: "high" }));
		await legacyHistory(t, itemId, [
			{
				action: "edited",
				detail: {
					field: "risk",
					value: "high",
					linearAt: NOW + 1_000,
					rule: editRule(item.origin.sourceId, GROUPS, "risk"),
				},
			},
			...Array.from({ length: LEGACY_READS * 2 }, () => ({
				action: "delivered",
			})),
		]);
		// The sync reads one budget and leaves the row as it shows.
		await sync(t, itemId, "urgent", NOW + 500);
		expect(await row(t, itemId)).toMatchObject({
			tier: "high",
			issue: { priority: "low" },
			pullClock: { legacyAfter: expect.any(Number) },
		});
		expect(await scheduledMigrations(t)).toHaveLength(1);
		// An answer meanwhile is recorded, and shown by a sync once it counts.
		await answer(t, itemId, "priority", "high", NOW + 600);
		expect((await row(t, itemId)).issue?.priority).toBe("low");
		expect(await migrate(t)).toBeGreaterThan(0);
		expect(await clockOf(t, itemId)).toMatchObject({
			edits: expect.arrayContaining([
				expect.objectContaining({ field: "risk", value: "high" }),
				expect.objectContaining({ field: "priority", value: "high" }),
			]),
		});
		await sync(t, itemId, "urgent", NOW + 500);
		expect(await row(t, itemId)).toMatchObject({
			tier: "high",
			issue: { priority: "high" },
		});
	});

	it("reopens a row with a same-time edit its labels may have cut", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		await edit(t, itemId, "risk", "high");
		await t.run((ctx) =>
			ctx.db.patch(itemId, {
				status: "resolved",
				outcome: { type: "obsolete" },
				closedAt: NOW,
			}),
		);
		await sync(t, itemId, "low", NOW + 1_000, {
			startedAt: NOW + 1,
			labelsCut: true,
		});
		expect(await row(t, itemId)).toMatchObject({
			status: "open",
			tier: "high",
		});
	});

	it("ignores an older read of a row the sync just inserted", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const { sourceId } = item.origin;
		await t.run((ctx) => ctx.db.delete(itemId));
		const run = (title: string, readAt: number, startedAt: number) =>
			t.mutation(internal.sync.apply, {
				owner: ERIC.subject,
				startedAt,
				results: [
					{
						sourceId,
						provider: "linear",
						rows: [
							{
								externalId: ISSUE,
								key: "ENG-1",
								url: "https://linear.app/acme/issue/ENG-1",
								title,
								tier: "low",
								issue: { priority: "low", type: "Bug", state: "Todo" },
								sourceCreatedAt: NOW,
								providerUpdatedAt: readAt,
							},
						],
					},
				],
			});
		await run("Newer", NOW + 2_000, NOW + 1);
		await run("Older", NOW + 1_000, NOW + 2);
		const rows = await t.run((ctx) => ctx.db.query("items").collect());
		expect(rows.map((r) => r.title)).toEqual(["Newer"]);
	});

	it("keeps each field's newest rule past the clock's cap", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		await answer(t, itemId, "risk", "high", NOW + 1_000);
		// Soort under many mappings, each its own rule.
		vi.setSystemTime(NOW + 10);
		for (let i = 0; i < CLOCK_RULES + 4; i++)
			await answer(t, itemId, "type", "Feature", NOW + 2_000 + i, {
				...GROUPS,
				type: { labelGroup: `g-type-${i}` },
			});
		await answer(t, itemId, "risk", "low", NOW + 900);
		expect((await row(t, itemId)).tier).toBe("high");
		expect((await clockOf(t, itemId))?.edits.length).toBe(CLOCK_RULES);
	});

	it("keeps an edit Linear took on a row that closed meanwhile", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		await t.run((ctx) =>
			ctx.db.patch(itemId, {
				status: "resolved",
				outcome: { type: "obsolete" },
				closedAt: NOW,
			}),
		);
		await answer(t, itemId, "risk", "high", NOW + 1_000);
		// An older read does not reopen it: the edit may be why it closed.
		await sync(t, itemId, "low", NOW + 500, { startedAt: NOW - 1 });
		expect((await row(t, itemId)).status).toBe("resolved");
	});
	it("keeps a newer run's errors when an older good run lands after it", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const { sourceId } = item.origin;
		await sync(t, itemId, "low", NOW, { startedAt: NOW + 1_000 });
		// The newest run: every source fails.
		await t.mutation(internal.sync.apply, {
			owner: ERIC.subject,
			startedAt: NOW + 3_000,
			results: [
				{ sourceId, provider: "linear", error: "unreachable", rows: [] },
			],
		});
		// An older run that read Linear fine lands after it.
		await sync(t, itemId, "high", NOW + 2_000, { startedAt: NOW + 2_000 });
		const source = await t.run((ctx) => ctx.db.get(sourceId));
		expect(source).toMatchObject({
			lastError: "unreachable",
			lastSyncAt: NOW + 1_000,
			lastRunAt: NOW + 3_000,
		});
		expect((await row(t, itemId)).issue?.priority).toBe("low");
		// A newer good run clears the error.
		await sync(t, itemId, "high", NOW + 4_000, { startedAt: NOW + 4_000 });
		expect(await t.run((ctx) => ctx.db.get(sourceId))).toMatchObject({
			lastSyncAt: NOW + 4_000,
		});
		expect(
			(await t.run((ctx) => ctx.db.get(sourceId)))?.lastError,
		).toBeUndefined();
	});

	it("shows a renamed project once a run starts after the edit", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, { app: { from: "project" } });
		// Linear stamps the edit NOW + 1s; Helm records it at NOW.
		await edit(t, itemId, "app", "Helm");
		// The project is renamed in Linear: the issue keeps its updatedAt.
		// A run that started before the edit landed may have read before it.
		await sync(t, itemId, "low", NOW + 1_000, {
			app: "Helm app",
			startedAt: NOW - 1,
		});
		expect((await row(t, itemId)).app).toBe("Helm");
		// A run that started after it holds the edit: its name stands.
		await sync(t, itemId, "low", NOW + 1_000, {
			app: "Helm app",
			startedAt: NOW + 1,
		});
		expect((await row(t, itemId)).app).toBe("Helm app");
	});
	it("keeps a rename a sync showed when the same answer comes again", async () => {
		const t = setup();
		const linear = stubLinear();
		const id = await pulledRow(t, { app: { from: "project" } });
		linear.hold = true;
		linear.step = 0;
		const first = edit(t, id, "app", "Helm");
		await vi.waitFor(() => expect(linear.held).toHaveLength(1));
		const second = edit(t, id, "app", "Helm");
		await vi.waitFor(() => expect(linear.held).toHaveLength(2));
		linear.held[0]?.();
		await first;
		const at = Date.now();
		vi.setSystemTime(at + 10);
		await sync(t, id, "low", NOW, { startedAt: at + 5, app: "Renamed" });
		expect((await row(t, id)).app).toBe("Renamed");
		vi.setSystemTime(at + 20);
		linear.held[1]?.();
		await second;
		expect((await row(t, id)).app).toBe("Renamed");
	});
	it("asks for no run when the account deleted its data meanwhile", async () => {
		const t = setup();
		stubLinear();
		const id = await pulledRow(t, GROUPS);
		await legacyHistory(
			t,
			id,
			Array.from({ length: 4000 }, (_, i) => ({
				action: "synced",
				detail: { linearAt: NOW - i },
			})),
		);
		await sync(t, id, "low", NOW, { startedAt: NOW + 1 });
		const [job] = await scheduledMigrations(t);
		const me = t.withIdentity(ERIC);
		for (let i = 0; i < 100; i++)
			if (
				(
					await me.mutation(internal.account.deleteBatch, {
						expectedSubject: ERIC.subject,
					})
				).done
			)
				break;
		expect(await t.run((ctx) => ctx.db.get(id))).toBeNull();
		await t.mutation(internal.sync.migratePullClocks, job.args[0]);
	}, 60000);
	it("finishes two migrations of the same rows", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		stubLinear();
		const ids = await fullAccount(t, 40, {}, 60);
		for (let i = 0; i < 2; i++)
			await fullRun(t, ids, 40, NOW + 2000 + i, NOW + 1 + i);
		expect(await scheduledMigrations(t)).toHaveLength(2);
		await migrate(t);
		expect(
			(await clocks(t)).every(
				(clock) => clock?.edits.length === 1 && clock.legacyAfter === undefined,
			),
		).toBe(true);
	}, 60000);
	it("reopens a full account of wide legacy rows within the byte limit", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		stubLinear();
		const ids = await fullAccount(t, 0);
		const wide = {
			title: "文".repeat(200),
			app: "集".repeat(60),
			issue: {
				priority: "high" as const,
				type: "事".repeat(100),
				state: "程".repeat(50),
			},
			uncertainty: `label:${"例".repeat(100)}`,
		};
		const run = (at: number, missing = false) =>
			t.mutation(internal.sync.apply, {
				owner: ERIC.subject,
				startedAt: at,
				results: ids.map((sourceId, s) => ({
					sourceId,
					provider: "linear",
					sourceVersion: NOW,
					rows: missing
						? []
						: Array.from({ length: 200 }, (_, i) => ({
								externalId:
									"52bc3ddc-9d18-4703-9256-" +
									String(200 * s + i).padStart(12, "0"),
								key: `ENG-${200 * s + i}`,
								url:
									"https://linear.app/acme/issue/ENG-" +
									(200 * s + i) +
									"/" +
									"a".repeat(80),
								...wide,
								tier: "low" as const,
								sourceCreatedAt: NOW,
								providerUpdatedAt: at,
							})),
				})),
			});
		expect((await run(NOW)).inserted).toBe(1000);
		// Simulate deployment after APP-1198 had inserted and closed the rows.
		expect((await run(NOW + 1, true)).closed).toBe(1000);
		const items = await t.run((ctx) => ctx.db.query("items").collect());
		for (let b = 0; b < 10; b++)
			await t.run(async (ctx) => {
				for (const item of items.slice(100 * b, 100 * b + 100)) {
					if (item.origin.type !== "pull")
						throw new Error("pulled row expected");
					if (item.pullClock)
						await ctx.db.patch(item._id, { pullClock: undefined });
					for (const [field, value] of [
						["priority", "high"],
						["type", wide.issue.type],
					] as const)
						await ctx.db.insert("audit", {
							owner: ERIC.subject,
							actor: "user",
							action: "edited",
							itemId: item._id,
							at: NOW,
							detail: JSON.stringify({
								field,
								value,
								linearAt: NOW,
								rule: editRule(item.origin.sourceId, GROUPS, field),
							}),
						});
				}
			});
		expect((await run(NOW + 2)).updated).toBe(1000);
	}, 120000);

	// Also an older rule's answer stamped like the current rule's: both may
	// be the current one, so neither goes (recheck 9).
	it.each([
		["older", NOW + 800],
		["the same", NOW + 1_000],
	])(
		"keeps the newest Linear edit of a field past the cap, the other rule's at %s Linear time",
		async (_, oldAt) => {
			const t = setup();
			stubLinear();
			const itemId = await pulledRow(t, GROUPS);
			const item = await row(t, itemId);
			if (item.origin.type !== "pull") throw new Error("pulled row expected");
			const { sourceId } = item.origin;
			await answer(t, itemId, "risk", "high", NOW + 1_000);
			// An older rule's answer, recorded later.
			vi.setSystemTime(NOW + 100);
			await answer(t, itemId, "risk", "low", oldAt, {
				...GROUPS,
				risk: { labelGroup: "old-risk" },
			});
			for (let i = 0; i < CLOCK_RULES - 1; i++) {
				vi.setSystemTime(NOW + 200 + i * 50);
				const fields = { ...GROUPS, type: { labelGroup: `type-${i}` } };
				await t.run((ctx) => ctx.db.patch(sourceId, { fields }));
				await answer(t, itemId, "type", "Feature", NOW + 2_000 + i, fields);
			}
			expect((await row(t, itemId)).tier).toBe("high");
			vi.setSystemTime(NOW + 1_100);
			await answer(t, itemId, "risk", "med", NOW + 900);
			expect((await row(t, itemId)).tier).toBe("high");
		},
	);

	// A snapshot stamped like the newest edit, read by a run that started
	// after Helm recorded it, reads no edits either (recheck 9).
	it.each([
		["newer than", NOW + 60_000],
		["stamped like", NOW + CLOCK_RULES - 1],
	])(
		"syncs a full account of wide rows with many edit rules within the byte limit, the snapshot %s the edits",
		async (_, readAt) => {
			const t = convexTest({ schema, modules, transactionLimits: true });
			stubLinear();
			const ids = await fullAccount(t, 0);
			const wide = {
				title: "文".repeat(200),
				app: "集".repeat(60),
				issue: {
					priority: "high" as const,
					type: "事".repeat(120),
					state: "程".repeat(60),
				},
				uncertainty: `label:${"例".repeat(120)}`,
			};
			const run = (at: number, updatedAt = at) =>
				t.mutation(internal.sync.apply, {
					owner: ERIC.subject,
					startedAt: at,
					results: ids.map((sourceId, s) => ({
						sourceId,
						provider: "linear",
						sourceVersion: NOW,
						rows: Array.from({ length: 200 }, (_, i) => ({
							externalId: `52bc3ddc-9d18-4703-9256-${String(200 * s + i).padStart(12, "0")}`,
							key: `ENG-${200 * s + i}`,
							url: `https://linear.app/acme/issue/ENG-${200 * s + i}/${"a".repeat(80)}`,
							...wide,
							tier: "high" as const,
							sourceCreatedAt: NOW,
							providerUpdatedAt: updatedAt,
						})),
					})),
				});
			expect((await run(NOW - 1)).inserted).toBe(1000);
			// Each row edited under the full clock's worth of rules.
			const items = await t.run((ctx) => ctx.db.query("items").collect());
			for (let b = 0; b < 50; b++)
				await t.run(async (ctx) => {
					for (const item of items.slice(20 * b, 20 * b + 20))
						await recordEditsFor(ctx, item, wide.issue.type);
				});
			vi.setSystemTime(NOW + 60_000);
			expect((await run(NOW + 60_000, readAt)).updated).toBe(0);
		},
		120_000,
	);

	it("keeps every row's edits while an account deletion is part way", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		await answer(t, itemId, "priority", "high", NOW + 1_000);
		const { _id, _creationTime, pullClock, ...other } = await row(t, itemId);
		await t.run(async (ctx) => {
			for (let i = 0; i < 200; i++) {
				const other_ = await ctx.db.insert("items", {
					...other,
					dedupeKey: `other-${i}`,
				});
				const fresh = await ctx.db.get(other_);
				if (!fresh) throw new Error("no row");
				await recordEdit(ctx, fresh, undefined, {
					rule: "rule",
					field: "priority",
					value: "high",
					linearAt: NOW + 1_000,
					at: NOW,
				});
			}
		});
		expect(
			await t.withIdentity(ERIC).mutation(internal.account.deleteBatch, {
				expectedSubject: ERIC.subject,
			}),
		).toEqual({ done: false });
		// A row left has its edits: an answer in flight can still add to them.
		const dangling = await t.run(async (ctx) => {
			let missing = 0;
			for (const item of await ctx.db.query("items").collect())
				if (item.pullClock?.edits && !(await ctx.db.get(item.pullClock.edits)))
					missing++;
			return missing;
		});
		expect(dangling).toBe(0);
	});

	it("reopens a full account of wide edited rows within the byte limit", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		stubLinear();
		const ids = await fullAccount(t, 0);
		const wide = {
			title: "文".repeat(200),
			app: "集".repeat(60),
			issue: {
				priority: "high" as const,
				type: "事".repeat(120),
				state: "程".repeat(60),
			},
			uncertainty: `label:${"例".repeat(120)}`,
		};
		const run = (at: number, missing = false) =>
			t.mutation(internal.sync.apply, {
				owner: ERIC.subject,
				startedAt: at,
				results: ids.map((sourceId, s) => ({
					sourceId,
					provider: "linear",
					sourceVersion: NOW,
					rows: missing
						? []
						: Array.from({ length: 200 }, (_, i) => ({
								externalId:
									"52bc3ddc-9d18-4703-9256-" +
									String(200 * s + i).padStart(12, "0"),
								key: `ENG-${200 * s + i}`,
								url:
									"https://linear.app/acme/issue/ENG-" +
									(200 * s + i) +
									"/" +
									"a".repeat(80),
								...wide,
								tier: "high" as const,
								sourceCreatedAt: NOW,
								providerUpdatedAt: at,
							})),
				})),
			});
		expect((await run(NOW)).inserted).toBe(1000);

		const items = await t.run((ctx) => ctx.db.query("items").collect());
		for (const item of items) {
			for (const [field, value] of [
				["priority", "high"],
				["type", wide.issue.type],
				["risk", "high"],
				["app", wide.app],
			] as const) {
				await t.mutation(internal.sources.applyEdit, {
					owner: ERIC.subject,
					itemId: item._id,
					field,
					value,
					linearAt:
						NOW + ["priority", "type", "risk", "app"].indexOf(field) + 1,
					rule: editRule(
						item.origin.type === "pull" ? item.origin.sourceId : "",
						GROUPS,
						field,
					),
				});
			}
		}
		vi.setSystemTime(NOW + 60000);
		expect((await run(NOW + 60000, true)).closed).toBe(1000);
		vi.setSystemTime(NOW + 120000);
		const result = await run(NOW + 120000);
		expect(result.updated).toBe(1000);
	}, 120000);

	it("migrates a replaced full account of wide rows within the byte limit", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		stubLinear();
		const ids = await fullAccount(t, 200, {
			status: "resolved",
			outcome: { type: "obsolete" },
			closedAt: NOW,
			title: "文".repeat(200),
			app: "集".repeat(60),
			appKey: "集".repeat(60),
			issue: {
				priority: "high",
				type: "事".repeat(120),
				state: "程".repeat(60),
			},
			uncertainty: "label:" + "例".repeat(120),
			refs: [
				{
					kind: "issue",
					provider: "linear",
					externalId: "ENG-1000",
					url: "https://linear.app/acme/issue/ENG-1000/" + "a".repeat(80),
				},
			],
		});
		const items = await t.run((ctx) => ctx.db.query("items").collect());
		const values = (offset: number) =>
			Array.from(
				{ length: 50 },
				(_, i) =>
					"52bc3ddc-9d18-4703-9256-" + String(offset + i).padStart(12, "0"),
			);
		await t.run(async (ctx) => {
			for (const id of ids)
				await ctx.db.patch(id, {
					filter: {
						labels: values(0),
						excludeLabels: values(100),
						states: values(200),
					},
					unsure: { labels: values(300) },
				});
		});
		for (let b = 0; b < 10; b++)
			await t.run(async (ctx) => {
				for (const {
					_id,
					_creationTime,
					outcome,
					closedAt,
					...rest
				} of items.slice(b * 100, b * 100 + 100)) {
					if (rest.origin.type !== "pull") throw new Error("expected pull");
					const itemId = await ctx.db.insert("items", {
						...rest,
						status: "open",
						origin: {
							...rest.origin,
							externalId: "other-" + rest.origin.externalId,
						},
						dedupeKey: "linear:other-" + rest.origin.externalId,
					});
					await ctx.db.insert("audit", {
						owner: ERIC.subject,
						actor: "helm",
						action: "posted",
						itemId,
						at: NOW,
					});
				}
			});
		await legacyHistory(
			t,
			items[0]?._id ??
				(() => {
					throw new Error("no item");
				})(),
			Array.from({ length: 4000 }, (_, i) => ({
				action: "synced",
				detail: { linearAt: NOW - 5000 + i },
			})),
		);
		await fullRun(t, ids, 200, NOW + 2000, NOW + 1);
		const jobs = await scheduledMigrations(t);
		expect(jobs[0]?.args[0].itemIds).toHaveLength(2000);
		await migrate(t);
	}, 120000);
	it.each([200, 36])(
		"migrates a full account whose sources hold wide filters (%i-character ids) within the byte limit",
		async (len) => {
			const t = convexTest({ schema, modules, transactionLimits: true });
			stubLinear();
			const ids = await fullAccount(t, 200);
			const items = await t.run((ctx) => ctx.db.query("items").collect());
			const values = (offset: number) =>
				Array.from({ length: 50 }, (_, i) =>
					(
						"52bc3ddc-9d18-4703-9256-" + String(offset + i).padStart(12, "0")
					).padEnd(len, "x"),
				);
			await t.run(async (ctx) => {
				for (const id of ids)
					await ctx.db.patch(id, {
						filter: {
							labels: values(0),
							excludeLabels: values(100),
							states: values(200),
						},
						unsure: { labels: values(300) },
					});
			});
			await legacyHistory(
				t,
				items[0]?._id ??
					(() => {
						throw new Error("no item");
					})(),
				Array.from({ length: 4000 }, (_, i) => ({
					action: "synced",
					detail: { linearAt: NOW - 5000 + i },
				})),
			);
			await fullRun(t, ids, 200, NOW + 2000, NOW + 1);
			const jobs = await scheduledMigrations(t);
			expect(jobs[0]?.args[0].itemIds).toHaveLength(1000);
			await migrate(t);
		},
		120000,
	);
	it.each([true, false])(
		"keeps the row's own rule when a sync's move is refused (other source: %s)",
		async (otherSource) => {
			const t = setup();
			stubLinear();
			const itemId = await pulledRow(t, GROUPS, { tier: "high" });
			const item = await row(t, itemId);
			if (item.origin.type !== "pull") throw Error();
			const sourceId = item.origin.sourceId;
			const other = await t.run(async (ctx) => {
				const source = await ctx.db.get(sourceId);
				if (!source) throw new Error("no source");
				const { _id, _creationTime, ...rest } = source;
				return ctx.db.insert("sources", {
					...rest,
					name: "Nieuw",
					section: "new",
				});
			});
			await legacyHistory(t, itemId, [
				{
					action: "edited",
					detail: {
						field: "risk",
						value: "high",
						rule: editRule(sourceId, GROUPS, "risk"),
						linearAt: NOW + 1000,
					},
				},
				{
					action: "edited",
					detail: {
						field: "risk",
						value: "low",
						rule: editRule(
							sourceId,
							{ risk: { labelGroup: "old-risk" } },
							"risk",
						),
						linearAt: NOW + 1100,
					},
				},
				...Array.from({ length: 15 }, (_, i) => ({
					action: "edited",
					detail: {
						field: "type",
						value: "Feature",
						rule: editRule(
							sourceId,
							{ type: { labelGroup: "type-" + i } },
							"type",
						),
						linearAt: NOW + 1200 + i,
					},
				})),
			]);
			await sync(t, itemId, "low", NOW, {
				sourceId: otherSource ? other : sourceId,
				startedAt: NOW - 1,
			});
			expect(await row(t, itemId)).toMatchObject({
				tier: "high",
				origin: { sourceId },
			});
			await answer(t, itemId, "risk", "med", NOW + 900);
			expect((await row(t, itemId)).tier).toBe("high");
		},
	);
	it("keeps a field's only newest Linear edit when the cap is full of ties", async () => {
		const t = setup();
		stubLinear();
		const id = await pulledRow(t, GROUPS);
		const item = await row(t, id);
		if (item.origin.type !== "pull") throw new Error("pulled row expected");
		const { sourceId } = item.origin;
		await answer(t, id, "risk", "high", NOW + 1000);
		const alternate = { ...GROUPS, risk: { labelGroup: "old-risk" } };
		vi.setSystemTime(NOW + 100);
		await answer(t, id, "risk", "low", NOW + 800, alternate);
		for (let i = 0; i < 15; i++) {
			const fields = { ...alternate, type: { labelGroup: `type-${i}` } };
			await t.run((ctx) => ctx.db.patch(sourceId, { fields }));
			vi.setSystemTime(NOW + 200 + i);
			await answer(t, id, "type", "Feature", NOW + 2000, fields);
		}
		await t.run((ctx) => ctx.db.patch(sourceId, { fields: GROUPS }));
		vi.setSystemTime(NOW + 300);
		await answer(t, id, "risk", "med", NOW + 900);
		expect((await row(t, id)).tier).toBe("high");
	});
	it("a retried edit does not prevent a later run from closing the row", async () => {
		const t = setup();
		stubLinear();
		const id = await pulledRow(t, GROUPS);
		await answer(t, id, "priority", "high", NOW);
		vi.setSystemTime(NOW + 3000);
		await answer(t, id, "priority", "high", NOW);
		await sync(t, id, "high", NOW, { startedAt: NOW + 2000, gone: true });
		expect((await row(t, id)).status).toBe("resolved");
	});

	it("keeps at most the cap of rules, also when they are stamped alike", async () => {
		const t = setup();
		stubLinear();
		const itemId = await pulledRow(t, GROUPS);
		const item = await row(t, itemId);
		if (item.origin.type !== "pull") throw Error();
		const { sourceId } = item.origin;
		for (let i = 0; i < 17; i++) {
			const fields = { ...GROUPS, type: { labelGroup: "type-" + i } };
			await t.run((ctx) => ctx.db.patch(sourceId, { fields }));
			vi.setSystemTime(NOW + 100 + i);
			await answer(t, itemId, "type", "Feature", NOW + 1, fields);
		}
		expect((await clockOf(t, itemId))?.edits.length).toBeLessThanOrEqual(
			CLOCK_RULES,
		);
	});

	it("closes a full account of wide legacy rows and reopens others within the byte limit", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		stubLinear();
		const ids = await fullAccount(t, 0);
		const type = "事".repeat(120);
		const run = (at: number, set: "a" | "b" | "empty") =>
			t.mutation(internal.sync.apply, {
				owner: ERIC.subject,
				startedAt: at,
				results: ids.map((sourceId, s) => ({
					sourceId,
					provider: "linear",
					sourceVersion: NOW,
					rows: Array.from(
						{ length: set === "a" ? 154 : set === "b" ? 200 : 0 },
						(_, i) => ({
							externalId:
								"52bc3ddc-9d18-4703-9256-" +
								String((set === "a" ? 1000 : 0) + 200 * s + i).padStart(
									12,
									"0",
								),
							key: `ENG-${200 * s + i}`,
							url: `https://linear.app/acme/issue/ENG-${200 * s + i}/${encodeURIComponent("文".repeat(25))}`,
							title: "文".repeat(200),
							app: "集".repeat(60),
							issue: {
								priority: "high" as const,
								type,
								state: "程".repeat(120),
							},
							uncertainty: "label:" + "例".repeat(120),
							tier: "low" as const,
							sourceCreatedAt: NOW - 10000,
							providerUpdatedAt: at,
						}),
					),
				})),
			});
		expect((await run(NOW - 2, "a")).inserted).toBe(770);
		expect((await run(NOW - 1, "empty")).closed).toBe(770);
		expect((await run(NOW, "b")).inserted).toBe(1000);
		// Before APP-1326 each row has a posted event and one type edit.
		const items = await t.run((ctx) => ctx.db.query("items").collect());
		for (let b = 0; b < items.length; b += 100)
			await t.run(async (ctx) => {
				for (const item of items.slice(b, b + 100)) {
					if (item.origin.type !== "pull") throw new Error("expected pull");
					if (item.pullClock)
						await ctx.db.patch(item._id, { pullClock: undefined });
					const at = item.status === "open" ? NOW + 1 : NOW - 2;
					await ctx.db.insert("audit", {
						owner: ERIC.subject,
						actor: "user",
						action: "edited",
						itemId: item._id,
						at,
						detail: JSON.stringify({
							field: "type",
							value: type,
							linearAt: at,
							rule: editRule(item.origin.sourceId, GROUPS, "type"),
						}),
					});
				}
			});
		expect(await run(NOW + 2, "a")).toMatchObject({
			updated: 770,
			closed: 1000,
		});
	}, 120000);

	it("syncs label-cut ties of a full account of legacy rows within the index-range limit", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		stubLinear();
		const ids = await fullAccount(t, 0);
		const run = (at: number, set: "first" | "empty" | "current" | "mixed") =>
			t.mutation(internal.sync.apply, {
				owner: ERIC.subject,
				startedAt: at,
				results: ids.map((sourceId, s) => ({
					sourceId,
					provider: "linear",
					sourceVersion: NOW,
					rows: Array.from(
						{ length: set === "first" ? 120 : set === "empty" ? 0 : 200 },
						(_, i) => {
							const first = set === "first" || (set === "mixed" && i < 120);
							const n = (first ? 1000 : 0) + 200 * s + i;
							return {
								externalId: "uuid-" + n,
								key: "ENG-" + n,
								url: "https://linear.app/acme/issue/ENG-" + n,
								title: "Issue",
								issue: { type: "Feature" },
								sourceCreatedAt: NOW - 10000,
								providerUpdatedAt:
									set === "mixed" ? (first ? NOW - 300 : NOW + 100) : at,
								labelsCut: true,
							};
						},
					),
				})),
			});
		expect((await run(NOW - 400, "first")).inserted).toBe(600);
		expect((await run(NOW - 200, "empty")).closed).toBe(600);
		expect((await run(NOW, "current")).inserted).toBe(1000);
		const items = await t.run((ctx) => ctx.db.query("items").collect());
		for (let b = 0; b < items.length; b += 100)
			await t.run(async (ctx) => {
				for (const item of items.slice(b, b + 100)) {
					if (item.origin.type !== "pull") throw new Error("expected pull");
					if (item.pullClock)
						await ctx.db.patch(item._id, { pullClock: undefined });
					const at = item.status === "open" ? NOW + 100 : NOW - 300;
					await ctx.db.insert("audit", {
						owner: ERIC.subject,
						actor: "user",
						action: "edited",
						itemId: item._id,
						at,
						detail: JSON.stringify({
							field: "type",
							value: "Feature",
							linearAt: at,
							rule: editRule(item.origin.sourceId, GROUPS, "type"),
						}),
					});
				}
			});
		expect(await run(NOW + 200, "mixed")).toMatchObject({
			updated: 600,
			closed: 600,
		});
	}, 120000);
});
