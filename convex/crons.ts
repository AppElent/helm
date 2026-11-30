import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Deliveries whose scheduled attempt was lost (APP-1048 safety net).
crons.interval(
	"deliveries safety net",
	{ hours: 1 },
	internal.deliveries.sweep,
	{},
);

export default crons;
