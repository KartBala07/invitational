import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { dayAndClock } from "../shared/time";
import { Row, Rows, Section, Status } from "../shared/ui";

/** Announcements on a public page. Shows nothing until there is something to say. */
export function News({ items }: { items: { text: string; urgent: boolean; at: number }[] | undefined }) {
  const event = useQuery(api.invEvent.publicInfo, {});
  if (!items?.length || !event) return null;
  return (
    <Section title="Announcements">
      <Rows>
        {items.map((item) => (
          <Row key={`${item.at} ${item.text}`} attention={item.urgent}>
            <div className="min-w-0">
              <p className="whitespace-pre-line wrap-anywhere">{item.urgent && <><Status attention>Urgent.</Status> </>}{item.text}</p>
              <p className="text-sm text-muted-foreground">{dayAndClock(item.at, event.timeZone)}</p>
            </div>
          </Row>
        ))}
      </Rows>
    </Section>
  );
}
