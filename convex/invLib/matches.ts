/** Pure rules for reading and checking a match list. */
import { MAX_TEAM_NUMBER, cleanLine, type Checked } from "./validate";

export const MAX_MATCHES = 300;
/** Room for 300 long lines. */
export const MAX_IMPORT_CHARS = 40_000;
const MAX_LABEL = 20;
const MAX_PROBLEMS = 50;

export type MatchTeams = { label: string; red: number[]; blue: number[] };
export type Problem = { line: number | null; message: string };
type Line = { line: number; label: string; teams: number[] };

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
  const count = m.red.length + m.blue.length;
  if (m.red.length !== 3 || m.blue.length !== 3) {
    return [`${name} has ${count} ${count === 1 ? "team" : "teams"}. It needs six: three red, then three blue.`];
  }
  const problems: string[] = [];
  const all = [...m.red, ...m.blue];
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

/** Split a line into its label and the rest. The label may hold a space ("Match 12") and the teams may too. */
function splitLine(text: string): { label: string; cells: string[] } {
  const parts = text.replaceAll('"', "").split(/[,;\t]/).map((p) => p.trim());
  let label = parts[0]!;
  let rest = parts.slice(1);
  const packed = /^([A-Za-z]+[\s#.:-]*\d+|\S+)((?:\s+\S+)*)$/.exec(label);
  // With commas the first cell is the label, unless team numbers follow it in the same cell.
  if (packed?.[2] && (parts.length === 1 || /^[\d\s]+$/.test(packed[2]))) {
    label = packed[1]!;
    rest = [packed[2], ...rest];
  }
  return { label, cells: rest.flatMap((p) => p.split(/\s+/)).filter((c) => c !== "") };
}

/** A heading like "Match, Red 1, Red 2". Never a line that holds six team numbers, so a match called "R1" isn't lost. */
function isHeader(text: string): boolean {
  const numbers = splitLine(text).cells.filter((c) => /^\d{1,5}$/.test(c));
  if (numbers.length >= 6 && numbers.join() !== "1,2,3,1,2,3") return false;
  return /\b(?:red|blue|teams?|r1)/i.test(text) || !/\d/.test(text);
}

/** Read pasted text or CSV: a label, then red 1-3 and blue 1-3. Reports every problem it finds, with line numbers. */
export function readMatches(text: string, accepted: ReadonlySet<number>): { matches: MatchTeams[]; problems: Problem[]; more: number } {
  const stop = (message: string) => ({ matches: [], problems: [{ line: null, message }], more: 0 });
  if (text.length > MAX_IMPORT_CHARS) return stop("That's too much text for a match list. Paste only the matches.");
  const lines = text.replace(/^\ufeff/, "").split(/\r\n?|\n/)
    .map((raw, i) => ({ line: i + 1, raw: raw.trim() }))
    .filter(({ raw }) => /[^\s,;"]/.test(raw));
  if (lines[0] && isHeader(lines[0].raw)) lines.shift();
  if (lines.length === 0) return stop("There are no matches here yet. Put one match on each line.");
  if (lines.length > MAX_MATCHES) return stop(`There are ${lines.length} matches. The most you can save is ${MAX_MATCHES}.`);

  const problems: Problem[] = [];
  const read: Line[] = [];
  for (const { line, raw } of lines) {
    const { label: rawLabel, cells } = splitLine(raw);
    const label = cleanLabel(rawLabel);
    if (!label.ok) {
      problems.push({ line, message: label.message });
      continue;
    }
    const wrong = cells.filter((c) => !/^\d{1,5}$/.test(c));
    if (wrong.length > 0) {
      for (const c of wrong) problems.push({ line, message: `"${c.slice(0, 20)}" isn't a team number.` });
      continue;
    }
    read.push({ line, label: label.value, teams: cells.map(Number) });
  }

  const seen = new Map<string, number>();
  const matches = read.map(({ line, label, teams }) => {
    const match = { label, red: teams.slice(0, 3), blue: teams.slice(3) };
    const earlier = seen.get(label.toLowerCase());
    if (earlier !== undefined) problems.push({ line, message: `${matchName(label)} is already on line ${earlier}. Each match needs its own number.` });
    else seen.set(label.toLowerCase(), line);
    for (const message of checkMatch(match, accepted)) problems.push({ line, message });
    return match;
  });
  problems.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  return { matches, problems: problems.slice(0, MAX_PROBLEMS), more: Math.max(0, problems.length - MAX_PROBLEMS) };
}
