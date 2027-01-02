/** Pure rules for reading and checking a match list. */
import { MAX_TEAM_NUMBER, cleanLine, type Checked } from "./validate";

export const MAX_MATCHES = 300;
/** Room for 300 long lines. */
export const MAX_IMPORT_CHARS = 40_000;
const MAX_LABEL = 20;
const MAX_PROBLEMS = 50;

/** One of a match's six places. Null is an empty place, so the teams after it keep theirs. */
export type Place = number | null;
export type Sides = { red: Place[]; blue: Place[] };
export type MatchTeams = Sides & { label: string };
export type Problem = { line: number | null; message: string };
type Line = { line: number; label: string; places: Place[] };

export const PLACES = ["Red 1", "Red 2", "Red 3", "Blue 1", "Blue 2", "Blue 3"] as const;

/** The teams really in a match, red first. */
export const teamsIn = (m: Sides): number[] => [...m.red, ...m.blue].filter((n) => n !== null);
/** All six places, red then blue. */
export const placesOf = (m: Sides): Place[] => Array.from({ length: 6 }, (_, i) => (i < 3 ? m.red[i] : m.blue[i - 3]) ?? null);
export const sidesOf = (six: Place[]): Sides => ({ red: [0, 1, 2].map((i) => six[i] ?? null), blue: [3, 4, 5].map((i) => six[i] ?? null) });

/** What people call a match: "Match 25", or "Final 1" when it has its own name. */
export const matchName = (label: string) => (/^\d+$/.test(label) ? `Match ${label}` : label);

/** "Match 12", "Q12", "QM 12" and "012" are all match 12. Other names, like "Final 1", stay as typed. */
export function cleanLabel(raw: string): Checked<string> {
  const label = cleanLine(raw, "The match number", MAX_LABEL);
  if (!label.ok) return label;
  const numbered = /^(?:match|qualification|qual|qm|q|m)?[\s#.:-]*0*(\d+)$/i.exec(label.value);
  return { ok: true, value: numbered ? numbered[1]! : label.value };
}

/** Everything wrong with one match, in words. */
export function checkMatch(m: MatchTeams, accepted: ReadonlySet<number>): string[] {
  const name = matchName(m.label);
  if (m.red.length > 3 || m.blue.length > 3) return [`${name} has too many places. An alliance has three at most.`];
  const all = teamsIn(m);
  if (all.length === 0) return [`${name} has no teams. It needs at least one.`];
  const problems: string[] = [];
  for (const team of new Set(all)) {
    if (!Number.isInteger(team) || team < 1 || team > MAX_TEAM_NUMBER) {
      problems.push(`${team} isn't a team number.`);
      continue;
    }
    if (m.red.includes(team) && m.blue.includes(team)) problems.push(`Team ${team} is on both alliances in ${name}.`);
    else if (all.indexOf(team) !== all.lastIndexOf(team)) problems.push(`Team ${team} is in ${name} twice.`);
    if (!accepted.has(team)) problems.push(`Team ${team} isn't on the accepted list. Check the number, or accept the team first.`);
  }
  return problems;
}

const split = (text: string) => text.replaceAll('"', "").split(/[,;\t]/).map((p) => p.trim());
const isDash = (cell: string) => /^[-\u2010-\u2015\u2212]+$/.test(cell);
const isEmpty = (cell: string) => cell === "" || isDash(cell);

/**
 * Split a line into its label and the rest. The label may hold a space ("Match 12") and the teams may too.
 * `exact` means each cell is one place, so an empty cell counts.
 */
function splitLine(text: string): { label: string; cells: string[]; exact: boolean } {
  const parts = split(text);
  let label = parts[0]!;
  let rest = parts.slice(1);
  const packed = /^([A-Za-z]+[\s#.:-]*\d+|\S+)((?:\s+\S+)*)$/.exec(label);
  // With commas the first cell is the label, unless team numbers follow it in the same cell.
  if (packed?.[2] && (parts.length === 1 || /^[\d\s]+$/.test(packed[2]))) {
    label = packed[1]!;
    rest = [packed[2].trim(), ...rest];
  }
  const exact = rest.every((p) => !/\s/.test(p)) && parts.length > 1;
  return { label, cells: exact ? rest : rest.flatMap((p) => p.split(/\s+/)).filter((c) => c !== ""), exact };
}

type Heading = { label: number; places: number[] };
const PLACE_NAME = /^(r(?:ed)?|b(?:lue)?)(?:\s*(?:alliance|team|robot))?[\s._#-]*([123])$/i;

/** Which column holds what, from a heading row with names like "Red 1" and "Blue 3". Null if it isn't one. */
function readHeading(raw: string): Heading | null | { problem: string } {
  const cells = split(raw);
  const places = PLACES.map(() => -1);
  let found = 0;
  for (const [i, cell] of cells.entries()) {
    const name = PLACE_NAME.exec(cell);
    if (!name) {
      if (/^\d{1,5}$/.test(cell)) return null; // team numbers: a match called "R1", not a heading
      continue;
    }
    const at = (/^r/i.test(name[1]!) ? 0 : 3) + Number(name[2]) - 1;
    if (places[at] !== -1) return { problem: `The heading has ${PLACES[at]} twice. Name each column once.` };
    places[at] = i;
    found++;
  }
  const named = cells.findIndex((c) => /^(?:match|qual|#|no\b|number)/i.test(c) && !/time/i.test(c));
  if (found === 0 || (found === 1 && named === -1)) return null;
  const label = named !== -1 ? named : cells.findIndex((_, i) => !places.includes(i));
  return label === -1 ? { problem: "The heading needs a column for the match number, called Match." } : { label, places };
}

/** A heading that doesn't name its columns one by one, like "Match, Red, Blue". */
function isPlainHeading(text: string): boolean {
  const { cells } = splitLine(text);
  const numbers = cells.filter((c) => /^\d{1,5}$/.test(c)).map(Number);
  // Team numbers or dashes make it a match, whatever it's called, so one called "Red final" isn't lost.
  if (numbers.some((n) => n > 3) || cells.some(isDash)) return false;
  return /\b(?:red|blue|teams?|r1)/i.test(text) || !/\d/.test(text);
}

/** The six places on a line with no heading above it, or what's wrong with them. */
function placeCells(name: string, { cells, exact }: { cells: string[]; exact: boolean }): { six: string[] } | { problem: string } {
  const filled = cells.filter((c) => !isEmpty(c));
  // Six teams fill six places, so a blank column between red and blue doesn't matter.
  if (filled.length === 6) return { six: filled };
  if (filled.length > 6) return { problem: `${name} has ${filled.length} teams. It can have six at most: three red, then three blue.` };
  // Without separators nobody can tell which place is the empty one.
  if (!exact && cells.length < 6) return { problem: `${name} has ${filled.length} ${filled.length === 1 ? "team" : "teams"}. Put a dash in each empty place, so the others keep theirs.` };
  if (cells.slice(6).some((c) => !isEmpty(c))) return { problem: `${name} has more than six places. Use three red, then three blue, or add a heading row with names like Red 1 and Blue 3.` };
  return { six: Array.from({ length: 6 }, (_, i) => cells[i] ?? "") };
}

/**
 * Read pasted text or CSV: a label, then red 1-3 and blue 1-3, or the columns a heading row names.
 * An empty cell or a dash is an empty place. Reports every problem it finds, with line numbers.
 */
export function readMatches(text: string, accepted: ReadonlySet<number>): { matches: MatchTeams[]; problems: Problem[]; more: number } {
  const stop = (message: string, line: number | null = null) => ({ matches: [], problems: [{ line, message }], more: 0 });
  if (text.length > MAX_IMPORT_CHARS) return stop("That's too much text for a match list. Paste only the matches.");
  const lines = text.replace(/^\ufeff/, "").split(/\r\n?|\n/)
    .map((raw, i) => ({ line: i + 1, raw }))
    .filter(({ raw }) => /[^\s,;"]/.test(raw));
  const heading = lines[0] ? readHeading(lines[0].raw) : null;
  if (heading && "problem" in heading) return stop(heading.problem, lines[0]!.line);
  if (heading || (lines[0] && isPlainHeading(lines[0].raw.trim()))) lines.shift();
  if (lines.length === 0) return stop("There are no matches here yet. Put one match on each line.");
  if (lines.length > MAX_MATCHES) return stop(`There are ${lines.length} matches. The most you can save is ${MAX_MATCHES}.`);

  const problems: Problem[] = [];
  const read: Line[] = [];
  for (const { line, raw } of lines) {
    // With a heading the columns are counted from the very start of the line.
    const columns = heading ? split(raw) : [];
    const plain = splitLine(raw.trim());
    const named = heading?.places.map((i) => columns[i] ?? "");
    const rawLabel = heading ? columns[heading.label] ?? "" : plain.label;
    if (named && rawLabel === "" && named.every(isEmpty)) continue; // a row with only scores or notes in it
    const label = cleanLabel(rawLabel);
    if (!label.ok) {
      problems.push({ line, message: label.message });
      continue;
    }
    const wrong = (named ?? plain.cells).filter((c) => !isEmpty(c) && !/^\d{1,5}$/.test(c));
    if (wrong.length > 0) {
      for (const c of wrong) problems.push({ line, message: `"${c.slice(0, 20)}" isn't a team number.` });
      continue;
    }
    const placed = named ? { six: named } : placeCells(matchName(label.value), plain);
    if ("problem" in placed) {
      problems.push({ line, message: placed.problem });
      continue;
    }
    read.push({ line, label: label.value, places: placed.six.map((c) => (isEmpty(c) ? null : Number(c))) });
  }

  const seen = new Map<string, number>();
  const matches = read.map(({ line, label, places }) => {
    const match = { label, ...sidesOf(places) };
    const earlier = seen.get(label.toLowerCase());
    if (earlier !== undefined) problems.push({ line, message: `${matchName(label)} is already on line ${earlier}. Each match needs its own number.` });
    else seen.set(label.toLowerCase(), line);
    for (const message of checkMatch(match, accepted)) problems.push({ line, message });
    return match;
  });
  if (matches.length === 0 && problems.length === 0) return stop("There are no matches here yet. Put one match on each line.");
  problems.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  return { matches, problems: problems.slice(0, MAX_PROBLEMS), more: Math.max(0, problems.length - MAX_PROBLEMS) };
}
