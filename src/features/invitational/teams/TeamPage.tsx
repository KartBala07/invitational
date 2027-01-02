import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../../../convex/_generated/api";
import { matchName } from "../../../../convex/invLib/matches";
import { dayAndClock } from "../shared/time";
import { Confirm, Empty, Field, Loading, Notice, Page, Row, Rows, Section, Status } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { isOrganizer, useMe } from "../shared/useMe";
import { TeamLinkSection } from "./TeamLinkSection";
import { CheckInButton } from "./CheckInButton";
import { STATUS_WORD, overLimit, people, presence, type TeamStatus } from "./words";

type Team = NonNullable<FunctionReturnType<typeof api.invTeams.get>>;
type Contact = Team["contacts"][number];
const DEFAULT_ZONE = "America/Los_Angeles";
const Back = () => <p><Link to="/app/teams" className="inline-flex min-h-11 items-center underline">All teams</Link></p>;
const Missing = () => <Page title="Team not found">That number isn’t on the list. <Back /></Page>;

const STATUS_BUTTONS: [TeamStatus, string][] = [["accepted", "Accept"], ["waitlisted", "Waitlist"], ["withdrawn", "Withdraw"], ["requested", "Move back to Requested"]];

function StatusSection({ team }: { team: Team }) {
  const setStatus = useMutation(api.invTeams.setStatus);
  const { act, busy, error } = useAct();
  const [warning, setWarning] = useState<{ status: TeamStatus; matches: string[] } | null>(null);
  const change = async (status: TeamStatus, evenIfInMatches: boolean) => {
    const answer = await act(() => setStatus({ teamId: team.id, status, evenIfInMatches }));
    if (answer?.status === "inMatches") setWarning({ status, matches: answer.matches });
  };
  return (
    <Section title="Status">
      <p className="py-3"><Status attention={team.status === "requested"}>{STATUS_WORD[team.status]}</Status></p>
      <div className="flex flex-wrap gap-2">
        {STATUS_BUTTONS.filter(([s]) => s !== team.status).map(([s, label]) => (
          <Button key={s} variant={s === "accepted" ? "default" : "outline"} disabled={busy} onClick={() => void change(s, false)}>{label}</Button>
        ))}
      </div>
      <Notice>{error}</Notice>
      <Confirm
        open={warning !== null} title={`Team ${team.number} still has matches to play`} action="Change it anyway" onClose={() => setWarning(null)}
        onConfirm={() => { if (warning) void change(warning.status, true); }}
        body={`It’s in match ${warning?.matches.join(", ") ?? ""}. Those matches keep the team until someone changes them on the Matches page.`}
      />
    </Section>
  );
}

function CheckInRow({ team, accepted, organizer, detail }: {
  team: { number: number; checkIn: Team["checkIn"]; checkedOut: boolean; pit: string | null }; accepted: boolean; organizer: boolean; detail?: string;
}) {
  const { number, checkIn, checkedOut } = team;
  const checkInAtDesk = useMutation(api.invCheckIn.checkInAtDesk);
  const undo = useMutation(api.invCheckIn.undoCheckIn);
  const checkOut = useMutation(api.invCheckIn.checkOut);
  const undoCheckOut = useMutation(api.invCheckIn.undoCheckOut);
  const { act, busy, error } = useAct();
  const [stillIn, setStillIn] = useState<string[]>([]);
  const leave = async () => { const answer = await act(() => checkOut({ teamNumber: number })); if (answer) setStillIn(answer.stillIn); };
  const [asking, setAsking] = useState(false);
  return (
    <Row attention={checkIn === "phone"}>
      <div className="min-w-0 flex-1 basis-52"><p>{presence(team)}</p>{detail && <p className="text-muted-foreground">{detail}</p>}<Notice>{error}</Notice>
        {checkedOut && stillIn.length > 0 && <Notice>{`Still in ${stillIn.map(matchName).join(", ")}. ${organizer ? "Change it on the Matches page, or on the Queue page once it's queuing." : "Tell an organizer, or change it on the Queue page once it's queuing."}`}</Notice>}
      </div>
      {checkIn !== "confirmed" && accepted && (
        <CheckInButton number={number} pit={team.pit} send={(pit) => checkInAtDesk({ teamNumber: number, ...pit })}>{checkIn === "phone" ? "Confirm they’re here" : "Check in"}</CheckInButton>
      )}
      {checkIn === "confirmed" && !checkedOut && <Button variant="outline" disabled={busy} onClick={() => void leave()}>Check out</Button>}
      {checkedOut && <Button variant="outline" disabled={busy} onClick={() => void act(() => undoCheckOut({ teamNumber: number }))}>Undo check-out</Button>}
      {checkIn !== "none" && organizer && <Button variant="ghost" disabled={busy} onClick={() => setAsking(true)}>Undo check-in</Button>}
      <Confirm
        open={asking} title={`Undo check-in for Team ${number}?`} body="The team will show as not here, and can check in again." action="Undo check-in"
        onClose={() => setAsking(false)} onConfirm={() => void act(() => undo({ teamNumber: number }))}
      />
    </Row>
  );
}

function Checklist({ team, timeZone }: { team: Team; timeZone: string }) {
  const setChecklist = useMutation(api.invTeams.setChecklist);
  const { act, busy, error } = useAct();
  const [pit, setPit] = useState<string | null>(null);
  const savePit = async (e: FormEvent) => {
    e.preventDefault();
    if (pit !== null && (await act(() => setChecklist({ teamId: team.id, pit }))) !== undefined) setPit(null);
  };
  const box = (label: string, checked: boolean, change: { feeReceived: boolean } | { formsReceived: boolean }) => (
    <Row className="py-0">
      <label className="flex min-h-14 flex-1 items-center gap-3">
        <Checkbox checked={checked} disabled={busy} onCheckedChange={() => void act(() => setChecklist({ teamId: team.id, ...change }))} />{label}
      </label>
    </Row>
  );
  return (
    <Section title="Checklist">
      <Rows>
        {team.teamsPayFee && box("Fee received", team.feeReceived, { feeReceived: !team.feeReceived })}
        {box("Forms received", team.formsReceived, { formsReceived: !team.formsReceived })}
        <Row>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => void savePit(e)}>
            <div className="-mb-4 w-40"><Field label="Pit" autoComplete="off" maxLength={20} value={pit ?? team.pit} onChange={(e) => setPit(e.target.value)} /></div>
            <Button type="submit" variant="outline" disabled={busy || pit === null || pit === team.pit}>Save pit</Button>
          </form>
        </Row>
        <CheckInRow team={team} accepted={team.status === "accepted"} organizer detail={team.checkedInAt === null ? undefined : `Since ${dayAndClock(team.checkedInAt, timeZone)}`} />
      </Rows>
      <Notice>{error}</Notice>
    </Section>
  );
}

function Details({ team }: { team: Team }) {
  const edit = useMutation(api.invTeams.edit);
  const { act, busy, error } = useAct();
  // Only boxes someone typed in. The rest follow what's saved, and only these are sent.
  const [typed, setTyped] = useState<{ name?: string; headcount?: string; needs?: string; notes?: string }>({});
  const [saved, setSaved] = useState(false);
  const set = (change: typeof typed) => { setSaved(false); setTyped((now) => ({ ...now, ...change })); };
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const { headcount, ...rest } = typed;
    const people = headcount === undefined ? {} : { headcount: headcount.trim() === "" ? null : Number(headcount) };
    if ((await act(() => edit({ teamId: team.id, ...rest, ...people }))) === undefined) return;
    setTyped({});
    setSaved(true);
  };
  const event = useQuery(api.invEvent.publicInfo, {});
  const over = overLimit(team.headcount, event?.mostPeople);
  return (
    <Section title="Details">
      {over && <p className="pt-3"><Status attention>{people(team.headcount ?? 0)}. {over}.</Status></p>}
      <form className="max-w-md pt-4" onSubmit={(e) => void send(e)}>
        <Field label="Team name" autoComplete="off" required maxLength={80} disabled={busy} value={typed.name ?? team.name} onChange={(e) => set({ name: e.target.value })} />
        <Field label="Number of people" inputMode="numeric" autoComplete="off" maxLength={3} disabled={busy} value={typed.headcount ?? String(team.headcount ?? "")} onChange={(e) => set({ headcount: e.target.value })} />
        <Field label="Needs">{(id) => <Textarea id={id} maxLength={500} disabled={busy} value={typed.needs ?? team.needs} onChange={(e) => set({ needs: e.target.value })} />}</Field>
        <Field label="Notes (only organizers see these)">{(id) => <Textarea id={id} maxLength={2000} disabled={busy} value={typed.notes ?? team.notes} onChange={(e) => set({ notes: e.target.value })} />}</Field>
        <Notice>{error}</Notice>
        {saved && <Notice kind="ok">Saved.</Notice>}
        <Button type="submit" disabled={busy || Object.keys(typed).length === 0}>{busy ? "Saving…" : "Save details"}</Button>
      </form>
    </Section>
  );
}

function ContactForm({ team, main, onClose }: { team: Team; main: Contact | undefined; onClose: () => void }) {
  const setContact = useMutation(api.invTeams.setContact);
  const { act, busy, error } = useAct();
  // Only boxes someone typed in. The rest follow what's saved, and only these are sent.
  const [typed, setTyped] = useState<{ contactName?: string; contactEmail?: string; contactPhone?: string }>({});
  const form = { contactName: main?.name ?? "", contactEmail: main?.email ?? "", contactPhone: main?.phone ?? "", ...typed };
  const set = (change: typeof typed) => setTyped((now) => ({ ...now, ...change }));
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if ((await act(() => setContact({ teamId: team.id, ...typed }))) !== undefined) onClose();
  };
  return (
    <form className="max-w-md pt-4" onSubmit={(e) => void send(e)}>
      <Field label="Adult’s name" autoComplete="off" required maxLength={80} value={form.contactName} onChange={(e) => set({ contactName: e.target.value })} />
      <Field label="Email" type="email" autoComplete="off" maxLength={254} value={form.contactEmail} onChange={(e) => set({ contactEmail: e.target.value })} />
      <Field label="Phone" type="tel" inputMode="tel" autoComplete="off" maxLength={30} value={form.contactPhone} onChange={(e) => set({ contactPhone: e.target.value })} />
      <Notice>{error}</Notice>
      <div className="flex gap-2"><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save contact"}</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
    </form>
  );
}

function Contacts({ team }: { team: Team }) {
  const remove = useMutation(api.invTeams.deleteContact);
  const { act, busy, error } = useAct();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState<Contact | null>(null);
  const main = team.contacts[0];
  return (
    <Section title="Contacts" actions={!editing && <Button variant="ghost" onClick={() => setEditing(true)}>{main ? "Change contact" : "Add a contact"}</Button>}>
      {editing && <ContactForm team={team} main={main} onClose={() => setEditing(false)} />}
      {!main && !editing && <Empty>No contact yet. Add one, or send the team its private link.</Empty>}
      <Rows>
        {team.contacts.map((c, i) => (
          <Row key={c.id}>
            <div className="min-w-0 flex-1 basis-60">
              {c.readable ? (
                <>
                  <p className="font-medium">{c.name}</p>
                  {c.email && <p><a className="inline-flex min-h-11 items-center underline" href={`mailto:${encodeURIComponent(c.email)}`}>{c.email}</a></p>}
                  {c.phone && <p><a className="inline-flex min-h-11 items-center underline" href={`tel:${c.phone}`}>{c.phone}</a></p>}
                </>
              ) : <p>This contact can’t be read, because the key that protected it is gone.</p>}
              <p className="text-sm text-muted-foreground">{i === 0 ? "Main contact" : "Also"}{c.fromCheckIn && " · in charge on the day, from check-in"}</p>
            </div>
            <Button variant="ghost" disabled={busy} onClick={() => setDeleting(c)}>Delete</Button>
          </Row>
        ))}
      </Rows>
      <Notice>{error}</Notice>
      <Confirm
        open={deleting !== null} title="Delete this contact?" body="This can’t be undone." action="Delete contact" onClose={() => setDeleting(null)}
        onConfirm={() => { if (deleting) void act(() => remove({ contactId: deleting.id })); }}
      />
    </Section>
  );
}

function OrganizerTeam({ number, timeZone }: { number: number; timeZone: string }) {
  const team = useQuery(api.invTeams.get, { number });
  if (team === undefined) return <Loading />;
  if (team === null) return <Missing />;
  return (
    <Page title={`Team ${team.number}`} note={`${team.name}. On the list since ${dayAndClock(team.requestedAt, timeZone)}.`} actions={<Back />}>
      <StatusSection team={team} />
      <Checklist team={team} timeZone={timeZone} />
      <Contacts team={team} />
      <Details team={team} />
      <TeamLinkSection teamId={team.id} timeZone={timeZone} />
    </Page>
  );
}

function StaffTeam({ number }: { number: number }) {
  const teams = useQuery(api.invTeams.staffList, {});
  if (teams === undefined) return <Loading />;
  const team = teams.find((t) => t.number === number);
  if (!team) return <Missing />;
  return (
    <Page title={`Team ${team.number}`} note={team.name} actions={<Back />}>
      <Rows className="border-y">
        <CheckInRow team={team} accepted organizer={false} />
        <Row>{team.pit ? `Pit ${team.pit}` : "No pit yet"}</Row>
        <Row>{team.headcount === null ? "We don’t know how many people are coming" : people(team.headcount)}</Row>
      </Rows>
    </Page>
  );
}

export default function TeamPage() {
  const me = useMe();
  const event = useQuery(api.invEvent.publicInfo, {});
  const number = Number(useParams().number);
  if (me === undefined || event === undefined) return <Loading />;
  if (!Number.isInteger(number)) return <Missing />;
  // A fresh page for each team, so nothing typed for one can be saved to another.
  return isOrganizer(me) ? <OrganizerTeam key={number} number={number} timeZone={event?.timeZone ?? DEFAULT_ZONE} /> : <StaffTeam key={number} number={number} />;
}
