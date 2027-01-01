import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { inputToEnd, inputToMinutes, minutesToClock, minutesToInput } from "../shared/time";
import { Confirm, Empty, Field, Loading, Notice, Page, Row, Rows, Section, Status } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { Toggle } from "./parts";

type Shift = FunctionReturnType<typeof api.invVolunteers.list>["shifts"][number];

export default function VolunteersPage() {
  const data = useQuery(api.invVolunteers.list, {});
  const remove = useMutation(api.invVolunteers.remove);
  const { act, busy, error } = useAct();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Shift | null>(null);
  if (data === undefined) return <Loading />;
  const { shifts, canEdit } = data;
  const mine = shifts.filter((s) => s.isMine);
  return (
    <Page title="Volunteers" actions={canEdit && !adding && <Button variant="outline" onClick={() => setAdding(true)}>Add a shift</Button>}>
      {adding && <Section title="Add a shift"><ShiftForm onClose={() => setAdding(false)} /></Section>}
      <Notice>{error}</Notice>
      <Section title="Your shifts">
        {mine.length === 0 && <Empty>{canEdit ? "You have no shifts." : "You have no shifts yet. Ask an organizer if you expected one."}</Empty>}
        <Rows>{mine.map((s) => <Row key={s.id}><Summary shift={s} /></Row>)}</Rows>
      </Section>
      <Section title="All shifts">
        {shifts.length === 0 && <Empty>{canEdit ? "No shifts yet. Tap Add a shift to make the first one." : "No shifts yet. Organizers add them here."}</Empty>}
        <Rows>{shifts.map((s) => <ShiftRow key={s.id} shift={s} canEdit={canEdit} busy={busy} onRemove={() => setRemoving(s)} />)}</Rows>
      </Section>
      <Confirm
        open={removing !== null} title={`Delete the shift ${removing?.title ?? ""}?`} body="The people on it will no longer see it. This can't be undone." action="Delete shift"
        onClose={() => setRemoving(null)} onConfirm={() => { if (removing) void act(() => remove({ shiftId: removing.id })); }}
      />
    </Page>
  );
}

function Summary({ shift: s }: { shift: Shift }) {
  return (
    <div className="min-w-0 flex-1 basis-64">
      <p>{s.title}</p>
      <p className="text-sm text-muted-foreground">{minutesToClock(s.startMin)} to {minutesToClock(s.endMin)}{s.place && ` · ${s.place}`}</p>
      <p className="text-sm">{s.people.length === 0 ? "Nobody yet" : s.people.map((p) => p.name).join(", ")}</p>
      <p className="text-sm"><Status attention={s.missing > 0}>{s.missing > 0 ? `Needs ${s.missing} more` : "Full"}</Status></p>
      {s.overlaps.map((o, n) => <p key={n} className="text-sm"><Status attention>{o.name} is also on {o.otherTitle} at the same time</Status></p>)}
    </div>
  );
}

function ShiftRow({ shift: s, canEdit, busy, onRemove }: { shift: Shift; canEdit: boolean; busy: boolean; onRemove: () => void }) {
  const [open, setOpen] = useState<"edit" | "people" | null>(null);
  const name = <span className="sr-only">: {s.title}</span>;
  return (
    <Row>
      <Summary shift={s} />
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" aria-expanded={open === "people"} onClick={() => setOpen(open === "people" ? null : "people")}>{open === "people" ? "Close" : "Choose people"}{name}</Button>
          <Button variant="ghost" onClick={() => setOpen("edit")}>Change{name}</Button>
          <Button variant="ghost" disabled={busy} onClick={onRemove}>Delete{name}</Button>
        </div>
      )}
      {open === "people" && <div className="w-full"><People shift={s} /></div>}
      {open === "edit" && <div className="w-full"><ShiftForm shift={s} onClose={() => setOpen(null)} /></div>}
    </Row>
  );
}

function People({ shift }: { shift: Shift }) {
  const people = useQuery(api.invVolunteers.people, {});
  if (people === undefined) return <Loading />;
  return (
    <>
      <ul aria-label={`People on ${shift.title}`} className="flex flex-wrap gap-2">
        {people.map((p) => <Person key={p.id} shift={shift} person={p} />)}
      </ul>
      <p className="mt-2 text-sm text-muted-foreground">Someone missing? An owner can add them on the Staff page.</p>
    </>
  );
}

/** Each person has their own call, so tapping several names quickly saves them all. */
function Person({ shift, person }: { shift: Shift; person: Shift["people"][number] }) {
  const assign = useMutation(api.invVolunteers.assign);
  const { act, error } = useAct();
  return (
    <li className="max-w-full">
      <Toggle on={shift.people.some((x) => x.id === person.id)} onChange={(on) => void act(() => assign({ shiftId: shift.id, userId: person.id, on }))}>{person.name}</Toggle>
      <Notice>{error}</Notice>
    </li>
  );
}

function ShiftForm({ shift, onClose }: { shift?: Shift; onClose: () => void }) {
  const add = useMutation(api.invVolunteers.add);
  const edit = useMutation(api.invVolunteers.edit);
  const { act, busy, error, setError } = useAct();
  // Only boxes someone typed in. The rest follow what's saved, and only these are sent.
  const [typed, setTyped] = useState<{ title?: string; place?: string; start?: string; end?: string; needed?: string }>({});
  const set = (change: typeof typed) => setTyped((now) => ({ ...now, ...change }));
  const title = typed.title ?? shift?.title ?? "";
  const place = typed.place ?? shift?.place ?? "";
  const start = typed.start ?? (shift ? minutesToInput(shift.startMin) : "");
  const end = typed.end ?? (shift ? minutesToInput(shift.endMin) : "");
  const needed = typed.needed ?? String(shift?.needed ?? 1);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const startMin = inputToMinutes(start);
    const endMin = inputToEnd(end);
    if (startMin === null || endMin === null) { setError("Choose a start and an end time."); return; }
    const fields = { title, place, startMin, endMin, needed: Number(needed) };
    const changes = {
      ...(typed.title === undefined ? {} : { title }),
      ...(typed.place === undefined ? {} : { place }),
      ...(typed.start === undefined ? {} : { startMin }),
      ...(typed.end === undefined ? {} : { endMin }),
      ...(typed.needed === undefined ? {} : { needed: fields.needed }),
    };
    const saved = await act(async () => {
      if (shift) await edit({ shiftId: shift.id, fields: changes }); else await add(fields);
      return true;
    });
    if (saved) onClose();
  };
  return (
    <form className="max-w-md pt-3" onSubmit={(e) => void save(e)}>
      <Field label="Job" value={title} onChange={(e) => set({ title: e.target.value })} maxLength={80} required autoFocus />
      <Field label="Place (optional)" value={place} onChange={(e) => set({ place: e.target.value })} maxLength={80} />
      <Field label="Starts" type="time" value={start} onChange={(e) => set({ start: e.target.value })} required />
      <Field label="Ends" type="time" value={end} onChange={(e) => set({ end: e.target.value })} required />
      <Field label="People needed" type="number" inputMode="numeric" min={1} max={50} value={needed} onChange={(e) => set({ needed: e.target.value })} required />
      <Notice>{error}</Notice>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : shift ? "Save shift" : "Add shift"}</Button>
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
