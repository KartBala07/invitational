import { useLocation } from "react-router";
import { useConnection } from "./useConnection";

/** Connection trouble, on every page. The queue page says it next to its buttons instead. */
export function ConnectionNote() {
  const trouble = useConnection();
  const { pathname } = useLocation();
  if (!trouble || pathname === "/app/queue") return null;
  return <p role="status" className="fixed inset-x-0 bottom-0 z-30 border-t bg-attention-bg px-4 py-3 text-center font-medium text-attention print:hidden">{trouble}</p>;
}
