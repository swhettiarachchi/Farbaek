/** Where a press on the plan lands, what is measured off it, and the grid (stage 365, ADR 0373). SYNTHETIC points. */
import { describe, expect, it } from "vitest";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "./document";
import { addPoint, addWords } from "./manual";
import type { SurveyPoint } from "./parcel";
import { gridLines, gridSpacing, measurePath, placeAlong, placeAt, SNAP_DEFAULTS, snapPoints, snapSegments, snapTo, typedMetres, wordAnchors, type SnapInput } from "./snap";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e, n, z: null, code: null });
const POINTS = [at("1", 1000, 2000), at("2", 1020, 2000), at("3", 1020, 2020), at("4", 1000, 2020), at("5", 1010, 1990), at("6", 1010, 2030)];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const doc = (more: Partial<SurveyDocument> = {}): SurveyDocument =>
  surveyDocumentSchema.parse({
    ...emptyDocument(),
    lots: [{ id: "lotA", label: "A", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" }],
    features: [{ id: "cut", layer: "FENCES", code: "", closed: false, points: ["5", "6"].map(id) }],
    ...more,
  });
const input = (more: Partial<SnapInput> = {}, d = doc()): SnapInput => ({ points: snapPoints(d, POINTS), segments: snapSegments(d, POINTS), switches: SNAP_DEFAULTS, ...more });

describe("where a press lands", () => {
  it("on the nearest point, at its own coordinates, before anything else near", () => {
    expect(snapTo({ e: 1019.7, n: 2000.2 }, 0.5, input())).toMatchObject({ kind: "point", id: id("2"), e: 1020, n: 2000, words: "Point 2" });
    // Not on the one being moved: the line under it is next.
    expect(snapTo({ e: 1019.7, n: 2000.2 }, 0.5, input({ except: new Set([id("2")]) })).kind).not.toBe("point");
  });

  it("where two lines cross, then at a side's middle, then on the line", () => {
    expect(snapTo({ e: 1010.1, n: 2000.1 }, 0.5, input())).toMatchObject({ kind: "cross", e: 1010, n: 2000 });
    expect(snapTo({ e: 1020.2, n: 2010.1 }, 0.5, input())).toMatchObject({ kind: "middle", e: 1020, n: 2010, words: "Middle of 2 to 3" });
    expect(snapTo({ e: 1020.2, n: 2015 }, 0.5, input())).toMatchObject({ kind: "line", e: 1020, n: 2015, words: "On the line 2 to 3" });
  });

  it("square to a side from the place before, and lined up with the side before", () => {
    expect(snapTo({ e: 1020.1, n: 2005.2 }, 0.5, input({ from: { e: 1012, n: 2005 } }))).toMatchObject({ kind: "square", e: 1020, n: 2005, words: "Square to 2 to 3" });
    const s = snapTo({ e: 1050.1, n: 2060 }, 0.5, input({ before: { e: 1040, n: 2050 }, from: { e: 1050, n: 2050 } }));
    expect(s).toMatchObject({ kind: "guide", e: 1050, n: 2060 });
    expect(s.guides).toHaveLength(1);
  });

  it("closes a rectangle: square to the last side and level with the first place", () => {
    const s = snapTo({ e: 1040.2, n: 2059.8 }, 0.5, input({ first: { e: 1040, n: 2050 }, before: { e: 1050, n: 2050 }, from: { e: 1050, n: 2060 } }));
    expect(s).toMatchObject({ kind: "guide", e: 1040, n: 2060 });
    expect(s.guides).toHaveLength(2);
  });

  it("on the grid when it's on, and exactly where it was pressed, to the millimetre, when nothing is near", () => {
    expect(snapTo({ e: 1052.3, n: 2061.2 }, 0.5, input({ switches: { ...SNAP_DEFAULTS, grid: 5 } }))).toMatchObject({ kind: "grid", e: 1050, n: 2060 });
    expect(snapTo({ e: 1052.30049, n: 2061.2 }, 0.5, input())).toMatchObject({ kind: "free", e: 1052.3, n: 2061.2, words: "" });
  });

  it("keeps to what's switched on", () => {
    const off = input({ switches: { points: false, lines: false, square: false, grid: null } });
    expect(snapTo({ e: 1019.9, n: 2000.1 }, 0.5, off)).toMatchObject({ kind: "free", e: 1019.9, n: 2000.1 });
  });

  it("not on a hidden layer's line, and on a curve where it bends", () => {
    const hidden = doc({ layers: { ...emptyDocument().layers, FENCES: { visible: false, locked: false } } });
    expect(snapSegments(hidden, POINTS).some((s) => s.ends?.includes("5"))).toBe(false);
    const bend = doc({ lots: [], features: [{ id: "bend", layer: "ROADS", code: "", closed: false, points: ["1", "5", "2"].map(id), arcs: [{ from: 0, to: 2 }] }] });
    const pieces = snapSegments(bend, POINTS);
    expect(pieces.length).toBeGreaterThan(8);
    expect(pieces.every((s) => !s.ends)).toBe(true);
  });

  it("on a point added by hand, never on where words start", () => {
    const hand = { points: POINTS, mint: () => crypto.randomUUID(), follow: true };
    const a = addPoint(doc(), hand, { e: 1100, n: 2100, how: "placed" });
    if (!a.ok) throw new Error(a.problem);
    const b = addWords(a.doc, hand, { e: 1200, n: 2200, how: "placed" }, "Paddy field");
    if (!b.ok) throw new Error(b.problem);
    expect(wordAnchors(b.doc).size).toBe(1);
    expect(snapPoints(b.doc, POINTS).map((p) => p.name)).toEqual(["1", "2", "3", "4", "5", "6", "D1"]);
  });
});

describe("a place typed", () => {
  it("by a distance and a bearing, or by coordinates", () => {
    expect(placeAlong({ e: 1000, n: 2000 }, "10", "90 00 00")).toEqual({ e: 1010, n: 2000 });
    expect(placeAlong({ e: 1000, n: 2000 }, "10", "N 30 E")).toEqual({ e: 1005, n: 2008.66 });
    expect(placeAlong({ e: 1000, n: 2000 }, "0", "90")).toHaveProperty("problem");
    expect(placeAlong({ e: 1000, n: 2000 }, "10", "north-ish")).toHaveProperty("problem");
    expect(placeAt("500 123.4567", "600123.4")).toEqual({ e: 500123.457, n: 600123.4 });
    expect(placeAt("500,123", "1")).toHaveProperty("problem");
    expect(typedMetres("12,5")).toBeNull();
    expect(typedMetres("-3.2")).toBe(-3.2);
    expect(typedMetres("")).toBeNull();
  });
});

describe("what is measured", () => {
  it("a side, the way round, the angle and the area", () => {
    const m = measurePath([{ e: 0, n: 0 }, { e: 0, n: 10 }, { e: 10, n: 10 }]);
    expect(m.last).toEqual({ distance: 10, bearing: 90 });
    expect(m.total).toBe(20);
    expect(m.angle).toBeCloseTo(90, 9);
    expect(m.area).toBeCloseTo(50, 9);
    expect(measurePath([{ e: 0, n: 0 }])).toEqual({ last: null, total: 0, angle: null, area: null });
    // Straight on is 180, and back on itself is 0.
    expect(measurePath([{ e: 0, n: 0 }, { e: 5, n: 0 }, { e: 10, n: 0 }]).angle).toBeCloseTo(180, 9);
    expect(measurePath([{ e: 0, n: 0 }, { e: 5, n: 0 }, { e: 1, n: 0 }]).angle).toBeCloseTo(0, 9);
  });

  it("has no area when its sides cross", () => {
    expect(measurePath([{ e: 0, n: 0 }, { e: 10, n: 10 }, { e: 10, n: 0 }, { e: 0, n: 10 }]).area).toBeNull();
  });
});

describe("the grid", () => {
  it("is the next spacing up, and its lines stand on round coordinates", () => {
    expect(gridSpacing(3)).toBe(5);
    expect(gridSpacing(0.1)).toBe(0.5);
    expect(gridSpacing(5000)).toBe(100);
    expect(gridLines({ minE: 1001, maxE: 1012, minN: 2000, maxN: 2005 }, 5)).toEqual({ e: [1005, 1010], n: [2000, 2005] });
    expect(gridLines({ minE: 0, maxE: 10_000, minN: 0, maxN: 10 }, 1)).toEqual({ e: [], n: [] });
  });
});
