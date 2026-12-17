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
import { FIELDBOOK_HEADER } from "../import/fieldbook";

/** Where on a page something was read: a ninth of the page, or all of it. A pointer for the eye, never a measurement. */
export const PAGE_PARTS = ["top_left", "top", "top_right", "left", "middle", "right", "bottom_left", "bottom", "bottom_right", "whole"] as const;
export type PagePart = (typeof PAGE_PARTS)[number];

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
export const FIGURE_LIMITS = { lots: 12, legs: 60, allLegs: 240, coordinates: 120, name: 20, figure: 40, extent: 80, said: 80 } as const;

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
const t = (max: number) => z.string().max(max).transform(strip);

export const figureLegSchema = z.strictObject({
  from: t(FIGURE_LIMITS.name),
  to: t(FIGURE_LIMITS.name),
  bearing: t(FIGURE_LIMITS.figure),
  distance: t(FIGURE_LIMITS.figure),
  clear: z.enum(CLARITY),
  /** The second read's figure, kept only where it isn't the first's. */
  other: z.strictObject({ bearing: t(FIGURE_LIMITS.figure).optional(), distance: t(FIGURE_LIMITS.figure).optional() }).optional(),
  /** The surveyor compared this side with the paper: their tick, or their own typing. */
  checked: z.boolean().optional(),
});
export type FigureLeg = z.infer<typeof figureLegSchema>;

export const figureLotSchema = z.strictObject({
  label: t(40),
  sup: t(6),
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
    lots: z.array(figureLotSchema).max(FIGURE_LIMITS.lots),
    coordinates: z.array(z.strictObject({ point: t(FIGURE_LIMITS.name), northing: t(24), easting: t(24), clear: z.enum(CLARITY) })).max(FIGURE_LIMITS.coordinates),
    /** Set once a plan was drawn from them: when, and which lots. */
    drawn: z.strictObject({ at: t(40), lots: z.array(t(48)).max(FIGURE_LIMITS.lots) }).optional(),
  })
  .refine((r) => r.lots.reduce((sum, l) => sum + l.legs.length, 0) <= FIGURE_LIMITS.allLegs, "Too many sides for one record.");
export type FiguresRecord = z.infer<typeof figuresRecordSchema>;

/** A lot's name as a plan writes it: B1, 4A, X. */
export const lotTitle = (lot: Pick<FigureLot, "label" | "sup">): string => `${lot.label}${lot.sup}`.trim();

/** A cell as a field book can carry it: one line, no commas. */
const cell = (s: string, max: number) => strip(s).replace(/[\r\n,]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
/** Two names or figures compared as written: case, spaces and full stops aside. */
const squash = (s: string) => s.toLowerCase().replace(/[\s.]+/g, "");

/**
 * A printed bearing, read by the same tested parser the field book uses, after the marks a scan or a keyboard writes for degrees,
 * minutes and seconds are made the plain ones. Null for anything it can't read for certain.
 */
export function readBearing(text: string): ParsedBearing | null {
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
  l: "link",
  lk: "link",
  lks: "link",
  link: "link",
  links: "link",
  ch: "chain",
  chs: "chain",
  chain: "chain",
  chains: "chain",
};

/** The unit a plan's own words name ("Distances in metres", "links"), or null when they name none or more than one. */
export function unitFromPrinted(text: string): FigureUnit | null {
  const found = new Set<FigureUnit>();
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    const u = UNIT_OF[word];
    if (u) found.add(u);
  }
  return found.size === 1 ? [...found][0]! : null;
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
  return squash(a) === squash(b);
}

function sameDistance(a: string, b: string): boolean {
  const [pa, pb] = [readDistance(a), readDistance(b)];
  if (pa && pb) return pa.value === pb.value && pa.unit === pb.unit;
  return squash(a) === squash(b);
}

const worse = (a: Clarity, b: Clarity): Clarity => (CLARITY.indexOf(a) >= CLARITY.indexOf(b) ? a : b);
const positive = (s: string, max: number): number => {
  const n = Number.parseInt(s, 10);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, max) : 1;
};

export interface MergedFigures {
  record: FiguresRecord;
  /** What was left out, and why, in plain sentences. */
  dropped: string[];
  questions: string[];
}

/**
 * The record from one read, or from two set side by side. The first read is kept as the figures; the second is kept beside any figure
 * it gives differently, and a lot or a side only one of them found is marked so. `fileOffset` is how many kept sources came before
 * this read's files, or each file's own place in the plan's list (1 first), so a lot points at the right one.
 */
export function mergeFigures(first: FiguresOutput, second: FiguresOutput | null, at: string, fileOffset: number | readonly number[] = 0): MergedFigures {
  // Where the read's files sit in the plan's list: so many after the ones before, or, where a scan was already listed, each by its own place.
  const fileAt = (sent: number): number => (typeof fileOffset === "number" ? sent + fileOffset : (fileOffset[sent - 1] ?? fileOffset[0] ?? 1));
  const dropped: string[] = [];
  const key = (l: { label: string; sup: string }) => squash(`${l.label}${l.sup}`);
  const others = new Map<string, FiguresOutput["lots"][number]>();
  for (const l of second?.lots ?? []) if (!others.has(key(l))) others.set(key(l), l);
  const lots: FigureLot[] = [];
  let all = 0;
  const take = (l: FiguresOutput["lots"][number], other: FiguresOutput["lots"][number] | undefined, once: boolean) => {
    const name = `${l.label}${l.sup}`.trim() || "the land";
    if (lots.length >= FIGURE_LIMITS.lots) {
      dropped.push(`Lot ${name}: more lots than one read keeps (${FIGURE_LIMITS.lots}). Read the page with the lots you need on its own.`);
      return;
    }
    const rows = l.legs.filter((g) => g.bearing.trim() || g.distance.trim());
    const extent = cell(l.extent, FIGURE_LIMITS.extent);
    if (rows.length === 0 && !extent) return;
    if (rows.length > FIGURE_LIMITS.legs || all + rows.length > FIGURE_LIMITS.allLegs) {
      dropped.push(`Lot ${name}: ${rows.length} sides, more than one read keeps. Read its page on its own.`);
      return;
    }
    all += rows.length;
    const otherRows = other?.legs.filter((g) => g.bearing.trim() || g.distance.trim()) ?? [];
    const aligned = other !== undefined && otherRows.length === rows.length;
    const legs: FigureLeg[] = rows.map((g, i) => {
      const o = aligned ? otherRows[i]! : null;
      const bearing = cell(g.bearing, FIGURE_LIMITS.figure);
      const distance = cell(g.distance, FIGURE_LIMITS.figure);
      const differs: NonNullable<FigureLeg["other"]> = {};
      if (o && !sameBearing(bearing, cell(o.bearing, FIGURE_LIMITS.figure))) differs.bearing = cell(o.bearing, FIGURE_LIMITS.figure);
      if (o && !sameDistance(distance, cell(o.distance, FIGURE_LIMITS.figure))) differs.distance = cell(o.distance, FIGURE_LIMITS.figure);
      return {
        from: cell(g.from, FIGURE_LIMITS.name),
        to: cell(g.to, FIGURE_LIMITS.name),
        bearing,
        distance,
        clear: o ? worse(g.clear, o.clear) : g.clear,
        ...(differs.bearing !== undefined || differs.distance !== undefined ? { other: differs } : {}),
      };
    });
    const otherExtent = other ? cell(other.extent, FIGURE_LIMITS.extent) : extent;
    lots.push({
      label: cell(l.label, 40),
      sup: cell(l.sup, 6),
      extent,
      ...(other && squash(otherExtent) !== squash(extent) ? { otherExtent } : {}),
      from: l.from,
      file: Math.max(1, Math.min(SOURCES_MAX, fileAt(positive(l.file, SOURCES_MAX)))),
      page: positive(l.page, 60),
      part: l.part,
      legs,
      ...(other && !aligned ? { otherLegs: Math.min(otherRows.length, 999) } : {}),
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
  const unitPrinted = cell(first.distanceUnit || second?.distanceUnit || "", FIGURE_LIMITS.said);
  const north = cell(first.north || second?.north || "", FIGURE_LIMITS.said);
  const scale = cell(first.scale || second?.scale || "", FIGURE_LIMITS.said);
  const coordinates = first.coordinates
    .map((c) => ({ point: cell(c.point, FIGURE_LIMITS.name), northing: cell(c.northing, 24), easting: cell(c.easting, 24), clear: c.clear }))
    .filter((c) => c.point && c.northing && c.easting)
    .slice(0, FIGURE_LIMITS.coordinates);
  const questions = [...new Set([...first.questions, ...(second?.questions ?? [])].map((q) => strip(q).replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean))].slice(0, 8);
  return {
    record: { at, reads: second ? 2 : 1, unit: unitFromPrinted(unitPrinted), unitPrinted, north, scale, lots, coordinates },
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
  /** Whether a plan can be drawn from it: every side read, corner to corner, back to the start. */
  drawable: boolean;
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
  const differing = lot.legs.reduce((sum, g) => sum + (g.other?.bearing !== undefined ? 1 : 0) + (g.other?.distance !== undefined ? 1 : 0), 0) + (lot.otherExtent !== undefined ? 1 : 0);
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
  const sides = read as Side[];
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
  return {
    ...base,
    drawable: true,
    perimeterM,
    misclosure: { dE, dN, linear, ratio: linear < 1e-9 ? null : perimeterM / linear, roundingM },
    closes,
    areaM2,
    areaDiffPct: stated && stated.m2 > 0 ? (Math.abs(areaM2 - stated.m2) / stated.m2) * 100 : null,
    hint: closes === "beyond_rounding" ? blunderHint(sides, { dE, dN }, roundingM) : null,
    shape,
  };
}

/** Every lot of a record, checked: unnamed corners are numbered with the lot's name in front when the record has more than one lot. */
export function checkFigures(record: FiguresRecord): LotCheck[] {
  return record.lots.map((lot, i) => checkLot(lot, record.unit, cornerPrefix(record, i)));
}

const cornerPrefix = (record: FiguresRecord, index: number): string => (record.lots.length > 1 ? `${lotTitle(record.lots[index]!) || `L${index + 1}`}-` : "");

export type FieldBookFromFigures =
  | { ok: true; text: string; drawn: string[]; leftOut: { lot: string; why: string }[]; assumedStart: true }
  | { ok: false; why: string };

/**
 * The chosen lots as a Farbaek field book. The first starts at an assumed point; each later lot starts from a corner an earlier one
 * reached, so two lots only ever sit together where the old plan's own corner names join them. A lot that shares no named corner is
 * left out and said, never placed by guess. Each lot ends with its `lot` line, so the plan draws it by its own name.
 */
export function figuresFieldBook(record: FiguresRecord, pick: readonly number[], said: { plan: string; sources: readonly string[] }): FieldBookFromFigures {
  const checks = checkFigures(record);
  const chosen = [...new Set(pick)].filter((i) => i >= 0 && i < record.lots.length).sort((a, b) => a - b);
  if (chosen.length === 0) return { ok: false, why: "Choose at least one lot to draw." };
  const lines: string[] = [];
  const drawn: string[] = [];
  const leftOut: { lot: string; why: string }[] = [];
  const known = new Set<string>();
  const rings: string[] = [];
  const one = (s: string) => strip(s).replace(/[\r\n]+/g, " ").trim();
  for (const index of chosen) {
    const lot = record.lots[index]!;
    const check = checks[index]!;
    const name = lotTitle(lot) || "1";
    if (!check.drawable || !check.corners.ok) {
      leftOut.push({ lot: name, why: !check.corners.ok ? check.corners.why : check.needsUnit ? "The unit of its distances isn't known yet." : "A side has no bearing or distance Farbaek can read for certain." });
      continue;
    }
    const names = check.corners.names;
    let start = 0;
    if (known.size === 0) {
      lines.push(`start,${names[0]},${ASSUMED_START.n},${ASSUMED_START.e}`);
      known.add(squash(names[0]!));
    } else {
      start = names.findIndex((c) => known.has(squash(c)));
      if (start < 0) {
        leftOut.push({ lot: name, why: "It shares no named corner with a lot drawn before it, so the figures don't say where it sits beside them. Draw it as its own plan." });
        continue;
      }
    }
    lines.push(`# Lot ${name}${lot.extent ? `, extent as printed: ${one(lot.extent)}` : ""}`);
    for (let k = 0; k < names.length; k++) {
      const i = (start + k) % names.length;
      const leg = lot.legs[i]!;
      const d = readDistance(leg.distance)!;
      const u = d.unit ?? record.unit!;
      const metres = u === "metre" ? String(d.value) : String(Number((d.value * UNIT_METRES[u]).toFixed(6)));
      const to = names[(i + 1) % names.length]!;
      if (u !== "metre") lines.push(`# as printed: ${one(leg.distance)}${d.unit ? "" : ` ${UNIT_WORDS[u]}`}`);
      lines.push(`leg,${names[i]},${to},${bearingCell(leg.bearing)},${metres},`);
      known.add(squash(to));
    }
    rings.push(`lot,${cell(lot.label, 40) || "1"},${cell(lot.sup, 6)},${names.join(",")}`);
    drawn.push(name);
  }
  if (drawn.length === 0) return { ok: false, why: leftOut[0]?.why ?? "None of the chosen lots can be drawn from its figures yet." };
  const units = [...new Set(chosen.flatMap((i) => record.lots[i]!.legs.map((g) => readDistance(g.distance)?.unit ?? record.unit)).filter((u): u is FigureUnit => u !== null && u !== "metre"))];
  const head = [
    FIELDBOOK_HEADER,
    `# Copied from an old plan${said.plan ? ` (${one(said.plan)})` : ""}${said.sources.length > 0 ? `, read from ${said.sources.map(one).join(", ")}` : ""}. The figures are the old plan's, not a new survey's.`,
    `# Bearings as the old plan prints them${record.north ? `; it gives its north as: ${one(record.north)}` : "; it doesn't say which north they are from"}.`,
    ...units.map((u) => `# Distances printed in ${UNIT_WORDS[u]} are written here in metres (1 ${u} = ${UNIT_METRES[u]} m).`),
    `# The first corner is an assumed point on local coordinates: these figures give the land's shape, not its place on a grid.`,
  ];
  return { ok: true, text: [...head, ...lines, ...rings].join("\n") + "\n", drawn, leftOut, assumedStart: true };
}

/** The coordinates an old plan lists, as a points file the surveyor can import under the grid they confirm. Record only: nothing draws from it by itself. */
export function coordinatesCsv(record: FiguresRecord): string {
  return ["point,northing,easting", ...record.coordinates.map((c) => `${c.point.replace(/,/g, " ")},${c.northing.replace(/,/g, "")},${c.easting.replace(/,/g, "")}`)].join("\n") + "\n";
}
