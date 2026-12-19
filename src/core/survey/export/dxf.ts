/**
 * DXF export as AutoCAD R12 (AC1009) ASCII, the most widely readable DXF
 * (ADR 0200; research notes: R12 needs no handles or object dictionaries,
 * so the widest range of readers open it).
 *
 * Model space holds the real grid coordinates in metres: easting as X,
 * northing as Y. R12 has no units header variable, so the units and the
 * coordinate system are written into the drawing as a note on the TEXT layer.
 * Text heights are paper millimetres at the plan's scale, in metres.
 *
 * Text is ASCII: "%%d" is the degree sign every DXF reader understands, and
 * any other non-ASCII character is written as a \U+XXXX escape.
 */
import { formatDms, toDms } from "../angles";
import { bulges, densify } from "../arcs";
import { curveOfLeg, densifyRing, ringBulges } from "../lotcurves";
import { CLITCH_SHORTEST_M, clitchHalfHeight, clitchLeg, clitchStroke, clitchTwin, onWell, stripTwin } from "../clitch";
import { codeOf, entryFor, lookupCode } from "../codes";
import { onPlanIds } from "../field-points";
import type { CrsRecord } from "../crs";
import { legIndex, type LayerId, type SurveyDocument } from "../document";
import type { PlanLots } from "../lots";
import type { SurveyPoint } from "../parcel";
import { roadCentreline } from "../roads";
import { postsCovered } from "../strips";
import { RUN_ON_MM, SYMBOL_R_MM, continuedAt, doubleLine, cornerCode, dotAlone, lotOutlines, pointsOnLines, sketchGroundWay, stripPosts } from "../sheet/draw";
import { sketchNumbers } from "../sketchintel/number-sides";
import { TOUCH_TOLERANCE_M } from "../geometry";
import { clearOfLines, landAt } from "../sheet/number-place";
import { fmt, formatArp, roundTo, toArp } from "../units";
import { SURVEY_ENGINE_VERSION } from "../version";
import { ownPointIds } from "../sheet/own-points";
import { dress, roleOfKey } from "../lettering/dress";
import { FACE_INFO, isBuiltInFace } from "../lettering/face";
import { placedAt, placedWords, shownPlaced } from "../sheet/placed";
import { glyphParts, librarySymbol, UNKNOWN_PARTS } from "../symbols/library";

/** AutoCAD colour index and line type per layer. */
const LAYER_STYLE: Record<LayerId, { color: number; ltype: "CONTINUOUS" | "DASHED" }> = {
  BOUNDARY: { color: 7, ltype: "CONTINUOUS" },
  POINTS: { color: 1, ltype: "CONTINUOUS" },
  POINT_NUMBERS: { color: 7, ltype: "CONTINUOUS" },
  DIMENSIONS: { color: 5, ltype: "CONTINUOUS" },
  LOT_TEXT: { color: 7, ltype: "CONTINUOUS" },
  BOUNDARY_MARKS: { color: 8, ltype: "CONTINUOUS" },
  BUILDINGS: { color: 7, ltype: "CONTINUOUS" },
  WALLS: { color: 7, ltype: "CONTINUOUS" },
  FENCES: { color: 3, ltype: "DASHED" },
  DRAINS: { color: 4, ltype: "DASHED" },
  ROADS: { color: 7, ltype: "CONTINUOUS" },
  UTILITIES: { color: 6, ltype: "CONTINUOUS" },
  ADJOINING: { color: 8, ltype: "CONTINUOUS" },
  TEXT: { color: 7, ltype: "CONTINUOUS" },
  TITLE: { color: 7, ltype: "CONTINUOUS" },
};

/** The sheet's small lettering, mm of paper, as the DXF writes small text: a clitch is sized from it, as on the sheet (stage 332). */
const DXF_SMALL_MM = 1.9;

export interface DxfInput {
  document: SurveyDocument;
  points: readonly SurveyPoint[];
  lots: PlanLots;
  crs: CrsRecord | null;
  /** The plan's scale denominator, for text heights. */
  scale: number;
  projectName: string;
  /** One line saying whether the plan is a draft or approved, and whether the grid was confirmed. Written into the drawing, so it survives a renamed file. */
  status: string;
}

/** A placed symbol's block name: the library's id in capitals, as DXF names are written. */
export const blockName = (id: string) => `FB_${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;

/**
 * One placed symbol's block (stage 346): its library drawing in mm, y up, on layer 0 so it takes the INSERT's layer. A filled dot is R12's
 * donut (a closed polyline of two half circles as wide as its radius); a dashed stroke is its dashes; a paper mask (a gate's opening) has
 * no R12 entity that hides what's under it, so the block leaves it out and the wall's line stays in the DXF.
 */
function writeBlock(w: Writer, id: string): void {
  const entry = librarySymbol(id);
  const parts = entry ? glyphParts(entry) : UNKNOWN_PARTS;
  const name = blockName(entry ? entry.id : "unknown");
  w.pair(0, "BLOCK");
  w.pair(8, "0");
  w.pair(2, name);
  w.pair(70, 0);
  w.pair(10, "0.0");
  w.pair(20, "0.0");
  w.pair(30, "0.0");
  w.pair(3, name);
  const poly = (pts: readonly [number, number][], closed: boolean, width = 0) => {
    w.pair(0, "POLYLINE");
    w.pair(8, "0");
    w.pair(66, 1);
    w.pair(10, "0.0");
    w.pair(20, "0.0");
    w.pair(30, "0.0");
    w.pair(70, closed ? 1 : 0);
    if (width > 0) {
      w.pair(40, num(width));
      w.pair(41, num(width));
    }
    for (const [x, y] of pts) {
      w.pair(0, "VERTEX");
      w.pair(8, "0");
      w.pair(10, num(x));
      w.pair(20, num(-y));
      w.pair(30, "0.0");
      if (width > 0) {
        w.pair(40, num(width));
        w.pair(41, num(width));
        w.pair(42, "1.0");
      }
    }
    w.pair(0, "SEQEND");
    w.pair(8, "0");
  };
  for (const p of parts) {
    if (p.kind === "circle") {
      if (p.fill === "ink") poly([[p.cx - p.r / 2, p.cy], [p.cx + p.r / 2, p.cy]], true, p.r);
      else {
        w.pair(0, "CIRCLE");
        w.pair(8, "0");
        w.pair(10, num(p.cx));
        w.pair(20, num(-p.cy));
        w.pair(30, "0.0");
        w.pair(40, num(p.r));
      }
      continue;
    }
    if (p.noStroke) continue;
    if (p.dash && p.dash.length >= 2) {
      for (const seg of dashes(p.points, p.dash[0]!, p.dash[1]!)) poly(seg, false);
      continue;
    }
    poly(p.points, p.closed === true);
  }
  w.pair(0, "ENDBLK");
  w.pair(8, "0");
}

/** A path cut into its dashes, `on` mm drawn and `off` mm left, as the sheet draws a dashed stroke. */
function dashes(points: readonly [number, number][], on: number, off: number): [number, number][][] {
  const out: [number, number][][] = [];
  let drawing = true;
  let left = on;
  let cur: [number, number][] = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    let [ax, ay] = points[i - 1]!;
    const [bx, by] = points[i]!;
    let len = Math.hypot(bx - ax, by - ay);
    while (len > 1e-9) {
      const step = Math.min(left, len);
      const t = step / len;
      const [nx, ny] = [ax + (bx - ax) * t, ay + (by - ay) * t];
      if (drawing) cur.push([nx, ny]);
      [ax, ay, len, left] = [nx, ny, len - step, left - step];
      if (left <= 1e-9) {
        if (drawing && cur.length > 1) out.push(cur);
        drawing = !drawing;
        left = drawing ? on : off;
        cur = [[ax, ay]];
      }
    }
  }
  if (drawing && cur.length > 1) out.push(cur);
  return out;
}

/** ASCII-only DXF text: degree signs as %%d, primes as ' and ", anything else non-ASCII as \U+XXXX. */
export function dxfText(s: string): string {
  return s
    .replace(/°/g, "%%d")
    .replace(/[′]/g, "'")
    .replace(/[″]/g, '"')
    .replace(/[\r\n]+/g, " ")
    .replace(/[^\x20-\x7e]/gu, (ch) => `\\U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`);
}

const num = (v: number, d = 4) => (Object.is(v, -0) ? 0 : v).toFixed(d);

class Writer {
  private readonly out: string[] = [];
  pair(code: number, value: string | number): void {
    this.out.push(String(code), typeof value === "number" ? String(value) : value);
  }
  add(other: Writer): void {
    for (const line of other.out) this.out.push(line);
  }
  toString(): string {
    return `${this.out.join("\r\n")}\r\n`;
  }
}

export function writeDxf(input: DxfInput): string {
  const { document: doc } = input;
  const byId = new Map(input.points.map((p) => [p.id, p]));
  const h = (paperMm: number) => (paperMm * input.scale) / 1000;
  // A point's number on the side of it the sketch writes it (stage 323, ADR 0326), with its mark's code under it as one block, the block's
  // middle 4 mm away at the plan's scale; else up and right of it, the code below, as before. Returns whether it wrote the code too.
  const written = sketchNumbers(input.document.sketch, input.points);
  const numberAt = (p: SurveyPoint, code: string | null): boolean => {
    // The way the sheet takes (stage 323), kept inside or outside the lots it's on as the reads say (stage 324), on the ground.
    const kept = sketchGroundWay(p, written.sides.get(p.id), written.within.get(p.id), input.lots);
    // With no placer here, the block is turned 30° clear of the lots' lines at the point, on the same side of them.
    const way = kept === null ? null : clearOfLines(kept, landAt(p, lotOutlines(input.lots), TOUCH_TOLERANCE_M).lines, Math.PI / 6);
    const s = way === null ? null : { e: Math.cos(way), n: Math.sin(way) };
    if (!s) {
      text("POINT_NUMBERS", p.e + h(2), p.n + h(2), p.pointId, h(2.2), 0, false, false, `pt:${p.id}`);
      return false;
    }
    const [ce, cn] = [p.e + s.e * h(4), p.n + s.n * h(4)];
    // Two lines, each centred: the number above (baseline 0.4 mm over the middle), the code under it (its top 0.4 mm under the middle).
    text("POINT_NUMBERS", ce, code ? cn + h(0.4) : cn - h(2.2) * lettering * 0.35, p.pointId, h(2.2), 0, true, false, `pt:${p.id}`);
    if (code) text("BOUNDARY_MARKS", ce, cn - h(0.4) - h(1.9) * lettering * 0.7, code, h(1.9), 0, true, false, `mark:${p.id}`);
    return Boolean(code);
  };
  const entities: ((w: Writer) => void)[] = [];
  /**
   * A mark drawn as a dot alone (a boundary stone, stage 329), filled as the sheet draws it: R12's donut, a closed polyline of two half
   * circles as wide as the dot's radius, on the marks' layer, with no code written beside it.
   */
  const dotAt = (p: SurveyPoint, paperMm: number) => {
    const r = h(paperMm);
    entities.push((w) => {
      w.pair(0, "POLYLINE");
      w.pair(8, "BOUNDARY_MARKS");
      w.pair(66, 1);
      w.pair(10, "0.0");
      w.pair(20, "0.0");
      w.pair(30, "0.0");
      w.pair(70, 1);
      w.pair(40, num(r));
      w.pair(41, num(r));
      for (const side of [-1, 1]) {
        w.pair(0, "VERTEX");
        w.pair(8, "BOUNDARY_MARKS");
        w.pair(10, num(p.e + (side * r) / 2));
        w.pair(20, num(p.n));
        w.pair(30, "0.0");
        w.pair(40, num(r));
        w.pair(41, num(r));
        w.pair(42, num(1, 9));
      }
      w.pair(0, "SEQEND");
      w.pair(8, "BOUNDARY_MARKS");
    });
  };
  const all: { e: number; n: number }[] = [];

  // The plan's lettering size (stage 359, ADR 0363): the drawing's words in the DXF are as tall as the sheet letters them, and
  // what places one word against another, or a word clear of its line, is measured from that height. Symbols, the lines and the
  // notes under the drawing (`plain`) keep their sizes.
  const lettering = doc.settings.textScale ?? 1;
  // How each piece is lettered (stage 371, ADR 0379), by the key the sheet keeps its style under: the AutoCAD font its letters are drawn
  // from, how wide they are and how far they lean, as CAD keeps them. A piece left off the sheet is left off the drawing too.
  const worn = (key: string | null) => {
    const role = key ? roleOfKey(key) : null;
    return role && doc.lettering ? dress(doc.lettering, role, key!) : null;
  };
  const styles = new Map<string, string>();
  const wornPairs = (w: Writer, d: ReturnType<typeof worn>) => {
    const face = d?.look?.face;
    if (face && isBuiltInFace(face.id)) {
      const name = `FB_${face.id.toUpperCase().replace("-", "_")}`;
      styles.set(name, FACE_INFO[face.id].shx);
      w.pair(7, name);
    }
    if (d?.look?.wide !== undefined) w.pair(41, num(d.look.wide, 4));
    if (d?.put.slant) w.pair(51, num(d.put.slant, 4));
  };
  const text = (layer: LayerId, x: number, y: number, s: string, paperHeight: number, rotation = 0, centred = true, plain = false, key: string | null = null) => {
    const d = worn(key);
    if (d?.hidden) return;
    const height = (plain ? paperHeight : paperHeight * lettering) * (d?.k ?? 1);
    // A piece the surveyor turned: clockwise on the sheet, the other way in a DXF.
    const turn = key ? doc.lettering?.items?.[key]?.turn : undefined;
    const angle = turn === undefined ? rotation : -turn;
    entities.push((w) => {
      w.pair(0, "TEXT");
      w.pair(8, layer);
      w.pair(10, num(x));
      w.pair(20, num(y));
      w.pair(30, "0.0");
      w.pair(40, num(height, 3));
      w.pair(1, dxfText(d?.say(s) ?? s));
      wornPairs(w, d);
      if (angle) w.pair(50, num(angle, 4));
      if (centred) {
        w.pair(72, 1);
        w.pair(11, num(x));
        w.pair(21, num(y));
        w.pair(31, "0.0");
      }
    });
  };
  const polyline = (layer: LayerId, pts: readonly { e: number; n: number }[], closed: boolean, bulge: readonly number[] = [], dashed = false) => {
    all.push(...pts);
    entities.push((w) => {
      w.pair(0, "POLYLINE");
      w.pair(8, layer);
      // A line drawn dashed whatever its layer (stage 254): its own line type, over the layer's.
      if (dashed) w.pair(6, "DASHED");
      w.pair(66, 1);
      w.pair(10, "0.0");
      w.pair(20, "0.0");
      w.pair(30, "0.0");
      w.pair(70, closed ? 1 : 0);
      pts.forEach((p, i) => {
        w.pair(0, "VERTEX");
        w.pair(8, layer);
        w.pair(10, num(p.e));
        w.pair(20, num(p.n));
        w.pair(30, "0.0");
        // A curve to the next vertex (ADR 0247): tan of a quarter of its angle, positive anticlockwise.
        if (bulge[i]) w.pair(42, num(bulge[i]!, 9));
      });
      w.pair(0, "SEQEND");
      w.pair(8, layer);
    });
  };

  for (const f of doc.features) {
    const pts = f.points.map((id) => byId.get(id)).filter((p): p is SurveyPoint => Boolean(p));
    const curves = pts.length === f.points.length ? f.arcs : undefined;
    if (pts.length >= 2) polyline(f.layer, pts, f.closed, bulges(pts, curves), f.dashed === true);
    // Its second line, when it's drawn double (stage 335), as on the sheet.
    const second = f.double && !f.arcs && pts.length >= 2 && pts.length === f.points.length ? doubleLine(pts, f.closed, f.double) : [];
    if (second.length >= 2) polyline(f.layer, second, f.closed, [], f.dashed === true);
    // Carrying on past an end (stage 261): the same stub the sheet draws, its length on paper turned into ground units at the plan's scale.
    if (!f.closed && f.runsOn && pts.length >= 2) {
      const on = (RUN_ON_MM * input.scale) / 1000;
      const stub = (from: { e: number; n: number }, to: { e: number; n: number }) => {
        const len = Math.hypot(to.e - from.e, to.n - from.n) || 1;
        polyline(f.layer, [to, { e: to.e + ((to.e - from.e) / len) * on, n: to.n + ((to.n - from.n) / len) * on }], false, [], f.dashed === true);
      };
      // Along the line as drawn at its ends (a curve's end runs along its tangent, as the sheet draws it).
      const ends = densify(pts, curves, 0.002);
      // Never where another line goes on straight from the end: that line is where it carries on (stage 329, continuedAt).
      if ((f.runsOn === "start" || f.runsOn === "both") && !continuedAt(doc, byId, f, "start")) stub(ends[1]!, ends[0]!);
      if ((f.runsOn === "end" || f.runsOn === "both") && !continuedAt(doc, byId, f, "end")) stub(ends.at(-2)!, ends.at(-1)!);
    }
    // The extent takes a curve's bulge; the code is written on the line itself, at the middle of the first segment as drawn.
    const drawnLine = densify(pts, curves, 0.05);
    if (curves) all.push(...drawnLine);
    if (pts.length >= 2 && f.code.trim()) {
      const end = curves ? drawnLine.findIndex((q) => q.e === pts[1]!.e && q.n === pts[1]!.n) : 1;
      const mid = drawnLine[Math.max(0, Math.floor((end > 0 ? end : 1) / 2))]!;
      const at = curves && end > 1 ? mid : { e: (pts[0]!.e + pts[1]!.e) / 2, n: (pts[0]!.n + pts[1]!.n) / 2 };
      text(f.layer, at.e, at.n, f.code.trim(), h(2.2), 0, true, false, `feature:${f.id}`);
    }
  }

  // Every lot's boundary, its corners (once each), leg labels and its label with the raised part as its own text.
  const cornerSeen = new Set<string>();
  const legSeen = new Set<string>();
  const post = stripPosts(doc);
  for (const r of input.lots.lots) {
    const parcel = r.parcel;
    if (!parcel || parcel.vertices.length < 2) continue;
    // A lot's curves (ADR 0276) as bulges on their legs, the arcs exactly as the plan's area takes them; their reach in the extent.
    const closed = parcel.vertices.length >= 3;
    polyline("BOUNDARY", parcel.vertices, closed, closed ? ringBulges(parcel.vertices, parcel.curves) : []);
    if (parcel.curves.length > 0) all.push(...densifyRing(parcel.vertices, parcel.curves, 0.05));
    // A reservation strip's corner (stage 336) has no number or mark of its own: its post is the point written there.
    for (const p0 of parcel.vertices) {
      const p = post.has(p0.id) ? byId.get(post.get(p0.id)!) : p0;
      if (!p || cornerSeen.has(p.id)) continue;
      cornerSeen.add(p.id);
      entities.push((w) => {
        w.pair(0, "POINT");
        w.pair(8, "POINTS");
        w.pair(10, num(p.e));
        w.pair(20, num(p.n));
        w.pair(30, num(p.z ?? 0));
      });
      // Its code as recorded, or a mark the sketch gives it, as the sheet letters it (cornerCode, stage 329).
      const mark = cornerCode(doc, p);
      const dot = dotAlone(entryFor(doc.codes, mark));
      if (dot) dotAt(p, 0.55);
      const label = dot ? null : mark && mark !== codeOf(p.code) ? mark : p.code && p.code.trim() ? p.code.trim() : null;
      const coded = numberAt(p, label);
      if (!coded && label) text("BOUNDARY_MARKS", p.e + h(2), p.n - h(1.5), label, h(1.9), 0, false, false, `mark:${p.id}`);
    }
    parcel.legs.forEach((leg0, i) => {
      // A curve (ADR 0276) is labelled once, along its chord: the chord's bearing and distance, its radius and its length along the arc.
      const cv = curveOfLeg(parcel.curves, i, parcel.vertices.length);
      if (cv && !cv.first) return;
      const leg = cv ? { from: leg0.from, to: parcel.vertices[cv.curve.to % parcel.vertices.length]!, bearing: cv.curve.chordBearing, distance: cv.curve.chordDistance } : leg0;
      if (leg.bearing === null) return;
      // A leg two lots share is labelled once, by the first lot that has it.
      const legKey = leg.from.id < leg.to.id ? `${leg.from.id}|${leg.to.id}` : `${leg.to.id}|${leg.from.id}`;
      if (legSeen.has(legKey)) return;
      legSeen.add(legKey);
      let angle = (Math.atan2(leg.to.n - leg.from.n, leg.to.e - leg.from.e) * 180) / Math.PI;
      if (angle > 90) angle -= 180;
      if (angle < -90) angle += 180;
      const dd = doc.settings.distanceDecimals;
      const label = `${formatDms(toDms(leg.bearing, doc.settings.secondDecimals))} ${roundTo(leg.distance, dd).toFixed(dd)}${cv ? ` (R ${roundTo(cv.curve.radius, dd).toFixed(dd)}, arc ${roundTo(cv.curve.arcLength, dd).toFixed(dd)})` : ""}`;
      // On the lot's own side of the leg, so where one lot's corner rests on another's leg the two labels don't overlap.
      const len = Math.hypot(leg.to.e - leg.from.e, leg.to.n - leg.from.n) || 1;
      const inward = parcel.clockwise ? 1 : -1;
      // The words' middle, their half height and 0.7 mm clear of the leg: 1.8 mm at the standard size.
      const clear = h(1.8) + (h(2.2) * (lettering - 1)) / 2;
      const ox = ((leg.to.n - leg.from.n) / len) * clear * inward;
      const oy = (-(leg.to.e - leg.from.e) / len) * clear * inward;
      text("DIMENSIONS", (leg.from.e + leg.to.e) / 2 + ox, (leg.from.n + leg.to.n) / 2 + oy, label, h(2.2), angle, true, false, `leg:${r.lot.id}:${i}`);
    });
    // The lot letters left off the drawing (stage 259) are left off the DXF too, as the sheet shows it.
    if (parcel.vertices.length >= 3 && parcel.crossings.length === 0 && r.lot.label.trim() && doc.settings.noLotLetters !== true) {
      const { label, sup } = r.lot;
      // The lot's name over its extent, and the raised letter after the name: each placed from the heights as lettered.
      const [up, tall] = [h(2) * lettering, h(3.2) * lettering];
      text("LOT_TEXT", parcel.labelAt.e, parcel.labelAt.n + up, `Lot ${label}`, h(3.2), 0, true, false, `lot:${r.lot.id}`);
      if (sup) text("LOT_TEXT", parcel.labelAt.e + tall * 0.62 * (`Lot ${label}`.length / 2 + 0.6), parcel.labelAt.n + up + tall * 0.42, sup, h(2), 0, false, false, `lot:${r.lot.id}`);
      text("LOT_TEXT", parcel.labelAt.e, parcel.labelAt.n - up, formatArp(toArp(parcel.areaM2, doc.settings.perchDecimals)), h(2.4), 0, true, false, `lot-extent:${r.lot.id}`);
    }
  }

  // The numbers the sketch writes at points that aren't lot corners, as the sheet draws them (drawSketchNumbers, stage 323): only for a
  // sketch whose sides were read, at the points the plan draws.
  if (written.answered) {
    const drawn = pointsOnLines(doc, false);
    for (const id of [...written.written].sort()) {
      const p = byId.get(id);
      if (!p || cornerSeen.has(id)) continue;
      const given = (doc.symbols ?? []).find((x) => x.point === p.id)?.code;
      const entry = lookupCode(doc.codes, given ?? codeOf(p.code));
      if (!drawn.has(id) && !(entry && (entry.kind === "mark" || entry.kind === "symbol"))) continue;
      numberAt(p, null);
      all.push(p);
    }
  }

  // Marks and symbols at points that aren't lot corners, as the sheet draws them (drawLoosePoints): the point, and the code's mark, or
  // the symbol's meaning ("Well"). A symbol the plan gives a point (from the sketch, ADR 0249) comes before the point's own code.
  for (const p of input.points) {
    if (cornerSeen.has(p.id)) continue;
    const given = (doc.symbols ?? []).find((x) => x.point === p.id)?.code;
    const entry = lookupCode(doc.codes, given ?? codeOf(p.code));
    if (!entry || (entry.kind !== "mark" && entry.kind !== "symbol")) continue;
    entities.push((w) => {
      w.pair(0, "POINT");
      w.pair(8, "POINTS");
      w.pair(10, num(p.e));
      w.pair(20, num(p.n));
      w.pair(30, num(p.z ?? 0));
    });
    all.push(p);
    if (dotAlone(entry)) dotAt(p, 0.5);
    else text("BOUNDARY_MARKS", p.e + h(2), p.n - h(1.5), entry.kind === "symbol" ? entry.meaning : entry.code, h(1.9), 0, false, false, `mark:${p.id}`);
  }

  // The field points (stage 344, ADR 0346): every surveyed point as a POINT on FIELD_POINTS, and its number (with its height and code when
  // asked) on FIELD_LABELS, up and to the right of it, as CAD point imports write them. In the file whether shown or hidden, the layers off
  // while hidden, so the points always travel with the drawing. Not counted in the extents: the drawing stays the plan's. Only on plans with
  // the setting, so earlier exports are unchanged.
  // Placed symbols (stage 346, ADR 0348): each an INSERT of its block at its grid place, turned and sized to plot as the sheet prints it,
  // and its words beside it. Only while they're shown, and never the hidden ones, as the drawing shows them.
  const placed = shownPlaced(doc).flatMap((s) => {
    const at = placedAt(s, byId);
    return at ? [{ s, at }] : [];
  });
  for (const { s, at } of placed) {
    const entry = librarySymbol(s.symbol);
    const k = (s.size * input.scale) / 1000;
    entities.push((w) => {
      w.pair(0, "INSERT");
      w.pair(8, "SYMBOLS");
      w.pair(2, blockName(entry ? entry.id : "unknown"));
      w.pair(10, num(at.e));
      w.pair(20, num(at.n));
      w.pair(30, "0.0");
      w.pair(41, num(k, 6));
      w.pair(42, num(k, 6));
      w.pair(43, num(k, 6));
      // DXF turns counterclockwise; a placed symbol's turn is clockwise.
      w.pair(50, num(-s.rotate, 4));
    });
    const words = placedWords(s, byId);
    const dw = worn(`symw:${s.id}`);
    if (words && !dw?.hidden)
      entities.push((w) => {
        w.pair(0, "TEXT");
        w.pair(8, "SYMBOL_WORDS");
        w.pair(10, num(at.e + h((entry ? entry.r : 1.5) * s.size + 0.8)));
        w.pair(20, num(at.n - h(1.9) * lettering * 0.35));
        w.pair(30, "0.0");
        w.pair(40, num(h(1.9) * lettering * (dw?.k ?? 1), 3));
        w.pair(1, dxfText(dw?.say(words) ?? words));
        wornPairs(w, dw);
      });
  }
  const blocks = [...new Set(placed.map(({ s }) => (librarySymbol(s.symbol) ? s.symbol : "unknown")))];

  // Only while they're shown, and never those hidden or left unmarked, as the drawing shows them: an export holds nothing its approval
  // doesn't cover (review of stage 344).
  const fieldPoints = doc.fieldPoints?.shown ? doc.fieldPoints : null;
  if (fieldPoints) {
    const worked = new Set((doc.constructed ?? []).map((c) => c.id));
    const hidden = new Set(fieldPoints.hidden);
    const onPlan = fieldPoints.only === "unused" ? onPlanIds(doc, input.points) : null;
    for (const p of input.points) {
      if (worked.has(p.id) || hidden.has(p.id) || onPlan?.has(p.id)) continue;
      entities.push((w) => {
        w.pair(0, "POINT");
        w.pair(8, "FIELD_POINTS");
        w.pair(10, num(p.e));
        w.pair(20, num(p.n));
        w.pair(30, num(p.z ?? 0));
      });
      if (fieldPoints.label === "none") continue;
      const code = codeOf(p.code);
      const words = [p.pointId, ...(fieldPoints.label === "number-height-code" && p.z !== null ? [p.z.toFixed(2)] : []), ...(fieldPoints.label !== "number" && code ? [code] : [])];
      words.forEach((s, k) =>
        entities.push((w) => {
          w.pair(0, "TEXT");
          w.pair(8, "FIELD_LABELS");
          w.pair(10, num(p.e + h(1)));
          w.pair(20, num(p.n + h(1) - k * h(2.2)));
          w.pair(30, "0.0");
          // A checking aid, not the plan's lettering: the sheet keeps these at the template's size too.
          w.pair(40, num(h(1.9), 3));
          w.pair(1, dxfText(s));
        }),
      );
    }
  }

  // Points the surveyor added by themselves (stage 365): a POINT and its name, on layers of their own, so none is taken for a surveyed one.
  const ownPoints = [...ownPointIds(doc)].flatMap((id) => byId.get(id) ?? []);
  for (const p of ownPoints) {
    all.push(p);
    entities.push((w) => {
      w.pair(0, "POINT");
      w.pair(8, "DRAWN_POINTS");
      w.pair(10, num(p.e));
      w.pair(20, num(p.n));
      w.pair(30, "0.0");
      w.pair(0, "TEXT");
      w.pair(8, "DRAWN_NAMES");
      w.pair(10, num(p.e + h(1)));
      w.pair(20, num(p.n + h(1)));
      w.pair(30, "0.0");
      w.pair(40, num(h(1.9) * lettering, 3));
      w.pair(1, dxfText(p.pointId));
    });
  }

  // Words the surveyor wrote on the plan (stage 255): on the Text layer, at the point or the middle of the line, turned to read along it.
  for (const t of doc.texts ?? []) {
    const a = byId.get(t.at);
    if (!a) continue;
    const b = t.along ? byId.get(t.along) : undefined;
    const at = b ? { e: (a.e + b.e) / 2, n: (a.n + b.n) / 2 } : a;
    let turn = b ? (Math.atan2(b.n - a.n, b.e - a.e) * 180) / Math.PI : 0;
    // Read left to right: a line drawn leftwards is lettered from its other end.
    if (turn > 90) turn -= 180;
    if (turn <= -90) turn += 180;
    all.push(at);
    text("TEXT", at.e, at.n, t.text, h(2.2) * (t.size ?? 1), t.turn !== undefined ? -t.turn : turn, true, false, `text:${t.id}`);
  }

  // The surveyor's dimension lines (stage 265, ADR 0273): the line, its extension lines and its distance from the coordinates, at
  // the sheet's offset turned into ground units at the plan's scale.
  for (const d of doc.dimensions ?? []) {
    const a = byId.get(d.from);
    const b = byId.get(d.to);
    if (!a || !b) continue;
    const len = Math.hypot(b.e - a.e, b.n - a.n);
    if (len < 0.005) continue;
    const [lx, ly] = [-(b.n - a.n) / len, (b.e - a.e) / len];
    const o = h(d.offset);
    const [a2, b2] = [{ e: a.e + lx * o, n: a.n + ly * o }, { e: b.e + lx * o, n: b.n + ly * o }];
    polyline("DIMENSIONS", [a, a2], false);
    polyline("DIMENSIONS", [b, b2], false);
    polyline("DIMENSIONS", [a2, b2], false);
    let turn = (Math.atan2(b.n - a.n, b.e - a.e) * 180) / Math.PI;
    if (turn > 90) turn -= 180;
    if (turn <= -90) turn += 180;
    // The text stands on its baseline: where its tops face the line, it goes a text's height further out, so it never crosses it.
    const away = Math.sign(d.offset || 1);
    const rad = (turn * Math.PI) / 180;
    const facesOut = (-Math.sin(rad) * lx + Math.cos(rad) * ly) * away >= 0;
    const out = (facesOut ? h(1.2) : h(1.2) + h(1.9) * lettering) * away;
    text("DIMENSIONS", (a2.e + b2.e) / 2 + lx * out, (a2.n + b2.n) / 2 + ly * out, fmt(len, doc.settings.distanceDecimals), h(1.9), turn, true, false, `dim:${d.id}`);
  }

  // Reservation strips (stage 336, ADR 0339): the posts' line, the strip's inner edge, on the Boundary layer (the lot's ring already runs
  // to its outer edge), and its words along it just outside, as on the sheet.
  for (const st of doc.strips ?? []) {
    const [a, b, oa, ob] = [byId.get(st.from), byId.get(st.to), byId.get(st.corners[0]), byId.get(st.corners[1])];
    if (!a || !b || !oa || !ob) continue;
    // A fence or wall on the posts is that line already: never drawn twice.
    if (!postsCovered(doc, st)) polyline("BOUNDARY", [a, b], false);
    if (!st.label.trim()) continue;
    const [mi, mo] = [{ e: (a.e + b.e) / 2, n: (a.n + b.n) / 2 }, { e: (oa.e + ob.e) / 2, n: (oa.n + ob.n) / 2 }];
    const [dx, dy] = [mo.e - mi.e, mo.n - mi.n];
    const dl = Math.hypot(dx, dy) || 1;
    let turn = (Math.atan2(ob.n - oa.n, ob.e - oa.e) * 180) / Math.PI;
    if (turn > 90) turn -= 180;
    if (turn <= -90) turn += 180;
    const off = h(1.1) + (h(DXF_SMALL_MM) * lettering) / 2;
    text("BOUNDARY", mo.e + (dx / dl) * off, mo.n + (dy / dl) * off, st.label.trim(), h(DXF_SMALL_MM), turn, true, false, `strip:${st.id}`);
  }

  // The surveyor's clitches (stage 332, ADR 0335): the same S, or its half on the side said, across its line or its well's rim, at the
  // sheet's size turned into ground units at the plan's scale, on its line's layer. Left is worked out on the ground, as on the sheet.
  const rims = new Set<string>();
  for (const c of doc.clitches ?? []) {
    const size = clitchHalfHeight(h(DXF_SMALL_MM), c);
    if (onWell(c)) {
      const p = byId.get(c.point);
      if (!p) continue;
      const rad = (c.bearing * Math.PI) / 180;
      const n: [number, number] = [Math.sin(rad), Math.cos(rad)];
      const centre: [number, number] = [p.e + n[0] * h(SYMBOL_R_MM), p.n + n[1] * h(SYMBOL_R_MM)];
      polyline("BOUNDARY_MARKS", clitchStroke("full", centre, [n[1], -n[0]], n, size, c.mirror === true).map(([e, n]) => ({ e, n })), false);
      // The well's rim the clitch crosses, as the sheet draws it: once a well, however many clitches it has.
      if (!rims.has(p.id)) {
        rims.add(p.id);
        entities.push((w) => {
          w.pair(0, "CIRCLE");
          w.pair(8, "BOUNDARY_MARKS");
          w.pair(10, num(p.e));
          w.pair(20, num(p.n));
          w.pair(30, "0.0");
          w.pair(40, num(h(SYMBOL_R_MM)));
        });
      }
      continue;
    }
    const leg = clitchLeg(doc, c.from, c.to);
    const a = byId.get(c.from);
    const b = byId.get(c.to);
    // Not on a curve (the checks say so), as on the sheet.
    if (!leg || leg.curved || !a || !b) continue;
    const len = Math.hypot(b.e - a.e, b.n - a.n);
    if (len < CLITCH_SHORTEST_M) continue;
    const u: [number, number] = [(b.e - a.e) / len, (b.n - a.n) / len];
    const left: [number, number] = [-u[1], u[0]];
    const n: [number, number] = c.kind === "half" && c.side === "right" ? [-left[0], -left[1]] : left;
    let centre: [number, number] = [a.e + (b.e - a.e) * c.at, a.n + (b.n - a.n) * c.at];
    // On a line drawn double (stage 335), as on the sheet: a full S spans both lines; a half on the second line's side reaches past it.
    let reach = size;
    const twin = clitchTwin(leg.featureId ? doc.features.find((f) => f.id === leg.featureId) : undefined, leg.leg, c.from) ?? stripTwin(doc, byId, c.from, c.to);
    if (twin) {
      const toward: [number, number] = twin.onLeft ? left : [-left[0], -left[1]];
      if (c.kind === "full") {
        centre = [centre[0] + toward[0] * (twin.m / 2), centre[1] + toward[1] * (twin.m / 2)];
        reach = size + twin.m / 2;
      } else if (toward[0] * n[0] + toward[1] * n[1] > 0) reach = size + twin.m;
    }
    polyline(leg.layer, clitchStroke(c.kind, centre, u, n, reach, c.mirror === true).map(([e, n]) => ({ e, n })), false);
  }

  // Roads: both edges, the name on the middle line.
  for (const road of doc.roads) {
    const a = road.edgeA.map((id) => byId.get(id)).filter((p): p is SurveyPoint => Boolean(p));
    const b = road.edgeB.map((id) => byId.get(id)).filter((p): p is SurveyPoint => Boolean(p));
    if (a.length >= 2) polyline("ROADS", a, false);
    if (b.length >= 2) polyline("ROADS", b, false);
    const c = roadCentreline(a, b);
    if (road.name.trim() && c.length >= 2) {
      const mid = c[Math.floor((c.length - 1) / 2)]!;
      const next = c[Math.floor((c.length - 1) / 2) + 1] ?? c[0]!;
      let angle = (Math.atan2(next.n - mid.n, next.e - mid.e) * 180) / Math.PI;
      if (angle > 90) angle -= 180;
      if (angle < -90) angle += 180;
      text("ROADS", (mid.e + next.e) / 2, (mid.n + next.n) / 2, road.name.trim(), h(2.2), angle, true, false, `road:${road.id}`);
    }
  }

  // Adjoining-land labels, beside the middle of their leg (only where the lot still has that leg).
  for (const adj of doc.adjoining) {
    const found = input.lots.lots.find((r) => r.lot.id === adj.lot);
    const parcel = found?.parcel;
    if (!found || !parcel || parcel.vertices.length < 3) continue;
    const k = legIndex(found.lot, adj.from, adj.to);
    if (k < 0) continue;
    const a = parcel.vertices[k]!;
    const b = parcel.vertices[(k + 1) % parcel.vertices.length]!;
    const len = Math.hypot(b.e - a.e, b.n - a.n) || 1;
    // Outside the lot: to the left of each leg on a clockwise ring, to the right on an anticlockwise one.
    const sign = parcel.clockwise ? -1 : 1;
    text("ADJOINING", (a.e + b.e) / 2 + ((b.n - a.n) / len) * h(8) * sign, (a.n + b.n) / 2 - ((b.e - a.e) / len) * h(8) * sign, adj.text, h(1.9), 0, true, false, `adjoining:${adj.id}`);
  }

  // Extents, and a note under the drawing saying what the numbers are.
  const es = all.map((p) => p.e);
  const ns = all.map((p) => p.n);
  const ext = all.length ? { minE: Math.min(...es), maxE: Math.max(...es), minN: Math.min(...ns), maxN: Math.max(...ns) } : { minE: 0, maxE: 0, minN: 0, maxN: 0 };
  const crsNote = input.crs ? `${input.crs.name}${input.crs.epsg ? ` (EPSG:${input.crs.epsg})` : ""}` : "coordinate system not set";
  const notes = [
    `${input.projectName}. Units: metres. X = easting, Y = northing, ${crsNote}.`,
    `Bearings: whole-circle from grid north. Text sized for 1:${input.scale}. ${SURVEY_ENGINE_VERSION}.`,
    input.status,
  ];
  notes.forEach((n, i) => text("TEXT", ext.minE, ext.minN - h(8) - i * h(3.5), n, h(2), 0, false, true));

  const w = new Writer();
  w.pair(0, "SECTION");
  w.pair(2, "HEADER");
  w.pair(9, "$ACADVER");
  w.pair(1, "AC1009");
  w.pair(9, "$INSBASE");
  w.pair(10, "0.0");
  w.pair(20, "0.0");
  w.pair(30, "0.0");
  w.pair(9, "$EXTMIN");
  w.pair(10, num(ext.minE));
  w.pair(20, num(ext.minN - h(16)));
  w.pair(30, "0.0");
  w.pair(9, "$EXTMAX");
  w.pair(10, num(ext.maxE));
  w.pair(20, num(ext.maxN));
  w.pair(30, "0.0");
  w.pair(0, "ENDSEC");

  w.pair(0, "SECTION");
  w.pair(2, "TABLES");
  w.pair(0, "TABLE");
  w.pair(2, "LTYPE");
  w.pair(70, 2);
  w.pair(0, "LTYPE");
  w.pair(2, "CONTINUOUS");
  w.pair(70, 0);
  w.pair(3, "Solid line");
  w.pair(72, 65);
  w.pair(73, 0);
  w.pair(40, "0.0");
  w.pair(0, "LTYPE");
  w.pair(2, "DASHED");
  w.pair(70, 0);
  w.pair(3, "Dashed");
  w.pair(72, 65);
  w.pair(73, 2);
  w.pair(40, num(h(2.4), 4));
  w.pair(49, num(h(1.6), 4));
  w.pair(49, num(-h(0.8), 4));
  w.pair(0, "ENDTAB");
  w.pair(0, "TABLE");
  w.pair(2, "LAYER");
  const layers = Object.keys(LAYER_STYLE) as LayerId[];
  // The field points' two layers (stage 344), grey, while they're shown.
  const fieldLayers: { name: string; on: boolean }[] = fieldPoints
    ? [
        { name: "FIELD_POINTS", on: true },
        { name: "FIELD_LABELS", on: fieldPoints.label !== "none" },
      ]
    : [];
  // The placed symbols' two layers (stage 346), while any is drawn.
  const symbolLayers = placed.length > 0 ? ["SYMBOLS", "SYMBOL_WORDS"] : [];
  // The points drawn by hand (stage 365), while any is drawn: off when the sheet's own points or their numbers are.
  if (ownPoints.length > 0) fieldLayers.push({ name: "DRAWN_POINTS", on: doc.layers.POINTS.visible }, { name: "DRAWN_NAMES", on: doc.layers.POINT_NUMBERS.visible });
  w.pair(70, layers.length + 1 + fieldLayers.length + symbolLayers.length);
  w.pair(0, "LAYER");
  w.pair(2, "0");
  w.pair(70, 0);
  w.pair(62, 7);
  w.pair(6, "CONTINUOUS");
  for (const l of layers) {
    const visible = doc.layers[l]?.visible !== false;
    w.pair(0, "LAYER");
    w.pair(2, l);
    w.pair(70, 0);
    // A negative colour number is how DXF marks a layer that is off.
    w.pair(62, visible ? LAYER_STYLE[l].color : -LAYER_STYLE[l].color);
    w.pair(6, LAYER_STYLE[l].ltype);
  }
  for (const l of fieldLayers) {
    w.pair(0, "LAYER");
    w.pair(2, l.name);
    w.pair(70, 0);
    w.pair(62, l.on ? 8 : -8);
    w.pair(6, "CONTINUOUS");
  }
  for (const l of symbolLayers) {
    w.pair(0, "LAYER");
    w.pair(2, l);
    w.pair(70, 0);
    w.pair(62, 7);
    w.pair(6, "CONTINUOUS");
  }
  w.pair(0, "ENDTAB");
  w.pair(0, "TABLE");
  w.pair(2, "STYLE");
  // The fonts the plan's words are lettered in are known once they're written, so they're written first, apart.
  const drawn = new Writer();
  for (const e of entities) e(drawn);
  w.pair(70, 1 + styles.size);
  w.pair(0, "STYLE");
  w.pair(2, "STANDARD");
  w.pair(70, 0);
  w.pair(40, "0.0");
  w.pair(41, "1.0");
  w.pair(50, "0.0");
  w.pair(71, 0);
  w.pair(42, num(h(2.2), 3));
  w.pair(3, "txt");
  w.pair(4, "");
  for (const [name, file] of styles) {
    w.pair(0, "STYLE");
    w.pair(2, name);
    w.pair(70, 0);
    w.pair(40, "0.0");
    w.pair(41, "1.0");
    w.pair(50, "0.0");
    w.pair(71, 0);
    w.pair(42, num(h(2.2), 3));
    w.pair(3, file);
    w.pair(4, "");
  }
  w.pair(0, "ENDTAB");
  w.pair(0, "ENDSEC");

  // One block per placed symbol used (stage 346), drawn in millimetres of paper, y up as the model is: the INSERTs size and turn them.
  if (blocks.length > 0) {
    w.pair(0, "SECTION");
    w.pair(2, "BLOCKS");
    for (const id of blocks) writeBlock(w, id);
    w.pair(0, "ENDSEC");
  }

  w.pair(0, "SECTION");
  w.pair(2, "ENTITIES");
  w.add(drawn);
  w.pair(0, "ENDSEC");
  w.pair(0, "EOF");
  return w.toString();
}
