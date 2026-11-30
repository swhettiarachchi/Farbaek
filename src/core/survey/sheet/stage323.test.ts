/**
 * Point numbers written on the sketch's side of their points (stage 323, ADR 0326), on SYNTHETIC points: a 20 m square lot, four points
 * round it so the sketch's photo has a fit, and a thin triangle whose sharp corner has no room inside. The sketch is drawn north up; its
 * sides are written here as the reader gives them.
 */
import { describe, expect, it } from "vitest";
import type { SketchReading } from "../autosurvey/sketch";
import { commonCodes } from "../codes";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "../document";
import { writeDxf } from "../export/dxf";
import { computeLots } from "../lots";
import { sketchReport, sketchReportMarkdown, writtenSideSentence } from "../sketchintel/report";
import type { SurveyPoint } from "../parcel";
import { buildPlan } from "../view";
import { apart, numberPlaces } from "./number-place";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e, n, z: null, code: null });
const E0 = 500_000;
const N0 = 600_000;
const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [20, 0], 3: [20, 20], 4: [0, 20], 5: [-10, -8], 6: [32, -6], 7: [30, 30], 8: [-8, 28], 9: [60, 0], 10: [90, 0], 11: [90, 11] };
const POINTS = Object.entries(XY).map(([l, [e, n]]) => at(l, E0 + e, N0 + n));
const id = (l: string) => POINTS.find((p) => p.pointId === l)!.id;

const ACROSS: Record<string, [number, number]> = { above: [0, -1], below: [0, 1], left: [-1, 0], right: [1, 0], "above left": [-1, -1], "above right": [1, -1], "below left": [-1, 1], "below right": [1, 1] };
/** The sketch: every number written 12 units from its point on a photo drawn north up at 8 units a metre, to the side named. */
function sketchOf(sides: Record<string, string>): NonNullable<SurveyDocument["sketch"]> {
  const readings: SketchReading[] = Object.entries(XY).map(([l, [e, n]], i) => {
    const side = sides[l] ?? "above right";
    const [dx, dy] = ACROSS[side]!;
    const k = 12 / Math.hypot(dx, dy);
    return { id: `r${i + 1}`, file: "s.jpg", kind: "point", text: l, from: "", to: "", near: "", photo: { x: Math.round(200 + 8 * e + dx * k), y: Math.round(800 - 8 * n + dy * k) }, sides: [side] as SketchReading["sides"] };
  });
  return { model: "claude-opus-5-5", readAt: "2026-11-30T09:00:00Z", files: ["s.jpg"], readings, unreadable: [] };
}

const doc = (more: Partial<SurveyDocument> = {}, lots = [["1", "2", "3", "4"]]): SurveyDocument =>
  surveyDocumentSchema.parse({
    ...emptyDocument(),
    codes: commonCodes(),
    lots: lots.map((ps, i) => ({ id: `lot${i}`, label: String.fromCharCode(65 + i), sup: "", points: ps.map(id), note: "" })),
    settings: { ...emptyDocument().settings, scale: 500 },
    ...more,
  });
const sheetOf = (d: SurveyDocument) => buildPlan({ points: POINTS, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null }).sheet;
const numberAt = (d: SurveyDocument, l: string) => {
  const items = sheetOf(d).pages[0]!.items;
  const t = items.find((i) => i.kind === "text" && i.entity === `pt:${id(l)}` && i.layer === "POINT_NUMBERS");
  const c = items.find((i) => i.kind === "circle" && i.entity === `pt:${id(l)}`);
  return t && t.kind === "text" && c && c.kind === "circle" ? { dx: t.x - c.cx, dy: t.y - t.size * 0.35 - c.cy, text: t.text } : null;
};
/** The way on the page from a corner to its number, in degrees, y down. */
const pageDeg = (v: { dx: number; dy: number }) => (Math.atan2(v.dy, v.dx) * 180) / Math.PI;

describe("where a number goes beside its point", () => {
  const D = Math.PI / 180;

  it("in the part between the point's lines the sketch writes it in: nearest its way first, never nearer a line than 10°", () => {
    // A corner whose lines leave to the right (0°) and down (90°, y down): inside the lot is between them.
    const p = numberPlaces(40 * D, [0, 90 * D], [0, 45 * D, 135 * D]);
    // The fixed ways at 15° steps come after the plan's own three: 45°, 30°, 60°, 15° and 75° are in the part and near 40°, nearest first.
    expect(p.order.slice(0, 5).map((i) => Math.round(p.angles[i]! / D))).toEqual([45, 30, 60, 15, 75]);
    expect(p.order.slice(0, 5)).toEqual([6, 5, 7, 4, 8]);
    // Then the plan's own place in the part (45°), then the others by how near they are.
    expect(p.order.slice(5)).toEqual([1, 0, 2]);
    // Only those may be taken among the fixed ways; the plan's own always may.
    expect(p.admissible.map((x, i) => (x ? i : -1)).filter((i) => i >= 0)).toEqual([0, 1, 2, 4, 5, 6, 7, 8]);
    expect(p.order.slice(0, 5).every((i) => p.inPart(p.angles[i]!) && apart(p.angles[i]!, 0) >= 10 * D - 1e-9 && apart(p.angles[i]!, 90 * D) >= 10 * D - 1e-9)).toBe(true);
  });

  it("numbers every place the same whatever the lines and the photo's fit do, so a dragged number keeps its place", () => {
    const a = numberPlaces(40 * D, [0, 90 * D], [0, 45 * D, 135 * D]);
    const b = numberPlaces(-120 * D, [10 * D, 200 * D, 300 * D], [0, 45 * D, 135 * D]);
    expect(b.angles.slice(0, 27)).toEqual(a.angles.slice(0, 27));
    expect(a.angles[3 + 4]).toBeCloseTo(60 * D, 12);
  });

  it("keeps a way that's on a line on the sketch's side of it, and the sketch's side is within a quarter turn of its way", () => {
    const near = numberPlaces(4 * D, [0, 90 * D], []);
    expect(near.angles[near.order[0]!]).toBeCloseTo(15 * D, 9);
    const outside = numberPlaces(-100 * D, [0, 90 * D], []);
    expect(outside.inPart(180 * D)).toBe(true);
    expect(outside.inPart(45 * D)).toBe(false);
    // Across a single line, or with no line at all: the side asked, not anywhere off the line.
    const one = numberPlaces(-90 * D, [0], []);
    expect(one.inPart(-110 * D)).toBe(true);
    expect(one.inPart(90 * D)).toBe(false);
    expect(one.inPart(3 * D)).toBe(false);
    expect(numberPlaces(0, [], []).inPart(Math.PI)).toBe(false);
    expect(numberPlaces(0, [], []).inPart(60 * D)).toBe(true);
  });

  it("gives a part too narrow for any fixed way its middle", () => {
    const p = numberPlaces(7 * D, [2 * D, 13 * D], []);
    expect(p.angles).toHaveLength(25);
    expect(p.order[0]).toBe(24);
    expect(p.angles[24]).toBeCloseTo(7.5 * D, 9);
  });
});

describe("point numbers on the sheet", () => {
  it("writes each corner's number on the side the sketch writes it: inside the lot's corner when the sketch does", () => {
    // Corner 1 (south-west) has its number above right on the sketch: inside the lot. Corner 3's below left: inside too.
    const d = doc({ sketch: sketchOf({ "1": "above right", "3": "below left", "2": "below right", "4": "left" }) });
    const one = numberAt(d, "1")!;
    expect(one.text).toBe("1");
    expect(apart(pageDeg(one) * (Math.PI / 180), -45 * (Math.PI / 180))).toBeLessThan(0.4);
    const three = numberAt(d, "3")!;
    expect(apart(pageDeg(three) * (Math.PI / 180), 135 * (Math.PI / 180))).toBeLessThan(0.4);
    // 2 is outside, south-east of its corner; 4 left, west of its corner, outside.
    expect(numberAt(d, "2")!.dx).toBeGreaterThan(0);
    expect(numberAt(d, "2")!.dy).toBeGreaterThan(0);
    expect(numberAt(d, "4")!.dx).toBeLessThan(0);
    expect(sheetOf(d).findings.some((f) => f.code === "NUMBERS_OFF_SKETCH_SIDE")).toBe(false);
  });

  it("without the sketch's sides, the classic layout writes no numbers unless bearings and distances are on the face, and then away from the lot as before", () => {
    const plain = doc();
    expect(numberAt(plain, "1")).toBeNull();
    const face = doc({ settings: { ...emptyDocument().settings, scale: 500, faceDimensions: true } });
    const one = numberAt(face, "1")!;
    // Away from the lot: south-west of its corner.
    expect(one.dx).toBeLessThan(0);
    expect(one.dy).toBeGreaterThan(0);
  });

  it("numbers every lot corner once the sketch's sides are read, a corner the sketch writes no number at too, away from the lot", () => {
    const sk = sketchOf({});
    const d = doc({ sketch: { ...sk, readings: sk.readings.filter((r) => r.text !== "2") } });
    const two = numberAt(d, "2")!;
    expect(two.text).toBe("2");
    // Corner 2 is the south-east one: away from the lot is down and right.
    expect(two.dx).toBeGreaterThan(0);
    expect(two.dy).toBeGreaterThan(0);
  });

  it("hides them with the Point numbers layer", () => {
    const d = doc({ sketch: sketchOf({}) });
    expect(numberAt(d, "1")).not.toBeNull();
    const hidden = { ...d, layers: { ...d.layers, POINT_NUMBERS: { visible: false, locked: false } } };
    expect(numberAt(hidden, "1")).toBeNull();
  });

  it("leaves a number the surveyor dragged where they put it", () => {
    const before = doc({ settings: { ...emptyDocument().settings, scale: 500, faceDimensions: true }, labelOffsets: { [`pt:${id("1")}`]: { dx: 1, dy: -0.5, slot: 0 } } });
    const after = { ...before, sketch: sketchOf({ "1": "above right" }) };
    expect(numberAt(before, "1")).not.toBeNull();
    expect(numberAt(after, "1")).toEqual(numberAt(before, "1"));
    // Not dragged, the sketch's side wins: above right, inside the lot.
    const free = { ...after, labelOffsets: {} };
    expect(numberAt(free, "1")!.dx).toBeGreaterThan(0);
    expect(numberAt(free, "1")!.dy).toBeLessThan(0);
  });

  it("numbers the points of a line the sketch numbers, on its side, once the sketch's sides are read; never a point the plan doesn't draw", () => {
    // A wall from 5 to 6 south of the lot: the sketch writes 5 below it and 6 above it. 7 and 8 are written but not drawn.
    const wall = { id: "w", layer: "WALLS" as const, code: "MW", closed: false, points: [id("5"), id("6")] };
    const d = doc({ features: [wall], sketch: sketchOf({ "5": "below", "6": "above" }) });
    const five = numberAt(d, "5");
    const six = numberAt(d, "6");
    // No circle at a wall's end: read the number against the point itself.
    const page = sheetOf(d).pages[0]!.items;
    const t = (l: string) => page.find((i) => i.kind === "text" && i.entity === `pt:${id(l)}` && i.layer === "POINT_NUMBERS");
    expect(five).toBeNull();
    expect(six).toBeNull();
    expect(t("5")).toBeDefined();
    expect(t("6")).toBeDefined();
    expect(t("7")).toBeUndefined();
    expect(t("8")).toBeUndefined();
    // 5 below the wall and 6 above it: which side of the wall's line, on the page (y down), each number's middle is.
    const path = page.find((i) => i.kind === "path" && i.entity === "feature:w");
    if (!path || path.kind !== "path") throw new Error("the wall is drawn");
    const [a, b] = [path.points[0]!, path.points[path.points.length - 1]!];
    const side = (l: string) => {
      const q = t(l)!;
      if (q.kind !== "text") throw new Error("a number is text");
      return Math.sign((b[0] - a[0]) * (q.y - q.size * 0.35 - a[1]) - (b[1] - a[1]) * (q.x - a[0]));
    };
    expect(side("5")).toBe(1);
    expect(side("6")).toBe(-1);
    // Without sides read, a sketch's numbers at a line's points aren't added: the plan reads as it did.
    const old = doc({ features: [wall], sketch: { ...sketchOf({}), readings: sketchOf({}).readings.map(({ sides: _, ...r }) => (void _, r)) } });
    expect(sheetOf(old).pages[0]!.items.some((i) => i.kind === "text" && i.entity === `pt:${id("5")}`)).toBe(false);
  });

  it("writes the DXF's corner numbers on the sketch's side too, and says each number's side in the report", () => {
    const d = doc({ sketch: sketchOf({ "1": "above right", "3": "below left" }) });
    const dxf = writeDxf({ document: d, points: POINTS, lots: computeLots(POINTS, d.lots), crs: null, scale: 500, projectName: "Synthetic", status: "DRAFT" });
    const rows = dxf.split(/\r?\n/).map((x) => x.trim());
    // Each TEXT on POINT_NUMBERS: its insertion, from the pairs after it.
    const numbers: Record<string, { e: number; n: number }> = {};
    rows.forEach((v, i) => {
      if (v !== "TEXT" || rows[i + 2] !== "POINT_NUMBERS") return;
      const at = (code: string) => Number(rows[rows.indexOf(code, i) + 1]);
      const value = rows[rows.indexOf("1", i + 3) + 1]!;
      numbers[value] = { e: at("10"), n: at("20") };
    });
    // 1 is the south-west corner: its number up and right, inside; 3 the north-east: down and left, inside.
    expect(numbers["1"]!.e).toBeGreaterThan(E0);
    expect(numbers["1"]!.n).toBeGreaterThan(N0);
    expect(numbers["3"]!.e).toBeLessThan(E0 + 20);
    expect(numbers["3"]!.n).toBeLessThan(N0 + 20);
    const report = sketchReport({ sketch: d.sketch!, points: POINTS, codes: d.codes, crs: null, interpretation: null });
    const one = report.points.find((p) => p.label === "1")!;
    expect(one.written).toEqual({ words: "above right", agree: 1, of: 1 });
    expect(writtenSideSentence(one.written!)).toBe("Written above right of its mark, as read: the plan writes it on that side when there's room.");
    expect(sketchReportMarkdown(report)).toContain("| Side of its mark |");
    // Two reads that disagree: unsettled, said so.
    const split = { ...d.sketch!, readings: d.sketch!.readings.map((r) => (r.text === "2" ? { ...r, sides: ["left", "right"] as SketchReading["sides"] } : r)) };
    const two = sketchReport({ sketch: split, points: POINTS, codes: d.codes, crs: null, interpretation: null }).points.find((p) => p.label === "2")!;
    expect(two.written).toBe("unsettled");
  });

  it("leaves a number dragged from any of its places where it was put when a wall is added from its corner", () => {
    const base = doc({ sketch: sketchOf({ "1": "above right" }) });
    const entity = `pt:${id("1")}`;
    const wall = { id: "w", layer: "WALLS" as const, code: "MW", closed: false, points: [id("1"), id("3")] };
    const at = (d: SurveyDocument) => {
      const items = sheetOf(d).pages[0]!.items;
      const t = items.find((i) => i.kind === "text" && i.entity === entity);
      const c = items.find((i) => i.kind === "circle" && i.entity === entity);
      if (!t || t.kind !== "text" || !c || c.kind !== "circle") throw new Error("drawn");
      return { dx: t.x - c.cx, dy: t.y - c.cy, slot: t.slot };
    };
    // Where the first pass put it, and every place the classic layout's number can be saved at.
    const slots = new Set<number>([at(base).slot!]);
    for (let slot = 0; slot < 32; slot++) slots.add(slot);
    for (const slot of slots) {
      const dragged = { ...base, labelOffsets: { [entity]: { dx: 0.5, dy: 0.5, slot } } };
      const a = at(dragged);
      const b = at({ ...dragged, features: [wall] });
      expect(Math.hypot(a.dx - b.dx, a.dy - b.dy), `slot ${slot}`).toBeLessThan(1e-9);
    }
  });

  it("keeps a mark's label where it was on the classic face, dragged or not, and writes the corner's number apart from it", () => {
    const coded = POINTS.map((p) => (["1", "2", "3", "4"].includes(p.pointId) ? { ...p, code: "St" } : p));
    const sheet = (d: SurveyDocument) => buildPlan({ points: coded, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null }).sheet.pages[0]!.items;
    const rel = (d: SurveyDocument, entity: string) => {
      const items = sheet(d);
      const t = items.find((i) => i.kind === "text" && i.entity === entity);
      const c = items.find((i) => i.kind === "circle" && i.entity === `pt:${id("1")}`);
      return t && t.kind === "text" && c && c.kind === "circle" ? { dx: t.x - c.cx, dy: t.y - c.cy, color: t.color } : null;
    };
    for (const offsets of [{}, { [`mark:${id("1")}`]: { dx: 1, dy: 1, slot: 0 } }]) {
      const before = doc({ labelOffsets: offsets });
      const after = { ...before, sketch: sketchOf({ "1": "above right" }) };
      expect(rel(before, `mark:${id("1")}`)).not.toBeNull();
      expect(rel(after, `mark:${id("1")}`)).toEqual(rel(before, `mark:${id("1")}`));
      // The number: above right of the corner, inside the lot, whatever the mark's drag.
      const n = rel(after, `pt:${id("1")}`)!;
      expect(n.dx).toBeGreaterThan(0);
      expect(n.dy).toBeLessThan(0);
    }
  });

  it("draws no number at a hidden line's points, and a hidden line doesn't split a corner's space", () => {
    const wall = { id: "w", layer: "WALLS" as const, code: "MW", closed: false, points: [id("5"), id("6")] };
    const d = doc({ features: [wall], sketch: sketchOf({ "5": "below", "6": "above" }) });
    const hidden = { ...d, layers: { ...d.layers, WALLS: { visible: false, locked: false } } };
    expect(sheetOf(hidden).pages[0]!.items.some((i) => i.kind === "text" && i.entity === `pt:${id("5")}`)).toBe(false);
    // A hidden wall from corner 1 into the lot: corner 1's number is where it is with no wall at all.
    const through = { id: "x", layer: "WALLS" as const, code: "MW", closed: false, points: [id("1"), id("3")] };
    const plain = doc({ sketch: sketchOf({ "1": "above right" }) });
    const withHidden = { ...plain, features: [through], layers: { ...plain.layers, WALLS: { visible: false, locked: false } } };
    expect(numberAt(withHidden, "1")).toEqual(numberAt(plain, "1"));
  });

  it("writes the DXF's number and its mark's code as one block on the sketch's side, never one over the other", () => {
    const coded = POINTS.map((p) => (p.pointId === "1" ? { ...p, code: "St" } : p));
    const d = doc({ sketch: sketchOf({ "1": "right" }) });
    const dxf = writeDxf({ document: d, points: coded, lots: computeLots(coded, d.lots), crs: null, scale: 500, projectName: "Synthetic", status: "DRAFT" });
    const rows = dxf.split(String.fromCharCode(10)).map((x) => x.trim());
    const texts: { layer: string; x: number; y: number; h: number; s: string }[] = [];
    rows.forEach((v, i) => {
      if (v !== "TEXT" || rows[i - 1] !== "0") return;
      const t: Record<string, string> = {};
      for (let j = i + 1; j < rows.length && rows[j] !== "0"; j += 2) t[rows[j]!] = rows[j + 1]!;
      texts.push({ layer: t["8"]!, x: Number(t["10"]), y: Number(t["20"]), h: Number(t["40"]), s: t["1"]! });
    });
    const num = texts.find((t) => t.layer === "POINT_NUMBERS" && t.s === "1")!;
    const marks = texts.filter((t) => t.layer === "BOUNDARY_MARKS" && t.s === "St");
    // One code for the corner, in the block: centred under the number, east of the corner.
    expect(marks).toHaveLength(1);
    const box = (t: (typeof texts)[number]) => ({ x0: t.x - (0.6 * t.h * t.s.length) / 2, x1: t.x + (0.6 * t.h * t.s.length) / 2, y0: t.y, y1: t.y + t.h });
    const [a, b] = [box(num), box(marks[0]!)];
    expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1).toBe(false);
    expect(num.x).toBeGreaterThan(E0);
    expect(marks[0]!.y).toBeLessThan(num.y);
  });

  it("says a side wasn't used when the number couldn't be tied to its point, not that the reads disagree", () => {
    // Five numbers: too few to fit the photo.
    const five = { ...sketchOf({ "1": "above right" }), readings: sketchOf({ "1": "above right" }).readings.filter((r) => ["1", "2", "3", "4", "5"].includes(r.text)) };
    const one = sketchReport({ sketch: five, points: POINTS, codes: commonCodes(), crs: null, interpretation: null }).points.find((p) => p.label === "1")!;
    expect(one.written).toBe("untied");
    expect(writtenSideSentence(one.written!)).toContain("couldn't tie the number to its point");
  });

  it("says when a number can't be written on the sketch's side: inside a corner too sharp to hold it", () => {
    // The triangle 9-10-11 is 30 m long and 11 m high: its corner at 9 is 20°, too narrow at 1:500 for a number inside it.
    const d = doc({ sketch: sketchOf({ "9": "right" }) }, [["1", "2", "3", "4"], ["9", "10", "11"]]);
    const f = sheetOf(d).findings.find((x) => x.code === "NUMBERS_OFF_SKETCH_SIDE");
    expect(f).toBeDefined();
    expect(f!.severity).toBe("information");
    expect(f!.message).toContain("Point 9's number");
    expect(f!.blocks).toEqual([]);
  });
});
