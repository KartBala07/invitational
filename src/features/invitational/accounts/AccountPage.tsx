import { useMutation } from "convex/react";
import { useState } from "react";
import { useOutletContext } from "react-router";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { Field, Loading, Notice, Page, Section } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { useMe } from "../shared/useMe";
import { NewPasswordField, ROLE_NAMES, textOf } from "./parts";

export default function AccountPage() {
  const me = useMe();
  const signOut = useOutletContext<() => Promise<void>>(); // StaffLayout's, so the next person starts on Home
  const leaving = useAct();
  if (!me) return <Loading />;
  return (
    <Page title="Your account" note={<span className="wrap-anywhere">{me.name}. {ROLE_NAMES[me.role]}.</span>}>
      <Section title="Password">
        {me.signsInWith === "email" ? <ChangePassword /> : <p className="py-4">You sign in with an event code, so there's no password. If you lose the code, ask an organizer for a new one.</p>}
      </Section>
      <Section title="This device">
        <p className="py-4">Sign out when you're done on a shared phone or computer.</p>
        <Notice>{leaving.error}</Notice>
        <Button variant="outline" disabled={leaving.busy} onClick={() => void leaving.act(signOut)}>{leaving.busy ? "Signing out…" : "Sign out"}</Button>
      </Section>
    </Page>
  );
}

function ChangePassword() {
  const change = useMutation(api.invAccounts.changePassword);
  const { act, busy, error, setError } = useAct();
  const [saved, setSaved] = useState("");
  return (
    <form
      className="max-w-md pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        const element = e.currentTarget;
        const form = new FormData(element);
        setSaved("");
        void act(async () => {
          const result = await change({ currentPassword: textOf(form, "currentPassword"), newPassword: textOf(form, "newPassword") });
          if (!result.ok) return setError(result.message);
          setSaved(result.message);
          element.reset();
        });
      }}
    >
      <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" maxLength={100} required />
      <NewPasswordField label="New password" />
      <Notice>{error}</Notice>
      <Notice kind="ok">{saved}</Notice>
      <Button type="submit" disabled={busy}>{busy ? "Changing…" : "Change password"}</Button>
    </form>
  );
}
