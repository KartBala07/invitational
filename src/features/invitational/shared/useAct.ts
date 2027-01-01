import { useCallback, useRef, useState } from "react";
import { messageFor } from "./errors";
import { noteSaved } from "./tapGuard";

/**
 * Run a server call from a button or form. Ignores a second tap while the first
 * is still running, and turns failures into a message to show in a Notice.
 */
export function useAct() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = useCallback(async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      return await work();
    } catch (e) {
      setError(messageFor(e));
      return undefined;
    } finally {
      noteSaved();
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { act, busy, error, setError };
}
