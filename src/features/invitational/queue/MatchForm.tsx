import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Field, Notice } from "../shared/ui";
import { useAct } from "../shared/useAct";

export type MatchValues = { label: string; red: number[]; blue: number[] };

/** Fields for one match, to add or change it. */
export function MatchForm({ start, action, children, onSave, onClose }: {
  start?: MatchValues; action: string; children?: ReactNode; onSave: (values: MatchValues) => Promise<unknown>; onClose: () => void;
}) {
  const [label, setLabel] = useState(start?.label ?? "");
  const [teams, setTeams] = useState(() => (start ? [...start.red, ...start.blue].map(String) : Array<string>(6).fill("")));
  const { act, busy, error, setError } = useAct();

  async function submit() {
    if (!teams.every((t) => /^\d{1,5}$/.test(t.trim()))) {
      setError("Fill in six team numbers: three red and three blue.");
      return;
    }
    const all = teams.map(Number);
    const saved = await act(async () => { await onSave({ label, red: all.slice(0, 3), blue: all.slice(3) }); return true; });
    if (saved) onClose();
  }

  return (
    <form className="w-full py-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="max-w-40"><Field label="Match number" required value={label} onChange={(e) => setLabel(e.target.value)} /></div>
      <div className="grid grid-cols-3 gap-x-3 sm:grid-cols-6">
        {teams.map((team, i) => (
          <Field
            key={i} label={`${i < 3 ? "Red" : "Blue"} ${(i % 3) + 1}`} inputMode="numeric" maxLength={5} required value={team}
            onChange={(e) => setTeams(teams.map((t, j) => (j === i ? e.target.value : t)))}
          />
        ))}
      </div>
      {children}
      <Notice>{error}</Notice>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : action}</Button>
        <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
