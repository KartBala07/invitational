import { cn } from "cn";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

export { useLast, useMinute } from "../shared/useMinute";

/** A choice you tap on or off. */
export function Toggle({ on, onChange, children }: { on: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <Button type="button" variant="outline" aria-pressed={on} className={cn("max-w-full text-base whitespace-normal", on && "border-primary bg-attention-bg font-semibold text-attention")} onClick={() => onChange(!on)}>
      {children}{on && <span aria-hidden="true">✓</span>}
    </Button>
  );
}
