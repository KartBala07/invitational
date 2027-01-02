import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { clock, inputToEnd, inputToMinutes, longDate, minutesToClock, minutesToInput } from "../shared/time";
import { Confirm, Empty, Field, Loading, Notice, Page, Row, Rows, Section, Status } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { useLast, useMinute } from "./parts";

type Day = NonNullable<FunctionReturnType<typeof api.invSchedule.list>>;
type Block = Day["blocks"][number];
type Ask = { kind: "start"; block: Block; running: Block } | { kind: "remove"; block: Block };
const STATE = { done: "Done", running: "Running", next: "Next", later: "Later", skipped: "Skipped" } as const;
const minutes = (n: number) => `${n} ${n === 1 ? "minute" : "minutes"}`;

export default function SchedulePage() {
  const day = useLast(useQuery(api.invSchedule.list, { now: useMinute() }));
  const start = useMutation(api.invSchedule.start);
  const done = useMutation(api.invSchedule.done);
  const undoStart = useMutation(api.invSchedule.undoStart);
  const undoDone = useMutation(api.invSchedule.undoDone);
  const remove = useMutation(api.invSchedule.remove);
  const applySuggestion = useMutation(api.invSchedule.applySuggestion);
  const { act, busy, error } = useAct();
  const [editing, setEditing] = useState<Block["id"] | "new" | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);

  if (day === undefined) return <Loading />;
  if (day === null) return <Page title="Schedule"><Empty>The event isn't set up yet. An owner can do that in Settings.</Empty></Page>;
  const running = day.blocks.find((b) => b.state === "running");
  const lastDone = running ? undefined : day.blocks.filter((b) => b.state === "done").sort((a, b) => b.expectedEnd - a.expectedEnd)[0];
  const tapStart = (block: Block) => {
    if (running) setAsk({ kind: "start", block, running });
    else void act(() => start({ blockId: block.id }));
  };

  return (
    <Page
      title="Schedule"
      note={day.isEventDay ? <Status attention={day.delayMin > 0}>{day.sentence}</Status> : longDate(day.date)}
      actions={day.canEdit && editing !== "new" && <Button variant="outline" onClick={() => setEditing("new")}>Add a block</Button>}
    >
      <Notice>{error}</Notice>
      {editing === "new" && <Section title="Add a block"><BlockForm onClose={() => setEditing(null)} /></Section>}
      {day.suggestions.length > 0 && (
        <Section title="Ways to catch up">
          <Rows>
            {day.suggestions.map((s) => (
              <Row key={s.blockId}>
                <p className="min-w-0 flex-1 basis-56">Shorten {s.title} from {s.fromMin} to {minutes(s.toMin)}. Saves {minutes(s.savesMin)}.</p>
                <Button variant="outline" disabled={busy} onClick={() => void act(() => applySuggestion({ blockId: s.blockId, fromMin: s.fromMin, toMin: s.toMin }))}>
                  Shorten it<span className="sr-only">: {s.title}</span>
                </Button>
              </Row>
            ))}
          </Rows>
        </Section>
      )}
      <Section title="The day">
        {day.blocks.length === 0 && <Empty>{day.canEdit ? "No blocks yet. Tap Add a block to start with the first thing of the day." : "Nothing here yet. An organizer adds the schedule."}</Empty>}
        <Rows>
          {day.blocks.map((b) => editing === b.id ? <li key={b.id} className="py-3"><BlockForm block={b} onClose={() => setEditing(null)} /></li> : (
            <Row key={b.id} attention={b.missesMustEndBy > 0}>
              <div className="min-w-0 flex-1 basis-64">
                <p className={b.state === "running" ? "font-semibold" : undefined}>{b.title}</p>
                <p className="text-sm text-muted-foreground">
                  {STATE[b.state]}. {b.state === "skipped" ? `Planned for ${minutesToClock(b.plannedStartMin)}` : `${clock(b.expectedStart, day.timeZone)} to ${clock(b.expectedEnd, day.timeZone)}`}
                  {b.state !== "skipped" && clock(b.expectedStart, day.timeZone) !== minutesToClock(b.plannedStartMin) && ` (planned ${minutesToClock(b.plannedStartMin)})`}
                </p>
                {b.state === "skipped" && day.canEdit && <p className="text-sm text-muted-foreground">A later block started first. If this is still coming, press Start or change its time.</p>}
                {b.mustEndMin !== null && (
                  <p className="text-sm">
                    {b.missesMustEndBy > 0
                      ? <Status attention>Must end by {minutesToClock(b.mustEndMin)}. It will be {minutes(b.missesMustEndBy)} late.</Status>
                      : <Status>Must end by {minutesToClock(b.mustEndMin)}</Status>}
                  </p>
                )}
              </div>
              {day.canEdit && (
                <div className="flex flex-wrap gap-2">
                  {b.state === "running" && <Button disabled={busy} onClick={() => void act(() => done({ blockId: b.id }))}>Done<span className="sr-only">: {b.title}</span></Button>}
                  {day.isEventDay && (b.state === "next" || b.state === "later" || b.state === "skipped") && (
                    <Button variant={b.state === "next" && !running ? "default" : "outline"} disabled={busy} onClick={() => tapStart(b)}>Start<span className="sr-only">: {b.title}</span></Button>
                  )}
                  {b.state === "running" && <Button variant="ghost" disabled={busy} onClick={() => void act(() => undoStart({ blockId: b.id }))}>Undo start</Button>}
                  {b.id === lastDone?.id && <Button variant="ghost" disabled={busy} onClick={() => void act(() => undoDone({ blockId: b.id }))}>Undo done</Button>}
                  <Button variant="ghost" onClick={() => setEditing(b.id)}>Change<span className="sr-only">: {b.title}</span></Button>
                  <Button variant="ghost" disabled={busy} onClick={() => setAsk({ kind: "remove", block: b })}>Delete<span className="sr-only">: {b.title}</span></Button>
                </div>
              )}
            </Row>
          ))}
        </Rows>
      </Section>
      <Confirm
        open={ask !== null}
        title={ask?.kind === "start" ? `Finish ${ask.running.title} and start ${ask.block.title}?` : `Delete ${ask?.block.title ?? ""}?`}
        body={ask?.kind === "start" ? `${ask.running.title} is still running. It will be marked done first.` : "It comes off the schedule for everyone. This can't be undone."}
        action={ask?.kind === "start" ? "Finish and start" : "Delete block"}
        onClose={() => setAsk(null)}
        onConfirm={() => {
          if (ask?.kind === "start") void act(() => start({ blockId: ask.block.id, finishing: ask.running.id }));
          if (ask?.kind === "remove") void act(() => remove({ blockId: ask.block.id }));
        }}
      />
    </Page>
  );
}

function BlockForm({ block, onClose }: { block?: Block; onClose: () => void }) {
  const add = useMutation(api.invSchedule.add);
  const edit = useMutation(api.invSchedule.edit);
  const { act, busy, error, setError } = useAct();
  // Only boxes someone typed in. The rest follow what's saved, and only these are sent.
  const [typed, setTyped] = useState<{ title?: string; startsAt?: string; length?: string; shortest?: string; mustEnd?: string }>({});
  const set = (change: typeof typed) => setTyped((now) => ({ ...now, ...change }));
  const title = typed.title ?? block?.title ?? "";
  const startsAt = typed.startsAt ?? (block ? minutesToInput(block.plannedStartMin) : "");
  const length = typed.length ?? String(block?.lengthMin ?? 30);
  const shortest = typed.shortest ?? (block ? String(block.shortestMin) : "");
  const mustEnd = typed.mustEnd ?? (typeof block?.mustEndMin === "number" ? minutesToInput(block.mustEndMin) : "");

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const plannedStartMin = inputToMinutes(startsAt);
    if (plannedStartMin === null) { setError("Choose a start time."); return; }
    const fields = {
      title, plannedStartMin, lengthMin: Number(length), shortestMin: Number(shortest.trim() === "" ? length : shortest),
      mustEndMin: inputToEnd(mustEnd) ?? undefined,
    };
    const changes = {
      ...(typed.title === undefined ? {} : { title }),
      ...(typed.startsAt === undefined ? {} : { plannedStartMin }),
      ...(typed.length === undefined ? {} : { lengthMin: fields.lengthMin }),
      ...(typed.shortest === undefined ? {} : { shortestMin: fields.shortestMin }),
      ...(typed.mustEnd === undefined ? {} : { mustEndMin: fields.mustEndMin ?? null }),
    };
    const saved = await act(async () => {
      if (block) await edit({ blockId: block.id, fields: changes }); else await add(fields);
      return true;
    });
    if (saved) onClose();
  };
  return (
    <form className="max-w-md pt-3" onSubmit={(e) => void save(e)}>
      <Field label="Name" value={title} onChange={(e) => set({ title: e.target.value })} maxLength={80} required autoFocus hint="Anyone can read this on the event page." />
      <Field label="Planned start" type="time" value={startsAt} onChange={(e) => set({ startsAt: e.target.value })} required hint="Blocks are listed in time order." />
      <Field label="Length in minutes" type="number" inputMode="numeric" min={1} max={720} value={length} onChange={(e) => set({ length: e.target.value })} required />
      <Field label="Shortest length in minutes (optional)" type="number" inputMode="numeric" min={1} max={720} value={shortest} onChange={(e) => set({ shortest: e.target.value })} hint="How short it could be if the day runs late. Leave empty if it can't be shorter." />
      <Field label="Must end by (optional)" type="time" value={mustEnd} onChange={(e) => set({ mustEnd: e.target.value })} />
      <Notice>{error}</Notice>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : block ? "Save block" : "Add block"}</Button>
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
