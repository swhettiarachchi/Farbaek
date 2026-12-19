/**
 * The AI drafting assistant's contract (stage 191, ADR 0202). The model reads
 * the surveyor's own words (a brief) or an old plan's photo into structured
 * instructions; it never computes. This module holds:
 *
 * - the output schema the model fills: lots as corner point numbers, roads as
 *   edge point numbers, adjoining lands, the title fields, notes, and
 *   questions for anything it can't find. There is no field for an area, a
 *   distance, a bearing, a scale or an extent: the engine computes those.
 * - `acceptDraft`, which checks every item before it can enter a plan. For a
 *   brief, an item's quote must be in the brief word for word, its values
 *   must be phrases of its quote, and its point numbers must be written in
 *   the quote in the same order. Points must exist, lots must close into
 *   simple rings, adjoining lands must lie on a real leg. What passes is
 *   marked with its provenance and stays unreviewed until the surveyor
 *   accepts it.
 * - `applyReview`, the draft as the surveyor has checked it: items taken out
 *   go back to what the plan had, with its own marks.
 *
 * Model output is untrusted (src/server/ai): this runs on the server before
 * anything is shown, and the document is validated again on save.
 */
import { z } from "zod";
import { DEFAULT_STATEMENT, READ_SOURCES_MAX, READ_TRACE_MAX, type ReadSource, DETAIL_SIDES, emptySheetFields, legIndex, pruneProvenance, type Adjoining, type Lot, type ProvenanceSource, type Road, type SurveyDocument } from "./document";
import { computeParcel, type SurveyPoint } from "./parcel";
import { PLACED_KINDS, placeDetails, type PlacedDetail } from "./autosurvey/details-placement";
import { CLARITY, PAGE_PARTS, type Clarity, type PagePart } from "./oldplan/figures";

/**
 * Where on the scans the reader saw an item (stage 360, ADR 0367): asked of a photo read only, and optional, so an answer without
 * it is still a whole answer. Figures as text, like every other count the reader gives.
 */
const SEEN = {
  file: z.string().optional().describe("Which of the files you were given shows it, as a figure: 1 for the first"),
  page: z.string().optional().describe("The page of that file, as a figure: 1 for a photo"),
  part: z.enum(PAGE_PARTS).optional().describe("Where on that page it is"),
  clear: z.enum(CLARITY).optional().describe("clear: every character is plain to see; partly: a character is faint, smudged or could be another; unclear: you can't be sure of it"),
} as const;

/**
 * A read's scans joined to the plan's list, once each by the hash of their bytes: the list, and where each scan that was sent sits in
 * it, counted from 0 (-1 when the list is full and the scan isn't in it).
 */
export function placeSources(before: readonly ReadSource[], sent: readonly ReadSource[]): { sources: ReadSource[]; place: number[] } {
  const sources: ReadSource[] = [...before];
  const place: number[] = [];
  for (const s of sent) {
    let at = sources.findIndex((x) => x.sha256 === s.sha256);
    if (at < 0 && sources.length < READ_SOURCES_MAX) at = sources.push({ ...s }) - 1;
    place.push(at);
  }
  return { sources, place };
}

/** Where an accepted item was read: the source counted from 1 in the plan's list of scans, its page, the part of the page, and how clearly. */
export interface ItemSource {
  file: number;
  page: number;
  part: PagePart;
  clear: Clarity;
}

/** The title fields the assistant may fill, by name. Values are text as written. */
export const DRAFT_FIELDS = [
  "planNumber",
  "landName",
  "alias",
  "nowKnownAs",
  "operation",
  "parentLots",
  "previousPlanNumber",
  "previousPlanDate",
  "previousPlanBy",
  "previousPlanMine",
  "previousPlanFiling",
  "village",
  "pattu",
  "korale",
  "district",
  "province",
  "gnDivision",
  "dsDivision",
  "previousPlanByDesignation",
  "statement",
  "remarks",
  "boundaryNorth",
  "boundaryEast",
  "boundarySouth",
  "boundaryWest",
  "statedExtent",
  "surveyDate",
  "partitionDate",
] as const;
export type DraftField = (typeof DRAFT_FIELDS)[number];

/*
 * Strings and lists carry no length limits here on purpose: the model's
 * answer is checked against this schema after it arrives, and one long quote
 * would fail the whole draft. Limits are applied item by item in acceptDraft,
 * so an item that's too long is left out with a reason.
 */
export const DraftOutputSchema = z.object({
  lots: z.array(
    z.object({
      label: z.string().describe("The lot's letter or number as the brief writes it, without its raised part, e.g. B"),
      sup: z.string().describe("The raised part, e.g. 1 for B1, or empty"),
      note: z.string().describe("A reservation note written for the lot, such as Res. for Access, or empty"),
      corners: z.array(z.string()).describe("The lot's corner point numbers exactly as the brief lists them, in the brief's order"),
      evidence: z.string().describe("The words of the brief this lot comes from, copied exactly"),
    }),
  ),
  roads: z.array(
    z.object({
      name: z.string(),
      edgeA: z.array(z.string()).describe("Point numbers along one edge, in the brief's order"),
      edgeB: z.array(z.string()).describe("Point numbers along the other edge, in the brief's order, or empty"),
      start: z.string().describe("A direction text at the first end such as From Main Road, or empty"),
      end: z.string().describe("A direction text at the last end such as To Houses, or empty"),
      evidence: z.string(),
    }),
  ),
  adjoining: z.array(
    z.object({
      text: z.string().describe("What adjoins, as written, e.g. Land claimed by A. Perera"),
      lot: z.string().describe("The drafted lot it lies beside, label and raised part together, e.g. B2"),
      from: z.string().describe("The point number at one end of that lot's leg"),
      to: z.string().describe("The point number at the other end of that leg"),
      evidence: z.string(),
    }),
  ),
  fields: z.array(z.object({ field: z.enum(DRAFT_FIELDS), value: z.string(), evidence: z.string(), ...SEEN })),
  notes: z.array(z.object({ text: z.string(), evidence: z.string() })),
  questions: z.array(z.string()).describe("What the brief doesn't say that the plan needs, as short questions to the surveyor"),
  placed: z
    .array(
      z.object({
        kind: z.enum(PLACED_KINDS).describe("neighbour: what adjoins the land on a side; road: a road's name; road_from and road_to: the direction texts at a road's ends; words: other words written along a side, such as a drain's; gate, well, building: something standing on or by the land; note: any other note"),
        text: z.string().describe("Its words as the new plan would write them, in English"),
        side: z.enum(DETAIL_SIDES).describe("Where it is round the land by the old plan's north arrow, inside it, or unsure"),
        order: z.string().describe("Its place along that side going clockwise round the land, as a figure (1 first), or empty when the old plan doesn't show it"),
        evidence: z.string().describe("What you read, as printed, in its own language"),
        ...SEEN,
      }),
    )
    .optional()
    .describe("Every detail an old plan draws or a deed states that has a place on the plan, empty for a brief"),
  legend: z.array(z.object({ code: z.string(), meaning: z.string() })).optional().describe("The old plan's Reference, each code and its meaning as printed, empty for a brief"),
  cited: z
    .object({
      lot: z.string().describe("The old plan's own lot, its letter or number as in marked lot X: X"),
      parentLots: z.string().describe("The lot or lots the old plan says it resurveyed, without the word lot, e.g. 7B/3"),
      planNumber: z.string().describe("The number of the earlier plan the old plan cites, e.g. 512/1998"),
      planDate: z.string().describe("That plan's date, as printed"),
      planBy: z.string().describe("The surveyor who made that plan, as printed"),
      planByDesignation: z.string().describe("That surveyor's title, such as Licensed Surveyor, or empty"),
      evidence: z.string().describe("The old plan's words for it, as printed"),
    })
    .optional()
    .describe("Only when an old plan's own title says it was itself a resurvey of an earlier plan: that earlier plan and the old plan's own lot. Left out otherwise, and for a brief"),
});
export type DraftOutput = z.infer<typeof DraftOutputSchema>;

/*
 * What is asked of the model (stage 364, ADR 0372): the same answer in two smaller forms, every part required, because Claude refuses a
 * form that grows too large when it compiles it. The one form for both, with its optional parts, was refused from 2026-12-17 to
 * 2026-12-19, so nothing was read from an old plan. Each is measured in src/server/ai/answer-format.test.ts.
 */
const whole = DraftOutputSchema.shape;
const SEEN_ALWAYS = { file: SEEN.file.unwrap(), page: SEEN.page.unwrap(), part: SEEN.part.unwrap(), clear: SEEN.clear.unwrap() };

/** A brief's answer: what the surveyor described, with nothing that only a photo can give. */
export const BriefAnswerSchema = z.object({
  lots: whole.lots,
  roads: whole.roads,
  adjoining: whole.adjoining,
  fields: z.array(whole.fields.element.omit({ file: true, page: true, part: true, clear: true })),
  notes: whole.notes,
  questions: whole.questions,
});

/** A photo's answer: the title's fields, what the drawing shows and the plan it cites. Lots and roads by point number aren't asked for: they are another survey's. */
export const ReadAnswerSchema = z.object({
  fields: z.array(whole.fields.element.extend(SEEN_ALWAYS)),
  placed: z.array(whole.placed.unwrap().element.extend(SEEN_ALWAYS)),
  legend: whole.legend.unwrap(),
  cited: whole.cited.unwrap().describe("Only when an old plan's own title says it was itself a resurvey of an earlier plan: that earlier plan and the old plan's own lot. Every part empty otherwise"),
  questions: whole.questions,
});

/** A photo's answer as a whole one. */
export const fromReadAnswer = (a: z.infer<typeof ReadAnswerSchema>): DraftOutput => ({ lots: [], roads: [], adjoining: [], notes: [], ...a });

export interface AcceptedItem {
  /** The provenance key: "lot:<id>", "road:<id>", "adjoining:<id>", "sheet.<field>", "notes". */
  key: string;
  /** What it is, in words, for the review list. */
  label: string;
  /** What the reader read for it, as printed (stage 350): a name spelled in English letters can be checked against its original. */
  evidence?: string;
  /** Where it was read (stage 360), when the reader said and the scan is one the plan lists. */
  source?: ItemSource;
}

export interface DraftResult {
  document: SurveyDocument;
  accepted: AcceptedItem[];
  dropped: { what: string; why: string }[];
  questions: string[];
  /**
   * From a photo (stage 350): a field the surveyor typed or confirmed is never overwritten. Where the photo says otherwise, it's offered,
   * by its key, to take in one press.
   */
  suggestions?: { key: string; label: string; value: string; current: string }[];
  /** Roads whose words a photo filled (stage 350): taking one out of the review puts the road's words back, never the road. */
  roadEdits?: string[];
  /**
   * An old plan that was itself a resurvey (stage 350 production check). Read as the earlier plan of this land, the new plan resurveys the
   * old plan's own lot. For a plan that redraws the same survey, the earlier plan the old plan's title cites, and its lot, are offered in
   * one press: `said` says what it cites, `values` are the title fields it fills, and `lot` the plan's one lot that takes its letter.
   */
  redraw?: { said: string; values: { key: string; value: string }[]; lot?: { id: string; label: string } };
}

/** A lot as the title sentence takes it: its letter or number, since the sentence writes "lot" or "lots" itself ("lot X" is X). */
export function lotWordOff(value: string): string {
  const v = value.trim().replace(/^lots?\b\.?\s*(?:(?:no\b\.?|number\b)\s*)?/i, "").trim();
  return v || value.trim();
}

/** A pattu or korale as its field is written, ending in its own word: "Ihala", read where the plan prints "Ihala Pattu", keeps "Pattu". */
export function withDivisionWord(value: string, evidence: string, word: "Pattu" | "Korale"): string {
  const v = value.trim();
  if (fold(v).split(" ").at(-1) === word.toLowerCase()) return v;
  return hasPhrase(evidence, `${v} ${word}`) ? `${v} ${word}` : v;
}

/** Lower case, Unicode-normalised, quotes and punctuation as spaces, runs of space as one: so a quote matches however it was typed. */
export function fold(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’“”"'`]/g, " ")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}

/** Whether `phrase` is in `text` as whole words, both folded: "lot b1" is in "Lot B1 is…", "1234" is not in "Plan No. 12345". */
export function hasPhrase(text: string, phrase: string): boolean {
  const p = fold(phrase);
  return p.length > 0 && ` ${fold(text)} `.includes(` ${p} `);
}

/** Whether a quote is in the brief, word for word (folded). Quotes of one character never match. */
export function quotes(brief: string, quote: string): boolean {
  return fold(quote).length >= 2 && hasPhrase(brief, quote);
}

/** A short token (a lot label) written in the quote as a word of its own. */
export const mentions = hasPhrase;

/** The quote's words as written: split at spaces, commas and semicolons, with brackets and closing full stops trimmed. Point numbers are matched on these, so "BM-1" never counts as point 1. */
export function rawTokens(s: string): string[] {
  return s
    .normalize("NFKC")
    .split(/[\s,;]+/)
    .map((t) => t.replace(/^[([{"'‘“]+|[)\]}"'’”.:!?]+$/g, ""))
    .filter(Boolean);
}

/** A month by its name or its short form, as a pattern's group. */
export const MONTH_PATTERN = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const MONTH_STARTS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** The month a name or its short form names, 1 to 12; 0 for none. */
export const monthOf = (name: string): number => MONTH_STARTS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
const WORDED_DAY_FIRST = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? (?:day of )?${MONTH_PATTERN}\\.?,? (\\d{4})$`, "i");
const WORDED_MONTH_FIRST = new RegExp(`^${MONTH_PATTERN}\\.? (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})$`, "i");
const WORDED_YEAR_FIRST = new RegExp(`^(\\d{4}),? ${MONTH_PATTERN}\\.?,? (\\d{1,2})(?:st|nd|rd|th)?$`, "i");

/**
 * A whole calendar date, as yyyy-mm-dd: written with the day or the year first and a dot, a slash or a dash between (15.03.1998, 1998/3/15),
 * or with its month in words (15th March 1998; March 15, 1998; 1998 March 15: stage 366). Null for anything else ("January 2020",
 * "31.02.2020").
 */
export function isoDateOf(value: string): string | null {
  const v = value.replace(/\s+/g, " ").trim();
  let y: number, mo: number, d: number;
  let m = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/.exec(v);
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(v))) [y, mo, d] = [Number(m[3]), Number(m[2]), Number(m[1])];
  else if ((m = WORDED_DAY_FIRST.exec(v))) [y, mo, d] = [Number(m[3]), monthOf(m[2]!), Number(m[1])];
  else if ((m = WORDED_MONTH_FIRST.exec(v))) [y, mo, d] = [Number(m[3]), monthOf(m[1]!), Number(m[2])];
  else if ((m = WORDED_YEAR_FIRST.exec(v))) [y, mo, d] = [Number(m[1]), monthOf(m[2]!), Number(m[3])];
  else return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d || y < 1800 || y > 2200) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export const FIELD_LABELS: Record<DraftField, string> = {
  planNumber: "Plan number",
  landName: "Land called",
  alias: "Alias",
  nowKnownAs: "Now called and known as",
  operation: "The survey",
  parentLots: "Of lot",
  previousPlanNumber: "Earlier plan No.",
  previousPlanDate: "Its date",
  previousPlanBy: "Made by",
  previousPlanMine: "My own earlier plan",
  previousPlanFiling: "Filed of record in",
  village: "Village",
  pattu: "Pattu",
  korale: "Korale",
  district: "District",
  province: "Province",
  gnDivision: "GN division",
  dsDivision: "DS division",
  previousPlanByDesignation: "Its surveyor's title",
  statement: "Statement",
  remarks: "Remarks",
  boundaryNorth: "North by",
  boundaryEast: "East by",
  boundarySouth: "South by",
  boundaryWest: "West by",
  statedExtent: "Stated extent",
  surveyDate: "Surveyed on",
  partitionDate: "Partitioned on",
};

/** The provenance key each field fills: one key per value, so checking one never checks another. */
export const FIELD_KEY: Record<DraftField, string> = {
  planNumber: "sheet.planNumber",
  landName: "sheet.landName",
  alias: "sheet.alias",
  nowKnownAs: "sheet.nowKnownAs",
  operation: "sheet.operation",
  parentLots: "sheet.parentLots",
  previousPlanNumber: "sheet.previousPlan.number",
  previousPlanDate: "sheet.previousPlan.date",
  previousPlanBy: "sheet.previousPlan.by",
  previousPlanMine: "sheet.previousPlan.mine",
  previousPlanFiling: "sheet.previousPlan.filing",
  village: "sheet.village",
  pattu: "sheet.pattu",
  korale: "sheet.korale",
  district: "sheet.district",
  province: "sheet.province",
  gnDivision: "sheet.gnDivision",
  dsDivision: "sheet.dsDivision",
  previousPlanByDesignation: "sheet.previousPlan.byDesignation",
  statement: "sheet.statement",
  remarks: "sheet.remarks",
  boundaryNorth: "sheet.boundaries.north",
  boundaryEast: "sheet.boundaries.east",
  boundarySouth: "sheet.boundaries.south",
  boundaryWest: "sheet.boundaries.west",
  statedExtent: "sheet.statedExtent",
  surveyDate: "sheet.surveyDate",
  partitionDate: "sheet.partitionDate",
};

/** The same limits as the document schema, so an accepted draft always saves. */
export const FIELD_LIMITS: Partial<Record<DraftField, number>> = {
  planNumber: 40,
  landName: 120,
  alias: 160,
  nowKnownAs: 120,
  parentLots: 60,
  previousPlanNumber: 40,
  previousPlanBy: 80,
  previousPlanFiling: 160,
  village: 60,
  pattu: 60,
  korale: 60,
  district: 60,
  province: 60,
  gnDivision: 60,
  dsDivision: 60,
  previousPlanByDesignation: 60,
  statement: 200,
  remarks: 600,
  boundaryNorth: 200,
  boundaryEast: 200,
  boundarySouth: 200,
  boundaryWest: 200,
  statedExtent: 80,
};
export const DATE_FIELDS: ReadonlySet<DraftField> = new Set<DraftField>(["previousPlanDate", "surveyDate", "partitionDate"]);
/** Fields that describe something in full, which a shortened phrase would change. */
const WHOLE_FIELDS = new Set<DraftField>(["boundaryNorth", "boundaryEast", "boundarySouth", "boundaryWest", "statedExtent", "previousPlanFiling"]);
/** Fields about the new survey: an earlier plan's photo can't fill them (its own number and date are the "previous plan"). */
const NEW_SURVEY_ONLY = new Set<DraftField>(["planNumber", "surveyDate", "partitionDate"]);
/** How many things a plan keeps waiting to be placed (document.ts). */
export const TO_PLACE_MAX = 20;
const MAX = { lots: 60, roads: 20, adjoining: 80, fields: 40, notes: 10, questions: 12, label: 40, sup: 6, note: 80, roadName: 80, direction: 60, adjoiningText: 200, corners: 500, edge: 200, noteText: 300, question: 300, placed: 60, legend: 40 } as const;

/** The words that name each kind of survey; a draft's "operation" stands only if its quote says one. */
const OPERATION_WORDS: Record<Exclude<SurveyDocument["sheet"]["operation"], "custom">, RegExp> = {
  subdivision: /\bsub ?divi/,
  amalgamation: /\bamalgamat/,
  resurvey: /\bre ?survey/,
};

/** A dotted key's value in a document: "sheet.boundaries.north", "notes". */
export function getPath(doc: SurveyDocument, key: string): unknown {
  return key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), doc);
}

/** Puts a value at a dotted key of a document the caller made. */
export function setPath(doc: SurveyDocument, key: string, value: unknown) {
  const parts = key.split(".");
  const last = parts.pop()!;
  const target = parts.reduce<Record<string, unknown>>((o, k) => o[k] as Record<string, unknown>, doc as unknown as Record<string, unknown>);
  target[last] = structuredClone(value);
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Whether a ring of corners is the same ring as `list`, starting at any corner. */
const sameRing = (corners: readonly string[], list: readonly string[]) => corners.length === list.length && corners.some((_, r) => same([...corners.slice(r), ...corners.slice(0, r)], list));
const sameLine = (edge: readonly string[], list: readonly string[]) => same(edge, list) || same([...edge].reverse(), list);

/** The quote as words, each with whether it ends a sentence (a full stop, semicolon or line end after it). */
function wordsOf(quote: string): { word: string; ends: boolean }[] {
  return quote
    .normalize("NFKC")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((raw) => ({ word: raw.replace(/^[([{"'\u2018\u201c]+|[)\]}"'\u2019\u201d.:;!?]+$/g, ""), ends: /[.;!?]$/.test(raw) }))
    .filter((w) => w.word !== "");
}

/**
 * The corner lists a quote gives one lot: for each time it writes "lot B1"
 * (or "lot B 1"), the point numbers after it, up to the next lot or the end
 * of the sentence. Empty when the quote never names that lot.
 */
export function lotCornersIn(quote: string, label: string, sup: string, isPoint: (word: string) => boolean): string[][] {
  const lists: string[][] = [];
  const words = wordsOf(quote);
  const want = [fold(label + sup), ...(sup ? [`${fold(label)} ${fold(sup)}`] : [])];
  for (let i = 0; i + 1 < words.length; i++) {
    if (!/^lots?$/i.test(words[i]!.word)) continue;
    const one = fold(words[i + 1]!.word);
    const two = i + 2 < words.length ? `${one} ${fold(words[i + 2]!.word)}` : "";
    const after = want.includes(one) ? i + 2 : sup && want.includes(two) ? i + 3 : -1;
    if (after < 0) continue;
    const list: string[] = [];
    if (!words[after - 1]!.ends) {
      for (let k = after; k < words.length; k++) {
        const w = words[k]!;
        if (/^lots?$/i.test(w.word)) break;
        if (isPoint(w.word)) list.push(w.word);
        if (w.ends) break;
      }
    }
    lists.push(list);
  }
  return lists;
}

/**
 * Whether the brief writes `value` and ends a clause right after it (a full
 * stop, comma, semicolon, colon, bracket or the end), so a description isn't
 * cut short: "land of A. Perera" doesn't stand for "land of A. Perera's heirs".
 */
export function writtenWhole(brief: string, value: string): boolean {
  const words = fold(value).split(" ").filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (words.length === 0) return false;
  const re = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${words.join("[^\\p{L}\\p{M}\\p{N}]+")}(?![\\p{L}\\p{M}\\p{N}])`, "giu");
  const text = brief.normalize("NFKC");
  for (const m of text.matchAll(re)) {
    const rest = text.slice((m.index ?? 0) + m[0].length);
    if (/^[ \t]*([.,;:)(\]\n!?]|$)/.test(rest)) return true;
  }
  return false;
}

/**
 * Checks a model's draft against the project's points and, for a brief, the
 * brief's own words, and applies what passes to a copy of the document.
 * Drafted lots, roads and adjoining lands replace the document's when the
 * draft has any, under new ids; fields are set one by one. Nothing is computed here.
 */
export function acceptDraft(output: DraftOutput, input: { document: SurveyDocument; points: readonly SurveyPoint[]; source: Extract<ProvenanceSource, "ai_brief" | "ai_photo">; brief: string; now?: Date; /** The scans a photo read was made from, in the order they were sent (stage 360). */ sources?: readonly ReadSource[] }): DraftResult {
  const doc: SurveyDocument = structuredClone(input.document);
  const suggestions: NonNullable<DraftResult["suggestions"]> = [];
  const accepted: AcceptedItem[] = [];
  const dropped: { what: string; why: string }[] = [];
  const questions: string[] = [];
  const exact = new Map(input.points.map((p) => [p.pointId.trim(), p]));
  const folded = new Map<string, SurveyPoint | null>();
  for (const p of input.points) {
    const k = p.pointId.trim().toLowerCase();
    folded.set(k, folded.has(k) ? null : p);
  }
  /** A point by its number as written: exactly, or in another case when only one point could be meant. */
  const pointBy = (n: string): SurveyPoint | undefined => exact.get(n.trim()) ?? folded.get(n.trim().toLowerCase()) ?? undefined;
  const byNumber = { has: (n: string) => pointBy(n) !== undefined, get: pointBy };
  const numberOf = (id: string) => input.points.find((p) => p.id === id)?.pointId ?? "?";
  const fromBrief = input.source === "ai_brief";
  const NOT_WRITTEN = "It isn't in your description's words.";
  const mark = (key: string, label: string) => {
    doc.provenance[key] = { source: input.source, reviewed: false };
    accepted.push({ key, label });
  };
  /** The project's point numbers written in a quote, in order. */
  const runOf = (quote: string) => rawTokens(quote).filter((t) => byNumber.has(t));
  const ids = (numbers: string[], what: string): string[] | null => {
    const missing = numbers.filter((n) => !byNumber.has(n));
    if (missing.length > 0) {
      dropped.push({ what, why: `Point ${missing.slice(0, 5).join(", ")} isn't in this project.` });
      return null;
    }
    return numbers.map((n) => byNumber.get(n)!.id);
  };
  const taken = new Set([...doc.lots.map((l) => l.id), ...doc.roads.map((r) => r.id), ...doc.adjoining.map((a) => a.id), ...(doc.texts ?? []).map((t) => t.id)]);
  /** A fresh id, never one an earlier lot, road or label used, so nothing left over can attach to a drafted item. */
  const freshId = (prefix: string, name: string) => {
    const base = `${prefix}-${name.replace(/[^A-Za-z0-9]+/g, "").slice(0, 16) || "x"}`;
    let id = base;
    for (let k = 2; taken.has(id); k++) id = `${base}-${k}`;
    taken.add(id);
    return id;
  };
  const capped = <T>(list: T[], max: number, what: string): T[] => {
    if (list.length > max) dropped.push({ what, why: `Only the first ${max} are taken.` });
    return list.slice(0, max);
  };

  // An old plan's point numbers aren't this survey's: a photo fills the title, never the geometry or notes.
  if (!fromBrief && output.lots.length + output.roads.length + output.adjoining.length > 0) {
    dropped.push({ what: "Lots, roads and adjoining lands", why: "An old plan's point numbers aren't this survey's, so draw them from your own points." });
  }
  if (!fromBrief && output.notes.length > 0) dropped.push({ what: "Notes", why: "Notes on the new plan come from you, not from an earlier plan." });
  const geometry = fromBrief ? output : { lots: [], roads: [], adjoining: [] };

  // Lots: each quotes the brief, names its label and corners there in order, and closes into a simple ring.
  const lots: Lot[] = [];
  let orphaned = 0;
  for (const [i, l] of capped(geometry.lots, MAX.lots, "Lots").entries()) {
    const label = l.label.trim();
    const sup = l.sup.trim();
    const name = `Lot ${label}${sup}`;
    if (!label) {
      dropped.push({ what: `Lot ${i + 1}`, why: "It has no label." });
      continue;
    }
    if (label.length > MAX.label || sup.length > MAX.sup || l.corners.length > MAX.corners) {
      dropped.push({ what: name, why: "Its label or its list of corners is too long." });
      continue;
    }
    const listed = quotes(input.brief, l.evidence) ? lotCornersIn(l.evidence, label, sup, (w) => byNumber.has(w)) : [];
    if (listed.length === 0) {
      dropped.push({ what: name, why: "Your description doesn't name it as a lot in those words." });
      continue;
    }
    const pts = ids(l.corners, name);
    if (!pts) continue;
    if (!listed.some((list) => sameRing(pts, list.map((n) => pointBy(n)!.id)))) {
      dropped.push({ what: name, why: "Its corners aren't the points your description lists for it, all of them in that order." });
      continue;
    }
    const parcel = computeParcel(input.points, pts);
    if (!parcel.ok || parcel.parcel.vertices.length < 3) {
      dropped.push({ what: name, why: "It needs at least three corners." });
      continue;
    }
    if (parcel.parcel.repeatedPoints.length > 0) {
      dropped.push({ what: name, why: `It names point ${parcel.parcel.repeatedPoints[0]} twice.` });
      continue;
    }
    if (parcel.parcel.crossings.length > 0) {
      dropped.push({ what: name, why: "Its corners in this order make the boundary cross itself." });
      continue;
    }
    if (lots.some((x) => `${x.label}${x.sup}`.toLowerCase() === `${label}${sup}`.toLowerCase())) {
      dropped.push({ what: name, why: "The draft named it twice; the first is kept." });
      continue;
    }
    let note = l.note.trim();
    if (note && (note.length > MAX.note || !hasPhrase(l.evidence, note) || !writtenWhole(input.brief, note))) {
      dropped.push({ what: `${name}'s note`, why: NOT_WRITTEN });
      note = "";
    }
    lots.push({ id: freshId("lot", label + sup), label, sup, points: pts, note });
  }
  if (lots.length > 0) {
    const replaced = doc.lots.length;
    doc.lots = lots;
    for (const l of lots) mark(`lot:${l.id}`, `Lot ${l.label}${l.sup}, corners ${l.points.map(numberOf).join(" ")}${l.note ? ` (${l.note})` : ""}`);
    if (doc.sheet.extractOf) doc.sheet.extractOf = "";
    orphaned = replaced > 0 ? doc.adjoining.length : 0;
    doc.adjoining = [];
  }

  // Roads.
  const roads: Road[] = [];
  for (const [i, r] of capped(geometry.roads, MAX.roads, "Roads").entries()) {
    const name = r.name.trim() || `Road ${i + 1}`;
    const texts = [r.name, r.start, r.end].map((t) => t.trim()).filter(Boolean);
    if (r.name.trim().length > MAX.roadName || r.start.trim().length > MAX.direction || r.end.trim().length > MAX.direction || r.edgeA.length > MAX.edge || r.edgeB.length > MAX.edge) {
      dropped.push({ what: name, why: "Its name, direction texts or edges are too long." });
      continue;
    }
    if (!quotes(input.brief, r.evidence) || !texts.every((t) => hasPhrase(r.evidence, t))) {
      dropped.push({ what: name, why: NOT_WRITTEN });
      continue;
    }
    // The quote's points are exactly the two edges, one after the other, each either way along.
    const run = runOf(r.evidence).map((n) => pointBy(n)!.id);
    const A = r.edgeA.map((n) => pointBy(n)?.id ?? `?${n}`);
    const B = r.edgeB.map((n) => pointBy(n)?.id ?? `?${n}`);
    const ok = run.length === A.length + B.length && ((sameLine(A, run.slice(0, A.length)) && sameLine(B, run.slice(A.length))) || (sameLine(B, run.slice(0, B.length)) && sameLine(A, run.slice(B.length))));
    if (!ok) {
      dropped.push({ what: name, why: "Its edge points aren't the ones your description lists for it, all of them in that order." });
      continue;
    }
    const a = ids(r.edgeA, name);
    const b = ids(r.edgeB, name);
    if (!a || !b) continue;
    if (a.length < 2) {
      dropped.push({ what: name, why: "It needs at least two points along one edge." });
      continue;
    }
    roads.push({ id: freshId("road", name), name: r.name.trim(), edgeA: a, edgeB: b.length >= 2 ? b : [], width: "feet", start: r.start.trim(), end: r.end.trim() });
  }
  if (roads.length > 0) {
    doc.roads = roads;
    for (const r of roads) mark(`road:${r.id}`, `${r.name || "A road"}, along ${[r.edgeA, r.edgeB].filter((e) => e.length > 0).map((e) => e.map(numberOf).join(" ")).join(" and ")}`);
  }

  // Adjoining lands: beside a leg of a lot on the plan, both its points written in the quote.
  const adjoining: Adjoining[] = [];
  for (const a of capped(geometry.adjoining, MAX.adjoining, "Adjoining lands")) {
    const text = a.text.trim();
    const what = `"${text.slice(0, 40)}"`;
    const run = runOf(a.evidence).map((t) => pointBy(t)!.id);
    const fromP = pointBy(a.from);
    const toP = pointBy(a.to);
    if (!text || text.length > MAX.adjoiningText || !quotes(input.brief, a.evidence) || !hasPhrase(a.evidence, text) || !writtenWhole(input.brief, text) || !fromP || !toP || !run.includes(fromP.id) || !run.includes(toP.id)) {
      dropped.push({ what, why: "It and the points it lies between aren't in your description's words." });
      continue;
    }
    const lot = doc.lots.find((l) => `${l.label}${l.sup}`.toLowerCase() === a.lot.replace(/\s+/g, "").toLowerCase());
    const from = fromP;
    const to = toP;
    if (!lot) {
      dropped.push({ what, why: "Its lot or leg isn't on the plan." });
      continue;
    }
    if (legIndex(lot, from.id, to.id) < 0) {
      dropped.push({ what, why: `Points ${from.pointId} and ${to.pointId} aren't neighbouring corners of lot ${lot.label}${lot.sup}.` });
      continue;
    }
    // A leg two lots share: the quote must say which lot the land is beside.
    const sharing = doc.lots.filter((l) => legIndex(l, from.id, to.id) >= 0);
    if (sharing.length > 1 && !hasPhrase(a.evidence, `${lot.label}${lot.sup}`) && !hasPhrase(a.evidence, `${lot.label} ${lot.sup}`)) {
      dropped.push({ what, why: `Points ${from.pointId} and ${to.pointId} are a leg of more than one lot, and your description doesn't say which.` });
      continue;
    }
    adjoining.push({ id: freshId("adj", text), text, lot: lot.id, from: from.id, to: to.id });
  }
  if (orphaned > 0 && adjoining.length === 0) {
    dropped.push({ what: `${orphaned} adjoining ${orphaned === 1 ? "land" : "lands"} on the lots the draft replaces`, why: "Add them again beside the new lots on the Lots step." });
  }
  if (adjoining.length > 0) {
    doc.adjoining = adjoining;
    for (const a of adjoining) {
      const lot = doc.lots.find((l) => l.id === a.lot)!;
      mark(`adjoining:${a.id}`, `${a.text}, beside lot ${lot.label}${lot.sup} between ${numberOf(a.from)} and ${numberOf(a.to)}`);
    }
  }

  // Title fields.
  const s = doc.sheet;
  const fresh = emptySheetFields();
  /**
   * From a photo, a field the surveyor typed or confirmed stays as it is (stage 350): only an empty one, or one Farbaek filled that nobody
   * has checked, takes what was read. Where the photo says otherwise, it's offered instead. A brief is the surveyor's own words, and stands.
   */
  const currentOf = (key: string): string => {
    const now = getPath(input.document, key);
    return typeof now === "string" ? now.trim() : now === true ? "yes" : "";
  };
  /** Whether the surveyor typed or confirmed the field: empty, Farbaek's default or Farbaek's unchecked value isn't theirs. */
  const theirs = (key: string): boolean => {
    const current = currentOf(key);
    const unset = !current || (key === "sheet.statement" && current === DEFAULT_STATEMENT) || (key === "sheet.previousPlan.byDesignation" && current === fresh.previousPlan.byDesignation) || (key === "sheet.operation" && current === fresh.operation);
    const mine = input.document.provenance[key];
    const farbaeks = mine !== undefined && !mine.reviewed && (mine.source === "ai_photo" || mine.source === "ai_brief" || mine.source === "auto");
    // A value the surveyor confirmed is theirs, even Farbaek's default (stage 350 review).
    return Boolean(mine?.reviewed) || !(unset || farbaeks);
  };
  const held = (field: DraftField, value: string): boolean => {
    if (fromBrief) return false;
    const key = FIELD_KEY[field];
    const current = currentOf(key);
    if (!theirs(key)) return false;
    // A date is compared as a date, however it's written.
    const sameValue = DATE_FIELDS.has(field) ? (isoDateOf(current) ?? current) === value : fold(current) === fold(value);
    if (!sameValue && suggestions.length < MAX.fields && !suggestions.some((x) => x.key === key)) suggestions.push({ key, label: FIELD_LABELS[field], value, current });
    return true;
  };
  // Where each accepted item was read (stage 360): what the reader said, kept only when it names a real file of this read.
  const seenAt = new Map<string, ItemSource>();
  const sent = input.sources?.length ?? 0;
  const seen = (key: string, at: { file?: string | undefined; page?: string | undefined; part?: PagePart | undefined; clear?: Clarity | undefined }) => {
    const file = Number.parseInt(at.file ?? "", 10);
    if (fromBrief || !Number.isInteger(file) || file < 1 || file > sent) return;
    const page = Number.parseInt(at.page ?? "", 10);
    const pages = input.sources![file - 1]!.pages;
    seenAt.set(key, { file, page: Number.isInteger(page) && page >= 1 && page <= pages ? page : 1, part: at.part ?? "whole", clear: at.clear ?? "partly" });
  };
  // A field read twice (a deed and a plan, or two parts of one): the first value stands, and a different second one is asked.
  const firstRead = new Map<DraftField, string>();
  const readOnce = (field: DraftField, value: string): boolean => {
    if (fromBrief) return true;
    const was = firstRead.get(field);
    if (was === undefined) {
      firstRead.set(field, value);
      return true;
    }
    if (fold(was) !== fold(value)) questions.push(`The old plan or deed gives "${FIELD_LABELS[field]}" two ways, ${was} and ${value}: the first is used. Check it on the Plan step.`);
    return false;
  };
  for (const f of capped(output.fields, MAX.fields, "Title fields")) {
    const label = FIELD_LABELS[f.field];
    const value = f.value.trim();
    if (!value) continue;
    if (!fromBrief && NEW_SURVEY_ONLY.has(f.field)) {
      dropped.push({ what: label, why: "It belongs to the new survey, not the earlier plan in the photo." });
      continue;
    }
    if (fromBrief && !quotes(input.brief, f.evidence)) {
      dropped.push({ what: label, why: NOT_WRITTEN });
      continue;
    }
    if (f.field === "operation") {
      const op = (Object.keys(OPERATION_WORDS) as (keyof typeof OPERATION_WORDS)[]).find((k) => OPERATION_WORDS[k].test(fold(value)) || fold(value) === k);
      // The most specific kind the words name wins: "resurvey and sub division" is a sub division.
      const said = fold(f.evidence);
      const named = OPERATION_WORDS.subdivision.test(said) ? "subdivision" : OPERATION_WORDS.amalgamation.test(said) ? "amalgamation" : OPERATION_WORDS.resurvey.test(said) ? "resurvey" : null;
      if (!op || (fromBrief && named !== op)) {
        dropped.push({ what: label, why: op ? NOT_WRITTEN : "It isn't one of the kinds of survey Farbaek writes." });
        continue;
      }
      if (!readOnce(f.field, op) || held(f.field, op)) continue;
      s.operation = op;
      mark(FIELD_KEY.operation, `${label}: ${op === "subdivision" ? "resurvey and sub division" : op === "amalgamation" ? "resurvey and amalgamation" : "resurvey"}`);
      seen(FIELD_KEY.operation, f);
      continue;
    }
    if (f.field === "previousPlanMine") {
      // Only "it's my own plan" changes anything; it must be said in the words.
      if (!/^(yes|true|mine|my own)$/i.test(value)) continue;
      const said = fold(f.evidence);
      if (fromBrief && (!/\bmy\b(?: \w+){0,2} plan\b/.test(said) || /\b(not|isn t|isnt|never|no)\b(?: \w+){0,2} my\b/.test(said))) {
        dropped.push({ what: label, why: NOT_WRITTEN });
        continue;
      }
      if (!readOnce(f.field, "yes") || held(f.field, "yes")) continue;
      s.previousPlan.mine = true;
      mark(FIELD_KEY.previousPlanMine, `${label}: yes`);
      continue;
    }
    // Descriptions must be written whole, so a shortened one ("land of A. Perera" for "land of A. Perera's heirs") can't stand.
    if (fromBrief && (!hasPhrase(f.evidence, value) || (WHOLE_FIELDS.has(f.field) && !writtenWhole(input.brief, value)))) {
      dropped.push({ what: label, why: NOT_WRITTEN });
      continue;
    }
    // As the title sentence writes them (stage 350 production check): "lot" is the sentence's own word, so "lot X" read whole printed
    // "lot lot X"; and a pattu or korale keeps its word as printed.
    let v = f.field === "parentLots" ? lotWordOff(value) : !fromBrief && (f.field === "pattu" || f.field === "korale") ? withDivisionWord(value, f.evidence, f.field === "pattu" ? "Pattu" : "Korale") : value;
    if (DATE_FIELDS.has(f.field)) {
      const iso = isoDateOf(value);
      if (!iso) {
        dropped.push({ what: label, why: "It isn't a whole date with day, month and year." });
        questions.push(`What is the full date for "${label}"? It was given as ${value.slice(0, 40)}.`);
        continue;
      }
      v = iso;
    } else if (v.length > (FIELD_LIMITS[f.field] ?? 80)) {
      dropped.push({ what: label, why: `It's longer than ${FIELD_LIMITS[f.field] ?? 80} characters.` });
      continue;
    }
    if (!readOnce(f.field, v) || held(f.field, v)) continue;
    switch (f.field) {
      case "previousPlanNumber":
        s.previousPlan.number = v;
        break;
      case "previousPlanDate":
        s.previousPlan.date = v;
        break;
      case "previousPlanBy":
        s.previousPlan.by = v;
        if (!s.previousPlan.byDesignation) s.previousPlan.byDesignation = fresh.previousPlan.byDesignation;
        break;
      case "previousPlanFiling":
        s.previousPlan.filing = v;
        break;
      case "previousPlanByDesignation":
        s.previousPlan.byDesignation = v;
        break;
      case "boundaryNorth":
        s.boundaries.north = v;
        break;
      case "boundaryEast":
        s.boundaries.east = v;
        break;
      case "boundarySouth":
        s.boundaries.south = v;
        break;
      case "boundaryWest":
        s.boundaries.west = v;
        break;
      default:
        s[f.field] = v;
    }
    mark(FIELD_KEY[f.field], `${label}: ${v}`);
    seen(FIELD_KEY[f.field], f);
    if (!fromBrief && f.evidence.trim()) accepted[accepted.length - 1]!.evidence = f.evidence.trim().slice(0, 300);
  }

  // The earlier plan an old plan's own title cites (stage 350 production check), offered for a plan that redraws the same survey: only
  // into fields the surveyor hasn't typed or confirmed, and only when it changes something.
  let redraw: DraftResult["redraw"];
  const c = fromBrief ? undefined : output.cited;
  const citedNumber = c?.planNumber.trim() ?? "";
  if (c && citedNumber && citedNumber.length <= (FIELD_LIMITS.previousPlanNumber ?? 80)) {
    const values: { key: string; value: string }[] = [];
    const offer = (field: DraftField, raw: string) => {
      const value = DATE_FIELDS.has(field) ? isoDateOf(raw.trim()) : raw.trim();
      const key = FIELD_KEY[field];
      if (value && value.length <= (FIELD_LIMITS[field] ?? 80) && !theirs(key)) values.push({ key, value });
    };
    const parent = lotWordOff(c.parentLots);
    offer("parentLots", parent);
    offer("previousPlanNumber", citedNumber);
    offer("previousPlanDate", c.planDate);
    offer("previousPlanBy", c.planBy);
    offer("previousPlanByDesignation", c.planByDesignation);
    // The plan's one lot takes the old plan's letter or number when it has none: a plain one, as X or 12.
    const own = lotWordOff(c.lot);
    const only = doc.lots.length === 1 ? doc.lots[0]! : null;
    const lot = only && !only.label.trim() && /^([a-z]{1,3}|\d{1,4})$/i.test(own) ? { id: only.id, label: own } : undefined;
    const changes = values.some((x) => fold(String(getPath(doc, x.key) ?? "")) !== fold(x.value)) || lot !== undefined;
    if (changes) {
      const by = c.planBy.trim();
      const title = c.planByDesignation.trim();
      const said = `The old plan is itself a resurvey of ${parent ? `lot ${parent} in ` : ""}Plan No. ${citedNumber}${c.planDate.trim() ? ` dated ${c.planDate.trim()}` : ""}${by ? ` made by ${by}${title ? `, ${title}` : ""}` : ""}.`;
      redraw = { said: said.slice(0, 300), values, ...(lot ? { lot } : {}) };
    }
  }

  // Notes, from the brief only, as one item: the notes field is one list the surveyor checks together.
  const notes: string[] = [];
  for (const n of fromBrief ? capped(output.notes, MAX.notes, "Notes") : []) {
    const t = n.text.trim();
    if (!t) continue;
    if (t.length > MAX.noteText || !quotes(input.brief, n.evidence) || !hasPhrase(n.evidence, t) || !writtenWhole(input.brief, t)) {
      dropped.push({ what: "A note", why: NOT_WRITTEN });
      continue;
    }
    if (doc.notes.length < MAX.notes && !doc.notes.includes(t)) {
      doc.notes.push(t);
      notes.push(t);
    }
  }
  if (notes.length > 0) mark("notes", `Notes: ${notes.join("; ")}`);

  // What an old plan draws or a deed states that has a place on the plan (stage 350): put in place from the new survey's own points,
  // each waiting for the surveyor; what can't be placed is kept for them, with the old plan's Reference and scale.
  let roadEdits: string[] = [];
  if (!fromBrief) {
    const details: PlacedDetail[] = [];
    const placedSeen: { evidence: string; at: NonNullable<DraftOutput["placed"]>[number] }[] = [];
    for (const d of capped(output.placed ?? [], MAX.placed, "Details on the old plan")) {
      const text = d.text.trim();
      if (!text || !(PLACED_KINDS as readonly string[]).includes(d.kind) || !(DETAIL_SIDES as readonly string[]).includes(d.side)) continue;
      if (text.length > MAX.adjoiningText) {
        dropped.push({ what: text.slice(0, 40), why: `It's longer than ${MAX.adjoiningText} characters.` });
        continue;
      }
      const order = /^\s*([1-9]\d?)\s*$/.exec(d.order ?? "");
      details.push({ kind: d.kind, text, side: d.side, order: order ? Number(order[1]) : 0, evidence: d.evidence.trim().slice(0, 300) });
      placedSeen.push({ evidence: d.evidence.trim().slice(0, 300), at: d });
    }
    const placed = placeDetails(doc, input.points, details, freshId);
    // A placed item is told by the words read for it: a detail whose words it carries whole says where it was seen. Never by a word two
    // details share. An item made of several details (two neighbours along one side) takes the first one's place and the least clear
    // of them all, since the reader's word can only lower a level.
    for (const a of placed.accepted) {
      const words = (a.evidence ?? "").trim();
      const parts = new Set([words, ...words.split("; ").map((s) => s.trim())].filter(Boolean));
      const from = placedSeen.filter((p) => p.evidence !== "" && parts.has(p.evidence));
      if (from.length === 0) continue;
      const clear = from.reduce<Clarity>((worst, p) => (CLARITY.indexOf(p.at.clear ?? "partly") > CLARITY.indexOf(worst) ? (p.at.clear ?? "partly") : worst), "clear");
      seen(a.key, { ...from[0]!.at, clear });
    }
    doc.adjoining = placed.document.adjoining;
    doc.roads = placed.document.roads;
    doc.texts = placed.document.texts;
    doc.provenance = placed.document.provenance;
    accepted.push(...placed.accepted);
    roadEdits = placed.roadEdits;
    for (const q of placed.questions) if (questions.length < MAX.questions && !questions.includes(q)) questions.push(q);
    const legend = (output.legend ?? []).map((l) => ({ code: l.code.trim(), meaning: l.meaning.trim() })).filter((l) => l.code && l.code.length <= 12 && l.meaning.length <= 60).slice(0, MAX.legend);
    // A second read (the deed after the old plan) adds to what waits to be placed, never takes it away: answers to the list stay with
    // their items. The Reference is the latest document's that has one.
    const before = doc.detailsRead;
    const more = placed.toPlace.filter((t) => !(before?.toPlace ?? []).some((b) => b.kind === t.kind && fold(b.text) === fold(t.text)));
    for (const t of more.slice(Math.max(0, TO_PLACE_MAX - (before?.toPlace ?? []).length))) dropped.push({ what: t.text, why: `The list of things to place holds ${TO_PLACE_MAX}, and it is full.` });
    // The scans this read was made from join the plan's list once each, by the hash of their bytes (stage 360); a detail's `file`
    // then counts into that list, so a second read (the deed after the old plan) never points at the first read's scan.
    const { sources, place } = placeSources(before?.sources ?? [], input.sources ?? []);
    const trace = { ...(before?.trace ?? {}) };
    for (const a of accepted) {
      const s = seenAt.get(a.key);
      const at = s ? (place[s.file - 1] ?? -1) : -1;
      if (!s || at < 0) {
        // Filled again by this read with nothing said of where: what an earlier read said of the old value no longer holds for it.
        delete trace[a.key];
        continue;
      }
      a.source = { ...s, file: at + 1 };
      if (Object.keys(trace).length < READ_TRACE_MAX || trace[a.key]) trace[a.key] = { ...a.source, words: (a.evidence ?? "").slice(0, 300) };
    }
    const traced = Object.keys(trace).length > 0;
    // The trace as it now stands replaces the one before, also where this read emptied it.
    const kept = { ...(before ?? {}) };
    delete kept.trace;
    if (more.length > 0 || legend.length > 0 || traced || before?.trace !== undefined || sources.length > (before?.sources?.length ?? 0))
      doc.detailsRead = {
        ...kept,
        at: (input.now ?? new Date()).toISOString(),
        toPlace: [...(before?.toPlace ?? []), ...more].slice(0, TO_PLACE_MAX),
        legend: legend.length > 0 ? legend : (before?.legend ?? []),
        ...(sources.length > 0 ? { sources } : {}),
        ...(traced ? { trace } : {}),
      };
  }

  for (const q of output.questions) {
    const t = q.trim().slice(0, MAX.question);
    if (t && questions.length < MAX.questions && !questions.includes(t)) questions.push(t);
  }
  return { document: pruneProvenance(doc), accepted, dropped, questions, ...(suggestions.length > 0 ? { suggestions } : {}), ...(roadEdits.length > 0 ? { roadEdits } : {}), ...(redraw ? { redraw } : {}) };
}

export interface ReviewState {
  /** Item keys the surveyor took out. */
  removed: ReadonlySet<string>;
  /** Item keys the surveyor marked as right. */
  confirmed: ReadonlySet<string>;
  /** Suggestions the surveyor took (stage 350), by their keys: the photo's value replaces what the plan has, waiting to be checked. */
  adopted?: ReadonlySet<string>;
  /** The earlier plan the old plan cites, taken for a plan that redraws the same survey (`DraftResult.redraw`). */
  redraw?: boolean;
}

/**
 * The draft as the surveyor has reviewed it, built afresh from the plan as it
 * was, the checked draft and the surveyor's choices:
 * - a lot, road or adjoining land taken out goes; when every drafted one of a
 *   kind is taken out, the plan's own come back, with their marks;
 * - adjoining lands go with their lot;
 * - a field taken out goes back to what the plan had, with its mark;
 * - an item marked right counts as checked.
 */
export function applyReview(base: SurveyDocument, draft: DraftResult, review: ReviewState): SurveyDocument {
  const doc = structuredClone(draft.document);
  const draftedKeys = new Set(draft.accepted.map((a) => a.key));
  const restoreMark = (k: string) => {
    if (base.provenance[k]) doc.provenance[k] = structuredClone(base.provenance[k]);
    else delete doc.provenance[k];
  };
  const out = (k: string) => review.removed.has(k);

  if ([...draftedKeys].some((k) => k.startsWith("lot:"))) {
    const kept = doc.lots.filter((l) => !out(`lot:${l.id}`));
    if (kept.length === 0) {
      doc.lots = structuredClone(base.lots);
      doc.sheet.extractOf = base.sheet.extractOf;
      for (const l of base.lots) restoreMark(`lot:${l.id}`);
    } else doc.lots = kept;
  }
  // A road whose words a photo filled (stage 350) is the plan's own: taking the item out puts its words back, never takes the road.
  const edits = new Set(draft.roadEdits ?? []);
  for (const id of edits) {
    if (!out(`road:${id}`)) continue;
    const was = base.roads.find((r) => r.id === id);
    if (was) doc.roads = doc.roads.map((r) => (r.id === id ? structuredClone(was) : r));
    restoreMark(`road:${id}`);
  }
  if ([...draftedKeys].some((k) => k.startsWith("road:") && !edits.has(k.slice(5)))) {
    const kept = doc.roads.filter((r) => edits.has(r.id) || !out(`road:${r.id}`));
    if (kept.length === 0) {
      doc.roads = structuredClone(base.roads);
      for (const r of base.roads) restoreMark(`road:${r.id}`);
    } else doc.roads = kept;
  }
  // Words a photo put along a side (stage 350): taken out with their item.
  if (doc.texts) doc.texts = doc.texts.filter((t) => !(draftedKeys.has(`text:${t.id}`) && out(`text:${t.id}`)));
  const onPlan = (a: Adjoining) => doc.lots.some((l) => l.id === a.lot && legIndex(l, a.from, a.to) >= 0);
  const adj = doc.adjoining.filter((a) => !out(`adjoining:${a.id}`) && onPlan(a));
  if (adj.length > 0) doc.adjoining = adj;
  else {
    doc.adjoining = structuredClone(base.adjoining).filter(onPlan);
    for (const a of doc.adjoining) restoreMark(`adjoining:${a.id}`);
  }

  // The earlier plan the old plan cites, taken (stage 350 production check): its fields and the lot's letter, read from a photo and
  // waiting to be checked. Before the items taken out, so taking one out still puts back what the plan had.
  if (review.redraw && draft.redraw) {
    for (const v of draft.redraw.values) {
      setPath(doc, v.key, v.value);
      doc.provenance[v.key] = { source: "ai_photo", reviewed: false };
    }
    const lot = draft.redraw.lot ? doc.lots.find((l) => l.id === draft.redraw!.lot!.id && !l.label.trim()) : undefined;
    if (lot) {
      lot.label = draft.redraw.lot!.label;
      const k = `lot:${lot.id}`;
      if (!(doc.provenance[k] && !doc.provenance[k]!.reviewed)) doc.provenance[k] = { source: "ai_photo", reviewed: false };
    }
  }
  for (const k of review.removed) {
    if (k.startsWith("sheet.") || k === "notes") {
      setPath(doc, k, getPath(base, k));
      restoreMark(k);
    }
  }
  for (const k of review.confirmed) {
    const p = doc.provenance[k];
    if (p && !out(k) && draftedKeys.has(k)) doc.provenance[k] = { ...p, reviewed: true };
  }
  // Suggestions taken (stage 350): the photo's value in place of the plan's, read from a photo and waiting to be checked.
  for (const sug of draft.suggestions ?? []) {
    if (!review.adopted?.has(sug.key)) continue;
    setPath(doc, sug.key, sug.key === "sheet.previousPlan.mine" ? sug.value === "yes" : sug.value);
    doc.provenance[sug.key] = { source: "ai_photo", reviewed: false };
  }
  return pruneProvenance(doc);
}

/** The drafted items still on the reviewed plan, in the order they were drafted: what the review list shows. */
export function itemsInReview(draft: DraftResult, reviewed: SurveyDocument, review: ReviewState): AcceptedItem[] {
  return draft.accepted.filter((a) => !review.removed.has(a.key) && reviewed.provenance[a.key] !== undefined && reviewed.provenance[a.key]!.source === draft.document.provenance[a.key]?.source);
}

/**
 * How many of the plan's own lots, roads and adjoining lands saving the reviewed draft would drop: those no longer in it. A draft from a
 * description draws its own in their place; an old plan's photo names the plan's road and adds labels beside its own, and drops none
 * (stage 350's production check: the review said "The draft replaces the plan's 1 road" when it had only named it).
 */
export function replacedByDraft(plan: SurveyDocument, reviewed: SurveyDocument): { lots: number; roads: number; adjoining: number } {
  const gone = (mine: readonly { id: string }[], next: readonly { id: string }[]) => mine.filter((x) => !next.some((y) => y.id === x.id)).length;
  return { lots: gone(plan.lots, reviewed.lots), roads: gone(plan.roads, reviewed.roads), adjoining: gone(plan.adjoining, reviewed.adjoining) };
}

/** The keys whose words the surveyor can change in the review before saving (stage 350): text fields, labels and words, never a date or a kind. */
export function editableKey(key: string): boolean {
  if (key.startsWith("adjoining:") || key.startsWith("text:")) return true;
  const field = (Object.keys(FIELD_KEY) as DraftField[]).find((f) => FIELD_KEY[f] === key);
  return field !== undefined && !DATE_FIELDS.has(field) && field !== "operation" && field !== "previousPlanMine";
}

/** The words an item has on a plan: a field's text, a label's or a word's. */
export function itemWords(doc: SurveyDocument, key: string): string {
  if (key.startsWith("adjoining:")) return doc.adjoining.find((a) => `adjoining:${a.id}` === key)?.text ?? "";
  if (key.startsWith("text:")) return (doc.texts ?? []).find((t) => `text:${t.id}` === key)?.text ?? "";
  const v = getPath(doc, key);
  return typeof v === "string" ? v : "";
}

/**
 * The plan with the surveyor's own words for items in the review (stage 350), each cut to what its field holds; an empty one leaves the
 * item as it was. Changing an item's words is checking it, as on the Plan step.
 */
export function withEdits(doc: SurveyDocument, edits: Readonly<Record<string, string>>): SurveyDocument {
  const next = structuredClone(doc);
  for (const [key, raw] of Object.entries(edits)) {
    const value = raw.trim();
    if (!value || !editableKey(key)) continue;
    if (key.startsWith("adjoining:")) {
      const a = next.adjoining.find((x) => `adjoining:${x.id}` === key);
      if (!a) continue;
      a.text = value.slice(0, MAX.adjoiningText);
    } else if (key.startsWith("text:")) {
      const t = (next.texts ?? []).find((x) => `text:${x.id}` === key);
      if (!t) continue;
      t.text = value.slice(0, 80);
    } else {
      const field = (Object.keys(FIELD_KEY) as DraftField[]).find((f) => FIELD_KEY[f] === key)!;
      setPath(next, key, value.slice(0, FIELD_LIMITS[field] ?? 80));
    }
    const p = next.provenance[key];
    if (p) next.provenance[key] = { ...p, reviewed: true };
  }
  return next;
}
