/**
 * A stroke with no word that only runs where worded lines run (stage 321, ADR 0325). SYNTHETIC: a 19 by 12 m lot whose west fence runs on
 * north past its corner 2 to 11, and a short stroke 11 to 2 the sketch draws again beside it with nothing written along it.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import type { SurveyPoint } from "../parcel";
import type { SketchDrawing, SketchLine } from "./drawing";
import { interpretSketch, type LineProposal } from "./interpret";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 300 + e, n: 400 + n, z: null, code: null });
const POINTS = [at("1", 0, 0), at("2", 0, 12), at("11", 0, 14), at("8", 0, -3), at("4", 19, 11.4), at("5", 19, 0), at("7", 6, 14)];
let k = 0;
const line = (points: string[], label = "", o: Partial<SketchLine> = {}): SketchLine => ({ id: `l${++k}`, file: "s.jpg", points, label, style: "single", closes: false, certain: false, reads: 3, ...o });
const drawing = (lines: SketchLine[]): SketchDrawing => ({ lines, symbols: [], areas: [] });
const lines = (lns: SketchLine[]) => interpretSketch(drawing(lns), POINTS, commonCodes()).proposals.filter((p): p is LineProposal => p.kind === "line");
const names = (p: LineProposal) => p.points.map((x) => x.pointId).join("-");
const WEST = line(["11", "2", "1", "8"], "WF", { runsOn: "start" });
const NORTH = line(["2", "4"], "MW", { style: "double" });

describe("a stroke with no word that only runs where worded lines run", () => {
  it("is drawn once, by the worded line, and said on it", () => {
    const got = lines([WEST, NORTH, line(["11", "2"])]);
    expect(got.map(names).sort()).toEqual(["11-2-1-8", "2-4"]);
    expect(got.find((p) => names(p) === "11-2-1-8")!.evidence).toContain("A second stroke with no word along it is drawn along it (11 and 2): it runs where the sketch's other lines already are, so it's drawn once.");
  });

  it("stays when a leg of it runs where no worded line does", () => {
    // 11 to 7 is drawn by nothing else.
    expect(lines([WEST, NORTH, line(["2", "11", "7"])]).map(names)).toContain("2-11-7");
  });

  it("stays when it's dashed, closed, or only another wordless line runs there", () => {
    expect(lines([WEST, NORTH, line(["11", "2"], "", { style: "dashed" })]).map(names)).toContain("11-2");
    expect(lines([WEST, NORTH, line(["11", "2", "4"], "", { closes: true })]).map(names)).toContain("11-2-4-11");
    // Two wordless strokes along a leg no worded line draws: neither stands for the other.
    const alone = lines([NORTH, line(["2", "1"]), line(["2", "1"], "", { reads: 1 })]);
    expect(alone.some((p) => names(p) === "2-1")).toBe(true);
  });

  it("never takes a worded line away, whatever runs beside it", () => {
    const got = lines([WEST, NORTH, line(["11", "2"], "WF")]).map(names);
    expect(got).toContain("11-2-1-8");
    expect(got).toContain("11-2");
  });
});

// Faults a fresh review found in stage 321, each kept fixed.
describe("a stroke with no word, after a fresh review", () => {
  it("stays when the worded line beside it won't be drawn, crossing itself", () => {
    const crossing = line(["11", "2", "5", "1", "4"], "WF");
    expect(lines([crossing, line(["11", "2"])]).map(names)).toContain("11-2");
  });

  it("stays when its style says something: double, crossed or curved", () => {
    for (const style of ["double", "crossed", "curved"] as const) expect(lines([WEST, NORTH, line(["11", "2"], "", { style })]).map(names)).toContain("11-2");
  });

  it("stays beside a line that goes round a corner with no number between the same points", () => {
    // The fence runs 5, round a square corner, to 2: the straight 5-2 is another line.
    const round = line(["5", "corner", "2"], "WF");
    const straight = line(["5", "2"]);
    expect(lines([round, line(["5", "1"], "MW"), straight]).some((p) => p.from.includes(straight.id))).toBe(true);
  });

  it("never shortens a road's near side: it carries on along a boundary passing through the lot's corner", () => {
    // The road's far side is a wall 6.5 m west; the west fence 11-2-1-8 is its near side, running on past both corners.
    const pts = [...POINTS, at("20", -6.5, 16), at("21", -6.5, -5)];
    const r = interpretSketch(drawing([WEST, NORTH, line(["4", "5"], "WF"), line(["1", "5"], "MW"), line(["20", "21"], "MW")]), pts, commonCodes(), { roadNames: ["Temple Road"] });
    const road = r.proposals.find((p) => p.kind === "road") as { edgeA: SurveyPoint[]; edgeB: SurveyPoint[] } | undefined;
    expect(road && [...road.edgeA, ...road.edgeB].map((p) => p.pointId)).toEqual(expect.arrayContaining(["11", "2", "1", "8"]));
  });
});
