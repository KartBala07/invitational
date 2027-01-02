import { useConvex, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../../../convex/_generated/api";
import { MAX_IMPORT_CHARS, matchName } from "../../../../convex/invLib/matches";
import { Confirm, Empty, Field, Loading, Notice, Page, Row, Rows, Section, Status } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { MatchForm, type MatchValues } from "./MatchForm";

type Preview = FunctionReturnType<typeof api.invMatches.preview>;
type Problems = Pick<Preview, "problems" | "more">;
type List = FunctionReturnType<typeof api.invMatches.list>;
type Match = List["matches"][number];

const STATUS: Record<Match["status"], string> = {
  onField: "On the field", queuing: "Queuing", played: "Played", skipped: "Skipped", later: "Not called yet",
};
const count = (n: number) => `${n} ${n === 1 ? "match" : "matches"}`;

export default function MatchesPage() {
  const list = useQuery(api.invMatches.list, {});
  if (!list) return <Loading />;
  return (
    <Page title="Matches" note="Add the day's match list here. The queue and the TV follow it.">
      <ImportSection replacing={list.matches.length > 0} />
      <ListSection list={list} />
    </Page>
  );
}

function ImportSection({ replacing }: { replacing: boolean }) {
  const convex = useConvex();
  const save = useMutation(api.invMatches.save);
  const { act, busy, error, setError } = useAct();
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  // What was checked must be what gets saved, so any change to the text needs a new check.
  function change(value: string) {
    setText(value);
    setPreview(null);
    setSaved(null);
    setError(null);
  }
  async function readFile(file: File) {
    if (file.size > MAX_IMPORT_CHARS * 4) {
      setError("That file is too big for a match list. Choose a CSV or text file with only the matches.");
      return;
    }
    const content = await act(() => file.text());
    if (content !== undefined) change(content);
  }
  async function check() {
    setSaved(null);
    const result = await act(() => convex.query(api.invMatches.preview, { text }));
    if (result) setPreview(result);
  }
  async function store(startOver: boolean) {
    const result = await act(() => save({ text, startOver }));
    if (!result) return;
    if (result.status === "started") setConfirming(true);
    else if (result.status === "problems") setPreview({ matches: [], idle: [], ...result });
    else {
      change("");
      setSaved(`${count(result.count)} saved.`);
    }
  }

  return (
    <Section title={replacing ? "Replace the match list" : "Add the match list"}>
      <div className="pt-3">
        <Field label="Paste the matches">
          {(id) => (
            <>
              <Textarea
                id={id} aria-describedby={`${id}-how`} className="max-h-72 min-h-36 font-mono text-base" spellCheck={false} autoCapitalize="off"
                placeholder={"1, 9981, 9982, 9983, 9984, 9985, 9986"} value={text} readOnly={busy} onChange={(e) => change(e.target.value)}
              />
              <p id={`${id}-how`} className="mt-1 text-sm text-muted-foreground">
                One match on each line: the match number, three red places, then three blue. Leave a cell blank, or put a dash, where no team plays. Copying straight from a spreadsheet works, and a heading row like Match, Red 1, Blue 3 can name the columns.
              </p>
            </>
          )}
        </Field>
        <Field label="Or choose a file">
          {(id) => (
            <Input
              id={id} type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" disabled={busy} className="h-auto min-h-11 py-2"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = ""; // So choosing the same file again after fixing it works.
                if (file) void readFile(file);
              }}
            />
          )}
        </Field>
        <Notice>{error}</Notice>
        <Notice kind="ok">{saved}</Notice>
        {!preview && <Button disabled={busy || text.trim() === ""} onClick={() => void check()}>{busy ? "Checking…" : "Check the list"}</Button>}
        {preview && preview.problems.length > 0 && <ProblemList {...preview} />}
        {preview && preview.problems.length === 0 && (
          <div>
            <p role="status" className="font-medium">{count(preview.matches.length)}, no problems found.</p>
            {preview.idle.length > 0 && <p className="mt-1 wrap-anywhere">These accepted teams have no match: {preview.idle.join(", ")}.</p>}
            <Rows className="my-3 max-h-80 overflow-y-auto border-y" tabIndex={0} aria-label="Matches to save">
              {preview.matches.map((m) => <Row key={m.label}><Teams match={m} /></Row>)}
            </Rows>
            <Button disabled={busy} onClick={() => void store(false)}>{busy ? "Saving…" : `Save ${count(preview.matches.length)}`}</Button>
          </div>
        )}
      </div>
      <Confirm
        open={confirming} title="Replace the list and start over?" action="Replace and start over"
        body="Queuing has already started. This clears the queue, who is here, and Undo. The queue goes back to the first match."
        onConfirm={() => void store(true)} onClose={() => setConfirming(false)}
      />
    </Section>
  );
}

function ProblemList({ problems, more }: Problems) {
  return (
    <div role="alert">
      <p className="font-medium">Fix {problems.length + more === 1 ? "this" : "these"} in the box above, then check again.</p>
      <Rows className="my-3 border-y">
        {problems.map((p, i) => (
          <Row key={i}>{p.line !== null && <span className="w-16 shrink-0 font-medium tabular-nums">Line {p.line}</span>}<span className="min-w-0 flex-1">{p.message}</span></Row>
        ))}
        {more > 0 && <Row>And {more} more.</Row>}
      </Rows>
    </div>
  );
}

/** A dash holds an empty place, so it's clear who is Red 1 and who is Red 3. */
const Side = ({ places }: { places: MatchValues["red"] }) => places.map((n, i) => <span key={i}>{n ?? <><span aria-hidden="true">–</span><span className="sr-only">empty</span></>} </span>);
const Teams = ({ match }: { match: MatchValues }) => (
  <div className="flex min-w-0 grow basis-72 flex-wrap gap-x-5 gap-y-0.5 tabular-nums">
    <span className="w-full font-medium sm:w-24">{matchName(match.label)}</span>
    <span><span className="text-alliance-red">Red</span> <Side places={match.red} /></span>
    <span><span className="text-alliance-blue">Blue</span> <Side places={match.blue} /></span>
  </div>
);

function ListSection({ list: { matches, firstOpen } }: { list: List }) {
  const add = useMutation(api.invMatches.add);
  const edit = useMutation(api.invMatches.edit);
  const remove = useMutation(api.invMatches.remove);
  const { act, busy, error } = useAct();
  const [open, setOpen] = useState<Match["id"] | "new" | null>(null);
  const [place, setPlace] = useState("");
  const [deleting, setDeleting] = useState<Match | null>(null);
  const close = () => setOpen(null);

  return (
    <Section title="Match list" actions={open !== "new" && <Button variant="outline" onClick={() => { setPlace(""); setOpen("new"); }}>Add a match</Button>}>
      <Notice>{error}</Notice>
      {open === "new" && (
        <MatchForm
          action="Add match" onClose={close}
          onSave={(values) => {
            // Hold on to the match, not its number: places can move while this form is open.
            const before = matches.find((m) => m.id === place);
            return add({ ...values, ...(before ? { place: before.order } : {}) });
          }}
        >
          <Field label="When it plays">
            {(id) => (
              <NativeSelect id={id} value={place} onChange={(e) => setPlace(e.target.value)}>
                <NativeSelectOption value="">At the end</NativeSelectOption>
                {matches.filter((m) => m.order >= firstOpen).map((m) => <NativeSelectOption key={m.id} value={m.id}>Before {matchName(m.label)}</NativeSelectOption>)}
              </NativeSelect>
            )}
          </Field>
        </MatchForm>
      )}
      {matches.length === 0 && open !== "new" && <Empty>There are no matches yet. Paste the list above, or add one match at a time.</Empty>}
      <Rows>
        {matches.map((m) => (
          <Row key={m.id}>
            {open === m.id ? (
              <MatchForm start={m} action="Save match" onClose={close} onSave={(_, changes) => edit({ id: m.id, ...changes })} />
            ) : (
              <>
                <Teams match={m} />
                <Status>{STATUS[m.status]}</Status>
                <div className="flex gap-2">
                  {m.canEdit && <Button variant="outline" aria-label={`Edit ${matchName(m.label)}`} onClick={() => setOpen(m.id)}>Edit</Button>}
                  {m.canDelete && <Button variant="ghost" disabled={busy} aria-label={`Delete ${matchName(m.label)}`} onClick={() => setDeleting(m)}>Delete</Button>}
                </div>
              </>
            )}
          </Row>
        ))}
      </Rows>
      <Confirm
        open={deleting !== null} title={`Delete ${deleting ? matchName(deleting.label) : "match"}?`} action="Delete match"
        body="Later matches move up one place." onClose={() => setDeleting(null)}
        onConfirm={() => { if (deleting) void act(() => remove({ id: deleting.id })); }}
      />
    </Section>
  );
}
