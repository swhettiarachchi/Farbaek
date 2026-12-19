/**
 * Symbols the surveyor placed on the plan (stage 346, ADR 0348), drawn on every sheet whose drawing holds them: the library's drawing,
 * turned and sized on paper, on the scene layer SYMBOLS, and the words beside each, placed clear of the plan's own as any label is and
 * moved as any label is. Their room is kept before the plan's words are placed, so nothing is written over a symbol.
 */
import type { PlacedSymbol, SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { glyphParts, librarySymbol, placeParts, reach, UNKNOWN_PARTS, type GlyphPart, type LibrarySymbol } from "../symbols/library";
import { dressOf, moved, text, textQuad, type DrawCtx } from "./draw";
import { defaultWords } from "../symbols/placed";
import { toPage, type SceneItem, type SceneLayer } from "./scene";

/** The scene layer placed symbols are drawn on: the field points' precedent (stage 344), never a layer of the plan's document. */
export const SYMBOLS_LAYER = "SYMBOLS" satisfies SceneLayer;

/** The symbols that draw: all of them unless they're switched off, never one hidden by itself. */
export function shownPlaced(doc: SurveyDocument): PlacedSymbol[] {
  const p = doc.placedSymbols;
  return p && p.shown ? p.items.filter((s) => !s.hidden) : [];
}

/** Where a placed symbol stands on the grid: its point's place (as corrected), its own coordinates, or null when its point is gone. */
export function placedAt(s: PlacedSymbol, byId: ReadonlyMap<string, SurveyPoint>): { e: number; n: number } | null {
  if ("point" in s.at) {
    const p = byId.get(s.at.point);
    return p ? { e: p.e, n: p.n } : null;
  }
  return { e: s.at.e, n: s.at.n };
}

/** A placed symbol's parts on paper at (x, y), and the room it takes: its library drawing, or a box for one this version doesn't know. */
export function placedParts(s: PlacedSymbol, x: number, y: number): { parts: GlyphPart[]; r: number; entry: LibrarySymbol | null } {
  const entry = librarySymbol(s.symbol);
  const parts = entry ? glyphParts(entry) : UNKNOWN_PARTS;
  return { parts: placeParts(parts, x, y, s.rotate, s.size), r: (entry ? entry.r : 1.5) * s.size, entry };
}

/**
 * The words written beside it: the surveyor's own when they typed them ("" for none); else the library's usual words, worked out now, so a
 * bench mark's height follows its point (moved, or corrected); for one this version doesn't know, its id, so it isn't lost on the plan.
 */
export function placedWords(s: PlacedSymbol, byId: ReadonlyMap<string, SurveyPoint>): string {
  const entry = librarySymbol(s.symbol);
  if (!entry) return s.symbol;
  if (s.words !== undefined) return s.words.trim();
  return defaultWords(entry, "point" in s.at ? (byId.get(s.at.point) ?? null) : null) ?? "";
}

/** Parts as scene items, on the symbols' layer, with the context's thin line. A part with no stroke draws only its fill (a gate's paper). */
export function partsToScene(parts: readonly GlyphPart[], width: number, layer: SceneLayer, entity?: string): SceneItem[] {
  return parts.map((p): SceneItem =>
    p.kind === "circle"
      ? { kind: "circle", cx: p.cx, cy: p.cy, r: p.r, width, color: "ink", ...(p.fill ? { fill: p.fill } : {}), layer, ...(entity ? { entity } : {}) }
      : { kind: "path", points: p.points, closed: p.closed === true, width: p.noStroke ? 0 : width, color: p.noStroke ? "paper" : "ink", ...(p.fill ? { fill: p.fill } : {}), ...(p.dash ? { dash: p.dash } : {}), layer, ...(entity ? { entity } : {}) },
  );
}

/**
 * Each symbol that draws on this sheet, with its place on paper: any part of it inside the drawing area. A symbol across the line between
 * two sheets (ADR 0275) is drawn on both, each clipped to its own part, as a line across it is.
 */
function onSheet(ctx: DrawCtx): { s: PlacedSymbol; x: number; y: number }[] {
  const out: { s: PlacedSymbol; x: number; y: number }[] = [];
  for (const s of shownPlaced(ctx.doc)) {
    const at = placedAt(s, ctx.byId);
    if (!at) continue;
    const [x, y] = toPage(ctx.v, at.e, at.n);
    const r = placedParts(s, x, y).r;
    if (x < ctx.v.x - r || x > ctx.v.x + ctx.v.w + r || y < ctx.v.y - r || y > ctx.v.y + ctx.v.h + r) continue;
    out.push({ s, x, y });
  }
  return out;
}

/** Their room, kept before the plan's words are placed: called before the roads, lines and lots, so every word placed after keeps clear. */
export function reservePlaced(ctx: DrawCtx): void {
  for (const { s, x, y } of onSheet(ctx)) {
    const { r } = placedParts(s, x, y);
    ctx.placer.add([[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]);
  }
}

/**
 * The symbols themselves, drawn after the lines and lots but before the corners and marks: a gate's paper opens the wall under it, and
 * never hides a corner's circle or a mark drawn after it.
 */
export function drawPlacedSymbols(ctx: DrawCtx): void {
  for (const { s, x, y } of onSheet(ctx)) ctx.out.push(...partsToScene(placedParts(s, x, y).parts, ctx.lines.thin, SYMBOLS_LAYER, `sym:${s.id}`));
}

/** Each symbol's words, placed after the plan's own: right, left, above, below, then the corners round it, as a mark's code is placed. */
export function drawPlacedWords(ctx: DrawCtx): void {
  for (const { s, x, y } of onSheet(ctx)) {
    const { r } = placedParts(s, x, y);
    const value = placedWords(s, ctx.byId);
    if (!value) continue;
    const entity = `symw:${s.id}`;
    const d = dressOf(ctx, entity);
    if (d.hidden) continue;
    const size = ctx.sizes.small * d.k;
    const tries = [
      [r + 0.8, size * 0.35, "start"],
      [-(r + 0.8), size * 0.35, "end"],
      [0, -(r + 0.6), "middle"],
      [0, r + 0.6 + size, "middle"],
      [r * 0.75 + 0.8, -(r * 0.75), "start"],
      [r * 0.75 + 0.8, r * 0.75 + size, "start"],
      [-(r * 0.75 + 0.8), -(r * 0.75), "end"],
      [-(r * 0.75 + 0.8), r * 0.75 + size, "end"],
    ] as const;
    const at = tries.map(([dx, dy, anchor]) => ({ x: x + dx, y: y + dy, anchor }));
    const quad = (t: (typeof at)[number]) => textQuad({ kind: "text", x: t.x, y: t.y, text: d.say(value), size, rotate: 0, weight: "regular", anchor: t.anchor, font: "sans", color: "ink", layer: SYMBOLS_LAYER, entity, ...(ctx.slant ? { slant: ctx.slant } : {}), ...d.put });
    const m = moved(ctx, [entity]);
    const k = ctx.placer.choose(entity, at.map((t) => [quad(t)]), { fallback: 0, pinned: m.pinned, slot: m.slot, ...(m.shift ? { shift: m.shift } : {}) });
    const t = at[k]!;
    text(ctx, SYMBOLS_LAYER, entity, t.x, t.y, value, size, { anchor: t.anchor, slot: k });
  }
}

/** A symbol's picture in a Reference row (stage 346): its drawing upright, made smaller to fit `maxR` mm round (cx, cy) when it's bigger. */
export function legendGlyph(id: string, cx: number, cy: number, maxR: number, width: number): SceneItem[] {
  const entry = librarySymbol(id);
  if (!entry) return [];
  const parts = glyphParts(entry);
  const k = Math.min(1, maxR / Math.max(reach(parts), 0.1));
  // Centred on its drawing, not its insertion point: a bench mark hangs below its point.
  const [x0, y0, x1, y1] = partsBox(placeParts(parts, 0, 0, 0, k));
  return partsToScene(placeParts(parts, cx - (x0 + x1) / 2, cy - (y0 + y1) / 2, 0, k), width, "TITLE", "legend");
}

/** The box round some parts, mm: x0, y0, x1, y1. */
export function partsBox(parts: readonly GlyphPart[]): [number, number, number, number] {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x: number, y: number) => {
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], y);
  };
  for (const p of parts) {
    if (p.kind === "circle") {
      add(p.cx - p.r, p.cy - p.r);
      add(p.cx + p.r, p.cy + p.r);
    } else for (const [x, y] of p.points) add(x, y);
  }
  return Number.isFinite(b[0]) ? b : [0, 0, 0, 0];
}

/** The room a picture takes in a Reference row's code column, mm, at a given lettering size. */
export const legendPictureWidth = (size: number) => size * 1.8;
