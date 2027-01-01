import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { dayAndClock } from "../shared/time";
import { Confirm, Empty, Field, Loading, Notice, Page, Row, Rows, Section, Status } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { siteUrl } from "../shared/siteUrl";

type Tv = FunctionReturnType<typeof api.invTv.list>[number];
const MINUTE = 60_000;

/** A TV reports in about once a minute, so anything newer than two and a half minutes is on. */
function seen(tv: Tv, now: number, timeZone: string): { text: string; attention: boolean } {
  if (tv.expiresAt <= now) return { text: "Its time ran out. Pair it again.", attention: true };
  if (tv.lastSeenAt === null) {
    return now - tv.approvedAt < 2.5 * MINUTE ? { text: "Connecting…", attention: false } : { text: "Never connected. Unpair it and try again.", attention: true };
  }
  const minutes = Math.floor((now - tv.lastSeenAt) / MINUTE);
  if (minutes < 2.5) return { text: "On now", attention: false };
  if (minutes < 60) return { text: `Last seen ${minutes} minutes ago`, attention: true };
  return { text: `Last seen ${dayAndClock(tv.lastSeenAt, timeZone)}`, attention: true };
}

export default function TvsPage() {
  const tvs = useQuery(api.invTv.list, {});
  const event = useQuery(api.invEvent.publicInfo, {});
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const address = siteUrl("tv");

  return (
    <Page title="TVs" note="A paired TV shows the queue board and nothing else.">
      <Section title="Pair a TV"><PairForm address={address} /></Section>
      <Section title="Paired TVs">
        {tvs === undefined || event === undefined ? <Loading /> : tvs.length === 0 ? (
          <Empty>No TVs yet. Open {address} on a TV, then type its code above.</Empty>
        ) : (
          <Rows>{tvs.map((tv) => <TvRow key={tv.id} tv={tv} now={now} timeZone={event?.timeZone ?? "UTC"} />)}</Rows>
        )}
      </Section>
    </Page>
  );
}

function PairForm({ address }: { address: string }) {
  const approve = useMutation(api.invTv.approve);
  const { act, busy, error, setError } = useAct();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [done, setDone] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setDone("");
    const result = await act(() => approve({ code, name }));
    if (!result) return;
    if (!result.ok) return setError(result.message);
    setDone(`${name.trim()} is paired. The board shows on the TV in a few seconds.`);
    setCode("");
    setName("");
  };

  return (
    <form className="max-w-md py-4" onSubmit={(e) => void submit(e)}>
      <p className="mb-4">On the TV, open its web browser and go to <strong className="wrap-anywhere select-all">{address}</strong>. It shows a code. Type that code here.</p>
      <Field
        label="Code on the TV" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required maxLength={12}
        autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
      />
      <Field label="Name for this TV" hint="Like: Queuing room" value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} autoComplete="off" />
      <Notice>{error}</Notice>
      <Notice kind="ok">{done}</Notice>
      <Button type="submit" disabled={busy}>{busy ? "Pairing…" : "Pair this TV"}</Button>
    </form>
  );
}

function TvRow({ tv, now, timeZone }: { tv: Tv; now: number; timeZone: string }) {
  const rename = useMutation(api.invTv.rename);
  const unpair = useMutation(api.invTv.unpair);
  const { act, busy, error } = useAct();
  const [draft, setDraft] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const status = seen(tv, now, timeZone);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const saved = await act(() => rename({ id: tv.id, name: draft ?? "" }));
    if (saved !== undefined) setDraft(null);
  };

  return (
    <Row>
      {draft === null ? (
        <>
          <div className="min-w-0 flex-1 basis-48">
            <div className="font-medium">{tv.name}</div>
            <Status attention={status.attention}>{status.text}</Status>
            <div className="text-sm text-muted-foreground">Paired {dayAndClock(tv.approvedAt, timeZone)}</div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setDraft(tv.name)} aria-label={`Rename ${tv.name}`}>Rename</Button>
            <Button variant="outline" disabled={busy} onClick={() => setAsking(true)} aria-label={`Unpair ${tv.name}`}>{busy ? "Unpairing…" : "Unpair"}</Button>
          </div>
        </>
      ) : (
        <form className="w-full max-w-md" onSubmit={(e) => void save(e)}>
          <Field label="New name" value={draft} onChange={(e) => setDraft(e.target.value)} required maxLength={40} autoFocus autoComplete="off" />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save name"}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </form>
      )}
      {error && <div className="w-full"><Notice>{error}</Notice></div>}
      <Confirm
        open={asking} title={`Unpair ${tv.name}?`} body="It stops showing the board within a few seconds, and shows a new code instead."
        action="Unpair" onConfirm={() => void act(() => unpair({ id: tv.id }))} onClose={() => setAsking(false)}
      />
    </Row>
  );
}
