import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "../../../../convex/_generated/api";
import { clock } from "../shared/time";
import { Confirm, Empty, Loading, Notice, Row, Rows, Section, Status } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { CheckInButton } from "./CheckInButton";
import { overLimit } from "./words";

type CheckIn = FunctionReturnType<typeof api.invCheckIn.waiting>[number];

function ContactLine({ id }: { id: CheckIn["id"] }) {
  const contact = useQuery(api.invCheckIn.checkInContact, { checkInId: id });
  if (contact === undefined) return <p role="status">Loading…</p>;
  if (contact === null) return <p>No contact was saved.</p>;
  if (!contact.readable) return <p>This contact can’t be read. Ask the team again.</p>;
  return <p>{contact.name}, <a className="inline-flex min-h-11 items-center underline" href={`tel:${contact.phone ?? ""}`}>{contact.phone}</a></p>;
}

function CheckInRow({ row, organizer, timeZone, look }: { row: CheckIn; organizer: boolean; timeZone: string; look?: boolean }) {
  const confirm = useMutation(api.invCheckIn.confirm);
  const dismiss = useMutation(api.invCheckIn.dismiss);
  const attach = useMutation(api.invCheckIn.attachToTeam);
  const event = useQuery(api.invEvent.publicInfo, {});
  const { act, busy, error } = useAct();
  const [showContact, setShowContact] = useState(false);
  const [asking, setAsking] = useState(false);
  const [right, setRight] = useState("");
  const accepted = row.teamStatus === "accepted";
  const why = row.teamStatus === null ? "Not on the team list" : accepted ? "On the team list now" : `On the list as ${row.teamStatus}`;
  const match = (e: FormEvent) => { e.preventDefault(); void act(() => attach({ checkInId: row.id, teamNumber: Number(right || row.teamNumber) })); };
  return (
    <Row attention>
      <div className="min-w-0 flex-1 basis-60">
        <p className="font-medium">Team {row.teamNumber}{row.teamName && ` · ${row.teamName}`}</p>
        <p>{row.headcount} people · sent {clock(row.submittedAt, timeZone)}</p>
        {organizer && overLimit(row.headcount, event?.mostPeople) && <p><Status attention>{overLimit(row.headcount, event?.mostPeople)}</Status></p>}
        {look && <Status attention>{why}</Status>}
        {row.needs && <p className="whitespace-pre-line">Needs: {row.needs}</p>}
        {showContact && <ContactLine id={row.id} />}
        <Notice>{error}</Notice>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!look && <CheckInButton number={row.teamNumber} pit={row.pit} send={(pit) => confirm({ checkInId: row.id, ...pit })}>Confirm they’re here</CheckInButton>}
        {look && organizer && (
          <form className="flex items-center gap-2" onSubmit={match}>
            <Input aria-label={`Right team number for the check-in sent as ${row.teamNumber}`} className="w-28" inputMode="numeric" maxLength={5} placeholder={accepted ? String(row.teamNumber) : "Right team"} value={right} onChange={(e) => setRight(e.target.value)} />
            <Button type="submit" variant="outline" disabled={busy || (!right && !accepted)}>Match to team</Button>
          </form>
        )}
        {organizer && <Button variant="ghost" aria-expanded={showContact} onClick={() => setShowContact(!showContact)}>{showContact ? "Hide contact" : "Show contact"}</Button>}
        {organizer && <Button variant="ghost" disabled={busy} onClick={() => setAsking(true)}>Dismiss</Button>}
      </div>
      <Confirm
        open={asking} title={`Dismiss the check-in for Team ${row.teamNumber}?`} action="Dismiss it" onClose={() => setAsking(false)}
        onConfirm={() => void act(() => dismiss({ checkInId: row.id }))} body="Its details are deleted. The team can check in again."
      />
    </Row>
  );
}

export function CheckInLists({ organizer, timeZone }: { organizer: boolean; timeZone: string }) {
  const waiting = useQuery(api.invCheckIn.waiting, {});
  const look = useQuery(api.invCheckIn.needsLook, {});
  if (!waiting || !look) return <Loading />;
  return (
    <>
      <Section title={`Checked in by phone${waiting.length ? ` (${waiting.length})` : ""}`}>
        {waiting.length === 0
          ? <Empty>Nobody is waiting. Teams show up here when they scan the QR code. Confirm each one when you meet them.</Empty>
          : <Rows>{waiting.map((row) => <CheckInRow key={row.id} row={row} organizer={organizer} timeZone={timeZone} />)}</Rows>}
      </Section>
      {look.length > 0 && (
        <Section title={`Needs a look (${look.length})`}>
          <p className="py-2 text-muted-foreground">
            These numbers aren’t accepted teams. {organizer ? "Match each one to the right team, or dismiss it." : "Ask an organizer to sort them out."}
          </p>
          <Rows>{look.map((row) => <CheckInRow key={row.id} row={row} organizer={organizer} timeZone={timeZone} look />)}</Rows>
        </Section>
      )}
    </>
  );
}
