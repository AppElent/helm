import { SOURCE_SYNC_MINUTES } from "@helm/core/sources";
import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
import { viaScheduler } from "./jobFailures";

const crons = cronJobs();

// Every cron but `report` runs its target through `runCron`, so a failed run
// is a scheduled job that `report` sends to Sentry (APP-1082).

// Deliveries whose scheduled attempt was lost (APP-1048 safety net). Hourly
// and idempotent, so safe outside the cron's skip-while-running guard.
crons.interval(
	"deliveries safety net",
	{ hours: 1 },
	internal.jobFailures.runCron,
	viaScheduler(internal.deliveries.sweep, {}),
);

// Issue sources fill Nieuw and Triaged (APP-1096). Each run replaces the
// last one's view of the provider, so a skipped or doubled run is harmless.
crons.interval(
	"pull issue sources",
	{ minutes: SOURCE_SYNC_MINUTES },
	internal.jobFailures.runCron,
	viaScheduler(internal.sync.tick, {}),
);

// Claude Code prompts whose session is gone (APP-1898): closed a day after
// the post. Idempotent: a closed prompt is not open any more.
crons.interval(
	"close stale Claude Code prompts",
	{ hours: 1 },
	internal.jobFailures.runCron,
	viaScheduler(internal.prompts.sweep, {}),
);

// The weekly suggestion per rule (APP-1624): Monday 07:00 UTC, 08:00 in
// Amsterdam in winter. Posts once per rule and week, so a doubled run is harmless.
crons.weekly(
	"ruleReviews",
	{ dayOfWeek: "monday", hourUTC: 7, minuteUTC: 0 },
	internal.jobFailures.runCron,
	viaScheduler(internal.ruleReviews.sweep, {}),
);

crons.interval(
	"report failed jobs to Sentry",
	{ minutes: 60 },
	internal.jobFailures.report,
	{},
);

export default crons;
