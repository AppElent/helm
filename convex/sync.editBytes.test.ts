import { LIMITS } from "@helm/core/model";
import { SOURCE_MAX_ENABLED, SOURCE_MAX_ISSUES } from "@helm/core/sources";
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { modules } from "../test/convexModules";
import { ERIC } from "../test/helm";
import { internal } from "./_generated/api";
import { CLOCK_RULES, editRule } from "./lib/edits";
import schema from "./schema";

afterEach(() => {
	vi.useRealTimers();
});

const NOW = Date.UTC(2026, 11, 28, 12);
/** The issue's `updatedAt`: the edits and both snapshots carry it. */
const LINEAR_AT = NOW - 60_000;
/** A label group id at its longest. */
const group = (i: number) => `${i}`.padStart(200, "g");
const WIDE = (mark: string) => mark.repeat(120);

/**
 * The synthetic full account of APP-2125: every source enabled and full,
 * every row with `CLOCK_RULES` settled wide type edits stamped like the
 * snapshot, labels cut, and the project the app is read from renamed.
 */
async function fullAccount() {
	vi.useFakeTimers();
	vi.setSystemTime(NOW - 30_000);
	const t = convexTest({ schema, modules, transactionLimits: true });
	const fields = {
		app: { from: "project" as const },
		type: { labelGroup: group(0) },
	};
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
		return Promise.all(
			Array.from({ length: SOURCE_MAX_ENABLED }, (_, i) =>
				ctx.db.insert("sources", {
					owner: ERIC.subject,
					connectionId,
					kind: "issueQuery",
					name: `Test ${i}`,
					enabled: true,
					section: "triaged",
					filter: {},
					fields,
					createdAt: NOW + i,
					updatedAt: NOW,
				}),
			),
		);
	});
	const run = (startedAt: number, app: string, labelsCut = true) =>
		t.mutation(internal.sync.apply, {
			owner: ERIC.subject,
			startedAt,
			results: sourceIds.map((sourceId, index) => ({
				sourceId,
				provider: "linear",
				sourceVersion: NOW,
				rows: Array.from({ length: SOURCE_MAX_ISSUES }, (_, row) => {
					const i = index * SOURCE_MAX_ISSUES + row;
					return {
						externalId: `uuid-${i}`,
						key: `ENG-${i}`,
						url: `https://linear.app/acme/issue/ENG-${i}`,
						// Every row at its widest, as the read limit sees it.
						title: "題".repeat(LIMITS.title),
						uncertainty: "不".repeat(LIMITS.uncertainty),
						app,
						issue: { type: "Feature" },
						sourceCreatedAt: NOW - 600_000,
						providerUpdatedAt: LINEAR_AT,
						labelsCut,
					};
				}),
			})),
		});
	const items = () => t.run((ctx) => ctx.db.query("items").collect());
	const parts = async () =>
		(
			await t.run((ctx) =>
				ctx.db.system.query("_scheduled_functions").collect(),
			)
		).filter((job) => job.name.includes("applyLater")).length;
	const total = SOURCE_MAX_ENABLED * SOURCE_MAX_ISSUES;
	expect((await run(NOW - 30_000, "Old project")).inserted).toBe(total);

	// Each row's edits: the current rule's and fifteen settled older ones,
	// all stamped like the snapshot, recorded before the next run started.
	const editedAt = NOW - 20_000;
	await t.run(async (ctx) => {
		for (const item of await ctx.db.query("items").collect()) {
			if (item.origin.type !== "pull") continue;
			const { sourceId } = item.origin;
			const source = await ctx.db.get(sourceId);
			const edits = Array.from({ length: CLOCK_RULES }, (_, i) => ({
				rule:
					i === 0
						? editRule(sourceId, source?.fields, "type")
						: `${sourceId}|type|${group(i)}`,
				field: "type" as const,
				value: WIDE(i === 0 ? "類" : "旧"),
				linearAt: LINEAR_AT,
				at: editedAt - i,
			}));
			const id = await ctx.db.insert("pullEdits", {
				owner: ERIC.subject,
				itemId: item._id,
				edits,
			});
			await ctx.db.patch(item._id, {
				pullClock: {
					syncedAt: LINEAR_AT,
					editedAt,
					newestEditAt: LINEAR_AT,
					edits: id,
				},
			});
		}
	});
	vi.setSystemTime(NOW);
	return { t, run, items, parts, total };
}

it("finishes a sync of a full account with wide tied edits and cut labels within the read limit (APP-2125)", async () => {
	const { t, run, items, parts, total } = await fullAccount();

	const first = await run(NOW, "Renamed project");
	// One transaction cannot read every row's edits: the rest waits.
	expect(first.updated).toBeGreaterThan(0);
	expect(first.updated).toBeLessThan(total);
	expect(first.closed).toBe(0);
	const waiting = await items();
	expect(waiting.filter((item) => item.app === "Old project").length).toBe(
		total - first.updated,
	);
	expect(await parts()).toBe(1);

	// Every part runs, as many transactions as it takes.
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	expect(await parts()).toBeGreaterThan(1);
	const after = await items();
	expect(after).toHaveLength(total);
	for (const item of after) {
		expect(item.status).toBe("open");
		// The rename shows; the tied edit of a cut label stays (APP-1326).
		expect(item.app).toBe("Renamed project");
		expect(item.issue?.type).toBe(WIDE("類"));
	}
}, 120_000);

it("applies a full account in one transaction when no label is cut (APP-2125)", async () => {
	const { run, items, parts, total } = await fullAccount();

	// The run started after the edits and read every label: its snapshot
	// holds them, so no row's edits are read.
	expect((await run(NOW, "Renamed project", false)).updated).toBe(total);
	expect(await parts()).toBe(0);
	for (const item of await items()) {
		expect(item.app).toBe("Renamed project");
		expect(item.issue?.type).toBe("Feature");
	}
}, 120_000);

it("stops a run's next part once a newer run applied (APP-2125)", async () => {
	const { t, run, items, parts, total } = await fullAccount();

	const first = await run(NOW, "Renamed project");
	expect(first.updated).toBeLessThan(total);
	expect(await parts()).toBe(1);
	// A newer run that read every label applies first: it decides.
	vi.setSystemTime(NOW + 60_000);
	await run(NOW + 60_000, "Newer project", false);
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	expect(await parts()).toBe(1);
	for (const item of await items()) {
		expect(item.app).toBe("Newer project");
		expect(item.issue?.type).toBe("Feature");
	}
}, 120_000);
