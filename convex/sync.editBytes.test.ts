import { LIMITS } from "@helm/core/model";
import { SOURCE_MAX_ENABLED, SOURCE_MAX_ISSUES } from "@helm/core/sources";
import { getConvexSize } from "convex/values";
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";
import { modules } from "../test/convexModules";
import { ERIC } from "../test/helm";
import { api, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { CLOCK_RULES, editRule, readsEdits } from "./lib/edits";
import { SYNC_RUN_STALE_MS } from "./lib/limits";
import { closePulled } from "./lib/sources";
import schema from "./schema";
import { applyResults } from "./sync";

afterEach(() => {
	vi.useRealTimers();
});

const NOW = Date.UTC(2026, 11, 28, 12);
/** The issue's `updatedAt`: the edits and both snapshots carry it. */
const LINEAR_AT = NOW - 60_000;
/** A label group id at its longest. */
const group = (i: number) => `${i}`.padStart(200, "g");
const WIDE = (mark: string) => mark.repeat(LIMITS.name);
/** A project name at its longest, as the row's App shows it. */
const APP = (name: string) => name.padEnd(LIMITS.app, "名");
/** The snapshot's label: the edit's differs. */
const SNAPSHOT_TYPE = WIDE("型");
/** Convex's limit on one scheduled call's arguments. */
const CALL_ARGS = 4 * 1024 * 1024;

/**
 * The synthetic full account of APP-2125: every source enabled and full,
 * every row with `CLOCK_RULES` settled wide type edits stamped like the
 * snapshot, labels cut, and the project the app is read from renamed.
 */
async function fullAccount({
	compact = false,
	maximalRefs = false,
	writeMiB = 16,
} = {}) {
	vi.useFakeTimers();
	vi.setSystemTime(NOW - 30_000);
	const t = convexTest({
		schema,
		modules,
		transactionLimits: { bytesWritten: writeMiB * 1024 * 1024 },
	});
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
	const snapshot = (
		startedAt: number | undefined,
		app: string,
		labelsCut = true,
		count: number = SOURCE_MAX_ISSUES,
	) => ({
		owner: ERIC.subject,
		startedAt,
		results: sourceIds.map((sourceId, index) => ({
			sourceId,
			provider: "linear",
			sourceVersion: NOW,
			rows: Array.from({ length: count }, (_, row) => {
				const i = index * SOURCE_MAX_ISSUES + row;
				// Every text field at its widest; a key and link as Linear makes them.
				return {
					externalId: `${`${i}`.padStart(8, "0")}-0000-4000-8000-000000000000`,
					key: maximalRefs
						? `ENG-${i}`.padEnd(LIMITS.refExternalId, "鍵")
						: `ENG-${i}`,
					url: maximalRefs
						? `https://linear.app/acme/issue/ENG-${i}/`.padEnd(LIMITS.url, "記")
						: `https://linear.app/acme/issue/ENG-${i}/${"s".repeat(80)}`,
					title: compact ? "Issue" : "題".repeat(LIMITS.title),
					uncertainty: compact ? undefined : "不".repeat(LIMITS.uncertainty),
					app: APP(app),
					issue: { type: SNAPSHOT_TYPE, state: WIDE("状") },
					sourceCreatedAt: NOW - 600_000,
					providerUpdatedAt: LINEAR_AT,
					labelsCut,
				};
			}),
		})),
	});
	const run = (...args: Parameters<typeof snapshot>) =>
		t.action((ctx) => applyResults(ctx, snapshot(...args)));
	const items = () => t.run((ctx) => ctx.db.query("items").collect());
	const jobs = async (name: string) =>
		(
			await t.run((ctx) =>
				ctx.db.system.query("_scheduled_functions").collect(),
			)
		).filter((job) => job.name.includes(name));
	const parts = async () => (await jobs("applyLater")).length;
	const total = SOURCE_MAX_ENABLED * SOURCE_MAX_ISSUES;
	const initial = await run(NOW - 30_000, "Old project");
	if (writeMiB === 16) expect(initial.inserted).toBe(total);
	else expect(initial.inserted).toBeLessThan(total);

	// Each row's edits: the current rule's and fifteen settled older ones,
	// all stamped like the snapshot, recorded before the next run started.
	const editedAt = NOW - 20_000;
	const seed = () =>
		t.run(async (ctx) => {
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
	return { t, run, items, jobs, parts, seed, total, sourceIds, snapshot };
}

/** Runs every job of `name` that is due, and those they schedule. */
async function drain(
	t: Awaited<ReturnType<typeof fullAccount>>["t"],
	name: string,
	call: (args: unknown) => Promise<unknown>,
) {
	const done = new Set<string>();
	for (let round = 0; round < 100; round++) {
		const todo = (
			await t.run((ctx) =>
				ctx.db.system.query("_scheduled_functions").collect(),
			)
		).filter((job) => job.name.includes(name) && !done.has(job._id));
		if (!todo.length) return;
		for (const job of todo) {
			done.add(job._id);
			await call(job.args[0]);
		}
	}
}

/** Each row as the sync left it: the rename, and the edit or the snapshot. */
async function expectRows(
	rows: Doc<"items">[],
	app: string,
	type: string,
	total: number,
) {
	expect(rows).toHaveLength(total);
	for (const item of rows) {
		expect(item.app).toBe(APP(app));
		expect(item.issue?.type).toBe(type);
	}
}

it("finishes a sync of a full account with wide tied edits and cut labels within the read limit (APP-2125)", async () => {
	const { t, run, items, jobs, parts, seed, total } = await fullAccount();
	await seed();

	const first = await run(NOW, "Renamed project");
	// One transaction cannot read every row's edits: the rest waits.
	expect(first.updated).toBeGreaterThan(0);
	expect(first.updated).toBeLessThan(total);
	expect(first.closed).toBe(0);
	const waiting = await items();
	expect(waiting.filter((item) => item.app === APP("Old project")).length).toBe(
		total - first.updated,
	);
	expect(await parts()).toBeGreaterThan(0);

	// Every part runs, as many transactions as it takes, each call within
	// Convex's size of one call's arguments.
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	for (const job of await jobs("applyLater"))
		expect(getConvexSize(job.args)).toBeLessThan(CALL_ARGS);
	const after = await items();
	expect(after.every((item) => item.status === "open")).toBe(true);
	// The rename shows; the tied edit of a cut label stays (APP-1326).
	await expectRows(after, "Renamed project", WIDE("類"), total);
}, 120_000);

it("defers before the read limit when rows carry long details too (APP-2125)", async () => {
	const { t, run, items, seed, total } = await fullAccount();
	await seed();
	for (const item of (await items()).slice(0, 60))
		await t.withIdentity(ERIC).mutation(api.items.update, {
			itemId: item._id,
			patch: { details: "文".repeat(LIMITS.details) },
		});
	vi.setSystemTime(NOW);

	await run(NOW, "Renamed project");
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	await expectRows(await items(), "Renamed project", WIDE("類"), total);
}, 120_000);

it("closes long rows nothing matches before it reads edits (APP-2125)", async () => {
	await checkCloses(true, true);
}, 120_000);

it.each([true, false])(
	"closes 110 long rows at full width with labelsCut=%s (APP-2284)",
	async (cut) => {
		await checkCloses(false, cut);
	},
	120_000,
);

async function checkCloses(compact: boolean, cut: boolean) {
	const { t, run, items, seed, total } = await fullAccount({ compact });
	await seed();
	// Each source's last 22 rows no longer match: 110 rows with long details.
	const matched = 178;
	const unmatched = (await items()).filter(
		(item) =>
			Number(item.refs[0]?.externalId.slice(4)) % SOURCE_MAX_ISSUES >= matched,
	);
	expect(unmatched).toHaveLength(total - SOURCE_MAX_ENABLED * matched);
	for (const item of unmatched)
		await t.withIdentity(ERIC).mutation(api.items.update, {
			itemId: item._id,
			patch: { details: "文".repeat(LIMITS.details) },
		});
	vi.setSystemTime(NOW);

	const first = await run(NOW, "Renamed project", cut, matched);
	if (compact) expect(first.closed).toBe(unmatched.length);
	else expect(first.closed).toBeLessThan(unmatched.length);
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	const gone = new Set(unmatched.map((item) => item._id));
	const rows = await items();
	expect(rows).toHaveLength(total);
	expect(rows.filter((item) => item.status === "open")).toHaveLength(
		total - unmatched.length,
	);
	expect(new Set(rows.map((item) => item.dedupeKey)).size).toBe(total);
	expect(
		rows
			.filter((item) => gone.has(item._id))
			.every((item) => item.status === "resolved"),
	).toBe(true);
	await expectRows(
		rows.filter((item) => !gone.has(item._id)),
		"Renamed project",
		cut ? WIDE("類") : SNAPSHOT_TYPE,
		total - unmatched.length,
	);
}

it("reopens long closed rows within the read limit (APP-2125)", async () => {
	const { t, run, items, seed, total } = await fullAccount({ compact: true });
	await seed();
	// The last 110 rows carry long details and were closed as obsolete.
	const closed = (await items()).slice(-110);
	for (const item of closed) {
		await t.withIdentity(ERIC).mutation(api.items.update, {
			itemId: item._id,
			patch: { details: "文".repeat(LIMITS.details) },
		});
		await t.run(async (ctx) => {
			const row = await ctx.db.get(item._id);
			if (row) await closePulled(ctx, row);
		});
	}
	vi.setSystemTime(NOW);

	await run(NOW, "Renamed project");
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	const rows = await items();
	expect(rows.every((item) => item.status === "open")).toBe(true);
	await expectRows(rows, "Renamed project", WIDE("類"), total);
}, 120_000);

it("applies a full account in one transaction when no label is cut (APP-2125)", async () => {
	const { run, items, parts, seed, total } = await fullAccount();
	await seed();

	// The run started after the edits and read every label: its snapshot
	// holds them, so no row's edits are read. A cut label would read each.
	const seeded = await items();
	expect(seeded.filter((item) => readsEdits(item, LINEAR_AT, NOW))).toEqual([]);
	expect(
		seeded.filter((item) =>
			readsEdits(item, LINEAR_AT, NOW, new Set(["type"])),
		),
	).toHaveLength(total);
	expect((await run(NOW, "Renamed project", false)).updated).toBe(total);
	expect(await parts()).toBe(0);
	await expectRows(await items(), "Renamed project", SNAPSHOT_TYPE, total);
}, 120_000);

it.each([
	["with", NOW],
	["without", undefined],
] as const)(
	"stops a run's next part once a newer run applied, %s a start (APP-2125)",
	async (_, startedAt) => {
		const { t, run, items, parts, seed, total } = await fullAccount();
		await seed();

		const first = await run(startedAt, "Renamed project");
		expect(first.updated).toBeLessThan(total);
		const scheduled = await parts();
		expect(scheduled).toBeGreaterThan(0);
		// A newer run that read every label applies first: it decides.
		vi.setSystemTime(NOW + 60_000);
		await run(startedAt && NOW + 60_000, "Newer project", false);
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		// Without a start the newer run cannot trust its tied snapshot either
		// and reads in parts of its own; the older run's parts change nothing.
		if (startedAt) expect(await parts()).toBe(scheduled);
		// Without a start the newer run keeps the tied edit too (APP-1326).
		await expectRows(
			await items(),
			"Newer project",
			startedAt ? SNAPSHOT_TYPE : WIDE("類"),
			total,
		);
	},
	120_000,
);

it("stops a run's next part once a source changed (APP-2125)", async () => {
	const { t, run, items, parts, seed, total, sourceIds } = await fullAccount();
	await seed();

	const first = await run(NOW, "Renamed project");
	const scheduled = await parts();
	expect(scheduled).toBeGreaterThan(0);
	// Another source now decides which rows it matches: its own run will.
	await t.run((ctx) =>
		ctx.db.patch(sourceIds[0], { section: "new", updatedAt: NOW + 1 }),
	);
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	expect(await parts()).toBe(scheduled);
	const rows = await items();
	expect(
		rows.filter((item) => item.app === APP("Renamed project")).length,
	).toBe(first.updated);
	expect(rows.filter((item) => item.app === APP("Old project")).length).toBe(
		total - first.updated,
	);
}, 120_000);

it("sends one summary for the rows a run reopens across its parts (APP-2125)", async () => {
	await checkSummary(0);
}, 120_000);

it.each([30, 60, 110])(
	"sends one summary with %i long closed rows (APP-2284)",
	async (long) => {
		await checkSummary(long);
	},
	120_000,
);

async function closedAccount(long: number) {
	const account = await fullAccount();
	const { t, run, items, seed, total } = account;
	await seed();
	await t.run(async (ctx) => {
		await ctx.db.insert("devices", {
			owner: ERIC.subject,
			installationId: "install-1",
			pushToken: "ExponentPushToken[eric-phone]",
			registeredAt: NOW,
			lastSeenAt: NOW,
			updatedAt: NOW,
		});
		await ctx.db.insert("settings", {
			owner: ERIC.subject,
			notifications: [],
			notifyUnsure: NOW - 600_000,
			liveActivity: false,
			quietHours: { enabled: false, from: "22:00", to: "07:00" },
			hiddenSections: [],
			updatedAt: NOW,
		});
	});
	// A run that matched nothing closed every row, after its edits.
	vi.setSystemTime(NOW - 10_000);
	expect((await run(NOW - 10_000, "Old project", true, 0)).closed).toBe(total);
	vi.setSystemTime(NOW);
	// Put the details on already closed rows, isolating the reopen budget.
	for (const item of (await items()).slice(0, long))
		await t.run((ctx) =>
			ctx.db.patch(item._id, { details: "文".repeat(LIMITS.details) }),
		);

	return account;
}

async function checkSummary(long: number) {
	const { t, run, items, jobs, total, parts } = await closedAccount(long);
	await run(NOW, "Renamed project");
	if (long >= 60) {
		const recoveries = await jobs("notifyInterrupted");
		expect(recoveries.length).toBeGreaterThan(0);
		expect(recoveries.every((job) => job.state.kind === "canceled")).toBe(true);
	}
	// With 110 long rows a direct part hands off to a scheduled part.
	if (long !== 60) {
		expect(await parts()).toBeGreaterThan(0);
		expect(await jobs("push:send")).toHaveLength(0);
	}
	// The parts only: a send would call Expo.
	await drain(t, "applyLater", (args) =>
		t.mutation(internal.sync.applyLater, args as never),
	);
	const rows = await items();
	expect(rows.every((item) => item.status === "open")).toBe(true);
	await expectRows(rows, "Renamed project", WIDE("類"), total);
	const sends = await jobs("push:send");
	expect(sends).toHaveLength(1);
	const { messages } = (sends[0]?.args[0] ?? {}) as {
		messages: { data: { section?: string }; items?: string[] }[];
	};
	expect(messages).toHaveLength(1);
	expect(messages[0]?.data.section).toBe("triaged");
	expect(messages[0]?.items).toHaveLength(total);
	expect(new Set(messages[0]?.items)).toEqual(new Set(rows.map((r) => r._id)));
	for (const job of await jobs("applyLater"))
		expect(getConvexSize(job.args)).toBeLessThan(CALL_ARGS);
}

it.each(["timeout", "source change", "account deletion"])(
	"protects pending notifications on %s between parts (APP-2284)",
	async (event) => {
		const { t, snapshot, items, jobs, total, sourceIds } =
			await closedAccount(60);
		// Stop after the first commit without consuming its direct continuation.
		const first = await t.mutation(
			internal.sync.apply,
			snapshot(NOW, "Renamed project"),
		);
		if (!first.next?.recovery) throw Error("expected a direct continuation");
		const opened = (await items())
			.filter((row) => row.status === "open")
			.map((row) => row._id);
		expect(opened.length).toBeGreaterThan(0);
		expect(opened.length).toBeLessThan(total);
		expect(await jobs("push:send")).toHaveLength(0);
		const recovery = await jobs("notifyInterrupted");
		expect(recovery).toHaveLength(1);
		expect(recovery[0]?.state.kind).toBe("pending");
		if (event === "timeout") {
			// Run recovery, leaving the Expo send it queues on the fake clock.
			expect(recovery[0]?.scheduledTime).toBeGreaterThanOrEqual(
				NOW + SYNC_RUN_STALE_MS,
			);
			vi.runAllTimers();
			await t.finishInProgressScheduledFunctions();
			expect((await jobs("notifyInterrupted"))[0]?.state.kind).toBe("success");
		} else {
			await t.run(async (ctx) => {
				if (event === "source change")
					await ctx.db.patch(sourceIds[0], { updatedAt: NOW + 1 });
				else
					await ctx.db.insert("accountDeletions", {
						owner: ERIC.subject,
						deletedAt: NOW + 1,
					});
			});
			await t.mutation(internal.sync.applyLater, first.next);
			expect((await jobs("notifyInterrupted"))[0]?.state.kind).toBe("canceled");
		}
		// A late or repeated continuation cannot send the same items again.
		await t.mutation(internal.sync.applyLater, first.next);
		expect((await items()).filter((row) => row.status === "open")).toHaveLength(
			opened.length,
		);
		const sends = await jobs("push:send");
		if (event === "account deletion") {
			expect(sends).toHaveLength(0);
			return;
		}
		expect(sends).toHaveLength(1);
		const { messages } = (sends[0]?.args[0] ?? {}) as {
			messages: { items: string[] }[];
		};
		expect(messages).toHaveLength(1);
		expect(messages[0]?.items).toHaveLength(opened.length);
		expect(new Set(messages[0]?.items)).toEqual(new Set(opened));
	},
	120_000,
);

// Also force a tight budget so a first sync must continue across transactions.
it.each([16, 5])(
	"inserts maximum keys and URLs once with a %i MiB write budget (APP-2284)",
	async (writeMiB) => {
		const { t, items, total, jobs } = await fullAccount({
			maximalRefs: true,
			writeMiB,
		});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		const rows = await items();
		expect(rows).toHaveLength(total);
		expect(new Set(rows.map((item) => item.dedupeKey)).size).toBe(total);
		for (const job of await jobs("applyLater"))
			expect(getConvexSize(job.args)).toBeLessThan(CALL_ARGS);
		expect(
			rows.every(
				(item) =>
					item.status === "open" &&
					item.refs[0]?.externalId.length === LIMITS.refExternalId &&
					item.refs[0]?.url?.length === LIMITS.url,
			),
		).toBe(true);
	},
	120_000,
);

it("keeps a row changed while its close was waiting (APP-2284)", async () => {
	const { t, items, run, total, parts } = await fullAccount();
	for (const item of (await items()).slice(-60))
		await t.withIdentity(ERIC).mutation(api.items.update, {
			itemId: item._id,
			patch: { details: "文".repeat(LIMITS.details) },
		});
	const first = await run(NOW, "Old project", true, 0);
	expect(first.closed).toBeLessThan(total);
	expect(await parts()).toBeGreaterThan(0);
	const pending = (await items()).find((item) => item.status === "open");
	if (!pending) throw Error("expected a pending close");
	vi.setSystemTime(NOW + 1);
	await t.withIdentity(ERIC).mutation(api.items.update, {
		itemId: pending._id,
		patch: { details: "Changed" },
	});
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	expect(
		(await items())
			.filter((item) => item.status === "open")
			.map((item) => item._id),
	).toEqual([pending._id]);
}, 120_000);
