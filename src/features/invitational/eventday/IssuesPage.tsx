import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../../../convex/_generated/api";
import { dayAndClock } from "../shared/time";
import { Empty, Field, Loading, Notice, Page, Row, Rows, Section, Status } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { Toggle } from "./parts";

type Issue = FunctionReturnType<typeof api.invIssues.list>["open"][number];
const PLACES = ["Field", "Pits", "Queue", "Check-in", "Stands"];

export default function IssuesPage() {
  const issues = useQuery(api.invIssues.list, {});
  const event = useQuery(api.invEvent.publicInfo, {});
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const timeZone = event?.timeZone ?? "America/Los_Angeles";
  return (
    <Page
      title="Issues"
      actions={!reporting && <Button size="lg" onClick={() => { setReported(false); setReporting(true); }}>Report an issue</Button>}
    >
      {reporting && <ReportForm onClose={(sent) => { setReporting(false); setReported(sent); }} />}
      {reported && <Notice kind="ok">Reported. Everyone on staff can see it.</Notice>}
      {issues === undefined || event === undefined ? <Loading /> : (
        <>
          <Section title="Not fixed yet">
            {issues.open.length === 0 && <Empty>No open issues. Tap Report an issue if you see a problem.</Empty>}
            <Rows>{issues.open.map((i) => <IssueRow key={i.id} issue={i} timeZone={timeZone} />)}</Rows>
          </Section>
          <Section title="Fixed">
            {issues.fixed.length === 0 && <Empty>Nothing fixed yet. Issues move here when someone taps Fixed.</Empty>}
            <Rows>{issues.fixed.map((i) => <IssueRow key={i.id} issue={i} timeZone={timeZone} />)}</Rows>
          </Section>
        </>
      )}
    </Page>
  );
}

function ReportForm({ onClose }: { onClose: (sent: boolean) => void }) {
  const report = useMutation(api.invIssues.report);
  const { act, busy, error } = useAct();
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [place, setPlace] = useState("");
  const [urgent, setUrgent] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (await act(() => report({ title, details, place, urgent }))) onClose(true);
  };
  return (
    <Section title="Report an issue">
      <form className="max-w-xl pt-3" onSubmit={(e) => void send(e)}>
        <Field label="What's wrong?" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required autoFocus autoComplete="off" />
        <div className="mb-4"><Toggle on={urgent} onChange={setUrgent}>Urgent</Toggle></div>
        <div role="group" aria-label="Quick places" className="mb-2 flex flex-wrap gap-2">
          {PLACES.map((p) => <Toggle key={p} on={place === p} onChange={(on) => setPlace(on ? p : "")}>{p}</Toggle>)}
        </div>
        <Field label="Where? (optional)" value={place} onChange={(e) => setPlace(e.target.value)} maxLength={80} autoComplete="off" />
        <Field label="Details (optional)">{(id) => <Textarea id={id} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} rows={2} />}</Field>
        <Notice>{error}</Notice>
        <div className="flex gap-2">
          <Button type="submit" size="lg" disabled={busy}>{busy ? "Reporting…" : "Report issue"}</Button>
          <Button type="button" size="lg" variant="ghost" onClick={() => onClose(false)}>Cancel</Button>
        </div>
      </form>
    </Section>
  );
}

function IssueRow({ issue: i, timeZone }: { issue: Issue; timeZone: string }) {
  const take = useMutation(api.invIssues.take);
  const fix = useMutation(api.invIssues.fix);
  const reopen = useMutation(api.invIssues.reopen);
  const { act, busy, error } = useAct();
  const [open, setOpen] = useState(false);
  const issueId = i.id;
  const name = <span className="sr-only">: {i.title}</span>;
  const status = i.status === "open" ? "Open" : i.status === "fixed" ? "Fixed" : i.isMine ? "You're on it" : `Someone's on it: ${i.owner ?? "someone"}`;
  return (
    <Row attention={i.urgent && i.status === "open"}>
      <div className="min-w-0 flex-1 basis-64">
        <p>{i.urgent && i.status !== "fixed" && <span className="font-semibold text-attention">Urgent. </span>}{i.title}</p>
        <p className="text-sm text-muted-foreground"><Status attention={i.urgent && i.status === "open"}>{status}</Status>{i.place && ` · ${i.place}`} · {dayAndClock(i.status === "fixed" ? i.updatedAt : i.createdAt, timeZone)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {i.status === "open" && <Button variant="outline" disabled={busy} onClick={() => void act(() => take({ issueId }))}>I'm on it{name}</Button>}
        {i.status === "working" && !i.isMine && <Button variant="ghost" disabled={busy} onClick={() => void act(() => take({ issueId, takeOver: true }))}>Take over{name}</Button>}
        {i.status === "working" && i.isMine && <Button variant="ghost" disabled={busy} onClick={() => void act(() => reopen({ issueId }))}>Put it back{name}</Button>}
        {i.status !== "fixed" && <Button variant="outline" disabled={busy} onClick={() => void act(() => fix({ issueId }))}>Fixed{name}</Button>}
        {i.status === "fixed" && <Button variant="ghost" disabled={busy} onClick={() => void act(() => reopen({ issueId }))}>Reopen{name}</Button>}
        <Button variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Less" : "More"}{name}</Button>
      </div>
      {error && <div className="w-full"><Notice>{error}</Notice></div>}
      {open && (
        <div className="w-full">
          {i.details && <p className="mb-2 whitespace-pre-wrap">{i.details}</p>}
          <History issueId={issueId} timeZone={timeZone} />
        </div>
      )}
    </Row>
  );
}

function History({ issueId, timeZone }: { issueId: Issue["id"]; timeZone: string }) {
  const events = useQuery(api.invIssues.history, { issueId });
  if (events === undefined) return <Loading />;
  return <ul className="text-sm text-muted-foreground">{events.map((e, n) => <li key={n}>{dayAndClock(e.at, timeZone)} · {e.by} · {e.change}</li>)}</ul>;
}
