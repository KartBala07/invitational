import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "../../../../convex/_generated/api";
import { PLACES } from "../../../../convex/invLib/matches";
import { Field, Loading } from "../shared/ui";

type Match = NonNullable<FunctionReturnType<typeof api.invQueue.state>["queuing"]>;
type Moved = FunctionReturnType<typeof api.invQueue.changePlace>;
const EMPTY = "empty";

/** Put another team in one place of the match that's queuing. Only on the page while someone is choosing. */
export function SwapTeam({ match, version, busy, step }: {
  match: Match; version: number; busy: boolean; step: (work: () => Promise<Moved>, done: string) => void;
}) {
  const ready = useQuery(api.invReady.state, {});
  const change = useMutation(api.invQueue.changePlace);
  const [place, setPlace] = useState("");
  const [team, setTeam] = useState("");
  if (!ready) return <Loading />;
  const now = [...match.red, ...match.blue];
  const old = place === "" ? null : now[Number(place)];
  // Ready teams are first, in turn.
  const free = ready.teams.filter((t) => !t.busy || t.busy.where === "coming").filter((t) => !now.some((x) => x?.n === t.number));
  const save = () => {
    const next = team === EMPTY ? null : Number(team);
    const where = PLACES[Number(place)]!;
    step(() => change({ version, matchOrder: match.order, place: Number(place), team: next }), `${where} is now ${next ?? "empty"}.`);
  };
  return (
    <form className="mt-4 border-t pt-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Field label="Place to change">
          {(id) => (
            <NativeSelect id={id} className="w-full" required value={place} onChange={(e) => { setPlace(e.target.value); setTeam(""); }}>
              <NativeSelectOption value="">Choose a place</NativeSelectOption>
              {PLACES.map((name, i) => <NativeSelectOption key={name} value={i}>{name}: {now[i]?.n ?? "empty"}</NativeSelectOption>)}
            </NativeSelect>
          )}
        </Field>
        <Field label="Team to put there">
          {(id) => (
            <NativeSelect id={id} className="w-full" required disabled={place === ""} value={team} onChange={(e) => setTeam(e.target.value)}>
              <NativeSelectOption value="">Choose a team</NativeSelectOption>
              {old && <NativeSelectOption value={EMPTY}>No team, leave it empty</NativeSelectOption>}
              {free.map((t) => <NativeSelectOption key={t.number} value={t.number}>{t.number}, {t.readyAt !== null ? "ready" : t.isHere ? "here" : "not here yet"}</NativeSelectOption>)}
            </NativeSelect>
          )}
        </Field>
      </div>
      <Button type="submit" variant="outline" disabled={busy || place === "" || team === ""}>Change the team</Button>
    </form>
  );
}
