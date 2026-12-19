/**
 * The drawing tools of the plan's sheet (stage 365, ADR 0373): what each takes, place by place, when it's finished, what it draws on the way
 * and what it then adds to the plan (manual.ts does the adding). And what the panel beside the sheet shows of a line: its sides, and where a
 * point is used. Framework free, so the screen only draws what is worked out here.
 */
import { bearingFromDeltas, formatDms, toDms } from "./angles";
import { circleThrough, densify, type ArcRun } from "./arcs";
import type { CodeEntry } from "./codes";
import type { DrawingFeature, SurveyDocument } from "./document";
import type { Point } from "./geometry";
import { addDimension, addLine, addLot, addPoint, addWords, legCount, legEnds, lineOf, lineWords, linesAt, moveLine, placesOf, rectangleOn, LINE_POINTS_MAX, type Edited, type Hand, type LineRef, type Place } from "./manual";
import type { SurveyPoint } from "./parcel";
import { kindOfEntry, LAYER_OF } from "./sketchintel/classify";
import { snapTo, type Snap, type SnapInput, type SnapSegment } from "./snap";

export const DRAW_TOOLS = ["line", "outline", "rectangle", "curve", "lot", "point", "text", "dimension", "measure"] as const;
export type DrawTool = (typeof DRAW_TOOLS)[number];

/** What each tool is called on its button. */
export const TOOL_NAMES: Record<DrawTool, string> = {
  line: "Line",
  outline: "Outline",
  rectangle: "Rectangle",
  curve: "Curve",
  lot: "Lot boundary",
  point: "Point",
  text: "Words",
  dimension: "Dimension",
  measure: "Measure",
};

/** The key that picks each tool while the sheet has the keyboard. V goes back to selecting. */
export const TOOL_KEYS: Record<DrawTool, string> = { line: "L", outline: "O", rectangle: "R", curve: "C", lot: "B", point: "P", text: "T", dimension: "D", measure: "M" };

/** A place given to a tool: a point the plan has, by its id, or a place of its own. */
export interface Put extends Point {
  id?: string;
  /** The point's number or name; empty for a place of its own. */
  name: string;
  how: "placed" | "typed" | "leg";
}

export interface Draft {
  tool: DrawTool;
  places: Put[];
}

/** What a new line is drawn as, kept from one line to the next. */
export interface LineStyle {
  layer: DrawingFeature["layer"];
  code: string;
}

const SAME_M = 0.0005;
const same = (a: Put, b: Put) => (a.id && b.id ? a.id === b.id : Math.hypot(a.e - b.e, a.n - b.n) < SAME_M);

/** How many places finish a tool by themselves; 0 for one the surveyor finishes. */
const TAKES: Record<DrawTool, number> = { line: 0, outline: 0, rectangle: 3, curve: 3, lot: 0, point: 1, text: 1, dimension: 3, measure: 0 };
/** The fewest places a tool the surveyor finishes needs. */
const NEEDS: Record<DrawTool, number> = { line: 2, outline: 3, rectangle: 3, curve: 3, lot: 3, point: 1, text: 1, dimension: 2, measure: 0 };

export const canFinish = (d: Draft): boolean => d.tool !== "measure" && d.places.length >= NEEDS[d.tool];

/**
 * The draft with one more place, and whether that finishes it. The last place again finishes a line, as a second tap does in any drawing
 * program; the first place again closes it. A place given twice in a row is one place.
 */
export function addPlace(d: Draft, p: Put): { draft: Draft; finished: boolean; closed: boolean } {
  const n = d.places.length;
  const stay = { draft: d, finished: false, closed: false };
  const last = d.places[n - 1];
  const ring = d.tool === "line" || d.tool === "outline" || d.tool === "lot";
  if (last && same(last, p)) return ring && canFinish(d) ? { draft: d, finished: true, closed: d.tool !== "line" } : stay;
  if (ring && n >= 3 && same(d.places[0]!, p)) return { draft: d, finished: true, closed: true };
  if (n >= LINE_POINTS_MAX) return stay;
  const draft = { ...d, places: [...d.places, p] };
  return { draft, finished: TAKES[d.tool] > 0 && draft.places.length >= TAKES[d.tool], closed: d.tool === "outline" || d.tool === "lot" || d.tool === "rectangle" };
}

/** What to do next with a tool, in a sentence. */
export function toolWords(tool: DrawTool, n: number): string {
  switch (tool) {
    case "line":
      return n === 0 ? "Tap where the line starts." : n === 1 ? "Tap its next point." : "Tap its next point, or Finish. Its first point again closes it.";
    case "outline":
      return n === 0 ? "Tap the outline's first corner." : n < 3 ? "Tap its next corner." : "Tap its next corner, or its first again to close it.";
    case "rectangle":
      return n === 0 ? "Tap one end of its first side." : n === 1 ? "Tap the other end of that side." : "Tap how deep it goes.";
    case "curve":
      return n === 0 ? "Tap where the curve starts." : n === 1 ? "Tap a place on the curve." : "Tap where it ends.";
    case "lot":
      return n === 0 ? "Tap the lot's first corner." : n < 3 ? "Tap its next corner." : "Tap its next corner, or its first again to close it.";
    case "point":
      return "Tap where the point goes, or type its coordinates.";
    case "text":
      return n === 0 ? "Type the words, then tap where they start." : "Type the words to put there.";
    case "dimension":
      return n === 0 ? "Tap the first point to measure from." : n === 1 ? "Tap the point to measure to." : "Tap where the dimension line goes.";
    case "measure":
      return n === 0 ? "Tap a place to measure from. Nothing is drawn." : "Tap the next place. Three or more give an angle and an area.";
  }
}

const asPlace = (p: Put): Place => (p.id ? { id: p.id } : { e: p.e, n: p.n, how: p.how });

/** How far a dimension line stands from its two points, mm of paper, for where it was put: to the left from one to the other is positive. */
export function dimensionOffset(a: Point, b: Point, at: Point, scale: number): number {
  const len = Math.hypot(b.e - a.e, b.n - a.n);
  if (len < SAME_M) return 6;
  const left = ((at.e - a.e) * -(b.n - a.n) + (at.n - a.n) * (b.e - a.e)) / len;
  const mm = Math.max(-40, Math.min(40, (left * 1000) / scale));
  // Never on the line itself, where its figure couldn't be read.
  return Math.round((Math.abs(mm) < 2 ? (mm < 0 ? -2 : 2) : mm) * 10) / 10;
}

/** The draft put on the plan. */
export function finishDraft(doc: SurveyDocument, hand: Hand, d: Draft, o: { style: LineStyle; closed: boolean; label?: string; words?: string; scale: number }): Edited {
  const places = d.places.map(asPlace);
  switch (d.tool) {
    case "line":
      return addLine(doc, hand, places, { ...o.style, closed: o.closed });
    case "outline":
      return addLine(doc, hand, places, { ...o.style, closed: true });
    case "rectangle": {
      const [a, b, c] = d.places;
      const r = a && b && c ? rectangleOn(a, b, c) : null;
      if (!r) return { ok: false, problem: "A rectangle needs a side with a length, and a depth beside it." };
      return addLine(doc, hand, [places[0]!, places[1]!, { ...r[2], how: "leg" }, { ...r[3], how: "leg" }], { ...o.style, closed: true });
    }
    case "curve":
      return addLine(doc, hand, places, { ...o.style, closed: false, curve: true });
    case "lot":
      return addLot(doc, hand, places, o.label ?? "");
    case "point": {
      const p = d.places[0];
      if (!p) return { ok: false, problem: "Tap where the point goes first." };
      if (p.id) return { ok: false, problem: `Point ${p.name} is already there.` };
      return addPoint(doc, hand, { e: p.e, n: p.n, how: p.how }, o.label);
    }
    case "text":
      return places[0] ? addWords(doc, hand, places[0], o.words ?? "") : { ok: false, problem: "Tap where the words go first." };
    case "dimension": {
      const [a, b, c] = d.places;
      if (!a?.id || !b?.id) return { ok: false, problem: "A dimension line runs between two points of the plan." };
      return addDimension(doc, hand, a.id, b.id, c ? dimensionOffset(a, b, c, o.scale) : 6);
    }
    case "measure":
      return { ok: false, problem: "Measuring draws nothing." };
  }
}

/** What is drawn on the way: the sides there are, and those the next place would make. */
export function draftLines(d: Draft, next: Point | null): { drawn: Point[][]; coming: Point[][] } {
  const at = d.places;
  const last = at[at.length - 1];
  if (d.tool === "rectangle" && at.length === 2 && next) {
    const r = rectangleOn(at[0]!, at[1]!, next);
    return { drawn: [[at[0]!, at[1]!]], coming: r ? [[r[1], r[2], r[3], r[0]]] : [] };
  }
  if (d.tool === "curve" && at.length >= 2) {
    const three = at.length >= 3 ? at.slice(0, 3) : next ? [at[0]!, at[1]!, next] : null;
    if (three && circleThrough(three[0]!, three[1]!, three[2]!)) return { drawn: [], coming: [densify(three, [{ from: 0, to: 2 }], 0.01)] };
    return { drawn: [], coming: [three ?? at.slice(0, 2)] };
  }
  if (d.tool === "dimension" && at.length === 2) {
    // Where the dimension line would stand beside its two points, with the line out to it from each.
    const [a, b] = [at[0]!, at[1]!];
    const len = Math.hypot(b.e - a.e, b.n - a.n);
    if (!next || len < SAME_M) return { drawn: [[a, b]], coming: [] };
    const off = ((next.e - a.e) * -(b.n - a.n) + (next.n - a.n) * (b.e - a.e)) / len;
    const out = (p: Point): Point => ({ e: p.e - ((b.n - a.n) / len) * off, n: p.n + ((b.e - a.e) / len) * off });
    return { drawn: [], coming: [[a, out(a), out(b), b]] };
  }
  if (d.tool === "point" || d.tool === "text") return { drawn: [], coming: [] };
  const coming: Point[][] = last && next ? [[last, next]] : [];
  // The side that would close it, so the shape is seen before it's finished.
  if ((d.tool === "outline" || d.tool === "lot") && at.length >= 2) coming.push([next ?? last!, at[0]!]);
  return { drawn: at.length > 1 ? [at] : [], coming };
}

/** What a new line can be, for the choice beside the tool: the code list's lines and outlines by what they mean, then the plain layers. */
export function lineStyles(codes: readonly CodeEntry[], shape: "line" | "outline"): { key: string; words: string; style: LineStyle }[] {
  const listed = codes
    .filter((c) => c.kind === "line" || c.kind === "outline")
    .map((c) => ({ kind: c.kind, key: `${c.kind}:${c.code}`, words: `${c.meaning} (${c.code})`, style: { layer: LAYER_OF[kindOfEntry(c)], code: c.code } }));
  // What fits the shape being drawn comes first: a building's outline for an outline, a wall or a fence for a line.
  const first = listed.filter((x) => x.kind === shape);
  const plain = (Object.keys(PLAIN) as LineStyle["layer"][]).map((layer) => ({ key: `plain:${layer}`, words: `${PLAIN[layer]}, no code`, style: { layer, code: "" } }));
  return [...first, ...listed.filter((x) => x.kind !== shape), ...plain].map(({ key, words, style }) => ({ key, words, style }));
}
const PLAIN: Record<LineStyle["layer"], string> = { WALLS: "A wall", FENCES: "A fence", DRAINS: "A drain", BUILDINGS: "A building", ROADS: "A road's edge", UTILITIES: "A pipe or a cable" };

/**
 * Where a whole line lands when it's dragged: one of its own points onto a point of the plan when one comes near enough, else the place it was
 * taken hold of, as any press lands. `own` are its points before the move and `held` where it was taken hold of.
 */
export function snapMove(own: readonly Point[], held: Point, at: Point, reach: number, input: SnapInput): { dE: number; dN: number; snap: Snap } {
  const [dE, dN] = [at.e - held.e, at.n - held.n];
  let best: { d: number; own: Point; snap: Snap } | null = null;
  if (input.switches.points)
    for (const p of own.slice(0, 60)) {
      const to = { e: p.e + dE, n: p.n + dN };
      const s = snapTo(to, reach, { ...input, from: null, before: null, first: null, switches: { points: true, lines: false, square: false, grid: null } });
      const d = Math.hypot(s.e - to.e, s.n - to.n);
      if (s.kind === "point" && (!best || d < best.d)) best = { d, own: p, snap: s };
    }
  if (best) return { dE: best.snap.e - best.own.e, dN: best.snap.n - best.own.n, snap: best.snap };
  const snap = snapTo(at, reach, input);
  return { dE: snap.e - held.e, dN: snap.n - held.n, snap };
}

/** A side in words: its length and its bearing from grid north. */
export function sideWords(a: Point, b: Point): string {
  const len = Math.hypot(b.e - a.e, b.n - a.n);
  const bearing = len < SAME_M ? null : bearingFromDeltas(b.e - a.e, b.n - a.n);
  return bearing === null ? `${len.toFixed(3)} m` : `${len.toFixed(3)} m at ${formatDms(toDms(bearing, 0))}`;
}

// ---- What the panel shows -----------------------------------------------------------------------------------------------------------------

export interface Side {
  leg: number;
  from: { id: string; name: string };
  to: { id: string; name: string };
  distance: number;
  /** Whole-circle bearing from grid north; null when the side has no length. */
  bearing: number | null;
  /** On a curve: its straight length isn't its length on the ground, so it isn't typed. */
  curved: boolean;
}

/** The line's sides in order, worked out from its points. One whose point is gone from the survey isn't listed. */
export function sidesOf(doc: SurveyDocument, points: readonly SurveyPoint[], ref: LineRef): Side[] {
  const line = lineOf(doc, ref);
  if (!line) return [];
  const all = placesOf(doc, points);
  const runs: readonly ArcRun[] = (ref.owner === "lot" ? doc.lots.find((l) => l.id === ref.id)?.arcs : ref.owner === "feature" ? doc.features.find((f) => f.id === ref.id)?.arcs : undefined) ?? [];
  const out: Side[] = [];
  for (let leg = 0; leg < legCount(line); leg++) {
    const ends = legEnds(line, leg)!;
    const [a, b] = ends.map((k) => all.get(line.list[k]!));
    if (!a || !b) continue;
    const distance = Math.hypot(b.e - a.e, b.n - a.n);
    const n = line.list.length;
    // A lot's curve may run past the list's end and round to its start.
    const curved = runs.some((r) => (leg >= r.from && leg < r.to) || leg + n < r.to);
    out.push({ leg, from: { id: a.id, name: a.pointId }, to: { id: b.id, name: b.pointId }, distance, bearing: distance < SAME_M ? null : bearingFromDeltas(b.e - a.e, b.n - a.n), curved });
  }
  return out;
}

/** What uses a point, in words: the lots and lines through it, then what's written or measured at it. */
export function usesOf(doc: SurveyDocument, id: string): { entity: string; words: string }[] {
  const lines = linesAt(doc, id).map((l) => ({ entity: `${l.owner}:${l.id}`, words: lineWords(doc, l) }));
  return [
    ...lines.filter((l, k) => lines.findIndex((x) => x.entity === l.entity) === k),
    ...(doc.dimensions ?? []).filter((d) => d.from === id || d.to === id).map((d) => ({ entity: `dim:${d.id}`, words: "a dimension line" })),
    ...(doc.texts ?? []).filter((t) => t.at === id || t.along === id).map((t) => ({ entity: `text:${t.id}`, words: `"${t.text}"` })),
  ];
}

/** The lines a selection is: a lot's boundary, a drawn line, a road's one or two edges; empty for anything else. */
export function refsOf(doc: SurveyDocument, entity: string | null): LineRef[] {
  if (!entity) return [];
  const [kind, id = ""] = entity.split(":");
  if (kind === "lot" || kind === "lot-extent" || kind === "leg") return doc.lots.some((l) => l.id === id) ? [{ owner: "lot", id }] : [];
  if (kind === "feature") return doc.features.some((f) => f.id === id) ? [{ owner: "feature", id }] : [];
  if (kind === "road") {
    const r = doc.roads.find((x) => x.id === id);
    return r ? [{ owner: "road", id, edge: "A" }, ...(r.edgeB.length > 0 ? [{ owner: "road", id, edge: "B" } as const] : [])] : [];
  }
  return [];
}

/** A line's name as a key: which line, and for a road which edge. */
export const refKey = (r: LineRef): string => (r.owner === "road" ? `road-${r.edge}:${r.id}` : `${r.owner}:${r.id}`);

/** Everything selected moved as it is, a road with both its edges, as one edit. */
export function moveShape(doc: SurveyDocument, hand: Hand, refs: readonly LineRef[], dE: number, dN: number): Edited {
  let next = doc;
  let first: Edited | null = null;
  for (const r of refs) {
    const got = moveLine(next, hand, r, dE, dN);
    if (!got.ok) return got;
    first ??= got;
    next = got.doc;
  }
  if (!first?.ok) return { ok: false, problem: "That isn't on the plan any more." };
  const road = refs[0]!.owner === "road" ? doc.roads.find((x) => x.id === refs[0]!.id) : undefined;
  return { ok: true, doc: next, words: road && refs.length > 1 ? `${road.name.trim() || "The road"} is moved ${Math.hypot(dE, dN).toFixed(2)} m, both edges. The surveyed points stay where they were measured.` : first.words };
}

/** The pieces of line an edit puts somewhere new: what is drawn while something is dragged, before it's let go. */
export function changedPieces(before: readonly SnapSegment[], after: readonly SnapSegment[]): [Point, Point][] {
  const key = (s: SnapSegment) => `${s.a.e},${s.a.n},${s.b.e},${s.b.n}`;
  const was = new Set(before.map(key));
  return after.flatMap((s) => (was.has(key(s)) ? [] : [[s.a, s.b] as [Point, Point]]));
}

/** The side of a line nearest a place on the ground, and where on it, when it comes within `reach` metres; a curve's sides by their chords. */
export function nearestSide(doc: SurveyDocument, points: readonly SurveyPoint[], refs: readonly LineRef[], at: Point, reach: number): { ref: LineRef; leg: number; foot: Point } | null {
  const all = placesOf(doc, points);
  let best: { ref: LineRef; leg: number; foot: Point } | null = null;
  let near = reach;
  for (const ref of refs) {
    const line = lineOf(doc, ref);
    if (!line) continue;
    for (let leg = 0; leg < legCount(line); leg++) {
      const [a, b] = legEnds(line, leg)!.map((k) => all.get(line.list[k]!));
      if (!a || !b) continue;
      const [dx, dy] = [b.e - a.e, b.n - a.n];
      const len2 = dx * dx + dy * dy;
      const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((at.e - a.e) * dx + (at.n - a.n) * dy) / len2));
      const foot = { e: a.e + dx * t, n: a.n + dy * t };
      const d = Math.hypot(foot.e - at.e, foot.n - at.n);
      if (d <= near) [near, best] = [d, { ref, leg, foot }];
    }
  }
  return best;
}
