import { cn } from "cn";
import { useState } from "react";

const CHOICES = [["light", "Light"], ["dark", "Dark"], ["system", "System"]] as const;
type Choice = (typeof CHOICES)[number][0];

function saved(): Choice {
  try {
    const value = localStorage.getItem("theme");
    return value === "light" || value === "dark" ? value : "system";
  } catch { return "system"; }
}

/** Light, dark, or the same as the device. public/theme.js does the painting, before the first draw too. */
export function ThemeSwitch() {
  const [choice, setChoice] = useState(saved);
  const pick = (next: Choice) => {
    setChoice(next);
    try { localStorage.setItem("theme", next); } catch { /* Storage is off, so it can't be kept. */ }
    window.dispatchEvent(new Event("themechange"));
  };
  return (
    <div role="group" aria-label="Theme" className="flex gap-0.5 rounded-lg bg-muted p-0.5">
      {CHOICES.map(([value, label]) => (
        <button
          key={value} type="button" aria-pressed={choice === value} onClick={() => pick(value)}
          className={cn("min-h-11 flex-1 rounded-md px-3 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            choice === value ? "bg-background text-foreground shadow-sm dark:bg-foreground/25" : "text-muted-foreground hover:text-foreground")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
