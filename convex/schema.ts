import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const vRole = v.union(v.literal("owner"), v.literal("organizer"), v.literal("queuer"));
export const vTeamStatus = v.union(
  v.literal("requested"), v.literal("accepted"), v.literal("waitlisted"), v.literal("withdrawn"),
);
/** Three places per alliance, in order. Null is an empty place. invLib/matches.ts checks them. */
const vAlliance = v.array(v.union(v.number(), v.null()));

export default defineSchema({
  /** One row. Settings for the event. */
  invEvent: defineTable({
    key: v.literal("event"),
    name: v.string(),
    venue: v.string(),
    date: v.string(), // YYYY-MM-DD, local to timeZone
    timeZone: v.string(),
    teamCap: v.number(),
    /** Most people a team should bring. Missing means no limit. Going over only warns. */
    mostPeople: v.optional(v.number()),
    /** Plain text for visitors on the event page. */
    beforeYouCome: v.optional(v.string()),
    /** Show "Fee received". Missing on older events: then it shows if any team's fee is marked. */
    teamsPayFee: v.optional(v.boolean()),
    arrivalInfo: v.string(), // "Where to go" text shown after check-in
    registrationOpen: v.boolean(),
    startsAt: v.number(), // local midnight at the start of the day
    endsAt: v.number(), // local midnight at the end of the day; event links expire here
    isDemo: v.boolean(),
    contactsDeletedAt: v.optional(v.number()),
  }).index("by_key", ["key"]),

  /** Staff. The only table Convex Auth points at. Emails are encrypted. */
  invUsers: defineTable({
    name: v.string(),
    role: vRole,
    active: v.boolean(),
    emailHash: v.optional(v.string()), // keyed HMAC, for sign-in lookup
    emailEnc: v.optional(v.string()),
    cryptoId: v.string(), // binds emailEnc to this record
    codeHash: v.optional(v.string()), // per-person event code (queuers only)
    codeExpiresAt: v.optional(v.number()),
    removedAt: v.optional(v.number()),
  })
    .index("by_emailHash", ["emailHash"])
    .index("by_codeHash", ["codeHash"]),

  /** One row once the first owner exists. Its presence closes setup for good. */
  invSetup: defineTable({ key: v.literal("setup"), closedAt: v.number() }).index("by_key", ["key"]),

  invInvites: defineTable({
    tokenHash: v.string(),
    name: v.string(),
    role: v.union(v.literal("organizer"), v.literal("queuer")),
    createdBy: v.id("invUsers"),
    expiresAt: v.number(),
    usedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
  }).index("by_tokenHash", ["tokenHash"]),

  invTeams: defineTable({
    number: v.number(),
    name: v.string(),
    status: vTeamStatus,
    requestedAt: v.number(),
    headcount: v.optional(v.number()),
    needs: v.optional(v.string()),
    notes: v.optional(v.string()), // organizers only
    pit: v.optional(v.string()),
    feeReceived: v.boolean(),
    formsReceived: v.boolean(),
    /** none: not here. phone: the team says it is here. confirmed: staff met them. */
    checkIn: v.union(v.literal("none"), v.literal("phone"), v.literal("confirmed")),
    checkedInAt: v.optional(v.number()),
    /** Left for the day. Missing for a team that is still here or never came. */
    checkedOutAt: v.optional(v.number()),
    /** On the ready list since then. Only counts while the team is accepted and here. */
    readyAt: v.optional(v.number()),
  })
    .index("by_number", ["number"])
    .index("by_status", ["status"]),

  /** Every outside contact detail lives here and nowhere else, encrypted. */
  invContacts: defineTable({
    teamId: v.optional(v.id("invTeams")),
    source: v.union(v.literal("registration"), v.literal("team"), v.literal("checkin"), v.literal("import")),
    cryptoId: v.string(), // random; binds ciphertext to this record
    nameEnc: v.optional(v.string()),
    emailEnc: v.optional(v.string()),
    phoneEnc: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_teamId", ["teamId"]),

  /** What a phone sent in. Never overwrites the team row until staff confirm. */
  invCheckIns: defineTable({
    teamNumber: v.number(),
    teamId: v.optional(v.id("invTeams")),
    headcount: v.number(),
    needs: v.optional(v.string()),
    contactId: v.optional(v.id("invContacts")),
    status: v.union(v.literal("waiting"), v.literal("needsLook"), v.literal("confirmed"), v.literal("dismissed")),
    submittedAt: v.number(),
    submitKey: v.string(), // client-made id so a double submit is one check-in
    handledBy: v.optional(v.id("invUsers")),
  })
    .index("by_status", ["status", "submittedAt"])
    .index("by_teamNumber", ["teamNumber"])
    .index("by_submitKey", ["submitKey"]),

  /** QR codes for self check-in. At most one is live. */
  invCheckInCodes: defineTable({
    tokenHash: v.string(),
    createdAt: v.number(),
    createdBy: v.id("invUsers"),
    expiresAt: v.number(),
    revokedAt: v.optional(v.number()),
  }).index("by_tokenHash", ["tokenHash"]),

  invTeamLinks: defineTable({
    teamId: v.id("invTeams"),
    tokenHash: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
    revokedAt: v.optional(v.number()),
  })
    .index("by_tokenHash", ["tokenHash"])
    .index("by_teamId", ["teamId"]),

  invTvPairings: defineTable({
    codeHash: v.string(),
    pollHash: v.string(),
    expiresAt: v.number(),
    /** Set on approval. */
    tvId: v.optional(v.id("invTvs")),
  })
    .index("by_codeHash", ["codeHash"])
    .index("by_pollHash", ["pollHash"])
    .index("by_expiresAt", ["expiresAt"]),

  invTvs: defineTable({
    name: v.string(),
    tokenHash: v.optional(v.string()), // set when the TV collects its token
    approvedBy: v.id("invUsers"),
    approvedAt: v.number(),
    expiresAt: v.number(),
    lastSeenAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
  }).index("by_tokenHash", ["tokenHash"]),

  invMatches: defineTable({
    order: v.number(), // 1, 2, 3... play order, no gaps
    label: v.string(), // what people see, e.g. "25"
    red: vAlliance,
    blue: vAlliance,
    here: v.array(v.number()), // teams the queuer has seen
    skipped: v.boolean(),
  }).index("by_order", ["order"]),

  /** One row. Orders point into invMatches.order; 0 or undefined means none. */
  invQueue: defineTable({
    key: v.literal("queue"),
    version: v.number(), // goes up by one on every change; taps carry the version they saw
    onField: v.optional(v.number()),
    queuing: v.optional(v.number()),
    finished: v.boolean(),
    played: v.optional(v.array(v.number())), // matches that have left the field, worked out from the steps
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  /** Steps that Undo can reverse, newest last. */
  invQueueSteps: defineTable({
    version: v.number(), // version after the step
    action: v.union(v.literal("call"), v.literal("skip"), v.literal("jump")),
    before: v.object({ onField: v.optional(v.number()), queuing: v.optional(v.number()), finished: v.boolean() }),
    skippedOrder: v.optional(v.number()),
    by: v.id("invUsers"),
    at: v.number(),
  }).index("by_version", ["version"]),

  invBlocks: defineTable({
    title: v.string(),
    plannedStartMin: v.number(), // minutes after local midnight on the event day
    lengthMin: v.number(),
    shortestMin: v.number(),
    mustEndMin: v.optional(v.number()), // minutes after local midnight
    startedAt: v.optional(v.number()),
    doneAt: v.optional(v.number()),
  }).index("by_plannedStartMin", ["plannedStartMin"]),

  invIssues: defineTable({
    title: v.string(),
    details: v.optional(v.string()),
    place: v.optional(v.string()),
    urgent: v.boolean(),
    status: v.union(v.literal("open"), v.literal("working"), v.literal("fixed")),
    reportedBy: v.id("invUsers"),
    ownerId: v.optional(v.id("invUsers")),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_status", ["status", "createdAt"]),

  invIssueEvents: defineTable({
    issueId: v.id("invIssues"),
    by: v.id("invUsers"),
    at: v.number(),
    change: v.string(),
  }).index("by_issueId", ["issueId", "at"]),

  invAnnouncements: defineTable({
    text: v.string(),
    audience: v.union(v.literal("everyone"), v.literal("teams"), v.literal("staff")),
    urgent: v.boolean(),
    tvUntil: v.optional(v.number()), // shows on the TV until then; only for audience "everyone"
    createdBy: v.id("invUsers"),
    createdAt: v.number(),
    removedAt: v.optional(v.number()),
  }).index("by_createdAt", ["createdAt"]),

  invShifts: defineTable({
    title: v.string(),
    place: v.optional(v.string()),
    startMin: v.number(),
    endMin: v.number(),
    needed: v.number(),
    people: v.array(v.id("invUsers")),
  }).index("by_startMin", ["startMin"]),

  /** Who changed what. Never holds contact details, tokens or codes. */
  invHistory: defineTable({
    at: v.number(),
    by: v.optional(v.id("invUsers")), // absent: a public form or the system
    byLabel: v.string(),
    action: v.string(),
    subject: v.optional(v.string()),
  }).index("by_at", ["at"]),
});
