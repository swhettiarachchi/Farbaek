/**
 * Survey data handed from Chat to Survey Studio (stage 359, ADR 0364). Someone who writes "generate a survey plan from this data"
 * in Chat has pasted points, or bearings and distances, or attached a file of them. Farbaek AI never draws the plan or works its
 * figures out: the rows are taken as they were typed, carried to Survey Studio's start screen in this tab's own storage (never in an
 * address), and read there by the same tested readers as an uploaded file, where the person checks them before anything is made.
 *
 * Nothing here changes a figure, and nothing is left behind unsaid. A table is carried whole, from its first row to its last with
 * every line between them as typed, so a line the readers can't read is theirs to name; rows in another part of the message, and
 * files that couldn't be brought, are counted and said on the start screen.
 *
 * This file imports nothing: Chat loads it, and Chat shouldn't carry the survey readers for a button most answers never show.
 */

/** Where the data waits between Chat and the start screen: in this tab's own storage, which closes with the tab. */
export const SURVEY_HANDOFF_KEY = "farbaek.survey-handoff";

export const SURVEY_HANDOFF_LIMITS = {
  /** Files carried at once: the pasted rows and the message's attachments. */
  files: 6,
  /** One file, in characters: what the survey readers take (IMPORT_LIMITS.maxBytes; a test holds the two together). */
  fileChars: 2 * 1024 * 1024,
  /** All of it together, in characters: what a browser's storage takes beside everything else kept there. */
  totalChars: 3 * 1024 * 1024,
  /** How long it waits. Data left longer was never picked up, and is dropped unread. */
  ageMs: 10 * 60 * 1000,
  /** The fewest rows that are worth carrying: a lot needs three points, a traverse a start and two legs. */
  rows: 3,
  /** Lines that aren't rows a table may hold between two of its rows and still be one table: a remark, a blank line or two. */
  gap: 2,
} as const;

/** The name the pasted rows have as a file on the start screen. */
export const PASTED_NAME = "Pasted in Chat.csv";

export interface CarriedFile {
  name: string;
  content: string;
}

/** What the start screen is handed, and what it must say could not be. */
export interface SurveyHandOff {
  files: CarriedFile[];
  /** Lines of the message that read as rows and weren't carried: another table in it. */
  leftOut: number;
  /** Attached files that couldn't be brought (too large, or not read back), by name. */
  skipped: string[];
}

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const COLUMN_WORD = /^(?:point|points|pt|pt\.?\s*no\.?|no\.?|number|id|name|station|stn|e|n|x|y|z|h|east|easting|eastings|north|northing|northings|height|elev|elevation|level|rl|code|codes|desc|description|remark|remarks|note|from|to|bearing|distance|kind)$/i;

/** A line's cells by the separator it uses: commas, tabs or semicolons when it has one, else runs of spaces. */
function cells(line: string): { cells: string[]; spaced: boolean } {
  const by = line.includes("\t") ? "\t" : line.includes(",") ? "," : line.includes(";") ? ";" : null;
  if (by) return { cells: line.split(by).map((c) => c.trim()), spaced: false };
  return { cells: line.trim().split(/\s+/), spaced: true };
}

/** A field book's own lines: a starting point, or a leg by bearing and distance (fieldbook.ts). */
const isFieldBookLine = (line: string) => /^\s*(?:start|leg)\s*,/i.test(line);

/**
 * What a line is: a field book's line, a row of a table (at least three cells, two of them plain numbers, the first one word or
 * number, as a point's number is), or neither. A row separated only by spaces must be mostly numbers and short, since a sentence
 * with two years in it is spaces and numbers too. This only finds where a table starts and ends: a line between two rows is
 * carried whatever it is ("BM 1,1030.00,2020.00" is a point, though its name is two words), and the reader says what it makes of it.
 */
function lineKind(line: string): "book" | "row" | null {
  if (isFieldBookLine(line)) return "book";
  const c = cells(line);
  const filled = c.cells.filter((x) => x !== "");
  // "and we sold 1, 2, 3" has three cells and two numbers; its first cell is a phrase, which a point's name ("BM 1") isn't.
  if (filled.length < 3 || (c.cells[0] ?? "").trim().split(/\s+/).length > 2) return null;
  const numbers = filled.filter((x) => NUMBER.test(x)).length;
  if (numbers < 2) return null;
  return !c.spaced || (filled.length <= 8 && numbers * 2 >= filled.length) ? "row" : null;
}

/** True for a line of column names over a table: every cell a word a points file's header uses, and none a number. */
function isHeaderLine(line: string): boolean {
  const filled = cells(line).cells.filter((x) => x !== "");
  return filled.length >= 3 && filled.every((x) => COLUMN_WORD.test(x.replace(/[()]/g, "").trim()));
}

interface Table {
  /** The lines to carry: the column names when there are any, then everything from the first row to the last, as typed. */
  lines: string[];
  /** How many of them read as rows. */
  rows: number;
  /** Whether the person marked it as data, between ``` fences. */
  fenced: boolean;
}

/**
 * The tables in some lines: each runs from a row to the last row of its kind that follows within a few lines, and holds every
 * line between them. The line of column names right above a table of points goes with it; a field book has none.
 */
function tablesIn(lines: readonly string[], fenced: boolean): Table[] {
  const kinds = lines.map(lineKind);
  const out: Table[] = [];
  let i = 0;
  while (i < lines.length) {
    const kind = kinds[i];
    if (!kind) {
      i += 1;
      continue;
    }
    let last = i;
    let rows = 1;
    for (let j = i + 1; j < lines.length && j - last <= SURVEY_HANDOFF_LIMITS.gap + 1; j++) {
      if (kinds[j] === kind) {
        last = j;
        rows += 1;
      } else if (kinds[j]) break;
    }
    const header = kind === "row" && i > 0 && isHeaderLine(lines[i - 1]!) ? [lines[i - 1]!.trim()] : [];
    out.push({ lines: [...header, ...lines.slice(i, last + 1).map((l) => l.trim())], rows, fenced });
    i = last + 1;
  }
  return out;
}

/**
 * The survey data typed or pasted in a message: one table as it was written, without the words around it, or null when the
 * message holds no table of at least three rows. A table between ``` fences is taken before any outside them, since that is how
 * a careful person marks pasted data; otherwise the one with the most rows. `leftOut` counts the rows of the message's other
 * tables, so the start screen can say they weren't brought.
 */
export function surveyRowsFound(message: string): { rows: string; leftOut: number } | null {
  const lines = message.replace(/\r\n?/g, "\n").slice(0, SURVEY_HANDOFF_LIMITS.fileChars).split("\n");
  // The message in parts: outside fences and inside them. A table never runs across a fence.
  const tables: Table[] = [];
  let part: string[] = [];
  let inside = false;
  const close = () => {
    tables.push(...tablesIn(part, inside));
    part = [];
  };
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      close();
      inside = !inside;
    } else part.push(line);
  }
  close();
  const enough = tables.filter((t) => t.rows >= SURVEY_HANDOFF_LIMITS.rows);
  const pool = enough.some((t) => t.fenced) ? enough.filter((t) => t.fenced) : enough;
  const best = pool.reduce<Table | null>((a, b) => (a === null || b.rows > a.rows ? b : a), null);
  if (!best) return null;
  return { rows: best.lines.join("\n"), leftOut: tables.reduce((n, t) => n + (t === best ? 0 : t.rows), 0) };
}

/** The rows alone (see surveyRowsFound). */
export const surveyRowsIn = (message: string): string | null => surveyRowsFound(message)?.rows ?? null;

/** True for an attachment Chat keeps as text that a survey reader may be able to read: a points file, LandXML, JobXML or GeoJSON. */
export function couldBeSurveyFile(file: { name: string; kind: string }): boolean {
  return file.kind === "text" && (/\.(?:csv|tsv|txt|xml|json)$/i.test(file.name) || !/\.[A-Za-z0-9]{1,8}$/.test(file.name));
}

/**
 * What a conversation has for Survey Studio: the newest of the person's own messages that holds data rows or a file a survey reader
 * may read. "From this data" often points at the message before, so earlier messages are looked at too, newest first. An answer's
 * text is never a source: figures a model wrote are not a survey.
 */
export function surveyDataSource(messages: readonly { role: string; content: string; files?: readonly { id: string; name: string; kind: string }[] }[]): { rows: string | null; leftOut: number; attachments: { id: string; name: string }[]; skipped: string[] } {
  for (const m of [...messages].reverse()) {
    if (m.role !== "user") continue;
    const found = surveyRowsFound(m.content);
    const attachments = (m.files ?? []).filter(couldBeSurveyFile).map((f) => ({ id: f.id, name: f.name }));
    if (!found && attachments.length === 0) continue;
    const room = SURVEY_HANDOFF_LIMITS.files - (found ? 1 : 0);
    return { rows: found?.rows ?? null, leftOut: found?.leftOut ?? 0, attachments: attachments.slice(0, room), skipped: attachments.slice(room).map((a) => cleanName(a.name)) };
  }
  return { rows: null, leftOut: 0, attachments: [], skipped: [] };
}

function cleanName(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f]+/g, "").replace(/[\\/]+/g, "-").trim().slice(0, 150) || "From Chat.csv";
}

/**
 * The hand-off as the text kept in storage. A file that is empty, larger than the readers take, or more than fits beside the
 * others isn't kept: its name goes with those that couldn't be brought, so the start screen says so. An empty hand-off is still
 * written: it says the button was pressed and nothing could be brought, which the start screen tells the person.
 *
 * `viewer` is the person it is for, when Chat knows: the start screen takes it only for the same person.
 */
export function packSurveyHandOff(handOff: { files: readonly CarriedFile[]; leftOut?: number; skipped?: readonly string[]; viewer?: string | null }, now: number): string {
  const kept: CarriedFile[] = [];
  const skipped = (handOff.skipped ?? []).map(cleanName);
  let total = 0;
  for (const f of handOff.files) {
    if (kept.length >= SURVEY_HANDOFF_LIMITS.files || !f.content.trim() || f.content.length > SURVEY_HANDOFF_LIMITS.fileChars || total + f.content.length > SURVEY_HANDOFF_LIMITS.totalChars) {
      skipped.push(cleanName(f.name));
      continue;
    }
    total += f.content.length;
    kept.push({ name: cleanName(f.name), content: f.content });
  }
  return JSON.stringify({ v: 1, at: now, for: handOff.viewer ?? null, files: kept, leftOut: Math.max(0, Math.floor(handOff.leftOut ?? 0)), skipped: skipped.slice(0, 12) });
}

/**
 * What storage holds, checked before any of it is used: storage is only as trustworthy as everything that can write to it. Anything
 * that isn't the shape packSurveyHandOff writes, is too large, has waited too long, or was left for another person is nothing.
 *
 * `viewer` is the person on the start screen, or null where the screen doesn't know (the demo workspace).
 */
export function readSurveyHandOff(raw: string | null, now: number, viewer: string | null = null): SurveyHandOff | null {
  // Escaping can double a file of tabs and quotes; the files themselves are measured exactly below.
  if (!raw || raw.length > SURVEY_HANDOFF_LIMITS.totalChars * 2 + 65_536) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const v = value as { v?: unknown; at?: unknown; for?: unknown; files?: unknown; leftOut?: unknown; skipped?: unknown };
  if (v.v !== 1 || typeof v.at !== "number" || !Number.isFinite(v.at) || now - v.at > SURVEY_HANDOFF_LIMITS.ageMs || v.at - now > 60_000 || !Array.isArray(v.files)) return null;
  if (viewer !== null && v.for !== viewer) return null;
  const files: CarriedFile[] = [];
  let total = 0;
  for (const f of v.files.slice(0, SURVEY_HANDOFF_LIMITS.files) as unknown[]) {
    if (typeof f !== "object" || f === null) continue;
    const { name, content } = f as { name?: unknown; content?: unknown };
    if (typeof name !== "string" || typeof content !== "string" || !content.trim() || content.length > SURVEY_HANDOFF_LIMITS.fileChars) continue;
    total += content.length;
    if (total > SURVEY_HANDOFF_LIMITS.totalChars) break;
    files.push({ name: cleanName(name), content });
  }
  const leftOut = typeof v.leftOut === "number" && Number.isInteger(v.leftOut) && v.leftOut > 0 ? Math.min(v.leftOut, 100_000) : 0;
  const skipped = Array.isArray(v.skipped) ? v.skipped.filter((s): s is string => typeof s === "string").slice(0, 12).map(cleanName) : [];
  return { files, leftOut, skipped };
}

/**
 * What the start screen says about a hand-off, in whole sentences: where the files came from, and everything that wasn't brought.
 * `shown` is how many of the carried files are on the screen now (the person may have removed some).
 */
export function handOffWords(handOff: Pick<SurveyHandOff, "leftOut" | "skipped">, shown: number): string {
  const out: string[] = [];
  if (shown === 0) out.push("Farbaek found no rows of survey data and no file it could bring from your chat. Add your files here: an Excel workbook, a photo of a sketch or a PDF is added on this screen.");
  else out.push(`${shown === 1 ? "This is the survey data from your chat" : `These are the ${shown} files of survey data from your chat`}, as you gave ${shown === 1 ? "it" : "them"}. Check what Farbaek read below, add anything else the plan needs, then press Generate Plan. Nothing is made until you do.`);
  if (handOff.leftOut > 0) out.push(`${handOff.leftOut === 1 ? "1 more line of your message reads as a row" : `${handOff.leftOut} more lines of your message read as rows`}, in another part of it, and ${handOff.leftOut === 1 ? "wasn't" : "weren't"} brought: add ${handOff.leftOut === 1 ? "it" : "them"} here if ${handOff.leftOut === 1 ? "it belongs" : "they belong"} to this survey.`);
  if (handOff.skipped.length > 0) out.push(`${handOff.skipped.join(", ")} couldn't be brought from Chat (too large, or it couldn't be read back): add ${handOff.skipped.length === 1 ? "it" : "them"} here.`);
  return out.join(" ");
}
