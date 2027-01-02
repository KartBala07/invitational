import { useQuery } from "convex/react";
import { Link } from "react-router";
import { buttonVariants } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { longDate } from "../shared/time";
import { Loading, Page } from "../shared/ui";
import { useLast, useMinute } from "../shared/useMinute";
import { News } from "./News";
import { BeforeYouCome, DaySchedule, RightNow } from "./Today";

export default function EventPage() {
  const event = useQuery(api.invEvent.publicInfo, {});
  const news = useQuery(api.invAnnouncements.publicList, {});
  const day = useLast(useQuery(api.invVisitors.day, { now: useMinute() }));
  if (event === undefined) return <Loading />;
  return (
    <Page title={event?.name ?? "Citrus Invitational"}>
      {event ? (
        <>
          <dl className="mb-6 divide-y border-y">
            {[["Date", longDate(event.date)], ["Place", event.venue]].map(([label, value]) => (
              <div key={label} className="flex flex-wrap gap-x-4 py-3">
                <dt className="w-20 text-muted-foreground">{label}</dt>
                <dd className="min-w-0 flex-1 basis-48 wrap-anywhere">{value}</dd>
              </div>
            ))}
          </dl>
          {event.registrationOpen
            ? <Link to="/register" className={buttonVariants({ size: "lg" })}>Register a team</Link>
            : <p>Registration is closed.</p>}
          <div className="mt-8">
            <News items={news} />
            {day && (
              <>
                {!day.isEventDay && <BeforeYouCome text={day.beforeYouCome} />}
                <RightNow day={day} />
                <DaySchedule day={day} timeZone={event.timeZone} />
                {day.isEventDay && <BeforeYouCome text={day.beforeYouCome} />}
              </>
            )}
          </div>
        </>
      ) : <p>Details are coming soon.</p>}
    </Page>
  );
}
