import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { dayAndClock } from "../shared/time";
import { Empty, Loading, Page, Row, Rows } from "../shared/ui";

export default function HistoryPage() {
  const entries = useQuery(api.invHistoryLog.latest, {});
  const event = useQuery(api.invEvent.publicInfo, {});
  if (entries === undefined || event === undefined) return <Loading />;
  return (
    <Page title="History" note="The latest 200 changes, newest first, in event time.">
      {entries.length === 0 ? <Empty>Nothing yet. Changes show up here as people make them.</Empty> : (
        <Rows>
          {entries.map((e) => (
            <Row key={e.id}>
              <div className="min-w-0 flex-1 basis-60">
                <p>{e.what}{e.subject && <>: <span className="font-medium">{e.subject}</span></>}</p>
                <p className="text-muted-foreground">{e.who}</p>
              </div>
              <time className="text-muted-foreground" dateTime={new Date(e.at).toISOString()}>{dayAndClock(e.at, event?.timeZone ?? "UTC")}</time>
            </Row>
          ))}
        </Rows>
      )}
    </Page>
  );
}
