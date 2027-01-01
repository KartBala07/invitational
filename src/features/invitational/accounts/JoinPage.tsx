import { useAuthActions } from "@convex-dev/auth/react";
import { useMutation, useQuery } from "convex/react";
import { Link, Navigate } from "react-router";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { Loading, Notice, Page } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { useUrlToken } from "../shared/useUrlToken";
import { Entering, NewAccountFields, textOf } from "./parts";
import { useEnter } from "./useEnter";

export default function JoinPage() {
  const fromLink = useUrlToken();
  const token = fromLink ?? "";
  const invite = useQuery(api.invAccounts.inviteInfo, { token });
  const accept = useMutation(api.invAccounts.acceptInvite);
  const { signOut } = useAuthActions();
  const leaving = useAct();
  const { me, enter, busy, error, entering } = useEnter();

  if (entering) return me ? <Navigate to="/app" replace /> : <Entering />;
  if (me === undefined || invite === undefined) return <Loading />;
  if (me) {
    return (
      <Page title="You're already signed in">
        <p className="mb-4 max-w-prose wrap-anywhere">You're signed in as {me.name}. {invite ? "To use this invite for someone else, sign out first." : "This invite link no longer works."}</p>
        <div className="flex flex-wrap items-center gap-4">
          <Link className="inline-flex min-h-11 items-center underline" to="/app">Go to the event</Link>
          {invite && <Button variant="outline" disabled={leaving.busy} onClick={() => void leaving.act(signOut)}>{leaving.busy ? "Signing out…" : "Sign out"}</Button>}
        </div>
        <Notice>{leaving.error}</Notice>
      </Page>
    );
  }
  if (fromLink === null) {
    return (
      <Page title="Open your invite link">
        <p className="max-w-prose">Open the whole link you were sent. If you reloaded this page, open the link again: it still works.</p>
        <Link className="inline-flex min-h-11 items-center underline" to="/signin">Already joined? Sign in</Link>
      </Page>
    );
  }
  if (!invite) {
    return (
      <Page title="This invite doesn't work">
        <Notice>{error}</Notice>
        <p className="max-w-prose">It was already used, turned off, or is more than 48 hours old. Ask the person who sent it for a new one, and open the whole link.</p>
        <Link className="inline-flex min-h-11 items-center underline" to="/signin">Already joined? Sign in</Link>
      </Page>
    );
  }
  return (
    <Page title={`Welcome, ${invite.name}`} note={`You're invited to help run the event as ${invite.role === "organizer" ? "an organizer" : "a queuer or volunteer"}. Make your account to join.`}>
      <form
        className="max-w-md"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          void enter(() => accept({ token, name: textOf(form, "name"), email: textOf(form, "email"), password: textOf(form, "newPassword") }));
        }}
      >
        <NewAccountFields startName={invite.name} />
        <Notice>{error}</Notice>
        <Button type="submit" disabled={busy}>{busy ? "Joining…" : "Join"}</Button>
      </form>
    </Page>
  );
}
