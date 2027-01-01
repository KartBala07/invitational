/** Pure time helpers. Pass the time in; never read the clock here. */
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export function isTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Minutes to add to UTC to get local time in `timeZone` at `at`. */
export function offsetMinutes(at: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric",
    }).formatToParts(at).map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>;
  const local = Date.UTC(parts.year!, parts.month! - 1, parts.day, parts.hour, parts.minute, parts.second);
  return Math.round((local - Math.floor(at / 1000) * 1000) / MINUTE);
}

export function isDate(date: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return false;
  const t = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!);
  return new Date(t).toISOString().slice(0, 10) === date;
}

/** The moment the wall clock in `timeZone` reads `minutes` past midnight on `date`. Handles DST days. */
export function zonedTime(date: string, minutes: number, timeZone: string): number {
  const asUtc = Date.parse(`${date}T00:00:00Z`) + minutes * MINUTE;
  const guess = asUtc - offsetMinutes(asUtc, timeZone) * MINUTE;
  return asUtc - offsetMinutes(guess, timeZone) * MINUTE;
}

/** Start and end (next midnight) of a local day. */
export function dayBounds(date: string, timeZone: string): { startsAt: number; endsAt: number } {
  return { startsAt: zonedTime(date, 0, timeZone), endsAt: zonedTime(date, 24 * 60, timeZone) };
}

/** Contacts are deleted this long after the event ends. */
export const CONTACT_RETENTION_MS = 30 * DAY;
