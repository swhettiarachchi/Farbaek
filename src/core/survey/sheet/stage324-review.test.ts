/**
 * What a fresh review of stage 324 found (ADR 0327), each now a test, on SYNTHETIC points: a 20 m square lot, a lot north of it whose side
 * the square's corners lie on, a U-shaped lot and a lot closed by repeating its first point.
 */
import { describe, expect, it } from "vitest";
import { acceptSketch, type SketchOutputReading, type SketchReading } from "../autosurvey/sketch";
import { commonCodes } from "../codes";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "../document";
import { writeDxf } from "../export/dxf";
import { computeLots } from "../lots";
import type { SurveyPoint } from "../parcel";
import { sketchNumbers } from "../sketchintel/number-sides";
import { buildPlan } from "../view";
import { interiorAt } from "./number-place";

const D = Math.PI / 180;
const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e, n, z: null, code: null });
const E0 = 500_000;
const N0 = 600_000;
const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [20, 0], 3: [20, 20], 4: [0, 20], 5: [-10, -8], 6: [32, -6], 7: [30, 30], 8: [-8, 28] };
const POINTS = Object.entries(XY).map(([l, [e, n]]) => at(l, E0 + e, N0 + n));
const id = (l: string) => POINTS.find((p) => p.pointId === l)!.id;

const ACROSS: Record<string, [number, number]> = { above: [0, -1], below: [0, 1], left: [-1, 0], right: [1, 0], "above left": [-1, -1], "above right": [1, -1], "below left": [-1, 1], "below right": [1, 1] };
function sketchOf(sides: Record<string, string[]>, within: Record<string, string[]> = {}, xy = XY): NonNullable<SurveyDocument["sketch"]> {
  const readings: SketchReading[] = Object.entries(xy).map(([l, [e, n]], i) => {
    const ss = sides[l] ?? ["above right"];
    const [dx, dy] = ACROSS[ss[0]!]!;
    const k = 12 / Math.hypot(dx, dy);
    return { id: `r${i + 1}`, file: "s.jpg", kind: "point", text: l, from: "", to: "", near: "", photo: { x: Math.round(200 + 8 * e + dx * k), y: Math.round(800 - 8 * n + dy * k) }, sides: ss as SketchReading["sides"], ...(within[l] ? { within: within[l] as SketchReading["within"] } : {}) };
  });
  return { model: "claude-opus-5-5", readAt: "2026-11-30T09:00:00Z", files: ["s.jpg"], readings, unreadable: [] };
}
const doc = (more: Partial<SurveyDocument> = {}, lots = [{ id: "lotA", label: "A", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" }]): SurveyDocument =>
  surveyDocumentSchema.parse({ ...emptyDocument(), codes: commonCodes(), lots, settings: { ...emptyDocument().settings, scale: 500 }, ...more });
const items = (d: SurveyDocument, pts = POINTS) => buildPlan({ points: pts, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null }).sheet.pages[0]!.items;
const numberAt = (d: SurveyDocument, l: string, pts = POINTS) => {
  const all = items(d, pts);
  const pid = pts.find((p) => p.pointId === l)!.id;
  const t = all.find((i) => i.kind === "text" && i.entity === `pt:${pid}` && i.layer === "POINT_NUMBERS");
  const c = all.find((i) => i.kind === "circle" && i.entity === `pt:${pid}`);
  if (!t || t.kind !== "text" || !c || c.kind !== "circle") throw new Error(`${l} is numbered`);
  return { dx: t.x - c.cx, dy: t.y - t.size * 0.35 - c.cy };
};
function dxfTexts(d: SurveyDocument, pts = POINTS) {
  const dxf = writeDxf({ document: d, points: pts, lots: computeLots(pts, d.lots), crs: null, scale: 500, projectName: "Synthetic", status: "DRAFT" });
  const rows = dxf.split(String.fromCharCode(10)).map((x) => x.trim());
  const texts: { layer: string; x: number; y: number; s: string }[] = [];
  rows.forEach((v, i) => {
    if (v !== "TEXT" || rows[i - 1] !== "0") return;
    const t: Record<string, string> = {};
    for (let j = i + 1; j < rows.length && rows[j] !== "0"; j += 2) t[rows[j]!] = rows[j + 1]!;
    texts.push({ layer: t["8"]!, x: Number(t["10"]), y: Number(t["20"]), s: t["1"]! });
  });
  return texts;
}

describe("with no side word agreed, a number the reads say is outside stays outside, in the DXF as on the sheet", () => {
  it("keeps corner 1's number outside the lot, as the sheet does", () => {
    // Sides split (left and right): no agreed side. Both reads: outside.
    const d = doc({ sketch: sketchOf({ "1": ["left", "right"] }, { "1": ["outside", "outside"] }) });
    const n = sketchNumbers(d.sketch, POINTS);
    expect(n.sides.has(id("1"))).toBe(false);
    expect(n.within.get(id("1"))?.is).toBe("outside");
    const sheet = numberAt(d, "1");
    // The page's y runs down: outside the south-west corner is left or below it.
    expect(sheet.dx < 0 || sheet.dy > 0).toBe(true);
    const one = dxfTexts(d).find((t) => t.layer === "POINT_NUMBERS" && t.s === "1")!;
    expect(one.x < E0 || one.y < N0).toBe(true);
  });
});


describe("an unsure on one reading of a point counts against another reading of it", () => {
  it("doesn't take inside 1 of 1 when another reading of the same point was unsure", () => {
    // Two photos of the same sketch, each with every number; point 1 unsure on the first, inside on the second.
    const mk = (image: number, w: string): SketchOutputReading[] =>
      Object.entries(XY).map(([l, [e, n]]) => ({ image, kind: "point", text: l, from: "", to: "", near: "", photoX: Math.round(200 + 8 * e + 8), photoY: Math.round(800 - 8 * n - 8), side: "above right", within: l === "1" ? (w as SketchOutputReading["within"]) : "none" }));
    const rec = acceptSketch({ readings: [...mk(0, "unsure"), ...mk(1, "inside")], unreadable: [] }, ["s.jpg", "t.jpg"], "claude-opus-5-5", new Date("2026-11-30T09:00:00Z"));
    const n = sketchNumbers(rec, POINTS);
    // Answers for point 1: unsure, inside: 1 of 2 is not more than half.
    expect(n.within.has(id("1"))).toBe(false);
  });
});


describe("a corner on another lot's side: inside either lot is inside the land", () => {
  it("inside: a number written in lot B (above) stays inside the land, near where the sketch writes it", () => {
    // A: square 0..20. B: north of it, from (-10,20) to (30,20) to (30,40) to (-10,40): A's corners 3 and 4 lie on B's south side.
    const xy: Record<string, [number, number]> = { ...XY, 9: [-10, 20], 10: [30, 20], 11: [30, 40], 12: [-10, 40] };
    const pts = Object.entries(xy).map(([l, [e, n]]) => at(l, E0 + e, N0 + n));
    const pidOf = (l: string) => pts.find((p) => p.pointId === l)!.id;
    const lots = [
      { id: "lotA", label: "A", sup: "", points: ["1", "2", "3", "4"].map(pidOf), note: "" },
      { id: "lotB", label: "B", sup: "", points: ["9", "10", "11", "12"].map(pidOf), note: "" },
    ];
    // Corner 3 (20,20): sketch writes it above (in lot B), reads say inside the land.
    const d = doc({ sketch: sketchOf({ "3": ["above"] }, { "3": ["inside", "inside"] }, xy) }, lots);
    const three = numberAt(d, "3", pts);
    // Above on the page: dy < 0 (in lot B, inside the land, where the sketch writes it).
    expect(three.dy).toBeLessThan(0);
  });
});


describe("a lot closed by repeating its first point has its corner's inside", () => {
  it("interiorAt at the repeated point", () => {
    const ring: [number, number][] = [
      [0, 0],
      [20, 0],
      [20, 20],
      [0, 20],
      [0, 0],
    ];
    const s = interiorAt(ring, 0);
    expect(s.width).toBeCloseTo(90 * D, 6);
  });
});


describe("a corner on another lot's side: outside is outside both lots", () => {
  it("a number the reads say is outside the land isn't written inside lot B", () => {
    const xy: Record<string, [number, number]> = { ...XY, 9: [-10, 20], 10: [30, 20], 11: [30, 40], 12: [-10, 40] };
    const pts = Object.entries(xy).map(([l, [e, n]]) => at(l, E0 + e, N0 + n));
    const pidOf = (l: string) => pts.find((p) => p.pointId === l)!.id;
    const lots = [
      { id: "lotA", label: "A", sup: "", points: ["1", "2", "3", "4"].map(pidOf), note: "" },
      { id: "lotB", label: "B", sup: "", points: ["9", "10", "11", "12"].map(pidOf), note: "" },
    ];
    const d = doc({ sketch: sketchOf({ "3": ["above right"] }, { "3": ["outside", "outside"] }, xy) }, lots);
    const three = numberAt(d, "3", pts);
    const [e, n] = [20 + three.dx * 0.5, 20 - three.dy * 0.5];
    const t = dxfTexts(d, pts).find((x) => x.layer === "POINT_NUMBERS" && x.s === "3")!;
    // Outside the land near corner 3 is only the south-east quadrant: e > 20 and n < 20, on the sheet and in the DXF (its middle).
    expect(e > 20 && n < 20).toBe(true);
    expect(t.x - E0 > 20 && t.y - N0 + 1.1 * 0.35 < 20).toBe(true);
  });
});


describe("the sheet and the DXF choose alike on an exact tie", () => {
  it("agree", () => {
    const d = doc({ sketch: sketchOf({ "1": ["below left"] }, { "1": ["inside", "inside"] }) });
    const s = numberAt(d, "1");
    const t = dxfTexts(d).find((x) => x.layer === "POINT_NUMBERS" && x.s === "1")!;
    const sheetWay = Math.atan2(-s.dy, s.dx) / D;
    const dxfWay = Math.atan2(t.y - N0 + 1.1 * 0.35, t.x - E0) / D;
    expect(Math.sign(sheetWay - 45)).toBe(Math.sign(dxfWay - 45));
  });
});


describe("a lot closed by repeating its first point keeps its corner's number inside", () => {
  it("corner 1, inside", () => {
    const lots = [{ id: "lotA", label: "A", sup: "", points: ["1", "2", "3", "4", "1"].map(id), note: "" }];
    for (const side of ["right", "below left", "above"]) {
      const d = doc({ sketch: sketchOf({ "1": [side] }, { "1": ["inside", "inside"] }) }, lots);
      const s = numberAt(d, "1");
      const t = dxfTexts(d).find((x) => x.layer === "POINT_NUMBERS" && x.s === "1")!;
      // Inside the south-west corner: up and right on the page; east and north of it in the DXF (its middle).
      expect(s.dx > 0 && s.dy < 0, side).toBe(true);
      expect(t.x > E0 && t.y + 1.1 * 0.35 > N0, side).toBe(true);
    }
    const d = doc({ sketch: sketchOf({ "1": ["right"] }, { "1": ["inside", "inside"] }) }, lots);
    const s = numberAt(d, "1");
    expect(s.dx > 0 && s.dy < 0).toBe(true);
  });
});


describe("a re-entrant corner's number the reads say is outside stays outside with no side agreed", () => {
  it("sheet and DXF keep it outside", () => {
    const xy: Record<string, [number, number]> = { 1: [0, 0], 2: [30, 0], 3: [30, 20], 4: [20, 20], 5: [20, 5], 6: [10, 5], 7: [10, 20], 8: [0, 20], 9: [-10, -8], 10: [40, -6], 11: [38, 30], 12: [-8, 28] };
    const pts = Object.entries(xy).map(([l, [e, n]]) => at(l, E0 + e, N0 + n));
    const pidOf = (l: string) => pts.find((p) => p.pointId === l)!.id;
    const ring = ["1", "2", "3", "4", "5", "6", "7", "8"];
    const lots = [{ id: "lotA", label: "A", sup: "", points: ring.map(pidOf), note: "" }];
    const inRing = (x: number, y: number) => {
      const r = ring.map((l) => xy[l]!);
      let inside = false;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i]!;
        const [xj, yj] = r[j]!;
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    };
    const bad: string[] = [];
    for (const pt of ["5", "6"]) {
      const d = doc({ sketch: sketchOf({ [pt]: ["left", "right"] }, { [pt]: ["outside", "outside"] }, xy) }, lots);
      const p = xy[pt]!;
      const s = numberAt(d, pt, pts);
      const [e, n] = [p[0] + s.dx * 0.5, p[1] - s.dy * 0.5];
      const t = dxfTexts(d, pts).find((x) => x.layer === "POINT_NUMBERS" && x.s === pt)!;
      const [de, dn] = [t.x - E0, t.y - N0 + 1.1 * 0.35];
      bad.push(`${pt}: sheet (${e.toFixed(2)},${n.toFixed(2)}) ${inRing(e, n) ? "IN" : "out"}; dxf (${de.toFixed(2)},${dn.toFixed(2)}) ${inRing(de, dn) ? "IN" : "out"}`);
    }
    expect(bad.some((b) => b.includes("IN"))).toBe(false);
  });
});

