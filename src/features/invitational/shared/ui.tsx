import { cn } from "cn";
import { createContext, useContext, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** What the header already shows, so a page doesn't say its own name twice. Still read aloud. */
export const HeaderTitle = createContext<{ title?: string | undefined }>({});

/** A page: one heading, an optional line under it, and its main actions. */
export function Page({ title, note, actions, children }: { title: string; note?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} · Citrus Invitational HQ`; }, [title]);
  const header = useContext(HeaderTitle);
  const repeats = header.title === title && "max-md:min-[20rem]:sr-only";
  return (
    <div className="mx-auto w-full max-w-6xl animate-in px-4 py-4 duration-300 fade-in slide-in-from-bottom-2 sm:py-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className={cn("text-2xl font-semibold tracking-tight text-balance wrap-anywhere", repeats)}>{title}</h1>
          {note && <p className="max-w-prose text-sm text-muted-foreground wrap-anywhere">{note}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function Section({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-8">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b">
        <h2 className="font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** Plain rows with thin lines. */
export const Rows = ({ className, ...props }: ComponentProps<"ul">) => <ul className={cn("divide-y border-b", className)} {...props} />;
export function Row({ className, attention, ...props }: ComponentProps<"li"> & { attention?: boolean }) {
  return (
    <li
      className={cn("flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 py-2.5 wrap-anywhere", attention && "-mx-2 rounded-sm bg-attention-bg px-2", className)}
      {...props}
    />
  );
}

/** Status in words. Color only when someone must act. */
export function Status({ attention, children }: { attention?: boolean; children: ReactNode }) {
  return <span className={attention ? "font-medium text-attention" : "text-muted-foreground"}>{children}</span>;
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-muted-foreground">{children}</p>;
/** A link can be dead for a minute before the browser notices, so after a few seconds this says what to check. */
export function Loading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(timer);
  }, []);
  return <p className="p-4 text-muted-foreground" role="status">{slow ? "Still loading. Check this phone's connection." : "Loading…"}</p>;
}

/** Read out by screen readers when it appears. */
export function Notice({ kind = "error", children }: { kind?: "error" | "ok"; children: ReactNode }) {
  if (!children) return null;
  return (
    <p role={kind === "error" ? "alert" : "status"} className={cn("my-3 border-l-4 py-2 pl-3", kind === "error" ? "border-destructive text-destructive" : "border-primary")}>
      {children}
    </p>
  );
}

/** A labelled input. Pass `children` to use a different control with the given id. */
export function Field({ label, hint, children, ...input }: { label: string; hint?: string; children?: (id: string) => ReactNode } & Omit<ComponentProps<typeof Input>, "children" | "id">) {
  const id = useId();
  return (
    <div className="mb-4">
      <Label htmlFor={id} className="mb-1.5 text-base">{label}</Label>
      {children ? children(id) : <Input id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...input} />}
      {hint && <p id={`${id}-hint`} className="mt-1 text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

/**
 * Trap for form-filling bots: people never see or reach it.
 * If `name` arrives filled in, the server pretends to accept and saves nothing.
 */
export function TrapField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
      <label>Website<input type="text" tabIndex={-1} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} /></label>
    </div>
  );
}

/** Ask before something that is hard to take back. */
export function Confirm({ open, title, body, action, onConfirm, onClose }: {
  open: boolean; title: string; body?: ReactNode; action: string; onConfirm: () => void; onClose: () => void;
}) {
  const done = useRef(false);
  // Keep the words while the dialog fades out.
  const [shown, setShown] = useState({ title, body, action });
  if (open && (shown.title !== title || shown.body !== body || shown.action !== action)) setShown({ title, body, action });
  useEffect(() => { if (open) done.current = false; }, [open]);
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{shown.title}</AlertDialogTitle>
          {shown.body && <AlertDialogDescription>{shown.body}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => { if (!done.current) { done.current = true; onConfirm(); onClose(); } }}>{shown.action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
