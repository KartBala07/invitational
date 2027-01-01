import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../../../convex/_generated/api";
import { clock, dayAndClock } from "../shared/time";
import { Confirm, Empty, Field, Loading, Notice, Page, Row, Rows, Section, Status } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { isOrganizer, useMe } from "../shared/useMe";
import { Toggle, useMinute } from "./parts";

type Announcement = FunctionReturnType<typeof api.invAnnouncements.list>[number];
const AUDIENCE = { everyone: "Everyone", teams: "Teams", staff: "Staff" } as const;
const TV_MINUTES = [5, 15, 30, 60] as const;

export default function AnnouncementsPage() {
  const list = useQuery(api.invAnnouncements.list, {});
  const event = useQuery(api.invEvent.publicInfo, {});
  const me = useMe();
  const now = useMinute();
  const stopTv = useMutation(api.invAnnouncements.stopTv);
  const remove = useMutation(api.invAnnouncements.remove);
  const { act, busy, error } = useAct();
  const [removing, setRemoving] = useState<Announcement | null>(null);
  if (list === undefined || event === undefined || me === undefined) return <Loading />;
  const timeZone = event?.timeZone ?? "America/Los_Angeles";
  const canEdit = isOrganizer(me);
  return (
    <Page title="Announcements">
      {canEdit && <PostForm />}
      <Notice>{error}</Notice>
      <Section title="Posted">
        {list.length === 0 && <Empty>{canEdit ? "Nothing posted yet. Write the first one above." : "Nothing posted yet. Organizers post announcements here."}</Empty>}
        <Rows>
          {list.map((a) => {
            const onTv = a.tvUntil !== null && a.tvUntil > now;
            return (
              <Row key={a.id}>
                <div className="min-w-0 flex-1 basis-64">
                  <p className="whitespace-pre-wrap">{a.urgent && <span className="font-semibold text-attention">Urgent. </span>}{a.text}</p>
                  <p className="text-sm text-muted-foreground">For {AUDIENCE[a.audience].toLowerCase()} · {a.by} · {dayAndClock(a.at, timeZone)}</p>
                  {onTv && a.tvUntil !== null && <p className="text-sm"><Status>On the TV until {clock(a.tvUntil, timeZone)}, unless a newer one replaces it</Status></p>}
                </div>
                {canEdit && (
                  <div className="flex flex-wrap gap-2">
                    {onTv && <Button variant="outline" disabled={busy} onClick={() => void act(() => stopTv({ id: a.id }))}>Take off the TV</Button>}
                    <Button variant="ghost" disabled={busy} onClick={() => setRemoving(a)}>Remove<span className="sr-only">: {a.text}</span></Button>
                  </div>
                )}
              </Row>
            );
          })}
        </Rows>
      </Section>
      <Confirm
        open={removing !== null} title="Remove this announcement?" body="It disappears for everyone, and from the TV. This can't be undone." action="Remove announcement"
        onClose={() => setRemoving(null)} onConfirm={() => { if (removing) void act(() => remove({ id: removing.id })); }}
      />
    </Page>
  );
}

function PostForm() {
  const post = useMutation(api.invAnnouncements.post);
  const { act, busy, error } = useAct();
  const [text, setText] = useState("");
  const [audience, setAudience] = useState<Announcement["audience"]>("staff");
  const [urgent, setUrgent] = useState(false);
  const [tv, setTv] = useState("");
  const [posted, setPosted] = useState(false);
  const canShowOnTv = urgent && audience === "everyone";
  const tvMinutes = canShowOnTv ? TV_MINUTES.find((m) => String(m) === tv) : undefined;
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setPosted(false);
    if (await act(() => post({ text, audience, urgent, tvMinutes }))) { setText(""); setUrgent(false); setTv(""); setPosted(true); }
  };
  return (
    <Section title="Post an announcement">
      <form className="max-w-xl pt-3" onSubmit={(e) => void send(e)}>
        <Field label="Announcement">
          {(id) => <Textarea id={id} value={text} onChange={(e) => setText(e.target.value)} maxLength={tvMinutes ? 140 : 280} rows={3} required />}
        </Field>
        <Field label="Who is it for?">
          {(id) => (
            <NativeSelect id={id} value={audience} onChange={(e) => setAudience(e.target.value as Announcement["audience"])}>
              <NativeSelectOption value="staff">Staff only</NativeSelectOption>
              <NativeSelectOption value="teams">Teams</NativeSelectOption>
              <NativeSelectOption value="everyone">Everyone</NativeSelectOption>
            </NativeSelect>
          )}
        </Field>
        {audience === "everyone" && <p className="mb-4 border-l-4 border-primary py-1 pl-3">Anyone on the internet can read this. Don't put names or phone numbers in it.</p>}
        {audience === "teams" && <p className="mb-4 text-muted-foreground">Teams see this on their private team link.</p>}
        <div className="mb-4"><Toggle on={urgent} onChange={setUrgent}>Urgent</Toggle></div>
        {canShowOnTv && (
          <Field label="Show on the TV?">
            {(id) => (
              <NativeSelect id={id} value={tv} onChange={(e) => setTv(e.target.value)}>
                <NativeSelectOption value="">No</NativeSelectOption>
                {TV_MINUTES.map((m) => <NativeSelectOption key={m} value={String(m)}>For {m} minutes</NativeSelectOption>)}
              </NativeSelect>
            )}
          </Field>
        )}
        <Notice>{error}</Notice>
        {posted && <Notice kind="ok">Posted.</Notice>}
        <Button type="submit" disabled={busy}>{busy ? "Posting…" : "Post announcement"}</Button>
      </form>
    </Section>
  );
}
