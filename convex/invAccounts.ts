/** Who can get an account, and how they sign in. No public sign-up. */
import { v } from "convex/values";
import { components } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { env, internalMutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { getStaff } from "./access";
import { staffMutation } from "./auth";
import { fail } from "./invLib/errors";
import { emailLookupHashes, encryptField, encryptionReady, newCryptoId, normalizeEmail } from "./invLib/fieldCrypto";
import { logHistory } from "./invLib/history";
import { limits } from "./invLib/limits";
import { hashToken, looksLikeToken, newToken, normalizeCode, sameSecret } from "./invLib/tokens";
import { cleanEmail, cleanLine } from "./invLib/validate";
import { ensureEvent } from "./invEvent";
import { vRole } from "./schema";

export const MIN_PASSWORD = 12;
const MAX_PASSWORD = 100;
const MIN_SETUP_CODE = 20;

const vTokens = v.object({
  accessToken: v.string(), refreshToken: v.string(), refreshTokenExpiresAt: v.number(), userId: v.string(),
});
const vSession = v.union(v.object({ status: v.literal("complete"), tokens: vTokens }), v.object({ status: v.literal("error"), message: v.string() }));
const no = (message: string) => ({ status: "error" as const, message });

// One message for every failed sign-in, so it never reveals which emails have accounts.
export const SIGN_IN_FAILED = "That email and password don't match, or there were too many tries. Check them, or wait a few minutes.";
const CODE_FAILED = "That code isn't working. Check it, or ask an organizer for a new one.";
const INVITE_FAILED = "This invite link has been used, has expired, or was turned off. Ask for a new one.";
const SETUP_FAILED = "That setup code isn't right, or there were too many tries.";
const NO_KEY = "Accounts can't be created yet: the encryption key isn't set up.";

export const me = query({
  args: {},
  returns: v.union(v.null(), v.object({
    id: v.id("invUsers"), name: v.string(), role: vRole, signsInWith: v.union(v.literal("email"), v.literal("code")),
  })),
  handler: async (ctx) => {
    const user = await getStaff(ctx);
    return user && { id: user._id, name: user.name, role: user.role, signsInWith: user.emailHash ? "email" as const : "code" as const };
  },
});

/** Spaces at the ends don't count towards the length, because they are ignored when comparing. */
const setupCode = () => (env.SETUP_CODE ?? "").trim();

/** Whether the first owner can still be created, and which setting is missing if not. Never returns a value of one. */
export const setupState = query({
  args: {},
  returns: v.object({
    open: v.boolean(), ready: v.boolean(), missing: v.optional(v.array(v.union(v.literal("SETUP_CODE"), v.literal("DATA_KEY")))),
  }),
  handler: async (ctx) => {
    const open = (await ctx.db.query("invSetup").first()) === null;
    if (!open) return { open, ready: false };
    const missing = [
      ...(setupCode().length >= MIN_SETUP_CODE ? [] : ["SETUP_CODE" as const]),
      ...(encryptionReady() ? [] : ["DATA_KEY" as const]),
    ];
    return { open, ready: missing.length === 0, missing };
  },
});

function passwordProblem(password: string): string | null {
  const length = [...password].length;
  if (length < MIN_PASSWORD) return `Use a password of at least ${MIN_PASSWORD} characters.`;
  if (length > MAX_PASSWORD) return `Use a password of at most ${MAX_PASSWORD} characters.`;
  if (/^\s|\s$/u.test(password)) return "The password can't start or end with a space.";
  return null;
}

async function findByEmail(ctx: MutationCtx, email: string): Promise<Doc<"invUsers"> | null> {
  for (const hash of await emailLookupHashes(email)) {
    const user = await ctx.db.query("invUsers").withIndex("by_emailHash", (q) => q.eq("emailHash", hash)).first();
    if (user) return user;
  }
  return null;
}

/** Check a new account's details without writing anything. */
async function prepareAccount(
  ctx: MutationCtx, input: { name: string; email: string; password: string }, role: Doc<"invUsers">["role"],
) {
  const name = cleanLine(input.name, "Your name", 60);
  if (!name.ok) return name;
  const email = cleanEmail(input.email);
  if (!email.ok) return email;
  const problem = passwordProblem(input.password);
  if (problem) return { ok: false as const, message: problem };
  if (!encryptionReady()) return { ok: false as const, message: NO_KEY };
  if (await findByEmail(ctx, email.value)) {
    return { ok: false as const, message: "That email can't be used for a new account. Use another one, or sign in." };
  }
  const cryptoId = newCryptoId();
  const normalized = normalizeEmail(email.value);
  return {
    ok: true as const,
    value: {
      name: name.value, role, cryptoId,
      emailHash: (await emailLookupHashes(normalized))[0]!,
      emailEnc: await encryptField(normalized, { table: "invUsers", cryptoId, field: "email" }),
    },
  };
}

const COMMON = "That password is too common. Choose a different one.";
async function savePassword(ctx: MutationCtx, userId: string, password: string) {
  const result = await ctx.runMutation(components.authPassword.public._internal_dangerous_setPassword, {
    userId, password, minimumLength: MIN_PASSWORD,
  });
  // Throwing undoes the half-made account. Only someone holding a valid invite or setup code gets here.
  if (!result.success) fail("INVALID", result.userError.error === "PASSWORD_TOO_COMMON" ? COMMON : "Choose a different password.");
}

/** The first owner. Needs SETUP_CODE, works once, then is closed for good. */
export const createFirstOwner = staffMutation({
  args: { setupCode: v.string(), name: v.string(), email: v.string(), password: v.string() },
  returns: vSession,
  handler: async (ctx, args) => {
    if (await ctx.db.query("invSetup").first()) return no("Setup is finished. Sign in, or ask an owner for an invite.");
    if (!(await limits.limit(ctx, "setupOverall")).ok) return no(SETUP_FAILED);
    const expected = setupCode();
    if (expected.length < MIN_SETUP_CODE) return no("Setup isn't ready: SETUP_CODE is missing or shorter than 20 characters.");
    if (args.setupCode.length > 500 || !(await sameSecret(args.setupCode.trim(), expected))) return no(SETUP_FAILED);
    const account = await prepareAccount(ctx, args, "owner");
    if (!account.ok) return no(account.message);
    const tokens = await ctx.convexAuth.completeSignUp({ profile: account.value, authenticatedBy: components.authPassword });
    await savePassword(ctx, tokens.userId, args.password);
    await ctx.db.insert("invSetup", { key: "setup", closedAt: Date.now() });
    await ensureEvent(ctx);
    await logHistory(ctx, "system", "Created the first owner account");
    return { status: "complete" as const, tokens };
  },
});

/** Not a user id. Holds a random password so unknown emails cost the same work as known ones. */
const DECOY = "decoy";
async function scrambleDecoy(ctx: MutationCtx) {
  await ctx.runMutation(components.authPassword.public._internal_dangerous_setPassword, {
    userId: DECOY, password: newToken(), minimumLength: MIN_PASSWORD,
  });
}

async function usableInvite(ctx: Pick<QueryCtx, "db">, token: string): Promise<Doc<"invInvites"> | null> {
  if (!looksLikeToken(token)) return null;
  const tokenHash = await hashToken("invite", token);
  const invite = await ctx.db.query("invInvites").withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash)).unique();
  if (!invite || invite.usedAt !== undefined || invite.revokedAt !== undefined || invite.expiresAt <= Date.now()) return null;
  return invite;
}

/** What an invite is for, so the page can greet the person. Public: it takes the 256-bit token to learn anything. */
export const inviteInfo = query({
  args: { token: v.string() },
  returns: v.union(v.null(), v.object({ name: v.string(), role: vRole })),
  handler: async (ctx, { token }) => {
    const invite = await usableInvite(ctx, token);
    return invite && { name: invite.name, role: invite.role };
  },
});

export const acceptInvite = staffMutation({
  args: { token: v.string(), name: v.string(), email: v.string(), password: v.string() },
  returns: vSession,
  handler: async (ctx, args) => {
    if (!(await limits.limit(ctx, "inviteOverall")).ok) return no("Too many tries right now. Wait a minute.");
    const invite = await usableInvite(ctx, args.token);
    if (!invite) return no(INVITE_FAILED);
    const account = await prepareAccount(ctx, args, invite.role);
    if (!account.ok) return no(account.message);
    const tokens = await ctx.convexAuth.completeSignUp({ profile: account.value, authenticatedBy: components.authPassword });
    await savePassword(ctx, tokens.userId, args.password);
    await ctx.db.patch("invInvites", invite._id, { usedAt: Date.now() });
    await logHistory(ctx, "system", "Joined by invite", `${account.value.name} (${invite.role})`);
    return { status: "complete" as const, tokens };
  },
});

export const signIn = staffMutation({
  args: { email: v.string(), password: v.string() },
  returns: vSession,
  handler: async (ctx, args) => {
    if (args.email.length > 300 || args.password.length > 400 || !encryptionReady()) return no(SIGN_IN_FAILED);
    const key = (await emailLookupHashes(args.email))[0]!;
    // Spend both limits whether or not the account exists.
    const perEmail = await limits.limit(ctx, "signInPerEmail", { key });
    const overall = await limits.limit(ctx, "signInOverall");
    if (!perEmail.ok || !overall.ok) return no(SIGN_IN_FAILED);
    const user = await findByEmail(ctx, args.email);
    if (!user?.active) {
      await scrambleDecoy(ctx); // same hashing cost as a real check
      return no(SIGN_IN_FAILED);
    }
    const check = await ctx.runMutation(components.authPassword.public.verifyPassword, { userId: user._id, password: args.password });
    if (!check.success) {
      // These answers come back before any hashing. Without this, a quick "no" would mean the email has an account.
      if (check.userError.error !== "INVALID_CREDENTIALS") await scrambleDecoy(ctx);
      return no(SIGN_IN_FAILED);
    }
    const tokens = await ctx.convexAuth.completeSignIn({ userId: user._id, profile: {}, authenticatedBy: components.authPassword });
    return { status: "complete" as const, tokens };
  },
});

/** Queuers and volunteers can use a personal event code instead of an email and password. */
export const signInWithCode = staffMutation({
  args: { code: v.string() },
  returns: vSession,
  handler: async (ctx, args) => {
    if (!(await limits.limit(ctx, "eventCodeOverall")).ok) return no(CODE_FAILED);
    const code = normalizeCode(args.code);
    if (code.length !== EVENT_CODE_LENGTH) return no(CODE_FAILED);
    const codeHash = await hashToken("eventcode", code);
    const user = await ctx.db.query("invUsers").withIndex("by_codeHash", (q) => q.eq("codeHash", codeHash)).unique();
    if (!user?.active || user.role !== "queuer" || (user.codeExpiresAt ?? 0) <= Date.now()) return no(CODE_FAILED);
    const tokens = await ctx.convexAuth.completeSignIn({ userId: user._id, profile: {}, authenticatedBy: components.authPassword });
    return { status: "complete" as const, tokens };
  },
});
/** About 59 random bits, plus an overall rate limit and an end-of-event expiry. */
export const EVENT_CODE_LENGTH = 12;

export const changePassword = staffMutation({
  args: { currentPassword: v.string(), newPassword: v.string() },
  returns: v.object({ ok: v.boolean(), message: v.string() }),
  handler: async (ctx, args) => {
    const user = await getStaff(ctx);
    if (!user?.emailHash) return { ok: false, message: "Sign in with an email and password first." };
    const problem = passwordProblem(args.newPassword);
    if (problem) return { ok: false, message: problem };
    const check = await ctx.runMutation(components.authPassword.public.verifyPassword, {
      userId: user._id, password: args.currentPassword.slice(0, 400),
    });
    if (!check.success) return { ok: false, message: "Your current password isn't right, or there were too many tries." };
    await savePassword(ctx, user._id, args.newPassword);
    await ctx.convexAuth.revokeOtherSessions();
    await logHistory(ctx, user, "Changed their password");
    return { ok: true, message: "Password changed. Other devices were signed out." };
  },
});

/** End every session a person has, now. Call when removing them or turning off their code. */
export async function endAllSessions(ctx: MutationCtx, userId: Id<"invUsers">): Promise<void> {
  const sessions = await ctx.runQuery(components.auth.public.listSessions, { userId });
  if (sessions.length > 0) {
    await ctx.runMutation(components.auth.public.revokeSessions, { sessionIds: sessions.map((s) => s.sessionId) });
  }
}

/** Called by Convex Auth only, inside the mutations above. */
export const createUser = internalMutation({
  args: {
    method: v.object({
      name: v.literal("staff"),
      profile: v.object({
        name: v.string(), role: vRole, cryptoId: v.string(), emailHash: v.optional(v.string()),
        emailEnc: v.optional(v.string()), codeHash: v.optional(v.string()), codeExpiresAt: v.optional(v.number()),
      }),
    }),
  },
  returns: v.id("invUsers"),
  handler: async (ctx, { method }) => await ctx.db.insert("invUsers", { ...method.profile, active: true }),
});

/** Last check before any session exists: a removed person can never get one. */
export const onSignIn = internalMutation({
  args: { method: v.object({ name: v.literal("staff"), profile: v.any() }), userId: v.id("invUsers") },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    const user = await ctx.db.get("invUsers", userId);
    if (!user?.active) throw new Error("This account is not active.");
    return null;
  },
});
