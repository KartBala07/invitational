import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { PLACES, placesOf, sidesOf, type MatchTeams } from "../../../../convex/invLib/matches";
import { Field, Notice } from "../shared/ui";
import { useAct } from "../shared/useAct";

export type MatchValues = MatchTeams;
/** What someone typed. Null is a place they left alone. */
export type MatchChanges = { label?: string; teams?: (number | null | "empty")[] };

/** A team number, null for an empty place, or undefined if it's neither. */
const read = (typed: string) => (/^[-–—]?$/.test(typed.trim()) ? null : /^\d{1,5}$/.test(typed.trim()) ? Number(typed) : undefined);

/** Fields for one match, to add or change it. */
export function MatchForm({ start, action, children, onSave, onClose }: {
  start?: MatchValues; action: string; children?: ReactNode; onSave: (values: MatchValues, changes: MatchChanges) => Promise<unknown>; onClose: () => void;
}) {
  // Only boxes someone typed in. The rest follow what's saved, so a colleague's fix isn't undone.
  const [typedLabel, setLabel] = useState<string>();
  const [typed, setTyped] = useState<(string | null)[]>(() => Array<string | null>(6).fill(null));
  const label = typedLabel ?? start?.label ?? "";
  const saved = start ? placesOf(start).map((n) => String(n ?? "")) : [];
  const teams = typed.map((t, i) => t ?? saved[i] ?? "");
  const { act, busy, error, setError } = useAct();

  async function submit() {
    const all = teams.map(read);
    if (!all.every((n) => n !== undefined)) return setError("Use team numbers only. Leave a place blank if it's empty.");
    if (all.every((n) => n === null)) return setError("Fill in at least one team.");
    const changes: MatchChanges = {
      ...(typedLabel === undefined ? {} : { label: typedLabel }),
      ...(typed.some((t) => t !== null) ? { teams: typed.map((t, i) => (t === null ? null : all[i] ?? "empty")) } : {}),
    };
    const done = await act(async () => { await onSave({ label, ...sidesOf(all) }, changes); return true; });
    if (done) onClose();
  }

  return (
    <form className="w-full py-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="max-w-40"><Field label="Match number" required value={label} onChange={(e) => setLabel(e.target.value)} /></div>
      <div className="grid grid-cols-3 gap-x-3 sm:grid-cols-6">
        {teams.map((team, i) => (
          <Field
            key={i} label={PLACES[i]!} inputMode="numeric" maxLength={5} value={team}
            onChange={(e) => setTyped(typed.map((t, j) => (j === i ? e.target.value : t)))}
          />
        ))}
      </div>
      <p className="-mt-2 mb-4 text-sm text-muted-foreground">Leave a place blank if no team plays there.</p>
      {children}
      <Notice>{error}</Notice>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : action}</Button>
        <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
