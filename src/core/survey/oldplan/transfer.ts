/**
 * The new plan set beside the old one it was read from (stage 361, ADR 0368). For every line of writing the reader listed on the old
 * plan, tested code looks at the sheet the new plan really draws and at the plan's own record, and says one of six things: it is on
 * the new plan; it is there in other words on purpose, with the reason; the plan's words differ from the paper's; it isn't on the new
 * plan; it was hard to read and nobody has checked it; or the surveyor left it off. No model takes part, and nothing is put on a plan
 * or taken off one here: this only reports.
 *
 * It compares writing, never land. Whether a side's bearing and distance are the paper's is the figures' own check (figures.ts).
 */
import { MONTH_PATTERN, fold, isoDateOf, itemWords, monthOf } from "../ai-draft";
import { itemLabel } from "../compare";
import { provenanceLive, settingsSchema, type SurveyDocument } from "../document";
import { readStatedExtent } from "../extent";
import type { Finding } from "../qc";
import type { SceneText, SheetPage } from "../sheet/scene";
import { givenByKind, hasRun, planIsAs, tokensOf } from "./inventory";
import { LINE_KIND_WORDS, type LineKind, type OwnFacts, type PlanAs, type ReadLine } from "./lines";

/** Where on the new plan a line was found. */
export type TransferPlace = "title" | "drawing" | "overleaf";
export const PLACE_WORDS: Record<TransferPlace, string> = { title: "in the title block", drawing: "on the drawing", overleaf: "overleaf" };

export const TRANSFER_STATES = ["missing", "differs", "unclear", "changed", "carried", "left"] as const;
export type TransferState = (typeof TRANSFER_STATES)[number];
/** The states that wait for the surveyor: a plan with one of these isn't yet checked against its old plan. */
export const OPEN_STATES: ReadonlySet<TransferState> = new Set<TransferState>(["missing", "differs", "unclear"]);

export const STATE_WORDS: Record<TransferState, string> = {
  missing: "Not on the new plan",
  differs: "Differs from the paper",
  unclear: "Hard to read",
  changed: "Changed on purpose",
  carried: "On the new plan",
  left: "Left off by you",
};

/**
 * What one press can do about a line. `note` puts its words in the plan's notes; `place` leads to the list of things to place;
 * `scale` draws the new plan at the scale the old plan prints; `extent` makes the extent line give the old plan's extent, as stated.
 */
export type TransferFix = "note" | "place" | "scale" | "extent";

/** The scale an old plan prints, as the figure after "1:", when it prints one a sheet can be drawn at. Never worked out from anything. */
export function printedScale(doc: SurveyDocument): number | null {
  const m = /^\s*1\s*[:/]\s*(\d{2,6})\s*$/.exec(doc.detailsRead?.own?.scale ?? "");
  if (!m) return null;
  const n = Number(m[1]);
  return settingsSchema.shape.scale.safeParse(n).success ? n : null;
}

/** The plan drawn at the scale its old plan prints. Null when the old plan prints none, or the plan is at it already. */
export function atPrintedScale(doc: SurveyDocument): SurveyDocument | null {
  const n = printedScale(doc);
  if (n === null || doc.settings.scale === n) return null;
  return { ...doc, settings: { ...doc.settings, scale: n } };
}

export interface TransferLine {
  id: string;
  words: string;
  kind: LineKind;
  state: TransferState;
  /** Where the new plan has it, in words. */
  where?: string;
  /** Why it stands as it does. */
  why?: string;
  /** What the new plan prints in its place. */
  now?: string;
  fix?: TransferFix;
  /** The field it was read into is empty now, so there is nothing on the plan to call right: it is filled in, or left off. */
  emptied?: true;
  /** Written or corrected by hand, or a stamp, on the paper. */
  hand?: "handwritten" | "stamp";
  /** The scan, page and part of the page it was read from. */
  file?: number;
  page?: number;
  part?: ReadLine["part"];
}

export interface TransferReport {
  as: PlanAs;
  lines: TransferLine[];
  counts: Record<TransferState, number>;
  /** How many lines wait for the surveyor. */
  open: number;
  /** The paper has more writing than the list holds. */
  cut: boolean;
}

interface Spot {
  tokens: string[];
  place: TransferPlace;
  /** A side's length, a point's own number or its field label: the survey's marks, not the plan's writing. */
  figures?: true;
}

/** The layers that are the sheet's own writing round the drawing: the title block, the Reference, the frame. */
const TITLE_LAYERS: ReadonlySet<string> = new Set(["TITLE", "SHEET"]);

/** Everything the composed sheet writes, as words: each text alone, each part of the sheet joined in the order it's drawn, and each page. */
export interface SheetWords {
  texts: Spot[];
  parts: Spot[];
  pages: Spot[];
  /** Every word the sheet writes anywhere. */
  all: ReadonlySet<string>;
  /** What a named part of the front page prints, joined: the scale, the extent, the plan's number. */
  saying: (entity: string) => string;
  /** The same part as the pieces of text it is drawn in, in reading order. */
  pieces: (entity: string) => readonly string[];
  /** The front of the sheet draws a north arrow: its N may be drawn as strokes, with no text to find. */
  north: boolean;
}

const placeOf = (page: SheetPage, item: SceneText): TransferPlace => (page.role === "overleaf" ? "overleaf" : TITLE_LAYERS.has(item.layer) ? "title" : "drawing");

/**
 * The sheet draws a sentence as many small pieces (a field's words, the fixed words between), and a block's rows from the bottom up.
 * So each part is read as a person reads it: top to bottom, left to right, where its writing is upright; writing turned along a line
 * (a neighbour's name beside its side) keeps the order it was drawn in.
 */
function inReadingOrder(items: readonly SceneText[]): SceneText[] {
  if (items.length < 2 || items.some((i) => Math.abs(i.rotate) > 0.5)) return [...items];
  // Rows first: a raised figure (the 1 of B¹) sits a little above its letter and is still on its row.
  const byY = [...items].sort((a, b) => a.y - b.y);
  const rows: SceneText[][] = [];
  for (const item of byY) {
    const row = rows.at(-1);
    if (row && Math.abs(item.y - row[0]!.y) <= 0.6 * Math.max(item.size, row[0]!.size)) row.push(item);
    else rows.push([item]);
  }
  // Pieces of one row keep the order they were drawn in when they start at the same place (a centred line drawn in one piece).
  return rows.flatMap((row) => row.map((item, i) => ({ item, i })).sort((a, b) => a.item.x - b.item.x || a.i - b.i).map((r) => r.item));
}

/** A point's own number and its field label stand for the point alone: never part of the page's writing. */
const POINT_LAYERS: ReadonlySet<string> = new Set(["POINT_NUMBERS", "FIELD_POINTS", "FIELD_LABELS"]);
/** The layers whose text is the survey's marks, not the plan's writing: a side's length, and a point's number or label. */
const FIGURE_LAYERS: ReadonlySet<string> = new Set(["DIMENSIONS", ...POINT_LAYERS]);

export function sheetWords(pages: readonly SheetPage[]): SheetWords {
  const texts: Spot[] = [];
  const parts: Spot[] = [];
  const whole: Spot[] = [];
  const all = new Set<string>();
  const said = new Map<string, string[]>();
  for (const page of pages) {
    // The page's parts in the order they first appear: a named part's pieces together, any other text by itself.
    const units: { items: SceneText[]; place: TransferPlace; named: boolean }[] = [];
    const byName = new Map<string, number>();
    for (const item of page.items) {
      if (item.kind !== "text") continue;
      const tokens = tokensOf(item.text);
      if (tokens.length === 0) continue;
      const place = placeOf(page, item);
      const marks = POINT_LAYERS.has(item.layer);
      const measured = FIGURE_LAYERS.has(item.layer);
      texts.push(measured ? { tokens, place, figures: true } : { tokens, place });
      // A corner numbered 7 isn't the plan writing "7": a point's number and label are left out of the page's words altogether.
      if (marks) continue;
      // A bare figure among a schedule's rows or the drawing's lengths isn't the plan writing that figure anywhere it matters.
      const figures = page.role === "overleaf" || measured;
      for (const t of tokens) if (!figures || !/^\d+$/.test(t)) all.add(t);
      const name = item.offsetKey ?? item.entity;
      const at = name ? byName.get(name) : undefined;
      if (at !== undefined) units[at]!.items.push(item);
      else {
        if (name) byName.set(name, units.length);
        units.push({ items: [item], place, named: name !== undefined });
      }
    }
    const streams: Record<TransferPlace, string[]> = { title: [], drawing: [], overleaf: [] };
    for (const u of units) {
      const ordered = inReadingOrder(u.items);
      // A side's length is drawn as a named part too, and is still a measurement: a side of 48.22 m isn't the plan writing "4822".
      const written = ordered.filter((i) => !FIGURE_LAYERS.has(i.layer)).flatMap((i) => tokensOf(i.text));
      if (u.named) parts.push(written.length > 0 ? { tokens: written, place: u.place } : { tokens: ordered.flatMap((i) => tokensOf(i.text)), place: u.place, figures: true });
      streams[u.place].push(...written);
      const entity = u.items[0]!.entity;
      if (entity && page.role === "front") said.set(entity, [...(said.get(entity) ?? []), ...ordered.map((i) => i.text.trim())]);
    }
    for (const place of ["title", "drawing", "overleaf"] as const) if (streams[place].length > 0) whole.push({ tokens: streams[place], place });
  }
  const north = pages.some((page) => page.role !== "overleaf" && page.items.some((item) => item.entity === "north"));
  return { texts, parts, pages: whole, all, saying: (entity) => (said.get(entity) ?? []).join(" ").replace(/\s+/g, " ").trim(), pieces: (entity) => said.get(entity) ?? [], north };
}

/** A word short enough to be a letter or a code: found only as a whole piece of text, never inside another. */
const SHORT = 6;

/**
 * Where the sheet writes these words, whole and in order, or null. With `only`, in that place and no other. A point's number, its
 * field label and a side's length are looked at only with `marks`: a lot lettered 4 isn't on a plan because its corner 4 is numbered.
 */
export function findOnSheet(sheet: SheetWords, words: string, only?: TransferPlace, marks = false): TransferPlace | null {
  const run = tokensOf(words);
  if (run.length === 0) return null;
  const here = (s: Spot) => (only === undefined || s.place === only) && (marks || !s.figures);
  if (run.length === 1 && run[0]!.length < SHORT) {
    // A letter, a code, a short number: a piece of text that is that and nothing more, or a part written in pieces (B and its raised 1).
    // Never among the figures of a schedule overleaf, where every small number is some point's.
    const front = (s: Spot) => here(s) && s.place !== "overleaf";
    return (sheet.texts.find((t) => front(t) && t.tokens.length === 1 && t.tokens[0] === run[0]) ?? sheet.parts.find((p) => front(p) && p.tokens.join("") === run[0]))?.place ?? null;
  }
  // Nothing but figures: not among the schedule's overleaf either, where a side of 48.22 m would be a lot "48/22".
  const bare = run.every((t) => /^\d+$/.test(t));
  for (const list of [sheet.texts, sheet.parts, sheet.pages]) {
    const hit = list.find((s) => here(s) && !(bare && s.place === "overleaf") && hasRun(s.tokens, run));
    if (hit) return hit.place;
  }
  return null;
}

/** In how many separate places the front of the sheet writes these words whole. With `only`, in that part of it and no other. */
export function timesOnSheet(sheet: SheetWords, words: string, only?: TransferPlace, marks = false): number {
  const run = tokensOf(words);
  if (run.length === 0) return 0;
  const short = run.length === 1 && run[0]!.length < SHORT;
  const front = (s: Spot) => s.place !== "overleaf" && (only === undefined || s.place === only) && (marks || !s.figures);
  const inTexts = sheet.texts.filter((t) => front(t) && (short ? t.tokens.length === 1 && t.tokens[0] === run[0] : hasRun(t.tokens, run))).length;
  const inParts = sheet.parts.filter((p) => front(p) && (short ? p.tokens.join("") === run[0] : hasRun(p.tokens, run))).length;
  return Math.max(inTexts, inParts);
}

/** Whether `run` is written from the start of one of a part's pieces of text, running on through the pieces after it. */
function beginsAPiece(pieces: readonly string[], run: readonly string[]): boolean {
  if (run.length === 0) return false;
  const tokens = pieces.map((p) => tokensOf(p));
  return tokens.some((_, i) => {
    const rest = tokens.slice(i).flat();
    return rest.length >= run.length && run.every((t, j) => rest[j] === t);
  });
}

/**
 * The words a plan's sentences are built from, which say nothing by themselves: two plans word the same fact with different ones
 * ("situated at ... Village in" beside "in the village of"). They aren't looked for one by one; the names and figures between them are.
 */
export const FRAME_WORDS: ReadonlySet<string> = new Set(
  "alias allotment allotments also being bearing boundaries bounded called claimed containing dated depicted district division divisions existing extent follows from hereby known land lands leveller licensed limits made marked more north east south west northern eastern southern western part particularly plan portion premises province resurvey said same shown situated subdivision survey surveyed surveyor that this thereof together village which with within".split(" "),
);

/** A word that carries something: a name, a number, a code with a figure in it. The small words between them aren't looked for one by one. */
const substantial = (token: string) => (token.length >= 4 && !FRAME_WORDS.has(token)) || /\d/.test(token);

/** The words of a line the sheet writes nowhere, as the paper writes them, each once. */
export function wordsNotOnSheet(sheet: SheetWords, words: string, excused: ReadonlySet<string> = new Set()): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const word of words.split(/\s+/)) {
    const missing = tokensOf(word).filter((t) => substantial(t) && !sheet.all.has(t) && !excused.has(t));
    if (missing.length === 0 || seen.has(fold(word))) continue;
    seen.add(fold(word));
    out.push(word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""));
  }
  return out;
}

/** What the old plan draws on its drawing: its words in the title block alone don't put it there. */
const DRAWN_KINDS: ReadonlySet<LineKind> = new Set<LineKind>(["neighbour", "road", "feature", "lot"]);

/** The part of the sheet that prints a kind of line, by the name the sheet gives it. */
const PART_OF: Partial<Record<LineKind, string[]>> = { plan_number: ["plan-number"], scale: ["scale"], extent: ["extent"], surveyor: ["surveyor", "signature"], date: ["dates"] };

/** Why a new survey doesn't carry a kind of line as printed: it has its own. Said only for a plan that is a new survey of the land. */
const NEW_SURVEY_WHY: Partial<Record<LineKind, string>> = {
  plan_number: "A new survey takes its own plan number.",
  date: "A new survey carries its own dates.",
  surveyor: "The new plan carries the surveyor chosen for it, from that surveyor's own profile.",
  scale: "The new plan's scale is chosen for its paper and the land as surveyed now.",
  north: "The new plan draws its own north.",
  extent: "The new plan prints the extent its own points give.",
  lot: "The new plan letters its own lots.",
};
/** Never copied, whatever the new plan is. */
const NEVER_WHY: Partial<Record<LineKind, string>> = { stamp: "A stamp, seal or registration mark belongs to the old paper and is never copied onto a new plan." };
/** Carried only from the surveyor's own profile, never from a paper. */
const SAME_PLAN_WHY: Partial<Record<LineKind, string>> = { surveyor: "The new plan carries the surveyor chosen for it, from that surveyor's own profile, never a name read off a paper." };

const NOTE_KINDS: ReadonlySet<LineKind> = new Set<LineKind>(["note", "other", "heading", "boundary", "title", "reference", "date", "plan_number", "extent"]);
/** Details kept as a choice, not as words. */
const UNWORDED: ReadonlySet<string> = new Set(["sheet.operation", "sheet.previousPlan.mine"]);
/** A note holds this much (document.ts). */
const NOTE_MAX = 300;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MONTH = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:day of )?${MONTH_PATTERN}\\.?,? (\\d{4})\\b`, "gi");
const MONTH_DAY = new RegExp(`\\b${MONTH_PATTERN}\\.? (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})\\b`, "gi");
const YEAR_MONTH = new RegExp(`\\b(\\d{4}),? ${MONTH_PATTERN}\\.?,? (\\d{1,2})(?:st|nd|rd|th)?\\b(?!,? \\d{4})`, "gi");

/**
 * Every whole date a piece of writing gives, with the words that give it, however the paper writes it: 15.03.1998, 5/3/1998,
 * 15th March 1998, March 15, 1998, 1998 March 15. Only a whole calendar date: "March 1998" is none.
 */
export function datesIn(words: string): { text: string; iso: string }[] {
  const out: { text: string; iso: string }[] = [];
  const put = (text: string, day: string, month: string, year: string) => {
    const mo = monthOf(month);
    const iso = mo > 0 ? isoDateOf(`${day}.${mo}.${year}`) : null;
    if (iso) out.push({ text, iso });
  };
  const spaced = words.replace(/\s+/g, " ");
  for (const m of spaced.matchAll(/\d{1,4}[./-]\d{1,2}[./-]\d{1,4}/g)) {
    const iso = isoDateOf(m[0]);
    if (iso) out.push({ text: m[0], iso });
  }
  for (const m of spaced.matchAll(DAY_MONTH)) put(m[0], m[1]!, m[2]!, m[3]!);
  for (const m of spaced.matchAll(MONTH_DAY)) put(m[0], m[2]!, m[1]!, m[3]!);
  for (const m of spaced.matchAll(YEAR_MONTH)) put(m[0], m[3]!, m[2]!, m[1]!);
  return out;
}

/** Whether the plan's words for a detail are words the paper's line prints: the same date, or the same words in order. */
function agrees(lineWords: string, current: string): boolean {
  const cur = tokensOf(current);
  if (cur.length === 0) return false;
  const line = tokensOf(lineWords);
  if (hasRun(line, cur)) return true;
  // A date is kept as a date however the paper writes it.
  if (ISO_DATE.test(current.trim())) return datesIn(lineWords).some((d) => d.iso === current.trim());
  return false;
}

/**
 * Whether a field holds another fact now than the one this line was read into it as. Making the plan the same plan again, or a new
 * survey of the land, moves the old plan's own number, dates and surveyor between the plan's own fields and the earlier plan's
 * (planAs). The line that filled a field before the move isn't that field's any more: nobody changed the plan's words by hand, so
 * it isn't a difference from the paper. A field the surveyor typed over is not moved on, and is still set beside the line.
 */
function movedOn(doc: SurveyDocument, key: string, words: string): boolean {
  const given = givenByKind(doc, key);
  if (given === undefined) return false;
  const current = itemWords(doc, key).trim();
  if (current !== "" && agrees(words, current)) return false;
  return given;
}

/** The figures a piece of writing gives, in its order, each as written but for noughts put before a whole number (05.00 is 5.00). */
const figuresOf = (s: string): string[] => (s.replace(/(\d),(?=\d{3}(?!\d))/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []).map((n) => n.replace(/^0+(?=\d)/, ""));

/** An extent's figures, each with the unit it is given in by that unit's first letter: "0 A. 2 R. 08.00 P." is 0a, 2r, 8.00p. */
const measuresOf = (s: string): string[] =>
  [...s.replace(/(\d),(?=\d{3}(?!\d))/g, "$1").matchAll(/(\d+(?:\.\d+)?)\s*([a-z]*)/gi)].map((m) => `${m[1]!.replace(/^0+(?=\d)/, "")}${(m[2] ?? "").slice(0, 1).toLowerCase()}`);

/**
 * What a line was set beside when the surveyor said the plan has it right: the words of every detail it was read into, as a short
 * mark. It isn't a secret and proves nothing; it only tells whether those words are still the same.
 */
export function stoodFor(doc: SurveyDocument, line: Pick<ReadLine, "for">): string {
  const said = [...(line.for ?? [])].sort().map((k) => `${k}=${fold(itemWords(doc, k))}`).join("|");
  let h = 0x811c9dc5;
  for (let i = 0; i < said.length; i++) {
    h ^= said.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** What of the old plan's writing no list holds: a scan of it was never listed, or the paper has more than the list holds. */
export type ListGap = "unlisted" | "cut";

/** The gap in the list, until the surveyor says they compared the rest with the paper themselves. */
export function listGap(doc: SurveyDocument): ListGap | null {
  const read = doc.detailsRead;
  if (!read || read.byHand === true) return null;
  if (read.unlisted?.length) return "unlisted";
  return read.cut === true ? "cut" : null;
}

/** The scans that were never listed, by the names they were sent with, in a sentence's words. */
export function unlistedScans(doc: SurveyDocument): string {
  const marks = doc.detailsRead?.unlisted ?? [];
  const names = (doc.detailsRead?.sources ?? []).filter((s) => marks.includes(s.sha256)).map((s) => s.name);
  if (names.length === 0 || names.length < marks.length) return marks.length === 1 ? "one of the scans" : "some of the scans";
  return inWords(names);
}

const inWords = (names: readonly string[]): string => (names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`);

/**
 * Scans beside listed ones that no line on the list came from, in a sentence, or null. It holds nothing: writing seen in two photos
 * of one sheet is listed once, so a second photo of it may have no line of its own. It may also be a page the reader passed over,
 * which only the surveyor can tell. A scan known not to be listed is said by its own mark.
 */
export function scansWithNoLine(doc: SurveyDocument): string | null {
  const read = doc.detailsRead;
  const lines = read?.inventory ?? [];
  // A line with no place of its own can't say which scan it came from, so neither can this.
  if (lines.length === 0 || lines.some((l) => l.file === undefined)) return null;
  const from = new Set(lines.map((l) => l.file));
  const names = (read?.sources ?? []).filter((s, i) => !from.has(i + 1) && !read?.unlisted?.includes(s.sha256)).map((s) => s.name);
  if (names.length === 0) return null;
  return `No line on this list came from ${inWords(names)}. Writing seen in two photos of one sheet is listed once; if ${names.length === 1 ? "it shows" : "they show"} anything else, read ${names.length === 1 ? "it" : "them"} again alone.`;
}

/** The plan with the surveyor's word that they compared with the paper what no list holds, or with it taken back. */
export function comparedByHand(doc: SurveyDocument, yes: boolean): SurveyDocument {
  const read = doc.detailsRead;
  if (!read) return doc;
  const rest = { ...read };
  delete rest.byHand;
  return { ...doc, detailsRead: yes ? { ...rest, byHand: true as const } : rest };
}

/**
 * On a new survey, whether the title cites the old plan as this line names it: by its number, or by its date. Null for a line that
 * names neither (the date it was surveyed on, another file's number), which a new survey doesn't carry.
 */
function citesOldPlan(doc: SurveyDocument, sheet: SheetWords, own: OwnFacts, l: ReadLine): boolean | null {
  if (l.kind === "plan_number") {
    const number = tokensOf(own.planNumber ?? "");
    if (number.length === 0 || !hasRun(tokensOf(l.words), number)) return null;
    return hasRun(tokensOf(doc.sheet.previousPlan.number), number) && number.every((t) => sheet.all.has(t));
  }
  if (l.kind === "date") {
    const date = datesIn(own.planDate ?? "")[0]?.iso;
    if (!date || !datesIn(l.words).some((d) => d.iso === date)) return null;
    return doc.sheet.previousPlan.date === date;
  }
  return null;
}

/** The plan's extent line giving the extent the old plan states, as stated (ADR 0252). Null where it can't, or does already. */
export function statedOnFace(doc: SurveyDocument): SurveyDocument | null {
  if (doc.settings.template !== "classic" || doc.settings.deedExtentOnFace === true) return null;
  if (doc.sheet.extractOf && doc.lots.some((l) => l.id === doc.sheet.extractOf)) return null;
  if (readStatedExtent(doc.sheet.statedExtent) === null) return null;
  return { ...doc, settings: { ...doc.settings, deedExtentOnFace: true } };
}

/**
 * A row of the old plan's Reference that the new sheet doesn't print, said by its cause. The new plan's Reference lists the codes
 * its own drawing uses, each with the meaning the plan's code list gives it: so a row is absent because nothing is coded with it
 * yet, because the list has no such code, or because the list gives the code another meaning. Null for writing that isn't a row.
 * Nothing is added to the code list here: a code's meaning is the surveyor's to give.
 */
function referenceRow(doc: SurveyDocument, sheet: SheetWords, words: string): Pick<TransferLine, "state" | "why" | "now"> | null {
  const tokens = tokensOf(words);
  if (tokens.length === 1 && tokens[0] === "reference") return sheet.saying("legend") !== "" ? null : { state: "missing", why: "The new plan prints its Reference once something on its drawing is coded." };
  const said = tokens.join(" ");
  const read = (doc.detailsRead?.legend ?? []).find((e) => tokensOf(`${e.code} ${e.meaning}`).join(" ") === said);
  // Without the read's own list, a row is a code the plan's list knows, then its meaning.
  const first = words.trim().split(/\s+/)[0] ?? "";
  const known = doc.codes.find((c) => fold(c.code) !== "" && fold(c.code) === fold(first));
  const row = read ?? (known && tokens.length > tokensOf(first).length ? { code: known.code, meaning: tokens.slice(tokensOf(first).length).join(" ") } : null);
  if (!row) return null;
  const own = doc.codes.find((c) => fold(c.code) === fold(row.code));
  if (!own) return { state: "missing", why: `The plan's code list has no ${row.code}, so its Reference can't explain it.` };
  if (tokensOf(own.meaning).join(" ") !== tokensOf(row.meaning).join(" ")) return { state: "differs", now: `${own.code} ${own.meaning}`.trim(), why: "The plan's code list gives this code another meaning than the paper's." };
  return { state: "missing", why: `The Reference lists the codes the drawing uses, and nothing on the new drawing is coded ${own.code} yet.` };
}

/**
 * The report. `pages` are the pages the new plan composes (PlanView.sheet.pages): what will be printed. Null when the plan keeps no
 * list of an old plan's writing.
 */
export function transferReport(doc: SurveyDocument, pages: readonly SheetPage[]): TransferReport | null {
  const read = doc.detailsRead;
  const inventory = read?.inventory;
  if (!read || !inventory || inventory.length === 0) return null;
  const as = planIsAs(doc);
  const sheet = sheetWords(pages);
  const settled = read.settled ?? {};
  const toPlace = new Set(read.toPlace.map((t) => fold(t.text)));
  // A new survey cites the old plan itself, so the earlier plan the old plan's own title cites isn't looked for on it.
  const own = read.own ?? {};
  const excused = new Set(as === "resurvey" ? [own.citedNumber, own.citedDate, own.citedBy, own.citedByDesignation, own.citedLots].flatMap((v) => tokensOf(v ?? "")) : []);
  const HARD = "The reader couldn't see every character plainly. Compare it with the paper.";
  const scale = printedScale(doc);
  const lines: TransferLine[] = inventory.map((l) => {
    const base: TransferLine = { id: l.id, words: l.words, kind: l.kind, state: "carried", ...(l.hand ? { hand: l.hand } : {}), ...(l.file ? { file: l.file, page: l.page ?? 1, part: l.part ?? "whole" } : {}) };
    if (settled[l.id] === "off") return { ...base, state: "left" };
    // The surveyor's word that the plan has it right stands for the plan's words as they were then: changed since, it is asked again.
    const right = settled[l.id] === "right" && (read.stood?.[l.id] === undefined || read.stood[l.id] === stoodFor(doc, l));
    // What the old plan draws on its drawing must be on the new drawing: its words in a field of the title block don't put it there.
    const drawn = DRAWN_KINDS.has(l.kind);
    // The details this line still stands for. A field given another fact since the read isn't its any more (movedOn).
    const linked = (l.for ?? []).filter((k) => !(drawn && k.startsWith("sheet.")) && !movedOn(doc, k, l.words));
    // A detail is on the plan while its item is: filled by a read, or typed by the surveyor, whose own words carry no mark (stage 366).
    const live = linked.filter((k) => provenanceLive(doc, k) && (doc.provenance[k] !== undefined || itemWords(doc, k).trim() !== ""));
    // A kind of survey and a yes or no aren't words to set beside the paper's.
    const keys = live.filter((k) => !UNWORDED.has(k));
    // Every detail it was read into has been checked, not one of them: a doubtful name isn't cleared by confirming the district.
    const checked = right || (live.length > 0 && live.every((k) => doc.provenance[k]?.reviewed !== false));
    // Hard to read and nobody has looked: what the list says may not be what the paper says.
    const unsure = l.clear !== "clear" && !checked;
    // A corner's number or a point's label carries only writing the reader could call nothing else.
    const marks = l.kind === "other";
    const there = (where: string): TransferLine => {
      if (unsure) return { ...base, state: "unclear", where, why: HARD };
      // Written in more than one place on the paper (two wells, one neighbour's land on two sides): one place doesn't carry them all.
      const want = l.times ?? 1;
      if (want > 1 && !right) {
        // What the paper draws twice is looked for on the drawing: its name in "bounded as follows" is not a second place.
        const word = timesOnSheet(sheet, l.words, drawn ? "drawing" : undefined, marks);
        const has = word > 0 ? word : Math.max(1, keys.filter((k) => itemWords(doc, k).trim() !== "" && findOnSheet(sheet, itemWords(doc, k)) !== null).length);
        if (has < want) return { ...base, state: "differs", where, why: `The paper writes this in ${want} places. The new plan writes it ${has === 1 ? "once" : `in ${has}`}.` };
      }
      return { ...base, where };
    };
    const lostWhy = (lost: readonly string[]) => `${lost.length === 1 ? "This word of it isn't" : "These words of it aren't"} on the new plan: ${lost.slice(0, 8).join(", ")}${lost.length > 8 ? " and more" : ""}.`;
    const whole = (PART_OF[l.kind] ?? []).map((e) => sheet.saying(e)).find((t) => t !== "");
    // The scale's part holds its bar and the printing note too: what it says of the scale is the piece with the ratio.
    const part = l.kind === "scale" ? (sheet.pieces("scale").find((t) => /\b1\s*:\s*\d/.test(t)) ?? whole) : whole;

    // The old plan's surveyor. A name, a title or an address is on the new plan only where its own surveyor's block prints the same
    // words (the same surveyor making the plan again), or where the title cites that surveyor for the earlier plan: never because a
    // word of the address is also the village's.
    if (l.kind === "surveyor") {
      const run = tokensOf(l.words);
      // From the start of a line of the block: "A. Silva" isn't found inside "S. A. Silva", who is someone else.
      if ((PART_OF.surveyor ?? []).some((e) => beginsAPiece(sheet.pieces(e), run))) return there("in the surveyor's block");
      if (right) return { ...base, where: "another way, as you checked it" };
      if (keys.some((k) => agrees(l.words, itemWords(doc, k)) && findOnSheet(sheet, itemWords(doc, k)) !== null)) {
        // Cited by name and title. What else the line holds (an address, a registration) is said, never passed as carried.
        const lost = wordsNotOnSheet(sheet, l.words, excused);
        if (lost.length === 0) return there("in the plan's own words");
        return { ...base, state: "changed", why: `The new plan cites this surveyor by name and title only. ${lostWhy(lost)}` };
      }
      return { ...base, state: "changed", why: (as === "resurvey" ? NEW_SURVEY_WHY : SAME_PLAN_WHY).surveyor!, ...(part ? { now: part } : {}) };
    }

    // Word for word on the sheet.
    const place = findOnSheet(sheet, l.words, drawn ? "drawing" : undefined, marks);
    if (place) return there(PLACE_WORDS[place]);

    // The letter beside the old plan's north arrow is on the new plan as its own north arrow, whose N may be drawn in strokes. Any
    // more than the letter (which north, a year, a declination) is words, and is looked for as words.
    if (l.kind === "north" && sheet.north && tokensOf(l.words).every((t) => t === "n" || t === "north")) return there("as the north arrow");

    // The extent the old plan states is set beside the new plan's own extent line, figure for figure and in the paper's order: the
    // same figures in another order are another extent. Where the line gives another extent or none, that is what is said.
    if (l.kind === "extent" && !right) {
      const face = sheet.saying("extent");
      const want = figuresOf(l.words);
      // Each figure with its unit, and the whole of it: 1 acre isn't found in "0 A. 1 R.", nor 2 roods in a line of 2 acres. The line
      // may give the extent twice (hectares, then acres, roods and perches in brackets): each way the paper gives is one of the line's.
      const ways = (s: string) => [s, ...s.split(/[()]/)].map(measuresOf).filter((m) => m.length > 0);
      const asked = l.words.split(/[()]/).map(measuresOf).filter((m) => m.length > 0);
      const given = face ? ways(face) : [];
      if (asked.length > 0 && asked.every((a) => given.some((g) => g.length === a.length && g.every((x, i) => x === a[i])))) return there("on the extent line");
      if (face && want.length > 0) {
        const kept = agrees(l.words, doc.sheet.statedExtent) ? " The old plan's extent is kept as the stated extent." : "";
        const empty = !/\d/.test(face);
        if (as === "resurvey") return { ...base, state: "changed", why: `${NEW_SURVEY_WHY.extent!}${kept}`, ...(empty ? {} : { now: face }) };
        if (empty) return { ...base, state: "differs", why: `The new plan has no lot yet, so its extent line is empty.${kept}` };
        return { ...base, state: "differs", now: face, why: `The new plan's extent line gives the extent its own points give.${kept}`, ...(kept && statedOnFace(doc) !== null ? { fix: "extent" as const } : {}) };
      }
    }

    // A row of the old plan's Reference the new plan's doesn't print: its code isn't used, isn't in the code list, or means something else there.
    if (l.kind === "reference" && !right) {
      const row = referenceRow(doc, sheet, l.words);
      if (row) return { ...base, ...row };
    }

    // Put into the plan's own fields by the read: there in the plan's words, which needn't be the paper's sentence.
    if (keys.length > 0) {
      const empty = keys.filter((k) => itemWords(doc, k).trim() === "" && !k.startsWith("lot:") && !k.startsWith("road:"));
      if (empty.length === keys.length) return { ...base, state: "missing", emptied: true, why: "It was read into the plan, and the field is empty now. Fill it in again, or leave it off." };
      // The surveyor's own word that the plan has it right settles a difference in words, never something that isn't there.
      if (right) return { ...base, where: "in the plan's own words, as you checked it" };
      // One of the fields it filled was emptied since: the others being there doesn't carry the line.
      if (empty.length > 0) return { ...base, state: "missing", why: `Part of it was read into the plan, and ${empty.length === 1 ? "this is" : "these are"} empty now: ${empty.map((k) => itemLabel(k) ?? "a detail").join(", ")}.` };
      const off = keys.filter((k) => itemWords(doc, k).trim() !== "" && !agrees(l.words, itemWords(doc, k)));
      if (off.length > 0) return { ...base, state: "differs", now: [...new Set(off.map((k) => itemWords(doc, k)))].join("; "), why: "The plan's words here aren't the paper's. Say they're right if you changed them on purpose." };
      // What the old plan draws is on the new drawing only where the drawing writes it: a label kept in the record and not drawn isn't
      // there. A lot or a road is drawn as itself, and has no words of its own to look for.
      const worded = keys.filter((k) => itemWords(doc, k).trim() !== "");
      if (drawn && worded.length > 0 && !worded.some((k) => findOnSheet(sheet, itemWords(doc, k), "drawing") !== null)) return { ...base, state: "missing", why: "It is in the plan's record, but it isn't on the drawing." };
      // Every word of it that carries something must be somewhere on the sheet: a name the fields had no room for isn't dropped unseen.
      // A date the paper writes its own way (5.3.1998, 15th March 1998) is the plan's date where a field it was read into holds it.
      const dated = new Set(keys.map((k) => itemWords(doc, k).trim()).filter((v) => ISO_DATE.test(v)));
      const mine = dated.size === 0 ? excused : new Set([...excused, ...datesIn(l.words).filter((d) => dated.has(d.iso)).flatMap((d) => tokensOf(d.text))]);
      const lost = wordsNotOnSheet(sheet, l.words, mine);
      if (lost.length > 0) return { ...base, state: "differs", why: lostWhy(lost) };
      return there("in the plan's own words");
    }
    if (live.length > 0) {
      // Joined only to a choice (the kind of survey): the names and numbers the line holds are still looked for.
      const lost = right ? [] : wordsNotOnSheet(sheet, l.words, excused);
      if (lost.length > 0) return { ...base, state: "differs", why: lostWhy(lost) };
      return there("in the plan's own words");
    }
    // A road the surveyor named themselves carries no mark: it is there, with other words than the paper's at the same place.
    const road = right ? undefined : doc.roads.find((r) => linked.includes(`road:${r.id}`));
    if (road) {
      const first = tokensOf(l.words)[0];
      const now = first === "to" ? road.end : first === "from" ? road.start : road.name;
      return now.trim() === ""
        ? { ...base, state: "missing", why: "The road is on the plan, and nothing is written at this place on it." }
        : { ...base, state: "differs", now, why: "The plan's words here aren't the paper's. Say they're right if you changed them on purpose." };
    }
    // Taken off and drawn another way is the surveyor's to say, below: their word counts here as it does for a line never put on.
    if (linked.length > 0 && !right) return { ...base, state: "missing", why: "It was put on the plan from the read, and has since been taken off." };

    const never = NEVER_WHY[l.kind];
    // A stamp is never copied. What someone wrote by hand over one (an endorsement, a case number) is writing, and is asked about.
    if (never && l.hand !== "handwritten") return { ...base, state: "changed", why: never };
    // Drawn another way (a well as its symbol, a wall as its line): only the surveyor can say so, and it is kept as their word.
    if (right) return { ...base, where: "another way, as you checked it" };
    if (toPlace.has(fold(l.words))) return { ...base, state: "missing", fix: "place", why: "Where it stands isn't measured, so Farbaek can't put it on the drawing. It waits in the list of things to place." };
    // A new survey takes its own number and dates, and cites the old plan by the old plan's: said as changed only where it does.
    if (as === "resurvey" && citesOldPlan(doc, sheet, own, l) === false) {
      return { ...base, state: "missing", why: l.kind === "plan_number" ? "A new survey cites the plan it was made from, and the new plan's title doesn't cite this number." : "A new survey cites the plan it was made from with its date, and the new plan's title doesn't give this date." };
    }
    const why = as === "resurvey" ? NEW_SURVEY_WHY[l.kind] : SAME_PLAN_WHY[l.kind];
    if (why) return { ...base, state: "changed", why, ...(part ? { now: part } : {}) };
    if (drawn) {
      const named = findOnSheet(sheet, l.words) !== null;
      return { ...base, state: "missing", why: named ? "Its words are in the title block, but it isn't on the drawing." : "It isn't on the drawing." };
    }
    // The same plan made again at another scale: one press draws it at the old plan's.
    // A plan has one scale and one number: where it prints another, the line differs, it isn't merely left out. The dates hold
    // several, so a date that isn't among them is missing.
    const state = part && (l.kind === "scale" || l.kind === "plan_number") ? ("differs" as const) : ("missing" as const);
    if (l.kind === "scale") return { ...base, state, ...(part ? { now: part, why: "The new plan is drawn at another scale." } : {}), ...(scale !== null && doc.settings.scale !== scale ? { fix: "scale" as const } : {}) };
    return { ...base, state, ...(part ? { now: part, why: "The new plan prints something else here." } : {}), ...(NOTE_KINDS.has(l.kind) && l.words.length <= NOTE_MAX ? { fix: "note" as const } : {}) };
  });
  const counts = Object.fromEntries(TRANSFER_STATES.map((s) => [s, 0])) as Record<TransferState, number>;
  for (const l of lines) counts[l.state] += 1;
  // What needs the surveyor first, then what was changed, then what is there.
  const order = (l: TransferLine) => TRANSFER_STATES.indexOf(l.state);
  return { as, lines: [...lines].sort((a, b) => order(a) - order(b)), counts, open: counts.missing + counts.differs + counts.unclear, cut: read.cut === true };
}

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

/** The report in a sentence or two, from its counts. */
export function transferSentence(r: TransferReport): string {
  const total = r.lines.length;
  const there = r.counts.carried;
  const head = `${there} of the ${many(total, "line", "lines")} of writing on the old plan ${there === 1 ? "is" : "are"} on the new plan.`;
  const parts: string[] = [];
  if (r.counts.missing > 0) parts.push(`${r.counts.missing} ${r.counts.missing === 1 ? "isn't" : "aren't"} on it`);
  if (r.counts.differs > 0) parts.push(`${r.counts.differs} ${r.counts.differs === 1 ? "differs" : "differ"} from the paper`);
  if (r.counts.unclear > 0) parts.push(`${r.counts.unclear} ${r.counts.unclear === 1 ? "was" : "were"} hard to read`);
  const open = parts.length > 0 ? ` ${parts.join(", ")}: ${r.open === 1 ? "it waits" : "they wait"} for you.` : "";
  const rest: string[] = [];
  if (r.counts.changed > 0) rest.push(`${r.counts.changed} changed on purpose`);
  if (r.counts.left > 0) rest.push(`${r.counts.left} left off by you`);
  return `${head}${open}${rest.length > 0 ? ` ${rest.join(", ")}.` : ""}${r.cut ? " The paper has more writing than the list holds." : ""}`;
}

/**
 * What the plan's checks say of it. A plan with lines still waiting can be printed as a draft, never approved: it isn't checked
 * against its old plan until each is on the plan, right as it stands, or left off by the surveyor.
 */
export function transferFinding(r: TransferReport | null, gap: ListGap | null = null): Finding | null {
  if (!r || r.open === 0) {
    // Nothing listed waits, but the list isn't the whole paper: that holds approval until the surveyor says they compared the rest.
    if (!gap) return null;
    return {
      code: "OLD_PLAN_NOT_CARRIED",
      severity: "professional_review",
      message:
        gap === "cut"
          ? "The old plan has more writing than the list holds, so the new plan isn't checked against all of it."
          : r
            ? "Part of the old plan's writing was never listed, so the new plan isn't checked against all of it."
            : "The old plan's writing was never listed, so the new plan isn't checked against it.",
      target: { kind: "project" },
      action: `On the Draft step, under Checked against the old plan, ${gap === "unlisted" ? "read it again to list it, or say that you compared it with the paper yourself" : "read the missing part again, then say that you compared the rest with the paper yourself"}.`,
      blocks: ["approval"],
    };
  }
  const first = r.lines.filter((l) => OPEN_STATES.has(l.state)).slice(0, 3);
  return {
    code: "OLD_PLAN_NOT_CARRIED",
    severity: "professional_review",
    message: `${many(r.open, "line", "lines")} of the old plan's writing ${r.open === 1 ? "isn't" : "aren't"} settled on the new plan.`,
    target: { kind: "project" },
    detail: `${first.map((l) => `${LINE_KIND_WORDS[l.kind]}: "${l.words.length > 60 ? `${l.words.slice(0, 57)}...` : l.words}" (${STATE_WORDS[l.state].toLowerCase()})`).join("; ")}${r.open > first.length ? `; and ${r.open - first.length} more` : ""}.`,
    action: `On the Draft step, under Checked against the old plan, put each one on the plan, say it is right as it stands, or leave it off.${gap === "cut" ? " The paper also has more writing than the list holds: compare the rest with the paper, and say so there." : gap === "unlisted" ? " Part of the old plan was also never listed: read it again, or compare it with the paper and say so there." : ""}`,
    blocks: ["approval"],
  };
}

/** The plan with the surveyor's word on a line: right as the plan has it, left off the new plan, or taken back (null). */
export function settleLine(doc: SurveyDocument, id: string, word: "right" | "off" | null): SurveyDocument {
  const read = doc.detailsRead;
  if (!read?.inventory?.some((l) => l.id === id)) return doc;
  const settled = { ...(read.settled ?? {}) };
  const stood = { ...(read.stood ?? {}) };
  delete stood[id];
  if (word === null) delete settled[id];
  else settled[id] = word;
  // Right is said of the plan's words as they stand now.
  if (word === "right") stood[id] = stoodFor(doc, read.inventory.find((l) => l.id === id)!);
  const rest = { ...read };
  delete rest.settled;
  delete rest.stood;
  return { ...doc, detailsRead: { ...rest, ...(Object.keys(settled).length > 0 ? { settled } : {}), ...(Object.keys(stood).length > 0 ? { stood } : {}) } };
}

/** What the surveyor decides about a line: put it in the notes, draw at its scale, give its extent, say the plan has it, leave it off, or take their word back. */
export const DECISIONS = ["note", "scale", "extent", "right", "off", "back"] as const;
export type Decision = (typeof DECISIONS)[number];

/**
 * Several decisions made together, as one change to the plan. Each is carried out by the same tested steps as one alone; one that
 * can't be (the notes are full) is left undone and named, and the rest still stand.
 */
export function applyDecisions(doc: SurveyDocument, decisions: Readonly<Record<string, Decision>>): { document: SurveyDocument; done: number; undone: string[] } {
  let next = doc;
  let done = 0;
  const undone: string[] = [];
  const lines = new Map((doc.detailsRead?.inventory ?? []).map((l) => [l.id, l]));
  for (const [id, decision] of Object.entries(decisions)) {
    const line = lines.get(id);
    if (!line) continue;
    let made: SurveyDocument | null;
    if (decision === "note") made = lineAsNote(next, id);
    else if (decision === "scale") made = atPrintedScale(next);
    else if (decision === "extent") made = statedOnFace(next);
    else made = settleLine(next, id, decision === "back" ? null : decision);
    if (made === null || made === next) undone.push(line.words);
    else {
      next = made;
      done += 1;
    }
  }
  return { document: next, done, undone };
}

/** How many notes a plan holds (document.ts). */
export const NOTES_MAX = 10;

/**
 * A line's words put in the plan's notes, exactly as the paper prints them, waiting for the surveyor's check like everything read.
 * Null when it can't be: the notes are full, the line is too long for one, or it's there already.
 */
export function lineAsNote(doc: SurveyDocument, id: string): SurveyDocument | null {
  const line = doc.detailsRead?.inventory?.find((l) => l.id === id);
  if (!line || line.words.length > NOTE_MAX || doc.notes.length >= NOTES_MAX) return null;
  if (doc.notes.some((n) => fold(n) === fold(line.words))) return null;
  // The notes are one list the surveyor checks together: a line read off a paper makes it wait for them again.
  return { ...doc, notes: [...doc.notes, line.words], provenance: { ...doc.provenance, notes: { source: "ai_photo", reviewed: false } } };
}
