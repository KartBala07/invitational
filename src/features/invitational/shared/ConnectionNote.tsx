import { useLocation } from "react-router";
import { Loading } from "./ui";
import { useConnection } from "./useConnection";

/** Waiting for data. On the queue page, which the note below leaves alone, it says what is wrong. */
export function Waiting() {
  const trouble = useConnection();
  const { pathname } = useLocation();
  return trouble && pathname === "/app/queue" ? <p role="status" className="p-4 font-medium text-attention">{trouble}</p> : <Loading />;
}

/** Connection trouble, on every page. The queue page says it next to its buttons instead. */
export function ConnectionNote() {
  const trouble = useConnection();
  const { pathname } = useLocation();
  if (!trouble || pathname === "/app/queue") return null;
  // In the page, not over it: it takes its own space, so the last button can always be reached.
  return <p role="status" className="sticky bottom-0 z-10 border-t bg-attention-bg px-4 py-2 text-center text-sm font-medium text-attention print:hidden">{trouble}</p>;
}
