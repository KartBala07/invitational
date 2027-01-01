import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "../../../../convex/_generated/api";
import { dayAndClock } from "../shared/time";
import { Confirm, Empty, Field, Loading, Notice, Page, Row, Rows, Section, Status } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { useMe } from "../shared/useMe";
import { ROLE_NAMES, ShownOnce, textOf } from "./parts";
import { siteUrl } from "../shared/siteUrl";

type Person = FunctionReturnType<typeof api.invStaff.list>[number];
type Me = NonNullable<ReturnType<typeof useMe>>;
type Code = { name: string; code: string; expiresAt: number };

export default function StaffPage() {
  const me = useMe();
  const people = useQuery(api.invStaff.list, {});
  const event = useQuery(api.invEvent.publicInfo, {});
  const [code, setCode] = useState<Code | null>(null);
  if (!me || people === undefined || event === undefined) return <Loading />;
  const timeZone = event?.timeZone ?? "UTC";
  const active = people.filter((p) => p.active);
  const removed = people.filter((p) => !p.active);
  return (
    <Page title="Staff" note="Who can get into this app, and what they can do.">
      {me.role === "owner" && active.filter((p) => p.role === "owner").length === 1 && (
        <p className="mb-6 max-w-prose border-l-4 py-2 pl-3">You're the only owner. If you forget your password, nobody can let you back in. Make one organizer you trust an owner too.</p>
      )}
      <InviteSection owner={me.role === "owner"} timeZone={timeZone} />
      <CodeSection timeZone={timeZone} code={code} setCode={setCode} />
      <Section title={`On staff (${active.length})`}>
        <Rows>{active.map((p) => <PersonRow key={p.id} person={p} me={me} onCode={setCode} />)}</Rows>
        {me.role === "owner" && <p className="max-w-prose pt-3 text-muted-foreground">Someone forgot their password? Remove them, then invite them again with the same email.</p>}
      </Section>
      {removed.length > 0 && (
        <Section title="Removed">
          <p className="pt-3 text-muted-foreground">They can't sign in. Their names stay so History makes sense.</p>
          <Rows>{removed.map((p) => <Row key={p.id}>{p.name}</Row>)}</Rows>
        </Section>
      )}
    </Page>
  );
}

function InviteSection({ owner, timeZone }: { owner: boolean; timeZone: string }) {
  const invites = useQuery(api.invStaff.pendingInvites, {});
  const invite = useMutation(api.invStaff.invite);
  const revoke = useMutation(api.invStaff.revokeInvite);
  const { act, busy, error } = useAct();
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  return (
    <Section title="Invite with a link">
      <p className="max-w-prose py-3">They open the link and choose their own email and password. It works once, for 48 hours.</p>
      <form
        className="max-w-md"
        onSubmit={(e) => {
          e.preventDefault();
          const element = e.currentTarget;
          const form = new FormData(element);
          const name = textOf(form, "name");
          const role = textOf(form, "role") === "organizer" ? "organizer" as const : "queuer" as const;
          void act(async () => {
            const { token } = await invite({ name, role });
            setLink({ name, url: siteUrl(`join#${token}`) });
            element.reset();
          });
        }}
      >
        <Field label="Name" name="name" autoComplete="off" maxLength={60} required />
        {owner && (
          <Field label="What they'll do">
            {(id) => (
              <NativeSelect id={id} className="w-full" name="role" defaultValue="queuer">
                <NativeSelectOption value="queuer">Queuer or volunteer: no contact details</NativeSelectOption>
                <NativeSelectOption value="organizer">Organizer: runs the event</NativeSelectOption>
              </NativeSelect>
            )}
          </Field>
        )}
        <Button type="submit" disabled={busy}>{busy ? "Working…" : "Make invite link"}</Button>
      </form>
      <Notice>{error}</Notice>
      {link && <ShownOnce key={link.url} label={`Invite link for ${link.name}`} value={link.url} onDone={() => setLink(null)}><p>Send it only to them.</p></ShownOnce>}
      <h3 className="mt-5 font-medium">Waiting to join</h3>
      {invites === undefined ? <Loading /> : invites.length === 0 ? <Empty>No open invites.</Empty> : (
        <Rows>
          {invites.map((i) => (
            <Row key={i.id}>
              <div className="min-w-0 flex-1 basis-52">
                <p>{i.name}</p>
                <p className="text-muted-foreground">{ROLE_NAMES[i.role]}. Invited by {i.invitedBy}. Ends {dayAndClock(i.expiresAt, timeZone)}.</p>
              </div>
              <Button variant="outline" disabled={busy} aria-label={`Turn off the invite for ${i.name}`} onClick={() => void act(() => revoke({ id: i.id }))}>Turn off</Button>
            </Row>
          ))}
        </Rows>
      )}
    </Section>
  );
}

function CodeSection({ timeZone, code, setCode }: { timeZone: string; code: Code | null; setCode: (code: Code | null) => void }) {
  const add = useMutation(api.invStaff.addWithCode);
  const { act, busy, error } = useAct();
  return (
    <Section title="Give an event code">
      <p className="max-w-prose py-3">For a queuer or volunteer who won't use an email. They type the code on the sign-in page. It ends 12 hours after the event.</p>
      <form
        className="max-w-md"
        onSubmit={(e) => {
          e.preventDefault();
          const element = e.currentTarget;
          const name = textOf(new FormData(element), "name");
          void act(async () => {
            setCode({ name, ...(await add({ name })) });
            element.reset();
          });
        }}
      >
        <Field label="Name" name="name" autoComplete="off" maxLength={60} required />
        <Button type="submit" disabled={busy}>{busy ? "Working…" : "Make event code"}</Button>
      </form>
      <Notice>{error}</Notice>
      {code && (
        <ShownOnce key={code.code} label={`Event code for ${code.name}`} value={code.code} onDone={() => setCode(null)}>
          <p>Works until {dayAndClock(code.expiresAt, timeZone)}. Each person needs their own.</p>
        </ShownOnce>
      )}
    </Section>
  );
}

const SIGN_IN = {
  email: "Email and password", code: "Event code", codeOff: "Event code is off", codeEnded: "Event code has ended", nothing: "Can't sign in",
} as const;
type Ask = { title: string; body: string; action: string; run: () => Promise<unknown> };

function PersonRow({ person, me, onCode }: { person: Person; me: Me; onCode: (code: Code) => void }) {
  const changeRole = useMutation(api.invStaff.changeRole);
  const remove = useMutation(api.invStaff.remove);
  const replaceCode = useMutation(api.invStaff.replaceCode);
  const turnOffCode = useMutation(api.invStaff.turnOffCode);
  const { act, busy, error } = useAct();
  const [ask, setAsk] = useState<Ask | null>(null);
  const { id, name, role } = person;
  const self = id === me.id;
  const usesCode = role === "queuer" && person.signsInWith !== "email";

  const asks: Ask[] = [];
  if (usesCode) {
    asks.push({
      title: `Make a new code for ${name}?`, body: "The old code stops working now, and they're signed out.", action: "New code",
      run: async () => { onCode({ name, ...(await replaceCode({ id })) }); },
    });
    if (person.signsInWith === "code") {
      asks.push({ title: `Turn off ${name}'s code?`, body: "They're signed out now. You can make a new code later.", action: "Turn off code", run: () => turnOffCode({ id }) });
    }
  }
  if (me.role === "owner") {
    if (role === "organizer") {
      asks.push({
        title: `Make ${name} an owner?`, body: "Owners can do everything, including removing you and clearing the demo.", action: "Make owner",
        run: () => changeRole({ id, role: "owner", confirmOwner: true }),
      });
      asks.push({ title: `Make ${name} a queuer?`, body: "They lose contact details and organizer pages now. Open invites they made are turned off.", action: "Make queuer", run: () => changeRole({ id, role: "queuer" }) });
    } else if (role === "owner" || !usesCode) {
      asks.push({
        title: `Make ${name} an organizer?`, action: "Make organizer", run: () => changeRole({ id, role: "organizer" }),
        body: role === "owner" ? "They can no longer manage staff." : "They'll be able to see teams' contact details and run the event.",
      });
    }
    asks.push({ title: self ? "Remove yourself?" : `Remove ${name}?`, body: self ? "You'll be signed out now." : "They're signed out now and can't get back in. Their open invites are turned off.", action: "Remove", run: () => remove({ id }) });
  }
  return (
    <Row>
      <div className="min-w-0 flex-1 basis-60">
        <p className="font-medium">{name}{self && " (you)"}</p>
        <p className="text-muted-foreground">{ROLE_NAMES[role]}. <Status>{SIGN_IN[person.signsInWith]}.</Status></p>
        {person.email && <p className="text-muted-foreground">{person.email}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {asks.map((x) => <Button key={x.action} variant="outline" disabled={busy} aria-label={`${x.action}: ${name}`} onClick={() => setAsk(x)}>{x.action}</Button>)}
      </div>
      {error && <div className="basis-full"><Notice>{error}</Notice></div>}
      <Confirm open={ask !== null} title={ask?.title ?? ""} body={ask?.body} action={ask?.action ?? ""} onClose={() => setAsk(null)} onConfirm={() => { if (ask) void act(ask.run); }} />
    </Row>
  );
}
