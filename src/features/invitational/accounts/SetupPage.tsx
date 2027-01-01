import { useMutation, useQuery } from "convex/react";
import { Link, Navigate } from "react-router";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { Field, Loading, Notice, Page } from "../shared/ui";
import { Entering, NewAccountFields, textOf } from "./parts";
import { useEnter } from "./useEnter";

const MISSING = {
  SETUP_CODE: "the setup code is missing or shorter than 20 characters. Make up a long phrase only you know.",
  DATA_KEY: "the key that protects contact details is missing or isn't valid. To make one, run this in a terminal and use what it prints: echo \"1:$(openssl rand -base64 32)\"",
} as const;

export default function SetupPage() {
  const setup = useQuery(api.invAccounts.setupState, {});
  const create = useMutation(api.invAccounts.createFirstOwner);
  const { me, enter, busy, error, entering } = useEnter();

  if (me) return <Navigate to="/app" replace />;
  if (entering) return <Entering />;
  if (me === undefined || setup === undefined) return <Loading />;
  if (!setup.open) {
    return (
      <Page title="Setup is finished">
        <p>The first owner account already exists. To get your own, ask an owner for an invite.</p>
        {error && <Notice>{error}</Notice>}
        <Link className="inline-flex min-h-11 items-center underline" to="/signin">Go to sign in</Link>
      </Page>
    );
  }
  if (!setup.ready) {
    return (
      <Page title="Almost ready to set up" note="Whoever installed this app needs to add these first.">
        <ul className="max-w-prose list-disc space-y-3 pl-5">
          {setup.missing?.map((name) => <li key={name} className="wrap-anywhere"><strong className="font-mono">{name}</strong>: {MISSING[name]}</li>)}
        </ul>
        <p className="mt-4 max-w-prose">In the Convex dashboard, open this project's Settings, then Environment Variables, and add each name above with its value. This page updates by itself.</p>
      </Page>
    );
  }
  return (
    <Page title="Set up" note="Make the first owner account. This works once.">
      <form
        className="max-w-md"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          void enter(() => create({
            setupCode: textOf(form, "setupCode"), name: textOf(form, "name"), email: textOf(form, "email"), password: textOf(form, "newPassword"),
          }));
        }}
      >
        <Field label="Setup code" name="setupCode" type="password" autoComplete="off" maxLength={500} required
          hint="The SETUP_CODE chosen when the app was installed." />
        <NewAccountFields />
        <Notice>{error}</Notice>
        <Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create owner account"}</Button>
      </form>
    </Page>
  );
}
