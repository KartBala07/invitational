import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { matchName } from "../../../../convex/invLib/matches";
import { useMinute } from "../eventday/parts";
import { messageFor } from "../shared/errors";
import { Empty, Notice, Row, Rows, Section } from "../shared/ui";
import { matchesPlayed } from "../shared/words";
import { MakeMatch } from "./MakeMatch";

export type Ready = FunctionReturnType<typeof api.invReady.state>;
type Team = Ready["teams"][number];

const BUSY = { onField: "on the field in", queuing: "queuing in", coming: "already in" };
function about(t: Team, now: number): string {
  const minutes = t.readyAt === null ? 0 : Math.max(0, Math.round((now - t.readyAt) / 60_000));
  const waited = minutes === 0 ? "ready just now" : `waiting ${minutes} min`;
  return `${matchesPlayed(t.played)}, ${t.busy ? `${BUSY[t.busy.where]} ${matchName(t.busy.label)}` : waited}`;
}
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** First come, first served: who is ready, whose turn it is, and the next match made from them. */
export function ReadyTeams() {
  const ready = useQuery(api.invReady.state, {});
  const setReady = useMutation(api.invReady.setReady);
  const now = useMinute();
  const [open, setOpen] = useState<"add" | "make" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (!ready) return null;
  const list = ready.teams.filter((t) => t.readyAt !== null);
  const others = ready.teams.filter((t) => t.readyAt === null && t.isHere);
  // Not through useAct: a quick tap on the next team must not be ignored while this one is being saved.
  const mark = (teamNumber: number, on: boolean) => {
    setError(null); setDone(null);
    setReady({ teamNumber, ready: on }).catch((e: unknown) => setError(messageFor(e)));
  };
  const toggle = (what: "add" | "make") => { setDone(null); setOpen(open === what ? null : what); };
  return (
    <Section title={`Ready teams${list.length > 0 ? ` (${list.length})` : ""}`}>
      <div className="flex flex-wrap gap-2 pt-3">
        <Button aria-expanded={open === "make"} disabled={ready.suggested.length === 0 && open !== "make"} onClick={() => toggle("make")}>Make the next match</Button>
        <Button variant="outline" aria-expanded={open === "add"} onClick={() => toggle("add")}>{open === "add" ? "Done" : "Mark teams ready"}</Button>
      </div>
      <Notice>{error}</Notice>
      <Notice kind="ok">{done}</Notice>
      {open === "make" && <MakeMatch ready={ready} onClose={() => setOpen(null)} onDone={(message) => { setOpen(null); setDone(message); }} />}
      {open === "add" && (others.length === 0
        ? <Empty>{list.length > 0 ? "Every team that's here is on the list." : "Check teams in first, on the Teams page. Then they show up here."}</Empty>
        : (
          <ul aria-label="Teams that are here" className="my-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {others.map((t) => (
              <li key={t.number}>
                <Button variant="outline" className="h-14 w-full flex-col items-start gap-0" aria-label={`Ready: team ${t.number}`} title={t.name} onClick={() => mark(t.number, true)}>
                  <span className="text-base leading-5 font-semibold tabular-nums">{t.number}</span>
                  <span className="text-xs leading-4 font-normal text-muted-foreground">{capital(matchesPlayed(t.played))}{t.busy && `, ${t.busy.where === "onField" ? "on field" : t.busy.where === "queuing" ? "queuing" : "has a match"}`}</span>
                </Button>
              </li>
            ))}
          </ul>
        ))}
      {list.length === 0 ? <Empty>No team is ready yet. Mark a team when it tells you it can play.</Empty> : (
        <Rows>
          {list.map((t) => (
            <Row key={t.number}>
              <div className="min-w-0 flex-1 basis-40">
                <p className="font-medium">{t.number} {t.name}</p>
                <p className="text-sm text-muted-foreground">{capital(about(t, now))}</p>
              </div>
              <Button variant="ghost" aria-label={`Take team ${t.number} off the ready list`} onClick={() => mark(t.number, false)}>Take off</Button>
            </Row>
          ))}
        </Rows>
      )}
    </Section>
  );
}
