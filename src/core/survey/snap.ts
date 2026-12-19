/**
 * Where a press on the plan lands (stage 365, ADR 0373): on a point, where lines cross, at a side's middle, square to a side, on a line, on
 * the grid, or exactly where it was pressed. Everything is in ground metres, so it's right at any zoom and any scale; how near counts as
 * near is the caller's, in metres for the pixels the finger covers. Nothing here moves a point: it only says where the new one would go.
 *
 * And what is read off the plan without drawing on it: a distance, a bearing, an angle, an area (`measurePath`), and the grid's lines.
 */
import { bearingFromDeltas, parseBearing } from "./angles";
import { densify } from "./arcs";
import { withConstructed } from "./construct";
import type { SurveyDocument } from "./document";
import { area, type Point } from "./geometry";
import { densifyCurve, lotCurves } from "./lotcurves";
import type { SurveyPoint } from "./parcel";

export interface SnapPoint extends Point {
  id: string;
  name: string;
}

/** A straight piece of a drawn line, with what its ends are called; a curve's pieces have no names. */
export interface SnapSegment {
  a: Point;
  b: Point;
  ends?: [string, string];
}

export type SnapKind = "point" | "cross" | "middle" | "square" | "guide" | "line" | "grid" | "free";

/** What a press may be drawn to. The grid is its spacing in metres, or null when presses don't land on it. */
export interface SnapSwitches {
  points: boolean;
  lines: boolean;
  square: boolean;
  grid: number | null;
}

export const SNAP_DEFAULTS: SnapSwitches = { points: true, lines: true, square: true, grid: null };

export interface Snap extends Point {
  kind: SnapKind;
  /** The point it lands on. */
  id?: string;
  /** What it landed on, in words: "Point 12", "Middle of 12 to 13". Empty when it's free. */
  words: string;
  /** Lines to draw so the surveyor sees what it lines up with. */
  guides: [Point, Point][];
}

export interface SnapInput {
  points: readonly SnapPoint[];
  segments: readonly SnapSegment[];
  switches: SnapSwitches;
  /** The place the line being drawn was last at, the one before it, and its first. */
  from?: Point | null;
  before?: Point | null;
  first?: Point | null;
  /** Points never landed on: the one being moved. */
  except?: ReadonlySet<string>;
}

const mm = (v: number) => Math.round(v * 1000) / 1000;
const dist = (a: Point, b: Point) => Math.hypot(b.e - a.e, b.n - a.n);

/** The nearest place on a straight piece, and how far along it, 0 to 1. */
function onSegment(p: Point, s: SnapSegment): { e: number; n: number; t: number; d: number } {
  const [dx, dy] = [s.b.e - s.a.e, s.b.n - s.a.n];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.e - s.a.e) * dx + (p.n - s.a.n) * dy) / len2));
  const at = { e: s.a.e + dx * t, n: s.a.n + dy * t };
  return { ...at, t, d: dist(p, at) };
}

/** Where two straight pieces cross, within both; null when they don't or are parallel. */
function crossing(x: SnapSegment, y: SnapSegment): Point | null {
  const [ax, ay] = [x.b.e - x.a.e, x.b.n - x.a.n];
  const [bx, by] = [y.b.e - y.a.e, y.b.n - y.a.n];
  const den = ax * by - ay * bx;
  if (Math.abs(den) < 1e-9 * Math.hypot(ax, ay) * Math.hypot(bx, by) || den === 0) return null;
  const t = ((y.a.e - x.a.e) * by - (y.a.n - x.a.n) * bx) / den;
  const u = ((y.a.e - x.a.e) * ay - (y.a.n - x.a.n) * ax) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return { e: x.a.e + ax * t, n: x.a.n + ay * t };
}

/** An endless line a press can line up with. */
interface Guide {
  through: Point;
  /** Its direction, one metre long. */
  way: Point;
  words: string;
}

function guidesFor(input: SnapInput): Guide[] {
  const out: Guide[] = [];
  const { from, before, first } = input;
  if (from && before && dist(before, from) > 0.001) {
    const l = dist(before, from);
    const way = { e: (from.e - before.e) / l, n: (from.n - before.n) / l };
    out.push({ through: from, way: { e: -way.n, n: way.e }, words: "Square to the last side" });
    out.push({ through: from, way, words: "Straight on from the last side" });
  }
  if (from) {
    out.push({ through: from, way: { e: 1, n: 0 }, words: "Due east or west" });
    out.push({ through: from, way: { e: 0, n: 1 }, words: "Due north or south" });
  }
  if (first && from && dist(first, from) > 0.001) {
    out.push({ through: first, way: { e: 1, n: 0 }, words: "Level with the first point" });
    out.push({ through: first, way: { e: 0, n: 1 }, words: "In line with the first point, north to south" });
    // The place that makes a right angle at both ends of the side being closed.
    if (before && dist(before, from) > 0.001) {
      const l = dist(before, from);
      out.push({ through: first, way: { e: (from.e - before.e) / l, n: (from.n - before.n) / l }, words: "Level with the last side, from the first point" });
    }
  }
  return out;
}

const onGuide = (p: Point, g: Guide): Point & { d: number } => {
  const t = (p.e - g.through.e) * g.way.e + (p.n - g.through.n) * g.way.n;
  const at = { e: g.through.e + g.way.e * t, n: g.through.n + g.way.n * t };
  return { ...at, d: dist(p, at) };
};

function meetGuides(a: Guide, b: Guide): Point | null {
  const den = a.way.e * b.way.n - a.way.n * b.way.e;
  if (Math.abs(den) < 0.02) return null;
  const t = ((b.through.e - a.through.e) * b.way.n - (b.through.n - a.through.n) * b.way.e) / den;
  return { e: a.through.e + a.way.e * t, n: a.through.n + a.way.n * t };
}

/**
 * Where a press at `at` lands, with `reach` metres counting as near. A point wins over everything, since a line that should end at a point
 * must end at that point; then the exact places on lines; then lining up with the side before; then anywhere on a line; then the grid.
 */
export function snapTo(at: Point, reach: number, input: SnapInput): Snap {
  const { switches } = input;
  const land = (kind: SnapKind, p: Point, words: string, guides: [Point, Point][] = [], id?: string): Snap => ({ kind, e: mm(p.e), n: mm(p.n), words, guides, ...(id ? { id } : {}) });
  if (switches.points) {
    let best: { p: SnapPoint; d: number } | null = null;
    for (const p of input.points) {
      if (input.except?.has(p.id)) continue;
      const d = dist(at, p);
      if (d <= reach && (!best || d < best.d)) best = { p, d };
    }
    // The point itself, at its own full coordinates.
    if (best) return { kind: "point", e: best.p.e, n: best.p.n, id: best.p.id, words: `Point ${best.p.name}`, guides: [] };
  }
  const near = switches.lines ? input.segments.filter((s) => onSegment(at, s).d <= reach) : [];
  if (near.length > 0) {
    const spots: { p: Point; d: number; kind: SnapKind; words: string; guides: [Point, Point][] }[] = [];
    const some = near.slice(0, 24);
    for (let i = 0; i < some.length; i++)
      for (let j = i + 1; j < some.length; j++) {
        const c = crossing(some[i]!, some[j]!);
        if (c) spots.push({ p: c, d: dist(at, c), kind: "cross", words: "Where two lines cross", guides: [] });
      }
    for (const s of some) {
      if (s.ends) {
        const mid = { e: (s.a.e + s.b.e) / 2, n: (s.a.n + s.b.n) / 2 };
        spots.push({ p: mid, d: dist(at, mid), kind: "middle", words: `Middle of ${s.ends[0]} to ${s.ends[1]}`, guides: [] });
      }
      if (input.from && switches.square) {
        const foot = onSegment(input.from, s);
        if (foot.t > 0 && foot.t < 1 && foot.d > 0.001) spots.push({ p: foot, d: dist(at, foot), kind: "square", words: s.ends ? `Square to ${s.ends[0]} to ${s.ends[1]}` : "Square to the line", guides: [[input.from, foot]] });
      }
    }
    const best = spots.filter((x) => x.d <= reach).sort((x, y) => x.d - y.d)[0];
    if (best) return land(best.kind, best.p, best.words, best.guides);
  }
  if (switches.square) {
    const guides = guidesFor(input)
      .map((g) => ({ g, at: onGuide(at, g) }))
      .filter((x) => x.at.d <= reach);
    if (guides.length > 0) {
      const draw = (g: Guide, to: Point): [Point, Point] => [g.through, to];
      // Two at once: square to the last side and level with the first point closes a rectangle.
      for (let i = 0; i < guides.length; i++)
        for (let j = i + 1; j < guides.length; j++) {
          const p = guides[i]!.g.through === guides[j]!.g.through ? null : meetGuides(guides[i]!.g, guides[j]!.g);
          if (p && dist(at, p) <= reach) return land("guide", p, `${guides[i]!.g.words}, and ${guides[j]!.g.words.charAt(0).toLowerCase()}${guides[j]!.g.words.slice(1)}`, [draw(guides[i]!.g, p), draw(guides[j]!.g, p)]);
        }
      const one = guides.reduce((a, b) => (b.at.d < a.at.d ? b : a));
      // Where it meets a line near the press: lined up, and on the line.
      for (const s of near) {
        const far = Math.max(dist(one.g.through, s.a), dist(one.g.through, s.b)) + reach;
        const c = crossing({ a: { e: one.g.through.e - one.g.way.e * far, n: one.g.through.n - one.g.way.n * far }, b: { e: one.g.through.e + one.g.way.e * far, n: one.g.through.n + one.g.way.n * far } }, s);
        if (c && dist(at, c) <= reach) return land("guide", c, `${one.g.words}, on the line`, [draw(one.g, c)]);
      }
      return land("guide", one.at, one.g.words, [draw(one.g, one.at)]);
    }
  }
  if (near.length > 0) {
    const best = near.map((s) => ({ s, at: onSegment(at, s) })).reduce((a, b) => (b.at.d < a.at.d ? b : a));
    return land("line", best.at, best.s.ends ? `On the line ${best.s.ends[0]} to ${best.s.ends[1]}` : "On the line");
  }
  if (switches.grid && switches.grid > 0) return land("grid", { e: Math.round(at.e / switches.grid) * switches.grid, n: Math.round(at.n / switches.grid) * switches.grid }, "On the grid");
  return land("free", at, "");
}

/** Every point of the plan a press can land on: the surveyed ones, and those drawn or worked out, but not where words merely start. */
export function snapPoints(doc: SurveyDocument, points: readonly SurveyPoint[]): SnapPoint[] {
  const anchors = wordAnchors(doc);
  return withConstructed(points, doc).flatMap((p) => (anchors.has(p.id) ? [] : [{ id: p.id, name: p.pointId, e: p.e, n: p.n }]));
}

/** Drawn points that only say where words on the plan start: never drawn, never landed on, never one of the plan's points. */
export function wordAnchors(doc: SurveyDocument): Set<string> {
  const used = new Set([...doc.features.flatMap((f) => f.points), ...doc.lots.flatMap((l) => l.points), ...doc.roads.flatMap((r) => [...r.edgeA, ...r.edgeB]), ...(doc.dimensions ?? []).flatMap((d) => [d.from, d.to]), ...(doc.texts ?? []).flatMap((t) => (t.along ? [t.at, t.along] : []))]);
  const starts = new Set((doc.texts ?? []).map((t) => t.at));
  return new Set((doc.constructed ?? []).flatMap((c) => (c.kind === "drawn" && !c.own && starts.has(c.id) && !used.has(c.id) ? [c.id] : [])));
}

/** The plan's drawn lines as straight pieces on the ground: what's on a hidden layer isn't landed on. */
export function snapSegments(doc: SurveyDocument, points: readonly SurveyPoint[]): SnapSegment[] {
  const all = new Map(withConstructed(points, doc).map((p) => [p.id, p]));
  const out: SnapSegment[] = [];
  const pieces = (line: readonly Point[]) => {
    for (let k = 1; k < line.length; k++) out.push({ a: line[k - 1]!, b: line[k]! });
  };
  const sides = (ids: readonly string[], closed: boolean, skip: (leg: number) => boolean) => {
    const n = ids.length;
    for (let k = 0; k < (closed && n > 2 ? n : n - 1); k++) {
      const [a, b] = [all.get(ids[k]!), all.get(ids[(k + 1) % n]!)];
      if (a && b && !skip(k)) out.push({ a, b, ends: [a.pointId, b.pointId] });
    }
  };
  if (doc.layers.BOUNDARY.visible)
    for (const l of doc.lots) {
      const ring = l.points.map((id) => all.get(id)).filter((p): p is SurveyPoint => Boolean(p));
      const curves = l.arcs && ring.length === l.points.length && ring.length >= 3 ? lotCurves(ring, l.arcs).curves : [];
      const n = l.points.length;
      const curved = new Set(curves.flatMap((c) => Array.from({ length: c.to - c.from }, (_, k) => (c.from + k) % n)));
      sides(l.points, true, (k) => curved.has(k));
      for (const c of curves) pieces(densifyCurve(ring, c, 0.02));
    }
  for (const f of doc.features) {
    if (!doc.layers[f.layer].visible) continue;
    const runs = f.arcs ?? [];
    sides(f.points, f.closed, (k) => runs.some((r) => k >= r.from && k < r.to));
    const line = f.points.map((id) => all.get(id));
    if (runs.length > 0 && line.every((p): p is SurveyPoint => Boolean(p))) for (const r of runs) pieces(densify(line.slice(r.from, r.to + 1), [{ from: 0, to: r.to - r.from }], 0.02));
  }
  if (doc.layers.ROADS.visible) for (const r of doc.roads) for (const edge of [r.edgeA, r.edgeB]) sides(edge, false, () => false);
  return out;
}

// ---- Typed places -------------------------------------------------------------------------------------------------------------------------

/** A number as a surveyor types it, in metres: digits with a full stop, spaces between thousands allowed, never a comma (it could be either mark). */
export function typedMetres(text: string): number | null {
  const t = text.trim().replace(/(\d)\s(?=\d{3}(?:\D|$))/g, "$1");
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null;
}

/** A place from a distance and a bearing typed from another, or why not. */
export function placeAlong(from: Point, distance: string, bearing: string): { e: number; n: number } | { problem: string } {
  const m = typedMetres(distance);
  if (m === null || m <= 0) return { problem: "Give the distance in metres, such as 12.50." };
  const b = parseBearing(bearing);
  if (!b) return { problem: "Give the bearing as 123 45 10, 123.7528 or N 45 30 E." };
  const r = (b.degrees * Math.PI) / 180;
  return { e: mm(from.e + m * Math.sin(r)), n: mm(from.n + m * Math.cos(r)) };
}

/** A place from coordinates typed, or why not. */
export function placeAt(e: string, n: string): { e: number; n: number } | { problem: string } {
  const [x, y] = [typedMetres(e), typedMetres(n)];
  return x === null || y === null ? { problem: "Give the easting and the northing in metres, with a full stop for the decimals." } : { e: mm(x), n: mm(y) };
}

// ---- Measuring ------------------------------------------------------------------------------------------------------------------------------

export interface Measured {
  /** The last side: its length and its whole-circle bearing from grid north. */
  last: { distance: number; bearing: number | null } | null;
  /** Every side together. */
  total: number;
  /** The angle at the place before the last, between the side in and the side out, 0 to 180 degrees. */
  angle: number | null;
  /** The area when the places are joined up, from three places on, m²; null when its sides would cross. */
  area: number | null;
}

/** What a path of places measures. Read off the plan: nothing is drawn or kept. */
export function measurePath(path: readonly Point[]): Measured {
  const n = path.length;
  const [a, b, c] = [path[n - 3], path[n - 2], path[n - 1]];
  const last = b && c ? { distance: dist(b, c), bearing: bearingFromDeltas(c.e - b.e, c.n - b.n) } : null;
  let total = 0;
  for (let k = 1; k < n; k++) total += dist(path[k - 1]!, path[k]!);
  let angle: number | null = null;
  if (a && b && c && dist(a, b) > 0.0005 && dist(b, c) > 0.0005) {
    const t = Math.atan2(a.n - b.n, a.e - b.e) - Math.atan2(c.n - b.n, c.e - b.e);
    const d = Math.abs((((t * 180) / Math.PI + 540) % 360) - 180);
    angle = d;
  }
  return { last, total, angle, area: n >= 3 && !crosses(path) ? area(path) : null };
}

function crosses(path: readonly Point[]): boolean {
  const n = path.length;
  const side = (k: number): SnapSegment => ({ a: path[k]!, b: path[(k + 1) % n]! });
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (crossing(side(i), side(j))) return true;
    }
  return false;
}

// ---- The grid ---------------------------------------------------------------------------------------------------------------------------------

/** The spacings offered, metres. */
export const GRID_SPACINGS = [0.5, 1, 2, 5, 10, 20, 50, 100] as const;

/** The spacing that draws lines about `apart` metres apart or a little more: the smallest offered that isn't closer. */
export const gridSpacing = (apart: number): number => GRID_SPACINGS.find((s) => s >= apart) ?? GRID_SPACINGS[GRID_SPACINGS.length - 1]!;

/** The grid's eastings and northings inside bounds; none when there would be more than `max` either way (too close together to read). */
export function gridLines(b: { minE: number; maxE: number; minN: number; maxN: number }, spacing: number, max = 200): { e: number[]; n: number[] } {
  const run = (from: number, to: number) => {
    const [i, j] = [Math.ceil(from / spacing - 1e-9), Math.floor(to / spacing + 1e-9)];
    return j - i + 1 > max || j < i ? [] : Array.from({ length: j - i + 1 }, (_, k) => mm((i + k) * spacing));
  };
  const [e, n] = [run(b.minE, b.maxE), run(b.minN, b.maxN)];
  return e.length === 0 || n.length === 0 ? { e: [], n: [] } : { e, n };
}
