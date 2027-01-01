/// <reference types="vite/client" />
/** The app's real backend functions, run inside this browser by convex-test. Nothing is sent anywhere. */
import { env } from "./env";
import authTest from "@convex-dev/auth/test";
import passwordTest from "@convex-dev/auth/components/password/test";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import staticHostingTest from "@convex-dev/static-hosting/test";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { current } from "./async-hooks";
import { DEMO_OWNER, type Failure, type Kind, type ToBackend, type ToTab } from "./protocol";
import { forget, load, save } from "./store";

type Tokens = Parameters<typeof authTest.sessionIdentity>[0];
type Port = { postMessage(message: ToTab): void };
type Watch = { port: Port; id: number; name: string; args: Record<string, unknown>; token: string | null; last: string };
type Part = { db: Record<string, unknown> };
type Engine = { components: Record<string, Part>; scheduler: { finishInProgressScheduledFunctions(): Promise<void> } };
type Saved = { event: string; day: string; dataKey: string; parts: Record<string, Record<string, unknown>> };

const KEPT = ["_documents", "_tableIds", "_nextDocId", "_lastCreationTime"];
const today = () => new Date().toDateString();
const randomText = (bytes: number) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes))));

// ---- One thing at a time. async-hooks.ts depends on it. ----
let line: Promise<unknown> = Promise.resolve();
function inLine<T>(work: () => Promise<T>): Promise<T> {
  const mine = line.then(work);
  line = mine.catch(() => undefined);
  return mine;
}

/** Names this fake event, so a tab can tell that it was replaced. */
let event = "";
let engine: Engine | null = null;
const findEngine = () => current().find((value): value is Engine => typeof value === "object" && value !== null && "components" in value && "scheduler" in value) ?? null;

// Work the backend schedules must wait its turn too. Everything else keeps the normal timer.
const realTimeout = globalThis.setTimeout.bind(globalThis);
globalThis.setTimeout = ((work: () => void, ms?: number) => {
  const from = findEngine();
  if (!from) return realTimeout(work, ms);
  return realTimeout(() => void inLine(async () => { work(); await from.scheduler.finishInProgressScheduledFunctions(); }).then(changed), ms);
}) as typeof setTimeout;

const t = convexTest(schema, import.meta.glob("../convex/**/*.{ts,js}"));
authTest.registerCore(t);
passwordTest.registerPassword(t);
rateLimiterTest.register(t);
staticHostingTest.register(t);

const call = (kind: Kind, name: string, args: Record<string, unknown>, token: string | null) => {
  const who = token === null ? t : t.withIdentity(authTest.sessionIdentity(JSON.parse(token) as Tokens));
  return (who as unknown as Record<Kind, (ref: unknown, args: unknown) => Promise<unknown>>)[kind](makeFunctionReference<Kind>(name), args);
};
const failure = (e: unknown): Failure =>
  e instanceof ConvexError ? { message: e.message, data: e.data as unknown } : { message: e instanceof Error ? e.message : String(e) };

// ---- Start: the saved event if it is from today, or a new one. ----
const ready = inLine(async () => {
  await t.run(() => { engine = findEngine(); return Promise.resolve(); });
  const saved = await load() as Saved | null;
  if (saved?.day === today()) {
    event = saved.event;
    env.DATA_KEY = saved.dataKey;
    for (const [path, kept] of Object.entries(saved.parts)) Object.assign(engine!.components[path]?.db ?? {}, kept);
    return;
  }
  event = randomText(9);
  env.DATA_KEY = `1:${randomText(32)}`;
  env.SETUP_CODE = randomText(24);
  const made = await t.mutation(api.invAccounts.createFirstOwner, { ...DEMO_OWNER, name: "Demo Owner", setupCode: env.SETUP_CODE });
  if (made.status !== "complete") throw new Error(made.message);
  await t.withIdentity(authTest.sessionIdentity(made.tokens)).mutation(api.invDemo.load, {});
  await keep();
});

async function keep() {
  const parts = Object.fromEntries(Object.entries(engine!.components).map(([path, { db }]) => [path, Object.fromEntries(KEPT.map((name) => [name, db[name]]))]));
  await save({ event, day: today(), dataKey: env.DATA_KEY!, parts } satisfies Saved);
}

/** Save before answering, so a tab that closes right after hearing "done" loses nothing. */
async function kept<T>(changes: boolean, work: () => Promise<T>): Promise<T> {
  const result = await work();
  if (changes) await keep();
  return result;
}

// ---- Tabs ----
const watches = new Set<Watch>();
const ports = new Set<Port>();
async function refresh(watch: Watch) {
  let message: ToTab;
  try {
    message = { type: "done", id: watch.id, value: await call("query", watch.name, watch.args, watch.token) };
  } catch (e) {
    message = { type: "done", id: watch.id, error: failure(e) };
  }
  const text = JSON.stringify(message);
  if (text === watch.last || !watches.has(watch)) return;
  watch.last = text;
  watch.port.postMessage(message);
}
let waiting = false;
/** Something was saved: ask every open question again, and keep the event. */
function changed() {
  if (waiting) return;
  waiting = true;
  void inLine(async () => {
    waiting = false;
    for (const watch of [...watches]) await refresh(watch);
    await keep();
  });
}

async function hear(port: Port, message: ToBackend) {
  if (message.type !== "reset") await ready.catch(() => new Promise(() => undefined)); // join() says what went wrong
  switch (message.type) {
    case "watch": {
      const watch: Watch = { ...message, port, last: "" };
      watches.add(watch);
      return void inLine(() => refresh(watch));
    }
    case "stop":
      for (const watch of watches) if (watch.port === port && watch.id === message.id) watches.delete(watch);
      return;
    case "call":
      try {
        port.postMessage({ type: "done", id: message.id, value: await inLine(() => kept(message.kind !== "query", () => call(message.kind, message.name, message.args, message.token))) });
      } catch (e) {
        port.postMessage({ type: "done", id: message.id, error: failure(e) });
      }
      if (message.kind !== "query") changed();
      return;
    case "http": {
      const { method, headers, body } = message;
      const [status, text] = await inLine(() => kept(method === "POST", async () => {
        const reply = await t.fetch(message.path, { method, headers, ...(body === null ? {} : { body }) });
        return [reply.status, await reply.text()] as const;
      }));
      port.postMessage({ type: "http", id: message.id, status, text });
      if (method === "POST") changed();
      return;
    }
    case "reset":
      await inLine(forget);
      for (const each of ports) each.postMessage({ type: "reload" });
      self.close();
  }
}
function join(port: Port) {
  ports.add(port);
  ready.then(() => port.postMessage({ type: "ready", event }), (e: unknown) => port.postMessage({ type: "broken", why: failure(e).message }));
}

const scope = self as unknown as { onconnect: ((e: MessageEvent) => void) | null } & Port;
if ("SharedWorkerGlobalScope" in self) {
  scope.onconnect = (e) => {
    const port = e.ports[0]!;
    port.onmessage = (m: MessageEvent<ToBackend>) => void hear(port, m.data);
    join(port);
  };
} else {
  self.onmessage = (m: MessageEvent<ToBackend>) => void hear(scope, m.data);
  join(scope);
}
