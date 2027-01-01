/** Show times in the event's time zone, whatever the phone is set to. */
export function clock(at: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(at);
}
export function dayAndClock(at: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(at);
}
export function longDate(date: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(
    Date.parse(`${date}T12:00:00Z`),
  );
}
/** "1:30 PM" for 810 minutes after midnight. */
export function minutesToClock(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(minutes % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
/** Value for <input type="time">. Midnight at the end of the day shows as 12:00 AM. */
export const minutesToInput = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** For when something ends: midnight is the end of the day, not its start. */
export const inputToEnd = (value: string): number | null => inputToMinutes(value) === 0 ? 24 * 60 : inputToMinutes(value);
export function inputToMinutes(value: string): number | null {
  const m = /^(\d{2}):(\d{2})/.exec(value);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
