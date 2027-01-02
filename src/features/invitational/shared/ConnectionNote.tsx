import { useLocation } from "react-router";
import { useConnection } from "./useConnection";

/** Connection trouble, on every page but one: the queue page says it next to its buttons instead. */
export function ConnectionNote({ except }: { except?: string }) {
  const trouble = useConnection();
  const { pathname } = useLocation();
  if (!trouble || pathname === except) return null;
  // In the page, not over it: it takes its own space, so the last button can always be reached.
  return <p role="status" className="sticky bottom-0 z-10 border-t bg-attention-bg px-4 py-2 text-center text-sm font-medium text-attention print:hidden">{trouble}</p>;
}
