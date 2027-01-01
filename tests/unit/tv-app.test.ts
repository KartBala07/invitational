/** Runs the TV for hours on a made-up clock, network and server. */
import { describe, expect, test } from "vitest";
import type { Board } from "../../convex/invLib/board";
import { PAGE_MARK, startApp, type Env, type Request, type View } from "../../tv/app";
import { clockText } from "../../tv/logic";

const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;
const START = Date.UTC(2027, 1, 6, 16, 0); // 8:00 AM at UTC-8
type Reply = { status: number; text: string; delay?: number } | "never";

/** What the page of a build names. */
const filesOf = (build: string) => ["css", "js"].map((kind) => `/assets/tv-${build}.${kind}`);

/** A clock, a browser and a server that does what the real one does. */
class World {
  now = 0;
  timers: { id: number; at: number; work: () => void }[] = [];
  nextId = 1;
  stored = new Map<string, string>();
  storageWorks = true;
  view: View | null = null;
  reloads = 0;
  wentTo = "";
  requests: { at: number; path: string }[] = [];
  open = 0;
  mostOpen = 0;
  mostTimers = 0;
  // Server
  build = "b1";
  match = 1;
  tokens = new Set<string>();
  pairings = new Map<string, { code: string; expiresAt: number; approved: boolean }>();
  made = 0;
  /** Set to stand in for the network or a broken server. */
  override: ((request: Request) => Reply | null) | null = null;

  board(): Board {
    const teams = (from: number) => [0, 1, 2].map((i) => ({ n: from + i, name: `Team ${from + i}` }));
    return {
      build: this.build, now: START + this.now, utcOffsetMin: -480, eventName: "Citrus Invitational", phase: "running", onField: null,
      queuing: { label: String(this.match), red: teams(9981), blue: teams(9991) }, next: [], delayMin: 0, announcement: null,
    };
  }
  secret() { return String(++this.made).padStart(43, "x"); }
  serve({ path, token, body }: Request): Reply {
    const ok = (value: unknown, status = 200) => ({ status, text: JSON.stringify(value) });
    if (path.startsWith("/tv?v=")) return { status: 200, text: `<html>${PAGE_MARK}${filesOf(this.build).join(" ")}</html>` };
    if (path.startsWith("/assets/")) return { status: 200, text: path.endsWith(".js") ? "(function(){})()" : "body{}" };
    if (path === "/api/tv/board") return token && this.tokens.has(token) ? ok(this.board()) : ok({ error: "unpaired" }, 401);
    if (path === "/api/tv/pair/start") {
      const pollToken = this.secret(), code = `ABC${100 + this.made}`;
      this.pairings.set(pollToken, { code, expiresAt: this.now + 10 * MIN, approved: false });
      return ok({ code, pollToken, expiresAt: 0 });
    }
    const pairing = this.pairings.get((JSON.parse(body!) as { pollToken: string }).pollToken);
    if (!pairing || pairing.expiresAt <= this.now) return ok({ status: "expired" });
    if (!pairing.approved) return ok({ status: "waiting" });
    const fresh = this.secret();
    this.tokens.add(fresh);
    return ok({ status: "approved", token: fresh });
  }
  approve(code: string) { for (const p of this.pairings.values()) if (p.code === code) p.approved = true; }

  env(): Env {
    return {
      now: () => this.now,
      later: (work, ms) => {
        const id = this.nextId++;
        this.timers.push({ id, at: this.now + ms, work });
        this.mostTimers = Math.max(this.mostTimers, this.timers.filter((t) => t.at !== this.now).length);
        return id;
      },
      cancel: (id) => { this.timers = this.timers.filter((t) => t.id !== id); },
      random: () => 0.5,
      send: (request, done) => {
        this.requests.push({ at: this.now, path: request.path });
        this.mostOpen = Math.max(this.mostOpen, ++this.open);
        let closed = false;
        const close = () => { if (!closed) { closed = true; this.open--; } };
        const reply = this.override?.(request) ?? this.serve(request);
        if (reply !== "never") {
          // Kept out of `timers`, which counts only what the page itself starts.
          this.replies.push({ at: this.now + (reply.delay ?? 50), work: () => { if (!closed) { close(); done(reply.status, reply.text); } } });
        }
        return () => { if (!closed) { close(); done(0, ""); } }; // like XHR, aborting reports an end
      },
      load: (key) => (this.storageWorks ? this.stored.get(key) ?? null : null),
      save: (key, value) => {
        if (!this.storageWorks) return;
        if (value === null) this.stored.delete(key); else this.stored.set(key, value);
      },
      page: "/tv",
      files: filesOf(this.build),
      go: (path) => { this.reloads++; this.wentTo = path; },
      show: (view) => { this.view = view; },
    };
  }
  replies: { at: number; work: () => void }[] = [];

  run(ms: number, each?: () => void) {
    const end = this.now + ms;
    for (;;) {
      const due = [...this.timers, ...this.replies].sort((a, b) => a.at - b.at)[0];
      if (!due || due.at > end) break;
      this.now = Math.max(this.now, due.at);
      this.timers = this.timers.filter((t) => t !== due);
      this.replies = this.replies.filter((t) => t !== due);
      due.work();
      each?.();
    }
    this.now = end;
  }
  /** Turn the TV off and on. */
  boot() {
    this.timers = []; this.replies = []; this.open = 0; this.view = null;
    this.now += 1000;
    return startApp(this.env());
  }
  get code() { return this.view?.kind === "pairing" ? this.view.code : undefined; }
  get shown() { return this.view?.kind === "board" ? this.view : null; }
}
function paired() {
  const w = new World();
  const app = startApp(w.env());
  w.run(5 * SEC);
  w.approve(w.code!);
  w.run(5 * SEC);
  expect(w.shown?.staleSince).toBeNull();
  return { w, app };
}
const DOWN = (): Reply => ({ status: 0, text: "" });

describe("eight hours", () => {
  test("outage, restart, bad replies and unpairing, with no pile-up", () => {
    const { w } = paired();
    const neverBlank = () => { expect(w.view).not.toBeNull(); expect(w.shown).not.toBeNull(); };
    const quiet = () => { w.run(25 * MIN, neverBlank); w.match++; w.run(5 * SEC); expect(w.shown!.board.queuing!.label).toBe(String(w.match)); expect(w.shown!.staleSince).toBeNull(); };
    quiet();

    // Ten minutes with no internet.
    const lost = w.now;
    w.override = DOWN;
    w.run(6 * SEC, neverBlank);
    expect(w.shown!.staleSince).toBeNull();
    w.run(8 * SEC, neverBlank);
    expect(clockText(w.shown!.staleSince!, -480)).toBe(clockText(START + lost, -480));
    const before = w.requests.length;
    w.run(10 * MIN - 14 * SEC, neverBlank);
    expect(w.requests.length - before).toBeLessThan(50); // it backed off
    expect(Math.abs(w.shown!.serverNow! - (START + w.now))).toBeLessThan(1100); // the clock still runs
    w.override = null;
    w.match++;
    w.run(16 * SEC, neverBlank);
    expect(w.shown!.staleSince).toBeNull();
    expect(w.shown!.board.queuing!.label).toBe(String(w.match));
    quiet();

    // A server restart: some requests hang, some fail, then all is well.
    let n = 0;
    w.override = () => (n++ % 2 ? { status: 502, text: "Bad gateway" } : "never");
    w.run(2 * MIN, neverBlank);
    w.override = null;
    w.run(20 * SEC, neverBlank);
    quiet();

    // Every kind of wrong reply keeps the board and the token.
    const good = w.shown!.board;
    for (const bad of [
      { status: 500, text: '{"error":"x"}' }, { status: 200, text: "<html>Sign in to Wi-Fi</html>" }, { status: 401, text: "<html>Sign in</html>" },
      { status: 200, text: '{"build":' }, { status: 200, text: "{}" }, { status: 200, text: JSON.stringify({ ...good, queuing: 5 }) },
      { status: 403, text: "" }, { status: 404, text: "{}" }, { status: 429, text: '{"error":"too_many"}' }, { status: 302, text: "" },
    ]) {
      w.override = () => bad;
      w.run(MIN, neverBlank);
      expect(w.shown!.board.queuing).toEqual(good.queuing);
      expect(w.shown!.staleSince).not.toBeNull();
      w.override = null;
      w.run(20 * SEC, neverBlank);
      expect(w.shown!.staleSince).toBeNull();
    }

    while (w.now < 7 * HOUR) quiet();

    // Unpaired: a new code within a few seconds, and nothing of the old pairing is kept.
    const old = [...w.tokens];
    w.tokens.clear();
    w.run(5 * SEC);
    expect(w.shown).toBeNull();
    expect(w.code).toMatch(/^ABC\d+$/);
    expect([...w.stored.values()].some((text) => old.some((token) => text.includes(token)))).toBe(false);
    expect(w.stored.has("tv-board")).toBe(false);
    w.approve(w.code!);
    w.run(5 * SEC);
    expect(w.shown!.staleSince).toBeNull();
    w.run(8 * HOUR - w.now, neverBlank);

    expect(w.mostOpen).toBe(1); // one request at a time
    expect(w.mostTimers).toBeLessThanOrEqual(3); // the tick, the next poll, and one time limit
    expect(w.timers.length).toBeLessThanOrEqual(3);
    expect(w.requests.length).toBeLessThan((8 * HOUR) / (3 * SEC) + 50);
    expect(w.reloads).toBe(0);
  });

  test("a change shows within 5 seconds", () => {
    const { w } = paired();
    for (let i = 0; i < 50; i++) {
      w.run(3717);
      w.match++;
      w.run(5 * SEC - 1);
      expect(w.shown!.board.queuing!.label).toBe(String(w.match));
    }
  });

  test("network events don't add requests", () => {
    const { w, app } = paired();
    w.override = () => "never";
    w.run(20 * SEC);
    for (let i = 0; i < 100; i++) app.kick();
    w.run(20 * SEC);
    expect(w.mostOpen).toBe(1);
    expect(w.timers.length).toBeLessThanOrEqual(3);
    w.override = DOWN;
    w.run(MIN);
    w.override = null;
    app.kick();
    w.run(SEC);
    expect(w.shown!.staleSince).toBeNull();
  });
});

describe("starting up", () => {
  test("draws the saved board at once, marked as not updating, with no made-up time", () => {
    const { w } = paired();
    w.run(MIN);
    w.override = DOWN;
    w.boot();
    expect(w.shown!.board.queuing!.label).toBe("1");
    expect(w.shown!.staleSince).not.toBeNull();
    expect(w.shown!.serverNow).toBeNull();
    w.override = null;
    w.run(5 * SEC);
    expect(w.shown!.staleSince).toBeNull();
    expect(w.shown!.serverNow).not.toBeNull();
  });
  test("works without storage, and ignores rubbish in it", () => {
    const w = new World();
    w.storageWorks = false;
    startApp(w.env());
    w.run(5 * SEC);
    w.approve(w.code!);
    w.run(5 * SEC);
    expect(w.shown).not.toBeNull();

    const w2 = new World();
    w2.stored.set("tv-token", "<b>x</b>").set("tv-board", "{").set("tv-reloads", "7");
    startApp(w2.env());
    w2.run(SEC);
    expect(w2.code).toBeTruthy();
  });
});

describe("pairing", () => {
  test("gets a new code when the old one expires, and says when offline", () => {
    const w = new World();
    startApp(w.env());
    w.run(SEC);
    const first = w.code;
    w.run(10 * MIN + 5 * SEC);
    expect(w.code).toBeTruthy();
    expect(w.code).not.toBe(first);
    w.override = DOWN;
    w.run(MIN);
    expect(w.view).toMatchObject({ kind: "pairing", offline: true });
    w.run(HOUR);
    w.override = null;
    w.run(20 * SEC);
    w.approve(w.code!);
    w.run(5 * SEC);
    expect(w.shown).not.toBeNull();
  });
  test("a lost approval reply is asked for again", () => {
    const w = new World();
    startApp(w.env());
    w.run(SEC);
    w.approve(w.code!);
    let lost = 0;
    w.override = (r) => (r.path.endsWith("poll") && lost++ === 0 ? (w.serve(r), "never") : null);
    w.run(20 * SEC);
    expect(lost).toBeGreaterThan(1);
    expect(w.shown).not.toBeNull();
  });
});

describe("new versions", () => {
  test("reloads once, after five minutes up, and only when the page is really there", () => {
    const { w } = paired();
    w.build = "b2";
    w.run(4 * MIN);
    expect(w.reloads).toBe(0);
    w.override = (r) => (r.path.startsWith("/tv?") ? { status: 200, text: "<html>Sign in to Wi-Fi</html>" } : null);
    w.run(10 * MIN);
    expect(w.reloads).toBe(0);
    expect(w.requests.filter((r) => r.path.startsWith("/tv?")).length).toBeLessThanOrEqual(11); // about once a minute
    expect(w.shown!.staleSince).toBeNull();
    w.override = null;
    w.run(2 * MIN);
    expect(w.reloads).toBe(1);
    expect(w.requests.map((r) => r.path)).toContain(w.wentTo); // the very address it just fetched
    w.run(HOUR); // even if the reload did nothing
    expect(w.reloads).toBe(1);
  });
  test.each(["js", "css"])("waits while the new page's .%s file can't be fetched, then recovers by itself", (kind) => {
    const { w } = paired();
    w.run(6 * MIN);
    w.build = "b2";
    for (const bad of ["never", { status: 0, text: "" }, { status: 200, text: "<html>Sign in</html>" }] as const) {
      w.override = (r) => (r.path.endsWith("." + kind) ? bad : null);
      w.run(5 * MIN);
      expect(w.reloads).toBe(0);
      expect(w.shown!.board.build).toBe("b2"); // still polling
    }
    w.override = null;
    w.run(2 * MIN);
    expect(w.reloads).toBe(1);
  });
  test("a TV that waited at the code during an update gets the new version after pairing", () => {
    const w = new World();
    w.boot();
    w.run(MIN);
    w.build = "b2";
    w.run(MIN);
    w.approve(w.code!);
    w.run(6 * MIN);
    expect(w.reloads).toBe(1);
  });
  test("an update that doesn't touch the TV page doesn't reload it", () => {
    const { w } = paired();
    w.override = (r) => (r.path.startsWith("/tv?") ? { status: 200, text: PAGE_MARK + filesOf("b1").join(" ") } : null);
    w.build = "b2";
    w.run(HOUR);
    expect(w.reloads).toBe(0);
    expect(w.requests.filter((r) => r.path.startsWith("/tv?")).length).toBeLessThanOrEqual(2);
  });
  test("never while offline", () => {
    const { w } = paired();
    w.run(10 * MIN);
    w.build = "b2";
    w.override = DOWN;
    w.run(HOUR);
    expect(w.reloads).toBe(0);
  });
  test.each([true, false])("a server that flips between versions can't cause a loop (storage: %s)", (storage) => {
    const { w } = paired();
    w.storageWorks = storage;
    const at: number[] = [];
    let reloaded = 0;
    w.boot();
    if (!storage) { w.run(5 * SEC); w.approve(w.code!); }
    for (let i = 0; i < 2 * 60; i++) {
      w.build = i % 2 ? "b1" : "b2";
      w.run(MIN);
      if (w.reloads > reloaded) {
        reloaded = w.reloads;
        at.push(w.now);
        w.boot();
        if (!storage) { w.run(5 * SEC); w.approve(w.code!); }
      }
    }
    if (storage) expect(w.reloads).toBeLessThanOrEqual(2);
    for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(5 * MIN);
    expect(w.reloads).toBeGreaterThan(0);
  });
});
