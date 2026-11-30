/**
 * Stage 328 (ADR 0331): one line the merged reads drew two ways. A shortcut one read drew straight past a corner that more reads drew it
 * through, and one stroke two reads ended at two numbers one mark apart. SYNTHETIC: a 20 by 12 m lot 1, 2, 4, 5, its north wall MW drawn
 * on west to 11 with a corner at 2, a fence WF along its west side on south to 8, a wall MW along its south side ending at 6, 0.13 m
 * from the fence post 5.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import type { SurveyPoint } from "../parcel";
import type { SketchDrawing, SketchLine } from "./drawing";
import { endsApart, interpretSketch, skippedOn, type InterpretOptions, type LineProposal, type LotProposal } from "./interpret";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 500 + e, n: 700 + n, z: null, code: null });
const POINTS = [at("1", 0, 0), at("2", 0, 12), at("11", -4, 14), at("4", 20, 12), at("5", 20, 0), at("6", 19.9, 0.08), at("8", 0, -3)];
const P = (l: string) => POINTS.find((p) => p.pointId === l)!;
const names = (ps: readonly SurveyPoint[]) => ps.map((p) => p.pointId).join("-");

let n = 0;
const L = (points: string, label: string, style: "single" | "double", reads?: number): SketchLine => ({
  id: `l${++n}`,
  file: "s.jpg",
  points: points.split(","),
  label,
  style,
  closes: false,
  certain: false,
  ...(reads !== undefined ? { reads } : {}),
});
const NORTH = L("11,2,4", "MW", "double", 2);
const WEST = L("2,1,8", "WF", "single", 3);
const SOUTH = L("1,6", "MW", "single", 3);
/** One read drew the north wall straight from 11 to 4, missing the corner at 2. */
const SHORTCUT = L("11,4", "MW", "double", 1);
/** One read ended the east fence at 6, another at 5. */
const EAST_6 = L("4,6", "WF", "single", 1);
const EAST_5 = L("4,5", "WF", "single", 1);

const run = (lines: SketchLine[], points: readonly SurveyPoint[] = POINTS, options: InterpretOptions = {}) => {
  const drawing: SketchDrawing = { lines, symbols: [], areas: [] };
  const r = interpretSketch(drawing, points, commonCodes(), options);
  return {
    r,
    lot: r.proposals.find((p): p is LotProposal => p.kind === "lot") ?? null,
    lines: r.proposals.filter((p): p is LineProposal => p.kind === "line"),
  };
};
const drawn = (lines: readonly LineProposal[]) => lines.map((l) => names(l.points)).sort();

describe("a shortcut one read drew past a corner more reads drew", () => {
  it("is the line the reads agree on, with its corner missed: not drawn, said on that line, and the lot isn't taken from it", () => {
    const { lot, lines } = run([NORTH, WEST, SOUTH, SHORTCUT, EAST_5]);
    expect(drawn(lines)).toEqual(["1-6", "11-2-4", "2-1-8", "4-5"]);
    const north = lines.find((l) => names(l.points) === "11-2-4")!;
    expect(north.from).toEqual([NORTH.id]);
    expect(north.evidence).toContain(
      "One read of the sketch drew MW from 11 to 4, straight past 2. The reads that drew this line run it through 2, so that read is this line with 2 missed: it isn't drawn, and the lot isn't taken from it. Check it on the sketch.",
    );
    expect(north.level).toBe("check");
    expect(north.settled).toBe(false);
    expect(lot!.corners.map((p) => p.pointId)).not.toContain("11");
    expect(new Set(lot!.corners.map((p) => p.pointId))).toEqual(new Set(["1", "2", "4", "5"]));
  });

  it("was the largest outline before: the lot through 11 that only the shortcut closes", () => {
    // The same lines with the shortcut drawn by two reads: it isn't a misread then, and the outline through 11 is still asked about.
    const { lot, lines } = run([NORTH, WEST, SOUTH, { ...SHORTCUT, reads: 2 }, EAST_5]);
    expect(drawn(lines)).toContain("11-4");
    expect(lot!.corners.map((p) => p.pointId)).toContain("11");
  });

  it("stays as read when its word or stroke differs from the line it would cut across, or when it isn't on that line", () => {
    for (const other of [L("11,4", "WF", "double", 1), L("11,4", "MW", "single", 1), L("11,5", "MW", "double", 1)]) {
      const { lines } = run([NORTH, WEST, SOUTH, other, EAST_5]);
      expect(drawn(lines)).toContain(names(other.points.map(P)));
    }
  });

  it("stays as read when the line with the corner is the one only one read drew", () => {
    const { lines } = run([{ ...NORTH, reads: 1 }, WEST, SOUTH, { ...SHORTCUT, reads: 2 }, EAST_5]);
    expect(drawn(lines)).toEqual(["1-6", "11-2-4", "11-4", "2-1-8", "4-5"]);
  });

  it("changes nothing for a single read, which says nothing of how many reads drew a line", () => {
    const one = (l: SketchLine): SketchLine => {
      const rest = { ...l };
      delete rest.reads;
      return rest;
    };
    const { lines } = run([NORTH, WEST, SOUTH, SHORTCUT, EAST_5].map(one));
    expect(drawn(lines)).toContain("11-4");
  });
});

describe("one stroke two reads ended at two numbers one mark apart", () => {
  it("ends at the number no other line reaches, and the other way is said on it", () => {
    const { lot, lines } = run([NORTH, WEST, SOUTH, EAST_6, EAST_5]);
    expect(drawn(lines)).toEqual(["1-6", "11-2-4", "2-1-8", "4-5"]);
    const east = lines.find((l) => names(l.points) === "4-5")!;
    expect(east.from).toEqual([EAST_5.id]);
    expect(east.evidence).toContain(
      "One read of the sketch drew WF from 4 to 5, and another to 6: 0.13 m apart, one mark on the sketch, so one line read to two ends. It's drawn to 5, as 6 is on the line through 1 and 6 already. Check it on the sketch.",
    );
    expect(new Set(lot!.corners.map((p) => p.pointId))).toEqual(new Set(["1", "2", "4", "5"]));
    // Read in the other order, the same line is kept.
    expect(drawn(run([NORTH, WEST, SOUTH, EAST_5, EAST_6]).lines)).toEqual(["1-6", "11-2-4", "2-1-8", "4-5"]);
  });

  it("with the job's shortcut too, gives the lot through 1, 2, 4 and 5", () => {
    const { lot, lines } = run([NORTH, WEST, SOUTH, EAST_6, SHORTCUT, EAST_5]);
    expect(drawn(lines)).toEqual(["1-6", "11-2-4", "2-1-8", "4-5"]);
    expect(lot!.areaM2).toBeCloseTo(240, 6);
  });

  it("draws both and asks when no other line settles which number it ends at", () => {
    const { r, lines } = run([NORTH, WEST, EAST_6, EAST_5]);
    expect(drawn(lines)).toEqual(["11-2-4", "2-1-8", "4-5", "4-6"]);
    const q = r.questions.find((x) => x.text.includes("one line read to two ends"))!;
    expect(q.text).toBe("One read of the sketch drew WF from 4 to 6, and another to 5: 0.13 m apart, one mark on the sketch, so one line read to two ends. Which number it ends at isn't settled by the sketch, so both are drawn.");
    expect(q.from).toEqual([EAST_6.id, EAST_5.id]);
  });

  it("draws both, and asks nothing, when the ends are further apart than one mark, or the words or the reads differ", () => {
    const far = POINTS.map((p) => (p.pointId === "6" ? { ...p, e: 500 + 19.7 } : p));
    expect(drawn(run([NORTH, WEST, SOUTH, EAST_6, EAST_5], far).lines)).toContain("4-6");
    for (const pair of [
      [EAST_6, { ...EAST_5, label: "MW" }],
      [EAST_6, { ...EAST_5, reads: 2 }],
    ]) {
      const { r, lines } = run([NORTH, WEST, SOUTH, ...pair]);
      expect(drawn(lines)).toEqual(["1-6", "11-2-4", "2-1-8", "4-5", "4-6"]);
      expect(r.questions.some((x) => x.text.includes("one line read to two ends"))).toBe(false);
    }
  });
});

describe("what a fresh review found", () => {
  it("keeps the side one read drew to close an outline the other reads left open: it runs far from the corners it passes", () => {
    // The merge gives the open run, drawn by all three, and the closing side, drawn by one, of one word and stroke.
    const { lot, lines } = run([L("1,2,4,5", "MW", "single", 3), L("5,1", "MW", "single", 1)]);
    expect(drawn(lines)).toEqual(["1-2-4-5", "5-1"]);
    expect(lot!.areaM2).toBeCloseTo(240, 6);
    // A triangle's closing side too.
    const tri = [at("1", 0, 0), at("2", 0, 30), at("3", 25, 0)];
    const t = run([L("1,2,3", "WF", "single", 2), L("3,1", "WF", "single", 1)], tri);
    expect(drawn(t.lines)).toEqual(["1-2-3", "3-1"]);
    expect(t.lot!.areaM2).toBeCloseTo(375, 6);
  });

  it("draws a shortcut as read, and takes the lot with it, when the lot closes only with it", () => {
    const { lot, lines } = run([NORTH, SHORTCUT]);
    expect(drawn(lines)).toEqual(["11-2-4", "11-4"]);
    expect(new Set(lot!.corners.map((p) => p.pointId))).toEqual(new Set(["11", "2", "4"]));
    expect(lines.find((l) => names(l.points) === "11-2-4")!.evidence.some((e) => e.includes("straight past"))).toBe(false);
  });

  it("settles a line read to two ends the same way whatever order the reads come in", () => {
    const pts = [...POINTS, at("7", 19.8, 0.16), at("10", 30, -5)];
    const fixed = [L("1,2", "WF", "single", 3), L("2,4", "MW", "double", 3), L("5,10", "LF", "single", 3)];
    const [s16, s15, e46, e47] = [L("1,6", "MW", "single", 1), L("1,5", "MW", "single", 1), L("4,6", "WF", "single", 1), L("4,7", "WF", "single", 1)];
    const one = run([...fixed, s16, s15, e46, e47], pts);
    const other = run([...fixed, e46, e47, s16, s15], pts);
    expect(drawn(one.lines)).toEqual(drawn(other.lines));
    // Neither 1-6 nor 4-6 counts as reaching 6 for the other, as each may be set aside: the south wall ends at 6, as 5 is the far
    // fence's; which of 6 and 7 the east fence ends at is asked.
    expect(drawn(one.lines)).toEqual(["1-2", "1-6", "2-4", "4-6", "4-7", "5-10"]);
    const asked = (r: typeof one.r) => r.questions.filter((q) => q.text.includes("one line read to two ends")).length;
    expect([asked(one.r), asked(other.r)]).toEqual([1, 1]);
  });

  it("counts every line on the sketch as reaching a number: one turning a corner with no number too", () => {
    const pts = [...POINTS, at("9", 30, 5)];
    const { r, lines } = run([NORTH, WEST, SOUTH, EAST_6, EAST_5, L("5,corner,9", "MW", "single", 3)], pts);
    expect(drawn(lines)).toContain("4-6");
    expect(drawn(lines)).toContain("4-5");
    expect(r.questions.some((q) => q.text.includes("one line read to two ends"))).toBe(true);
  });

  it("keeps a shortcut drawn when a second stroke with no word runs only along it, so the stroke is never lost", () => {
    const stroke: SketchLine = { ...L("11,4", "", "single", 1), file: "t.jpg" };
    const { lines } = run([NORTH, WEST, SOUTH, SHORTCUT, EAST_5, stroke]);
    const shortcut = lines.find((l) => l.from.includes(SHORTCUT.id))!;
    expect(shortcut.evidence.some((e) => e.startsWith("A second stroke with no word along it is drawn along it (11 and 4)"))).toBe(true);
    expect(lines.some((l) => l.evidence.some((e) => e.includes("straight past")))).toBe(false);
  });

  it("never takes a shortcut set aside for a road's far side", () => {
    // The lot all three reads drew, and across a road from its south side a wall two reads drew with a jog, one read straight.
    const pts = [...POINTS, at("21", -2, -8), at("22", 10, -8.6), at("23", 22, -8)];
    const lotLines = [L("1,2", "WF", "single", 3), L("2,4", "MW", "double", 3), L("4,5", "WF", "single", 3), L("5,1", "MW", "single", 3)];
    const far = L("21,22,23", "MW", "double", 2);
    const { r, lines } = run([...lotLines, far, L("21,23", "MW", "double", 1)], pts, { roadNames: ["Temple Road"] });
    expect(drawn(lines)).not.toContain("21-23");
    expect(r.proposals.some((p) => p.kind === "road")).toBe(true);
    expect(r.questions.some((q) => q.text.includes("21 and 23"))).toBe(false);
  });

  it("never takes a smaller outline for the lot because a line it needs was set aside", () => {
    // The south wall runs on through 6 to 9, so 5 can't meet it at a mark; a house drawn by one read is the only other outline.
    const pts = [...POINTS, at("9", 30, 0.1), at("21", 5, 4), at("22", 10, 4), at("23", 10, 8), at("24", 5, 8)];
    const house = { ...L("21,22,23,24", "", "single", 1), closes: true };
    const { lot, lines } = run([L("2,1", "WF", "single", 3), L("2,4", "MW", "double", 3), L("1,6,9", "MW", "single", 3), house, EAST_6, EAST_5], pts);
    expect(drawn(lines)).toContain("4-6");
    expect(lot!.corners.map((p) => p.pointId)).toContain("1");
    expect(lot!.areaM2).toBeGreaterThan(200);
    // A thin triangle's closing side, 8% off its far corner, beside a house read once: the lot is the triangle.
    const tri = [at("1", 0, 0), at("2", 50, 8), at("3", 100, 0), at("21", 40, 2), at("22", 46, 2), at("23", 46, 5), at("24", 40, 5)];
    const t = run([L("1,2,3", "WF", "single", 3), L("3,1", "WF", "single", 1), house], tri);
    expect(drawn(t.lines)).toContain("3-1");
    expect(t.lot!.areaM2).toBeCloseTo(400, 6);
    expect(t.lines.some((l) => l.evidence.some((e) => e.includes("straight past")))).toBe(false);
  });
});

describe("the two shapes of a line read two ways", () => {
  it("finds the corners a shorter line runs straight past, either way along the longer", () => {
    const long = ["11", "2", "4", "5"].map(P);
    expect(names(skippedOn(["11", "4"].map(P), long))).toBe("2");
    // Past two corners close beside it, in its own order either way.
    const bend = [at("a", 0, 0), at("b", 10, 0.5), at("c", 20, -0.5), at("d", 30, 0)];
    expect(names(skippedOn([bend[0]!, bend[3]!], bend))).toBe("b-c");
    expect(names(skippedOn([bend[3]!, bend[0]!], bend))).toBe("c-b");
    // Past corners as far off it as the outline is wide: a side, not a shortcut.
    expect(skippedOn(["5", "11"].map(P), long)).toEqual([]);
    expect(skippedOn(["2", "4"].map(P), long)).toEqual([]);
    // Out of order, or through a point the longer doesn't pass: not a shortcut of it.
    expect(skippedOn(["11", "5", "2"].map(P), long)).toEqual([]);
    expect(skippedOn(["11", "1"].map(P), long)).toEqual([]);
  });

  it("finds two lines through the same points but their last, either way round", () => {
    const got = endsApart(["4", "6"].map(P), ["5", "4"].map(P))!;
    expect([got.from.pointId, got.a.pointId, got.b.pointId]).toEqual(["4", "6", "5"]);
    expect(endsApart(["2", "4", "6"].map(P), ["2", "4", "5"].map(P))!.from.pointId).toBe("2");
    // Different anywhere but the last, the same line, or of different lengths: not.
    expect(endsApart(["2", "4", "6"].map(P), ["1", "4", "5"].map(P))).toBeNull();
    expect(endsApart(["4", "6"].map(P), ["6", "4"].map(P))).toBeNull();
    expect(endsApart(["4", "6"].map(P), ["2", "4", "5"].map(P))).toBeNull();
  });
});
