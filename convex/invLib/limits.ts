import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";

/**
 * Every rate limit in the app. A limit only counts if the mutation commits, so
 * limited public endpoints must return failures instead of throwing.
 */
export const limits = new RateLimiter(components.rateLimiter, {
  // Sign-in
  signInPerEmail: { kind: "token bucket", rate: 5, period: 5 * MINUTE, capacity: 8 },
  signInOverall: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 120 },
  eventCodeOverall: { kind: "token bucket", rate: 20, period: MINUTE, capacity: 40 },
  setupOverall: { kind: "token bucket", rate: 5, period: 5 * MINUTE, capacity: 5 },
  inviteOverall: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 60 },
  // Public forms
  checkInPerCode: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 60 },
  checkInPerTeam: { kind: "token bucket", rate: 5, period: 10 * MINUTE, capacity: 5 },
  checkInOverall: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 120 },
  registerPerTeam: { kind: "token bucket", rate: 3, period: HOUR, capacity: 3 },
  registerOverall: { kind: "token bucket", rate: 20, period: MINUTE, capacity: 40 },
  teamLinkPerLink: { kind: "token bucket", rate: 10, period: MINUTE, capacity: 20 },
  badTokenOverall: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 120 },
  // AI help. These also cap what it can cost.
  aiPerPerson: { kind: "token bucket", rate: 10, period: 10 * MINUTE, capacity: 10 },
  aiOverall: { kind: "token bucket", rate: 20, period: HOUR, capacity: 40 },
  // TV
  pairStartOverall: { kind: "token bucket", rate: 20, period: MINUTE, capacity: 30 },
  pairPollPerTv: { kind: "token bucket", rate: 40, period: MINUTE, capacity: 40 },
  pairApprovePerPerson: { kind: "token bucket", rate: 10, period: 10 * MINUTE, capacity: 10 },
});
