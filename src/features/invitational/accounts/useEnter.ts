import { useAuthActions } from "@convex-dev/auth/react";
import { useEffect, useState } from "react";
import { useAct } from "../shared/useAct";
import { useMe } from "../shared/useMe";

type Tokens = Parameters<ReturnType<typeof useAuthActions>["setSession"]>[0];
type Result = { status: "complete"; tokens: Tokens } | { status: "error"; message: string };
const SLOW_MS = 15_000;

/**
 * Sign in with the tokens a mutation returns. The server takes a moment to
 * recognise the new session, and the staff pages send anyone it doesn't know to
 * /signin. So a page shows "Signing you in" until `me` arrives, and only then moves on.
 */
export function useEnter() {
  const { setSession } = useAuthActions();
  const me = useMe();
  const { act, busy, error, setError } = useAct();
  const [entering, setEntering] = useState(false);

  const enter = (call: () => Promise<Result>) => act(async () => {
    const result = await call();
    if (result.status === "error") return setError(result.message);
    setEntering(true);
    try {
      await setSession(result.tokens);
    } catch (e) {
      setEntering(false);
      throw e;
    }
  });

  useEffect(() => {
    if (!entering || me) return;
    const timer = setTimeout(() => {
      setEntering(false);
      setError("Signing in is taking too long. Check your connection, then go to the sign-in page.");
    }, SLOW_MS);
    return () => clearTimeout(timer);
  }, [entering, me, setError]);

  return { me, enter, busy, error, entering };
}
