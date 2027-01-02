import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChevronRightIcon, SmartphoneIcon } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { buttonVariants } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { matchName } from "../../../../convex/invLib/matches";
import { CircuitChip } from "../shared/Circuit";
import { clock, longDate } from "../shared/time";
import { Empty, Loading, Page, Row, Rows, Section, Status } from "../shared/ui";
import { isOrganizer, useMe } from "../shared/useMe";
import { CheckInButton } from "../teams/CheckInButton";
import { overLimit } from "../teams/words";
import { useLast, useMinute } from "./parts";

const SHOWN = 5;
type Today = NonNullable<FunctionReturnType<typeof api.invToday.get>>;
type Queue = FunctionReturnType<typeof api.invQueue.state>;

export default function HomePage() {
  const now = useMinute();
  const today = useLast(useQuery(api.invToday.get, { now }));
  const day = useLast(useQuery(api.invSchedule.list, { now }));
  const queue = useQuery(api.invQueue.state, {});
  const waiting = useQuery(api.invCheckIn.waiting, {});
  if (today === undefined || day === undefined || queue === undefined || waiting === undefined) return <Loading />;
  if (today === null) return <Page title="Home"><Empty>The event isn't set up yet. An owner can do that in Settings.</Empty></Page>;
  // Shown in their own places on this page.
  const items = today.items.filter((item) => item.key !== "waiting" && item.key !== "behind");
  const coming = day?.blocks.filter((b) => b.state === "next" || b.state === "later").slice(0, 3) ?? [];
  return (
    <Page title="Home" note={today.isEventDay ? undefined : `The event is on ${longDate(today.date)}.`}>
      <RightNow today={today} queue={queue} now={now} />
      <Arrivals rows={waiting} timeZone={today.timeZone} />
      <div className="gap-x-10 md:grid md:grid-cols-[3fr_2fr]">
        <Section title="Needs someone">
          {items.length === 0 ? <Empty>Nothing needs you right now.</Empty> : (
            <Rows>
              {items.map((item) => (
                <Row key={item.key} className="py-0">
                  <Link to={`/app/${item.page}`} className="-mx-2 flex min-h-15 w-full items-center gap-3 rounded-md px-2 py-2.5 transition-colors hover:bg-muted">
                    <span aria-hidden="true" className={`h-9 w-1 shrink-0 rounded-full ${!item.attention ? "bg-border" : item.page === "issues" ? "bg-destructive" : "bg-amber-500"}`} />
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      <span className={item.attention ? "font-medium" : undefined}>{item.text}</span>
                      {item.note && <span className="block text-sm text-muted-foreground">{item.note}</span>}
                    </span>
                    <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </Row>
              ))}
            </Rows>
          )}
        </Section>
        <Section title="Coming up" actions={<Link to="/app/schedule" className="inline-flex min-h-11 items-center text-sm text-muted-foreground hover:underline">Schedule</Link>}>
          {coming.length === 0 ? <Empty>Nothing is next.</Empty> : (
            <Rows>
              {coming.map((b) => (
                <Row key={b.id}><span className="w-20 font-medium tabular-nums">{clock(b.expectedStart, today.timeZone)}</span><span className="min-w-0 flex-1">{b.title}</span></Row>
              ))}
            </Rows>
          )}
        </Section>
      </div>
    </Page>
  );
}

/** What is running, whether the day is on time, and the match being queued. */
function RightNow({ today, queue, now }: { today: Today; queue: Queue; now: number }) {
  const { running, next, timeZone } = today;
  const { queuing } = queue;
  const gone = running ? Math.min(100, Math.max(0, Math.round(((now - running.start) / (running.end - running.start)) * 100))) : 0;
  const here = queuing ? [...queuing.red, ...queuing.blue].map((t) => t && t.here) : [];
  return (
    <section aria-label="Right now" className="panel mb-8 flex flex-wrap items-center gap-x-10 gap-y-6 p-5">
      <div className="min-w-0 flex-1 basis-72">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          {running && <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-lime" />}
          {running ? `Now, until ${clock(running.end, timeZone)}` : next ? `Next, at ${clock(next.start, timeZone)}` : "Schedule"}
        </p>
        <h2 className="text-3xl font-semibold tracking-tight text-balance wrap-anywhere">{running?.title ?? next?.title ?? "Nothing is running"}</h2>
        {today.isEventDay && <p className="mt-1"><Status attention={today.sentence !== "On time"}>{today.sentence}</Status></p>}
        {running && (
          <div role="progressbar" aria-label={`Time used in ${running.title}`} aria-valuenow={gone} aria-valuemin={0} aria-valuemax={100} className="mt-4 h-2.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-lime transition-[width] duration-700" style={{ width: `${gone}%` }} />
          </div>
        )}
      </div>
      <div className="flex items-center gap-4">
        {queuing && <CircuitChip here={here} className="w-26 flex-none drop-shadow-lg" />}
        <div>
          <p className="text-sm text-muted-foreground">{queuing ? "Queuing" : "Queue"}</p>
          <p className="text-xl font-semibold">{queuing ? matchName(queuing.label) : queue.finished ? "All matches called" : "Nothing queuing"}</p>
          {queuing && <p className="text-sm">{here.filter(Boolean).length} of {here.filter((h) => h !== null).length} here</p>}
          <Link to="/app/queue" className={buttonVariants({ className: "mt-2" })}>Open queue</Link>
        </div>
      </div>
    </section>
  );
}

/** Teams that used the visitors' website, waiting for someone here to say they really came. */
function Arrivals({ rows, timeZone }: { rows: FunctionReturnType<typeof api.invCheckIn.waiting>; timeZone: string }) {
  const confirm = useMutation(api.invCheckIn.confirm);
  const event = useQuery(api.invEvent.publicInfo, {});
  const organizer = isOrganizer(useMe());
  const [done, setDone] = useState<string | null>(null);
  if (rows.length === 0 && !done) return null;
  return (
    <Section title="Checked in from the QR code" actions={<span className="text-sm text-muted-foreground">{rows.length > 0 && `${rows.length} to confirm`}</span>}>
      <Rows>
        {rows.slice(0, SHOWN).map((row) => (
          <Row key={row.id}>
            <SmartphoneIcon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1 basis-40">
              <p className="font-medium">{row.teamNumber} {row.teamName}</p>
              <p className="text-sm text-muted-foreground">{row.headcount} {row.headcount === 1 ? "person" : "people"}, sent {clock(row.submittedAt, timeZone)}{row.needs && `. Needs: ${row.needs}`}</p>
              {organizer && overLimit(row.headcount, event?.mostPeople) && <p className="text-sm"><Status attention>{overLimit(row.headcount, event?.mostPeople)}</Status></p>}
            </div>
            <CheckInButton
              variant="outline" label={`Confirm team ${row.teamNumber} is here`} number={row.teamNumber} pit={row.pit}
              send={(pit) => confirm({ checkInId: row.id, ...pit })} onDone={() => setDone(`Team ${row.teamNumber} is confirmed here.`)}
            >
              Confirm
            </CheckInButton>
          </Row>
        ))}
      </Rows>
      <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm">
        <p role="status" className={done ? "py-2" : undefined}>{done}</p>
        {rows.length > SHOWN && <Link to="/app/teams" className="inline-flex min-h-11 items-center underline">See all {rows.length}</Link>}
      </div>
    </Section>
  );
}
