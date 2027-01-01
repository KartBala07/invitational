import { useQuery } from "convex/react";
import { Link } from "react-router";
import { buttonVariants } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { longDate } from "../shared/time";
import { Loading, Page } from "../shared/ui";

export default function EventPage() {
  const event = useQuery(api.invEvent.publicInfo, {});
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
          {/* LEAD: public announcements go here, from api.invAnnouncements.publicList (audience "everyone" only). */}
        </>
      ) : <p>Details are coming soon.</p>}
      <p className="mt-12 border-t pt-2"><Link to="/signin" className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline">Staff sign-in</Link></p>
    </Page>
  );
}
