import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../../../convex/_generated/api";
import { longDate } from "../shared/time";
import { Confirm, Empty, Field, Loading, Notice, Page, Section } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { useMe } from "../shared/useMe";

type Settings = NonNullable<FunctionReturnType<typeof api.invEvent.settings>>;
type Editable = Pick<Settings, "name" | "venue" | "date" | "timeZone" | "arrivalInfo" | "registrationOpen"> & { teamCap: string };

const ZONES = Intl.supportedValuesOf("timeZone");

export default function SettingsPage() {
  const me = useMe();
  const settings = useQuery(api.invEvent.settings, {});
  if (!me || settings === undefined) return <Loading />;
  return (
    <Page title="Settings">
      {settings === null ? <Empty>The event isn't set up yet.</Empty> : <EventForm settings={settings} />}
      {me.role === "owner" && <DemoSection />}
    </Page>
  );
}

function EventForm({ settings }: { settings: Settings }) {
  const update = useMutation(api.invEvent.updateSettings);
  const { act, busy, error } = useAct();
  // Only what this person changed, so someone else's change shows up here and isn't undone by saving.
  const [edits, setEdits] = useState<Partial<Editable>>({});
  const [asking, setAsking] = useState(false);
  const [saved, setSaved] = useState(false);
  const now: Editable = { ...settings, teamCap: String(settings.teamCap), ...edits };
  const set = (change: Partial<Editable>) => { setSaved(false); setEdits((old) => ({ ...old, ...change })); };
  const moves = now.date !== settings.date || now.timeZone !== settings.timeZone;

  const save = () => void act(async () => {
    const { teamCap, ...rest } = edits;
    await update({ ...rest, ...(teamCap === undefined ? {} : { teamCap: Number(teamCap) }) });
    setEdits({});
    setSaved(true);
  });
  const zones = ZONES.includes(now.timeZone) ? ZONES : [now.timeZone, ...ZONES];
  return (
    <Section title="The event">
      <form className="max-w-md pt-4" onSubmit={(e) => { e.preventDefault(); if (moves) setAsking(true); else save(); }}>
        <Field label="Event name" value={now.name} maxLength={80} required onChange={(e) => set({ name: e.target.value })} />
        <Field label="Venue" value={now.venue} maxLength={200} required onChange={(e) => set({ venue: e.target.value })} />
        <Field label="Date" type="date" value={now.date} required onChange={(e) => set({ date: e.target.value })} />
        <Field label="Time zone">
          {(id) => (
            <NativeSelect id={id} className="w-full" value={now.timeZone} onChange={(e) => set({ timeZone: e.target.value })}>
              {zones.map((z) => <NativeSelectOption key={z} value={z}>{z.replaceAll("_", " ")}</NativeSelectOption>)}
            </NativeSelect>
          )}
        </Field>
        {moves && <p className="mb-4 border-l-4 py-2 pl-3">Moving the date moves the whole schedule to the new day.</p>}
        <Field label="Most teams you can accept" type="number" inputMode="numeric" min={Math.max(1, settings.acceptedTeams)} max={200} step={1} value={now.teamCap} required
          hint={`${settings.acceptedTeams} accepted so far.`} onChange={(e) => set({ teamCap: e.target.value })} />
        <Field label="Where to go (teams see this after they check in)">
          {(id) => <Textarea id={id} value={now.arrivalInfo} maxLength={500} required onChange={(e) => set({ arrivalInfo: e.target.value })} />}
        </Field>
        <label className="mb-4 flex min-h-11 items-center gap-3">
          <Checkbox checked={now.registrationOpen} onCheckedChange={(registrationOpen) => set({ registrationOpen })} />
          Teams can ask to register
        </label>
        <Notice>{error}</Notice>
        {saved && <Notice kind="ok">Saved.</Notice>}
        <Button type="submit" disabled={busy || Object.keys(edits).length === 0}>{busy ? "Saving…" : "Save settings"}</Button>
      </form>
      <Confirm
        open={asking} title="Move the event?" action="Move the event" onClose={() => setAsking(false)} onConfirm={save}
        body={`The whole schedule and every shift move to ${now.date ? longDate(now.date) : "the new date"}. Working QR codes, team links, event codes and TVs will end with the new date.`}
      />
    </Section>
  );
}

const CLEAR_WORDS = "clear demo";

function DemoSection() {
  const demo = useQuery(api.invDemo.state, {});
  const load = useMutation(api.invDemo.load);
  const clear = useMutation(api.invDemo.clear);
  const { act, busy, error } = useAct();
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  if (!demo) return <Loading />;
  return (
    <Section title="Demo event">
      <div className="max-w-prose space-y-4 pt-4">
        {demo.isDemo ? (
          <form onSubmit={(e) => { e.preventDefault(); void act(async () => { await clear({ confirm: typed }); setTyped(""); }); }}>
            <p className="mb-4">This is the demo. Clearing it removes every team, match, schedule block, issue, shift, announcement and check-in, including any you added. Staff accounts and paired TVs stay. You can't undo this.</p>
            <Field label={`Type "${CLEAR_WORDS}" to confirm`} autoComplete="off" autoCapitalize="none" value={typed} onChange={(e) => setTyped(e.target.value)} />
            <Button type="submit" variant="destructive" disabled={busy || typed.trim().toLowerCase() !== CLEAR_WORDS}>{busy ? "Clearing…" : "Clear demo event"}</Button>
          </form>
        ) : demo.canLoad ? (
          <>
            <p>Fill the app with 20 made-up teams, 24 matches and a full day, so you can try everything.</p>
            <Button variant="outline" disabled={busy} onClick={() => setAsking(true)}>{busy ? "Loading…" : "Load demo event"}</Button>
          </>
        ) : <p>The demo only loads into an empty app. This one already has event information.</p>}
        <Notice>{error}</Notice>
      </div>
      <Confirm open={asking} title="Load the demo event?" body="The event date changes to today. You can clear the demo later." action="Load demo event"
        onClose={() => setAsking(false)} onConfirm={() => void act(() => load({}))} />
    </Section>
  );
}
