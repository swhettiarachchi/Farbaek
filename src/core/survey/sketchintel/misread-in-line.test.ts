/**
 * A number on a line written twice on the sketch (stage 308, ADR 0313). SYNTHETIC: a 10 by 20 m lot, a wall across it at 15 m, and a line
 * along the lot's top written through 4, 7 and 3. Point 7 was surveyed inside the land, and its number is written there; a second 7 is
 * written beside 3 on the top line. Taken at point 7, the top line would cut across the wall where no number is, so it's read as the
 * 7 beside 3: drawn from 4 straight to 3.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import type { SurveyPoint } from "../parcel";
import type { SketchLine } from "./drawing";
import { interpretSketch, type LineProposal } from "./interpret";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 500_000 + e, n: 600_000 + n, z: null, code: null });
const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [10, 0], 3: [10, 20], 4: [0, 20], 7: [5, 10], 8: [1, 15], 9: [9, 15] };
const POINTS = Object.entries(XY).map(([id, [e, n]]) => at(id, e, n));
// The photo: north up, 25 px a metre.
const photo = (e: number, n: number) => ({ x: 100 + 25 * e, y: 700 - 25 * n });
const ownPlaces = Object.entries(XY).map(([label, [e, n]]) => ({ label, file: "s.jpg", ...photo(e, n) }));
const line = (id: string, points: string[], over: Partial<SketchLine> = {}): SketchLine => ({ id, file: "s.jpg", points, label: "", style: "single", closes: false, certain: false, reads: 1, ...over });
const LOT = line("l1", ["1", "2", "3", "4"], { label: "MW", style: "double", closes: true, reads: 3 });
const WALL = line("l2", ["8", "9"], { style: "hatched", reads: 2 });
const TOP = line("l3", ["4", "7", "3"], { label: "MW", style: "double" });
const read = (placed: { label: string; file: string; x: number; y: number }[]) => interpretSketch({ lines: [LOT, WALL, TOP], symbols: [], areas: [] }, POINTS, commonCodes(), { placed });
const top = (r: ReturnType<typeof read>) => r.proposals.find((p): p is LineProposal => p.kind === "line" && p.from.includes("l3"))!;

describe("a number on a line written twice on the sketch", () => {
  it("is read as the copy beside its neighbour when, at its own point, it alone makes the line cross another", () => {
    // The second 7 is written a few pixels from 3, along the top line.
    const r = read([...ownPlaces, { label: "7", file: "s.jpg", ...photo(9.5, 20.2) }]);
    const t = top(r);
    expect(t.points.map((p) => p.pointId)).toEqual(["4", "3"]);
    expect(t.level).toBe("check");
    expect(t.evidence.join(" ")).toContain("7 is written on the sketch at its own point and again beside 3. Taken at point 7, this line would cross the line through 8 and 9 where no number is, so the 7 on it is read as the one beside 3: drawn from 4 straight to 3. Check it on the sketch.");
    // No crossing is asked about any more.
    expect(r.questions.some((q) => q.text.includes("crosses the line through"))).toBe(false);
  });

  it("is left as read when the number is written once, so the crossing is asked about", () => {
    const t = top(read(ownPlaces));
    expect(t.points.map((p) => p.pointId)).toEqual(["4", "7", "3"]);
    expect(read(ownPlaces).questions.some((q) => q.text.includes("The line through 8 and 9 crosses the line through 4, 7 and 3"))).toBe(true);
  });
});

describe("what goes with it (stage 308 review)", () => {
  const twice = [...ownPlaces, { label: "7", file: "s.jpg", ...photo(9.5, 20.2) }];
  const readWith = (lines: SketchLine[], placed = twice) => interpretSketch({ lines, symbols: [], areas: [] }, POINTS, commonCodes(), { placed });
  const lineFrom = (r: ReturnType<typeof readWith>, id: string) => r.proposals.find((p): p is LineProposal => p.kind === "line" && p.from.includes(id));

  it("keeps the line's own question with it under its new id", () => {
    const r = readWith([LOT, WALL, line("l3", ["4", "7", "3"])]);
    const t = lineFrom(r, "l3")!;
    expect(t.points.map((p) => p.pointId)).toEqual(["4", "3"]);
    expect(r.questions.find((q) => q.text.startsWith("What is the line 4, 7 and 3?"))?.item).toBe(t.id);
  });

  it("leaves the line it would have crossed waiting, saying why, in case the misread is there", () => {
    const wall = lineFrom(readWith([LOT, line("l2", ["8", "9"], { style: "hatched", reads: 2, certain: true }), TOP]), "l2")!;
    expect(wall.settled).toBe(false);
    expect(wall.level).toBe("check");
    expect(wall.evidence.join(" ")).toContain("If this line's numbers are the misread ones, correct it on the Lots step.");
  });

  it("never reads a dashed line past a number, nor one on another photo", () => {
    expect(lineFrom(readWith([LOT, WALL, line("l3", ["4", "7", "3"], { style: "dashed" })]), "l3")!.points.map((p) => p.pointId)).toEqual(["4", "7", "3"]);
    const elsewhere = [...ownPlaces, { label: "7", file: "other.jpg", ...photo(9.5, 20.2) }];
    expect(lineFrom(readWith([LOT, WALL, TOP], elsewhere), "l3")!.points.map((p) => p.pointId)).toEqual(["4", "7", "3"]);
  });

  it("joins a line already drawn straight there of the same kind, never making two lines of one", () => {
    const r = readWith([LOT, WALL, TOP, line("l4", ["4", "3"], { label: "MW", style: "double", reads: 2 })]);
    const lines = r.proposals.filter((p): p is LineProposal => p.kind === "line" && p.points.map((x) => x.pointId).join() === "4,3");
    expect(lines).toHaveLength(1);
    expect(lines[0]!.from).toEqual(["l4", "l3"]);
    expect(lines[0]!.evidence.join(" ")).toContain("Also drawn on the sketch as 4, 7 and 3");
    // Of another kind, it's left as read, and the crossing is asked about.
    const other = readWith([LOT, WALL, TOP, line("l4", ["4", "3"], { label: "LF", reads: 2 })]);
    expect(lineFrom(other, "l3")!.points.map((p) => p.pointId)).toEqual(["4", "7", "3"]);
  });
});
