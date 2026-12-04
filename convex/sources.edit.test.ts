// Triaged's field edits on pulled rows (APP-1198), against a fake Linear API.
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
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { encryptSecret } from "./lib/crypto";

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
	const projects = [
		{ id: "p-other-team", name: "Helm", teams: { nodes: [{ id: "t2" }] } },
		{ id: "p-helm", name: "Helm", teams: { nodes: [{ id: TEAM }] } },
	];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (_url: string, init: RequestInit) => {
			linear.requests++;
			if (linear.status) return new Response("no", { status: linear.status });
			const { query, variables } = JSON.parse(String(init.body));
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
			if (query.includes("GroupLabels")) {
				const children = groups[variables.group];
				return Response.json({
					data: {
						issue,
						issueLabel: children ? { children: { nodes: children } } : null,
					},
				});
			}
			if (query.includes("PrefixLabels"))
				return Response.json({
					data: {
						issue,
						issueLabels: {
							nodes: workspaceLabels.filter((l) =>
								l.name.toLowerCase().startsWith(variables.prefix),
							),
						},
					},
				});
			if (query.includes("Projects"))
				return Response.json({
					data: {
						issue,
						projects: {
							nodes: projects.filter(
								(p) => p.name.toLowerCase() === variables.name.toLowerCase(),
							),
						},
					},
				});
			if (query.includes("IssueUpdate")) {
				linear.updates.push(variables.input);
				return Response.json({ data: { issueUpdate: { success: true } } });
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
		).rejects.toMatchObject({ data: { code: "notAllowed" } });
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
