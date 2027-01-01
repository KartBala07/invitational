import { useQuery } from "convex/react";
import { Link } from "react-router";
import { api } from "../../../../convex/_generated/api";
import { clock, longDate } from "../shared/time";
import { Empty, Loading, Page, Row, Rows, Section, Status } from "../shared/ui";
import { useLast, useMinute } from "./parts";

export default function TodayPage() {
  const today = useLast(useQuery(api.invToday.get, { now: useMinute() }));
  if (today === undefined) return <Loading />;
  if (today === null) return <Page title="Today"><Empty>The event isn't set up yet. An owner can do that in Settings.</Empty></Page>;
  const slots = [["Running", today.running], ["Next", today.next]] as const;
  return (
    <Page title="Today" note={today.isEventDay ? today.sentence : `The event is on ${longDate(today.date)}.`}>
      <Section title="Needs someone">
        {today.items.length === 0 ? <Empty>Nothing needs you right now.</Empty> : (
          <Rows>
            {today.items.map((item) => (
              <Row key={item.key} attention={item.attention} className="py-0">
                <Link to={`/app/${item.page}`} className="flex min-h-14 w-full items-center justify-between gap-3 py-2.5 hover:underline">
                  <span className="min-w-0 wrap-anywhere">
                    <span className={item.attention ? "font-medium" : undefined}>{item.text}</span>
                    {item.note && <span className="block text-sm text-muted-foreground">{item.note}</span>}
                  </span>
                  <span aria-hidden="true">›</span>
                </Link>
              </Row>
            ))}
          </Rows>
        )}
      </Section>
      <Section title="Schedule">
        {!today.running && !today.next && <Empty>Nothing is running and nothing is next. See <Link className="underline" to="/app/schedule">the schedule</Link>.</Empty>}
        <Rows>
          {slots.map(([label, slot]) => slot && (
            <Row key={label}>
              <span className="w-20"><Status>{label}</Status></span>
              <span className="min-w-0 flex-1">{slot.title}</span>
              <span className="text-muted-foreground">{clock(slot.start, today.timeZone)} to {clock(slot.end, today.timeZone)}</span>
            </Row>
          ))}
        </Rows>
      </Section>
    </Page>
  );
}
