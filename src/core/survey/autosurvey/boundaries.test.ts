/**
 * What adjoins each side, from the drawing (stage 311, ADR 0315). SYNTHETIC: a 20 by 30 m lot, square to the grid, its north side along a
 * road; neighbours named on the plan and on the sketch.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import { autoDoubt } from "../exceptions";
import type { SurveyPoint } from "../parcel";
import { boundaryDoubt, drawnBoundaries, sideOf, withDrawnBoundaries } from "./boundaries";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 500_000 + e, n: 600_000 + n, z: null, code: null });
const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [20, 0], 3: [20, 30], 4: [0, 30], 5: [-5, 33], 6: [25, 33], 7: [-5, 38], 8: [25, 38] };
const POINTS = Object.entries(XY).map(([id, [e, n]]) => at(id, e, n));
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
// The photo: north up, 20 px a metre.
const photo = (e: number, n: number) => ({ x: 200 + 20 * e, y: 900 - 20 * n });
const placed = Object.entries(XY).map(([label, [e, n]]) => ({ id: `p${label}`, file: "s.jpg", kind: "point" as const, text: label, from: "", to: "", near: "", photo: photo(e, n) }));

const plan = (over: Partial<SurveyDocument> = {}): SurveyDocument => ({
  ...emptyDocument(),
  codes: commonCodes(),
  lots: [{ id: "lot-1", label: "1", sup: "", note: "", points: ["1", "2", "3", "4"].map(id) }],
  // The road's near edge runs along the lot's north side, 4 to 3, and on to 5 and 6.
  roads: [{ id: "road-1", name: "", edgeA: ["5", "4", "3", "6"].map(id), edgeB: ["7", "8"].map(id), width: "feet", start: "", end: "" }],
  ...over,
});

describe("which way a side faces", () => {
  it("is its outward normal, to the nearest of the four, whichever way the lot runs", () => {
    const [a, b] = [at("a", 0, 0), at("b", 10, 1)];
    expect(sideOf(a, b, true)).toBe("south");
    expect(sideOf(a, b, false)).toBe("north");
    expect(sideOf(at("a", 0, 0), at("b", 1, 10), true)).toBe("east");
  });
});

describe("what adjoins each side, from the drawing", () => {
  it("names the road along a side, by its name or as Road, and a neighbour the plan places beside a side", () => {
    const doc = plan({ adjoining: [{ id: "a1", text: "Land claimed by A. Perera", lot: "lot-1", from: id("1"), to: id("4") }, { id: "a2", text: "Land of B. Silva", lot: "lot-1", from: id("4"), to: id("3") }] });
    expect(drawnBoundaries(doc, POINTS)).toEqual({
      north: [
        { text: "Road", why: "the road runs along 3 to 4" },
        { text: "Land of B. Silva", why: '"Land of B. Silva" is beside 3 to 4 on the plan' },
      ],
      west: [{ text: "Land claimed by A. Perera", why: '"Land claimed by A. Perera" is beside 4 to 1 on the plan' }],
    });
    const named = plan({ roads: [{ ...plan().roads[0]!, name: "Janatha Mawatha" }] });
    expect(drawnBoundaries(named, POINTS)?.north?.[0]?.text).toBe("Janatha Mawatha");
  });

  it("places a name written on the sketch outside a side, read without doubt; never one inside the lot or read with doubt", () => {
    const sketch = (text: string, e: number, n: number, certain = true): SurveyDocument["sketch"] => ({
      model: "claude-opus-5-5",
      readAt: "2026-11-29T03:00:00Z",
      files: ["s.jpg"],
      readings: [...placed, { id: "r1", file: "s.jpg", kind: "adjoining", text, from: "", to: "", near: "", photo: photo(e, n), ...(certain ? {} : { certain: false }) }],
      unreadable: [],
    });
    expect(drawnBoundaries(plan({ roads: [], sketch: sketch("Land of C. Fernando", 23, 15) }), POINTS)).toEqual({ east: [{ text: "Land of C. Fernando", why: '"Land of C. Fernando" is written on s.jpg beside 2 to 3' }] });
    expect(drawnBoundaries(plan({ roads: [], sketch: sketch("Land of C. Fernando", 23, 15, false) }), POINTS)).toEqual({});
    expect(drawnBoundaries(plan({ roads: [], sketch: sketch("Land of C. Fernando", 10, 15) }), POINTS)).toEqual({});
  });

  it("fills only empty descriptions, as drawn for the surveyor, says what each rests on, and nothing for a plan of two lots", () => {
    const doc = plan({ sheet: { ...emptyDocument().sheet, boundaries: { north: "", east: "", south: "Typed by the surveyor", west: "" } }, adjoining: [{ id: "a1", text: "Land of D. Jayasinghe", lot: "lot-1", from: id("1"), to: id("2") }] });
    const filled = withDrawnBoundaries(doc, POINTS);
    expect(filled.sheet.boundaries).toEqual({ north: "Road", east: "", south: "Typed by the surveyor", west: "" });
    expect(filled.provenance["sheet.boundaries.north"]).toEqual({ source: "auto", reviewed: false });
    expect(filled.provenance["sheet.boundaries.south"]).toBeUndefined();
    expect(boundaryDoubt(filled, POINTS, "north")).toBe('"North by" is filled from the drawing as "Road" (the road runs along 3 to 4): check it, and add any other land that adjoins that side.');
    expect(autoDoubt(filled, POINTS, "sheet.boundaries.north")).toBe(boundaryDoubt(filled, POINTS, "north"));
    const two = plan({ lots: [...plan().lots, { id: "lot-2", label: "2", sup: "", note: "", points: ["1", "2", "3"].map(id) }] });
    expect(withDrawnBoundaries(two, POINTS)).toBe(two);
  });
});

// Faults a fresh review found in stage 311, each kept fixed.
describe("what adjoins each side, after a fresh review", () => {
  const sketchName = (text: string, e: number, n: number): SurveyDocument["sketch"] => ({
    model: "claude-opus-5-5",
    readAt: "2026-11-29T03:00:00Z",
    files: ["s.jpg"],
    readings: [...placed, { id: "r1", file: "s.jpg", kind: "adjoining", text, from: "", to: "", near: "", photo: photo(e, n) }],
    unreadable: [],
  });
  const ours = { source: "auto" as const, reviewed: false };
  const sheetWith = (north: string) => ({ ...emptyDocument().sheet, boundaries: { north, east: "", south: "", west: "" } });

  it("works Farbaek's own waiting fill out again, and clears it when the drawing no longer shows it", () => {
    const stale = plan({ sheet: sheetWith("Old lane"), provenance: { "sheet.boundaries.north": ours } });
    expect(withDrawnBoundaries(stale, POINTS).sheet.boundaries.north).toBe("Road");
    const gone = plan({ roads: [], sheet: sheetWith("Road"), provenance: { "sheet.boundaries.north": ours } });
    const cleared = withDrawnBoundaries(gone, POINTS);
    expect(cleared.sheet.boundaries.north).toBe("");
    expect(cleared.provenance["sheet.boundaries.north"]).toBeUndefined();
    expect(boundaryDoubt(gone, POINTS, "north")).toBe('"North by" was filled from the drawing as "Road", which the drawing no longer shows that way: check it, or change it.');
    const settled = plan({ sheet: sheetWith("Road"), provenance: { "sheet.boundaries.north": ours } });
    expect(withDrawnBoundaries(settled, POINTS)).toBe(settled);
  });

  it("never fills again a field the surveyor confirmed or cleared", () => {
    const confirmed = plan({ roads: [], sheet: sheetWith("Road"), provenance: { "sheet.boundaries.north": { source: "auto", reviewed: true } } });
    expect(withDrawnBoundaries(confirmed, POINTS)).toBe(confirmed);
    const cleared = plan({ sheet: sheetWith(""), provenance: { "sheet.boundaries.north": { source: "auto", reviewed: true } } });
    expect(withDrawnBoundaries(cleared, POINTS)).toBe(cleared);
  });

  it("leaves out a name written across the road, and keeps one beside a side with no road", () => {
    expect(drawnBoundaries(plan({ sketch: sketchName("Land of E. Gunasekara", 10, 35) }), POINTS)).toEqual({ north: [{ text: "Road", why: "the road runs along 3 to 4" }] });
    expect(drawnBoundaries(plan({ sketch: sketchName("Land of E. Gunasekara", -3, 15) }), POINTS)?.west).toEqual([{ text: "Land of E. Gunasekara", why: '"Land of E. Gunasekara" is written on s.jpg beside 4 to 1' }]);
  });

  it("joins whole names only, in order round the land, and gives a repeated corner no side", () => {
    const long = (c: string) => `Land of ${c.repeat(110)}`;
    const doc = plan({ adjoining: [{ id: "a1", text: long("x"), lot: "lot-1", from: id("3"), to: id("4") }, { id: "a2", text: long("y"), lot: "lot-1", from: id("3"), to: id("4") }] });
    expect(withDrawnBoundaries(doc, POINTS).sheet.boundaries.north).toBe(`Road & ${long("x")}`);
    const repeated = plan({ lots: [{ id: "lot-1", label: "1", sup: "", note: "", points: ["1", "2", "3", "3", "4"].map(id) }] });
    expect(drawnBoundaries(repeated, POINTS)).toEqual({ north: [{ text: "Road", why: "the road runs along 3 to 4" }] });
  });
});
