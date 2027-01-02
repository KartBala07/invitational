import { useLocation } from "react-router";
import { Loading } from "./ui";
import { useConnection } from "./useConnection";

/** Waiting for data. On the queue page, which the connection note leaves alone, it says what is wrong. */
export function Waiting() {
  const trouble = useConnection();
  const { pathname } = useLocation();
  return trouble && pathname === "/app/queue" ? <p role="status" className="p-4 font-medium text-attention">{trouble}</p> : <Loading />;
}
