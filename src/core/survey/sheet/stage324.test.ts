/**
 * A lot corner's number kept inside or outside the lot as the sketch writes it (stage 324, ADR 0327), on SYNTHETIC points: a 20 m square
 * lot, an L-shaped one, and points round them so the sketch's photo has a fit. The sketch is drawn north up; its sides and whether each
 * number is inside the land are written here as the reader gives them.
 */
import { describe, expect, it } from "vitest";
import { acceptSketch, type SketchOutputReading, type SketchReading } from "../autosurvey/sketch";
import { mergeReadings } from "../autosurvey/sketch-merge";
import { commonCodes } from "../codes";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "../document";
import { writeDxf } from "../export/dxf";
import { computeLots } from "../lots";
import type { SurveyPoint } from "../parcel";
import { sketchNumbers } from "../sketchintel/number-sides";
import { landWords, sketchReport } from "../sketchintel/report";
import { buildPlan } from "../view";
import { apart, clearOfLines, interiorAt, keepWithin } from "./number-place";

const D = Math.PI / 180;
const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e, n, z: null, code: null });
const E0 = 500_000;
const N0 = 600_000;
const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [20, 0], 3: [20, 20], 4: [0, 20], 5: [-10, -8], 6: [32, -6], 7: [30, 30], 8: [-8, 28] };
const POINTS = Object.entries(XY).map(([l, [e, n]]) => at(l, E0 + e, N0 + n));
const id = (l: string) => POINTS.find((p) => p.pointId === l)!.id;

const ACROSS: Record<string, [number, number]> = { above: [0, -1], below: [0, 1], left: [-1, 0], right: [1, 0], "above left": [-1, -1], "above right": [1, -1], "below left": [-1, 1], "below right": [1, 1] };
/** Every number written 12 units from its point on a photo drawn north up at 8 units a metre, to the side named, inside or outside as named. */
function sketchOf(sides: Record<string, string>, within: Record<string, string[]> = {}): NonNullable<SurveyDocument["sketch"]> {
  const readings: SketchReading[] = Object.entries(XY).map(([l, [e, n]], i) => {
    const side = sides[l] ?? "above right";
    const [dx, dy] = ACROSS[side]!;
    const k = 12 / Math.hypot(dx, dy);
    return { id: `r${i + 1}`, file: "s.jpg", kind: "point", text: l, from: "", to: "", near: "", photo: { x: Math.round(200 + 8 * e + dx * k), y: Math.round(800 - 8 * n + dy * k) }, sides: [side] as SketchReading["sides"], ...(within[l] ? { within: within[l] as SketchReading["within"] } : {}) };
  });
  return { model: "claude-opus-5-5", readAt: "2026-11-30T09:00:00Z", files: ["s.jpg"], readings, unreadable: [] };
}
const doc = (more: Partial<SurveyDocument> = {}): SurveyDocument =>
  surveyDocumentSchema.parse({
    ...emptyDocument(),
    codes: commonCodes(),
    lots: [{ id: "lotA", label: "A", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" }],
    settings: { ...emptyDocument().settings, scale: 500 },
    ...more,
  });
const items = (d: SurveyDocument) => buildPlan({ points: POINTS, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null }).sheet.pages[0]!.items;
/** A number's middle against its corner's circle, on the page (y down). */
const numberAt = (d: SurveyDocument, l: string) => {
  const all = items(d);
  const t = all.find((i) => i.kind === "text" && i.entity === `pt:${id(l)}` && i.layer === "POINT_NUMBERS");
  const c = all.find((i) => i.kind === "circle" && i.entity === `pt:${id(l)}`);
  if (!t || t.kind !== "text" || !c || c.kind !== "circle") throw new Error(`${l} is numbered`);
  return { dx: t.x - c.cx, dy: t.y - t.size * 0.35 - c.cy };
};

describe("the inside of a lot's corner", () => {
  it("is the part between its sides the lot lies in, whichever way round the ring runs, at a square corner and a re-entrant one", () => {
    // y up, as on the ground. The square's corner at (0, 0): inside is between east (0°) and north (90°).
    const square: [number, number][] = [
      [0, 0],
      [20, 0],
      [20, 20],
      [0, 20],
    ];
    for (const ring of [square, [...square].reverse()]) {
      const k = ring.findIndex(([x, y]) => x === 0 && y === 0);
      const s = interiorAt(ring, k);
      expect(s.width).toBeCloseTo(90 * D, 9);
      expect(apart(s.lo + s.width / 2, 45 * D)).toBeLessThan(1e-9);
    }
    // An L: its corner at (10, 10) turns in, so its inside is three quarters of a turn.
    const ell: [number, number][] = [
      [0, 0],
      [20, 0],
      [20, 10],
      [10, 10],
      [10, 20],
      [0, 20],
    ];
    const s = interiorAt(ell, 3);
    expect(s.width).toBeCloseTo(270 * D, 9);
    expect(apart(s.lo + s.width / 2, 225 * D)).toBeLessThan(1e-9);
  });
});

describe("keeping a corner's number inside or outside the lot", () => {
  const corner = { lo: 0, width: 90 * D };

  it("keeps the sketch's way when it's already on that side, clear of the sides, and else takes the nearest way that is", () => {
    expect(keepWithin(40 * D, [corner], "inside")).toBeCloseTo(40 * D, 12);
    // Along a side, just outside it: brought 10° inside, on the nearer side.
    expect(keepWithin(-5 * D, [corner], "inside")).toBeCloseTo(10 * D, 12);
    expect(keepWithin(100 * D, [corner], "inside")).toBeCloseTo(80 * D, 12);
    // Inside, near a side, but asked outside: 10° outside that side.
    expect(apart(keepWithin(5 * D, [corner], "outside")!, -10 * D)).toBeLessThan(1e-12);
    expect(keepWithin(200 * D, [corner], "outside")).toBeCloseTo(200 * D, 12);
    // No way from the sketch: the middle of the inside, or the middle of the widest part outside, 10° clear of the sides.
    expect(keepWithin(null, [corner], "inside")).toBeCloseTo(45 * D, 12);
    expect(apart(keepWithin(null, [corner], "outside")!, 225 * D)).toBeLessThan(0.5 * D);
    // Nothing outside a point lots surround: no way to keep it by.
    expect(keepWithin(null, [corner, { lo: 90 * D, width: 270 * D }], "outside")).toBeNull();
    // Not a lot's corner: nothing to keep it by.
    expect(keepWithin(30 * D, [], "outside")).toBeCloseTo(30 * D, 12);
  });

  it("takes a corner of two lots as inside either, and outside both", () => {
    const other = { lo: 90 * D, width: 90 * D };
    expect(keepWithin(135 * D, [corner, other], "inside")).toBeCloseTo(135 * D, 12);
    const out = keepWithin(85 * D, [corner, other], "outside")!;
    expect(out < 0 || apart(out, 270 * D) < 90 * D).toBe(true);
    expect([corner, other].every((s) => apart(out, s.lo + s.width / 2) > s.width / 2)).toBe(true);
  });
});

describe("a way turned clear of a corner's lines, for the DXF", () => {
  it("keeps its part between the lines, at least 30° from each, or the middle of a narrower part", () => {
    expect(clearOfLines(10 * D, [0, 90 * D], 30 * D)).toBeCloseTo(30 * D, 8);
    expect(clearOfLines(80 * D, [0, 90 * D], 30 * D)).toBeCloseTo(60 * D, 8);
    expect(clearOfLines(45 * D, [0, 90 * D], 30 * D)).toBeCloseTo(45 * D, 8);
    expect(clearOfLines(10 * D, [0, 40 * D], 30 * D)).toBeCloseTo(20 * D, 8);
    expect(apart(clearOfLines(-5 * D, [0, 90 * D], 30 * D), -30 * D)).toBeLessThan(1e-8);
    expect(clearOfLines(1, [], 30 * D)).toBe(1);
  });
});

describe("what the reads say: inside or outside", () => {
  const out = (r: Partial<SketchOutputReading>): SketchOutputReading => ({ image: 0, kind: "point", text: "4", from: "", to: "", near: "", photoX: 100, photoY: 100, ...r });

  it("keeps every read's answer, unsure too, even when every read was unsure, and none when it isn't a number", () => {
    const merged = mergeReadings(mergeReadings([out({ within: "inside" })], [out({ within: "inside", photoX: 104 })]), [out({ within: "unsure", photoX: 97 })]);
    const rec = acceptSketch({ readings: merged, unreadable: [] }, ["s.jpg"], "claude-opus-5-5", new Date("2026-11-30T09:00:00Z"));
    expect(rec.readings[0]!.within).toEqual(["inside", "inside", "unsure"]);
    const none = acceptSketch({ readings: [out({ within: "unsure" }), out({ kind: "distance", text: "12.45", within: "inside" }), out({ text: "5", within: "none" })], unreadable: [] }, ["s.jpg"], "claude-opus-5-5", new Date("2026-11-30T09:00:00Z"));
    // All unsure is kept: the same point read at another place, or on another photo, counts it against what that reading says.
    expect(none.readings.map((r) => r.within)).toEqual([["unsure"], undefined, undefined]);
  });

  it("takes what more than half of the answers say, an unsure counting against", () => {
    const n = sketchNumbers(sketchOf({}, { "1": ["inside", "inside", "unsure"], "2": ["inside", "unsure"], "3": ["outside", "outside", "inside"], "4": ["inside", "outside"] }), POINTS);
    expect(n.within.get(id("1"))).toEqual({ is: "inside", agree: 2, of: 3 });
    expect(n.within.has(id("2"))).toBe(false);
    expect(n.within.get(id("3"))).toEqual({ is: "outside", agree: 2, of: 3 });
    expect(n.within.has(id("4"))).toBe(false);
  });
});

describe("a corner's number on the sheet", () => {
  it("goes inside the lot when the sketch writes it inside, though the side word runs along the lot's side", () => {
    // Corner 1 is the south-west one; right on the sketch runs along its south side. Inside is up and right on the page.
    const plain = numberAt(doc({ sketch: sketchOf({ "1": "right" }) }), "1");
    const inside = numberAt(doc({ sketch: sketchOf({ "1": "right" }, { "1": ["inside", "inside"] }) }), "1");
    expect(inside.dx).toBeGreaterThan(0);
    expect(inside.dy).toBeLessThan(0);
    // Asked outside: below the south side.
    const outside = numberAt(doc({ sketch: sketchOf({ "1": "right" }, { "1": ["outside", "outside"] }) }), "1");
    expect(outside.dy).toBeGreaterThan(0);
    // The side alone left it somewhere along that side: inside or outside decides.
    expect(Math.abs(Math.atan2(plain.dy, plain.dx))).toBeLessThan(45 * D);
  });

  it("goes inside, in the corner's middle, when the reads say inside and give no side they agree on", () => {
    const sk = sketchOf({}, { "3": ["inside", "inside"] });
    const split = { ...sk, readings: sk.readings.map((r) => (r.text === "3" ? { ...r, sides: ["left", "right"] as SketchReading["sides"] } : r)) };
    const three = numberAt(doc({ sketch: split }), "3");
    // Corner 3 is the north-east one: inside is down and left.
    expect(three.dx).toBeLessThan(0);
    expect(three.dy).toBeGreaterThan(0);
  });

  it("writes the DXF's corner number inside too, and the report says it's written inside", () => {
    const d = doc({ sketch: sketchOf({ "1": "right" }, { "1": ["inside", "inside"] }) });
    const dxf = writeDxf({ document: d, points: POINTS, lots: computeLots(POINTS, d.lots), crs: null, scale: 500, projectName: "Synthetic", status: "DRAFT" });
    const rows = dxf.split(String.fromCharCode(10)).map((x) => x.trim());
    const texts: { layer: string; x: number; y: number; s: string }[] = [];
    rows.forEach((v, i) => {
      if (v !== "TEXT" || rows[i - 1] !== "0") return;
      const t: Record<string, string> = {};
      for (let j = i + 1; j < rows.length && rows[j] !== "0"; j += 2) t[rows[j]!] = rows[j + 1]!;
      texts.push({ layer: t["8"]!, x: Number(t["10"]), y: Number(t["20"]), s: t["1"]! });
    });
    const one = texts.find((t) => t.layer === "POINT_NUMBERS" && t.s === "1")!;
    // Its whole height above the south side, inside: the baseline is over the line, turned 30° clear of it.
    expect(one.x).toBeGreaterThan(E0);
    expect(one.y).toBeGreaterThan(N0);
    const report = sketchReport({ sketch: d.sketch!, points: POINTS, codes: d.codes, crs: null, interpretation: null });
    const p = report.points.find((x) => x.label === "1")!;
    expect(p.land).toEqual({ is: "inside", agree: 2, of: 2 });
    expect(landWords(p.land)).toBe("Inside the land, as 2 of 2 reads saw it");
  });
});
