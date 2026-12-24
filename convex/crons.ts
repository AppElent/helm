import { SOURCE_SYNC_MINUTES } from "@helm/core/sources";
import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// A failed run reaches Sentry through the incident inbox's log forwarder
// (APP-2171, docs/runbooks/sentry.md).

// Deliveries whose scheduled attempt was lost (APP-1048 safety net). Hourly
// and idempotent.
crons.interval(
	"deliveries safety net",
	{ hours: 1 },
	internal.deliveries.sweep,
	{},
);

// Issue sources fill Nieuw and Triaged (APP-1096). Each run replaces the
// last one's view of the provider, so a skipped or doubled run is harmless.
crons.interval(
	"pull issue sources",
	{ minutes: SOURCE_SYNC_MINUTES },
	internal.sync.tick,
	{},
);

// Claude Code prompts whose session is gone (APP-1898): closed a day after
// the post. Idempotent: a closed prompt is not open any more.
crons.interval(
	"close stale Claude Code prompts",
	{ hours: 1 },
	internal.prompts.sweep,
	{},
);

export default crons;
