import { useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../../../convex/_generated/api";
import { longDate } from "../shared/time";
import { Field, Loading, Notice, Page, TrapField } from "../shared/ui";
import { useAct } from "../shared/useAct";

const EMPTY = { teamNumber: "", teamName: "", contactName: "", contactEmail: "", contactPhone: "", headcount: "", needs: "", website: "" };
const Back = () => <p className="mt-4"><Link to="/event" className="inline-flex min-h-11 items-center underline">Go to the event page</Link></p>;

export default function RegisterPage() {
  const event = useQuery(api.invEvent.publicInfo, {});
  const register = useMutation(api.invRegistration.register);
  const { act, busy, error, setError } = useAct();
  const [form, setForm] = useState(EMPTY);
  const [sent, setSent] = useState(false);
  const set = (change: Partial<typeof EMPTY>) => setForm((now) => ({ ...now, ...change }));

  if (sent) return <Page title="Thanks, we’ll be in touch">We have your request. An organizer will contact you about your place.<Back /></Page>;
  if (event === undefined) return <Loading />;
  if (!event?.registrationOpen) return <Page title="Registration is closed">We aren’t taking new teams right now.<Back /></Page>;

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const answer = await act(() => register({ ...form, teamNumber: Number(form.teamNumber), headcount: Number(form.headcount) }));
    if (answer?.status === "error") setError(answer.message);
    else if (answer) setSent(true);
  };
  return (
    <Page title="Register a team" note={`${event.name}, ${longDate(event.date)}`}>
      <form className="max-w-md" onSubmit={(e) => void send(e)}>
        <Field label="Team number" inputMode="numeric" autoComplete="off" required maxLength={5} value={form.teamNumber} onChange={(e) => set({ teamNumber: e.target.value })} />
        <Field label="Team name" autoComplete="off" required maxLength={80} value={form.teamName} onChange={(e) => set({ teamName: e.target.value })} />
        <Field label="About how many people will come?" {...(event.mostPeople === null ? {} : { hint: `Please bring ${event.mostPeople} at most.` })} inputMode="numeric" autoComplete="off" required maxLength={3} value={form.headcount} onChange={(e) => set({ headcount: e.target.value })} />
        <fieldset>
          <legend className="mb-1 font-medium">Adult contact</legend>
          <p className="mb-3 text-muted-foreground">Adults’ details only, please. Only the organizers see them, and they’re deleted 30 days after the event.</p>
          <Field label="Name" autoComplete="name" required maxLength={80} value={form.contactName} onChange={(e) => set({ contactName: e.target.value })} />
          <Field label="Email" type="email" autoComplete="email" required maxLength={254} value={form.contactEmail} onChange={(e) => set({ contactEmail: e.target.value })} />
          <Field label="Phone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={30} value={form.contactPhone} onChange={(e) => set({ contactPhone: e.target.value })} />
        </fieldset>
        <Field label="Need anything? (optional)" hint="Volunteers can read this, so leave out phone numbers and private details.">
          {(id) => <Textarea id={id} aria-describedby={`${id}-hint`} maxLength={500} value={form.needs} onChange={(e) => set({ needs: e.target.value })} />}
        </Field>
        <TrapField value={form.website} onChange={(website) => set({ website })} />
        <Notice>{error}</Notice>
        <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? "Registering…" : "Register"}</Button>
      </form>
    </Page>
  );
}
