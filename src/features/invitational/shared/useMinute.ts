import { useEffect, useState } from "react";

const thisMinute = () => Math.floor(Date.now() / 60_000) * 60_000;

/** The time, rounded down to the minute. Moves on by itself, and catches up when the phone wakes. */
export function useMinute(): number {
  const [now, setNow] = useState(thisMinute);
  useEffect(() => {
    const tick = () => setNow(thisMinute());
    const timer = setInterval(tick, 5_000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, []);
  return now;
}

/** Keep showing the last answer while the next minute's loads, so the page doesn't blink. */
export function useLast<T>(value: T | undefined): T | undefined {
  const [last, setLast] = useState(value);
  if (value !== undefined && value !== last) setLast(value);
  return value ?? last;
}
