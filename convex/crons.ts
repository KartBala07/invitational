import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Times are UTC: the small hours in California.
crons.cron("delete team contacts after the event", "15 10 * * *", internal.invRetention.deleteContacts, {});
crons.cron("delete old links", "45 10 * * *", internal.invRetention.deleteOldLinks, {});
crons.interval("delete expired TV pairings", { hours: 1 }, internal.invTv.cleanup, {});

export default crons;
