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

crons.interval(
	"report failed jobs to Sentry",
	{ minutes: 60 },
	internal.jobFailures.report,
	{},
);

export default crons;
