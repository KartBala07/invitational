import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Confirm, Notice } from "../shared/ui";
import { useAct } from "../shared/useAct";

type Pit = { pit?: string; evenIfPitTaken?: boolean };
type Answer = { pitTaken: { pit: string; by: number[] } } | null;

/** Check a team in, and give it a pit in the same tap. The pit box can stay blank. */
export function CheckInButton({ number, pit, send, onDone, label, variant, children }: {
  number: number; /** The pit it already has. */ pit: string | null; send: (pit: Pit) => Promise<Answer>; onDone?: () => void;
  label?: string; variant?: "outline"; children: ReactNode;
}) {
  const { act, busy, error } = useAct();
  const [typed, setTyped] = useState<string | null>(null);
  const [taken, setTaken] = useState<{ pit: string; by: number[] } | null>(null);
  const save = async (evenIfPitTaken: boolean) => {
    const answer = await act(() => send(typed?.trim() ? { pit: typed, ...(evenIfPitTaken ? { evenIfPitTaken } : {}) } : {}));
    if (answer === undefined) return; // it failed, and the message says why
    if (answer) setTaken(answer.pitTaken);
    else onDone?.();
  };
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
      <Input aria-label={`Pit for team ${number} (optional)`} placeholder="Pit" autoComplete="off" autoCapitalize="characters" maxLength={20} className="w-20" value={typed ?? pit ?? ""} onChange={(e) => setTyped(e.target.value)} />
      <Button type="submit" {...(variant ? { variant } : {})} disabled={busy} aria-label={label}>{busy ? "Saving…" : children}</Button>
      {error && <div className="w-full"><Notice>{error}</Notice></div>}
      <Confirm
        open={taken !== null} title={`Pit ${taken?.pit ?? ""} is taken`} action="Use it anyway" onClose={() => setTaken(null)} onConfirm={() => void save(true)}
        body={`Team ${taken?.by.join(" and ") ?? ""} has it. Nothing is saved yet. Cancel to choose another pit.`}
      />
    </form>
  );
}
