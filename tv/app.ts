/**
 * Runs the TV: pairing, polling, and recovery. The browser is passed in as `Env`,
 * so the tests can run hours of it with a made-up clock and network.
 */
import type { Board } from "../convex/invLib/board";
import {
  isStale, isToken, isUnpaired, nextWait, parseBoard, parseObject, shouldReload, TIMEOUT_MS,
} from "./logic";

export type Request = { method: "GET" | "POST"; path: string; token?: string; body?: string };
export type Env = {
  /** Milliseconds that only ever go up. Not the time of day, which TVs often have wrong. */
  now(): number;
  later(work: () => void, ms: number): number;
  cancel(timer: number): void;
  random(): number;
  /** Returns a function that gives up on the request. Status 0 means no reply. */
  send(request: Request, done: (status: number, text: string) => void): () => void;
  load(key: string): string | null;
  save(key: string, value: string | null): void;
  /** The address of this page, without anything after "?". */
  page: string;
  /** The script and style this page is running, as tv.html names them. The names change with their contents. */
  files: string[];
  /** Leave for a page that is already in the browser's cache. */
  go(path: string): void;
  show(view: View): void;
};
export type View =
  | { kind: "pairing"; code: string | null; offline: boolean }
  | {
    kind: "board"; board: Board; now: number;
    /** Server time now. Null until a reply arrives, because the TV's own clock can't be trusted. */
    serverNow: number | null;
    /** Server time of the board shown, when it is no longer being updated. */
    staleSince: number | null;
  };

const TOKEN = "tv-token", BOARD = "tv-board", TRIED = "tv-reloads";
const TICK_MS = 1000;
const SAVE_MS = 60000;
const RELOAD_CHECK_MS = 60000;
/** In tv.html. Proves a reply is the TV page and not an error or Wi-Fi sign-in page. */
export const PAGE_MARK = "citrus-tv-board";

export function startApp(env: Env): { /** Ask again now, for example when the network returns. */ kick(): void } {
  const startedAt = env.now();
  let token = env.load(TOKEN);
  if (!isToken(token)) token = null;
  let board: Board | null = token ? parseBoard(env.load(BOARD) || "") : null;
  let boardAt: number | null = null; // when `board` arrived; null if it came from storage
  let pairing: { code: string; pollToken: string } | null = null;
  let failures = 0;
  // Empty until the page has been compared with the server's. It may have waited for hours at the pairing code.
  let firstBuild = "";
  let reloadCheckedAt = -RELOAD_CHECK_MS;
  let savedAt = 0, savedText = "";
  let pollTimer: number | null = null;
  let busy = false;

  function draw() {
    const now = env.now();
    if (token && board) {
      env.show({
        kind: "board", board, now,
        serverNow: boardAt === null ? null : board.now + (now - boardAt),
        staleSince: isStale(now, boardAt) ? board.now : null,
      });
    } else {
      env.show({ kind: "pairing", code: pairing ? pairing.code : null, offline: failures > 1 });
    }
  }

  function tick() {
    env.later(tick, TICK_MS); // first, so a drawing error can't stop the clock
    draw();
  }

  function pollIn(ms: number) {
    if (pollTimer !== null) env.cancel(pollTimer);
    pollTimer = env.later(() => { pollTimer = null; poll(); }, ms);
  }

  /** Send one request. `done` runs exactly once, after at most TIMEOUT_MS, even if the browser never answers. */
  function ask(request: Request, done: (status: number, text: string) => void) {
    busy = true;
    let over = false, abort: (() => void) | null = null;
    const finish = (status: number, text: string) => {
      if (over) return;
      over = true;
      env.cancel(timer);
      busy = false;
      done(status, text);
    };
    const timer = env.later(() => {
      finish(0, "");
      if (abort) abort();
    }, TIMEOUT_MS);
    abort = env.send(request, finish);
  }

  function finished(good: boolean) {
    failures = good ? 0 : failures + 1;
    pollIn(nextWait(failures, env.random()));
    draw();
  }

  function poll() {
    if (busy) return;
    if (token) pollBoard(token);
    else if (pairing) pollPairing(pairing.pollToken);
    else startPairing();
  }

  function pollBoard(using: string) {
    ask({ method: "GET", path: "/api/tv/board", token: using }, (status, text) => {
      if (isUnpaired(status, text)) {
        token = board = boardAt = pairing = null;
        env.save(TOKEN, null);
        env.save(BOARD, null);
        savedText = "";
        failures = 0;
        draw();
        startPairing();
        return;
      }
      const fresh = status === 200 ? parseBoard(text) : null;
      if (!fresh) return finished(false);
      board = fresh;
      boardAt = env.now();
      saveBoard(fresh, boardAt);
      if (wantsReload(fresh.build, boardAt)) checkThenReload(fresh.build);
      else finished(true);
    });
  }

  /** When anything but the time changed, or once a minute. TV storage wears out. */
  function saveBoard(fresh: Board, now: number) {
    const text = JSON.stringify(fresh);
    const same = text.replace(/"now":\d+/, "");
    if (same === savedText && now - savedAt < SAVE_MS) return;
    savedText = same;
    savedAt = now;
    env.save(BOARD, text);
  }

  const triedBuilds = (): string[] => {
    const saved = parseObject(env.load(TRIED) || "");
    return saved && Array.isArray(saved.builds) ? (saved.builds as string[]) : [];
  };
  function wantsReload(build: string, now: number) {
    return now - reloadCheckedAt >= RELOAD_CHECK_MS
      && shouldReload({ first: firstBuild, build, alreadyTried: triedBuilds(), upFor: now - startedAt });
  }
  /**
   * A page that fails to load would leave an error or a dead board up for good. So fetch the new
   * page and its files first, which keeps them in the browser's cache. Then go to that same address.
   * It's a move to a new address, not a reload, because a reload always asks the network again.
   */
  function checkThenReload(build: string) {
    reloadCheckedAt = env.now();
    const page = env.page + "?v=" + encodeURIComponent(build);
    ask({ method: "GET", path: page }, (status, text) => {
      const files = text.match(/\/assets\/tv-[0-9a-f]+\.(?:css|js)/g) || [];
      if (status !== 200 || text.indexOf(PAGE_MARK) < 0 || files.length !== 2) return finished(true);
      if (files.every((file) => env.files.indexOf(file) >= 0)) {
        firstBuild = build; // the rest of the site changed, not this page
        return finished(true);
      }
      fetchAll(files, (good) => {
        finished(true); // keep polling whatever happens next
        if (!good) return;
        env.save(TRIED, JSON.stringify({ builds: triedBuilds().concat(build).slice(-20) }));
        env.go(page);
      });
    });
  }
  function fetchAll(files: string[], done: (good: boolean) => void) {
    if (files.length === 0) return done(true);
    ask({ method: "GET", path: files[0]! }, (status, text) => {
      // A Wi-Fi sign-in page answers everything with its own page.
      if (status !== 200 || /^\s*(?:<|$)/.test(text)) done(false);
      else fetchAll(files.slice(1), done);
    });
  }

  function startPairing() {
    ask({ method: "POST", path: "/api/tv/pair/start", body: "{}" }, (status, text) => {
      const reply = status === 200 ? parseObject(text) : null;
      if (!reply || typeof reply.code !== "string" || !/^[0-9A-Z]{6}$/.test(reply.code) || !isToken(reply.pollToken)) return finished(false);
      pairing = { code: reply.code, pollToken: reply.pollToken };
      finished(true);
    });
  }

  function pollPairing(pollToken: string) {
    ask({ method: "POST", path: "/api/tv/pair/poll", body: JSON.stringify({ pollToken }) }, (status, text) => {
      const reply = status === 200 ? parseObject(text) : null;
      if (reply && reply.status === "approved" && isToken(reply.token)) {
        token = reply.token;
        pairing = null;
        env.save(TOKEN, token);
        failures = 0;
        pollBoard(token);
      } else if (reply && reply.status === "expired") {
        pairing = null;
        draw();
        startPairing();
      } else {
        finished(reply !== null && reply.status === "waiting");
      }
    });
  }

  tick();
  poll();
  return { kick() { if (!busy && failures > 0) pollIn(0); } };
}
