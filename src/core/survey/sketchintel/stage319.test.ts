/**
 * Stage 319 (ADR 0323): a line ending at the other shot of a post. SYNTHETIC: a 19 by 12 m lot whose south-east post was shot twice, 5 at
 * its corner and 6 a hand's breadth along the south wall, 0.12 m apart: one mark on a sketch. Two reads ended the east fence at 6, one at
 * 5; the independent check finds 4 to 6 not drawn, and 4 to 5 drawn.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { applySketch } from "./apply";
import type { SketchLine } from "./drawing";
import { interpretDocument } from "./findings";
import { withSecondReading } from "./second-reading";
import { checkItems } from "./verify";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 300 + e, n: 400 + n, z: null, code: null });
const POINTS = [at("1", 0, 0), at("2", 0, 12), at("4", 19, 11.4), at("5", 19, 0), at("6", 18.88, 0.02)];
const line = (id: string, points: string[], over: Partial<SketchLine> = {}): SketchLine => ({ id, file: "s.jpg", points, label: "WF", style: "single", closes: false, certain: false, reads: 3, ...over });
const WEST = line("w", ["2", "1"]);
const NORTH = line("n", ["2", "4"], { label: "MW", style: "double" });
const SOUTH = line("s", ["1", "6"], { label: "MW" });
const EAST_TO_6 = line("e6", ["4", "6"], { reads: 2 });
const EAST_TO_5 = line("e5", ["4", "5"], { reads: 1 });
const SHOTS = line("m", ["6", "5"], { reads: 1 });

/** Read and drawn, as a read puts it on the plan, and checked: the lot and 4 to 6 not drawn, everything else as given. */
const checked = (lines: SketchLine[], points: readonly SurveyPoint[] = POINTS, verdict: (nums: string) => "drawn" | "not_drawn" | "unsure" = (n) => (n === "4,6" || n === "6,4" ? "not_drawn" : "drawn")): SurveyDocument => {
  const base: SurveyDocument = { ...emptyDocument(), codes: commonCodes(), sketch: { model: "m", readAt: "2026-11-29T18:00:00Z", files: ["s.jpg"], readings: [], unreadable: [], drawing: { lines, symbols: [], areas: [] } } };
  const drawn = applySketch(base, interpretDocument(base, points)!).document;
  const items = checkItems(drawn, points).map((it) => ({ key: it.key, points: it.points, verdict: it.kind === "lot" ? ("not_drawn" as const) : verdict(it.points.join(",")), note: "The right side runs 5 up to 4." }));
  return { ...drawn, sketch: { ...drawn.sketch!, check: { model: "m", at: "2026-11-29T18:01:00Z", items, missing: [] } } };
};
const corners = (d: SurveyDocument, points: readonly SurveyPoint[] = POINTS) => d.lots.map((l) => l.points.map((id) => points.find((p) => p.id === id)!.pointId).sort());

describe("a line the reads end at one shot of a post, and the check at the other", () => {
  it("is left out though two reads drew it, and the lot is drawn round the post the check finds", () => {
    const doc = checked([WEST, NORTH, SOUTH, EAST_TO_6, EAST_TO_5, SHOTS]);
    expect(corners(doc)).toEqual([["1", "2", "4", "6"]]);
    const second = withSecondReading(doc, POINTS, new Date("2026-11-29T18:02:00Z"));
    expect(second.leftOut.map((l) => l.line)).toEqual(["e6"]);
    expect(second.leftOut[0]).toMatchObject({ points: ["4", "6"], note: "The right side runs 5 up to 4." });
    expect(corners(second.document)).toEqual([["1", "2", "4", "5"]]);
  });

  it("stays when the check doesn't find the other one drawn, or couldn't tell", () => {
    for (const v of ["not_drawn", "unsure"] as const) {
      const doc = checked([WEST, NORTH, SOUTH, EAST_TO_6, EAST_TO_5, SHOTS], POINTS, (n) => (n === "4,6" || n === "6,4" ? "not_drawn" : n === "4,5" || n === "5,4" ? v : "drawn"));
      expect(withSecondReading(doc, POINTS, new Date()).leftOut.map((l) => l.line)).not.toContain("e6");
    }
  });

  it("stays when the other line's end isn't the same post: farther than one mark, or differing at both ends", () => {
    // 5 moved 0.5 m from 6: two marks, which a sketch can tell apart.
    const apart = POINTS.map((p) => (p.pointId === "5" ? { ...p, e: 300 + 19.3, n: 400 + 0.3 } : p));
    expect(withSecondReading(checked([WEST, NORTH, SOUTH, EAST_TO_6, EAST_TO_5, SHOTS], apart), apart, new Date()).leftOut).toEqual([]);
    // The line the check finds drawn differs at both ends (7 is another shot of the post at 4): not the same line at another shot.
    const other = [...POINTS, at("7", 19.05, 11.42)];
    const both = line("e7", ["7", "5"], { reads: 1 });
    expect(withSecondReading(checked([WEST, NORTH, SOUTH, EAST_TO_6, both, SHOTS], other), other, new Date()).leftOut.map((l) => l.line)).not.toContain("e6");
  });

  it("stays when the other line differs at a point along it, not at an end", () => {
    const along = [...POINTS, at("3", 9.5, 11.7), at("13", 9.55, 11.72)];
    const viaThree = line("n3", ["2", "3", "4"], { label: "MW", style: "double" });
    const viaThirteen = line("n13", ["2", "13", "4"], { label: "MW", style: "double", reads: 1 });
    const doc = checked([WEST, viaThree, viaThirteen, SOUTH, EAST_TO_5, SHOTS], along, (n) => (n === "2,3,4" || n === "4,3,2" ? "not_drawn" : "drawn"));
    expect(withSecondReading(doc, along, new Date()).leftOut.map((l) => l.line)).not.toContain("n3");
  });

  it("stays when the other line is of another kind, or drawn dashed", () => {
    const dashed = line("e5", ["4", "5"], { reads: 1, style: "dashed" });
    expect(withSecondReading(checked([WEST, NORTH, SOUTH, EAST_TO_6, dashed, SHOTS]), POINTS, new Date()).leftOut.map((l) => l.line)).not.toContain("e6");
    const drain = line("e5", ["4", "5"], { reads: 1, label: "Drain" });
    expect(withSecondReading(checked([WEST, NORTH, SOUTH, EAST_TO_6, drain, SHOTS]), POINTS, new Date()).leftOut.map((l) => l.line)).not.toContain("e6");
  });

  it("stays when leaving it out would draw a lot other than the same one round the post's other shot", () => {
    // A line one read drew, that the check couldn't confirm, closes a much larger outline through 4 and 5.
    const wide = [...POINTS, at("8", 30, 11.4), at("9", 30, 0)];
    const beyond = line("x", ["4", "8", "9", "5"], { reads: 1 });
    const doc = checked([WEST, NORTH, SOUTH, EAST_TO_6, EAST_TO_5, SHOTS, beyond], wide, (n) => (n === "4,6" || n === "6,4" ? "not_drawn" : n === "4,8,9,5" || n === "5,9,8,4" ? "unsure" : "drawn"));
    const second = withSecondReading(doc, wide, new Date());
    expect(second.leftOut.map((l) => l.line)).not.toContain("e6");
    expect(corners(second.document, wide)).toEqual(corners(doc, wide));
  });
});
