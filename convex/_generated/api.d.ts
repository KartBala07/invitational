/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as access from "../access.js";
import type * as auth from "../auth.js";
import type * as crons from "../crons.js";
import type * as http from "../http.js";
import type * as invAccounts from "../invAccounts.js";
import type * as invAi from "../invAi.js";
import type * as invAnnouncements from "../invAnnouncements.js";
import type * as invBoard from "../invBoard.js";
import type * as invCheckIn from "../invCheckIn.js";
import type * as invDemo from "../invDemo.js";
import type * as invEvent from "../invEvent.js";
import type * as invHealth from "../invHealth.js";
import type * as invHistoryLog from "../invHistoryLog.js";
import type * as invIssues from "../invIssues.js";
import type * as invLib_ai from "../invLib/ai.js";
import type * as invLib_board from "../invLib/board.js";
import type * as invLib_contacts from "../invLib/contacts.js";
import type * as invLib_csv from "../invLib/csv.js";
import type * as invLib_errors from "../invLib/errors.js";
import type * as invLib_fieldCrypto from "../invLib/fieldCrypto.js";
import type * as invLib_headers from "../invLib/headers.js";
import type * as invLib_history from "../invLib/history.js";
import type * as invLib_limits from "../invLib/limits.js";
import type * as invLib_matches from "../invLib/matches.js";
import type * as invLib_queue from "../invLib/queue.js";
import type * as invLib_ready from "../invLib/ready.js";
import type * as invLib_schedule from "../invLib/schedule.js";
import type * as invLib_time from "../invLib/time.js";
import type * as invLib_tokens from "../invLib/tokens.js";
import type * as invLib_validate from "../invLib/validate.js";
import type * as invMatches from "../invMatches.js";
import type * as invQueue from "../invQueue.js";
import type * as invReady from "../invReady.js";
import type * as invRegistration from "../invRegistration.js";
import type * as invRetention from "../invRetention.js";
import type * as invSchedule from "../invSchedule.js";
import type * as invSite from "../invSite.js";
import type * as invStaff from "../invStaff.js";
import type * as invTeamLinks from "../invTeamLinks.js";
import type * as invTeams from "../invTeams.js";
import type * as invToday from "../invToday.js";
import type * as invTv from "../invTv.js";
import type * as invVisitors from "../invVisitors.js";
import type * as invVolunteers from "../invVolunteers.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  access: typeof access;
  auth: typeof auth;
  crons: typeof crons;
  http: typeof http;
  invAccounts: typeof invAccounts;
  invAi: typeof invAi;
  invAnnouncements: typeof invAnnouncements;
  invBoard: typeof invBoard;
  invCheckIn: typeof invCheckIn;
  invDemo: typeof invDemo;
  invEvent: typeof invEvent;
  invHealth: typeof invHealth;
  invHistoryLog: typeof invHistoryLog;
  invIssues: typeof invIssues;
  "invLib/ai": typeof invLib_ai;
  "invLib/board": typeof invLib_board;
  "invLib/contacts": typeof invLib_contacts;
  "invLib/csv": typeof invLib_csv;
  "invLib/errors": typeof invLib_errors;
  "invLib/fieldCrypto": typeof invLib_fieldCrypto;
  "invLib/headers": typeof invLib_headers;
  "invLib/history": typeof invLib_history;
  "invLib/limits": typeof invLib_limits;
  "invLib/matches": typeof invLib_matches;
  "invLib/queue": typeof invLib_queue;
  "invLib/ready": typeof invLib_ready;
  "invLib/schedule": typeof invLib_schedule;
  "invLib/time": typeof invLib_time;
  "invLib/tokens": typeof invLib_tokens;
  "invLib/validate": typeof invLib_validate;
  invMatches: typeof invMatches;
  invQueue: typeof invQueue;
  invReady: typeof invReady;
  invRegistration: typeof invRegistration;
  invRetention: typeof invRetention;
  invSchedule: typeof invSchedule;
  invSite: typeof invSite;
  invStaff: typeof invStaff;
  invTeamLinks: typeof invTeamLinks;
  invTeams: typeof invTeams;
  invToday: typeof invToday;
  invTv: typeof invTv;
  invVisitors: typeof invVisitors;
  invVolunteers: typeof invVolunteers;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  staticHosting: import("@convex-dev/static-hosting/_generated/component.js").ComponentApi<"staticHosting">;
};
