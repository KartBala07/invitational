import { useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../../../convex/_generated/api";
import { Field, Loading, Notice, Page, TrapField } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { useUrlToken } from "../shared/useUrlToken";

const EMPTY = { teamNumber: "", headcount: "", contactName: "", contactPhone: "", needs: "", website: "" };
/** Names one filled-in form, so sending it twice on a bad connection is one check-in. */
const newSubmitKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

export default function CheckInPage() {
  const token = useUrlToken();
  const code = useQuery(api.invCheckIn.codeInfo, token === null ? "skip" : { token });
  const submit = useMutation(api.invCheckIn.submit);
  const { act, busy, error, setError } = useAct();
  const [form, setForm] = useState(EMPTY);
  const [submitKey, setSubmitKey] = useState(newSubmitKey);
  const [result, setResult] = useState<{ status: "done"; arrivalInfo: string } | { status: "already" } | null>(null);

  // A changed form is a new check-in, even if an earlier try got through without an answer.
  const set = (change: Partial<typeof EMPTY>) => { setForm((now) => ({ ...now, ...change })); setSubmitKey(newSubmitKey()); };

  if (result?.status === "done") {
    return (
      <Page title="You're checked in">
        <span aria-hidden="true" className="mb-5 grid size-20 animate-in place-items-center rounded-3xl bg-lime text-black shadow-[0_18px_30px_-16px_rgb(20_110_12/0.8)] duration-500 zoom-in-50"><CheckIcon className="size-11" /></span>
        <p className="text-lg whitespace-pre-line wrap-anywhere">{result.arrivalInfo}</p>
        <p className="panel mt-5 p-4">Please see the pit desk when you arrive, so we can finish checking you in.</p>
      </Page>
    );
  }
  if (result) {
    return <Page title="Already checked in">This team has already checked in. If something needs to change, or this wasn’t you, please tell the pit desk.</Page>;
  }
  if (token === null) {
    return <Page title="Team check-in">To check in, scan the QR code on the poster with your phone’s camera. If you can’t find it, go to the pit desk.</Page>;
  }
  if (code === undefined) return <Loading />;
  if (!code.valid) {
    return <Page title="Team check-in" note={code.eventName}>This check-in code has stopped working. Scan the poster again in case there’s a newer one, or go to the pit desk and we’ll check you in there.</Page>;
  }

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const answer = await act(() => submit({ ...form, token, submitKey, teamNumber: Number(form.teamNumber), headcount: Number(form.headcount) }));
    if (!answer) return;
    if (answer.status === "error") setError(answer.message);
    else setResult(answer);
  };
  return (
    <Page title="Team check-in" note={code.eventName}>
      <form className="max-w-md" onSubmit={(e) => void send(e)}>
        <Field label="Team number" inputMode="numeric" autoComplete="off" required maxLength={5} value={form.teamNumber} onChange={(e) => set({ teamNumber: e.target.value })} />
        <Field label="How many people came?" inputMode="numeric" autoComplete="off" required maxLength={3} value={form.headcount} onChange={(e) => set({ headcount: e.target.value })} />
        <fieldset>
          <legend className="mb-2 font-medium">Adult in charge today</legend>
          <Field label="Name" autoComplete="name" required maxLength={80} value={form.contactName} onChange={(e) => set({ contactName: e.target.value })} />
          <Field label="Mobile number" type="tel" inputMode="tel" autoComplete="tel" required maxLength={30} value={form.contactPhone} onChange={(e) => set({ contactPhone: e.target.value })} />
        </fieldset>
        <Field label="Need anything? (optional)" hint="Volunteers can read this, so leave out phone numbers and private details.">
          {(id) => <Textarea id={id} aria-describedby={`${id}-hint`} maxLength={500} value={form.needs} onChange={(e) => set({ needs: e.target.value })} />}
        </Field>
        <TrapField value={form.website} onChange={(website) => set({ website })} />
        <Notice>{error}</Notice>
        <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? "Checking in…" : "Check in"}</Button>
        <p className="mt-3 text-muted-foreground">Adults’ details only, please.</p>
      </form>
    </Page>
  );
}
