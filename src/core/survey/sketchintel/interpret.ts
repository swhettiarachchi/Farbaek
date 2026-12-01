/**
 * The Sketch Intelligence Engine's interpretation (stage 241, ADR 0249): a sketch's drawing joined to the surveyed points, every
 * relationship tested against the coordinates, and each one turned into a proposal with its evidence, or a question with its reason.
 *
 * - Positions come only from the survey: a sketch says which points join and what a line is, never where anything is.
 * - Each proposal waits for the surveyor's confirmation. Its level says how much the evidence supports it: "strong" (every number
 *   matched as written, the line clearly drawn, and the coordinates agree within the tight tolerance) or "check" (anything less).
 * - Tolerances are Farbaek's defaults, said as such, and passed in: `onLine` decides whether a point lies on a straight side or is a
 *   corner, `tight` whether it lies close enough to be strong evidence. Neither is a rule of surveying: a point between the two is
 *   taken as on its side and asked about.
 * - A corner is judged by how far a point lies off the straight line between its neighbours, never by the angle it turns through: two
 *   points a few centimetres apart on a straight wall can turn by more than 10° between them and still lie on it.
 * - What the evidence can't settle (an unmatched number, a line with nothing written along it, a road without its width, a building
 *   without numbered corners) becomes a question for the surveyor; nothing is guessed in its place.
 */
import { fitArc, type ArcRun } from "../arcs";
import { codeOf, lookupCode, type CodeEntry } from "../codes";
import { cornerId, squareReference, type SquareCorner } from "../construct";
import type { DrawingFeature } from "../document";
import { area, distance, orient, pointSegmentDistance, segmentsIntersect, signedArea, type Point } from "../geometry";
import type { SurveyPoint } from "../parcel";
import { roadWidth } from "../roads";
import { sinhalaEntry } from "../sinhala-codes";
import { printable } from "./apply";
import { asThing, buildingEntry, classifyArea, classifyLine, habitSaid, isRoadName, LAYER_OF, namesKind, symbolEntry, type HabitStyle, type LineKind, type SketchHabit } from "./classify";
import type { SketchArea, SketchDrawing, SketchLine, SketchSymbol } from "./drawing";
import { numbersBeside } from "./beside";
import { numberKey } from "./corrected";
import { indexPoints, matchNote, matchPoint, type PointIndex } from "./match";
import { facesOf, within, type Face } from "./faces";
import { misplacedNumbers, photoPlaces, type PlacedNumber } from "./placement";

export interface InterpretOptions {
  /**
   * The numbers read with doubt on each photo (a 16 that may be 91, a number the reads disagreed on): a line through one is never
   * settled by reads agreeing, only by a sure read (stage 295 review).
   */
  doubtfulNumbers?: readonly { file: string; label: string }[];
  /** The surveyor's own sketch habits (stage 298): what a line drawn double, or with x marks, with nothing written along it, is. */
  habits?: readonly SketchHabit[];
  /** A point within this many metres of the straight line between its neighbours lies on that side; further off, it's a corner. Farbaek's default: 0.25 m. */
  onLineM?: number;
  /** Within this many metres, the coordinates are strong evidence for the line. Farbaek's default: 0.10 m. */
  tightM?: number;
  /** The extent stated for the land, m², to compare with the lot's computed area (never to choose an outline by). */
  statedM2?: number | null;
  /** Road widths written in the readings ("15'", "4.5 m"), as written. */
  widths?: readonly string[];
  /** Road names written in the readings, as written: with one, a road between two surveyed sides can be drawn (stage 243). */
  roadNames?: readonly string[];
  /**
   * Numbers Farbaek settled by where they're written (stage 312, ADR 0316), from the sketch record: a line through one says so, asks the
   * surveyor to look, and never joins the lines confirmed together in one press.
   */
  settled?: readonly { file: string; read: string; to: string; how: "unread" | "misread" | "rival" | "corner" | "mark"; reads?: number; along?: readonly string[] }[];
  /**
   * Lines Farbaek carried on to the surveyed point they reach (stage 342, ADR 0344), by the sketch's line, the end, the two numbers and what
   * saw the line drawn there, in words: each is said on its line, which waits for the surveyor.
   */
  carried?: readonly { line: string; end: "start" | "end"; from: string; to: string; seen: string }[];
  /**
   * Lines whose reads count those of a line left out for the other shot of the same post (stage 343, ADR 0345), by the sketch's line and
   * the numbers of the one left out: said on the line, which waits for the surveyor.
   */
  standsFor?: readonly { line: string; leftOut: readonly string[] }[];
  /** The words written along lines where they are on the photo, and the other way a read gave one (stage 314). */
  words?: readonly { text: string; file: string; x: number; y: number; rival?: string; certain?: boolean }[];
  /** Words Farbaek settled by the check's reading the right way up (stage 349): the sketch's lines, the word, and what the reads gave. */
  checkedWords?: readonly { lines: readonly string[]; word: string; was: string }[];
  /** Roads read on the sketch written only as a code of the plan's list that could also be short for a road (stage 311): drawn without a name. */
  roadAsCode?: readonly string[];
  /**
   * Road widths and names read with doubt (stage 245, ADR 0253): never taken, and never a reason to draw a road, but counted, so a
   * conflict with a clear one is still asked about and a width written with doubt isn't said to be missing.
   */
  doubtfulWidths?: readonly string[];
  doubtfulRoadNames?: readonly string[];
  /** The point numbers the reader placed on each photo (stage 247): only to ask about a number written where another point belongs. */
  placed?: readonly PlacedNumber[];
  /**
   * Other writing the reader placed on each photo, as written (stage 254, ADR 0262): only to say which area the sketch's lines close
   * round a label is written in, never a position on the ground.
   */
  labels?: readonly { text: string; file: string; x: number; y: number; rival?: string }[];
  /**
   * Where each gate is written or drawn (stage 254), as the point numbers it's at: one for a word or a symbol at a point, the line's for a
   * gate drawn as a line. A gate in the lot's side opens onto a road or a path.
   */
  gates?: readonly (readonly string[])[];
}

export type Level = "strong" | "check";

interface Base {
  /** What it puts on the plan is called this: from its kind and its surveyed points, never from where the reader listed it (`itemId`). */
  id: string;
  /** The sketch element(s) it comes from: l3, s1, a2. */
  from: string[];
  file: string;
  evidence: string[];
  level: Level;
}

export interface LineProposal extends Base {
  kind: "line";
  feature: LineKind;
  layer: DrawingFeature["layer"];
  code: string;
  label: string;
  points: SurveyPoint[];
  closed: boolean;
  arcs: ArcRun[];
  /** Drawn dashed on the sketch (a roof's edge, a proposed line): drawn dashed on the plan too (stage 254). */
  dashed: boolean;
  /** Its word as the record has it, when Farbaek settled the word another way by how the sketch draws walls (stage 314). */
  readAs?: string;
  /**
   * The reads weren't sure of its word (stage 349, ADR 0351): it has one, but no writing of its own was read clearly as it (each with a
   * doubt, or read two ways), or Farbaek settled it another way. Only then may the check's reading of it the right way up decide it.
   */
  wordUnsure?: true;
  /**
   * The other word a writing along it was read as, when Farbaek kept the reads' word because it's written again along the line (stage
   * 320): the same line already drawn under that word (by the field codes, say) isn't drawn again.
   */
  alsoReadAs?: string;
  /** Drawn on past its first or last point on the sketch, a neighbour's wall carrying on: drawn so on the plan (stage 261). */
  runsOn: "start" | "end" | "both" | null;
  /**
   * Where it runs is in no doubt (stage 294): every number on it matched a surveyed point exactly, its points lie on it, and the reader
   * was sure of the line or at least two separate reads drew it (stage 295). Its kind may still be asked about; that's a question of its own.
   */
  settled?: boolean;
}

export interface LotProposal extends Base {
  kind: "lot";
  label: string;
  corners: SurveyPoint[];
  /** Points the sketch draws on the lot's sides, which aren't corners of it. */
  onSides: SurveyPoint[];
  areaM2: number;
}

export interface SymbolProposal extends Base {
  kind: "symbol";
  code: string;
  meaning: string;
  point: SurveyPoint;
}

export interface BuildingProposal extends Base {
  kind: "building";
  code: string;
  label: string;
  points: SurveyPoint[];
}

/**
 * A road between two surveyed sides (stage 243): named on the sketch, its near side the lot's side facing it and the lines that carry
 * that side on, its far side a line drawn across from it. Every point is a surveyed one; its width is measured, never taken from writing.
 */
export interface RoadProposal extends Base {
  kind: "road";
  name: string;
  /** The near side, along the lot. */
  edgeA: SurveyPoint[];
  /** The far side, across from it, running the same way. */
  edgeB: SurveyPoint[];
  widthM: { min: number; max: number };
}

export type Proposal = LineProposal | LotProposal | SymbolProposal | BuildingProposal | RoadProposal;

export interface Question {
  from: string[];
  file: string;
  text: string;
  evidence: string[];
  /** The item the sketch put on the plan that the question is about (its id, sk-…), when there is one. */
  item?: string;
  /**
   * What answers it: confirming or removing that item, giving the lot its label, or drawing the road with both its edges. Without it,
   * it stays while the drawing says so.
   */
  answeredBy?: "confirm" | "label" | "road";
  /**
   * A correction the surveyor can make in one press (stage 249, ADR 0257): the reading on a photo, its number as the engine reads it,
   * and the one surveyed point the evidence points to. Never applied without that press.
   */
  suggest?: { file: string; reading: string; label: string; to: string };
  /**
   * Every line it bears on, when it's more than the item that answers it (stage 295): two lines that cross where no number is may carry
   * the misread number in either, so neither counts as settled until it's answered.
   */
  lines?: string[];
  /**
   * A join the surveyor can make in one press (stage 303): a short stroke between two numbers on a photo that the read missed, which
   * would close a house round its label, with the outline it would make. Never made without that press.
   */
  join?: { file: string; pairs: JoinPair[]; outline: string[]; areaM2: number };
  /** A habit the surveyor can say on this question's card, answering it and every one like it (stage 330): a plain box is one post. */
  habit?: HabitStyle;
}

/** One stroke to join, between two numbers a read left apart (stage 303), and how far apart they are on the ground. */
export interface JoinPair {
  from: string;
  to: string;
  metres: number;
}

/** The joins in words: "14 to 15", "3 to 2 and 14 to 15". */
export const joinWords = (pairs: readonly { from: string; to: string }[]) => list(pairs.map((p) => `${p.from} to ${p.to}`));

/** The key a join's answer is kept under (stage 303, 304): "join:14|15", "join:3|2+14|15". */
export const joinKey = (pairs: readonly { from: string; to: string }[]) => `join:${pairs.map((p) => `${p.from}|${p.to}`).join("+")}`;

/**
 * A square corner the sketch draws between two surveyed points without a number (stage 262, ADR 0270): put between them in the lines
 * and outlines the sketch adds, as a recipe from surveyed points.
 */
export interface SquareCornerProposal extends SquareCorner {
  /** The two surveyed points it lies between, as the sketch draws it. */
  between: [string, string];
  sketch: string[];
  file: string;
}

export interface SketchInterpretation {
  proposals: Proposal[];
  /** Square corners drawn without a number; absent when the sketch has none. */
  corners?: SquareCornerProposal[];
  questions: Question[];
  /** Every point number written on the drawing, and how it matched. */
  matches: { label: string; pointId: string | null; how: string }[];
}

const m = (v: number) => `${v.toFixed(2)} m`;

type JoinTry = { from: SurveyPoint; to: SurveyPoint; metres: number };
/** The joins tried for a house that doesn't close (stage 303, 304): each on its own, and each loose end's nearest together. */
type JoinTries = { single: (JoinTry & { faces: Face[] })[]; together: { pairs: JoinTry[]; faces: Face[] } | null; facesWith: (strokes: readonly JoinTry[]) => Face[] };

/** The longest stroke a read may have missed between two numbers, on the ground, for Farbaek to offer joining them (stage 303). */
export const JOIN_MAX_M = 1;
/** A word written within this of a line's path on the photo, by the fit, is written along it (photo units). */
const WORD_ALONG = 60;
/** How far past a line's end, where it's drawn on, a word is still along it (photo units). */
const WORD_RUN_ON = 200;
/** Two words along a line farther apart than this are two writings, not one read two ways (the merge's own measure, photo pixels). */
const WORD_SAME_WRITING = 60;
/**
 * How near a number a mark's code is written to be that number's mark (stage 325, photo pixels): the owner's second real job writes EP 21
 * from 3, and 2, the next number, is 58 away.
 */
export const MARK_BESIDE = 60;

/**
 * How many times nearer its number than any other number a mark's code must be written to be that number's mark (stage 329): EP on the
 * second real job is 18 from 3 and 58 from 2. BS there is written over a box between 11, 3 and 2, 23 from 11 and 37 from 3: no number's.
 */
export const MARK_NEARER = 2;

/** What a number settled by its place (stage 312) rests on, for the card of a line through it. */
function placeWords(s: { read: string; to: string; how: "unread" | "misread" | "rival" | "corner" | "mark"; reads?: number }): string {
  const where = `it's written where point ${s.to} is, going by where the other numbers are written`;
  if (s.how === "corner") return `It turns a square corner with no number written at it, drawn where point ${s.to} is, going by where the other numbers are written, so Farbaek takes the corner as ${s.to}.`;
  if (s.how === "mark") return `A mark is drawn with no number written at it where point ${s.to} is, going by where the other numbers are written, so Farbaek takes it as ${s.to}.`;
  if (s.how === "unread") return `The number at ${s.to} couldn't be read on the sketch: ${where}, so Farbaek takes it as ${s.to}.`;
  if (s.how === "rival") return `The reads gave ${s.read} and ${s.to} for one number: ${where}, so Farbaek reads it as ${s.to}.`;
  return `${s.to} was read as ${s.read}${(s.reads ?? 1) > 1 ? ` by ${s.reads} reads` : ""}, but ${where}, far from where ${s.read} is, so Farbaek reads it as ${s.to}.`;
}

const list = (xs: readonly string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const ids = (ps: readonly SurveyPoint[]) => ps.map((p) => p.pointId);
const deg = (r: number) => (r * 180) / Math.PI;

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

/** A ring of ids written one way: from its smallest id, in the direction whose next id is smaller. The same ring, however read, gives one key. */
export function ringKey(ring: readonly string[]): string {
  if (ring.length === 0) return "";
  let k = 0;
  ring.forEach((id, i) => {
    if (id < ring[k]!) k = i;
  });
  const fwd = [...ring.slice(k), ...ring.slice(0, k)];
  const back = [fwd[0]!, ...fwd.slice(1).reverse()];
  return (fwd[1] ?? "") <= (back[1] ?? "") ? fwd.join("|") : back.join("|");
}

/** Two FNV-1a hashes of a text, in base 36: short, stable, and different for different things in practice. */
function fingerprint(s: string): string {
  const fnv = (seed: number) => {
    let h = seed >>> 0;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    return h.toString(36).padStart(7, "0");
  };
  return `${fnv(0x811c9dc5)}${fnv(0x2f6b3a17)}`;
}

/**
 * The id of what a proposal puts on the plan, from what it is: its kind and its surveyed points (a line either way along it, a ring
 * from any start), and a symbol's code. So the same thing read twice has one id, and two different things never share one, whatever
 * order a reader lists them in.
 */
export function itemId(kind: Proposal["kind"], pointIds: readonly string[], extra = ""): string {
  const fwd = pointIds.join("|");
  const back = [...pointIds].reverse().join("|");
  const key = kind === "lot" || kind === "building" ? ringKey(pointIds) : fwd <= back ? fwd : back;
  return `sk-${{ lot: "lot", line: "l", symbol: "s", building: "b", road: "r" }[kind]}-${fingerprint(`${kind}#${key}#${extra}`)}`;
}

/** The points between two corners, by index, going forward (round the end of a ring when `b` comes first). */
const between = (n: number, a: number, b: number) => (b > a ? range(a + 1, b) : [...range(a + 1, n), ...range(0, b)]);

/**
 * Where a run of points (or a ring, when closed) turns, by index. One at a time, the point lying closest to the straight line between
 * its neighbours is taken as on that line, while it lies within `onLine` metres of it; then any point left more than `onLine` off its
 * side is a corner after all. So every point that isn't a corner lies within `onLine` of the straight side it's on. Nothing is moved.
 */
export function cornerIndexes(pts: readonly Point[], closed: boolean, onLine: number): number[] {
  const n = pts.length;
  let kept = range(0, n);
  const min = closed ? 3 : 2;
  while (kept.length > min) {
    let best = -1;
    let bestOff = Infinity;
    for (let j = closed ? 0 : 1; j < (closed ? kept.length : kept.length - 1); j++) {
      const off = pointSegmentDistance(pts[kept[j]!]!, pts[kept[(j - 1 + kept.length) % kept.length]!]!, pts[kept[(j + 1) % kept.length]!]!);
      if (off < bestOff) [best, bestOff] = [j, off];
    }
    if (best < 0 || bestOff > onLine) break;
    kept = kept.filter((_, j) => j !== best);
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (let s = 0; s < (closed ? kept.length : kept.length - 1) && !changed; s++) {
      const [a, b] = [kept[s]!, kept[(s + 1) % kept.length]!];
      const worst = between(n, a, b).reduce(
        (w, i) => {
          const off = pointSegmentDistance(pts[i]!, pts[a]!, pts[b]!);
          return off > w.off ? { i, off } : w;
        },
        { i: -1, off: onLine },
      );
      if (worst.i >= 0) {
        kept = [...kept, worst.i].sort((x, y) => x - y);
        changed = true;
      }
    }
  }
  return kept;
}

/** Each point that isn't a corner, with the side it lies on (by index) and how far off that side's straight line it lies. */
function sideOffsets(pts: readonly SurveyPoint[], kept: readonly number[], closed: boolean): { i: number; a: number; b: number; off: number }[] {
  const out: { i: number; a: number; b: number; off: number }[] = [];
  for (let s = 0; s < (closed ? kept.length : kept.length - 1); s++) {
    const [a, b] = [kept[s]!, kept[(s + 1) % kept.length]!];
    for (const i of between(pts.length, a, b)) out.push({ i, a, b, off: pointSegmentDistance(pts[i]!, pts[a]!, pts[b]!) });
  }
  return out;
}

/**
 * Matches a line's numbers: the points, in order, or the reasons it can't be drawn. A line that ends on the number it starts with is
 * a closed outline written round to its start: the repeat is dropped and the line is closed.
 */
function matchLine(line: SketchLine, index: PointIndex): { points: SurveyPoint[]; notes: string[]; unmatched: string[]; exact: boolean; closes: boolean; corners: [SurveyPoint, SurveyPoint][] } {
  const r = matchPoints(line.points, index);
  const round = r.points.length >= 4 && r.points[0]!.id === r.points.at(-1)!.id;
  const points = round ? r.points.slice(0, -1) : r.points;
  const closes = (line.closes || round) && points.length >= 3;
  // A corner written after the last number of a closed outline lies on its closing leg.
  const corners = closes && r.cornerAtEnd ? [...r.corners, [points.at(-1)!, points[0]!] as [SurveyPoint, SurveyPoint]] : r.corners;
  return { ...r, points, closes, corners };
}

/** The word the reader writes where a line turns a square corner that has no number (stage 262). */
export const isCornerWord = (label: string) => /^corner$/i.test(label.trim());

/**
 * Two surveyed points this close, each where a line ends, are one mark on a sketch, metres (stage 318, ADR 0322): a post shot twice. A
 * sketch can't draw them apart, so the two lines meet there. Only line ends: a wall's two faces, each drawn through, are never joined.
 */
export const ONE_MARK_M = 0.15;

/** A corner settled at a point (stage 318) is on a line when the point's two neighbours there are the numbers the corner lay between. */
const cornerBeside = (beside: readonly string[], along: readonly string[]) => beside.length === 2 && beside.every((n) => along.includes(n));

/** The least angle, degrees, between the two lines leaving one mark for their ends to be joined there (stage 318). */
export const MARK_TURN_DEG = 30;

/** The angle between two directions, degrees. */
const angleBetween = (ux: number, uy: number, vx: number, vy: number) => (Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1)))) * 180) / Math.PI;

function matchPoints(labels: readonly string[], index: PointIndex): { points: SurveyPoint[]; notes: string[]; unmatched: string[]; exact: boolean; corners: [SurveyPoint, SurveyPoint][]; cornerAtEnd: boolean } {
  const points: SurveyPoint[] = [];
  const notes: string[] = [];
  const unmatched: string[] = [];
  // A square corner without a number lies between the points before and after it; at an end, or next to another, it's let go.
  const corners: [SurveyPoint, SurveyPoint][] = [];
  let pending = false;
  let exact = true;
  for (const label of labels) {
    if (isCornerWord(label)) {
      pending = points.length > 0;
      continue;
    }
    const r = matchPoint(label, index);
    if (!r.point) {
      unmatched.push(matchNote(r) ?? label);
      continue;
    }
    if (r.how !== "exact") {
      exact = false;
      notes.push(matchNote(r)!);
    }
    if (points.at(-1)?.id !== r.point.id) {
      if (pending) corners.push([points.at(-1)!, r.point]);
      points.push(r.point);
    }
    pending = false;
  }
  return { points, notes, unmatched, exact, corners, cornerAtEnd: pending };
}

/** Whether a line's legs cross each other, so the plan won't draw it: a closed one's closing leg counts, beside every leg but its neighbours. */
function legsCross(points: readonly SurveyPoint[], closes: boolean): boolean {
  const legs = points.length - 1 + (closes ? 1 : 0);
  const end = (k: number) => points[(k + 1) % points.length]!;
  for (let i = 0; i < legs; i++) for (let j = i + 2; j < legs; j++) if (!(i === 0 && j === legs - 1 && closes) && segmentsIntersect(points[i]!, end(i), points[j]!, end(j))) return true;
  return false;
}

/**
 * How far off a shortcut a corner it runs past may lie, as a share of the shortcut's leg (stage 328): a corner one read of a sketch
 * missed is close beside the straight line it drew instead. On the owner's second real job the north wall's corner at 2 is 2.89 m off
 * the 20.27 m from 11 to 4, 14%. A side closing an outline the other reads left open mostly runs as far from the corners it passes as
 * the outline is wide; a thin outline's long side doesn't, which is why a shortcut is only ever set aside when the lot closes without it.
 */
export const SHORTCUT_BEND = 0.2;

/**
 * The points of a longer line that a shorter one runs straight past (stage 328): every point of the shorter lies on the longer once, in
 * the same order either way along it, and between two of them the longer turns at points the shorter skips, each within SHORTCUT_BEND
 * of the shorter's leg past it. Empty when it doesn't.
 */
export function skippedOn(short: readonly SurveyPoint[], long: readonly SurveyPoint[]): SurveyPoint[] {
  const at = short.map((p) => long.findIndex((q) => q.id === p.id));
  if (at.length < 2 || at.some((k, i) => k < 0 || long.findLastIndex((q) => q.id === short[i]!.id) !== k)) return [];
  const up = at[1]! > at[0]!;
  if (at.some((k, i) => i > 0 && (up ? k <= at[i - 1]! : k >= at[i - 1]!))) return [];
  const skipped: SurveyPoint[] = [];
  // In the shorter line's own order.
  for (let i = 1; i < at.length; i++) {
    const [a, b] = [short[i - 1]!, short[i]!];
    for (let k = at[i - 1]! + (up ? 1 : -1); k !== at[i]!; k += up ? 1 : -1) {
      if (pointSegmentDistance(long[k]!, a, b) > SHORTCUT_BEND * distance(a, b)) return [];
      skipped.push(long[k]!);
    }
  }
  return skipped;
}

/**
 * Two open lines through the same points but their last, either way round (stage 328): the point they share at the far end from the
 * two last points, and those points. Null when they differ anywhere else, or one's last point is on the other.
 */
export function endsApart(pa: readonly SurveyPoint[], pb: readonly SurveyPoint[]): { from: SurveyPoint; a: SurveyPoint; b: SurveyPoint } | null {
  if (pa.length !== pb.length || pa.length < 2) return null;
  for (const a of [pa, [...pa].reverse()])
    for (const b of [pb, [...pb].reverse()]) {
      const n = a.length;
      if (!a.slice(0, -1).every((p, k) => p.id === b[k]!.id)) continue;
      const [ea, eb] = [a[n - 1]!, b[n - 1]!];
      if (ea.id === eb.id || b.some((q) => q.id === ea.id) || a.some((q) => q.id === eb.id)) continue;
      return { from: a[0]!, a: ea, b: eb };
    }
  return null;
}

/** Surveyed points the sketch doesn't write along a straight run, but which lie on it: said, never added. */
function unwrittenOnRun(run: readonly SurveyPoint[], all: readonly SurveyPoint[], onLine: number, taken: ReadonlySet<string>): { p: SurveyPoint; off: number }[] {
  const a = run[0]!;
  const b = run.at(-1)!;
  const len = distance(a, b);
  if (len < 1) return [];
  return all
    .filter((p) => !taken.has(p.id))
    .map((p) => ({ p, off: pointSegmentDistance(p, a, b), t: ((p.e - a.e) * (b.e - a.e) + (p.n - a.n) * (b.n - a.n)) / (len * len) }))
    .filter((x) => x.off <= onLine && x.t > 0.02 && x.t < 0.98)
    .map(({ p, off }) => ({ p, off }));
}

/** Simple cycles in an undirected graph of point ids, at most `cap` of them, each at most `maxLen` long. */
function cycles(edges: ReadonlyMap<string, ReadonlySet<string>>, cap = 400, maxLen = 60, budget = 60_000): string[][] {
  const out: string[][] = [];
  const seen = new Set<string>();
  let steps = 0;
  const nodes = [...edges.keys()].sort();
  for (const start of nodes) {
    const stack: { node: string; path: string[] }[] = [{ node: start, path: [start] }];
    while (stack.length > 0 && out.length < cap && steps++ < budget) {
      const { node, path } = stack.pop()!;
      for (const next of edges.get(node) ?? []) {
        if (next === start && path.length >= 3) {
          // The same ring found from its other end; two rings through the same points in another order are different rings.
          const key = ringKey(path);
          if (!seen.has(key)) {
            seen.add(key);
            out.push(path);
          }
        } else if (!path.includes(next) && next > start && path.length < maxLen) stack.push({ node: next, path: [...path, next] });
      }
    }
  }
  return out;
}

type LineRef = { line: SketchLine; points: SurveyPoint[]; closes: boolean; kind: LineKind; written: boolean; proposal: LineProposal | null };
/** A line that could be a road's far side, with the lot's side facing it (its ends a and b) and how far off it lies. */
type RoadCandidate = { far: LineRef; a: SurveyPoint; b: SurveyPoint; d: number };

/**
 * Whether two legs cross each other through both their insides, more than `clear` metres from all four ends: a shared end, a touch, or
 * a point lying on the other leg isn't a crossing.
 */
export function crossesAway(a: Point, b: Point, c: Point, d: Point, clear = 0.1): boolean {
  const [d1, d2, d3, d4] = [orient(a, b, c), orient(a, b, d), orient(c, d, a), orient(c, d, b)];
  if (!(d1 * d2 < 0 && d3 * d4 < 0)) return false;
  const t = d3 / (d3 - d4);
  const p = { e: a.e + t * (b.e - a.e), n: a.n + t * (b.n - a.n) };
  // No end within `clear` of the crossing, nor of the other leg: a wall built along a boundary, its ends a centimetre either side of
  // it, meets the boundary rather than crossing it.
  return [a, b, c, d].every((q) => distance(p, q) > clear) && pointSegmentDistance(a, c, d) > clear && pointSegmentDistance(b, c, d) > clear && pointSegmentDistance(c, a, b) > clear && pointSegmentDistance(d, a, b) > clear;
}

const heading = (a: Point, b: Point) => Math.atan2(b.e - a.e, b.n - a.n);
/** Whether two headings run alongside each other, either way, within some degrees. */
function alongside(h1: number, h2: number, maxDeg: number): boolean {
  let d = Math.abs(deg(h1 - h2)) % 180;
  if (d > 90) d = 180 - d;
  return d <= maxDeg;
}
const polyOff = (p: Point, poly: readonly Point[]) => Math.min(...poly.slice(1).map((q, i) => pointSegmentDistance(p, poly[i]!, q)));
/** Where a point's foot falls along a line from a to b: below 0 before a, above 1 past b. */
const along = (p: Point, a: Point, b: Point) => ((p.e - a.e) * (b.e - a.e) + (p.n - a.n) * (b.n - a.n)) / (distance(a, b) ** 2 || 1);
/** The nearest point to p on a polyline. */
function foot(p: Point, poly: readonly Point[]): Point {
  let best: { d: number; f: Point } | null = null;
  for (let i = 0; i + 1 < poly.length; i++) {
    const [a, b] = [poly[i]!, poly[i + 1]!];
    const t = Math.max(0, Math.min(1, along(p, a, b)));
    const f = { e: a.e + t * (b.e - a.e), n: a.n + t * (b.n - a.n) };
    const d = distance(p, f);
    if (!best || d < best.d) best = { d, f };
  }
  return best?.f ?? p;
}
/** Whether a segment crosses one of a ring's sides, leaving out the sides it starts from. */
const crossesLot = (ring: readonly Point[], p: Point, q: Point, skip: readonly number[]) =>
  ring.some((a, i) => !skip.includes(i) && segmentsIntersect(p, q, a, ring[(i + 1) % ring.length]!));

/** A ring's numbers written round to the first again ("1, 2, 3, 4, 1"): the repeat dropped. */
const roundOff = (labels: readonly string[]) => (labels.length >= 4 && labels[0] === labels.at(-1) ? labels.slice(0, -1) : [...labels]);

/** Whether a point lies inside a ring (crossing count). */
function inside(p: Point, ring: readonly Point[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i]!, ring[j]!];
    if (a.n > p.n !== b.n > p.n && p.e < ((b.e - a.e) * (p.n - a.n)) / (b.n - a.n) + a.e) hit = !hit;
  }
  return hit;
}

const simple = (ring: readonly Point[]) => {
  for (let i = 0; i < ring.length; i++)
    for (let j = i + 1; j < ring.length; j++) {
      if (j === i + 1 || (i === 0 && j === ring.length - 1)) continue;
      if (segmentsIntersect(ring[i]!, ring[(i + 1) % ring.length]!, ring[j]!, ring[(j + 1) % ring.length]!)) return false;
    }
  return true;
};

/** Narrow parts of an outline: two of its sides nearly parallel, overlapping, and close together. Said as a strip and its width. */
function strips(ring: readonly SurveyPoint[], maxWidth = 3): string[] {
  const out: string[] = [];
  const n = ring.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b, c, d] = [ring[i]!, ring[(i + 1) % n]!, ring[j]!, ring[(j + 1) % n]!];
      const h1 = Math.atan2(b.e - a.e, b.n - a.n);
      const h2 = Math.atan2(d.e - c.e, d.n - c.n);
      let diff = Math.abs(deg(h1 - h2)) % 180;
      if (diff > 90) diff = 180 - diff;
      if (diff > 5) continue;
      const w = Math.min(pointSegmentDistance(c, a, b), pointSegmentDistance(d, a, b), pointSegmentDistance(a, c, d), pointSegmentDistance(b, c, d));
      if (w < 0.3 || w > maxWidth) continue;
      if (Math.min(distance(a, b), distance(c, d)) < 1) continue;
      out.push(`The lot narrows to a strip ${m(w)} wide between its sides ${a.pointId} to ${b.pointId} and ${c.pointId} to ${d.pointId}.`);
    }
  return out;
}

/** An area in whole perches (25.29285264 m² each), when it's one to within 0.005 P, or null. Deeds' extents usually are; computed ones rarely. */
export function roundPerches(m2: number): number | null {
  const p = m2 / 25.29285264;
  return p >= 1 && Math.abs(p - Math.round(p)) < 0.005 ? Math.round(p) : null;
}

/**
 * A written width ("15'", "15 ft", "4.5 m") in metres, or null: feet are converted by the international foot. The unit must end the
 * word, so a number in a road's name ("Lane 5 Mawatha", "3 Mile Post Road") is never taken for a width.
 */
export function writtenWidth(text: string): number | null {
  const si = /(\d+(?:\.\d+)?)\s*(අඩි|මීටර්?)|(අඩි|මීටර්?)\s*(\d+(?:\.\d+)?)/.exec(text);
  if (si) {
    const v = Number(si[1] ?? si[4]);
    if (!Number.isFinite(v) || v <= 0 || v > 60) return null;
    return (si[2] ?? si[3])!.startsWith("අඩි") ? v * 0.3048 : v;
  }
  const mm = /(\d+(?:\.\d+)?)\s*(m|mtrs?|metres?|meters?|ft|feet|'|′)(?![a-z])/i.exec(text);
  if (!mm) return null;
  const v = Number(mm[1]);
  if (!Number.isFinite(v) || v <= 0 || v > 60) return null;
  return /^(ft|feet|'|′)$/i.test(mm[2]!) ? v * 0.3048 : v;
}

export function interpretSketch(given: SketchDrawing, points: readonly SurveyPoint[], codes: readonly CodeEntry[], options: InterpretOptions = {}): SketchInterpretation {
  // An area's corners are numbers: a corner word written among them is left out (stage 262), never taken for a point.
  const drawing: SketchDrawing = given.areas.some((a) => a.around.some(isCornerWord)) ? { ...given, areas: given.areas.map((a) => ({ ...a, around: a.around.filter((p) => !isCornerWord(p)) })) } : given;
  const onLine = options.onLineM ?? 0.25;
  const tight = options.tightM ?? 0.1;
  // Numbers read with doubt, by photo: reads agreeing never settle a line through one (stage 295 review).
  const doubtedNumbers = new Set((options.doubtfulNumbers ?? []).map((d) => `${d.file}|${d.label}`));
  const index = indexPoints(points);
  const proposals: Proposal[] = [];
  const questions: Question[] = [];
  const matches: SketchInterpretation["matches"] = [];
  const ask = (from: string[], file: string, text: string, evidence: string[] = [], about?: Pick<Question, "item" | "answeredBy" | "suggest" | "lines" | "join" | "habit">) => questions.push({ from, file, text, evidence, ...about });

  for (const label of new Set([...drawing.lines.flatMap((l) => l.points).filter((p) => !isCornerWord(p)), ...drawing.symbols.map((s) => s.at).filter(Boolean), ...drawing.areas.flatMap((a) => a.around)])) {
    const r = matchPoint(label, index);
    matches.push({ label, pointId: r.point?.pointId ?? null, how: r.how });
  }

  // ---- Lines: matched, classified, tested against the coordinates.
  const lines: LineRef[] = [];
  // Lines drawn straight past a number written twice (stage 308): what the lot's card says when it's built from one.
  const straightened = new Map<string, string>();
  // Lines the sketch draws that couldn't be drawn (a number not surveyed, one point twice, crossing itself), with the points they did match.
  const dropped: { line: SketchLine; ids: Set<string> }[] = [];
  // Square corners drawn without a number (stage 262), from the lines that match.
  const squares: { a: SurveyPoint; b: SurveyPoint; line: SketchLine }[] = [];
  // A line's word read two ways (stage 314, ADR 0318), settled by how this sketch draws walls: placed on the photo by the fit.
  const fits = new Map<string, ReturnType<typeof photoPlaces>>();
  const placeOn = (file: string) => {
    if (!fits.has(file)) fits.set(file, photoPlaces(options.placed ?? [], points, file));
    return fits.get(file) ?? null;
  };
  type XY = { x: number; y: number };
  // Each line's path on the photo, carried on past an end it's drawn on past, and round its closing leg.
  const paths = new Map<SketchLine, XY[]>();
  for (const l of drawing.lines) {
    const place = placeOn(l.file);
    const m = place ? matchLine(l, index) : null;
    if (!place || !m || m.points.length < 2) continue;
    const path = m.points.map(place);
    const carry = (to: XY, from: XY) => {
      const d = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      return { x: to.x + ((to.x - from.x) / d) * WORD_RUN_ON, y: to.y + ((to.y - from.y) / d) * WORD_RUN_ON };
    };
    if (m.closes) path.push(path[0]!);
    else {
      if (l.runsOn === "start" || l.runsOn === "both") path.unshift(carry(path[0]!, path[1]!));
      if (l.runsOn === "end" || l.runsOn === "both") path.push(carry(path.at(-1)!, path.at(-2)!));
    }
    paths.set(l, path);
  }
  const off = (w: XY, path: readonly XY[]) => Math.min(...path.slice(1).map((q, k) => pointSegmentDistance({ e: w.x, n: w.y }, { e: path[k]!.x, n: path[k]!.y }, { e: q.x, n: q.y })));
  const onPhoto = (l: SketchLine) => (options.words ?? []).filter((w) => w.file === l.file);
  /** Words written along a line: within reach of its path. */
  const near = (l: SketchLine) => {
    const path = paths.get(l);
    return path ? onPhoto(l).filter((w) => off(w, path) <= WORD_ALONG) : [];
  };
  /** Words that are this line's own: along it, and nearer it than any other line on the photo (a neighbour's word at a shared corner isn't). */
  const own = (l: SketchLine) =>
    near(l).filter((w) => {
      const mine = off(w, paths.get(l)!);
      return drawing.lines.every((o) => o === l || o.file !== l.file || !paths.has(o) || off(w, paths.get(o)!) >= mine);
    });
  const isWall = (word: string) => classifyLine(word, "single", codes).kind === "wall";
  const clear = (w: { rival?: string; certain?: boolean }) => !w.rival && w.certain !== false;
  const sameWord = (a: string, b: string) => a.trim().normalize("NFC").toLowerCase() === b.trim().normalize("NFC").toLowerCase();
  // A wall's word written clearly (read the same by every read, with no doubt) along a double line of that word: this sketch draws walls
  // double. Unless a single line of a wall's word has one written clearly along it too, away from every double one (its other stroke).
  const wallsDouble = new Map<string, SketchLine>();
  const wallsSingle = new Set<string>();
  for (const l of drawing.lines) {
    const word = l.label.trim();
    if (!word || !isWall(word)) continue;
    const clearWall = near(l).filter((w) => clear(w) && sameWord(w.text, word));
    if (l.style === "double" && clearWall.length > 0 && !wallsDouble.has(l.file)) wallsDouble.set(l.file, l);
    const doubles = drawing.lines.filter((o) => o.style === "double" && o.file === l.file && sameWord(o.label, word) && paths.has(o));
    if (l.style === "single" && clearWall.some((w) => doubles.every((o) => off(w, paths.get(o)!) > WORD_ALONG))) wallsSingle.add(l.file);
  }
  const wordByStyle = (line: SketchLine): { label: string; read: string; why: string; kept?: string } | null => {
    const shown = wallsDouble.get(line.file);
    const label = line.label.trim();
    if (!shown || wallsSingle.has(line.file) || shown === line || !label || (line.style !== "single" && line.style !== "double")) return null;
    const mine = own(line);
    // Its word written clearly along it: as read.
    if (mine.some((w) => clear(w) && sameWord(w.text, label))) return null;
    const pair = mine.find((w) => w.rival && (sameWord(w.text, label) || sameWord(w.rival, label)));
    if (!pair) return null;
    const [a, b] = [pair.text, pair.rival!];
    // Exactly one of the two is a wall, and the other a word Farbaek knows.
    if (isWall(a) === isWall(b)) return null;
    const [wall, other] = isWall(a) ? [a, b] : [b, a];
    if (classifyLine(other, "single", codes).kind === "line") return null;
    const word = line.style === "double" ? wall : other;
    if (sameWord(word, label)) return null;
    // The reads' word written along it again at another place, by a writing no read gave another way (stage 320, ADR 0324): two writings,
    // not one misread, and the second says what the reads did. The line keeps their word, and says both. Away from every writing read two
    // ways (so never one of them itself), and this line's alone: a word as near a neighbour's line at a shared corner isn't.
    const path = paths.get(line)!;
    const readTwice = mine.filter((w) => w.rival);
    const again = mine.find(
      (w) =>
        sameWord(w.text, label) &&
        readTwice.every((r) => Math.hypot(w.x - r.x, w.y - r.y) > WORD_SAME_WRITING) &&
        drawing.lines.every((o) => o === line || o.file !== line.file || !paths.has(o) || off(w, paths.get(o)!) > off(w, path)),
    );
    if (again) return { label, read: label, kept: sameWord(a, label) ? b : a, why: `The word along it was read as both ${a} and ${b} at one place, and ${label} is written along it again at another, so it's drawn as ${label}, as the reads gave it. Check which it is on the sketch.` };
    const along = list(shown.points.filter((p) => !isCornerWord(p) && !/^\?+$/.test(p.trim())));
    return { label: word, read: label, why: `The word along it was read as both ${a} and ${b}. This sketch draws its walls double (${along}, with ${shown.label.trim()} written clearly along it), and this line is drawn ${line.style}, so it's read as ${word}.` };
  };
  /**
   * A word the reads weren't sure of, settled by the independent check's reading of it the right way up, on a close-up turned along its
   * line (stage 349, ADR 0351): Farbaek's record of it (`check-words.ts`) says which lines and what word. Before the style rules, as the
   * nearer look. Said, and the line waits for the surveyor's look.
   */
  const checkedWord = (line: SketchLine): { label: string; read: string; why: string; kept?: string } | null => {
    const c = (options.checkedWords ?? []).find((x) => x.lines.includes(line.id));
    const label = line.label.trim();
    if (!c || !label || sameWord(c.word, label)) return null;
    return { label: c.word, read: label, why: `An independent check of the sketch read ${c.word} along it the right way up, on a close-up turned along the line, where the reads gave ${c.was} without being sure of it, so it's drawn as ${c.word}. Check it on the sketch.` };
  };
  /**
   * A wall's word and a fence's word both written along one side, at two places (stage 325, ADR 0328): two writings, neither one read two
   * ways. The side is drawn as the wall, the boundary where both are written, and the line waits for the surveyor's look. On the owner's
   * second real job, WF is written along the south side's middle and MW near its end, beside a short double stroke: the reads gave the
   * side WF on some reads and MW on others, and the printed plan has MW. Only a line of its own words: a neighbour's at a shared corner
   * isn't counted. In a fixed order, so the reads' order never decides.
   */
  const wallAndFence = (line: SketchLine): { label: string; read: string; why: string; kept?: string } | null => {
    const label = line.label.trim();
    // Only a line at least two reads drew: one read's stroke across the land (a misread line) picks up the words of the sides it passes.
    if (!label || (line.style !== "single" && line.style !== "double") || !paths.has(line) || (line.reads ?? 1) < 2) return null;
    const kindOf = (w: string) => classifyLine(w, "single", codes).kind;
    const order = (a: { text: string; x: number; y: number }, b: typeof a) => a.text.localeCompare(b.text) || a.x - b.x || a.y - b.y;
    // One writing read as a wall by one read and as a fence by another is contested, whether or not the merge marked it: it says neither.
    const all = own(line);
    const contested = (w: (typeof all)[number]) => Boolean(w.rival) || all.some((o) => o !== w && kindOf(o.text) !== kindOf(w.text) && Math.hypot(o.x - w.x, o.y - w.y) <= WORD_SAME_WRITING);
    const mine = all.filter((w) => !contested(w));
    const walls = mine.filter((w) => kindOf(w.text) === "wall").sort(order);
    const fences = mine.filter((w) => kindOf(w.text) === "fence").sort(order);
    // Along one side: both nearest the same leg between two numbers (a stroke carried on past an end is its end leg's), so a line through a
    // corner with a fence's word on one leg and a wall's on the next isn't one side carrying two.
    const path = paths.get(line)!;
    const first = line.runsOn === "start" || line.runsOn === "both" ? 1 : 0;
    const last = Math.max(first, path.length - 2 - (line.runsOn === "end" || line.runsOn === "both" ? 1 : 0));
    const legOf = (w: { x: number; y: number }) => {
      let best = 0;
      for (let k = 1; k + 1 < path.length; k++) if (off(w, [path[k]!, path[k + 1]!]) < off(w, [path[best]!, path[best + 1]!])) best = k;
      return Math.min(Math.max(best, first), last);
    };
    const pair = walls.flatMap((a) => fences.map((b) => ({ a, b }))).find(({ a, b }) => Math.hypot(a.x - b.x, a.y - b.y) > WORD_SAME_WRITING && legOf(a) === legOf(b));
    if (!pair) return null;
    const [wall, fence] = [pair.a.text.trim(), pair.b.text.trim()];
    if (kindOf(label) === "wall") return { label, read: label, kept: fence, why: `${fence} is written along it too, at another place than ${wall}: two words along one side. It's drawn as the wall, ${label}, as the reads gave it. Check which it is on the sketch.` };
    if (kindOf(label) !== "fence") return null;
    return { label: wall, read: label, why: `${wall} is written along it as well as ${fence}, at another place: two words along one side. It's drawn as the wall, ${wall}. Check which it is on the sketch.` };
  };
  // A line whose corner Farbaek settled at a surveyed point by where it's drawn (stage 318, ADR 0322), and whose every leg other lines
  // draw: a double wall's second stroke, turning off a fence's end beside the wall's corner. Drawn once, by those lines, and said on them.
  // Only lines that will be drawn count: every number matched, not dashed, not a road.
  const legKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  /** The corner Farbaek settled on this very line: at its point, with both the numbers the corner lay between beside it. */
  const settledCorner = (l: SketchLine) =>
    (options.settled ?? []).find((s) => s.how === "corner" && s.file === l.file && l.points.some((p, j) => numberKey(p) === numberKey(s.to) && cornerBeside(numbersBeside(l.points, j, l.closes), s.along ?? []))) ?? null;
  /**
   * Each leg the sketch's drawn lines run, with the lines that run it; never a line that may be a second stroke itself, nor one that won't
   * be drawn (a number that isn't surveyed, or crossing itself, as below), and never across a corner with no number: a line through one
   * runs round it, not straight between its numbers (stage 321 review).
   */
  const drawnLegs = new Map<string, Set<string>>();
  for (const l of drawing.lines) {
    if (l.style === "dashed" || classifyLine(l.label, l.style, codes, options.habits ?? []).kind === "road" || settledCorner(l)) continue;
    const mt = matchLine(l, index);
    if (mt.unmatched.length > 0 || mt.points.length < 2 || legsCross(mt.points, mt.closes)) continue;
    const ps = l.points.map((p) => (isCornerWord(p) ? null : matchPoint(p, index).point));
    for (let k = 1; k < ps.length; k++) {
      const [p, q] = [ps[k - 1], ps[k]];
      if (p && q && p.id !== q.id) drawnLegs.set(legKey(p.id, q.id), (drawnLegs.get(legKey(p.id, q.id)) ?? new Set<string>()).add(l.id));
    }
  }
  const retraced: { legs: Set<string>; note: string }[] = [];
  const worded = new Set(drawing.lines.filter((l) => l.label.trim()).map((l) => l.id));
  /**
   * A line with no word along it, that only runs where lines with a word already run (stage 321, ADR 0325): a stroke the sketch drew
   * twice, such as the short hook at a fence's end beside a wall's corner. Drawn once, by those lines, and said on them. Never a dashed
   * line (a roof's edge, a proposed line, which the plan draws dashed), never a closed one, and never one with a number or a corner
   * that isn't a surveyed point (it matches no point).
   */
  const wordless = (l: SketchLine): { legs: Set<string>; note: string } | null => {
    // A plain stroke that nothing says what it is: a double, crossed or curved line, or one the surveyor's habits name, says something.
    if (l.label.trim() || l.closes || l.style !== "single" || classifyLine(l.label, l.style, codes, options.habits ?? []).kind !== "line") return null;
    const ps = l.points.map((p) => matchPoint(p, index).point);
    if (ps.length < 2 || ps.some((p) => !p)) return null;
    const legs = new Set<string>();
    for (let k = 1; k < ps.length; k++) {
      const key = legKey(ps[k - 1]!.id, ps[k]!.id);
      if (ps[k - 1]!.id === ps[k]!.id || ![...(drawnLegs.get(key) ?? [])].some((id) => id !== l.id && worded.has(id))) return null;
      legs.add(key);
    }
    return { legs, note: `A second stroke with no word along it is drawn along it (${list(l.points)}): it runs where the sketch's other lines already are, so it's drawn once.` };
  };
  const retrace = (l: SketchLine): { legs: Set<string>; note: string } | null => {
    const corner = settledCorner(l);
    if (!corner) return wordless(l);
    if (l.closes) return null;
    const ps = l.points.map((p) => matchPoint(p, index).point);
    if (ps.length < 3 || ps.some((p) => !p)) return null;
    const legs = new Set<string>();
    for (let k = 1; k < ps.length; k++) {
      const key = legKey(ps[k - 1]!.id, ps[k]!.id);
      // Every leg drawn by another line too.
      if (![...(drawnLegs.get(key) ?? [])].some((id) => id !== l.id)) return null;
      legs.add(key);
    }
    return { legs, note: `A second stroke is drawn along it (${list(l.points)}, turning a corner with no number where point ${corner.to} is): it runs where the sketch's other lines already are, so it's drawn once.` };
  };
  // ---- One line the reads drew two ways (stage 328, ADR 0331). Only reads that were merged say how many drew each line.
  /** Its word as it will be drawn: the word Farbaek settled for it, else as read. Worked out once per line. */
  const words = new Map<SketchLine, string>();
  const wordOf = (l: SketchLine) => {
    let word = words.get(l);
    if (word === undefined) {
      const w = checkedWord(l) ?? wordByStyle(l) ?? wallAndFence(l);
      word = (w && !w.kept ? w.label : l.label).trim().toLowerCase();
      words.set(l, word);
    }
    return word;
  };
  /** The surveyed points of a line that will be drawn as it's read: open, every number surveyed, no corner without a number, not dashed or a road. */
  const runOf = new Map<SketchLine, SurveyPoint[]>();
  for (const l of drawing.lines) {
    if (l.closes || l.style === "dashed" || l.points.some(isCornerWord) || classifyLine(l.label, l.style, codes, options.habits ?? []).kind === "road" || retrace(l)) continue;
    const mt = matchLine(l, index);
    if (mt.unmatched.length === 0 && !mt.closes && mt.points.length >= 2 && !legsCross(mt.points, false)) runOf.set(l, mt.points);
  }
  /**
   * Lines that are the reads' other way of drawing a line, by id: the line they're read as, and what's said on it. Drawn as read until the
   * lot is found; set aside then, only if it closes without them. A side one read drew to close the land stays.
   */
  const misread = new Set<SketchLine>();
  const aside = new Map<string, { kept: string; note: string }>();
  const twoWays = (kept: SketchLine, gone: SketchLine, note: string) => {
    misread.add(gone);
    aside.set(gone.id, { kept: kept.id, note });
  };
  const alike = (a: SketchLine, b: SketchLine) => a !== b && a.file === b.file && a.style === b.style && wordOf(a) !== "" && wordOf(a) === wordOf(b);
  /** Its word as it will be drawn, to say, with a space after it; nothing when it has none. */
  const said = (l: SketchLine) => {
    const w = checkedWord(l) ?? wordByStyle(l) ?? wallAndFence(l);
    const word = (w && !w.kept ? w.label : l.label).trim();
    return word ? `${word} ` : "";
  };
  // A shortcut: a line only one read drew, whose numbers all lie on a line of its word and stroke that more reads drew, in the same order,
  // and which runs straight past a number that line turns at, close beside it (SHORTCUT_BEND). On the owner's second real job one read
  // drew the north wall MW from 11 straight to 4, while two drew it 11, 2, 4: the one read missed the corner at 2, 1.7 m off its 24 m.
  // A side that closes an outline the others leave open runs far from the numbers it passes, and stays as read.
  for (const l of drawing.lines) {
    const ps = runOf.get(l);
    if (!ps || l.reads !== 1) continue;
    const by = drawing.lines.find((o) => {
      const os = runOf.get(o);
      return os && (o.reads ?? 0) >= 2 && alike(l, o) && skippedOn(ps, os).length === 1;
    });
    if (!by) continue;
    const past = list(ids(skippedOn(ps, runOf.get(by)!)));
    const mid = ps.length > 2 ? ` through ${list(ids(ps.slice(1, -1)))}` : "";
    twoWays(by, l, `One read of the sketch drew ${said(l)}from ${ps[0]!.pointId}${mid} to ${ps.at(-1)!.pointId}, straight past ${past}. The reads that drew this line run it through ${past}, so that read is this line with ${past} missed: it isn't drawn, and the lot isn't taken from it. Check it on the sketch.`);
  }
  // One stroke read to two ends: two lines only one read drew each, of one word and stroke, through the same numbers but their last, and
  // their last numbers are one mark apart (ONE_MARK_M). On the owner's second real job one read ended the east fence WF at 6 and another
  // at 5, 0.12 m apart. The line ends at the number no other line on the sketch reaches (6 is the south wall's end, so 5). Only lines
  // nothing here sets aside count as reaching, so the reads' order never decides. When that doesn't settle it, or a line could end three
  // ways, every line is drawn and it's asked.
  const pairs: { a: SketchLine; b: SketchLine; ends: { from: SurveyPoint; a: SurveyPoint; b: SurveyPoint }; d: number }[] = [];
  for (let i = 0; i < drawing.lines.length; i++)
    for (let j = i + 1; j < drawing.lines.length; j++) {
      const [a, b] = [drawing.lines[i]!, drawing.lines[j]!];
      const [pa, pb] = [runOf.get(a), runOf.get(b)];
      if (!pa || !pb || a.reads !== 1 || b.reads !== 1 || misread.has(a) || misread.has(b) || !alike(a, b)) continue;
      const ends = endsApart(pa, pb);
      if (ends && distance(ends.a, ends.b) <= ONE_MARK_M) pairs.push({ a, b, ends, d: distance(ends.a, ends.b) });
    }
  const inPairs = (l: SketchLine) => pairs.filter((p) => p.a === l || p.b === l).length;
  /** Every surveyed point each line on the sketch reaches, whatever kind it is: a shot is taken for a line. */
  const reaching = drawing.lines
    .filter((o) => !misread.has(o) && inPairs(o) === 0)
    .map((o) => ({ o, ps: o.points.filter((x) => !isCornerWord(x)).flatMap((x) => matchPoint(x, index).point ?? []) }));
  const reachedBy = (p: SurveyPoint) => reaching.find((r) => r.ps.some((q) => q.id === p.id)) ?? null;
  for (const { a, b, ends, d } of pairs) {
    const [byA, byB] = [reachedBy(ends.a), reachedBy(ends.b)];
    const from = ends.from.pointId;
    if (inPairs(a) === 1 && inPairs(b) === 1 && Boolean(byA) !== Boolean(byB)) {
      const [kept, gone, end, other, at] = byA ? [b, a, ends.b, ends.a, byA] : [a, b, ends.a, ends.b, byB!];
      twoWays(kept, gone, `One read of the sketch drew ${said(kept)}from ${from} to ${end.pointId}, and another to ${other.pointId}: ${m(d)} apart, one mark on the sketch, so one line read to two ends. It's drawn to ${end.pointId}, as ${other.pointId} is on the line through ${list(ids(at.ps))} already. Check it on the sketch.`);
    } else
      ask([a.id, b.id], a.file, `One read of the sketch drew ${said(a)}from ${from} to ${ends.a.pointId}, and another to ${ends.b.pointId}: ${m(d)} apart, one mark on the sketch, so one line read to two ends. Which number it ends at isn't settled by the sketch, so both are drawn.`, [
        "Check the sketch, and correct the line on the Lots step.",
      ]);
  }
  // A second stroke drawn once (stage 318, 321) along a leg only lines that may be set aside run: they stay drawn, carrying it.
  for (const r of drawing.lines) {
    const t = retrace(r);
    if (!t) continue;
    for (const key of t.legs) {
      const users = [...(drawnLegs.get(key) ?? [])].filter((id) => id !== r.id);
      if (users.length > 0 && users.every((id) => aside.has(id))) for (const id of users) aside.delete(id);
    }
  }
  for (const given of drawing.lines) {
    const twice = retrace(given);
    if (twice) {
      retraced.push(twice);
      continue;
    }
    const settledWord = checkedWord(given) ?? wordByStyle(given) ?? wallAndFence(given);
    // The reads weren't sure of its word (stage 349): settled another way (not kept as read), or its own writing was read with a doubt or
    // two ways and never clearly as it (review of stage 349: a line with no writing of its own read isn't one the reads doubted).
    const word = given.label.trim();
    const ownWords = own(given);
    const wordUnsure = Boolean(word) && ((settledWord !== null && !settledWord.kept) || (ownWords.some((w) => !clear(w)) && !ownWords.some((w) => clear(w) && sameWord(w.text, word))));
    const line = settledWord && !settledWord.kept ? { ...given, label: settledWord.label } : given;
    const mt = matchLine(line, index);
    if (mt.unmatched.length === 0) for (const [a, b] of mt.corners) if (a.id !== b.id) squares.push({ a, b, line });
    const cls = classifyLine(line.label, line.style, codes, options.habits ?? []);
    const named = line.label ? `the line ${list(line.points)} ("${line.label}")` : `the line ${list(line.points)}`;
    if (mt.unmatched.length > 0) {
      ask([line.id], line.file, `${named[0]!.toUpperCase()}${named.slice(1)} wasn't drawn: ${list(mt.unmatched)}.`, ["Check the number on the sketch, or import the file that has the point."]);
      dropped.push({ line, ids: new Set(mt.points.map((p) => p.id)) });
      continue;
    }
    if (mt.points.length < 2) {
      ask([line.id], line.file, `${named[0]!.toUpperCase()}${named.slice(1)} joins a surveyed point to itself, so it wasn't drawn.`, ["Check its numbers on the sketch."]);
      dropped.push({ line, ids: new Set(mt.points.map((p) => p.id)) });
      continue;
    }
    const id = itemId("line", mt.points.map((p) => p.id));
    const evidence: string[] = [`Drawn on ${line.file} through ${list(ids(mt.points))}${given.label ? `, with "${given.label}" written along it` : ""}${line.style !== "single" ? ` (${line.style})` : ""}.`];
    evidence.push(`Read as a ${cls.kind === "line" ? "line of unknown kind" : cls.kind === "building" ? "building's wall" : cls.kind}: ${cls.why}.`);
    evidence.push(...mt.notes);
    // The surveyor's habit says what it is as surely as writing would (stage 298).
    let level: Level = mt.exact && line.certain && (cls.fromWriting || cls.fromHabit) ? "strong" : "check";
    // Nothing about where it runs is in doubt (stage 294): every number matched exactly, its points lie on it, and the reader was sure of
    // it or at least two separate reads of the sketch drew it through the same numbers (stage 295: on a hand sketch the reader is rarely
    // sure of any one line, and two reads agreeing is what the lot is built from).
    let settled = mt.exact && (line.certain || ((line.reads ?? 1) >= 2 && !line.points.some((label) => doubtedNumbers.has(`${line.file}|${label}`))));
    // Numbers on it Farbaek settled by where they're written (stage 312): said, and the line waits for the surveyor's look.
    // Only where it was settled: on this line between the numbers beside it there. A number settled in a reading alone is said by the reading.
    // A corner settled at a point is said only on the line it was settled on: both its neighbours beside it (stage 318).
    const byPlace = (options.settled ?? []).filter((s) => s.file === line.file && (s.along ?? []).length > 0 && line.points.some((p, j) => numberKey(p) === numberKey(s.to) && (s.how === "corner" ? cornerBeside(numbersBeside(line.points, j, line.closes), s.along!) : numbersBeside(line.points, j, line.closes).some((n) => s.along!.includes(n)))));
    for (const s of byPlace) evidence.push(placeWords(s));
    if (byPlace.length > 0) {
      level = "check";
      settled = false;
    }
    // Carried on to the surveyed point it reaches (stage 342): said with what it rests on, and the line waits for the surveyor's look.
    const carriedOn = (options.carried ?? []).filter((c) => c.line === given.id);
    for (const c of carriedOn) {
      const [to, from, before] = c.end === "end" ? [mt.points.at(-1), mt.points.at(-2), mt.points.at(-3)] : [mt.points[0], mt.points[1], mt.points[2]];
      // How far the point lies off the line's last stroke carried straight on.
      const off = to && from && before && distance(before, from) > 0 ? Math.abs(((from.e - before.e) * (to.n - from.n) - (from.n - before.n) * (to.e - from.e)) / distance(before, from)) : null;
      evidence.push(`Carried on from ${c.from} to ${c.to} by Farbaek: the sketch draws the line running on past ${c.from}${off !== null && before ? `, ${c.to} is the next surveyed point straight on (within ${m(off)} of the line from ${before.pointId} through ${c.from}, carried on)` : ""}, and ${c.seen}.`);
    }
    if (carriedOn.length > 0) {
      level = "check";
      settled = false;
    }
    // Counting the reads of a line left out for the other shot of the same post (stage 343): said, and the line waits for the surveyor's look.
    const standing = (options.standsFor ?? []).filter((s) => s.line === given.id);
    for (const s of standing) evidence.push(`The reads that drew the line through ${list(s.leftOut)} count for this one: an independent check of the sketch finds this one drawn instead, ending at the other shot of the same post, so that one was left out.`);
    if (standing.length > 0) {
      level = "check";
      settled = false;
    }
    // Its word settled by how the sketch draws walls (stage 314): said, and the line waits for the surveyor's look.
    if (settledWord) {
      evidence.push(settledWord.why);
      level = "check";
      settled = false;
    }
    const arcs: ArcRun[] = [];
    let blocked = false;
    if (line.style === "curved" && mt.points.length >= 3) {
      const fit = fitArc(mt.points);
      if (fit.ok) {
        arcs.push({ from: 0, to: mt.points.length - 1 });
        evidence.push(`Drawn curved: the points lie on a circle of radius ${m(fit.circle.r)}.`);
      } else evidence.push(`Drawn curved, but ${fit.problem}: drawn as straight segments.`);
    } else {
      const kept = cornerIndexes(mt.points, false, onLine);
      const sides = sideOffsets(mt.points, kept, false);
      for (let s = 0; s + 1 < kept.length; s++) {
        const run = mt.points.slice(kept[s]!, kept[s + 1]! + 1);
        if (run.length < 3) continue;
        const worst = sides.filter((x) => x.a === kept[s]).reduce((w, o) => (o.off > w.off ? o : w));
        const said = `${list(ids(run.slice(1, -1)))} lie${run.length === 3 ? "s" : ""} within ${m(worst.off)} of the straight line from ${run[0]!.pointId} to ${run.at(-1)!.pointId}`;
        if (worst.off <= tight) evidence.push(`${said}.`);
        else {
          evidence.push(`${said}: ${mt.points[worst.i]!.pointId} is more than ${m(tight)} off it.`);
          level = "check";
          settled = false;
        }
        const unwritten = unwrittenOnRun(run, points, Math.min(onLine, tight), new Set(mt.points.map((p) => p.id)));
        if (unwritten.length > 0) evidence.push(`${list(unwritten.map((u) => u.p.pointId))} also lie${unwritten.length === 1 ? "s" : ""} on it (within ${m(Math.max(...unwritten.map((u) => u.off)))}), but ${unwritten.length === 1 ? "isn't" : "aren't"} written on the sketch: not added.`);
      }
    }
    // A line crossing itself is drawn wrong or read wrong.
    if (!blocked && legsCross(mt.points, mt.closes)) {
      ask([line.id], line.file, `${named[0]!.toUpperCase()}${named.slice(1)} crosses itself through the surveyed points, so it wasn't drawn.`, ["Check the order of its numbers on the sketch."]);
      blocked = true;
    }
    if (blocked) {
      dropped.push({ line, ids: new Set(mt.points.map((p) => p.id)) });
      continue;
    }
    if (!cls.fromWriting && !cls.fromHabit) ask([line.id], line.file, `What is ${named}? ${cls.why[0]!.toUpperCase()}${cls.why.slice(1)}.`, ["It's drawn as the sketch shows it; confirm what it is, or remove it."], { item: id, answeredBy: "confirm" });
    if (carriedOn.length > 0)
      ask([line.id], line.file, `Farbaek carried ${named} ${carriedOn.map((c) => `on from ${c.from} to ${c.to}, the next surveyed point straight on: the reads drew it running on past ${c.from}, and ${c.seen}`).join("; and ")}.`, ["Check it on the sketch: confirm the line if it ends there, or correct it on the Lots step."], { item: id, answeredBy: "confirm" });
    if (byPlace.length > 0)
      ask([line.id], line.file, `On ${named}, Farbaek read ${list(byPlace.map((s) => (s.how === "unread" ? `the number it couldn't read as ${s.to}` : s.how === "corner" ? `the corner with no number as ${s.to}` : `${s.read} as ${s.to}`)))} by where ${byPlace.length === 1 ? "it's" : "they're"} written on the sketch.`, ["Check it on the sketch: confirm the line if it's right, or correct it on the Lots step."], { item: id, answeredBy: "confirm" });
    const proposal: LineProposal = {
      kind: "line",
      id,
      // Only its own lines: one set aside as its other way (stage 328) isn't on the plan, so the check (stage 319) never judges it, and a
      // verdict on this line mustn't leave that one out.
      from: [line.id],
      file: line.file,
      evidence,
      level,
      feature: cls.kind,
      layer: LAYER_OF[cls.kind],
      code: cls.code?.code ?? "",
      label: line.label,
      ...(settledWord && !settledWord.kept ? { readAs: settledWord.read } : {}),
      ...(settledWord?.kept ? { alsoReadAs: settledWord.kept } : {}),
      ...(wordUnsure ? { wordUnsure: true as const } : {}),
      // A closed line of unknown kind, or a building's wall, is drawn round to its start, never as a closed outline: on its layer that
      // would be a building, which only its label and the lines round it make (stage 254).
      points: (cls.kind === "line" || cls.kind === "building") && mt.closes ? [...mt.points, mt.points[0]!] : mt.points,
      closed: mt.closes && cls.kind !== "line" && cls.kind !== "building",
      arcs,
      dashed: line.style === "dashed",
      runsOn: mt.closes ? null : (line.runsOn ?? null),
      settled,
    };
    lines.push({ line, points: mt.points, closes: mt.closes, kind: cls.kind, written: cls.fromWriting, proposal });
  }

  // ---- A number on a line that is written twice on the sketch, at its own point and again beside its neighbour on the line, and that
  // alone makes the line cross others where no number is when taken at its own point (stage 308, ADR 0313): the one on the line is the
  // copy beside its neighbour, so the line runs straight from the number before it to the number after. On the owner's real job a "10"
  // written beside 20 on the boundary's jog made 18-10-20 cut across three walls of the house. Said on the line, which waits for the
  // surveyor; never a line's ends, a closed or curved line, or a number that isn't written twice.
  {
    const copies = misplacedNumbers(options.placed ?? [], points).filter((m) => m.alsoAtOwn && m.pointId);
    const legsOf = (l: LineRef) => {
      const pts = l.closes && l.points.length > 2 ? [...l.points, l.points[0]!] : l.points;
      return pts.slice(1).map((q, i) => [pts[i]!, q] as const);
    };
    const others = (self: LineRef) => lines.filter((o) => o !== self && o.proposal && o.line.style !== "dashed");
    const crossesOthers = (self: LineRef, a: SurveyPoint, b: SurveyPoint) => others(self).some((o) => legsOf(o).some(([c, d]) => crossesAway(a, b, c, d)));
    // The line's own legs too: the straight leg must not cross the rest of the line.
    const crossesItself = (pts: readonly SurveyPoint[]) => pts.slice(1).some((b, i) => pts.slice(1).some((d, j) => Math.abs(i - j) > 1 && crossesAway(pts[i]!, b, pts[j]!, d)));
    for (const ref of lines) {
      // Only a straight line read as drawn: never a dashed one (they pass over others), a curved one, or a closed one (stage 308 review).
      if (!ref.proposal || ref.closes || ref.line.style === "dashed" || ref.line.style === "curved" || ref.proposal.arcs.length > 0 || copies.length === 0) continue;
      for (let k = 1; k + 1 < ref.points.length; k++) {
        const [before, v, after] = [ref.points[k - 1]!, ref.points[k]!, ref.points[k + 1]!];
        // The copy on this line's own photo, beside a neighbour on the line.
        const copy = copies.find((m) => m.file === ref.line.file && m.pointId === v.pointId && (m.likely === before.pointId || m.likely === after.pointId));
        if (!copy || !(crossesOthers(ref, before, v) || crossesOthers(ref, v, after)) || crossesOthers(ref, before, after) || before.id === after.id) continue;
        const straight = [...ref.points.slice(0, k), ...ref.points.slice(k + 1)];
        const newId = itemId("line", straight.map((p) => p.id));
        // Never two lines with one id (stage 308 review): another line already drawn straight there, of the same kind, is this line, read
        // twice; of another kind, the reading is left as read and its crossing asked about.
        const twin = lines.find((o) => o !== ref && o.proposal?.id === newId);
        if (crossesItself(straight) || (twin && (twin.kind !== ref.kind || twin.proposal!.code !== ref.proposal.code))) continue;
        const crossed = others(ref).filter((o) => o !== twin && legsOf(o).some(([c, d]) => crossesAway(before, v, c, d) || crossesAway(v, after, c, d)));
        const oldId = ref.proposal.id;
        if (twin) {
          twin.proposal!.from.push(...ref.proposal.from.filter((x) => !twin.proposal!.from.includes(x)));
          twin.proposal!.evidence.push(`Also drawn on the sketch as ${list(ref.line.points)}: ${v.pointId} is written there beside ${copy.likely} as well as at its own point, and taken at point ${v.pointId} that line would cross ${list(crossed.map((o) => `the line through ${list(ids(o.points))}`))} where no number is, so it's read as this line.`);
          for (const q of questions) {
            if (q.item === oldId) q.item = newId;
            if (q.lines) q.lines = [...new Set(q.lines.map((x) => (x === oldId ? newId : x)))];
          }
          for (const o of crossed) {
            o.proposal!.settled = false;
            o.proposal!.level = "check";
            o.proposal!.evidence.push(`The line ${list(ref.line.points)} on the sketch would cross it where no number is if ${v.pointId} on it were read at point ${v.pointId}; it was read as the line through ${list(ids(straight))} instead. If this line's numbers are the misread ones, correct it on the Lots step.`);
          }
          straightened.set(newId, `the line ${list(ref.line.points)} on the sketch is read as this one through ${list(ids(straight))}, its ${v.pointId} being the one written beside ${copy.likely}: check it on the sketch.`);
          ref.proposal = null;
          break;
        }
        ref.points = straight;
        ref.proposal.points = straight;
        ref.proposal.id = newId;
        ref.proposal.level = "check";
        ref.proposal.settled = false;
        ref.proposal.evidence.push(
          `${v.pointId} is written on the sketch at its own point and again beside ${copy.likely}. Taken at point ${v.pointId}, this line would cross ${list(crossed.map((o) => `the line through ${list(ids(o.points))}`))} where no number is, so the ${v.pointId} on it is read as the one beside ${copy.likely}: drawn from ${before.pointId} straight to ${after.pointId}. Check it on the sketch.`,
        );
        // What was asked about the line goes with it under its new id (its kind, stage 308 review).
        for (const q of questions) {
          if (q.item === oldId) q.item = newId;
          if (q.lines) q.lines = q.lines.map((x) => (x === oldId ? newId : x));
        }
        // The misread may be in a line it crossed instead: each waits for the surveyor, and says why.
        for (const o of crossed) {
          o.proposal!.settled = false;
          o.proposal!.level = "check";
          o.proposal!.evidence.push(`The line through ${list(ids(straight))} would cross it where no number is if ${v.pointId} on it were read at point ${v.pointId}; it was read as the ${v.pointId} beside ${copy.likely} instead. If this line's numbers are the misread ones, correct it on the Lots step.`);
        }
        straightened.set(newId, `${v.pointId} on the line ${list(ids([before, v, after]))} is read as the ${v.pointId} written beside ${copy.likely}, so the line runs from ${before.pointId} straight to ${after.pointId}: check it on the sketch.`);
        k--;
      }
    }
  }

  // A second stroke drawn once (stage 318): said on each line it runs along.
  for (const r of retraced)
    for (const l of lines) {
      if (!l.proposal) continue;
      const along = l.points.some((p, k) => k > 0 && r.legs.has(legKey(l.points[k - 1]!.id, p.id)));
      if (along && !l.proposal.evidence.includes(r.note)) l.proposal.evidence.push(r.note);
    }

  // ---- The lot: a lot area with numbered corners, else the largest closed cycle the boundary lines make.
  const lotAreas = drawing.areas.map((a) => ({ a, c: classifyArea(a.label, codes) })).filter((x) => x.c.kind === "lot");
  let lot: LotProposal | null = null;
  const lotFromArea = lotAreas.find((x) => roundOff(x.a.around).length >= 3);
  if (lotFromArea) {
    const pts = roundOff(lotFromArea.a.around).map((l) => matchPoint(l, index)).map((r) => r.point);
    if (pts.every((p): p is SurveyPoint => p !== null) && simple(pts)) lot = lotProposal(pts, [lotFromArea.a.id], lotFromArea.a.file, lotFromArea.c.name, [`Lot ${lotFromArea.c.name} is written on ${lotFromArea.a.file} with its corners numbered ${list(lotFromArea.a.around)}.`]);
    else ask([lotFromArea.a.id], lotFromArea.a.file, `Lot ${lotFromArea.c.name}'s corners ${list(lotFromArea.a.around)} don't make an outline from the surveyed points.`, ["Check the numbers, or draw the lot on the Lots step."]);
  }
  // Only a line that stands for itself alone, not a road, beside the line it's read as, still drawn, can be set aside (stage 328).
  for (const [goneId, { kept }] of aside) {
    const gone = lines.find((l) => l.line.id === goneId && l.proposal);
    const keptRef = lines.find((l) => l.proposal && l.proposal.from.includes(kept));
    if (!gone || !keptRef || gone === keptRef || gone.proposal!.from.length !== 1 || gone.kind === "road" || keptRef.kind === "road") aside.delete(goneId);
  }
  // Whether the lot was found without the lines that may be the reads' other way of drawing a line (stage 328), so they're set aside.
  let setAside = false;
  if (!lot) {
    // Boundary lines: walls, fences, hedges, drains and lines of unknown kind; never roads, and never dashed lines (proposed or roof lines).
    const byId = new Map(points.map((p) => [p.id, p]));
    const ringsFrom = (take: (l: LineRef) => boolean) => {
      // Which line draws each side, and where two line ends meet at one mark, for this search alone.
      const owner = new Map<string, string>();
      const marks = new Map<string, number>();
      const edges = new Map<string, Set<string>>();
      for (const l of lines) {
        if (l.kind === "road" || l.line.style === "dashed" || !take(l)) continue;
        // A closed line's closing leg is a side like the others.
        for (let i = 0; i + 1 < l.points.length + (l.closes ? 1 : 0); i++) {
          const [a, b] = [l.points[i]!.id, l.points[(i + 1) % l.points.length]!.id];
          if (!edges.has(a)) edges.set(a, new Set());
          if (!edges.has(b)) edges.set(b, new Set());
          edges.get(a)!.add(b);
          edges.get(b)!.add(a);
          owner.set(a < b ? `${a}|${b}` : `${b}|${a}`, l.line.id);
        }
      }
      // Two line ends at one mark (stage 318, ADR 0322): a point only one line reaches, within ONE_MARK_M of another such point, meets it
      // there, as the sketch draws them. A point lines pass through is never joined, so a wall's two faces drawn through stay apart.
      const ends = [...edges.keys()].filter((id) => edges.get(id)!.size === 1).map((id) => byId.get(id)!);
      for (let i = 0; i < ends.length; i++)
        for (let j = i + 1; j < ends.length; j++) {
          const [p, q] = [ends[i]!, ends[j]!];
          const d = distance(p, q);
          if (d > ONE_MARK_M || edges.get(p.id)!.has(q.id)) continue;
          // The two lines leave the mark at an angle, as a fence and a wall meeting at a post do: two lines running on side by side from
          // it (a wall's two faces) are never joined.
          const [np, nq] = [byId.get([...edges.get(p.id)!][0]!)!, byId.get([...edges.get(q.id)!][0]!)!];
          if (angleBetween(np.e - p.e, np.n - p.n, nq.e - q.e, nq.n - q.n) < MARK_TURN_DEG) continue;
          edges.get(p.id)!.add(q.id);
          edges.get(q.id)!.add(p.id);
          marks.set(p.id < q.id ? `${p.id}|${q.id}` : `${q.id}|${p.id}`, d);
        }
      const rings = cycles(edges)
        .map((c) => c.map((id) => byId.get(id)!))
        .filter((r) => simple(r))
        .map((r) => ({ r, a: area(r) }))
        .sort((x, y) => y.a - x.a);
      return { rings, owner, marks };
    };
    // Read more than once and merged (stage 257, ADR 0265): the lot comes from the lines at least two reads drew, while those close round
    // one; a line only one read drew is drawn as read, but doesn't move the lot. Single reads, and reads from before, use every line.
    const merged = lines.some((l) => l.line.reads !== undefined);
    const agreed = (l: LineRef) => (l.line.reads ?? 2) >= 2;
    const every = ringsFrom(() => true);
    const agreedPass = merged ? ringsFrom(agreed) : every;
    // Next, every line but those that may be the reads' other way of drawing a line (stage 328, ADR 0331): when the lot closes without
    // them they're set aside, and when only with them, they're drawn as read and the lot is taken from every line, as before.
    const keptPass = aside.size > 0 ? ringsFrom((l) => !aside.has(l.line.id)) : every;
    const closes = (p: typeof every) => p.rings.length > 0 && p.rings[0]!.a > 1;
    // Only where those lines, and the lines they're read as, run may the lot differ from every line's: anywhere else, another outline
    // (a house, a part of the land) would be taken for the lot because a line it needs was left out.
    const tied = new Set(lines.filter((l) => aside.has(l.line.id) || [...aside.values()].some((x) => x.kept === l.line.id)).flatMap((l) => l.points.map((p) => p.id)));
    const fromEvery = new Set((closes(every) ? every.rings[0]!.r : []).map((p) => p.id));
    const onlyThere = (p: typeof every) => {
      const got = new Set(p.rings[0]!.r.map((x) => x.id));
      return [...got].every((id) => fromEvery.has(id) || tied.has(id)) && [...fromEvery].every((id) => got.has(id) || tied.has(id));
    };
    let pass = every;
    if (closes(agreedPass)) {
      pass = agreedPass;
      setAside = aside.size > 0 && onlyThere(agreedPass);
    } else if (aside.size > 0 && closes(keptPass) && onlyThere(keptPass)) {
      pass = keptPass;
      setAside = true;
    }
    const [everyRing, rings] = [setAside ? keptPass.rings : every.rings, pass.rings];
    if (rings.length > 0 && rings[0]!.a > 1) {
      const best = rings[0]!;
      const used = new Set<string>();
      const atMarks: string[] = [];
      best.r.forEach((p, i) => {
        const q = best.r[(i + 1) % best.r.length]!;
        const key = p.id < q.id ? `${p.id}|${q.id}` : `${q.id}|${p.id}`;
        used.add(pass.owner.get(key) ?? "");
        // Where it runs from one point of a mark to the other: said.
        const d = pass.marks.get(key);
        if (d !== undefined) atMarks.push(`${p.pointId} and ${q.pointId} are ${m(d)} apart, one mark on the sketch: the lines ending at each meet there.`);
      });
      const from = [...used].filter(Boolean).sort();
      const label = lotAreas.length === 1 ? lotAreas[0]!.c.name : "";
      const fromAgreed = merged && pass === agreedPass;
      lot = lotProposal(best.r, from, drawing.lines.find((l) => l.id === from[0])?.file ?? "", label, [
        fromAgreed
          ? `The lines at least two reads of the sketch drew close round ${list(ids(best.r))}, the largest outline they make.`
          : `The lines drawn on the sketch close round ${list(ids(best.r))}, the largest outline they make.`,
        ...atMarks,
      ]);
      const lotId = lot.id;
      // A larger outline that a line only one read drew would make: said and asked, never taken.
      const wider = fromAgreed ? everyRing.find((x) => ringKey(x.r.map((p) => p.id)) !== ringKey(best.r.map((p) => p.id)) && x.a > best.a + 0.01) : undefined;
      if (wider) {
        const once = lines.filter((l) => !agreed(l) && !(setAside && aside.has(l.line.id)) && l.points.some((p) => wider.r.some((q) => q.id === p.id)) && l.points.some((p) => !best.r.some((q) => q.id === p.id)));
        ask(from, lot.file, `Only one read of the sketch drew ${once.length ? `the line through ${once.map((l) => list(ids(l.points))).join("; ")}` : "a line"}, which would make the lot ${list(ids(wider.r))}, ${wider.a.toFixed(2)} m², instead.`, [
          "The lot is drawn from the lines the reads agree on. Check the sketch, and correct the lot on the Lots step if it's the other outline.",
        ], { item: lotId, answeredBy: "confirm" });
      }
      if (rings.length > 1 && rings[1]!.a > best.a * 0.8)
        ask(from, lot.file, `The sketch's lines close round more than one outline of a similar size: the largest was taken for the lot.`, [`The next is through ${list(ids(rings[1]!.r))}, ${m(rings[1]!.a).replace(" m", " m²")}.`], { item: lotId, answeredBy: "confirm" });
      // Lines across the outline that close a smaller one inside it: the outline may hold a neighbour's land, or more than one lot.
      const inner = rings.slice(1).find((x) => x.a < best.a - 0.01 && x.r.every((p) => best.r.some((q) => q.id === p.id) || inside(p, best.r)));
      if (inner)
        ask(from, lot.file, `The sketch's lines also close round a smaller outline inside the lot taken, through ${list(ids(inner.r))}: the lot may hold a neighbour's land, or more than one lot.`, [`The smaller outline is ${inner.a.toFixed(2)} m². Confirm the lot as drawn, or correct it on the Lots step.`], { item: lotId, answeredBy: "confirm" });
      if (!label) ask(from, lot.file, "The lot's letter or number isn't written on the sketch.", ["Give it on the Lots step."], { item: lotId, answeredBy: "label" });
    }
  }
  // The reads' other way of drawing a line, when the lot closed without it (stage 328): not drawn, and said on the line it's read as,
  // which waits for the surveyor's look. Only a line that stands for itself alone, beside a line still drawn.
  const setAsideRefs = new Set<LineRef>();
  const asideNotes = new Set<string>();
  if (setAside)
    for (const [goneId, { kept, note }] of aside) {
      const gone = lines.find((l) => l.line.id === goneId && l.proposal)!;
      const keptRef = lines.find((l) => l.proposal && l.proposal.from.includes(kept))!;
      const goneItem = gone.proposal!.id;
      gone.proposal = null;
      setAsideRefs.add(gone);
      // Its questions, unless another line still drawn is the same item.
      if (!lines.some((l) => l.proposal?.id === goneItem)) for (let q = questions.length - 1; q >= 0; q--) if (questions[q]!.item === goneItem) questions.splice(q, 1);
      const p = keptRef.proposal!;
      if (!p.evidence.includes(note)) p.evidence.push(note);
      asideNotes.add(note);
      p.level = "check";
      p.settled = false;
    }
  if (lot) proposals.push(lot);

  for (const l of lines) if (l.proposal) proposals.push(l.proposal);

  // ---- A road between two surveyed sides (stage 243), when the sketch names one: its near side is the lot's side facing a line drawn
  // across from it, carried on by the lines drawn on from that side's ends; its far side is that line. Measured, never taken from writing.
  const asWidths = (xs: readonly string[] | undefined) => (xs ?? []).map((w) => ({ w, v: writtenWidth(w) })).filter((x): x is { w: string; v: number } => x.v !== null);
  const widths = asWidths(options.widths);
  const unsureWidths = asWidths(options.doubtfulWidths);
  // Every width written, clear or with doubt, for counting; only a single clear one is ever taken.
  const allWidths = [...widths, ...unsureWidths.map((x) => ({ ...x, w: `${x.w} (read with doubt)` }))];
  const takenWidth = allWidths.length === 1 && widths.length === 1 ? widths[0]! : null;
  // A road's name read with doubt doesn't name a road, even where the reader also gave it as an area (as it's asked to).
  const doubtfulNames = new Set((options.doubtfulRoadNames ?? []).map((x) => x.trim()));
  // A code of the plan's own list is the code, never a road's name (stage 311): "MW" beside a road is its masonry wall.
  const isCode = (text: string) => codes.some((c) => c.code.toLowerCase() === text.trim().toLowerCase());
  const roadAreas = drawing.areas.filter((a) => classifyArea(a.label, codes).kind === "road" && !doubtfulNames.has(a.label.trim()));
  const roadNames = [...new Set([...roadAreas.filter((a) => !isCode(a.label)).map((a) => a.label), ...(options.roadNames ?? [])])];
  const codeRoads = [...new Set([...roadAreas.filter((a) => isCode(a.label)).map((a) => a.label.trim()), ...(options.roadAsCode ?? [])])];
  const unsureNames = [...doubtfulNames].filter((x) => isRoadName(x) && !isCode(x) && !roadNames.includes(x));
  let between: RoadProposal | null = null;
  if (lot && roadNames.length + unsureNames.length + codeRoads.length > 0) {
    const found = roadCandidates(lot);
    const far = [...new Set(found.map((x) => x.far))];
    const named = [...roadNames.map((x) => `"${x}"`), ...unsureNames.map((x) => `"${x}" (read with doubt)`)];
    // Never chosen between: two lines that could each be the far side, or two names for the one road drawn, are asked about.
    if (far.length > 1)
      ask(far.map((x) => x.line.id), lot.file, `The sketch names a road, and lines on more than one side of the lot could be its far side: through ${far.map((x) => list(ids(x.points))).join("; and through ")}.`, [
        "Which one is the road isn't settled by the sketch, so no road is drawn. Draw it on the Lots step.",
      ]);
    else if (far.length === 1 && named.length > 1)
      ask(far.map((x) => x.line.id), lot.file, `The sketch names more than one road (${list(named)}), and only one is drawn across from the lot: which it is isn't settled.`, [
        "No road is drawn. Draw it on the Lots step, with its name.",
      ]);
    else if (far.length === 1 && roadNames.length === 0 && unsureNames.length === 0) {
      // Only a code is written for it: drawn without a name, which is asked for, as for a road a gate opens onto.
      const written = list(codeRoads.map((x) => `"${x}"`));
      between = roadBetween(lot, "", found.filter((x) => x.far === far[0]).sort((x, y) => x.d - y.d)[0]!, `A road is read on the sketch beside the lot, written only as ${written}, a code on the plan's list rather than a road's name.`);
      if (between) ask(between.from, between.file, "The road's name isn't read from the sketch.", ["The road is drawn without its name. Give the name as the plan should print it, on the Lots step."], { item: between.id, answeredBy: "confirm" });
    }
    else if (far.length === 1 && roadNames.length === 0)
      ask(far.map((x) => x.line.id), lot.file, `A road's name is written on the sketch as ${named[0]}, so no road is drawn from it.`, ["Check the name on the sketch, and draw the road on the Lots step if it's there."]);
    else if (far.length === 1) between = roadBetween(lot, roadNames[0]!, found.filter((x) => x.far === far[0]).sort((x, y) => x.d - y.d)[0]!);
  } else if (lot && (options.gates ?? []).length > 0) {
    // No road's name is read, but a gate is written in the lot's side (stage 254, ADR 0262): a gate opens onto a road or a path, so the
    // one line drawn across from that side is taken as its far side. Drawn without a name, which is asked for; never chosen between two.
    // The sides each gate is in: a gate at a corner may be in either side there, one on a side is in that side, and a gate drawn as a line
    // is in the side all its points are on.
    const ring = lot.corners;
    const sideIndex = (a: SurveyPoint, b: SurveyPoint) => ring.findIndex((p, i) => p.id === a.id && ring[(i + 1) % ring.length]!.id === b.id);
    const gateSides = (options.gates ?? [])
      .map((g) => g.map((l) => matchPoint(l, index).point).filter((p): p is SurveyPoint => p !== null))
      .filter((ps) => ps.length > 0)
      .map((ps) => {
        const on = ps.map((p) => new Set(ring.map((_, i) => i).filter((i) => pointSegmentDistance(p, ring[i]!, ring[(i + 1) % ring.length]!) <= onLine)));
        return [...on[0]!].filter((i) => on.every((s) => s.has(i)));
      });
    const all = roadCandidates(lot);
    const sides = new Set(gateSides.flatMap((s) => s.filter((i) => all.some((x) => sideIndex(x.a, x.b) === i))));
    const found = all.filter((x) => sides.has(sideIndex(x.a, x.b)));
    const far = [...new Set(found.map((x) => x.far))];
    if (far.length === 1 && sides.size === 1) {
      const pick = found.filter((x) => x.far === far[0]).sort((x, y) => x.d - y.d)[0]!;
      between = roadBetween(lot, "", pick);
      if (between) ask(between.from, between.file, "The road's name isn't read from the sketch.", ["The road is drawn without its name. Give the name as the plan should print it, on the Lots step."], { item: between.id, answeredBy: "confirm" });
    } else if (found.length > 0)
      ask(far.map((x) => x.line.id), lot.file, `A gate is written in the lot's side, but which side, or which line across from it is the road it opens onto, isn't settled: through ${far.map((x) => list(ids(x.points))).join("; or through ")}.`, [
        "Which one is the road isn't settled by the sketch, so no road is drawn. Draw it on the Lots step.",
      ]);
  }
  if (between) {
    proposals.push(between);
    // The sheet can't print Sinhala or Tamil yet: the road goes on the plan without its name, which is asked for.
    if (between.name && !printable(between.name))
      ask(between.from, between.file, `The road's name is written as "${between.name}", which the sheet can't print yet.`, ["The road is drawn without its name. Give the name as the plan should print it, on the Lots step."], { item: between.id, answeredBy: "confirm" });
    const [lo, hi] = [between.widthM.min, between.widthM.max];
    if (takenWidth) {
      const w = takenWidth;
      if (w.v < lo - 0.3 || w.v > hi + 0.3)
        ask(between.from, between.file, `The road is written as ${w.w} wide (${m(w.v)}), and it measures ${m(lo)} to ${m(hi)} between its surveyed sides.`, [
          "A written width is often the road's reserved width rather than what's on the ground. The plan draws what was surveyed: confirm the road, and say on the plan which width is stated.",
        ], { item: between.id, answeredBy: "confirm" });
      else between.evidence.push(`It agrees with the ${w.w} written on the sketch.`);
    } else if (allWidths.length > 0) between.evidence.push(`A width is written on the sketch (${list(allWidths.map((x) => x.w))}), but none was taken: ${allWidths.length > 1 ? "more than one is written" : "it was read with doubt"}.`);
  }

  // ---- Roads: which side of the surveyed edge the road lies on, from where the lot is; and its width, only as written.
  const drawnAsRoad = new Set([...(between?.edgeA ?? []), ...(between?.edgeB ?? [])].map((p) => p.id));
  for (const l of lines.filter((x) => x.kind === "road" && !between?.from.includes(x.line.id) && !x.points.every((p) => drawnAsRoad.has(p.id)))) {
    const p = l.proposal!;
    const a = l.points[0]!;
    const b = l.points.at(-1)!;
    if (lot) {
      // A corner within the on-line tolerance of the edge is on it, not across it.
      const len = distance(a, b) || 1;
      const sides = lot.corners.map((c) => (Math.abs(orient(a, b, c) / len) <= onLine ? 0 : Math.sign(orient(a, b, c))));
      const lotSide = Math.sign(sides.reduce((s, x) => s + x, 0));
      const oneSide = sides.every((s) => s === lotSide || s === 0) && lotSide !== 0;
      // Square off the edge, on the side away from the lot (orient is positive when the lot is to the left of a to b).
      const mid = { e: (a.e + b.e) / 2, n: (a.n + b.n) / 2 };
      const [de, dn] = [b.e - a.e, b.n - a.n];
      const away = lotSide > 0 ? { e: mid.e + dn, n: mid.n - de } : { e: mid.e - dn, n: mid.n + de };
      const toward = { e: 2 * mid.e - away.e, n: 2 * mid.n - away.n };
      const compass = (from: Point, to: Point) => ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round((((deg(Math.atan2(to.e - from.e, to.n - from.n)) % 360) + 360) % 360) / 45) % 8];
      if (oneSide) p.evidence.push(`The lot lies wholly on one side of this edge (to its ${compass(mid, toward)}), so the road lies on the other side, to its ${compass(mid, away)}.`);
      else ask(p.from, p.file, `The lot lies on both sides of the road edge ${list(ids(l.points))}, so which side the road is on isn't clear.`, [], { item: p.id, answeredBy: "road" });
      if (takenWidth && oneSide) {
        ask(p.from, p.file, `The road is written as ${takenWidth.w} wide (${m(takenWidth.v)}): its far edge would lie that far to the ${compass(mid, away)} of the surveyed edge.`, [
          "Farbaek doesn't draw a road from one surveyed edge yet: the far edge isn't drawn, and nothing is guessed in its place.",
        ], { item: p.id, answeredBy: "road" });
      }
    }
    // Answered once the plan draws a road with both its edges.
    if (allWidths.length === 0) ask(p.from, p.file, `The width of the road along ${list(ids(l.points))} isn't written on the sketch.`, ["Only its surveyed edge is drawn. Give its width, or survey its far edge."], { item: p.id, answeredBy: "road" });
    else if (allWidths.length > 1) ask(p.from, p.file, `More than one road width is written on the sketch (${list(allWidths.map((w) => w.w))}): none was taken.`, [], { item: p.id, answeredBy: "road" });
    else if (!takenWidth) ask(p.from, p.file, `The road's width is written on the sketch as ${allWidths[0]!.w}, so it wasn't taken.`, ["Check it on the sketch, and give the width, or survey the road's far edge."], { item: p.id, answeredBy: "road" });
  }

  // ---- A mark's code written beside a number (stage 325, ADR 0328): "EP" beside 3, or "EP3", says point 3 is an electric post, as surveyors
  // mark one. Only a code of the list's marks and symbols, alone or with that very number, written within `MARK_BESIDE` of the number on
  // the photo and nearer it than any other number. Decided by the surveyed point, over every photo: one code only is taken.
  // Never:
  // - a drawn symbol's own label read again as writing;
  // - a word along a line of that word (MW, a wall, is a mark on the Survey Department's list);
  // - a writing in doubt between two readings (read two ways, or another writing of other text at its place);
  // - beside a number read two ways at its place.
  const symbolLabels = new Set(drawing.symbols.filter((s) => s.label.trim()).map((s) => `${s.file}|${s.label.trim().normalize("NFC").toLowerCase()}`));
  const besides = new Map<string, { point: SurveyPoint; codes: Set<string>; files: Set<string>; as: string }>();
  // A mark's code written near numbers but beside none of them clearly (stage 329), once a code a photo: asked about, never drawn.
  const unplaced: { file: string; code: string; text: string; near: string[] }[] = [];
  const writings = [...(options.labels ?? [])].sort((a, b) => a.file.localeCompare(b.file) || a.text.localeCompare(b.text) || a.x - b.x || a.y - b.y);
  for (const w of writings) {
    const latin = /^([A-Za-z]{1,4})\s*(\d+[A-Za-z]?)?$/.exec(w.text.trim());
    // A Survey Department's Sinhala code written whole (වික, an electric post) is the list's code of its meaning (stage 329).
    const si = latin ? null : sinhalaEntry(w.text, codes);
    const m: readonly [string, string, string | undefined] | null = latin ? [latin[0], latin[1]!, latin[2]] : si ? [w.text.trim(), w.text.trim(), undefined] : null;
    const entry = latin ? lookupCode(codes, latin[1]!) : (si?.entry ?? null);
    if (!m || !entry || (entry.kind !== "mark" && entry.kind !== "symbol")) continue;
    if (symbolLabels.has(`${w.file}|${w.text.trim().normalize("NFC").toLowerCase()}`)) continue;
    if (drawing.lines.some((l) => l.file === w.file && sameWord(l.label, m[1]!) && paths.has(l) && off(w, paths.get(l)!) <= WORD_ALONG)) continue;
    // Another reading at its place naming something else contests it; "EP" and "EP3" there name the same mark.
    const named = (t: string) => (/^([A-Za-z]{1,4})\s*\d*[A-Za-z]?$/.exec(t.trim())?.[1] ?? t.trim()).toLowerCase();
    if (w.rival || writings.some((o) => o !== w && o.file === w.file && named(o.text) !== named(w.text) && Math.hypot(o.x - w.x, o.y - w.y) <= WORD_SAME_WRITING / 2)) continue;
    const numbers = (options.placed ?? []).filter((p) => p.file === w.file).map((p) => ({ p, d: Math.hypot(p.x - w.x, p.y - w.y) })).sort((a, b) => a.d - b.d || a.p.label.localeCompare(b.p.label));
    const nearest = numbers[0];
    if (!nearest || nearest.d > MARK_BESIDE || (numbers[1] && numbers[1].d <= nearest.d)) continue;
    if (numbers.some((o) => numberKey(o.p.label) !== numberKey(nearest.p.label) && Math.hypot(o.p.x - nearest.p.x, o.p.y - nearest.p.y) <= WORD_SAME_WRITING / 2)) continue;
    if (m[2] && numberKey(m[2]) !== numberKey(nearest.p.label)) continue;
    // Not clearly beside one number within reach (MARK_NEARER): asked about, never drawn at the nearest (stage 329). Only a mark: a
    // symbol is drawn where the sketch draws it, never from writing alone.
    if (!m[2] && numbers[1] && numbers[1].d <= MARK_BESIDE && numbers[1].d < MARK_NEARER * nearest.d) {
      if (entry.kind !== "mark") continue;
      const near = [...new Set(numbers.filter((n) => n.d <= MARK_BESIDE).map((n) => n.p.label))];
      if (!unplaced.some((u) => u.file === w.file && u.code === entry.code)) unplaced.push({ file: w.file, code: entry.code, text: w.text.trim(), near });
      continue;
    }
    // The number as written, so a survey's 05 is 05.
    const r = matchPoint(nearest.p.label, index);
    if (!r.point) continue;
    const got = besides.get(r.point.id) ?? { point: r.point, codes: new Set<string>(), files: new Set<string>(), as: nearest.p.label };
    got.codes.add(entry.code);
    got.files.add(w.file);
    besides.set(r.point.id, got);
  }
  for (const u of unplaced) {
    const e = lookupCode(codes, u.code)!;
    ask([], u.file, `${u.text} is written on the sketch near ${list(u.near)}, but not clearly beside any one of them, so ${e.meaning.toLowerCase()} (${e.code}) isn't drawn.`, ["Check the sketch. Survey it, or give the point it's at."]);
  }
  const writtenBeside = (id: string): CodeEntry | null => {
    const got = besides.get(id);
    return got && got.codes.size === 1 ? lookupCode(codes, [...got.codes][0]!) : null;
  };
  const marked = new Set<string>();
  const drawnAt = new Set(drawing.symbols.flatMap((s) => (s.at ? [matchPoint(s.at, index).point?.id ?? ""] : [])).filter(Boolean));
  // Points where a drawn symbol's own label names its code (EP at 3): another symbol drawn at the same point with no code of its own (a post
  // a read named BS) adds nothing there, and isn't asked about.
  const labelledAt = new Set(drawing.symbols.flatMap((s) => (s.at && symbolEntry(s.kind, s.label, codes).fromLabel ? [matchPoint(s.at, index).point?.id ?? ""] : [])).filter(Boolean));
  // Points where a boundary stone is drawn that the code list names (stage 329).
  const stoneAt = new Set(drawing.symbols.flatMap((s) => (s.kind === "stone" && s.at && symbolEntry(s.kind, s.label, codes).entry ? [matchPoint(s.at, index).point?.id ?? ""] : [])).filter(Boolean));
  // Points where a read drew a post (stage 331): a box with a dot that another read saw plain, at that point or one shot from it, is that post.
  const postPoints = drawing.symbols.flatMap((s) => (s.kind === "post" && s.at ? [matchPoint(s.at, index).point].filter((p): p is SurveyPoint => p !== null) : []));
  const postNear = (p: SurveyPoint) => postPoints.some((q) => distance(q, p) <= ONE_MARK_M);
  // Points where the sketch itself says what a mark is: a boundary stone, a symbol's own code, a mark's code written beside the number.
  const saidAt = [...new Set([...stoneAt, ...labelledAt, ...besides.keys()])].flatMap((id) => points.filter((p) => p.id === id));
  /**
   * Why the surveyor's habit for a post with nothing written at it isn't used at this point (stage 330), or null when it may be: never one
   * shot from a mark the sketch names otherwise (one box tied to either shot may be that mark), nor where different codes are written
   * beside the number (the sketch's writing, not settled).
   */
  const habitWithheld = (at: SurveyPoint): string | null => {
    if ((besides.get(at.id)?.codes.size ?? 0) > 1) return `different codes are written beside ${at.pointId}`;
    const near = saidAt.find((q) => q.id !== at.id && distance(q, at) <= ONE_MARK_M);
    return near ? `the sketch names a mark at ${near.pointId}, ${m(distance(near, at))} away, which may be this one` : null;
  };

  /** A symbol Farbaek put at its point by where it's drawn, with no number written at it (stage 338). */
  const placedMark = (s: SketchSymbol) => (options.settled ?? []).some((x) => x.how === "mark" && x.file === s.file && numberKey(x.to) === numberKey(s.at));

  // ---- Symbols: a well drawn at a numbered point.
  for (const s of drawing.symbols) {
    // A symbol whose own label names no code, at a number with a mark's code written beside it (a post read as BS, after the box labelled
    // BS beside it, with EP written at its number): the code written there names it. Only a code it could be: one of its kind's codes, or any mark
    // for a post or another symbol the list has no single code for. A well stays a well, and a gate is still asked about.
    const at = s.at ? matchPoint(s.at, index).point : null;
    const withHabit = symbolEntry(s.kind, s.label, codes, options.habits ?? []);
    const withheld = withHabit.fromHabit && at ? habitWithheld(at) : null;
    const named = withheld ? symbolEntry(s.kind, s.label, codes) : withHabit;
    // A box with a dot that nothing written names (stage 331), where a read drew a post at that point or one shot from it: the reads
    // disagree on the dot, and the post decides (the surveyor's habit, or its question). Never two marks for one box.
    const unnamedStone = s.kind === "stone" && !named.fromLabel && !namesKind("stone", s.label);
    if (unnamedStone && at && postNear(at)) continue;
    if (!named.fromLabel && at && labelledAt.has(at.id)) continue;
    // A post or other symbol with no code of its own where a boundary stone is drawn (stage 329): one box that reads disagreed on, with
    // a dot seen in it or not. It adds nothing there, and isn't asked about.
    if (s.kind !== "stone" && !named.fromLabel && (named.fromHabit || !named.entry) && at && stoneAt.has(at.id)) continue;
    // A symbol whose own label names one mark, at a number with another mark's code written beside it (stage 329): on the second real
    // job, a read put the box labelled BS, a boundary stone beside corner 2, at 3, where EP is written. What's written at the number
    // names it, and where the label's mark is, is asked.
    const other = named.fromLabel && named.entry?.kind === "mark" && at ? writtenBeside(at.id) : null;
    const contested = other && other.kind === "mark" && other.code !== named.entry!.code ? other : null;
    const written = contested ?? (!named.fromLabel && at ? writtenBeside(at.id) : null);
    // A mark's code written beside the number names it over the surveyor's habit for a plain box (stage 330): writing is the sketch's own.
    // A box with a dot and nothing written at it takes what's written beside its number too (stage 331): EP there is the electric post.
    const beside = contested ?? (written && (named.candidates.some((c) => c.code === written.code) || ((s.kind === "post" || s.kind === "other" || s.kind === "stone") && (!named.entry || named.fromHabit) && written.kind === "mark")) ? written : null);
    const { entry, fromLabel, candidates } = beside ? { entry: beside, fromLabel: false, candidates: [beside] } : named;
    const fromHabit = !beside && named.fromHabit === true;
    if (!s.at) {
      // Drawn where two shots of one mark are (stage 338): which of them it's at is asked, never chosen.
      const near = (s.near ?? []).flatMap((n) => matchPoint(n, index).point ?? []);
      ask(
        [s.id],
        s.file,
        near.length >= 2
          ? `A ${s.kind}${s.label ? ` ("${s.label}")` : ""} is drawn on the sketch with no point number at it, where ${list(near.map((p) => p.pointId))} are: one mark on the ground, ${m(Math.max(...near.map((p) => distance(p, near[0]!))))} apart.`
          : `A ${s.kind}${s.label ? ` ("${s.label}")` : ""} is drawn on the sketch with no point number at it.`,
        [near.length >= 2 ? "Which of them it's at can't come from the sketch. Give the point it's at." : "Its place can't come from the sketch. Survey it, or give the point it's at."],
      );
      continue;
    }
    const r = matchPoint(s.at, index);
    if (!r.point) {
      ask([s.id], s.file, `A ${s.kind} is drawn at ${s.at}, but ${matchNote(r)}.`);
      continue;
    }
    // A box with a dot inside that nothing written names, at it or beside its number (stage 331): never a boundary stone by its shape alone.
    if (unnamedStone && !entry) {
      const pid = r.point.pointId;
      const box = `A small box with a dot inside, as field notes draw a boundary stone,`;
      // The point's own surveyed mark stands, as for every symbol: said only where it isn't the boundary stone the box would be.
      const own = lookupCode(codes, codeOf(r.point.code));
      if (own && (own.kind === "mark" || own.kind === "symbol")) {
        if (!candidates.some((c) => c.code === own.code))
          ask([s.id], s.file, `Point ${pid} is coded ${own.code} (${own.meaning.toLowerCase()}) in the survey, and the sketch draws a small box with a dot inside there.`, [
            "The survey's code is kept and drawn. If the point is the sketch's, correct its code in the instrument's file.",
          ]);
        continue;
      }
      if (candidates.length === 0) {
        ask([s.id], s.file, `${box} is drawn at point ${pid} on the sketch, but the code list has no boundary stone to draw it with.`, ["Add it to the code list, then read the sketch again."]);
        continue;
      }
      const several = besides.get(r.point.id);
      ask(
        [s.id],
        s.file,
        `${box} is drawn at point ${pid} on the sketch, ${s.label.trim() ? `with "${s.label.trim()}" written at it, which names no mark` : "with nothing written at it"}.`,
        [
          `A read of a photo can't always see a dot in a small box, so it isn't drawn as a boundary stone. If it is one, write ${candidates[0]!.code} at it on the sketch and read it again.`,
          ...(several && several.codes.size > 1 ? [`Different marks are written beside ${pid}: ${list([...several.codes].sort())}.`] : []),
          ...(withheld ? [`Your sketch habit for a post with nothing written at it isn't used here: ${withheld}.`] : []),
        ],
        // A plain box a read saw a dot in: the surveyor's habit for a plain box can say what it is (stage 330).
        !s.label.trim() ? { habit: "box" } : undefined,
      );
      continue;
    }
    if (!entry && candidates.length > 1) {
      // A post with nothing written at it: its card offers the surveyor's habit for a plain box (stage 330).
      ask(
        [s.id],
        s.file,
        `A ${s.kind} is drawn at point ${r.point.pointId}, and the code list has more than one: ${list(candidates.map((c) => `${c.code} (${c.meaning.toLowerCase()})`))}.`,
        [
          "Which one isn't written beside it, so nothing is drawn at the point. Write its code on the sketch and read it again.",
          ...(withheld ? [`Your sketch habit for a post with nothing written at it isn't used here: ${withheld}.`] : []),
        ],
        s.kind === "post" && !s.label.trim() ? { habit: "box" } : undefined,
      );
      continue;
    }
    if (!entry) {
      ask([s.id], s.file, `A ${s.kind} is drawn at point ${r.point.pointId}, but the code list has no ${s.kind} to draw it with.`, ["Add it to the code list, then read the sketch again."]);
      continue;
    }
    // The point's own surveyed code stands: a sketch that draws something else there is asked about, never drawn over it.
    const own = lookupCode(codes, codeOf(r.point.code));
    if (own && (own.kind === "mark" || own.kind === "symbol")) {
      if (own.code !== entry.code)
        ask([s.id], s.file, `Point ${r.point.pointId} is coded ${own.code} (${own.meaning.toLowerCase()}) in the survey, and the sketch draws a ${s.kind} there.`, [
          "The survey's code is kept and drawn. If the point is the sketch's, correct its code in the instrument's file.",
        ]);
      continue;
    }
    // Drawn as what's written beside the number: where the label's own mark is, is asked (stage 329).
    if (contested)
      ask([s.id], s.file, `A ${s.kind} with "${s.label}" written at it is drawn at point ${s.at} on the sketch, but ${contested.code} is written beside ${s.at}: it's drawn as ${asThing(contested.meaning)} (${contested.code}). Where the ${named.entry!.meaning.toLowerCase()} (${named.entry!.code}) is isn't settled, so it isn't drawn.`, [
        "Check the sketch. Survey it, or give the point it's at.",
      ]);
    marked.add(r.point.id);
    proposals.push({
      kind: "symbol",
      id: itemId("symbol", [r.point.id], entry.code),
      from: [s.id],
      file: s.file,
      evidence: [
        placedMark(s)
          ? `A ${s.kind} is drawn on ${s.file} with no number written at it${s.label ? `, with "${s.label}" written at it` : ""}: Farbaek put it at ${s.at}, the surveyed point the sketch's other numbers place there.`
          : `A ${s.kind} is drawn on ${s.file} at point ${s.at}${s.label ? `, with "${s.label}" written at it` : ""}.`,
        ...(matchNote(r) ? [matchNote(r)!] : []),
        ...(beside
          ? [`${beside.code} is written beside ${s.at} on the sketch: drawn as ${beside.meaning.toLowerCase()} (${beside.code}).`]
          : fromLabel
            ? []
            : fromHabit
              ? [
                  s.kind === "stone"
                    ? `A read saw a dot in this box, but nothing is written at it, and a read can't always see a dot: ${habitSaid("box", entry)} on your sketches, as you said.`
                    : `Nothing is written at it: ${habitSaid("box", entry)} on your sketches, as you said.`,
                ]
              : [s.label ? `"${s.label}" names a ${s.kind}, not a code: drawn as the code list's only ${s.kind}, ${entry.code}.` : `Nothing is written at it: drawn as the code list's only ${s.kind}, ${entry.code}.`]),
      ],
      // Strong only when what's written settles it: its code, or a word for the symbol (well, ළිඳ) with one such code in the list, or the
      // surveyor's own habit for a plain box (stage 330), as their word for a line drawn a way is. A code written beside its number, where
      // the symbol's own label said something else, waits for a look.
      // A box a read saw a dot in, drawn by the habit (stage 331), waits for a look: the reads may have seen a boundary stone.
      // A mark put at its point by where it's drawn (stage 338) waits for a look, as a line's number settled so does.
      level: r.how === "exact" && !beside && !placedMark(s) && (fromLabel || (fromHabit && s.kind !== "stone") || (s.label !== "" && namesKind(s.kind, s.label))) ? "strong" : "check",
      code: entry.code,
      meaning: entry.meaning,
      point: r.point,
    });
  }

  // A mark's code written beside a number with no symbol read there (stage 325): the mark is drawn at that point, waiting for a look. A mark
  // only: a well or another symbol is drawn where the sketch draws it. Different codes beside one number, on its photos, are asked about.
  for (const [id, got] of [...besides.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (marked.has(id) || drawnAt.has(id)) continue;
    const file = [...got.files].sort()[0]!;
    if (got.codes.size !== 1) {
      ask([], file, `Different marks are written beside ${got.point.pointId} on the sketch: ${list([...got.codes].sort())}.`, ["Nothing is drawn at the point. Correct the sketch, or give its mark on the Lots step."]);
      continue;
    }
    const entry = lookupCode(codes, [...got.codes][0]!)!;
    if (entry.kind !== "mark") continue;
    const own = lookupCode(codes, codeOf(got.point.code));
    if (own && (own.kind === "mark" || own.kind === "symbol")) continue;
    const r = matchPoint(got.as, index);
    marked.add(id);
    proposals.push({
      kind: "symbol",
      id: itemId("symbol", [id], entry.code),
      from: [],
      file,
      evidence: [`${entry.code} is written beside ${got.point.pointId} on ${file}: drawn as ${entry.meaning.toLowerCase()} (${entry.code}) at the point.`, ...(matchNote(r) ? [matchNote(r)!] : [])],
      level: "check",
      code: entry.code,
      meaning: entry.meaning,
      point: got.point,
    });
  }

  // ---- One mark drawn at two shots of one post (stage 330): two symbols of one code at points within ONE_MARK_M, as reads tie one box to
  // either shot. On the owner's second real job a concrete post was drawn at 6 and at 5, 12 cm apart: the surveyor's print has it once, at
  // the lot's corner 5. Kept at the lot's corner when exactly one shot is one, and said; otherwise both stay as read.
  {
    const corners = new Set((lot?.corners ?? []).map((p) => p.id));
    const marks = proposals.filter((p): p is SymbolProposal => p.kind === "symbol");
    const gone = new Set<SymbolProposal>();
    for (let i = 0; i < marks.length; i++)
      for (let j = i + 1; j < marks.length; j++) {
        const [a, b] = [marks[i]!, marks[j]!];
        if (gone.has(a) || gone.has(b) || a.code !== b.code || a.point.id === b.point.id) continue;
        const d = distance(a.point, b.point);
        if (d > ONE_MARK_M || corners.has(a.point.id) === corners.has(b.point.id)) continue;
        const [kept, other] = corners.has(a.point.id) ? [a, b] : [b, a];
        gone.add(other);
        kept.from.push(...other.from.filter((x) => !kept.from.includes(x)));
        kept.evidence.push(`Also drawn at ${other.point.pointId}, ${m(d)} away: one mark on the sketch, read at each shot of it. Drawn once, at the lot's corner ${kept.point.pointId}.`);
        kept.level = "check";
      }
    for (let k = proposals.length - 1; k >= 0; k--) if (gone.has(proposals[k] as SymbolProposal)) proposals.splice(k, 1);
  }

  // ---- Areas: buildings with numbered corners become outlines. One whose corners aren't all written is the area the sketch's lines
  // close round where its label is written (stage 254, ADR 0262), when that's settled; otherwise a question.
  let faces: Face[] | null = null;
  // The buildings drawn as the room their walls close round (stage 303).
  const fromRooms: BuildingProposal[] = [];
  // The joins tried for a house that doesn't close, with the rooms each makes: worked out once a reading, for every label (stage 303).
  let joinTries: JoinTries | null = null;
  // The lines drawn as a building's walls, by their proposal's id: a doubt about one of them is the building's.
  const absorbed = new Map<string, BuildingProposal>();
  for (const a of drawing.areas) {
    const c = classifyArea(a.label, codes);
    if (c.kind !== "building") continue;
    // Its code: the one written, else the code list's only building (P, Permanent Building), said as such. Never for a Survey Department's
    // Sinhala code the list has no code for (තා, a temporary building, where the list's T is a toilet): drawn without a code, and asked.
    const unlisted = !c.code && sinhalaEntry(a.label, codes) !== null;
    const listed = c.code || unlisted ? null : buildingEntry(codes);
    if (unlisted) ask([a.id], a.file, `${c.why[0]!.toUpperCase()}${c.why.slice(1)}: the building is drawn without a code.`, ["Add it to the code list, then read the sketch again."]);
    const code = c.code?.code ?? listed?.code ?? "";
    const codeSaid = listed ? [`Drawn as the code list's only building, ${listed.meaning} (${listed.code}).`] : [];
    const around = roundOff(a.around);
    const pts = around.map((l) => matchPoint(l, index).point);
    const notSurveyed = around.filter((_, i) => pts[i] === null);
    const cannot = (why: string) =>
      ask([a.id], a.file, `"${a.label}" is written on the sketch (${c.why}), but its outline can't be drawn from the sketch: ${why}.`, ["Give its corners on the Lots step."]);
    if (notSurveyed.length > 0) {
      cannot(`${list(notSurveyed)}, written at its corners, ${notSurveyed.length === 1 ? "isn't a surveyed point" : "aren't surveyed points"}`);
      continue;
    }
    const named = pts.filter((p): p is SurveyPoint => p !== null);
    const fromCorners = (): BuildingProposal => ({ kind: "building", id: itemId("building", named.map((p) => p.id)), from: [a.id], file: a.file, evidence: [`"${a.label}" is written on ${a.file} inside the corners ${list(a.around)}: ${c.why}.`, ...codeSaid], level: "check", code, label: a.label, points: named });
    // Its numbered corners, when the sketch draws the walls between them. When it doesn't (a few of the house's corners read beside its
    // label, its outline left open, stage 304), the room its walls close round is tried first, and these corners only if there's none.
    const partial = around.length >= 3 && simple(named) && !named.every((p, k) => lines.some((l) => l.proposal && legsAlong(l, [p, named[(k + 1) % named.length]!])));
    if (around.length >= 3 && simple(named) && !partial) {
      proposals.push(fromCorners());
      continue;
    }
    faces ??= facesOf(
      lines.filter((l) => l.proposal && l.kind !== "road" && l.line.style !== "dashed").map((l) => ({ points: l.points, closed: l.closes })),
      onLine,
      undefined,
      "drop",
    );
    const face = labelledFace(a, named, faces);
    if (!face) {
      if (offerJoin(a, named, c.why)) continue;
      if (partial) {
        proposals.push(fromCorners());
        continue;
      }
      cannot(`its corners aren't numbered${a.around.length ? ` (${list(a.around)} were read)` : ""}, and no one area the sketch's lines close round holds where it's written`);
      continue;
    }
    const onFace = new Set(face.points.map((p) => p.id));
    // A house is a room its walls close round (stage 303): an area that also holds something else the sketch draws (a well, or points
    // other lines run through) isn't closed round it alone, its walls reading on round the rest of the lot through a stroke not read.
    const held = holdsDrawn(face.points, onFace);
    if (held.length > 0) {
      if (offerJoin(a, named, c.why)) continue;
      if (partial) {
        proposals.push(fromCorners());
        continue;
      }
      cannot(`the lines round where it's written don't close round it alone: the area they make also holds ${list(held.slice(0, 6).map((p) => p.pointId))}${held.length > 6 ? ` and ${held.length - 6} more` : ""}, which the sketch draws apart from it`);
      continue;
    }
    // One house however many labels name its room (stage 304): a second label's building is its evidence, not another building.
    const same = fromRooms.find((r) => r.id === itemId("building", face.points.map((p) => p.id)));
    if (same) {
      same.from.push(a.id);
      same.evidence.push(`"${a.label}" is also written in it.`);
      continue;
    }
    const onLot = new Set(lot ? [...lot.corners, ...lot.onSides].map((p) => p.id) : []);
    // Its walls: lines along its outline with nothing written to say they're something else, at least one of them inside the lot (a side
    // of the lot drawn as a plain line stays the lot's). Those wholly on its outline are drawn as it; one that runs on past a corner stays.
    // A line written as a building's wall (P) is one of them too (stage 299).
    const bounding = lines.filter((l) => l.proposal && !absorbed.has(l.proposal.id) && (!l.written || l.kind === "building") && l.kind !== "road" && l.line.style !== "dashed" && legsAlong(l, face.points) && l.points.some((p) => !onLot.has(p.id)));
    const walls = bounding.filter((l) => l.points.every((p) => onFace.has(p.id)));
    // A side written as a fence, a drain or a gate says the area is something else; a line through its corners that couldn't be drawn
    // leaves its outline unsettled.
    const other = lines.find((l) => l.proposal && l.written && l.kind !== "wall" && l.kind !== "building" && legsAlong(l, face.points));
    const lost = dropped.find((d) => [...d.ids].some((id) => onFace.has(id)));
    if (bounding.length === 0 || other || lost) {
      // Its numbered corners, as before the room was tried (stage 304 review), when the room can't be drawn.
      if (partial) {
        proposals.push(fromCorners());
        continue;
      }
      cannot(
        bounding.length === 0
          ? "no wall of it is drawn inside the lot"
          : other
            ? `the area holding it is bounded by the line through ${list(ids(other.points))}, written as a ${other.kind}`
            : `the line ${list(lost!.line.points)} through its corners wasn't drawn`,
      );
      continue;
    }
    for (const w of walls) {
      const k = proposals.indexOf(w.proposal!);
      if (k >= 0) proposals.splice(k, 1);
      for (let q = questions.length - 1; q >= 0; q--) if (questions[q]!.item === w.proposal!.id) questions.splice(q, 1);
    }
    const meets = face.points.some((p) => onLot.has(p.id));
    const building: BuildingProposal = {
      kind: "building",
      id: itemId("building", face.points.map((p) => p.id)),
      from: [a.id, ...walls.map((w) => w.line.id)],
      file: a.file,
      evidence: [
        `"${a.label}" is written on ${a.file}: ${c.why}.`,
        `Its corners aren't all numbered, so it's drawn as the area the sketch's lines close round where "${a.label}" is written: through ${list(ids(face.points))}.`,
        `Its walls are the lines drawn through ${bounding.map((w) => list(ids(w.points))).join("; ")}${meets ? ", and the lot's boundary where they meet it" : ""}.`,
        `Its area from the coordinates is ${face.areaM2.toFixed(2)} m².`,
        ...codeSaid,
        // A wall's other way of drawing, set aside (stage 328), is said on the building that takes it.
        ...walls.flatMap((w) => w.proposal!.evidence.filter((e) => asideNotes.has(e))),
      ],
      level: "check",
      code,
      label: a.label,
      points: face.points,
    };
    for (const w of walls) absorbed.set(w.proposal!.id, building);
    proposals.push(building);
    fromRooms.push(building);
  }
  // A building whose few numbered corners all lie on the outline of the room the same label closes round is a partial reading of that
  // building (stage 303: "ගෙය" read inside 15, 9 and 6, three corners of the house): the room is drawn, the part isn't drawn twice.
  for (const room of fromRooms) {
    for (let k = proposals.length - 1; k >= 0; k--) {
      const p = proposals[k]!;
      if (p.kind !== "building" || p === room || fromRooms.includes(p) || p.label.trim() !== room.label.trim()) continue;
      if (!p.points.every((q) => room.points.some((r) => r.id === q.id))) continue;
      proposals.splice(k, 1);
      room.evidence.push(`"${p.label}" is also written inside the corners ${list(ids(p.points))}, which lie on its outline: drawn once, as this building.`);
    }
  }
  /** What a line's doubts are about: the building it was drawn as a wall of, or the line itself. */
  const ownerOf = (l: LineRef | undefined): Proposal | null => (l?.proposal ? (absorbed.get(l.proposal.id) ?? l.proposal) : null);

  // ---- Lines that cross in the survey where no number is (stage 246, ADR 0254). A sketch's lines meet at numbered points, so two lines
  // crossing at a place with no number most likely carry a misread number (an upside-down 20 read as 10 that also exists). Asked about,
  // never corrected; at most five, so a badly read sketch doesn't bury the rest.
  // Dashed lines (roof edges, proposed lines) can pass over others, so they're left out; each line's legs and box are built once, pairs
  // whose boxes are apart are skipped, and the work is capped, so a drawing at its limits stays quick.
  const solid = lines
    .filter((l) => l.line.style !== "dashed" && l.proposal)
    .map((l) => {
      const pts = l.closes && l.points.length > 2 ? [...l.points, l.points[0]!] : l.points;
      const legs = pts.slice(1).map((q, i) => [pts[i]!, q] as const);
      return { l, legs, box: [Math.min(...pts.map((p) => p.e)), Math.min(...pts.map((p) => p.n)), Math.max(...pts.map((p) => p.e)), Math.max(...pts.map((p) => p.n))] as const };
    });
  const asked = new Set<string>();
  const crossed: [LineRef, LineRef][] = [];
  let crossings = 0;
  let work = 0;
  for (let i = 0; i < solid.length && crossings < 5 && work < 200_000; i++) {
    for (let j = i + 1; j < solid.length && crossings < 5 && work < 200_000; j++) {
      const [sx, sy] = [solid[i]!, solid[j]!];
      const [x, y] = [sx.l, sy.l];
      // The same line read twice, or a pair already asked about, isn't asked again.
      const pair = [x.proposal!.id, y.proposal!.id].sort().join("|");
      if (x.proposal!.id === y.proposal!.id || asked.has(pair)) continue;
      if (sx.box[2] < sy.box[0] || sy.box[2] < sx.box[0] || sx.box[3] < sy.box[1] || sy.box[3] < sx.box[1]) continue;
      work += sx.legs.length * sy.legs.length;
      if (!sx.legs.some(([a, b]) => sy.legs.some(([c, d]) => crossesAway(a, b, c, d)))) continue;
      asked.add(pair);
      crossings++;
      const doubtful = [x, y].filter((l) => !l.line.certain);
      const about = ownerOf(doubtful[0] ?? x);
      if (about?.kind === "building") {
        about.evidence.push(`Its walls include the line through ${list(ids((doubtful[0] ?? x).points))}, which crosses another where no number is: one of their numbers may be misread.`);
        about.level = "check";
      }
      ask(
        [x.line.id, y.line.id],
        x.line.file,
        `The line through ${list(ids(x.points))} crosses the line through ${list(ids(y.points))} in the survey, at a place with no number.`,
        [
          "A sketch's lines meet at numbered points, so one of their numbers may be misread. Check them on the sketch, and correct or remove the line on the Lots step.",
          ...(doubtful.length === 2 ? ["Both were read with doubt."] : doubtful.length === 1 ? [`The line through ${list(ids(doubtful[0]!.points))} was read with doubt.`] : []),
        ],
        // Both lines are named: the misread number may be in either (stage 295).
        { ...(about ? { item: about.id, answeredBy: "confirm" as const } : {}), lines: [x.proposal!.id, y.proposal!.id] },
      );
      crossed.push([x, y]);
    }
  }

  // ---- Numbers written where another point would be (stage 247, ADR 0255), by the fit of where the other numbers are written. Asked
  // about; the lot or the line that uses the number answers it when confirmed or corrected.
  const lotIds = new Set(lot ? [...lot.corners, ...lot.onSides].map((p) => p.pointId) : []);
  // Once per number (two photos of one sketch can raise it twice), and only where the number is used by the lot or a line: a number
  // nothing on the plan uses is left to the sketch report, where it's listed first.
  const seenNumbers = new Set<string>();
  const misplaced = misplacedNumbers(options.placed ?? [], points).filter((m) => {
    const key = m.pointId ?? m.label;
    if (seenNumbers.has(key)) return false;
    seenNumbers.add(key);
    return true;
  });
  let placeQuestions = 0;
  for (const m of misplaced) {
    const uses = lot && m.pointId && lotIds.has(m.pointId) ? lot : ownerOf(lines.find((l) => l.proposal && m.pointId && l.points.some((p) => p.pointId === m.pointId)));
    if (!uses) continue;
    // Written again at its own point's place (stage 254): that one is the point's, so this one is most likely another number misread as
    // it. Said on what uses the number, not asked.
    if (m.alsoAtOwn) {
      if (uses.kind !== "lot") uses.evidence.push(`${m.label} is also written on the sketch beside where ${m.likely} would be; the ${m.label} written at its own point was taken.`);
      continue;
    }
    if (uses.kind === "building") {
      uses.evidence.push(`Its corner ${m.label} may be misread: it's written on the sketch ${m.likelyWritten ? `far from where point ${m.label} would be` : `where point ${m.likely} would be`}.`);
      uses.level = "check";
    }
    if (placeQuestions >= 5) continue;
    placeQuestions++;
    // One press is offered only when it's plain: the other point's own number isn't written, exactly one surveyed point has that number,
    // and the reading is known, so the press corrects that reading and no other.
    const offer = !m.likelyWritten && m.id !== undefined && points.filter((p) => p.pointId === m.likely).length === 1;
    ask(
      uses.from,
      m.file,
      m.likelyWritten
        ? `The number read as ${m.label} is written on the sketch far from where point ${m.label} would be, beside where ${m.likely} is written, going by where the other numbers are written.`
        : `The number read as ${m.label} is written on the sketch where point ${m.likely} would be, going by where the other numbers are written.`,
      [
        offer
          ? `It may be ${m.likely}, misread. A sketch isn't drawn to scale, so this only asks: check the number on the sketch, and if it's ${m.likely}, use ${m.likely} for it in one press on the Plan step, and what it drew is redrawn.`
          : `${m.likelyWritten ? "It may be misread" : `It may be ${m.likely}, misread`}. A sketch isn't drawn to scale, so this only asks: check the number on the sketch, and correct the plan on the Lots step if it's wrong.`,
        "Nothing was changed.",
      ],
      {
        item: uses.id,
        answeredBy: "confirm",
        ...(offer ? { suggest: { file: m.file, reading: m.id!, label: m.label, to: m.likely } } : {}),
        // Every line through the doubted number bears on it, whichever item answers it (stage 295 review): none is settled until then.
        ...(m.pointId ? { lines: lines.filter((l) => l.proposal && l.points.some((p) => p.pointId === m.pointId)).map((l) => l.proposal!.id) } : {}),
      },
    );
  }

  // The lot's own card says what speaks against it, so confirming it is never blind to a doubt raised elsewhere.
  if (lot) {
    // A line is the lot's when the lot was built from it, or (for a lot written as an area) when it runs between two of its points.
    const ofLot = (l: LineRef) => lot!.from.includes(l.line.id) || l.points.filter((p) => lotIds.has(p.pointId)).length >= 2;
    for (const [x, y] of crossed) {
      if (ofLot(x) || ofLot(y))
        lot.evidence.push(`Its outline uses the line through ${list(ids(x.points))} or ${list(ids(y.points))}, which cross each other where no number is: one of their numbers may be misread.`);
    }
    for (const m of misplaced)
      if (m.pointId && lotIds.has(m.pointId))
        lot.evidence.push(
          m.alsoAtOwn
            ? `Its corner ${m.label} is also written on the sketch beside where ${m.likely} would be; the ${m.label} written at its own point was taken.`
            : `Its corner ${m.label} may be misread: it's written on the sketch ${m.likelyWritten ? `far from where point ${m.label} would be` : `where point ${m.likely} would be`}.`,
        );
    // A line of the lot drawn straight past a number written twice (stage 308 review): said on the lot's card too.
    for (const l of lines) {
      const said = l.proposal ? straightened.get(l.proposal.id) : undefined;
      if (said && ofLot(l)) {
        lot.evidence.push(`Its outline uses a line read past a number: ${said}`);
        lot.level = "check";
      }
    }
    if (lot.evidence.some((e) => e.includes("may be misread"))) lot.level = "check";
  }
  // ---- Square corners without numbers (stage 262, ADR 0270): squared to the longest surveyed line at either of their points, as a
  // surveyor squares an outline off the wall it stands against. Without one, the line stays straight between them, and that's asked.
  const corners: SquareCornerProposal[] = [];
  if (squares.length > 0) {
    const polylines = proposals.flatMap((p): SurveyPoint[][] =>
      p.kind === "lot" ? [[...p.corners, p.corners[0]!]] : p.kind === "building" ? [[...p.points, p.points[0]!]] : p.kind === "line" ? [p.closed ? [...p.points, p.points[0]!] : p.points] : p.kind === "road" ? [p.edgeA, p.edgeB] : [],
    );
    for (const s of squares) {
      const cid = cornerId(s.a.id, s.b.id);
      const existing = corners.find((c) => c.id === cid);
      if (existing) {
        if (!existing.sketch.includes(s.line.id)) existing.sketch.push(s.line.id);
        continue;
      }
      const ref = squareReference(s.a, s.b, polylines);
      if (!ref) {
        ask([s.line.id], s.line.file, `A corner drawn square between ${s.a.pointId} and ${s.b.pointId} wasn't surveyed, and no surveyed line at either point shows which way it's square, so it's drawn straight between them.`, ["Survey the corner, or add it in the editor."]);
        continue;
      }
      corners.push({ id: cid, kind: "square", ...ref, between: [s.a.id, s.b.id], sketch: [s.line.id], file: s.line.file });
    }
    // A lot's corners are surveyed: where the lot runs straight between two of its corners that the sketch joins round a square corner,
    // its area leaves that corner's land out. Asked, never guessed.
    const lotP = proposals.find((p): p is LotProposal => p.kind === "lot");
    if (lotP) {
      const ring = lotP.corners.map((p) => p.id);
      for (const s of squares) {
        const i = ring.indexOf(s.a.id);
        const j = ring.indexOf(s.b.id);
        if (i < 0 || j < 0 || (Math.abs(i - j) !== 1 && Math.abs(i - j) !== ring.length - 1)) continue;
        ask([s.line.id], s.line.file, `The sketch turns a square corner that wasn't surveyed between ${s.a.pointId} and ${s.b.pointId}, where the lot runs straight between its corners: the lot's area leaves that corner's land out.`, ["A lot's corners are surveyed points: survey the corner, or confirm the lot as drawn on the Lots step."], { item: lotP.id, answeredBy: "confirm" });
      }
    }
  }
  return { proposals, ...(corners.length > 0 ? { corners } : {}), questions, matches };

  /**
   * The one area the sketch's lines close round that holds an area's label where it's written on the photo, and every corner the area
   * names; null when none or more than one does, when the label's place wasn't read, or when too few numbers place the photo. The whole
   * lot is never a building's area.
   */
  function labelledFace(a: SketchArea, named: readonly SurveyPoint[], all: readonly Face[]): Face | null {
    const at = (options.labels ?? []).filter((x) => x.file === a.file && x.text.trim() === a.label.trim());
    if (!lot || at.length === 0 || all.length === 0) return null;
    const place = photoPlaces(options.placed ?? [], points, a.file);
    if (!place) return null;
    const hits = all.filter((f) => named.every((p) => f.points.some((q) => q.id === p.id)) && (!lot || f.areaM2 < lot.areaM2 * 0.95) && at.every((w) => within(w, f.points.map(place))));
    return hits.length === 1 ? hits[0]! : null;
  }

  /**
   * One short stroke the read missed (stage 303): from a line's loose end to another number the sketch draws, at most JOIN_MAX_M away on
   * the ground, that closes a house's label round a room holding nothing else the sketch draws. The shortest such join is offered as a
   * question, for the surveyor to make in a press; none when there's none, or the shortest two are as short as each other.
   */
  function offerJoin(a: SketchArea, named: readonly SurveyPoint[], why: string): boolean {
    // Only where a room could be found at all: a lot, and the label's place on a photo the numbers place.
    if (!lot || !(options.labels ?? []).some((x) => x.file === a.file && x.text.trim() === a.label.trim()) || !photoPlaces(options.placed ?? [], points, a.file)) return false;
    joinTries ??= tryJoins();
    const found: { from: SurveyPoint; to: SurveyPoint; metres: number; face: Face }[] = [];
    const clean = (face: Face | null) => (face && holdsDrawn(face.points, new Set(face.points.map((x) => x.id))).length === 0 ? face : null);
    // A stroke offered is a side of the room: its ends next to each other on its outline (stage 304 review).
    const sideOf = (t: JoinTry, f: Face) => f.points.some((p, i) => {
      const q = f.points[(i + 1) % f.points.length]!;
      return (p.id === t.from.id && q.id === t.to.id) || (p.id === t.to.id && q.id === t.from.id);
    });
    for (const t of joinTries.single) {
      const face = clean(labelledFace(a, named, t.faces));
      if (face && sideOf(t, face)) found.push({ from: t.from, to: t.to, metres: t.metres, face });
    }
    found.sort((x, y) => x.metres - y.metres);
    let pairs: { from: SurveyPoint; to: SurveyPoint; metres: number }[] = [];
    let face: Face | null = null;
    if (found[0] && !(found[1] && found[1].metres - found[0].metres < 0.05)) {
      pairs = [found[0]];
      face = found[0].face;
    } else if (!found[0] && joinTries.together) {
      // No one stroke closes it, but each loose end's nearest stroke together does (stage 304: 3 to 2 and 14 to 15, both missed). Only
      // the strokes that are sides of the room are offered.
      const room = clean(labelledFace(a, named, joinTries.together.faces));
      if (room) {
        const kept = joinTries.together.pairs.filter((t) => sideOf(t, room));
        // The room with only those strokes must be the same room: what's offered is what closes it.
        const again = kept.length > 0 ? clean(labelledFace(a, named, joinTries.facesWith(kept))) : null;
        if (again && again.points.map((p) => p.id).join() === room.points.map((p) => p.id).join() && kept.every((t) => sideOf(t, again))) {
          pairs = kept;
          face = again;
        }
      }
    }
    if (!face || pairs.length === 0) return false;
    const outline = face.points.map((p) => p.pointId);
    const said = pairs.map((p) => ({ from: p.from.pointId, to: p.to.pointId, metres: p.metres }));
    // Its answer is kept under its key, which the plan holds to 120 characters.
    if (joinKey(said).length > 120) return false;
    // One offer for the same joins, however many labels name the house (stage 304: "ගෙය" read twice and "ගෙදර" once beside one room).
    if (questions.some((q) => q.join && joinKey(q.join.pairs) === joinKey(said))) return true;
    const apart = said.length === 1 ? `Joined from ${said[0]!.from} to ${said[0]!.to}, ${m(said[0]!.metres)} apart` : `Joined ${list(said.map((p) => `from ${p.from} to ${p.to} (${m(p.metres)} apart)`))}`;
    ask([a.id], a.file, `"${a.label}" is written on the sketch (${why}), but the lines round it don't close round it alone. ${apart}, they close round ${list(outline)} (${face.areaM2.toFixed(2)} m²). ${said.length === 1 ? "Is that wall" : "Are those walls"} drawn on your sketch?`, [
      "If so, join them in one press, and the building is drawn round it, for you to confirm. If not, give its corners on the Lots step.",
    ], { join: { file: a.file, pairs: said, outline, areaM2: face.areaM2 } });
    return true;
  }

  /**
   * The joins worth trying (stage 303): from a line's loose end to another number the sketch draws, at most JOIN_MAX_M apart, not already
   * joined, the nearest 25, each with the rooms the lines make with it. A number with a space, a bar or a plus in it can't be joined in a press.
   */
  function tryJoins(): JoinTries {
    const runs = lines.filter((l) => l.proposal && l.kind !== "road" && l.line.style !== "dashed");
    const degree = new Map<string, number>();
    for (const l of runs) for (const p of [l.points[0]!, l.points.at(-1)!]) if (!l.closes) degree.set(p.id, (degree.get(p.id) ?? 0) + 1);
    const pressable = (p: SurveyPoint) => /^[^\s|+]{1,32}$/.test(p.pointId);
    const loose = [...new Map(runs.flatMap((l) => (l.closes ? [] : [l.points[0]!, l.points.at(-1)!])).map((p) => [p.id, p])).values()].filter((p) => degree.get(p.id) === 1 && pressable(p));
    const drawnPts = [...new Map(runs.flatMap((l) => l.points).map((p) => [p.id, p])).values()].filter(pressable);
    const joined = (p: SurveyPoint, q: SurveyPoint) => runs.some((l) => l.points.some((x, i) => i > 0 && ((x.id === p.id && l.points[i - 1]!.id === q.id) || (x.id === q.id && l.points[i - 1]!.id === p.id))));
    const pairs: { from: SurveyPoint; to: SurveyPoint; metres: number }[] = [];
    for (const p of loose)
      for (const q of drawnPts) {
        const metres = distance(p, q);
        if (q.id === p.id || metres > JOIN_MAX_M || joined(p, q) || pairs.some((f) => f.from.id === q.id && f.to.id === p.id)) continue;
        pairs.push({ from: p, to: q, metres });
      }
    pairs.sort((x, y) => x.metres - y.metres);
    const base = runs.map((l) => ({ points: l.points, closed: l.closes }));
    const facesWith = (strokes: readonly JoinTry[]) => facesOf([...base, ...strokes.map((t) => ({ points: [t.from, t.to], closed: false }))], onLine, undefined, "drop");
    const single = pairs.slice(0, 25).map((t) => ({ ...t, faces: facesWith([t]) }));
    // Each loose end's nearest stroke, all together (stage 304): at most six, tried once.
    const nearest: JoinTry[] = [];
    for (const t of pairs) if (!nearest.some((u) => u.from.id === t.from.id || u.from.id === t.to.id || u.to.id === t.from.id)) nearest.push(t);
    nearest.splice(6);
    const together = nearest.length >= 2 ? { pairs: nearest, faces: facesWith(nearest) } : null;
    return { single, together, facesWith };
  }

  /**
   * The surveyed points the sketch draws something at (a line runs through it, or a symbol stands on it) that lie inside a face, off its
   * outline and its sides: what a room shouldn't hold (stage 303).
   */
  function holdsDrawn(ring: readonly SurveyPoint[], onRing: ReadonlySet<string>): SurveyPoint[] {
    const drawnAt = new Map<string, SurveyPoint>();
    for (const l of lines) if (l.proposal) for (const p of l.points) drawnAt.set(p.id, p);
    for (const p of proposals) if (p.kind === "symbol") drawnAt.set(p.point.id, p.point);
    const sides = ring.map((p, i) => [p, ring[(i + 1) % ring.length]!] as const);
    return [...drawnAt.values()].filter((p) => !onRing.has(p.id) && inside(p, ring) && sides.every(([a, b]) => pointSegmentDistance(p, a, b) > onLine));
  }

  /** Whether a side of a face's outline lies along a leg of a line: both its ends on that leg, as when a wall's end joins it partway. */
  function legsAlong(l: LineRef, ring: readonly SurveyPoint[]): boolean {
    const pts = l.closes && l.points.length > 2 ? [...l.points, l.points[0]!] : l.points;
    const legs = pts.slice(1).map((q, k) => [pts[k]!, q] as const);
    return ring.some((r, i) => {
      const s = ring[(i + 1) % ring.length]!;
      return legs.some(([p, q]) => pointSegmentDistance(r, p, q) <= onLine && pointSegmentDistance(s, p, q) <= onLine);
    });
  }

  /**
   * Lines that could be a named road's far side, each with the lot side facing it. A far line touches neither the lot nor its inside,
   * is at least 3 m long, and runs alongside one of the lot's sides (within 20°), 2 to 20 m off, past that side's middle. It lies outside
   * that side, judged by which way round the lot's outline runs (never by its centre, which a concave lot can lie outside), and neither
   * it nor the way across to it crosses the lot.
   */
  function roadCandidates(lotP: LotProposal): RoadCandidate[] {
    const ring = lotP.corners;
    const onLot = new Set([...lotP.corners, ...lotP.onSides].map((p) => p.id));
    const inward = Math.sign(signedArea(ring));
    const found: RoadCandidate[] = [];
    for (const l of lines) {
      if (setAsideRefs.has(l) || l.line.style === "dashed" || l.points.length < 2 || l.points.some((p) => onLot.has(p.id) || inside(p, ring))) continue;
      if (l.points.slice(1).reduce((s, q, i) => s + distance(l.points[i]!, q), 0) < 3) continue;
      if (l.points.slice(1).some((q, i) => crossesLot(ring, l.points[i]!, q, []))) continue;
      const fh = heading(l.points[0]!, l.points.at(-1)!);
      for (let i = 0; i < ring.length; i++) {
        const [a, b] = [ring[i]!, ring[(i + 1) % ring.length]!];
        if (!alongside(heading(a, b), fh, 20)) continue;
        const [da, db] = [polyOff(a, l.points), polyOff(b, l.points)];
        if (Math.min(da, db) < 2 || Math.max(da, db) > 20) continue;
        if (l.points.some((p) => Math.sign(orient(a, b, p)) !== -inward)) continue;
        const mid = { e: (a.e + b.e) / 2, n: (a.n + b.n) / 2 };
        const t = along(mid, l.points[0]!, l.points.at(-1)!);
        if (t < 0 || t > 1) continue;
        // The way across, from the side's ends and middle to the far line, stays off the lot.
        const prev = (i - 1 + ring.length) % ring.length;
        const next = (i + 1) % ring.length;
        if (crossesLot(ring, a, foot(a, l.points), [prev, i]) || crossesLot(ring, b, foot(b, l.points), [i, next]) || crossesLot(ring, mid, foot(mid, l.points), [i])) continue;
        found.push({ far: l, a, b, d: (da + db) / 2 });
      }
    }
    return found;
  }

  /**
   * The road between the lot's side and the far line across from it. Its near side is that side, carried on at each end by a drawn line
   * that leaves the lot (never into it or across it) running alongside the far side at
   * a road's distance: the neighbours' walls along the road. Every point is a surveyed one; its width is measured.
   */
  function roadBetween(lotP: LotProposal, name: string, pick: RoadCandidate, unnamed?: string): RoadProposal | null {
    const ring = lotP.corners;
    const onLot = new Set([...lotP.corners, ...lotP.onSides].map((p) => p.id));
    const { far, a, b } = pick;
    const fh = heading(far.points[0]!, far.points.at(-1)!);
    const corner = (p: SurveyPoint) => ring.findIndex((q) => q.id === p.id);
    const sidesAt = (p: SurveyPoint) => {
      const k = corner(p);
      return k < 0 ? [] : [k, (k - 1 + ring.length) % ring.length];
    };
    const carried = (end: SurveyPoint, before: boolean): SurveyPoint[] => {
      for (const x of lines) {
        if (x === far || setAsideRefs.has(x) || x.line.style === "dashed") continue;
        const k = x.points.findIndex((p) => p.id === end.id);
        // From the end on along the line either way: a line ending there, or a boundary passing through it and running on (stage 321).
        for (const run of k < 0 ? [] : [x.points.slice(k + 1), x.points.slice(0, k).reverse()]) {
        if (run.length === 0 || run.some((p) => onLot.has(p.id) || inside(p, ring))) continue;
        if ([end, ...run].slice(1).some((q, i) => crossesLot(ring, [end, ...run][i]!, q, i === 0 ? sidesAt(end) : []))) continue;
        if (!alongside(heading(end, run.at(-1)!), fh, 25)) continue;
        if (run.some((p) => polyOff(p, far.points) < 2 || polyOff(p, far.points) > 20)) continue;
        if (!run.every((p) => (before ? along(p, a, b) < 0 : along(p, a, b) > 1))) continue;
        return run;
        }
      }
      return [];
    };
    const edgeA = [...carried(a, true).reverse(), a, b, ...carried(b, false)];
    // The far side runs the same way as the near side.
    const same = (edgeA.at(-1)!.e - edgeA[0]!.e) * (far.points.at(-1)!.e - far.points[0]!.e) + (edgeA.at(-1)!.n - edgeA[0]!.n) * (far.points.at(-1)!.n - far.points[0]!.n) >= 0;
    const edgeB = same ? [...far.points] : [...far.points].reverse();
    const width = roadWidth(edgeA, edgeB);
    if (!width || width.minM < 2 || width.maxM > 20 || width.maxM - width.minM > 2) return null;
    const ft = (v: number) => (v / 0.3048).toFixed(1);
    const extra = edgeA.length > 2 ? ", carried on by the lines drawn from its ends" : "";
    return {
      kind: "road",
      id: itemId("road", [...edgeA.map((p) => p.id), "/", ...edgeB.map((p) => p.id)]),
      from: [far.line.id],
      file: far.line.file,
      evidence: [
        name ? `"${name}" is written on the sketch, naming a road.` : unnamed ? unnamed : `A gate is written in the lot's side from ${a.pointId} to ${b.pointId}, and a gate opens onto a road or a path: no name is read for it.`,
        `Its near side runs along ${list(ids(edgeA))}: the lot's side from ${a.pointId} to ${b.pointId}${extra}. Its far side runs along ${list(ids(edgeB))}, drawn across from it.`,
        `Between them it measures ${m(width.minM)} to ${m(width.maxM)} (${ft(width.minM)} to ${ft(width.maxM)} ft), from the surveyed points.`,
      ],
      level: "check",
      name,
      edgeA,
      edgeB,
      widthM: { min: width.minM, max: width.maxM },
    };
  }

  function lotProposal(ring: SurveyPoint[], from: string[], file: string, label: string, evidence: string[]): LotProposal {
    // The corners are where the outline turns; points on its straight sides stay on the walls that run through them.
    const kept = cornerIndexes(ring, true, onLine);
    const shape = kept.map((i) => ring[i]!);
    const sides = sideOffsets(ring, kept, true);
    const onSides = sides.map((x) => ring[x.i]!);
    const areaM2 = area(shape);
    const id = itemId("lot", shape.map((p) => p.id));
    const ev = [...evidence, `Its corners, where it turns (each more than ${m(onLine)} off the straight line between its neighbours): ${list(ids(shape))}.`];
    if (sides.length > 0) ev.push(`${list(ids(onSides))} lie${onSides.length === 1 ? "s" : ""} on its sides, within ${m(Math.max(...sides.map((x) => x.off)))}.`);
    ev.push(`Its area from the coordinates is ${areaM2.toFixed(2)} m².`);
    // A point between the two tolerances could be a corner the boundary turns at: asked, with what the area would be.
    for (const x of sides.filter((y) => y.off > tight)) {
      const withIt = area([...kept, x.i].sort((p, q) => p - q).map((i) => ring[i]!));
      ask(from, file, `${ring[x.i]!.pointId} lies ${m(x.off)} off the lot's side from ${ring[x.a]!.pointId} to ${ring[x.b]!.pointId}: it was taken as a point on that side, not a corner.`, [
        `As a corner, the lot's area would be ${withIt.toFixed(2)} m² (${Math.abs(withIt - areaM2).toFixed(2)} m² ${withIt > areaM2 ? "more" : "less"}). If the boundary turns at it, add it to the lot's corners on the Lots step.`,
      ], { item: id, answeredBy: "confirm" });
    }
    if (options.statedM2) {
      const diff = ((areaM2 - options.statedM2) / options.statedM2) * 100;
      ev.push(`The stated extent is ${options.statedM2.toFixed(2)} m²: the outline is ${Math.abs(diff).toFixed(1)}% ${diff > 0 ? "larger" : "smaller"}. The outline wasn't chosen to match it.`);
      const round = roundPerches(options.statedM2);
      if (round !== null && roundPerches(areaM2) === null && Math.abs(diff) > 1) ev.push(`The stated extent comes to ${round}.00 perches, a round figure as a deed's extent usually is: it may be the title's extent, not this survey's.`);
    }
    ev.push(...strips(shape));
    return { kind: "lot", id, from, file, evidence: ev, level: "check", label, corners: shape, onSides, areaM2 };
  }
}

