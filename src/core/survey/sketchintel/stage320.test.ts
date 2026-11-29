/**
 * Two writings along one line (stage 320, ADR 0324). SYNTHETIC: a 20 by 12 m lot on a photo drawn north up at 20 units a metre, its
 * north wall drawn double with MW written clearly along it; its south side drawn single, the word in its middle read as both MW and WF,
 * and MW written again near its east end, as on the owner's second real job.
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

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [-8, 12], 7: [-8, 24], 8: [10, -6], 9: [30, 6] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const ph = (l: string) => ({ x: 200 + 20 * XY[l]![0], y: 700 - 20 * XY[l]![1] });
/** A place along the line from a to b, a share t of the way, and a little to one side. */
const along = (a: string, b: string, t: number, dy = 8) => ({ x: ph(a).x + t * (ph(b).x - ph(a).x), y: ph(a).y + t * (ph(b).y - ph(a).y) + dy });
let k = 0;
const line = (points: string[], label: string, style: SketchLine["style"] = "single"): SketchLine => ({ id: `l${++k}`, file: "s.jpg", points, label, style, closes: false, certain: false, reads: 3 });
type Word = { text: string; at: { x: number; y: number }; rival?: string; unsure?: boolean };
const doc = (lines: SketchLine[], words: Word[]): SurveyDocument => ({
  ...emptyDocument(),
  codes: commonCodes(),
  sketch: {
    model: "claude-opus-5-5",
    readAt: "2026-11-29T19:00:00Z",
    files: ["s.jpg"],
    readings: [
      ...["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((l, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: l, from: "", to: "", near: "", photo: ph(l) })),
      ...words.map((w, i) => ({ id: `r${i + 20}`, file: "s.jpg", kind: "feature" as const, text: w.text, from: "", to: "", near: "", photo: w.at, ...(w.rival ? { certain: false as const, doubt: rivalDoubt(w.text, w.rival) } : w.unsure ? { certain: false as const, doubt: `${w.text} or MY` } : {}) })),
    ],
    unreadable: [],
    drawing: { lines, symbols: [], areas: [] },
  },
});
const through = (d: SurveyDocument, pts: string) => interpretDocument(d, POINTS)!.proposals.find((p): p is LineProposal => p.kind === "line" && p.points.map((x) => x.pointId).join("-") === pts);
const WALL = line(["2", "3"], "MW", "double");
const WALL_WORD: Word = { text: "MW", at: along("2", "3", 0.5, -8) };
const READ_BOTH = (a: string, b: string, at: { x: number; y: number }): Word[] => [
  { text: a, at, rival: b },
  { text: b, at: { x: at.x + 2, y: at.y + 3 }, rival: a },
];

describe("a line whose word is written twice", () => {
  it("keeps the reads' word when it's written again at another place, though one writing was read two ways, and says both", () => {
    const south = line(["1", "4"], "MW");
    const d = doc([WALL, south], [WALL_WORD, ...READ_BOTH("MW", "WF", along("1", "4", 0.4)), { text: "MW", at: along("1", "4", 0.85), unsure: true }]);
    const p = through(d, "1-4")!;
    expect(p.code).toBe("MW");
    expect(p.readAs).toBeUndefined();
    expect(p.level).toBe("check");
    expect(p.evidence).toContain("The word along it was read as both MW and WF at one place, and MW is written along it again at another, so it's drawn as MW, as the reads gave it. Check which it is on the sketch.");
  });

  it("is settled by style as before when the other writing was itself read two ways, is the same writing, or says the other word", () => {
    // Two writings, each read both ways (the west fence's on the real job): which is which isn't known, so the style decides.
    const west = line(["1", "2"], "MW");
    expect(through(doc([WALL, west], [WALL_WORD, ...READ_BOTH("MW", "WF", along("1", "2", 0.3, 0)), ...READ_BOTH("MW", "WF", along("1", "2", 0.8, 0))]), "1-2")!.code).toBe("WF");
    // The same writing, a few pixels apart: one writing read two ways.
    const south = line(["1", "4"], "MW");
    expect(through(doc([WALL, south], [WALL_WORD, ...READ_BOTH("MW", "WF", along("1", "4", 0.4)), { text: "MW", at: { x: along("1", "4", 0.4).x + 20, y: along("1", "4", 0.4).y }, unsure: true }]), "1-4")!.code).toBe("WF");
    // The other writing says the fence's word: it agrees with the style.
    expect(through(doc([WALL, south], [WALL_WORD, ...READ_BOTH("MW", "WF", along("1", "4", 0.4)), { text: "WF", at: along("1", "4", 0.85), unsure: true }]), "1-4")!.code).toBe("WF");
  });
});

// Faults a fresh review found in stage 320, each kept fixed.
describe("a word written twice, after a fresh review", () => {
  it("doesn't depend on the order the writings were read in", () => {
    // Two writings each read both ways, and an unsure MW 20 pixels from the second: the same writing, so the style decides.
    const near = { text: "MW", at: { x: along("1", "2", 0.8, 0).x + 20, y: along("1", "2", 0.8, 0).y }, unsure: true };
    const first = [...READ_BOTH("MW", "WF", along("1", "2", 0.3, 0)), ...READ_BOTH("MW", "WF", along("1", "2", 0.8, 0)), near];
    const second = [...READ_BOTH("MW", "WF", along("1", "2", 0.8, 0)), ...READ_BOTH("MW", "WF", along("1", "2", 0.3, 0)), near];
    for (const words of [first, second]) expect(through(doc([WALL, line(["1", "2"], "MW")], [WALL_WORD, ...words]), "1-2")!.code).toBe("WF");
  });

  it("never draws the line twice beside the same side already drawn under the other word", () => {
    const d = doc([WALL, line(["1", "4"], "MW")], [WALL_WORD, ...READ_BOTH("MW", "WF", along("1", "4", 0.4)), { text: "MW", at: along("1", "4", 0.85), unsure: true }]);
    const id = (l: string) => POINTS.find((p) => p.pointId === l)!.id;
    const coded: SurveyDocument = { ...d, features: [{ id: "field", layer: "FENCES", code: "WF", closed: false, points: [id("1"), id("4")] }] as SurveyDocument["features"] };
    const applied = applySketch(coded, interpretDocument(coded, POINTS)!).document;
    expect(applied.features.filter((f) => f.points.join() === [id("1"), id("4")].join()).map((f) => f.code)).toEqual(["WF"]);
  });

  it("never counts a word as near a neighbour's line at a shared corner", () => {
    // An unsure MW just outside the corner 4, as near the east fence 4-3 as the south side 1-4.
    const corner = { text: "MW", at: { x: ph("4").x + 20, y: ph("4").y + 20 }, unsure: true };
    const d = doc([WALL, line(["1", "4"], "MW"), line(["4", "3"], "WF")], [WALL_WORD, ...READ_BOTH("MW", "WF", along("1", "4", 0.4)), corner]);
    expect(through(d, "1-4")!.code).toBe("WF");
  });
});
