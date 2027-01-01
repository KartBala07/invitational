import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Link, Navigate } from "react-router";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { Field, Loading, Notice, Page } from "../shared/ui";
import { Entering, textOf } from "./parts";
import { useEnter } from "./useEnter";

export default function SignInPage() {
  const signIn = useMutation(api.invAccounts.signIn);
  const signInWithCode = useMutation(api.invAccounts.signInWithCode);
  const setup = useQuery(api.invAccounts.setupState, {});
  const { me, enter, busy, error, entering } = useEnter();
  const [withCode, setWithCode] = useState(false);

  if (me) return <Navigate to="/app" replace />;
  if (entering) return <Entering />;
  if (me === undefined) return <Loading />;
  return (
    <Page title="Sign in" note="For event staff. Teams don't need an account.">
      <form
        className="max-w-md"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          void enter(() => withCode
            ? signInWithCode({ code: textOf(form, "code") })
            : signIn({ email: textOf(form, "email"), password: textOf(form, "password") }));
        }}
      >
        {withCode ? (
          <Field key="code" label="Event code" name="code" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false}
            maxLength={40} placeholder="ABCD-EFGH-JKMN" hint="The 12 characters an organizer gave you. Dashes don't matter." required />
        ) : (
          <>
            <Field key="email" label="Email" name="email" type="email" autoComplete="username" maxLength={254} required />
            <Field key="password" label="Password" name="password" type="password" autoComplete="current-password" maxLength={100} required />
          </>
        )}
        <Notice>{error}</Notice>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
          <Button variant="ghost" disabled={busy} onClick={() => setWithCode(!withCode)}>
            {withCode ? "Use an email and password" : "Use an event code"}
          </Button>
        </div>
      </form>
      <p className="mt-6 max-w-prose text-muted-foreground">
        {withCode ? "Lost your code? Ask an organizer for a new one." : "Forgot your password? Ask an owner to invite you again."}
      </p>
      {setup?.open && <p className="mt-4">New here? <Link className="inline-flex min-h-11 items-center underline" to="/setup">Set up the first owner account</Link></p>}
    </Page>
  );
}
