import { useMutation } from "convex/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "../../../../convex/_generated/api";
import { PLACES, type Place } from "../../../../convex/invLib/matches";
import { Field, Notice } from "../shared/ui";
import { useAct } from "../shared/useAct";
import { matchesPlayed } from "../shared/words";
import type { Ready } from "./ReadyTeams";

/** Put the next match together. It starts from the suggestion, and nothing is saved until someone taps the button. */
export function MakeMatch({ ready, onDone, onClose }: { ready: Ready; onDone: (message: string) => void; onClose: () => void }) {
  const make = useMutation(api.invReady.makeMatch);
  const { act, busy, error } = useAct();
  const suggested = (): Place[] => PLACES.map((_, i) => ready.suggested[i] ?? null);
  const [places, setPlaces] = useState<Place[]>(suggested);
  const [changed, setChanged] = useState<string | null>(null);
  const free = ready.teams.filter((t) => t.readyAt !== null && !t.busy);
  const taken = places.filter((n) => n !== null && !free.some((t) => t.number === n));
  const unused = free.filter((t) => !places.includes(t.number));

  function put(at: number, team: Place) {
    setChanged(null);
    // Choosing a team that already has a place swaps the two.
    setPlaces(places.map((n, i) => (i === at ? team : team !== null && n === team ? places[at] ?? null : n)));
  }
  async function save() {
    setChanged(null);
    const result = await act(() => make({ teams: places }));
    if (!result) return;
    if (result.status === "saved") return onDone(`Match ${result.label} is added: ${places.filter((n) => n !== null).join(", ")}.`);
    setChanged(result.message);
    setPlaces((now) => now.map((n) => (n !== null && result.gone.includes(n) ? null : n)));
  }
  return (
    <form className="panel my-4 p-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h3 className="text-lg font-semibold">Match {ready.nextLabel}</h3>
      <p className="mb-4 text-sm text-muted-foreground">Ready teams in turn. Choose a team that's already in to swap the two.</p>
      <div className="grid grid-cols-2 gap-x-4">
        {[0, 3].map((side) => (
          <div key={side}>
            {[0, 1, 2].map((i) => side + i).map((i) => (
              <Field key={i} label={PLACES[i]!}>
                {(id) => (
                  <NativeSelect id={id} className="w-full" value={places[i] ?? ""} onChange={(e) => put(i, e.target.value === "" ? null : Number(e.target.value))}>
                    <NativeSelectOption value="">Empty</NativeSelectOption>
                    {places[i] != null && taken.includes(places[i]) && <NativeSelectOption value={places[i]}>{places[i]}, taken</NativeSelectOption>}
                    {free.map((t) => <NativeSelectOption key={t.number} value={t.number}>{t.number}, {matchesPlayed(t.played)}</NativeSelectOption>)}
                  </NativeSelect>
                )}
              </Field>
            ))}
          </div>
        ))}
      </div>
      {unused.length > 0 && <p className="mb-3 text-sm text-muted-foreground">Also ready: {unused.map((t) => t.number).join(", ")}.</p>}
      <Notice>{error ?? changed ?? (taken.length > 0 ? `${taken.join(", ")} ${taken.length === 1 ? "isn't" : "aren't"} free any more. Someone else changed the list.` : null)}</Notice>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || places.every((n) => n === null)}>{busy ? "Saving…" : `Add match ${ready.nextLabel}`}</Button>
        {(changed !== null || taken.length > 0) && <Button variant="outline" disabled={busy} onClick={() => { setChanged(null); setPlaces(suggested()); }}>Suggest again</Button>}
        <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
