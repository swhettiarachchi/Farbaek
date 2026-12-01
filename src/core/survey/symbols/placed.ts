/**
 * Placing symbols on a plan (stage 346, ADR 0348): where a tap puts one (a surveyed point, a line, or free), the turn it takes on a line,
 * the words it starts with, what's refused and why, the edits, and the checks. Pure: the editor and the server both use these.
 */
import { entryFor, lookupCode } from "../codes";
import { PLACED_SIZE_MAX, PLACED_SIZE_MIN, PLACED_SYMBOLS_MAX, type PlacedSymbol, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import type { Finding } from "../qc";
import type { SceneItem, SceneLayer } from "../sheet/scene";
import { librarySymbol, type LibrarySymbol } from "./library";

/** How near a tap must come to a surveyed point or a line to snap to it, in screen pixels, as the editor's corner drag snaps. */
export const PLACE_SNAP_PX = 14;

export type Segment = { a: [number, number]; b: [number, number] };
export type SnapTarget = { kind: "point"; id: string; x: number; y: number } | { kind: "line"; x: number; y: number; angle: number } | { kind: "free"; x: number; y: number };

/**
 * The layers whose strokes are lines on the ground: boundaries, walls, fences, drains, roads, buildings and utilities. Never a leader's
 * arrow, a dimension line, a mark, the sheet's frame, the field points or a symbol: a gate belongs in a wall, not on an arrow.
 */
const GROUND_LINES: ReadonlySet<SceneLayer> = new Set<SceneLayer>(["BOUNDARY", "BUILDINGS", "WALLS", "FENCES", "DRAINS", "ROADS", "UTILITIES"]);

/** The plan's drawn lines on a page, stroke by stroke, in mm: what a symbol can snap onto (a gate onto its wall, a culvert onto its drain). */
export function lineSegments(items: readonly SceneItem[]): Segment[] {
  const out: Segment[] = [];
  for (const it of items) {
    // A clitch is drawn on its line's layer, but it's a mark across the line, not the line.
    if (it.kind !== "path" || !GROUND_LINES.has(it.layer) || it.entity?.startsWith("clitch:") || it.width <= 0 || it.color === "paper") continue;
    const pts = it.closed ? [...it.points, it.points[0]!] : it.points;
    for (let k = 1; k < pts.length; k++) if (pts[k - 1]![0] !== pts[k]![0] || pts[k - 1]![1] !== pts[k]![1]) out.push({ a: pts[k - 1]!, b: pts[k]! });
  }
  return out;
}

/** The nearest place on a segment to (x, y), its distance, and the segment's direction on paper (degrees clockwise from +x). */
function onSegment(x: number, y: number, s: Segment): { x: number; y: number; d: number; angle: number } {
  const [dx, dy] = [s.b[0] - s.a[0], s.b[1] - s.a[1]];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (y - s.a[1]) * dy) / len2));
  const [px, py] = [s.a[0] + t * dx, s.a[1] + t * dy];
  return { x: px, y: py, d: Math.hypot(px - x, py - y), angle: (Math.atan2(dy, dx) * 180) / Math.PI };
}

/** The nearest line within `reach` mm of (x, y), with the place on it and its direction, or null. */
export function nearestLine(x: number, y: number, segments: readonly Segment[], reach: number): { x: number; y: number; angle: number } | null {
  let best: { x: number; y: number; d: number; angle: number } | null = null;
  for (const s of segments) {
    const o = onSegment(x, y, s);
    if (o.d <= reach && (!best || o.d < best.d)) best = o;
  }
  return best ? { x: best.x, y: best.y, angle: best.angle } : null;
}

/**
 * Where a tap at (x, y) on paper puts a symbol: on a surveyed point within `reach` mm (the nearest), else on a line within reach, else
 * where it was tapped. With snapping off, it's where it was tapped, except that a symbol only for surveyed points still looks for one.
 */
export function snapPlacement(x: number, y: number, points: readonly { id: string; x: number; y: number }[], segments: readonly Segment[], reach: number, opts: { snap: boolean; pointOnly?: boolean }): SnapTarget {
  if (opts.snap || opts.pointOnly) {
    let best: { id: string; x: number; y: number; d: number } | null = null;
    for (const p of points) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= reach && (!best || d < best.d)) best = { ...p, d };
    }
    if (best) return { kind: "point", id: best.id, x: best.x, y: best.y };
  }
  if (opts.snap && !opts.pointOnly) {
    const line = nearestLine(x, y, segments, reach);
    if (line) return { kind: "line", ...line };
  }
  return { kind: "free", x, y };
}

/** An angle brought into (-180, 180]. */
export function normalAngle(a: number): number {
  let r = a % 360;
  if (r > 180) r -= 360;
  if (r <= -180) r += 360;
  return Math.round(r * 1e6) / 1e6;
}

/**
 * The turn a symbol takes on a line running at `angle` degrees on paper (clockwise from +x): its x axis along the line, or across it, kept
 * within a quarter turn of upright, as a symmetric symbol reads the same either way.
 */
export function turnOnLine(entry: LibrarySymbol, angle: number): number {
  return turnAs(entry.turn === "across" ? "across" : "along", angle);
}

/** The turn that lays a symbol's x axis along a line at `angle` degrees on paper, or across it, within a quarter turn of upright. */
export function turnAs(way: "along" | "across", angle: number): number {
  const a = normalAngle(way === "across" ? angle + 90 : angle);
  return normalAngle(a > 90 ? a - 180 : a <= -90 ? a + 180 : a);
}

/** A number as a surveyor types it, in metres or degrees: digits with a full stop, never a comma (it could be either mark). Or null. */
export function typedNumber(s: string): number | null {
  const t = s.trim();
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null;
}

/** The words a symbol starts with: its code, its point's height (with a lead, as "FBM 115.76"), or fixed words; none when there's nothing. */
export function defaultWords(entry: LibrarySymbol, point: SurveyPoint | null): string | undefined {
  const w = entry.words;
  if (!w) return undefined;
  if ("text" in w) return w.text;
  if (w.from === "code") return entry.code;
  const z = point?.z;
  const value = z === null || z === undefined ? "" : z.toFixed(2);
  const out = `${w.lead ?? ""}${value}`.trim();
  return out || undefined;
}

/**
 * A new placed symbol: upright unless a line turned it, at its usual size. Its words are the library's usual ones, worked out each time
 * it's drawn (`placedWords`), until the surveyor types their own.
 */
export function newPlacedSymbol(entry: LibrarySymbol, at: PlacedSymbol["at"], id: string, opts: { rotate?: number } = {}): PlacedSymbol {
  return { id, symbol: entry.id, at, rotate: normalAngle(opts.rotate ?? 0), size: 1 };
}

/**
 * Why a symbol can't go where it was aimed, or null:
 * - a boundary or control mark only at a surveyed point (one drawn where nothing was measured would be a false statement on the plan);
 * - not twice at one point, and not where the point's own code already draws it (an EP shot already shows EP);
 * - no more than the plan holds.
 */
export function placementProblem(doc: SurveyDocument, entry: LibrarySymbol, at: PlacedSymbol["at"], points: readonly SurveyPoint[]): string | null {
  if ((doc.placedSymbols?.items.length ?? 0) >= PLACED_SYMBOLS_MAX) return `A plan holds up to ${PLACED_SYMBOLS_MAX} placed symbols. Remove one you don't need first.`;
  if (!("point" in at)) return entry.atPoint ? `${capital(aName(entry.name))} goes only at a surveyed point: tap one. Drawn anywhere else, it would show a mark nobody measured.` : null;
  const p = points.find((x) => x.id === at.point);
  if (!p) return "That point isn't in this project.";
  if ((doc.placedSymbols?.items ?? []).some((s) => s.symbol === entry.id && "point" in s.at && s.at.point === p.id)) return `Point ${p.pointId} already has ${aName(entry.name)} placed at it.`;
  if (entry.code) {
    const given = (doc.symbols ?? []).find((x) => x.point === p.id)?.code;
    const own = given ? lookupCode(doc.codes, given) : entryFor(doc.codes, p.code);
    if (own && (own.kind === "mark" || own.kind === "symbol") && own.code.toLowerCase() === entry.code.toLowerCase()) return `Point ${p.pointId} is already drawn as ${own.code} by its code, so it isn't drawn twice.`;
  }
  return null;
}

/** A name with its article, lower case: "an electric post", "a gate". */
export const aName = (name: string) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name.toLowerCase()}`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The plan with a symbol added: the first one switches the symbols on. */
export function withPlaced(doc: SurveyDocument, item: PlacedSymbol): SurveyDocument {
  const p = doc.placedSymbols;
  return { ...doc, placedSymbols: { shown: p?.shown ?? true, items: [...(p?.items ?? []), item] } };
}

/** The plan with one symbol changed (its place, turn, size, words or eye), kept within the schema's limits. */
export function updatePlaced(doc: SurveyDocument, id: string, patch: Partial<Omit<PlacedSymbol, "id" | "symbol">>): SurveyDocument {
  const p = doc.placedSymbols;
  if (!p) return doc;
  const items = p.items.map((s) => {
    if (s.id !== id) return s;
    const next: PlacedSymbol = { ...s, ...patch };
    next.rotate = normalAngle(next.rotate);
    next.size = Math.min(PLACED_SIZE_MAX, Math.max(PLACED_SIZE_MIN, Math.round(next.size * 100) / 100));
    // Words left out go back to the library's usual ones; an empty string is "none".
    if ("words" in patch && patch.words === undefined) delete next.words;
    if (patch.hidden === false) delete next.hidden;
    return next;
  });
  return { ...doc, placedSymbols: { ...p, items } };
}

/** The plan without a symbol, and with no symbols at all once the last goes, so it hashes as before any was placed. Its words' moves go too. */
export function withoutPlaced(doc: SurveyDocument, id: string): SurveyDocument {
  const p = doc.placedSymbols;
  if (!p) return doc;
  const items = p.items.filter((s) => s.id !== id);
  const labelOffsets = { ...doc.labelOffsets };
  delete labelOffsets[`symw:${id}`];
  const next: SurveyDocument = { ...doc, labelOffsets };
  if (items.length === 0) delete next.placedSymbols;
  else next.placedSymbols = { ...p, items };
  return next;
}

/** All the symbols shown or not: only how the plan is drawn. */
export function setPlacedShown(doc: SurveyDocument, shown: boolean): SurveyDocument {
  return doc.placedSymbols ? { ...doc, placedSymbols: { ...doc.placedSymbols, shown } } : doc;
}

/** A symbol in words, for History, the checks and the screen: its name and where it is. */
export function placedName(s: PlacedSymbol, byId: ReadonlyMap<string, SurveyPoint>): string {
  const name = librarySymbol(s.symbol)?.name ?? `Symbol ${s.symbol}`;
  if ("point" in s.at) return `${name} at point ${byId.get(s.at.point)?.pointId ?? "(no longer in the project)"}`;
  return `${name} at E ${s.at.e.toFixed(3)}, N ${s.at.n.toFixed(3)}`;
}

/**
 * The checks on placed symbols, given the ones the sheet drew. None holds anything back:
 * - one this version doesn't know is drawn as a box;
 * - one outside every sheet's drawing doesn't print;
 * - those placed away from surveyed points show where something is, not where it was measured.
 */
export function placedFindings(doc: SurveyDocument, points: readonly SurveyPoint[], drawn: ReadonlySet<string>): Finding[] {
  const p = doc.placedSymbols;
  if (!p || !p.shown) return [];
  const byId = new Map(points.map((x) => [x.id, x]));
  const out: Finding[] = [];
  const shown = p.items.filter((s) => !s.hidden);
  for (const s of shown) {
    if ("point" in s.at && !byId.has(s.at.point))
      out.push({ code: "SYMBOL_POINT_GONE", severity: "warning", message: `${capital(aName(librarySymbol(s.symbol)?.name ?? "symbol"))} stands at a point that isn't in this project any more, so it isn't drawn.`, target: { kind: "sheet" }, action: "Remove it, and place it again at the right point.", blocks: [] });
    else if (!librarySymbol(s.symbol))
      out.push({ code: "SYMBOL_UNKNOWN", severity: "warning", message: `A placed symbol this version of Farbaek doesn't know ("${s.symbol}") is drawn as a box.`, target: { kind: "sheet" }, action: "Remove it, and place the symbol you meant from the library.", blocks: [] });
    else if (!drawn.has(s.id))
      out.push({ code: "SYMBOL_OUTSIDE", severity: "information", message: `The ${placedName(s, byId).replace(/^./, (c) => c.toLowerCase())} is outside the sheet's drawing, so it doesn't print.`, target: { kind: "sheet" }, action: "Move it onto the drawing, or remove it if it isn't needed.", blocks: [] });
  }
  const free = shown.filter((s) => !("point" in s.at) && librarySymbol(s.symbol)).length;
  if (free > 0)
    out.push({
      code: "SYMBOLS_BY_HAND",
      severity: "information",
      message: `${free === 1 ? "One symbol is" : `${free} symbols are`} placed by hand away from surveyed points.`,
      detail: "They show where something is on the plan, not a measured position: nothing is measured from them.",
      target: { kind: "sheet" },
      action: "Nothing to do if they're where you mean them. To draw one at a measured position, place it at a surveyed point.",
      blocks: [],
    });
  return out;
}
