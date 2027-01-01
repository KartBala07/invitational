import { useQuery } from "convex/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "../../../../convex/_generated/api";
import { matchName } from "../../../../convex/invLib/matches";
import { nextAfter } from "../../../../convex/invLib/queue";
import { Field, Loading } from "../shared/ui";

type Choice = { order: number; label: string; skipped: boolean; played: boolean };

/** Loads the whole match list, so it is only on the page while someone is choosing. */
export function JumpPanel({ taken, busy, onPick }: {
  /** On the field, then queuing: nowhere to jump. */
  taken: [number | undefined, number | undefined]; busy: boolean; onPick: (to: Choice, after: string | undefined) => void;
}) {
  const choices = useQuery(api.invQueue.choices, {});
  const [chosen, setChosen] = useState("");
  if (!choices) return <Loading />;
  const open = choices.filter((m) => !taken.includes(m.order));
  const to = open.find((m) => String(m.order) === chosen);
  const after = to && nextAfter(choices, to.order, taken[0]);
  return (
    <div className="max-w-sm">
      <Field label="Match to queue now">
        {(id) => (
          <NativeSelect id={id} className="w-full" value={to ? chosen : ""} onChange={(e) => setChosen(e.target.value)}>
            <NativeSelectOption value="">Choose a match</NativeSelectOption>
            {open.map((m) => <NativeSelectOption key={m.order} value={m.order}>{matchName(m.label)}{m.skipped ? " (skipped)" : m.played ? " (played)" : ""}</NativeSelectOption>)}
          </NativeSelect>
        )}
      </Field>
      <Button variant="outline" disabled={!to || busy} onClick={() => to && onPick(to, choices.find((m) => m.order === after)?.label)}>Jump</Button>
    </div>
  );
}
