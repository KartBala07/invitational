/** Looks like Convex's React client to the app, and talks to the backend in this browser. */
import type { ConvexReactClient } from "convex/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { ConvexError, type Value } from "convex/values";
import { connect } from "./connect";
import type { Failure, Kind, ToTab } from "./protocol";

type Ref = FunctionReference<Kind>;
type Args = Record<string, unknown>;
type Live = { id: number; key: string; name: string; args: Args; listeners: Set<() => void>; result?: { value?: unknown; error?: Failure } };

const SESSION = "demo-session";
const link = connect();
const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
const live = new Map<string, Live>();
let next = 1;
/** Each tab is its own person, so one can be the owner and another a volunteer. */
let token = sessionStorage.getItem(SESSION);

const toError = (e: Failure) => (e.data === undefined ? new Error(e.message) : new ConvexError(e.data as Value));
link.listen((message: ToTab) => {
  if (message.type === "reload") { sessionStorage.clear(); return window.location.reload(); }
  if (message.type === "broken") return trouble.tell(message.why);
  if (message.type === "ready") {
    // A new event replaced the one this tab was signed in to.
    const before = sessionStorage.getItem("demo-event");
    sessionStorage.setItem("demo-event", message.event);
    if (before && before !== message.event && token) { sessionStorage.removeItem(SESSION); sessionStorage.removeItem("inv-local"); window.location.reload(); }
    return;
  }
  if (message.type !== "done") return;
  const call = pending.get(message.id);
  if (call) {
    pending.delete(message.id);
    return message.error ? call.reject(toError(message.error)) : call.resolve(message.value);
  }
  for (const query of live.values()) {
    if (query.id !== message.id) continue;
    query.result = message;
    for (const listener of query.listeners) listener();
  }
});

const ask = (kind: Kind, ref: Ref, args: Args = {}) => new Promise<unknown>((resolve, reject) => {
  const id = next++;
  pending.set(id, { resolve, reject });
  link.send({ type: "call", id, kind, name: getFunctionName(ref), args, token });
});
const start = (query: Live) => {
  query.id = next++;
  delete query.result;
  link.send({ type: "watch", id: query.id, name: query.name, args: query.args, token });
};

export function setToken(tokens: unknown) {
  token = tokens === null ? null : JSON.stringify(tokens);
  if (token === null) sessionStorage.removeItem(SESSION); else sessionStorage.setItem(SESSION, token);
  for (const query of live.values()) { link.send({ type: "stop", id: query.id }); start(query); }
}
/** Called with the reason if the demo can't run in this browser. */
export const trouble: { tell(why: string): void } = { tell: () => undefined };
export const startOver = () => { sessionStorage.clear(); link.send({ type: "reset" }); };

export const client = {
  watchQuery(ref: Ref, args: Args = {}) {
    const name = getFunctionName(ref), key = `${name} ${JSON.stringify(args)}`;
    return {
      onUpdate(listener: () => void) {
        let query = live.get(key);
        if (!query) { query = { id: 0, key, name, args, listeners: new Set() }; live.set(key, query); start(query); }
        query.listeners.add(listener);
        return () => {
          query.listeners.delete(listener);
          if (query.listeners.size > 0 || live.get(key) !== query) return;
          live.delete(key);
          link.send({ type: "stop", id: query.id });
        };
      },
      localQueryResult() {
        const result = live.get(key)?.result;
        if (result?.error) throw toError(result.error);
        return result?.value;
      },
      journal: () => undefined,
    };
  },
  query: (ref: Ref, args?: Args) => ask("query", ref, args),
  mutation: (ref: Ref, args?: Args) => ask("mutation", ref, args),
  action: (ref: Ref, args?: Args) => ask("action", ref, args),
  connectionState: () => STATE,
  subscribeToConnectionState: () => () => undefined,
} as unknown as ConvexReactClient;
/** There is no connection to lose. */
const STATE = { isWebSocketConnected: true, hasInflightRequests: false, timeOfOldestInflightRequest: null, hasEverConnected: true, connectionCount: 1, connectionRetries: 0, inflightMutations: 0, inflightActions: 0 };
