import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { setup, type T } from "../test/helm";
import { internal } from "./_generated/api";
import crons from "./crons";
import { jobFailureEvent, sentryTarget } from "./jobFailures";

/**
 * Failed crons and scheduled jobs reach Sentry from the deployment itself
 * (APP-1082, ported from APP-1032), through the real functions and a stubbed
 * Sentry endpoint.
 */

const DSN = "https://publickey@o1.ingest.de.sentry.io/42";
const NOW = new Date("2026-12-01T12:00:00Z").getTime();
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const REPORT = "report failed jobs to Sentry";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	vi.stubEnv("SENTRY_DSN", DSN);
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function stubSentry(status = 200) {
	const sent: { url: string; init: RequestInit }[] = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: RequestInit) => {
			sent.push({ url: String(url), init });
			return new Response("{}", { status });
		}),
	);
	return sent;
}

/** A job that fails: `report` refuses an argument it does not take. */
const failing = {
	fn: getFunctionName(internal.jobFailures.report),
	args: { unexpected: true },
};

async function failJob(t: T) {
	await t.mutation(internal.jobFailures.runCron, failing);
	await t.finishAllScheduledFunctions(vi.runAllTimers);
}

/** A deployment whose reporter has already run once. */
async function started() {
	const t = setup();
	await t.action(internal.jobFailures.report, {});
	later();
	return t;
}

/** Lets the newest jobs settle before `report` reads them. */
function later(ms = 2 * MINUTE) {
	vi.setSystemTime(Date.now() + ms);
}

describe("every cron", () => {
	test("runs its target as a scheduled job, except the report itself", () => {
		const all = Object.entries(
			(
				crons as unknown as {
					crons: Record<string, { name: string; args: unknown[] }>;
				}
			).crons,
		);
		expect(all.map(([cron]) => cron)).toEqual([
			"deliveries safety net",
			"pull issue sources",
			"close stale Claude Code prompts",
			"ruleReviews",
			REPORT,
		]);
		for (const [cron, job] of all) {
			if (cron === REPORT) {
				expect(job.name).toBe("jobFailures:report");
				continue;
			}
			expect(job.name, cron).toBe("jobFailures:runCron");
			expect(job.args[0], cron).toMatchObject({ fn: expect.any(String) });
		}
	});

	test("the safety net still runs the deliveries sweep", () => {
		const { crons: all } = crons as unknown as {
			crons: Record<string, { args: unknown[] }>;
		};
		expect(all["deliveries safety net"].args[0]).toEqual({
			fn: "deliveries:sweep",
			args: {},
		});
	});

	test("the prompt sweep closes stale Claude Code prompts (APP-1898)", () => {
		const { crons: all } = crons as unknown as {
			crons: Record<string, { args: unknown[] }>;
		};
		expect(all["close stale Claude Code prompts"].args[0]).toEqual({
			fn: "prompts:sweep",
			args: {},
		});
	});
});

describe("report", () => {
	test("sends a failed job to Sentry once, without its arguments", async () => {
		const t = await started();
		const sent = stubSentry();
		await failJob(t);
		later();

		expect(await t.action(internal.jobFailures.report, {})).toBe(1);
		expect(sent).toHaveLength(1);
		expect(sent[0].url).toBe("https://o1.ingest.de.sentry.io/api/42/envelope/");
		const event = JSON.parse(String(sent[0].init.body).split("\n")[2]);
		expect(event).toMatchObject({
			environment: "production",
			fingerprint: ["convex-job-failure", "jobFailures:report"],
			tags: { app: "helm-convex", func: "jobFailures:report" },
			exception: {
				values: [
					{
						type: "ScheduledJobFailed",
						value: expect.stringMatching(
							/^jobFailures:report: \w+ \(message withheld\)$/,
						),
					},
				],
			},
		});
		expect(JSON.stringify(event)).not.toContain("unexpected");

		later(DAY);
		expect(await t.action(internal.jobFailures.report, {})).toBe(0);
		expect(sent).toHaveLength(1);
	});

	test("sends nothing without SENTRY_DSN", async () => {
		vi.stubEnv("SENTRY_DSN", "");
		const t = setup();
		const sent = stubSentry();
		await failJob(t);
		later();

		expect(await t.action(internal.jobFailures.report, {})).toBe(0);
		expect(sent).toHaveLength(0);
		expect(
			await t.run((ctx) => ctx.db.query("jobFailureCursor").collect()),
		).toHaveLength(0);
	});

	test("reports a failed delivery attempt scheduled with runAfter", async () => {
		const t = await started();
		const sent = stubSentry();
		// `deliveries.run` is scheduled straight from mutations, not via runCron.
		await t.run((ctx) =>
			ctx.scheduler.runAfter(0, internal.deliveries.run, {
				unexpected: true,
			} as never),
		);
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		later();

		expect(await t.action(internal.jobFailures.report, {})).toBe(1);
		const event = JSON.parse(String(sent[0].init.body).split("\n")[2]);
		expect(event.tags.func).toBe("deliveries:run");
		expect(JSON.stringify(event)).not.toContain("unexpected");
	});

	test("reports a job scheduled days before it fails", async () => {
		const t = await started();
		const sent = stubSentry();
		await t.run((ctx) =>
			ctx.scheduler.runAfter(3 * DAY, internal.jobFailures.report, {
				unexpected: true,
			} as never),
		);
		later();
		expect(await t.action(internal.jobFailures.report, {})).toBe(0);

		await t.finishAllScheduledFunctions(vi.runAllTimers);
		later();
		expect(await t.action(internal.jobFailures.report, {})).toBe(1);
		expect(sent).toHaveLength(1);
	});

	test("the first run watches jobs queued long before it, not old failures", async () => {
		const t = setup();
		const sent = stubSentry();
		await failJob(t);
		await t.run((ctx) =>
			ctx.scheduler.runAfter(3 * DAY, internal.jobFailures.report, {
				unexpected: true,
			} as never),
		);
		later(2 * DAY);
		expect(await t.action(internal.jobFailures.report, {})).toBe(0);

		await t.finishAllScheduledFunctions(vi.runAllTimers);
		later();
		expect(await t.action(internal.jobFailures.report, {})).toBe(1);
		expect(sent).toHaveLength(1);
	});

	test("retries a failure Sentry refused on the next run", async () => {
		const t = await started();
		stubSentry(429);
		await failJob(t);
		later();
		await expect(t.action(internal.jobFailures.report, {})).rejects.toThrow(
			"HTTP 429",
		);

		later(2 * 60 * MINUTE);
		const sent = stubSentry();
		expect(await t.action(internal.jobFailures.report, {})).toBe(1);
		expect(sent).toHaveLength(1);
	});

	test("forgets jobs that succeeded", async () => {
		const t = setup();
		stubSentry();
		await t.run((ctx) =>
			ctx.scheduler.runAfter(DAY, internal.jobFailures.runCron, {
				fn: getFunctionName(internal.jobFailures.forget),
				args: { watchIds: [] },
			}),
		);
		later();
		await t.action(internal.jobFailures.report, {});
		expect(
			await t.run((ctx) => ctx.db.query("jobFailureWatch").collect()),
		).toHaveLength(1);

		await t.finishAllScheduledFunctions(vi.runAllTimers);
		later();
		expect(await t.action(internal.jobFailures.report, {})).toBe(0);
		expect(
			await t.run((ctx) => ctx.db.query("jobFailureWatch").collect()),
		).toHaveLength(0);
	});
});

describe("the Sentry event", () => {
	test("has a stable event ID per job and only the error class", async () => {
		const failure = {
			id: "job1",
			name: "deliveries:run",
			error: [
				"Uncaught Error: POST https://x.test/hook?token=abc for a@b.nl failed",
				"    at handler (../convex/deliveries.ts:12:5)",
			].join("\n"),
			completedTime: NOW,
		};
		const a = await jobFailureEvent(failure, "production");
		const b = await jobFailureEvent(failure, "production");
		expect(a.event_id).toMatch(/^[0-9a-f]{32}$/);
		expect(a.event_id).toBe(b.event_id);
		expect(a.exception.values[0].value).toBe(
			"deliveries:run: Error (message withheld)",
		);
		expect(a.timestamp).toBe(NOW / 1000);
	});

	test.each([
		"ArgumentValidationError: Object contains extra field `answer` that is not in the validator.\n\nObject: {answer: 'Mergen tandarts'}\nValidator: v.object({})",
		'ArgumentValidationError: Value does not match validator.\nPath: .answer\nValue: "Mergen tandarts"\nValidator: v.literal("x")',
		'ArgumentValidationError: Found ID "tandarts123" from table `items`, which does not match the table name in validator `v.id("deliveries")`.',
		"Uncaught Error: delivery failed\n    at https://x.test/?token=tandarts:1:2",
		"Uncaught TandartsCallbackError: details",
		'Uncaught ConvexError: {"answer":"Mergen tandarts"}',
	])("withholds the message of %s", async (error) => {
		const event = await jobFailureEvent(
			{ id: "job2", name: "deliveries:sweep", error, completedTime: NOW },
			"production",
		);
		expect(event.exception.values[0].value).not.toMatch(/tandarts|answer/i);
		expect(event.exception.values[0].value).toMatch(
			/Error \(message withheld\)$/,
		);
	});

	test("the DSN gives the envelope endpoint and key", () => {
		expect(sentryTarget(DSN).headers["X-Sentry-Auth"]).toContain(
			"sentry_key=publickey",
		);
		expect(sentryTarget("https://k@sentry.example.com/sub/7").url).toBe(
			"https://sentry.example.com/sub/api/7/envelope/",
		);
		expect(() => sentryTarget("https://sentry.example.com/7")).toThrow();
	});
});
