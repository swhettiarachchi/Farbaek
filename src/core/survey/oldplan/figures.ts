/**
 * The figures an old plan prints (stage 360, ADR 0365): each lot's sides with their bearings and distances, and its extent, copied from
 * the page as text by a reader, twice. Nothing here is the reader's arithmetic: the reader copies, and this file's tested code does the
 * rest.
 *
 * - `mergeFigures` keeps the first read and, beside each figure, the second read's wherever the two differ. A figure both reads give the
 *   same way is the only kind that counts as agreed.
 * - `checkLot` works the lot out from its own figures: whether its sides run corner to corner and return to the start, how far the
 *   figures miss closing, the most that the rounding of the printed figures could explain (a bound, not a guess), and the area they
 *   enclose beside the extent the plan prints. A miss larger than rounding explains means a figure was copied wrongly or the old plan's
 *   own figures don't close; it is said, never adjusted away.
 * - `blunderHint` says where to look when one figure alone would explain the miss, as a surveyor finds a blunder in a traverse. It is a
 *   pointer to the paper and never changes a figure.
 * - `figuresFieldBook` writes the lots the surveyor checked as a Farbaek field book (import/fieldbook.ts), which the same tested import
 *   turns into points. Its start is an assumed point on local coordinates and says so: an old plan's figures give a shape, not a place
 *   on a grid.
 *
 * A distance is never taken to be in metres. The unit is the one printed beside the figure, or the one the surveyor chose; until one of
 * those is known the lot can't be worked out. Bearings are used as printed, from whatever north the old plan used, which is kept in its
 * own words.
 */
import { z } from "zod";
import { bearingFromDeltas, deltasFromBearing, formatDms, formatQuadrant, parseBearing, toDms, type ParsedBearing } from "../angles";
import { readStatedExtent } from "../extent";
import { ringUsable } from "../geometry";
import { FIELDBOOK_HEADER } from "../import/fieldbook";

/** Where on a page something was read: a ninth of the page, or all of it. A pointer for the eye, never a measurement. */
export const PAGE_PARTS = ["top_left", "top", "top_right", "left", "middle", "right", "bottom_left", "bottom", "bottom_right", "whole"] as const;
export type PagePart = (typeof PAGE_PARTS)[number];

/**
 * Which file or page the reader says it read from: "1", or with its word as some models write it ("File 1", "page 2"). NaN when it names
 * none, or when the number is part of a longer one, such as a file's own name. Only a pointer to look at, never a figure of the plan.
 */
export function numberSaid(said: string | undefined): number {
  const m = /^\s*(?:(?:file|scan|photo|image|page)\b[\s#:.]*)?(\d{1,3})(?!\d)/i.exec(said ?? "");
  return m ? Number(m[1]) : Number.NaN;
}

/** How well the reader could see what it copied, in its own judgement. It can only lower trust, never raise it. */
export const CLARITY = ["clear", "partly", "unclear"] as const;
export type Clarity = (typeof CLARITY)[number];

export const FIGURE_UNITS = ["metre", "foot", "link", "chain"] as const;
export type FigureUnit = (typeof FIGURE_UNITS)[number];
/**
 * Metres in one of each, by definition: the international foot (0.3048 m), and Gunter's chain of 66 feet with its hundred links. Which
 * chain an old plan used is the surveyor's to confirm: the unit is theirs to choose, and this factor is shown beside the choice.
 */
export const UNIT_METRES: Record<FigureUnit, number> = { metre: 1, foot: 0.3048, link: 0.201168, chain: 20.1168 };
export const UNIT_WORDS: Record<FigureUnit, string> = { metre: "metres", foot: "feet", link: "links", chain: "chains" };

/** The most scans one plan keeps track of having been read from: a lot's `file` counts into that list. */
export const SOURCES_MAX = 24;
export const FIGURE_LIMITS = { lots: 12, legs: 60, allLegs: 240, coordinates: 120, name: 20, figure: 40, extent: 80, said: 80, notes: 16 } as const;

/** The same 1% the plan's own check uses between a stated extent and the land computed from the points (qc.ts, STATED_EXTENT_AGREES). */
export const EXTENT_AGREES_PCT = 1;

/** The assumed point a plan drawn from figures starts at, on local coordinates. */
export const ASSUMED_START = { n: "1000", e: "1000" } as const;

/*
 * What the reader fills. Strings carry no length limits here on purpose, as in ai-draft.ts: one long cell must not fail the whole
 * answer. `mergeFigures` applies the limits figure by figure.
 */
export const FiguresOutputSchema = z.object({
  lots: z.array(
    z.object({
      label: z.string().describe("The lot's letter or number as printed, without its raised part, e.g. B. Empty when the plan shows one unnamed land"),
      sup: z.string().describe("The raised part, e.g. 1 for B1, or empty"),
      extent: z.string().describe("This lot's extent exactly as printed, e.g. 0 A. 2 R. 04.60 P. or 0.2140 Ha, or empty when none is printed for it"),
      from: z.enum(["table", "drawing"]).describe("table: its sides are listed in a schedule or table; drawing: its figures are written along the sides of the drawing"),
      file: z.string().describe("Which of the files you were given shows these figures, as a figure: 1 for the first"),
      page: z.string().describe("The page of that file, as a figure: 1 for a photo"),
      part: z.enum(PAGE_PARTS).describe("Where on that page the figures are"),
      legs: z.array(
        z.object({
          from: z.string().describe("The corner this side starts at, as printed (a number or letter), or empty when the plan doesn't name its corners"),
          to: z.string().describe("The corner it ends at, as printed, or empty"),
          bearing: z.string().describe("The bearing exactly as printed, e.g. 123° 45' 10\" or N 12° 30' E, or empty when none is printed for this side"),
          distance: z.string().describe("The distance exactly as printed, with its unit only if one is printed beside it, e.g. 24.35 or 120 links"),
          clear: z.enum(CLARITY).describe("clear: every character is plain to see; partly: a character is faint, smudged or could be another; unclear: you can't be sure of it"),
        }),
      ),
    }),
  ),
  coordinates: z.array(
    z.object({
      point: z.string(),
      northing: z.string().describe("As printed"),
      easting: z.string().describe("As printed"),
      clear: z.enum(CLARITY),
    }),
  ),
  distanceUnit: z.string().describe("The unit the plan says its distances are in, in its own words, e.g. metres or links, or empty when it doesn't say"),
  north: z.string().describe("What the plan says its bearings or north arrow are from, in its own words, e.g. Grid North or Magnetic North 1987, or empty"),
  scale: z.string().describe("The scale as printed, e.g. 1:500 or One chain to an inch, or empty"),
  questions: z.array(z.string()).describe("Short questions about figures you couldn't read or tables that are cut off"),
});
export type FiguresOutput = z.infer<typeof FiguresOutputSchema>;

const strip = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
/** One line: a figure, an extent or the plan's own words never carries a line break or a tab into a field book or a file. */
const oneLine = (s: string) => strip(s).replace(/[\r\n\t]+/g, " ");
const t = (max: number) => z.string().max(max).transform(oneLine);
/** A corner's or a lot's name: one line and no comma, since a field book parts its cells with them. */
const nm = (max: number) => z.string().max(max).transform((s) => oneLine(s).replace(/,+/g, " ").replace(/\s+/g, " ").trim());

export const figureLegSchema = z.strictObject({
  from: nm(FIGURE_LIMITS.name),
  to: nm(FIGURE_LIMITS.name),
  bearing: t(FIGURE_LIMITS.figure),
  distance: t(FIGURE_LIMITS.figure),
  clear: z.enum(CLARITY),
  /** The second read's figure or corner name, kept only where it isn't the first's. */
  other: z.strictObject({ bearing: t(FIGURE_LIMITS.figure).optional(), distance: t(FIGURE_LIMITS.figure).optional(), from: nm(FIGURE_LIMITS.name).optional(), to: nm(FIGURE_LIMITS.name).optional() }).optional(),
  /** The surveyor compared this side with the paper: their tick, or their own typing. */
  checked: z.boolean().optional(),
});
export type FigureLeg = z.infer<typeof figureLegSchema>;

export const figureLotSchema = z.strictObject({
  label: nm(40),
  sup: nm(6),
  extent: t(FIGURE_LIMITS.extent),
  /** The second read's extent, only where it isn't the first's. */
  otherExtent: t(FIGURE_LIMITS.extent).optional(),
  from: z.enum(["table", "drawing"]),
  /** Which kept source shows it (1 first), its page, and where on the page. */
  file: z.number().int().min(1).max(SOURCES_MAX),
  page: z.number().int().min(1).max(60),
  part: z.enum(PAGE_PARTS),
  legs: z.array(figureLegSchema).max(FIGURE_LIMITS.legs),
  /** How many sides the second read counted, when not the same number. */
  otherLegs: z.number().int().min(0).max(999).optional(),
  /** Only one of the two reads found this lot. */
  once: z.boolean().optional(),
});
export type FigureLot = z.infer<typeof figureLotSchema>;

/** What the plan document keeps of an old plan's figures: as read, then as the surveyor corrected them, each save a new version. */
export const figuresRecordSchema = z
  .strictObject({
    at: t(40),
    /** How many reads stand behind it: two unless the second failed. */
    reads: z.number().int().min(1).max(2),
    /** The unit of every distance without its own: read from the plan's own words, or chosen by the surveyor; null until known. */
    unit: z.enum(FIGURE_UNITS).nullable(),
    /** The plan's own words for its unit, its north and its scale. */
    unitPrinted: t(FIGURE_LIMITS.said),
    north: t(FIGURE_LIMITS.said),
    scale: t(FIGURE_LIMITS.said),
    /** The second read's words for each, only where they aren't the first's: "" when one of the two found none. */
    unitOther: t(FIGURE_LIMITS.said).optional(),
    northOther: t(FIGURE_LIMITS.said).optional(),
    scaleOther: t(FIGURE_LIMITS.said).optional(),
    lots: z.array(figureLotSchema).max(FIGURE_LIMITS.lots),
    coordinates: z
      .array(
        z.strictObject({
          point: nm(FIGURE_LIMITS.name),
          northing: t(24),
          easting: t(24),
          clear: z.enum(CLARITY),
          /** The second read's figure where it isn't the first's, and whether only one of the two reads listed the point. */
          other: z.strictObject({ northing: t(24).optional(), easting: t(24).optional() }).optional(),
          once: z.boolean().optional(),
        }),
      )
      .max(FIGURE_LIMITS.coordinates),
    /** What a read left out and why (Farbaek's own sentences), and what the reader asked (its words, shown as its questions). */
    notes: z.array(t(300)).max(FIGURE_LIMITS.notes).optional(),
    questions: z.array(t(200)).max(8).optional(),
    /** Set once a plan was drawn from them: when, and which lots. */
    drawn: z.strictObject({ at: t(40), lots: z.array(t(48)).max(FIGURE_LIMITS.lots) }).optional(),
  })
  .refine((r) => r.lots.reduce((sum, l) => sum + l.legs.length, 0) <= FIGURE_LIMITS.allLegs, "Too many sides for one record.");
export type FiguresRecord = z.infer<typeof figuresRecordSchema>;

/** A lot's name as a plan writes it: B1, 4A, X. */
export const lotTitle = (lot: Pick<FigureLot, "label" | "sup">): string => `${lot.label}${lot.sup}`.trim();

/** A name as a field book can carry it: one line, no commas. */
const cell = (s: string, max: number) => strip(s).replace(/[\r\n\t,]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
/** A figure, an extent or the plan's own words, as printed: one line, its commas kept, since "1,234.50" is not "1 234.50". */
const printed = (s: string, max: number) => oneLine(s).replace(/\s+/g, " ").trim().slice(0, max);
/** Two names compared as written: case, spaces and full stops aside. */
const squash = (s: string) => s.toLowerCase().replace(/[\s.]+/g, "");
/** Two figures compared as written: case and spaces aside. A decimal point is part of a figure, so it is kept. */
const tight = (s: string) => s.toLowerCase().replace(/\s+/g, "");

/**
 * A printed bearing, read by the same tested parser the field book uses, after the marks a scan or a keyboard writes for degrees,
 * minutes and seconds are made the plain ones. Null for anything it can't read for certain.
 */
export function readBearing(text: string): ParsedBearing | null {
  // A comma could be a decimal point or the break between degrees and minutes: asked about, never guessed.
  if (text.includes(",")) return null;
  const plain = text
    .replace(/[\u00ba\u02da\u1d52]/g, "\u00b0")
    .replace(/[\u2018\u2019\u02b9\u2032]/g, "'")
    .replace(/[\u201c\u201d\u02ba\u2033]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
  return plain ? parseBearing(plain) : null;
}

/** A bearing as the field book takes it: the printed one with plain marks, on one line. */
const bearingCell = (text: string) => readBearing(text)?.original.replace(/,/g, " ").trim() ?? "";

const UNIT_OF: Record<string, FigureUnit> = {
  m: "metre",
  mtr: "metre",
  mtrs: "metre",
  metre: "metre",
  metres: "metre",
  meter: "metre",
  meters: "metre",
  ft: "foot",
  foot: "foot",
  feet: "foot",
  lk: "link",
  lks: "link",
  link: "link",
  links: "link",
  ch: "chain",
  chs: "chain",
  chain: "chain",
  chains: "chain",
};

/**
 * The unit a plan's own words name, only where the words are a plain statement of it: "metres", "Distances in links", "All
 * measurements are in feet." A sentence that merely holds a unit word ("not in metres", "1 chain to an inch", "probably links",
 * "Bearings from M.N.") names nothing here: the surveyor chooses.
 */
export function unitFromPrinted(text: string): FigureUnit | null {
  const words = text
    .toLowerCase()
    .replace(/[.:;()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const m = /^(?:(?:all )?(?:the )?(?:distances|measurements|dimensions|lengths)(?: are)?(?: given| shown)? in |in )?([a-z]+)$/.exec(words);
  return m ? (UNIT_OF[m[1]!] ?? null) : null;
}

export interface ReadDistance {
  value: number;
  /** The decimals it is printed to. */
  decimals: number;
  /** The unit printed beside it, or null. */
  unit: FigureUnit | null;
}

/**
 * A printed distance: a plain figure, with a unit only when one is printed beside it. A decimal comma, a figure in chains and links
 * together, a fraction or anything else that could be read two ways is null: asked about, never guessed.
 */
export function readDistance(text: string): ReadDistance | null {
  const m = /^(\d{1,7}(?:\.(\d{1,6}))?)\s*([a-z]{0,6})\.?$/i.exec(text.trim());
  if (!m) return null;
  const value = Number(m[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  const word = m[3]!.toLowerCase();
  const unit = word ? (UNIT_OF[word] ?? null) : null;
  if (word && !unit) return null;
  return { value, decimals: m[2]?.length ?? 0, unit };
}

/** Half of the last place a bearing is printed to, in radians: the most its rounding can turn the side. */
export function bearingHalfUnit(text: string): number {
  const groups = text.match(/\d+(?:\.\d+)?/g) ?? [];
  const decimals = (g: string) => (g.includes(".") ? g.length - g.indexOf(".") - 1 : 0);
  const rad = (deg: number) => (deg * Math.PI) / 180;
  if (groups.length >= 3) return rad((0.5 * 10 ** -decimals(groups[2]!)) / 3600);
  if (groups.length === 2) return rad((0.5 * 10 ** -decimals(groups[1]!)) / 60);
  if (groups.length === 1) return rad(0.5 * 10 ** -decimals(groups[0]!));
  return 0;
}

function sameBearing(a: string, b: string): boolean {
  const [pa, pb] = [readBearing(a), readBearing(b)];
  if (pa && pb) {
    const d = Math.abs(pa.degrees - pb.degrees);
    return d < 1e-9 || Math.abs(d - 360) < 1e-9;
  }
  return tight(a) === tight(b);
}

function sameDistance(a: string, b: string): boolean {
  const [pa, pb] = [readDistance(a), readDistance(b)];
  if (pa && pb) return pa.value === pb.value && pa.unit === pb.unit;
  return tight(a) === tight(b);
}

const worse = (a: Clarity, b: Clarity): Clarity => (CLARITY.indexOf(a) >= CLARITY.indexOf(b) ? a : b);
const positive = (s: string, max: number): number => {
  const n = numberSaid(s);
  return n >= 1 ? Math.min(n, max) : 1;
};

export interface MergedFigures {
  record: FiguresRecord;
  /** What was left out, and why, in plain sentences. */
  dropped: string[];
  questions: string[];
}

/** Two printed extents that say the same land: by their value where both can be read, else as written. A decimal point never drops out. */
function sameExtent(a: string, b: string): boolean {
  const [pa, pb] = [a ? readStatedExtent(a) : null, b ? readStatedExtent(b) : null];
  if (pa && pb) return Math.abs(pa.m2 - pb.m2) < 1e-6;
  return tight(a) === tight(b);
}

/**
 * The record from one read, or from two set side by side. The first read is kept as the figures; the second is kept beside anything
 * it gives differently (a bearing, a distance, a corner's name, an extent, a coordinate, the plan's own words for its unit, north or
 * scale), and a lot, a side or a coordinate only one of them found is marked so. Nothing the two copies disagree on is settled here:
 * the unit above all is taken as read only where every copy names the same one. `fileOffset` is how many kept sources came before
 * this read's files, or each file's own place in the plan's list (1 first), so a lot points at the right one.
 */
export function mergeFigures(first: FiguresOutput, second: FiguresOutput | null, at: string, fileOffset: number | readonly number[] = 0): MergedFigures {
  // Where the read's files sit in the plan's list: so many after the ones before, or, where a scan was already listed, each by its own place.
  const fileAt = (sent: number): number => (typeof fileOffset === "number" ? sent + fileOffset : (fileOffset[sent - 1] ?? fileOffset[0] ?? 1));
  const dropped: string[] = [];
  type ReadLot = FiguresOutput["lots"][number];
  const key = (l: { label: string; sup: string }) => squash(`${l.label}${l.sup}`);
  const others = new Map<string, ReadLot>();
  for (const l of second?.lots ?? []) if (!others.has(key(l))) others.set(key(l), l);
  const lots: FigureLot[] = [];
  let all = 0;
  // Every side a read lists is kept, one with no figures as a side still to read: left out, a lot would seem to close across the gap.
  const rowsOf = (l: ReadLot | undefined) => (l && l.legs.some((g) => g.bearing.trim() || g.distance.trim()) ? l.legs : []);
  const take = (l: ReadLot, other: ReadLot | undefined, once: boolean) => {
    const name = `${l.label}${l.sup}`.trim() || "the land";
    if (lots.length >= FIGURE_LIMITS.lots) {
      dropped.push(`Lot ${name}: more lots than one read keeps (${FIGURE_LIMITS.lots}). Read the page with the lots you need on its own.`);
      return;
    }
    const mine = rowsOf(l);
    const theirs = rowsOf(other);
    const aligned = other !== undefined && theirs.length === mine.length;
    // Where the copies count the sides differently the longer list is kept, so no side either of them found is lost. None is compared.
    const rows = theirs.length > mine.length ? theirs : mine;
    const extent = printed(l.extent, FIGURE_LIMITS.extent);
    if (rows.length === 0 && !extent) return;
    if (rows.length > FIGURE_LIMITS.legs || all + rows.length > FIGURE_LIMITS.allLegs) {
      dropped.push(`Lot ${name}: ${rows.length} sides, more than one read keeps. Read its page on its own.`);
      return;
    }
    all += rows.length;
    const legs: FigureLeg[] = rows.map((g, i) => {
      const o = aligned ? theirs[i]! : null;
      const from = cell(g.from, FIGURE_LIMITS.name);
      const to = cell(g.to, FIGURE_LIMITS.name);
      const bearing = printed(g.bearing, FIGURE_LIMITS.figure);
      const distance = printed(g.distance, FIGURE_LIMITS.figure);
      const differs: NonNullable<FigureLeg["other"]> = {};
      if (o) {
        const theirBearing = printed(o.bearing, FIGURE_LIMITS.figure);
        const theirDistance = printed(o.distance, FIGURE_LIMITS.figure);
        const theirFrom = cell(o.from, FIGURE_LIMITS.name);
        const theirTo = cell(o.to, FIGURE_LIMITS.name);
        if (!sameBearing(bearing, theirBearing)) differs.bearing = theirBearing;
        if (!sameDistance(distance, theirDistance)) differs.distance = theirDistance;
        if (squash(from) !== squash(theirFrom)) differs.from = theirFrom;
        if (squash(to) !== squash(theirTo)) differs.to = theirTo;
      }
      return { from, to, bearing, distance, clear: o ? worse(g.clear, o.clear) : g.clear, ...(Object.keys(differs).length > 0 ? { other: differs } : {}) };
    });
    const otherExtent = other ? printed(other.extent, FIGURE_LIMITS.extent) : extent;
    lots.push({
      label: cell(l.label, 40),
      sup: cell(l.sup, 6),
      extent,
      ...(other && !sameExtent(extent, otherExtent) ? { otherExtent } : {}),
      from: l.from,
      file: Math.max(1, Math.min(SOURCES_MAX, fileAt(positive(l.file, SOURCES_MAX)))),
      page: positive(l.page, 60),
      part: l.part,
      legs,
      ...(other && !aligned ? { otherLegs: Math.min(rows === mine ? theirs.length : mine.length, 999) } : {}),
      ...(once ? { once: true } : {}),
    });
  };
  const seen = new Set<string>();
  for (const l of first.lots) {
    if (seen.has(key(l))) {
      dropped.push(`Lot ${`${l.label}${l.sup}`.trim() || "the land"} was given twice in one read: the first is kept.`);
      continue;
    }
    seen.add(key(l));
    take(l, others.get(key(l)), second !== null && !others.has(key(l)));
  }
  for (const l of second?.lots ?? []) {
    if (seen.has(key(l))) continue;
    seen.add(key(l));
    take(l, undefined, true);
  }
  // The plan's own words, from each copy. Where the second copy's aren't the first's they are kept beside them ("" when it found none).
  const words = (a: string, b: string | undefined) => {
    const [mine, theirs] = [printed(a, FIGURE_LIMITS.said), b === undefined ? null : printed(b, FIGURE_LIMITS.said)];
    return { said: mine || theirs || "", other: theirs !== null && tight(mine) !== tight(theirs) ? (mine ? theirs : "") : undefined, mine, theirs };
  };
  const u = words(first.distanceUnit, second?.distanceUnit);
  const named = unitFromPrinted(u.mine);
  // Taken as read only where every copy made names the same unit in plain words; anything else is the surveyor's to choose.
  const unit = u.theirs === null ? named : named !== null && named === unitFromPrinted(u.theirs) ? named : null;
  const north = words(first.north, second?.north);
  const scale = words(first.scale, second?.scale);
  type Coordinate = FiguresRecord["coordinates"][number];
  const coordinate = (c: FiguresOutput["coordinates"][number]) => ({ point: cell(c.point, FIGURE_LIMITS.name), northing: printed(c.northing, 24), easting: printed(c.easting, 24), clear: c.clear });
  const theirs = new Map<string, ReturnType<typeof coordinate>>();
  for (const c of (second?.coordinates ?? []).map(coordinate)) if (c.point && c.northing && c.easting && !theirs.has(squash(c.point))) theirs.set(squash(c.point), c);
  const coordinates: Coordinate[] = [];
  const had = new Set<string>();
  for (const c of first.coordinates.map(coordinate)) {
    if (!c.point || !c.northing || !c.easting || had.has(squash(c.point))) continue;
    had.add(squash(c.point));
    const o = theirs.get(squash(c.point));
    const differs = o ? { ...(tight(o.northing) !== tight(c.northing) ? { northing: o.northing } : {}), ...(tight(o.easting) !== tight(c.easting) ? { easting: o.easting } : {}) } : {};
    coordinates.push({ ...c, clear: o ? worse(c.clear, o.clear) : c.clear, ...(Object.keys(differs).length > 0 ? { other: differs } : {}), ...(second && !o ? { once: true } : {}) });
  }
  for (const [k, c] of theirs) if (!had.has(k)) coordinates.push({ ...c, once: true });
  const questions = [...new Set([...first.questions, ...(second?.questions ?? [])].map((q) => oneLine(q).replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean))].slice(0, 8);
  // Agreed on its unit by both copies even where they word it differently ("metres", "Metres."): then nothing is kept beside it.
  const unitOther = unit !== null ? undefined : u.other;
  return {
    record: {
      at,
      reads: second ? 2 : 1,
      unit,
      unitPrinted: u.said,
      ...(unitOther !== undefined ? { unitOther } : {}),
      north: north.said,
      ...(north.other !== undefined ? { northOther: north.other } : {}),
      scale: scale.said,
      ...(scale.other !== undefined ? { scaleOther: scale.other } : {}),
      lots,
      coordinates: coordinates.slice(0, FIGURE_LIMITS.coordinates),
      ...(dropped.length > 0 ? { notes: dropped.slice(0, FIGURE_LIMITS.notes).map((s) => s.slice(0, 300)) } : {}),
      ...(questions.length > 0 ? { questions } : {}),
    },
    dropped,
    questions,
  };
}

export type CornerNames = { ok: true; names: string[]; made: boolean } | { ok: false; why: string };

/**
 * The lot's corners in order, from its sides. A plan that names its corners must name them on every side, each side must start where
 * the one before ended, and the last must return to the first. A plan that names none has them numbered here in the order of its
 * table, which is said wherever the numbers are shown. `prefix` keeps the numbers of two unnamed lots apart.
 */
export function cornerNames(lot: FigureLot, prefix = ""): CornerNames {
  const n = lot.legs.length;
  if (n < 3) return { ok: false, why: n === 0 ? "No sides were read for it." : `Only ${n} ${n === 1 ? "side was" : "sides were"} read: a lot has at least three.` };
  const named = lot.legs.filter((g) => g.from && g.to).length;
  const bare = lot.legs.filter((g) => !g.from && !g.to).length;
  if (bare === n) return { ok: true, names: lot.legs.map((_, i) => `${prefix}${i + 1}`), made: true };
  if (named !== n) return { ok: false, why: "Some sides name their corners and others don't. Give every side both corners, or clear them all." };
  for (let i = 0; i < n; i++) {
    const next = lot.legs[(i + 1) % n]!;
    if (squash(lot.legs[i]!.to) !== squash(next.from))
      return { ok: false, why: i === n - 1 ? `The last side ends at ${lot.legs[i]!.to}, not back at the first corner ${next.from}: a side is missing, so the lot can't be closed.` : `Side ${i + 1} ends at ${lot.legs[i]!.to}, but side ${i + 2} starts at ${next.from}.` };
  }
  const names = lot.legs.map((g) => g.from);
  if (new Set(names.map(squash)).size !== n) return { ok: false, why: "A corner is named twice round the lot." };
  return { ok: true, names, made: false };
}

export interface BlunderHint {
  /** The side, counted from 0. */
  leg: number;
  what: "bearing" | "distance";
  /**
   * About the figure that alone would close the lot: a distance to the places the plan prints, a bearing to the minute. It carries the
   * whole of the figures' rounding, so it is where to look on the paper, never a figure to copy.
   */
  wouldClose: string;
}

export interface LotCheck {
  sides: number;
  /** Figures the two reads give differently, and sides the reader couldn't see clearly. */
  differing: number;
  unclear: number;
  /** Sides without a bearing or a distance Farbaek can read for certain. */
  unread: number;
  corners: CornerNames;
  /** The unit none of its distances could be read without, when it isn't known yet. */
  needsUnit: boolean;
  /** Whether a plan can be drawn from it: every side read, corner to corner, back to the start, and no side crossing another. */
  drawable: boolean;
  /** Its sides cross each other or enclose nothing as the figures stand. */
  crosses: boolean;
  perimeterM: number | null;
  /** How far the figures miss returning to the start, and the most the rounding of the printed figures could explain. */
  misclosure: { dE: number; dN: number; linear: number; ratio: number | null; roundingM: number } | null;
  closes: "exactly" | "within_rounding" | "beyond_rounding" | null;
  areaM2: number | null;
  /** The extent the plan prints for it, where Farbaek can read its units. */
  stated: { m2: number; text: string } | null;
  areaDiffPct: number | null;
  hint: BlunderHint | null;
  /** Its corners as local points from the first corner at 0, 0 (east, north), for a picture of the shape; null until it can be worked out. */
  shape: { e: number; n: number }[] | null;
}

interface Side {
  dE: number;
  dN: number;
  metres: number;
  halfDist: number;
  halfAngle: number;
  unitM: number;
  decimals: number;
  quadrant: boolean;
}

function sideOf(leg: FigureLeg, unit: FigureUnit | null): Side | "unit" | null {
  const b = readBearing(leg.bearing);
  const d = readDistance(leg.distance);
  if (!b || !d) return null;
  const u = d.unit ?? unit;
  if (!u) return "unit";
  const unitM = UNIT_METRES[u];
  const metres = d.value * unitM;
  const { dE, dN } = deltasFromBearing(b.degrees, metres);
  return { dE, dN, metres, halfDist: 0.5 * 10 ** -d.decimals * unitM, halfAngle: bearingHalfUnit(leg.bearing), unitM, decimals: d.decimals, quadrant: b.notation === "quadrant" };
}

/** A bearing to the whole minute, in the notation the plan prints: "171°06′" or "S 08°54′ E". */
function toTheMinute(deg: number, quadrant: boolean): string {
  const rounded = Math.round(deg * 60) / 60;
  return (quadrant ? formatQuadrant(rounded) : formatDms(toDms(rounded))).replace(/(\d{2})[\u2032']00[\u2033"]/, "$1\u2032");
}

/**
 * Where to look when a lot misses closing by more than rounding explains: the one side whose distance alone, or whose bearing alone,
 * would close it. Null when no single figure does, or when more than one could: then nothing is pointed at.
 */
export function blunderHint(sides: readonly Side[], miss: { dE: number; dN: number }, roundingM: number): BlunderHint | null {
  const found: BlunderHint[] = [];
  for (const [i, s] of sides.entries()) {
    if (!(s.metres > 0)) continue;
    const uE = s.dE / s.metres;
    const uN = s.dN / s.metres;
    const along = miss.dE * uE + miss.dN * uN;
    const across = Math.hypot(miss.dE - along * uE, miss.dN - along * uN);
    const fixed = s.metres - along;
    if (across <= roundingM && fixed > 0 && Math.abs(along) > roundingM) found.push({ leg: i, what: "distance", wouldClose: (fixed / s.unitM).toFixed(s.decimals) });
    const wE = s.dE - miss.dE;
    const wN = s.dN - miss.dN;
    const length = Math.hypot(wE, wN);
    const turned = bearingFromDeltas(wE, wN);
    if (turned !== null && Math.abs(length - s.metres) <= roundingM && Math.hypot(miss.dE, miss.dN) > roundingM)
      found.push({ leg: i, what: "bearing", wouldClose: toTheMinute(turned, s.quadrant) });
  }
  return found.length === 1 ? found[0]! : null;
}

/** One lot, worked out from its own figures. `unit` is the record's, for distances without their own. */
export function checkLot(lot: FigureLot, unit: FigureUnit | null, prefix = ""): LotCheck {
  const corners = cornerNames(lot, prefix);
  // A side the surveyor compared with the paper is settled: what the other copy read for it no longer counts as a difference.
  const differing = lot.legs.reduce((sum, g) => sum + (g.checked ? 0 : (["bearing", "distance", "from", "to"] as const).filter((k) => g.other?.[k] !== undefined).length), 0) + (lot.otherExtent !== undefined ? 1 : 0);
  const unclear = lot.legs.filter((g) => g.clear !== "clear" && !g.checked).length;
  const read = lot.legs.map((g) => sideOf(g, unit));
  const needsUnit = read.some((s) => s === "unit");
  const unread = read.filter((s) => s === null).length;
  const stated = lot.extent ? readStatedExtent(lot.extent) : null;
  const base: LotCheck = {
    sides: lot.legs.length,
    differing,
    unclear,
    unread,
    corners,
    needsUnit,
    drawable: false,
    crosses: false,
    perimeterM: null,
    misclosure: null,
    closes: null,
    areaM2: null,
    stated: stated ? { m2: stated.m2, text: lot.extent } : null,
    areaDiffPct: null,
    hint: null,
    shape: null,
  };
  if (!corners.ok || needsUnit || unread > 0) return base;
  // A plan that prints every bearing's seconds as 00 has rounded them to the minute, so the most rounding can turn a side is half a
  // minute, not half a second. Taken no further than that: all minutes at 00 may simply be square corners.
  const minuteRounded = lot.legs.every((g) => {
    const groups = g.bearing.match(/\d+(?:\.\d+)?/g) ?? [];
    return groups.length >= 3 && Number(groups[2]) === 0;
  });
  const halfMinute = ((0.5 / 60) * Math.PI) / 180;
  const sides = (read as Side[]).map((s) => (minuteRounded ? { ...s, halfAngle: Math.max(s.halfAngle, halfMinute) } : s));
  const perimeterM = sides.reduce((sum, s) => sum + s.metres, 0);
  const dE = sides.reduce((sum, s) => sum + s.dE, 0);
  const dN = sides.reduce((sum, s) => sum + s.dN, 0);
  const linear = Math.hypot(dE, dN);
  // The most the printed figures' rounding can add up to: each distance by half its last place, each bearing turning its side by half
  // its last place. A bound (the triangle inequality), so a larger miss is never rounding alone.
  const roundingM = sides.reduce((sum, s) => sum + s.halfDist + s.metres * s.halfAngle, 0);
  const closes = linear < 1e-9 ? "exactly" : linear <= roundingM ? "within_rounding" : "beyond_rounding";
  const shape: { e: number; n: number }[] = [];
  let e = 0;
  let n = 0;
  for (const s of sides) {
    shape.push({ e, n });
    e += s.dE;
    n += s.dN;
  }
  let twice = 0;
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i]!;
    const b = shape[(i + 1) % shape.length]!;
    twice += a.e * b.n - b.e * a.n;
  }
  const areaM2 = Math.abs(twice) / 2;
  const measured: Pick<LotCheck, "perimeterM" | "misclosure" | "closes" | "hint" | "shape"> = { perimeterM, misclosure: { dE, dN, linear, ratio: linear < 1e-9 ? null : perimeterM / linear, roundingM }, closes, hint: closes === "beyond_rounding" ? blunderHint(sides, { dE, dN }, roundingM) : null, shape };
  // The rule the plan itself draws a lot by (geometry.ts): sides that cross, or enclose nothing, make no lot, and no area is claimed.
  if (!ringUsable(shape)) return { ...base, ...measured, crosses: true };
  return { ...base, drawable: true, ...measured, areaM2, areaDiffPct: stated && stated.m2 > 0 ? (Math.abs(areaM2 - stated.m2) / stated.m2) * 100 : null };
}

/** The name a lot goes by wherever it is spoken of: its own, or its place in the record when the plan gives it none. */
export const lotName = (record: Pick<FiguresRecord, "lots">, index: number): string => lotTitle(record.lots[index]!) || String(index + 1);

/** Every lot of a record, checked: unnamed corners are numbered with the lot's name in front when the record has more than one lot. */
export function checkFigures(record: FiguresRecord): LotCheck[] {
  return record.lots.map((lot, i) => checkLot(lot, record.unit, cornerPrefix(record, i)));
}

/** A short mark in front of made-up corner numbers, so two unnamed lots' corners stay apart and a point's name stays short. */
const cornerPrefix = (record: FiguresRecord, index: number): string => {
  if (record.lots.length <= 1) return "";
  const title = lotTitle(record.lots[index]!);
  return `${title && title.length <= 8 ? title : `L${index + 1}`}-`;
};

export const CROSSES_WHY = "Its sides cross each other or enclose nothing as the figures stand, so no lot can be drawn through them: a bearing is misread, or the sides are out of order.";

export type FieldBookFromFigures =
  | { ok: true; text: string; drawn: string[]; /** Each lot written: the name it is called by, and the label and letter its `lot` line carries. */ lots: { name: string; label: string; sup: string }[]; leftOut: { lot: string; why: string }[]; /** What to check about how lots were set beside each other. */ joined: string[]; assumedStart: true }
  | { ok: false; why: string };

/**
 * The chosen lots as a Farbaek field book. The first starts at an assumed point; each later lot starts from a corner an earlier one
 * reached, so two lots only ever sit together where the old plan's own corner names join them, and only where their figures agree:
 * every other corner the two share must fall, by this lot's own figures, where the earlier lot's put it, within the rounding of the
 * figures. A lot whose shared corners don't (two lots that each number their corners from 1, or a shared side given two ways) is
 * left out and said, as is one that shares no corner: never placed by guess. Each lot ends with its `lot` line, so the plan draws it
 * by its own name.
 */
export function figuresFieldBook(record: FiguresRecord, pick: readonly number[], said: { plan: string; sources: readonly string[] }): FieldBookFromFigures {
  const checks = checkFigures(record);
  const chosen = [...new Set(pick)].filter((i) => i >= 0 && i < record.lots.length).sort((a, b) => a - b);
  if (chosen.length === 0) return { ok: false, why: "Choose at least one lot to draw." };
  const lines: string[] = [];
  const drawn: string[] = [];
  const stated: { name: string; label: string; sup: string }[] = [];
  const done: number[] = [];
  const leftOut: { lot: string; why: string }[] = [];
  const joined: string[] = [];
  /** Each corner placed so far: metres east and north of the assumed start by the figures, the most their rounding could have moved it, its spelling, and the lot that placed it. */
  const placed = new Map<string, { e: number; n: number; tol: number; name: string; lot: string }>();
  const rings: string[] = [];
  const one = (s: string) => oneLine(s).trim();
  for (const index of chosen) {
    const lot = record.lots[index]!;
    const check = checks[index]!;
    const name = lotName(record, index);
    if (drawn.some((d) => squash(d) === squash(name))) {
      leftOut.push({ lot: name, why: "A lot drawn before it carries the same name." });
      continue;
    }
    if (!check.drawable || !check.corners.ok || !check.shape || !check.misclosure) {
      leftOut.push({ lot: name, why: !check.corners.ok ? check.corners.why : check.needsUnit ? "The unit of its distances isn't known yet." : check.crosses ? CROSSES_WHY : "A side has no bearing or distance Farbaek can read for certain." });
      continue;
    }
    const names = check.corners.names.map((c) => cell(c, 32));
    const n = names.length;
    const shape = check.shape;
    const miss = check.misclosure;
    const shared = names.flatMap((c, i) => (placed.has(squash(c)) ? [i] : []));
    let start = 0;
    let origin = { e: 0, n: 0, tol: 0, lot: name };
    if (placed.size > 0) {
      if (shared.length === 0) {
        leftOut.push({ lot: name, why: "It shares no named corner with a lot drawn before it, so the figures don't say where it sits beside them. Draw it as its own plan." });
        continue;
      }
      start = shared[0]!;
      origin = placed.get(squash(names[start]!))!;
    }
    // Where this lot's own figures put a corner, run from the corner it starts at as the field book runs them: round past the last
    // corner, the lot's own miss comes with it.
    const at = (i: number) => ({
      e: origin.e + shape[i]!.e - shape[start]!.e + (i < start ? miss.dE : 0),
      n: origin.n + shape[i]!.n - shape[start]!.n + (i < start ? miss.dN : 0),
    });
    const tol = origin.tol + miss.roundingM;
    const misfit = shared
      .filter((i) => i !== start)
      .map((i) => {
        const p = placed.get(squash(names[i]!))!;
        const q = at(i);
        return { i, lot: p.lot, by: Math.hypot(q.e - p.e, q.n - p.n), allowed: p.tol + tol };
      })
      .find((m) => m.by > m.allowed + 1e-9);
    if (misfit) {
      leftOut.push({
        lot: name,
        why: `Its figures put corner ${names[misfit.i]} ${misfit.by.toFixed(3)} m from where lot ${misfit.lot}'s figures put the corner of that name, more than the rounding of the figures explains (${misfit.allowed.toFixed(3)} m). Either the two lots name their corners separately, or a figure differs between them. Draw it as its own plan.`,
      });
      continue;
    }
    if (placed.size > 0 && shared.length === 1) joined.push(`Lot ${name} is set beside lot ${origin.lot} by the one corner name they share (${names[start]}). The figures can't confirm it is the same corner: check it on the paper.`);
    if (placed.size === 0) {
      lines.push(`start,${names[0]},${ASSUMED_START.n},${ASSUMED_START.e}`);
      placed.set(squash(names[0]!), { e: 0, n: 0, tol: 0, name: names[0]!, lot: name });
    }
    // A corner an earlier lot placed is written as that lot spells it: the import knows a point by its exact name.
    const spelled = (i: number) => placed.get(squash(names[i]!))?.name ?? names[i]!;
    lines.push(`# Lot ${one(name)}${lot.extent ? `, extent as printed: ${one(lot.extent)}` : ""}`);
    for (let k = 0; k < n; k++) {
      const i = (start + k) % n;
      const j = (i + 1) % n;
      const leg = lot.legs[i]!;
      const d = readDistance(leg.distance)!;
      const u = d.unit ?? record.unit!;
      const metres = u === "metre" ? String(d.value) : String(Number((d.value * UNIT_METRES[u]).toFixed(6)));
      if (u !== "metre") lines.push(`# as printed: ${one(leg.distance)}${d.unit ? "" : ` ${UNIT_WORDS[u]}`}`);
      lines.push(`leg,${spelled(i)},${spelled(j)},${bearingCell(leg.bearing)},${metres},`);
      if (!placed.has(squash(names[j]!))) placed.set(squash(names[j]!), { ...at(j), tol, name: names[j]!, lot: name });
    }
    const stating = { name, label: cell(lot.label, 40) || String(index + 1), sup: cell(lot.sup, 6) };
    rings.push(`lot,${stating.label},${stating.sup},${names.map((_, i) => spelled(i)).join(",")}`);
    drawn.push(name);
    stated.push(stating);
    done.push(index);
  }
  if (drawn.length === 0) return { ok: false, why: leftOut[0]?.why ?? "None of the chosen lots can be drawn from its figures yet." };
  const units = [...new Set(done.flatMap((i) => record.lots[i]!.legs.map((g) => readDistance(g.distance)?.unit ?? record.unit)).filter((u): u is FigureUnit => u !== null && u !== "metre"))];
  const head = [
    FIELDBOOK_HEADER,
    `# Copied from an old plan${said.plan ? ` (${one(said.plan)})` : ""}${said.sources.length > 0 ? `, read from ${said.sources.map(one).join(", ")}` : ""}. The figures are the old plan's, not a new survey's.`,
    `# Bearings as the old plan prints them${record.north ? `; it gives its north as: ${one(record.north)}` : "; it doesn't say which north they are from"}.`,
    ...units.map((u) => `# Distances printed in ${UNIT_WORDS[u]} are written here in metres (1 ${u} = ${UNIT_METRES[u]} m).`),
    `# The first corner is an assumed point on local coordinates: these figures give the land's shape, not its place on a grid.`,
  ];
  return { ok: true, text: [...head, ...lines, ...rings].join("\n") + "\n", drawn, lots: stated, leftOut, joined, assumedStart: true };
}

/**
 * The figures a save from the browser may put on the plan's record, given the ones stored. Only the server's own drawing says a plan
 * was drawn from them, so a save never sets that. Once a plan was drawn, the figures stay as they were then, since the plan's points
 * came from them: a save may only tick or untick a side as compared with the paper.
 */
export function figuresOnSave(stored: FiguresRecord | undefined, sent: FiguresRecord | undefined): FiguresRecord | undefined {
  if (stored?.drawn) {
    return {
      ...stored,
      lots: stored.lots.map((lot, i) => {
        const theirs = sent?.lots[i];
        if (!theirs || theirs.legs.length !== lot.legs.length) return lot;
        return {
          ...lot,
          legs: lot.legs.map((g, j) => {
            const next = { ...g };
            delete next.checked;
            return theirs.legs[j]!.checked === true ? { ...next, checked: true as const } : next;
          }),
        };
      }),
    };
  }
  if (!sent) return undefined;
  const next = { ...sent };
  delete next.drawn;
  return next;
}

/**
 * The listed coordinates fit to go in a file: both copies give them the same, the reader saw every figure plainly, and each is a
 * plain figure. The rest stay on the screen for the surveyor to type from the paper: a file carries no doubt with it.
 */
export function coordinatesForFile(record: FiguresRecord): { rows: FiguresRecord["coordinates"]; held: number } {
  const plain = (s: string) => /^\d{1,9}(?:\.\d{1,6})?$/.test(s.trim());
  const rows = record.coordinates.filter((c) => c.clear === "clear" && !c.other && !c.once && plain(c.northing) && plain(c.easting) && cell(c.point, 32) !== "");
  return { rows, held: record.coordinates.length - rows.length };
}

/** Those coordinates as a points file the surveyor can import under the grid they confirm. Record only: nothing draws from it by itself. */
export function coordinatesCsv(record: FiguresRecord): string {
  return ["point,northing,easting", ...coordinatesForFile(record).rows.map((c) => `${cell(c.point, 32)},${c.northing.trim()},${c.easting.trim()}`)].join("\n") + "\n";
}
