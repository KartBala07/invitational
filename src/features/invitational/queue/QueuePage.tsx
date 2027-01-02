import { cn } from "cn";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { CheckIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { matchName } from "../../../../convex/invLib/matches";
import { CircuitChip } from "../shared/Circuit";
import { messageFor } from "../shared/errors";
import { Confirm, Empty, Page, Section } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { Waiting } from "../shared/Waiting";
import { useConnection } from "../shared/useConnection";
import { isOrganizer, useMe } from "../shared/useMe";
import { JumpPanel } from "./JumpPanel";
import { ReadyTeams } from "./ReadyTeams";
import { SwapTeam } from "./SwapTeam";

type Queue = FunctionReturnType<typeof api.invQueue.state>;
type Match = NonNullable<Queue["queuing"]>;
type Team = NonNullable<Match["red"][number]>;
type Ask = { title: string; body: string; action: string; run: () => void };

/** Long enough to notice that the screen changed under your thumb, short enough not to get in the way. */
const SETTLE_MS = 800;

/**
 * True just after the queue moved. The version check stops two taps on the same
 * screen. This stops a tap that was meant for the screen a moment before.
 */
function useJustMoved(version: number | undefined) {
  const seen = useRef<number | undefined>(undefined);
  const movedAt = useRef(-Infinity);
  useEffect(() => {
    if (seen.current !== undefined && seen.current !== version) movedAt.current = performance.now();
    seen.current = version;
  }, [version]);
  return useCallback(() => performance.now() - movedAt.current < SETTLE_MS, []);
}

/** The teams really in a match. Its other places are empty. */
const teamsOf = (match: Match | null) => (match ? [...match.red, ...match.blue].filter((t) => t !== null) : []);
const numbers = (teams: Team[]) => teams.map((t) => t.n).join(", ");

export default function QueuePage() {
  const queue = useQuery(api.invQueue.state, {});
  const trouble = useConnection();
  if (queue === undefined) return <Waiting />;
  return <QueueScreen queue={queue} trouble={trouble} />;
}

function QueueScreen({ queue, trouble }: { queue: Queue; trouble: string | null }) {
  const { version, onField, queuing, next, finished, hasMatches, canUndo } = queue;
  const organizer = isOrganizer(useMe());
  const justMoved = useJustMoved(version);
  const { act, busy, error, setError } = useAct();
  const callNext = useMutation(api.invQueue.callNext);
  const undo = useMutation(api.invQueue.undo);
  const skip = useMutation(api.invQueue.skip);
  const jump = useMutation(api.invQueue.jump);
  const setHere = useMutation(api.invQueue.setHere).withOptimisticUpdate((store, { matchOrder, team, here }) => {
    const now = store.getQuery(api.invQueue.state, {});
    if (now?.queuing?.order !== matchOrder) return;
    const change = (t: Team | null) => (t?.n === team ? { ...t, here } : t);
    store.setQuery(api.invQueue.state, {}, { ...now, queuing: { ...now.queuing, red: now.queuing.red.map(change), blue: now.queuing.blue.map(change) } });
  });
  // A note belongs to one version of the queue, so it goes away when the queue moves on.
  const [note, setNote] = useState<{ text: string; version: number } | null>(null);
  const [asking, setAsking] = useState<Ask | null>(null);
  const [jumping, setJumping] = useState(false);
  const [swapping, setSwapping] = useState<number | null>(null); // the match it is open for, so it closes when the queue moves

  const playing = teamsOf(queuing);
  const missing = playing.filter((t) => !t.here);

  function ready(): boolean {
    setError(null);
    if (!justMoved()) return true;
    setNote({ text: "The queue just moved. Check it, then tap again.", version });
    return false;
  }
  async function step(work: () => Promise<{ moved: boolean; message: string | null; version: number }>, done: string | null) {
    setNote(null);
    const result = await act(work);
    const text = result && (result.moved ? done : result.message);
    if (text) setNote({ text, version: result.version });
  }
  function tapCall() {
    if (!ready()) return;
    const without = queuing && missing.length > 0
      ? `${matchName(queuing.label)} went to the field without ${numbers(missing)}. If that's wrong, tap Undo.` : null;
    void step(() => callNext({ version }), without);
  }
  function tapHere(order: number, team: number, here: boolean) {
    if (!ready()) return;
    setNote(null);
    // Not through useAct: a quick tap on the next team must not be ignored while this one is being saved.
    setHere({ matchOrder: order, team, here }).catch((e: unknown) => setError(messageFor(e)));
  }
  function askSkip(match: Match) {
    if (!ready()) return;
    const following = next.find((m) => m.order !== onField?.order);
    setAsking({
      title: `Skip ${matchName(match.label)}?`,
      body: `${following ? `${matchName(following.label)} will queue now` : "No match will be left to queue"}. To come back to ${matchName(match.label)}, use Jump to a match.`,
      action: `Skip ${matchName(match.label)}`,
      run: () => void step(() => skip({ version }), null),
    });
  }

  const message = trouble ?? error ?? (note && note.version >= version ? note.text : null)
      ?? (queuing ? (missing.length > 0 ? `Not here yet: ${numbers(missing)}. You can still call the next match.` : "Everyone is here.") : "");

  return (
    // Room at the end of the page for the bar, which never moves.
    <div className="bar-space flex flex-col">
      <Page title="Queue">
        <div className="mb-4 flex min-h-14 flex-wrap items-center justify-between gap-x-3">
          <p><span className="text-muted-foreground">On the field</span> <span className="font-semibold">{onField ? matchName(onField.label) : "No match"}</span></p>
          {onField && <Alliances match={onField} />}
        </div>

        <section aria-label="Now queuing" className="panel mb-8 p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">Now queuing</p>
              {queuing && <h2 key={queuing.order} className="animate-in text-4xl font-semibold tracking-tight duration-300 wrap-anywhere fade-in slide-in-from-bottom-3">{matchName(queuing.label)}</h2>}
              {queuing && <p className="mt-1 font-medium">{playing.length - missing.length} of {playing.length} here</p>}
            </div>
            {queuing && <CircuitChip here={[...queuing.red, ...queuing.blue].map((t) => t && t.here)} className="w-26 flex-none drop-shadow-lg" />}
          </div>
          {queuing ? (
            <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              {(["red", "blue"] as const).map((side) => (
                <div key={side} className="min-w-0">
                  <h3 className={`mb-2 text-sm font-semibold ${side === "red" ? "text-alliance-red" : "text-alliance-blue"}`}>{side === "red" ? "Red" : "Blue"}</h3>
                  {queuing[side].every((t) => t === null) ? <p className="text-sm text-muted-foreground">No {side} teams in this match.</p> : (
                    <ul className="grid gap-2">
                      {queuing[side].map((team, i) => (team
                        ? <TeamTile key={team.n} team={team} side={side} onTap={(here) => tapHere(queuing.order, team.n, here)} />
                        : <li key={i} className="flex min-h-9 items-center px-3 text-sm text-muted-foreground">{side === "red" ? "Red" : "Blue"} {i + 1} is empty</li>))}
                    </ul>
                  )}
                </div>
              ))}
              <div className="sm:col-span-2">
                <Button variant="ghost" className="-ml-3" aria-expanded={swapping === queuing.order} onClick={() => setSwapping(swapping === queuing.order ? null : queuing.order)}>Change a team</Button>
                {swapping === queuing.order && (
                  <SwapTeam key={version} match={queuing} version={version} busy={busy} step={(work, done) => { if (ready()) void step(work, done); }} />
                )}
              </div>
            </div>
          ) : (
            <Empty>
              {!hasMatches ? "There are no matches yet. Mark teams ready below, then make the first match."
                : next[0] ? `Nothing is queuing. Tap Call next match to queue ${matchName(next[0].label)}.`
                  : finished ? "Every match has been called. To play more, make one from the ready teams below."
                    : onField ? `No matches are left to queue. When ${matchName(onField.label)} leaves the field, tap Call next match to finish.`
                      : "Nothing is queuing, and no matches are left."}
              {!hasMatches && organizer && <Link to="/app/matches" className="flex min-h-11 items-center underline">Or paste a match list</Link>}
            </Empty>
          )}
        </section>

        <Section title="Next">
          {/* Always three rows high, so the buttons below stay where they are near the end of the day. */}
          <ul className="min-h-42 divide-y">
            {next.map((m) => (
              <li key={m.order} className="flex min-h-14 flex-wrap items-center justify-between gap-x-3"><span className="font-medium">{matchName(m.label)}</span><Alliances match={m} /></li>
            ))}
            {next.length === 0 && <li className="flex h-14 items-center text-muted-foreground">No more matches</li>}
          </ul>
        </Section>

        <ReadyTeams />

        {hasMatches && (
          <Section title="Change the order">
            <div className="flex flex-wrap gap-2 py-3">
              <Button variant="outline" disabled={!queuing || busy} onClick={() => queuing && askSkip(queuing)}>Skip this match</Button>
              <Button variant="outline" aria-expanded={jumping} onClick={() => setJumping(!jumping)}>Jump to a match</Button>
            </div>
            {jumping && (
              <JumpPanel
                busy={busy} taken={[onField?.order, queuing?.order]}
                onPick={(to, after) => {
                  if (!ready()) return;
                  setAsking({
                    title: `Jump to ${matchName(to.label)}?`,
                    body: `It will queue now${onField ? `, and ${matchName(onField.label)} stays on the field` : ""}. ${after ? `${matchName(after)} comes after it.` : "No match comes after it."}`,
                    action: `Jump to ${matchName(to.label)}`,
                    run: () => { setJumping(false); void step(() => jump({ version, to: to.order }), null); },
                  });
                }}
              />
            )}
          </Section>
        )}
      </Page>

      <div data-own-tap-guard className="bottom-bar bg-background">
        <div className="mx-auto max-w-6xl px-4 py-2.5">
          <div className="mb-2 flex min-h-12 items-center justify-between gap-3">
            <p role="status" className={`min-w-0 text-sm wrap-anywhere ${trouble ? "font-medium text-attention" : error ? "text-destructive" : ""}`}>{message}</p>
            <Button
              variant="outline" disabled={!canUndo || busy}
              onClick={() => { if (ready()) void step(() => undo({ version }), "Took back the last step."); }}
            >
              Undo
            </Button>
          </div>
          <Button size="lg" className="w-full text-lg" disabled={busy || (finished && next.length === 0) || !hasMatches} onClick={tapCall}>
            {busy ? "Saving…" : "Call next match"}
          </Button>
        </div>
      </div>

      <Confirm
        open={asking !== null} title={asking?.title ?? ""} body={asking?.body} action={asking?.action ?? ""}
        onConfirm={() => asking?.run()} onClose={() => setAsking(null)}
      />
    </div>
  );
}

const Alliances = ({ match }: { match: Match }) => (
  <p className="text-right text-sm leading-5 tabular-nums">
    {(["red", "blue"] as const).filter((side) => match[side].some(Boolean)).map((side) => (
      <span key={side} className="block">
        <span className={side === "red" ? "text-alliance-red" : "text-alliance-blue"}>{side === "red" ? "Red" : "Blue"}</span> {match[side].flatMap((t) => (t ? [t.n] : [])).join(" ")}
      </span>
    ))}
  </p>
);

/** The whole tile is the button. Every tile is the same height whatever the name, so nothing moves under a thumb. */
function TeamTile({ team, side, onTap }: { team: Team; side: "red" | "blue"; onTap: (here: boolean) => void }) {
  return (
    <li>
      <button
        type="button" aria-pressed={team.here} aria-label={`Here: team ${team.n}`} title={team.name} onClick={() => onTap(!team.here)}
        className={cn("flex h-17 w-full items-center gap-3 rounded-xl border px-3 text-left transition outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px max-[20rem]:h-auto max-[20rem]:min-h-17 max-[20rem]:flex-wrap max-[20rem]:py-2",
          team.here ? "border-here-border bg-here" : "hover:bg-muted")}
      >
        <span aria-hidden="true" className={`h-10 w-1.25 shrink-0 rounded-full ${side === "red" ? "bg-alliance-red" : "bg-alliance-blue"}`} />
        <span className="min-w-0 flex-1">
          <span className="block text-xl leading-6 font-semibold tabular-nums">{team.n}</span>
          <span className="line-clamp-2 text-sm leading-4 wrap-anywhere text-muted-foreground">{team.name}</span>
        </span>
        <span className="text-sm font-medium">{team.here ? "Here" : "Not yet"}</span>
        <span aria-hidden="true" className={cn("grid size-6 shrink-0 place-items-center rounded-md border-[1.5px] transition-colors", team.here ? "border-lime bg-lime text-black" : "border-input text-transparent")}><CheckIcon className="size-4" /></span>
      </button>
    </li>
  );
}
