import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "../../../../convex/_generated/api";
import { Field, Notice, Section } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { STATUSES, STATUS_WORD, type TeamStatus } from "./words";

const EMPTY = { number: "", name: "", headcount: "", contactName: "", contactEmail: "", contactPhone: "" };

export function AddTeam({ onDone }: { onDone: (message: string) => void }) {
  const add = useMutation(api.invTeams.add);
  const { act, busy, error } = useAct();
  const [form, setForm] = useState(EMPTY);
  const [status, setStatus] = useState<TeamStatus>("accepted");
  const set = (change: Partial<typeof EMPTY>) => setForm((now) => ({ ...now, ...change }));
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const done = await act(() => add({ ...form, status, number: Number(form.number), headcount: form.headcount.trim() === "" ? null : Number(form.headcount) }));
    if (done !== undefined) onDone(`Team ${form.number} added.`);
  };
  return (
    <Section title="Add a team">
      <form className="max-w-md pt-4" onSubmit={(e) => void send(e)}>
        <Field label="Team number" hint="This can’t be changed later." inputMode="numeric" autoComplete="off" required maxLength={5} value={form.number} onChange={(e) => set({ number: e.target.value })} />
        <Field label="Team name" autoComplete="off" required maxLength={80} value={form.name} onChange={(e) => set({ name: e.target.value })} />
        <Field label="Status">
          {(id) => (
            <NativeSelect id={id} value={status} onChange={(e) => setStatus(STATUSES.find((s) => s === e.target.value) ?? "accepted")}>
              {STATUSES.map((s) => <NativeSelectOption key={s} value={s}>{STATUS_WORD[s]}</NativeSelectOption>)}
            </NativeSelect>
          )}
        </Field>
        <Field label="Number of people (optional)" inputMode="numeric" autoComplete="off" maxLength={3} value={form.headcount} onChange={(e) => set({ headcount: e.target.value })} />
        <fieldset>
          <legend className="mb-2 font-medium">Adult contact (optional)</legend>
          <Field label="Name" autoComplete="off" maxLength={80} value={form.contactName} onChange={(e) => set({ contactName: e.target.value })} />
          <Field label="Email" type="email" autoComplete="off" maxLength={254} value={form.contactEmail} onChange={(e) => set({ contactEmail: e.target.value })} />
          <Field label="Phone" type="tel" inputMode="tel" autoComplete="off" maxLength={30} value={form.contactPhone} onChange={(e) => set({ contactPhone: e.target.value })} />
        </fieldset>
        <Notice>{error}</Notice>
        <Button type="submit" size="lg" disabled={busy}>{busy ? "Adding…" : "Add the team"}</Button>
      </form>
    </Section>
  );
}
