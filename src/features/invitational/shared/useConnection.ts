import { useConvexConnectionState } from "convex/react";
import { useEffect, useState } from "react";

const SLOW_MS = 3000;

/**
 * What is wrong with the connection, in words, or null. A dead link can look open for a
 * minute, so a save that has waited a few seconds counts too.
 */
export function useConnection(): string | null {
  const { isWebSocketConnected, hasInflightRequests, timeOfOldestInflightRequest } = useConvexConnectionState();
  const saveStarted = hasInflightRequests && timeOfOldestInflightRequest ? timeOfOldestInflightRequest.getTime() : null;
  const trouble = !isWebSocketConnected ? "offline" : saveStarted !== null ? `saving ${saveStarted}` : null;
  // The trouble that has lasted long enough to mention. Opening a page takes a moment too.
  const [lasting, setLasting] = useState<string | null>(null);
  useEffect(() => {
    if (!trouble) return;
    const timer = setTimeout(() => setLasting(trouble), SLOW_MS);
    return () => clearTimeout(timer);
  }, [trouble]);
  if (!trouble || lasting !== trouble) return null;
  return trouble === "offline"
    ? `No connection. ${saveStarted === null ? "What you see may be out of date." : "Not saved yet: keep this page open and it will save when the connection is back."}`
    : "Not saved yet. The connection is slow, so keep this page open.";
}
