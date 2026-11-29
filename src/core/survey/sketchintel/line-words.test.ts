/**
 * A line's word read two ways, settled by how the sketch draws walls (stage 314, ADR 0318). SYNTHETIC: a 20 by 12 m lot on a photo drawn
 * north up at 20 units a metre, its north wall drawn double with MW written clearly along it.
 */
import { describe, expect, it } from "vitest";
import { rivalDoubt } from "../autosurvey/sketch-merge";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import type { SketchLine } from "./drawing";
import { interpretDocument } from "./findings";
import type { LineProposal } from "./interpret";
import { applySketch } from "./apply";

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [-8, 12], 7: [-8, 24], 8: [10, -6], 9: [30, 6], 10: [0, -6] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const ph = (l: string) => ({ x: 200 + 20 * XY[l]![0], y: 700 - 20 * XY[l]![1] });
const mid = (a: string, b: string, dx = 0, dy = 0) => ({ x: (ph(a).x + ph(b).x) / 2 + dx, y: (ph(a).y + ph(b).y) / 2 + dy });
let k = 0;
const line = (points: string[], label: string, style: SketchLine["style"] = "single", o: Partial<SketchLine> = {}): SketchLine => ({ id: `l${++k}`, file: "s.jpg", points, label, style, closes: false, certain: false, reads: 3, ...o });
type Word = { text: string; at: { x: number; y: number }; rival?: string };
const doc = (lines: SketchLine[], words: Word[]): SurveyDocument => ({
  ...emptyDocument(),
  codes: commonCodes(),
  sketch: {
    model: "claude-opus-5-5",
    readAt: "2026-11-29T08:00:00Z",
    files: ["s.jpg"],
    readings: [
      ...["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((l, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: l, from: "", to: "", near: "", photo: ph(l) })),
      ...words.map((w, i) => ({ id: `r${i + 20}`, file: "s.jpg", kind: "feature" as const, text: w.text, from: "", to: "", near: "", photo: w.at, ...(w.rival ? { certain: false as const, doubt: rivalDoubt(w.text, w.rival) } : {}) })),
    ],
    unreadable: [],
    drawing: { lines, symbols: [], areas: [] },
  },
});
const lineThrough = (d: SurveyDocument, pts: string) => interpretDocument(d, POINTS)!.proposals.find((p): p is LineProposal => p.kind === "line" && p.points.map((x) => x.pointId).join("-") === pts);
const WALL = line(["2", "3"], "MW", "double");
const WALL_WORD: Word = { text: "MW", at: mid("2", "3", 0, -8) };
const READ_BOTH = (a: string, b: string, at: { x: number; y: number }): Word[] => [
  { text: a, at, rival: b },
  { text: b, at: { x: at.x + 2, y: at.y + 3 }, rival: a },
];

describe("a line's word read two ways", () => {
  it("is the fence on a single line, when the sketch draws its walls double, and says why", () => {
    const d = doc([WALL, line(["1", "2"], "MW")], [WALL_WORD, ...READ_BOTH("MW", "WF", mid("1", "2", 8))]);
    const west = lineThrough(d, "1-2")!;
    expect(west.code).toBe("WF");
    expect(west.evidence).toContain("The word along it was read as both MW and WF. This sketch draws its walls double (2 and 3, with MW written clearly along it), and this line is drawn single, so it's read as WF.");
    expect(west.settled).toBe(false);
    expect(lineThrough(d, "2-3")!.code).toBe("MW");
  });

  it("is the wall on a double line, and a word written along where the line is drawn on past its end counts", () => {
    const d = doc([WALL, line(["3", "4"], "WF", "double"), line(["1", "10"], "MW", "single", { runsOn: "end" })], [WALL_WORD, ...READ_BOTH("WF", "MW", mid("3", "4", 8)), ...READ_BOTH("MW", "WF", { x: ph("10").x + 6, y: ph("10").y + 100 })]);
    expect(lineThrough(d, "3-4")!.code).toBe("MW");
    expect(lineThrough(d, "1-10")!.code).toBe("WF");
  });

  it("stays as read without a wall written clearly along a double line, a word read one way, or two walls or two fences to choose between", () => {
    // No clear wall word on a double line: the wall's own word was read two ways too.
    expect(lineThrough(doc([WALL, line(["1", "2"], "MW")], [...READ_BOTH("MW", "WF", mid("2", "3", 0, -8)), ...READ_BOTH("MW", "WF", mid("1", "2", 8))]), "1-2")!.code).toBe("MW");
    // Read one way only.
    expect(lineThrough(doc([WALL, line(["1", "2"], "MW")], [WALL_WORD, { text: "MW", at: mid("1", "2", 8) }]), "1-2")!.code).toBe("MW");
    // Two walls (masonry or retaining), or a word along another line.
    expect(lineThrough(doc([WALL, line(["1", "2"], "MW")], [WALL_WORD, ...READ_BOTH("MW", "RW", mid("1", "2", 8))]), "1-2")!.code).toBe("MW");
    expect(lineThrough(doc([WALL, line(["1", "2"], "MW")], [WALL_WORD, ...READ_BOTH("MW", "WF", mid("3", "4", 8))]), "1-2")!.code).toBe("MW");
  });

  // Faults a fresh review found in stage 314, each kept fixed.
  it("never takes a neighbour's word at a shared corner, nor settles a line whose own word is written clearly", () => {
    // 2-6's word read two ways is written just past corner 2, nearer 2-6 than 1-2: it's 2-6's, never 1-2's.
    const d = doc([WALL, line(["1", "2"], "MW"), line(["2", "6"], "MW")], [WALL_WORD, ...READ_BOTH("MW", "WF", { x: ph("2").x - 40, y: ph("2").y + 4 })]);
    expect(lineThrough(d, "1-2")!.code).toBe("MW");
    expect(lineThrough(d, "2-6")!.code).toBe("WF");
    // A double line whose own word, WF, is written clearly along it stays WF, though a read gave WF and MW there too.
    const clearOwn = doc([WALL, line(["3", "4"], "WF", "double")], [WALL_WORD, { text: "WF", at: mid("3", "4", 10, 40) }, ...READ_BOTH("WF", "MW", mid("3", "4", 8))]);
    expect(lineThrough(clearOwn, "3-4")!.code).toBe("WF");
  });

  it("leaves a hatched line, a wall word read with doubt, an unknown word on a double line, and a sketch with a wall drawn single", () => {
    expect(lineThrough(doc([WALL, line(["1", "2"], "MW", "hatched")], [WALL_WORD, ...READ_BOTH("MW", "WF", mid("1", "2", 8))]), "1-2")!.code).toBe("MW");
    // The wall's own word was read with doubt: nothing shows how this sketch draws walls.
    const smudged = doc([WALL, line(["1", "2"], "MW")], [{ ...WALL_WORD }, ...READ_BOTH("MW", "WF", mid("1", "2", 8))]);
    smudged.sketch!.readings = smudged.sketch!.readings.map((r) => (r.text === "MW" && !r.doubt ? { ...r, certain: false, doubt: "smudged" } : r));
    expect(lineThrough(smudged, "1-2")!.code).toBe("MW");
    // A double line read NW and MW: NW isn't a word Farbaek knows, so it stays as read.
    expect(lineThrough(doc([WALL, line(["3", "4"], "NW", "double")], [WALL_WORD, ...READ_BOTH("NW", "MW", mid("3", "4", 8))]), "3-4")!.label).toBe("NW");
    // A wall drawn single, its word clear, away from the double one: this sketch doesn't keep walls double.
    expect(lineThrough(doc([WALL, line(["4", "1"], "MW"), line(["1", "2"], "MW")], [WALL_WORD, { text: "MW", at: mid("4", "1", 0, 8) }, ...READ_BOTH("MW", "WF", mid("1", "2", 8))]), "1-2")!.code).toBe("MW");
  });

  it("puts the settled word on the plan: a waiting line takes it, and a line already drawn under the word as read isn't drawn twice", () => {
    const d = doc([WALL, line(["1", "2"], "MW")], [WALL_WORD, ...READ_BOTH("MW", "WF", mid("1", "2", 8))]);
    const west = lineThrough(d, "1-2")!;
    // Drawn before, as MW and still waiting: read again, it's WF.
    const before: SurveyDocument = { ...d, features: [{ id: west.id, layer: "WALLS", code: "MW", closed: false, points: west.points.map((p) => p.id) }], provenance: { [`feature:${west.id}`]: { source: "ai_photo", reviewed: false } } };
    expect(applySketch(before, interpretDocument(before, POINTS)!).document.features.find((f) => f.id === west.id)?.code).toBe("WF");
    // The field codes drew 1-2 as MW: the sketch's line isn't added beside it.
    const coded: SurveyDocument = { ...d, features: [{ id: "fc1", layer: "WALLS", code: "MW", closed: false, points: west.points.map((p) => p.id) }], provenance: {} };
    expect(applySketch(coded, interpretDocument(coded, POINTS)!).document.features.filter((f) => f.points.join() === west.points.map((p) => p.id).join())).toHaveLength(1);
  });
});
