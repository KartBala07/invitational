/**
 * Sign-in core. Sessions, tokens and password hashing belong to Convex Auth;
 * who may have an account is decided in invAccounts.ts.
 */
import { setupConvexAuth } from "@convex-dev/auth/server";
import type { FunctionReference, RegisteredMutation } from "convex/server";
import type { ObjectType, PropertyValidators, Validator } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

const auth = setupConvexAuth({
  component: components.auth,
  usersTable: "invUsers",
  sessionMaxLifetimeSeconds: 14 * 24 * 60 * 60,
  refreshInactivityTimeoutSeconds: 3 * 24 * 60 * 60,
});

export const { signOut, refreshSession, isAuthenticated } = auth;

export type NewStaff = Pick<Doc<"invUsers">, "name" | "role" | "cryptoId"> &
  Partial<Pick<Doc<"invUsers">, "emailHash" | "emailEnc" | "codeHash" | "codeExpiresAt">>;
export type Tokens = { accessToken: string; refreshToken: string; refreshTokenExpiresAt: number; userId: string };

type SessionHelpers = {
  completeSignUp(args: { profile: NewStaff; authenticatedBy: object }): Promise<Tokens>;
  completeSignIn(args: { userId: string; profile: Record<string, never>; authenticatedBy: object }): Promise<Tokens>;
  revokeOtherSessions(): Promise<number>;
  revokeAllSessions(userId: string): Promise<number>;
};
type StaffMutation = <A extends PropertyValidators, R>(fn: {
  args: A;
  returns: Validator<R, "required", string>;
  handler: (ctx: MutationCtx & { convexAuth: SessionHelpers }, args: ObjectType<A>) => Promise<R>;
}) => RegisteredMutation<"public", ObjectType<A>, Promise<R>>;

/**
 * Convex Auth's ready-made password method has open sign-up, so this app adds
 * its own method the way the built-in ones do. `bindMethod` exists at run time
 * but is left out of the published types, so @convex-dev/auth is pinned to an
 * exact version and tests/accounts.test.ts covers this use. See docs/DECISIONS.md.
 */
const core = auth as unknown as {
  bindMethod(options: {
    name: "staff";
    createUser: FunctionReference<"mutation", "internal", { method: { name: "staff"; profile: NewStaff } }, Id<"invUsers">>;
    onSignIn: FunctionReference<"mutation", "internal", { method: { name: "staff"; profile: unknown }; userId: Id<"invUsers"> }, null>;
  }): { authMutation: StaffMutation };
};
export const { authMutation: staffMutation } = core.bindMethod({
  name: "staff",
  createUser: internal.invAccounts.createUser,
  onSignIn: internal.invAccounts.onSignIn,
});
