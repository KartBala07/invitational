import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Page } from "../shared/ui";

export const ROLE_NAMES = { owner: "Owner", organizer: "Organizer", queuer: "Queuer or volunteer" } as const;

export const Entering = () => <Page title="Signing you in"><p role="status">One moment…</p></Page>;

/** Name, email and a new password, for the two ways to make an account. */
export function NewAccountFields({ startName = "" }: { startName?: string }) {
  return (
    <>
      <Field label="Your name" name="name" autoComplete="name" maxLength={60} defaultValue={startName} required />
      <Field label="Email" name="email" type="email" autoComplete="username" maxLength={254} required />
      <NewPasswordField label="Password" />
    </>
  );
}

export function NewPasswordField({ label }: { label: string }) {
  return (
    <Field label={label} name="newPassword" type="password" autoComplete="new-password" minLength={12} maxLength={100} required
      hint="At least 12 characters. A few random words work well." />
  );
}

/** Read one text field of a submitted form. */
export function textOf(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/** A link or code that can't be shown again. */
export function ShownOnce({ label, value, children, onDone }: { label: string; value: string; children?: ReactNode; onDone: () => void }) {
  const id = useId();
  const [said, setSaid] = useState("");
  const box = useRef<HTMLDivElement>(null);
  // It can appear far from the button that made it.
  useEffect(() => { box.current?.scrollIntoView?.({ block: "center" }); }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setSaid("Copied.");
    } catch {
      setSaid("Your browser blocked copying. Select the text and copy it yourself.");
    }
  };
  return (
    <div ref={box} className="my-4 border-l-4 border-primary py-2 pl-3">
      <label htmlFor={id} className="font-medium wrap-anywhere">{label}</label>
      <div className="mt-2 flex flex-wrap gap-2">
        <Input id={id} readOnly value={value} className="min-w-0 flex-1 basis-60 font-mono" onFocus={(e) => e.currentTarget.select()} />
        <Button onClick={() => void copy()}>Copy</Button>
        <Button variant="outline" onClick={onDone}>Done</Button>
      </div>
      <p role="status" className="mt-1 min-h-6 text-sm">{said}</p>
      <p>Copy it now. It won't be shown again.</p>
      {children}
    </div>
  );
}
