/**
 * Decisions for the TV page, with no screen, clock or network access.
 * Everything in tv/ must run in Chromium 53: tests/unit/tv-build.test.ts checks.
 */
import type { Board, BoardMatch, BoardTeam } from "../convex/invLib/board";

export const POLL_MS = 3000;
export const MAX_WAIT_MS = 15000;
export const TIMEOUT_MS = 8000;
export const STALE_MS = 10000;
export const PAGE_MS = 8000;
export const RELOAD_GAP_MS = 5 * 60000;
export const SHIFT_MS = 3 * 60000;

// ---- Checking replies ----

type Json = { [key: string]: unknown };

/** The object in a reply, or null for anything else, such as a Wi-Fi sign-in page. */
export function parseObject(text: string): Json | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : null;
  } catch {
    return null;
  }
}

const isNumber = (value: unknown): value is number => typeof value === "number" && isFinite(value);

function toTeams(value: unknown): BoardTeam[] | null {
  if (!Array.isArray(value) || value.length > 6) return null;
  const teams: BoardTeam[] = [];
  for (const item of value as unknown[]) {
    const team = item as Json | null;
    if (!team || !isNumber(team.n) || typeof team.name !== "string") return null;
    const clean: BoardTeam = { n: team.n, name: team.name };
    if (team.place === 1 || team.place === 2 || team.place === 3) clean.place = team.place;
    teams.push(clean);
  }
  return teams;
}

/** undefined means the value is wrong; null is a real "no match". */
function toMatch(value: unknown): BoardMatch | null | undefined {
  if (value === null) return null;
  const match = value as Json | undefined;
  if (!match || typeof match.label !== "string") return undefined;
  const red = toTeams(match.red), blue = toTeams(match.blue);
  return red && blue ? { label: match.label, red, blue } : undefined;
}

/** A clean board with only the fields we know, or null if anything is missing or the wrong shape. */
export function parseBoard(text: string): Board | null {
  const b = parseObject(text);
  if (!b || typeof b.build !== "string" || typeof b.eventName !== "string") return null;
  if (!isNumber(b.now) || b.now < 0 || b.now > 1e14 || !isNumber(b.utcOffsetMin) || Math.abs(b.utcOffsetMin) > 1000 || !isNumber(b.delayMin)) return null;
  if (b.phase !== "waiting" && b.phase !== "running" && b.phase !== "finished") return null;
  if (b.announcement !== null && typeof b.announcement !== "string") return null;
  const onField = toMatch(b.onField), queuing = toMatch(b.queuing);
  if (onField === undefined || queuing === undefined || !Array.isArray(b.next)) return null;
  const next: BoardMatch[] = [];
  for (const item of (b.next as unknown[]).slice(0, 6)) {
    const match = toMatch(item);
    if (!match) return null;
    next.push(match);
  }
  return {
    build: b.build, now: b.now, utcOffsetMin: b.utcOffsetMin, eventName: b.eventName, phase: b.phase,
    onField, queuing, next, delayMin: b.delayMin, announcement: b.announcement,
  };
}

export const isToken = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);

/** Only our own server's "unpaired" counts. A Wi-Fi sign-in page that answers 401 must not unpair the TV. */
export function isUnpaired(status: number, text: string): boolean {
  const body = status === 401 ? parseObject(text) : null;
  return body !== null && body.error === "unpaired";
}

// ---- Timing ----

/** How long to wait before the next request. `failures` is how many have failed in a row; `random` is 0 to 1. */
export function nextWait(failures: number, random: number): number {
  if (failures <= 0) return POLL_MS;
  const wait = Math.min(MAX_WAIT_MS, POLL_MS * Math.pow(2, Math.min(failures, 10) - 1));
  return Math.round(wait * (0.8 + 0.2 * random)); // so TVs don't all come back at the same moment
}

export const isStale = (now: number, lastGoodAt: number | null) => lastGoodAt === null || now - lastGoodAt > STALE_MS;

/** "1:42 PM" for a server time, in the event's time zone. */
export function clockText(at: number, utcOffsetMin: number): string {
  const local = new Date(at + utcOffsetMin * 60000);
  const h = local.getUTCHours(), m = local.getUTCMinutes();
  return (h % 12 || 12) + ":" + (m < 10 ? "0" : "") + m + (h < 12 ? " AM" : " PM");
}

/** Moves the picture a few pixels now and then, so nothing burns in. */
export function shiftAt(now: number): { x: number; y: number } {
  const spots = [[0, 0], [4, 2], [2, 4], [-2, 4], [-4, 2], [-4, -2], [-2, -4], [2, -4], [4, -2]];
  const spot = spots[Math.floor(now / SHIFT_MS) % spots.length]!;
  return { x: spot[0]!, y: spot[1]! };
}

// ---- Reloading for a new version ----

/**
 * Reload when the server reports a different build from the first one this page saw. Waiting until
 * the page has been up five minutes means reloads are never closer than that, even without storage.
 */
export function shouldReload(o: { first: string | null; build: string; alreadyTried: string[]; upFor: number }): boolean {
  return o.first !== null && o.build !== o.first && o.alreadyTried.indexOf(o.build) < 0 && o.upFor >= RELOAD_GAP_MS;
}

// ---- Words ----

/** Where to sign in, as people type it. The demo lives in a folder of its site, so the folder is part of the address. */
export const siteAddress = (host: string, page: string) => host + page.replace(/\/(?:tv(?:\.html)?\/?)?$/i, "");

/** "25" becomes "Match 25". A label that already has words stays as it is. */
export const matchTitle = (label: string) => (/^\s*\d/.test(label) ? "Match " + label.trim() : label.trim());

export function delayText(delayMin: number): string {
  const late = Math.round(delayMin);
  return late > 0 ? late + " min behind" : "On time";
}

/** The team in each of the three places, or null where the place is empty. */
export function byPlace(teams: BoardTeam[]): (BoardTeam | null)[] {
  const places: (BoardTeam | null)[] = [null, null, null];
  teams.forEach((team, i) => { places[(team.place || i + 1) - 1] = team; });
  return places.slice(0, 3);
}

// ---- The bottom line ----

/** Split items into pages that fit, in order. Returns the index of the first item on each page. */
export function paginate(widths: number[], room: number): number[] {
  const starts = [0];
  let used = 0;
  for (let i = 0; i < widths.length; i++) {
    if (used > 0 && used + widths[i]! > room) {
      starts.push(i);
      used = 0;
    }
    used += widths[i]!;
  }
  return starts;
}

export const pageAt = (shownFor: number, pages: number) => Math.floor(Math.max(0, shownFor) / PAGE_MS) % Math.max(1, pages);
