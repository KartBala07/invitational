import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import { Confirm, Field, Loading, Notice, Section } from "../shared/ui";
import { useAct } from "../shared/useAct";

const CLEAR_WORDS = "clear demo";

/** Owners only, at the end of Settings. */
export function DemoSection() {
  const demo = useQuery(api.invDemo.state, {});
  const load = useMutation(api.invDemo.load);
  const clear = useMutation(api.invDemo.clear);
  const { act, busy, error } = useAct();
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  if (!demo) return <Loading />;
  return (
    <Section title="Demo event">
      <div className="max-w-prose space-y-4 pt-4">
        {demo.isDemo ? (
          <form onSubmit={(e) => { e.preventDefault(); void act(async () => { await clear({ confirm: typed }); setTyped(""); }); }}>
            <p className="mb-4">This is the demo. Clearing it removes every team, match, schedule block, issue, shift, announcement and check-in, including any you added. Staff accounts and paired TVs stay. You can't undo this.</p>
            <Field label={`Type "${CLEAR_WORDS}" to confirm`} autoComplete="off" autoCapitalize="none" value={typed} onChange={(e) => setTyped(e.target.value)} />
            <Button type="submit" variant="destructive" disabled={busy || typed.trim().toLowerCase() !== CLEAR_WORDS}>{busy ? "Clearing…" : "Clear demo event"}</Button>
          </form>
        ) : demo.canLoad ? (
          <>
            <p>Fill the app with 15 made-up teams, 7 matches and a full practice day, so you can try everything.</p>
            <Button variant="outline" disabled={busy} onClick={() => setAsking(true)}>{busy ? "Loading…" : "Load demo event"}</Button>
          </>
        ) : <p>The demo only loads into an empty app. This one already has event information.</p>}
        <Notice>{error}</Notice>
      </div>
      <Confirm open={asking} title="Load the demo event?" body="The event date changes to today. You can clear the demo later." action="Load demo event"
        onClose={() => setAsking(false)} onConfirm={() => void act(() => load({}))} />
    </Section>
  );
}
