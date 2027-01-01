import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Times are UTC: the small hours in California.
crons.cron("delete team contacts after the event", "15 10 * * *", internal.invRetention.deleteContacts, {});
crons.cron("delete old links", "45 10 * * *", internal.invRetention.deleteOldLinks, {});
// LEAD: add the TV builder's cleanup of expired pairings from invTv.ts here.

export default crons;
