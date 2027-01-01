/** CSV in and out for teams. Pure: no database, no clock. */
import { cleanLine, cleanTeamNumber, cleanText, type Checked } from "./validate";

export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_BYTES = 200_000;
const MAX_PROBLEMS = 50;

export type Problem = { line: number; message: string };
export type ImportStatus = "requested" | "accepted" | "waitlisted" | "withdrawn";
/** A missing field means the cell was blank or the column isn't there: leave what's saved alone. */
export type TeamRow = {
  line: number; number: number; name?: string; status?: ImportStatus; headcount?: number; needs?: string; notes?: string; pit?: string;
  feeReceived?: boolean; formsReceived?: boolean; contactName?: string; contactEmail?: string; contactPhone?: string;
};

/** Column titles in export order. Import accepts these in any order and ignores others. */
export const TEAM_COLUMNS = [
  "Team number", "Team name", "Status", "Headcount", "Contact name", "Contact email", "Contact phone", "Needs",
  "Fee received", "Forms received", "Pit", "Notes", "Checked in",
] as const;
type Column = (typeof TEAM_COLUMNS)[number];

// A cell starting with one of these can run as a formula in a spreadsheet. The
// wide forms do the same in some East Asian versions.
const RISKY = /^'*[=+\-@\t\r\n\uff1d\uff0b\uff0d\uff20]/;

/** Put ' in front of anything a spreadsheet could run. `restore` takes off exactly one. */
export const neutralize = (cell: string) => (RISKY.test(cell) ? `'${cell}` : cell);
export const restore = (cell: string) => (cell.startsWith("'") && RISKY.test(cell) ? cell.slice(1) : cell);

/** Every cell is quoted. Starts with a UTF-8 mark so spreadsheets read accents correctly. */
export function toCsv(rows: string[][]): string {
  const line = (cells: string[]) => cells.map((c) => `"${neutralize(c).replace(/"/g, '""')}"`).join(",");
  return `\ufeff${rows.map(line).join("\r\n")}\r\n`;
}

/** Split CSV text into rows. `line` is where the row starts in the file. Blank lines are left out. */
export function parseCsv(input: string): { rows: { line: number; cells: string[] }[]; problem?: Problem } {
  const text = input.replace(/^\ufeff/, "");
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let quoteLine = 0;
  let line = 1;
  let start = 1;
  const endRow = () => {
    cells.push(cell);
    if (cells.some((c) => c.trim() !== "")) rows.push({ line: start, cells });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const isBreak = c === "\n" || c === "\r";
    if (isBreak && c === "\r" && text[i + 1] === "\n") i++;
    if (isBreak) line++;
    if (quoted) {
      if (c !== '"') cell += isBreak ? "\n" : c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === "") {
      quoted = true;
      quoteLine = line;
    } else if (c === ",") {
      cells.push(cell);
      cell = "";
    } else if (isBreak) {
      endRow();
      start = line;
    } else cell += c;
  }
  if (quoted) return { rows, problem: { line: quoteLine, message: 'A quote mark (") is opened here and never closed.' } };
  endRow();
  return { rows };
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const ALSO: Record<string, Column> = { number: "Team number", team: "Team number", name: "Team name", email: "Contact email", phone: "Contact phone", people: "Headcount" };
const COLUMN_BY_NAME = new Map<string, Column>([...TEAM_COLUMNS.map((c) => [plain(c), c] as const), ...Object.entries(ALSO)]);

function readWhole(text: string, label: string, max: number): Checked<number> {
  const value = /^\d{1,7}$/.test(text) ? Number(text) : 0;
  return value >= 1 && value <= max ? { ok: true, value } : { ok: false, message: `${label} must be a whole number from 1 to ${max}.` };
}
function readYesNo(text: string, label: string): Checked<boolean> {
  const t = text.toLowerCase();
  if (["yes", "y", "true", "1", "x"].includes(t)) return { ok: true, value: true };
  if (["no", "n", "false", "0"].includes(t)) return { ok: true, value: false };
  return { ok: false, message: `${label} must be Yes or No.` };
}
function readStatus(text: string): Checked<ImportStatus> {
  const t = text.toLowerCase();
  return t === "requested" || t === "accepted" || t === "waitlisted" || t === "withdrawn"
    ? { ok: true, value: t } : { ok: false, message: "Status must be Requested, Accepted, Waitlisted or Withdrawn." };
}

/** Read a teams file. Any problem means nothing should be imported. Contacts are checked where they are saved. */
export function readTeamRows(input: string, maxHeadcount: number): { rows: TeamRow[]; problems: Problem[]; ignored: string[] } {
  const stop = (line: number, message: string) => ({ rows: [], problems: [{ line, message }], ignored: [] });
  if (input.length > MAX_IMPORT_BYTES || new TextEncoder().encode(input).length > MAX_IMPORT_BYTES) {
    return stop(1, "The file is too big. Keep it under 200 kB.");
  }
  const parsed = parseCsv(input);
  if (parsed.problem) return stop(parsed.problem.line, parsed.problem.message);
  const [header, ...body] = parsed.rows;
  if (!header) return stop(1, "The file is empty.");
  const columns = header.cells.map((c) => COLUMN_BY_NAME.get(plain(c)));
  if (!columns.includes("Team number")) return stop(header.line, 'The first line must be column titles, with one called "Team number".');
  const named = columns.filter((c) => c !== undefined);
  const twice = named.find((c, i) => named.indexOf(c) !== i);
  if (twice) return stop(header.line, `There are two "${twice}" columns. Keep one.`);
  if (body.length === 0) return stop(header.line, "There are no teams under the column titles.");
  if (body.length > MAX_IMPORT_ROWS) return stop(body[MAX_IMPORT_ROWS]!.line, `Import at most ${MAX_IMPORT_ROWS} teams at a time.`);

  const rows: TeamRow[] = [];
  const problems: Problem[] = [];
  const firstLine = new Map<number, number>();
  for (const { line, cells } of body) {
    if (cells.length > columns.length && cells.slice(columns.length).some((c) => c.trim() !== "")) {
      problems.push({ line, message: "This line has more cells than there are column titles. Put quotes around text that has commas." });
      continue;
    }
    const cell = (column: Column) => {
      const at = columns.indexOf(column);
      return at < 0 ? "" : restore(cells[at]?.trim() ?? "");
    };
    /** Blank cells are skipped; bad ones are noted. */
    const take = <T>(column: Column, read: (text: string) => Checked<T>): T | undefined => {
      const text = cell(column);
      if (text === "") return undefined;
      const result = read(text);
      if (result.ok) return result.value;
      problems.push({ line, message: result.message });
      return undefined;
    };
    const number = cleanTeamNumber(/^\d{1,7}$/.test(cell("Team number")) ? Number(cell("Team number")) : 0);
    if (!number.ok) {
      problems.push({ line, message: number.message });
      continue;
    }
    const earlier = firstLine.get(number.value);
    if (earlier !== undefined) problems.push({ line, message: `Team ${number.value} is already on line ${earlier}.` });
    else firstLine.set(number.value, line);
    rows.push({
      line, number: number.value,
      name: take("Team name", (t) => cleanLine(t, "Team name", 80)),
      status: take("Status", readStatus),
      headcount: take("Headcount", (t) => readWhole(t, "Headcount", maxHeadcount)),
      needs: take("Needs", (t) => cleanText(t, "Needs", 500)),
      notes: take("Notes", (t) => cleanText(t, "Notes", 2000)),
      pit: take("Pit", (t) => cleanLine(t, "Pit", 20)),
      feeReceived: take("Fee received", (t) => readYesNo(t, "Fee received")),
      formsReceived: take("Forms received", (t) => readYesNo(t, "Forms received")),
      contactName: cell("Contact name") || undefined,
      contactEmail: cell("Contact email") || undefined,
      contactPhone: cell("Contact phone") || undefined,
    });
  }
  const ignored = header.cells.filter((c, i) => c.trim() !== "" && (columns[i] === undefined || columns[i] === "Checked in")).map((c) => c.trim().slice(0, 40));
  return { rows, problems: problems.slice(0, MAX_PROBLEMS), ignored };
}
