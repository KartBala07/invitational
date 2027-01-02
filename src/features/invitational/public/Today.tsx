import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../../convex/_generated/api";
import { clock } from "../shared/time";
import { Row, Rows, Section, Status } from "../shared/ui";

type Day = NonNullable<FunctionReturnType<typeof api.invVisitors.day>>;
type Match = NonNullable<Day["onField"]>;

const STATE = { done: "Done", running: "Now", next: "Next", later: null };

function MatchRow({ where, match }: { where: string; match: Match }) {
  const side = (name: string, places: (number | null)[]) => {
    const teams = places.filter((n) => n !== null);
    return teams.length > 0 && <p className="tabular-nums"><span className="text-muted-foreground">{name}</span> {teams.join(", ")}</p>;
  };
  return (
    <Row>
      <div className="min-w-0 flex-1 basis-40">
        <p className="font-medium">{where}</p>
        <p className="text-sm text-muted-foreground">{match.label}</p>
      </div>
      <div className="min-w-0 flex-1 basis-40">{side("Red", match.red)}{side("Blue", match.blue)}</div>
    </Row>
  );
}

/** What's on the field and what's queuing. On the event day only. */
export function RightNow({ day }: { day: Day }) {
  if (!day.onField && !day.queuing) return null;
  return (
    <Section title="Matches right now">
      <Rows>
        {day.onField && <MatchRow where="On the field" match={day.onField} />}
        {day.queuing && <MatchRow where="Queuing" match={day.queuing} />}
      </Rows>
    </Section>
  );
}

export function DaySchedule({ day, timeZone }: { day: Day; timeZone: string }) {
  if (day.schedule.length === 0) return null;
  const late = day.sentence !== null && day.sentence !== "On time";
  return (
    <Section title={day.isEventDay ? "Today's schedule" : "Schedule"} actions={day.sentence && <Status attention={late}>{late ? `Running ${day.sentence}` : day.sentence}</Status>}>
      <Rows>
        {day.schedule.map((b) => (
          <Row key={`${b.start} ${b.title}`} className={b.state === "done" ? "text-muted-foreground" : undefined}>
            <p className="w-44 shrink-0 tabular-nums">{clock(b.start, timeZone)} to {clock(b.end, timeZone)}</p>
            <p className={b.state === "running" ? "min-w-0 flex-1 basis-40 font-semibold" : "min-w-0 flex-1 basis-40"}>
              {b.title}{day.isEventDay && STATE[b.state] && <span className="font-normal text-muted-foreground"> · {STATE[b.state]}</span>}
            </p>
          </Row>
        ))}
      </Rows>
    </Section>
  );
}

export function BeforeYouCome({ text }: { text: string | null }) {
  if (!text) return null;
  return <Section title="Before you come"><p className="max-w-prose py-3 whitespace-pre-line wrap-anywhere">{text}</p></Section>;
}
