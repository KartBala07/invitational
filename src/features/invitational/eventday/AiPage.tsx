import { useAction, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../../../convex/_generated/api";
import { Empty, Field, Loading, Notice, Page, Row, Rows, Section } from "../shared/ui";
import { useAct } from "../shared/useAct";

type Ranked = Extract<FunctionReturnType<typeof api.invAi.rankFixes>, { ok: true }>["ranked"];

export default function AiPage() {
  const available = useQuery(api.invAi.available, {});
  if (available === undefined) return <Loading />;
  return (
    <Page title="AI help" note="Read everything before you use it. AI can be wrong.">
      {available ? <><Fixes /><Draft /><Summary /></> : <Empty>AI help is off. The rest of the app doesn't need it.</Empty>}
    </Page>
  );
}

function Fixes() {
  const rank = useAction(api.invAi.rankFixes);
  const { act, busy, error, setError } = useAct();
  const [ranked, setRanked] = useState<Ranked | null>(null);
  async function run() {
    const reply = await act(() => rank({}));
    if (reply?.ok) setRanked(reply.ranked); else if (reply) { setRanked(null); setError(reply.message); }
  }
  return (
    <Section title="Catch up with the schedule">
      <p className="mb-3">Puts the fixes on the Schedule page in order, best first. It changes nothing.</p>
      <Button variant="outline" disabled={busy} onClick={() => void run()}>{busy ? "Thinking…" : "Suggest an order"}</Button>
      <Notice>{error}</Notice>
      {ranked && (
        <>
          <Rows className="mt-3">
            {ranked.map(({ fix, why }) => (
              <Row key={`${fix.title}-${fix.fromMin}-${fix.toMin}`}>
                <div><p className="font-medium">{`Shorten ${fix.title} from ${fix.fromMin} to ${fix.toMin} minutes`}</p><p className="text-sm text-muted-foreground">{why}</p></div>
              </Row>
            ))}
          </Rows>
          <Link className="mt-3 inline-flex min-h-11 items-center underline" to="/app/schedule">Open the schedule to apply one</Link>
        </>
      )}
    </Section>
  );
}

function Draft() {
  const draft = useAction(api.invAi.draftEmail);
  const [about, setAbout] = useState("");
  return (
    <Section title="Draft an email">
      <Field label="What is it about?" hint="Leave out names, phone numbers and email addresses. The app sends no email: you copy the draft.">
        {(id) => <Textarea id={id} aria-describedby={`${id}-hint`} maxLength={1000} value={about} onChange={(e) => setAbout(e.target.value)} />}
      </Field>
      <Writer action="Write a draft" disabled={!about.trim()} run={() => draft({ request: about })} />
    </Section>
  );
}

function Summary() {
  const summarize = useAction(api.invAi.summarizeDay);
  return (
    <Section title="Summarize the day">
      <p className="mb-3">Uses counts only: matches, teams, issues and shifts.</p>
      <Writer action="Write a summary" run={() => summarize({})} />
    </Section>
  );
}

function Writer({ action, run, disabled = false }: { action: string; run: () => Promise<FunctionReturnType<typeof api.invAi.summarizeDay>>; disabled?: boolean }) {
  const { act, busy, error, setError } = useAct();
  const [text, setText] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  async function write() {
    setCopied(false);
    const reply = await act(run);
    if (reply?.ok) setText(reply.text); else if (reply) setError(reply.message);
  }
  async function copy(words: string) {
    try { await navigator.clipboard.writeText(words); setCopied(true); } catch { setError("Couldn't copy. Select the text instead."); }
  }
  return (
    <>
      <Button variant="outline" disabled={busy || disabled} onClick={() => void write()}>{busy ? "Writing…" : action}</Button>
      <Notice>{error}</Notice>
      {text && (
        <div className="mt-3">
          <p className="border-l-2 pl-3 whitespace-pre-wrap wrap-anywhere">{text}</p>
          <Button variant="ghost" className="mt-2 px-0" onClick={() => void copy(text)}>{copied ? "Copied" : "Copy"}</Button>
        </div>
      )}
    </>
  );
}
