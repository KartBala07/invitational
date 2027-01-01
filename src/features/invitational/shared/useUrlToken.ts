import { useState } from "react";

// Survives React's double render in development; never written to storage.
const held = new Map<string, string>();

/**
 * Read a secret from the part of the address after "#", then clear it from the
 * address bar. Browsers never send that part to a server or in a referrer.
 */
export function takeUrlToken(path: string = window.location.pathname): string | null {
  const fromHash = window.location.hash.replace(/^#/, "");
  if (fromHash) {
    held.set(path, fromHash);
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }
  return held.get(path) ?? null;
}

export function useUrlToken(): string | null {
  const [token] = useState(() => takeUrlToken());
  return token;
}
