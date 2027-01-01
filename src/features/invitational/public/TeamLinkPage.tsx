import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../../../convex/_generated/api";
import { Field, Loading, Notice, Page } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { useUrlToken } from "../shared/useUrlToken";
import { News } from "./News";

type Team = NonNullable<FunctionReturnType<typeof api.invTeamLinks.view>>;

function DetailsForm({ token, team }: { token: string; team: Team }) {
  const save = useMutation(api.invTeamLinks.save);
  const { act, busy, error, setError } = useAct();
  const [saved, setSaved] = useState(false);
  // Only boxes someone typed in. The rest follow what's saved, and only these are sent.
  const [typed, setTyped] = useState<{ name?: string; headcount?: string; needs?: string; contactName?: string; contactEmail?: string; contactPhone?: string }>({});
  const form = {
    name: team.name, headcount: String(team.headcount ?? ""), needs: team.needs,
    contactName: team.contactName, contactEmail: team.contactEmail, contactPhone: team.contactPhone, ...typed,
  };
  const set = (change: typeof typed) => { setSaved(false); setTyped((now) => ({ ...now, ...change })); };
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const { headcount, ...rest } = typed;
    const answer = await act(() => save({ ...rest, token, ...(headcount === undefined ? {} : { headcount: Number(headcount) }) }));
    if (answer?.status === "error") setError(answer.message);
    else if (answer) { setTyped({}); setSaved(true); }
  };
  return (
    <form className="max-w-md" onSubmit={(e) => void send(e)}>
      <Field label="Team name" autoComplete="off" required maxLength={80} value={form.name} onChange={(e) => set({ name: e.target.value })} />
      <Field label="How many people are coming?" inputMode="numeric" autoComplete="off" required maxLength={3} value={form.headcount} onChange={(e) => set({ headcount: e.target.value })} />
      <fieldset>
        <legend className="mb-1 font-medium">Adult contact</legend>
        <p className="mb-3 text-muted-foreground">Adults’ details only, please. Add an email, a phone number, or both.</p>
        <Field label="Name" autoComplete="name" required maxLength={80} value={form.contactName} onChange={(e) => set({ contactName: e.target.value })} />
        <Field label="Email" type="email" autoComplete="email" maxLength={254} value={form.contactEmail} onChange={(e) => set({ contactEmail: e.target.value })} />
        <Field label="Phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} value={form.contactPhone} onChange={(e) => set({ contactPhone: e.target.value })} />
      </fieldset>
      <Field label="Need anything? (optional)" hint="Volunteers can read this, so leave out phone numbers and private details.">
        {(id) => <Textarea id={id} aria-describedby={`${id}-hint`} maxLength={500} value={form.needs} onChange={(e) => set({ needs: e.target.value })} />}
      </Field>
      <Notice>{error}</Notice>
      {saved && <Notice kind="ok">Saved. You can come back to this link until the event ends.</Notice>}
      <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
      <p className="mt-3 text-muted-foreground">Keep this link private. Anyone who has it can see and change these details.</p>
    </form>
  );
}

export default function TeamLinkPage() {
  const token = useUrlToken();
  const team = useQuery(api.invTeamLinks.view, token === null ? "skip" : { token });
  const news = useQuery(api.invTeamLinks.news, token === null ? "skip" : { token });
  if (token === null) return <Page title="Your team">Open the private link the organizers sent you. If you reloaded this page, open the link again.</Page>;
  if (team === undefined) return <Loading />;
  if (team === null) return <Page title="Your team">This link has stopped working. Ask the organizers for a new one.</Page>;
  return <Page title={`Team ${team.number}`} note="Check these details and fix anything that’s wrong."><News items={news} /><DetailsForm token={token} team={team} /></Page>;
}
