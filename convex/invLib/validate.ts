/** Pure input checks. Each returns a clean value or a message that is safe to show. */
export type Checked<T> = { ok: true; value: T } | { ok: false; message: string };
const ok = <T>(value: T): Checked<T> => ({ ok: true, value });
const bad = (message: string): { ok: false; message: string } => ({ ok: false, message });

// Control characters and the direction overrides that can disguise text.
const UNSAFE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

export function cleanText(raw: string, label: string, max: number, min = 1): Checked<string> {
  if (raw.length > max * 4) return bad(`${label} is too long.`);
  const value = raw.normalize("NFC").replace(UNSAFE, "").replace(/\r\n?/g, "\n").trim();
  if (value.length < min) return bad(`${label} is needed.`);
  if ([...value].length > max) return bad(`${label} can be at most ${max} characters.`);
  return ok(value);
}

/** One line: newlines and tabs become spaces. */
export function cleanLine(raw: string, label: string, max: number, min = 1): Checked<string> {
  return cleanText(raw.slice(0, max * 4 + 1).replace(/\s+/g, " "), label, max, min);
}

export function cleanWhole(value: number, label: string, min: number, max: number): Checked<number> {
  if (!Number.isInteger(value) || value < min || value > max) {
    return bad(`${label} must be a whole number from ${min} to ${max}.`);
  }
  return ok(value);
}

export const MAX_TEAM_NUMBER = 99999;
export const cleanTeamNumber = (value: number) => cleanWhole(value, "Team number", 1, MAX_TEAM_NUMBER);

export function cleanEmail(raw: string): Checked<string> {
  const value = raw.trim();
  if (value.length > 254 || !/^[^\s@<>"',;:()[\]\\]+@[^\s@<>"',;:()[\]\\]+\.[^\s@.]{2,}$/.test(value)) {
    return bad("Enter an email address like name@example.com.");
  }
  return ok(value);
}

export function cleanPhone(raw: string): Checked<string> {
  const value = raw.trim().replace(/\s+/g, " ");
  const digits = value.replace(/\D/g, "").length;
  if (value.length > 30 || !/^[+()\-. \dxX]+$/.test(value) || digits < 7 || digits > 20) {
    return bad("Enter a phone number, like 555-0100.");
  }
  return ok(value);
}
