import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { matchName } from "../../../../convex/invLib/matches";
import { messageFor } from "../shared/errors";
import { Confirm, Empty, Loading, Page, Section } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { useConnection } from "../shared/useConnection";
import { isOrganizer, useMe } from "../shared/useMe";
import { JumpPanel } from "./JumpPanel";

type Queue = FunctionReturnType<typeof api.invQueue.state>;
type Match = NonNullable<Queue["queuing"]>;
type Team = Match["red"][number];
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

const numbers = (teams: Team[]) => teams.map((t) => t.n).join(", ");
const missingFrom = (match: Match | null) => (match ? [...match.red, ...match.blue].filter((t) => !t.here) : []);

export default function QueuePage() {
  const queue = useQuery(api.invQueue.state, {});
  const trouble = useConnection();
  if (queue === undefined) return trouble ? <p role="status" className="p-4 font-medium text-attention">{trouble}</p> : <Loading />;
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
    const change = (t: Team) => (t.n === team ? { ...t, here } : t);
    store.setQuery(api.invQueue.state, {}, { ...now, queuing: { ...now.queuing, red: now.queuing.red.map(change), blue: now.queuing.blue.map(change) } });
  });
  // A note belongs to one version of the queue, so it goes away when the queue moves on.
  const [note, setNote] = useState<{ text: string; version: number } | null>(null);
  const [asking, setAsking] = useState<Ask | null>(null);
  const [jumping, setJumping] = useState(false);

  const missing = missingFrom(queuing);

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
      ?? (queuing ? (missing.length > 0 ? `Not here yet: ${numbers(missing)}. You can still call the next match.` : "All six teams are here.") : "");

  return (
    // Room at the end of the page for the bar, which never moves.
    <div className="bar-space flex flex-col">
      <Page title="Queue">
        <div className="mb-4 flex min-h-14 flex-wrap items-center justify-between gap-x-3 border-y">
          <p><span className="block text-sm text-muted-foreground">On the field</span>{onField ? matchName(onField.label) : "No match"}</p>
          {onField && <Alliances match={onField} />}
        </div>

        <section aria-label="Now queuing" className="mb-6">
          <p className="text-sm font-medium">Now queuing</p>
          {queuing ? (
            <>
              <h2 className="text-4xl font-bold tracking-tight wrap-anywhere">{matchName(queuing.label)}</h2>
              <div className="gap-x-8 sm:grid sm:grid-cols-2">
                {(["red", "blue"] as const).map((side) => (
                  <div key={side}>
                    <h3 className={`flex h-8 items-end border-b-2 pb-1 font-semibold ${side === "red" ? "border-alliance-red text-alliance-red" : "border-alliance-blue text-alliance-blue"}`}>
                      {side === "red" ? "Red" : "Blue"}
                    </h3>
                    <ul className="divide-y">
                      {queuing[side].map((team) => <TeamRow key={team.n} team={team} onTap={(here) => tapHere(queuing.order, team.n, here)} />)}
                    </ul>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <Empty>
              {!hasMatches ? "There are no matches yet. " + (organizer ? "" : "Ask an organizer to add them.")
                : finished ? "Every match has been called. That's the end of the day."
                  : onField ? `No matches are left to queue. When ${matchName(onField.label)} leaves the field, tap Call next match to finish.`
                    : `Nothing is queuing yet. Tap Call next match to start with ${next[0] ? matchName(next[0].label) : "the first match"}.`}
              {!hasMatches && organizer && <Link to="/app/matches" className="inline-flex min-h-11 items-center underline">Add the match list</Link>}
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
        <div className="mx-auto max-w-4xl px-4 py-2.5">
          <div className="mb-2 flex min-h-12 items-center justify-between gap-3">
            <p role="status" className={`min-w-0 text-sm wrap-anywhere ${trouble ? "font-medium text-attention" : error ? "text-destructive" : ""}`}>{message}</p>
            <Button
              variant="outline" disabled={!canUndo || busy}
              onClick={() => { if (ready()) void step(() => undo({ version }), "Took back the last step."); }}
            >
              Undo
            </Button>
          </div>
          <Button size="lg" className="w-full text-lg" disabled={busy || finished || !hasMatches} onClick={tapCall}>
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
    {(["red", "blue"] as const).map((side) => (
      <span key={side} className="block">
        <span className={side === "red" ? "text-alliance-red" : "text-alliance-blue"}>{side === "red" ? "Red" : "Blue"}</span> {match[side].map((t) => t.n).join(" ")}
      </span>
    ))}
  </p>
);

/** Every row is the same height whatever the name, so the buttons never move. */
function TeamRow({ team, onTap }: { team: Team; onTap: (here: boolean) => void }) {
  return (
    <li className="flex h-14 items-center gap-3 max-[20rem]:h-auto max-[20rem]:flex-wrap max-[20rem]:py-2">
      <div className="w-22 shrink-0">
        <p className="text-xl leading-6 font-semibold tabular-nums">{team.n}</p>
        <p className={`text-sm leading-5 ${team.here ? "text-muted-foreground" : "font-medium text-attention"}`}>{team.here ? "Here" : "Not here yet"}</p>
      </div>
      <p className="line-clamp-3 min-w-0 flex-1 text-sm leading-tight wrap-anywhere max-[20rem]:order-last max-[20rem]:basis-full" title={team.name}>{team.name}</p>
      <Button
        variant={team.here ? "secondary" : "outline"} className="h-12 w-24 text-base"
        aria-pressed={team.here} aria-label={`Here: team ${team.n}`} onClick={() => onTap(!team.here)}
      >
        {team.here ? "✓ Here" : "Here"}
      </Button>
    </li>
  );
}
