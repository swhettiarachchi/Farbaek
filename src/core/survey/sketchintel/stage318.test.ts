/**
 * Stage 318 (ADR 0322): a corner a line turns with no number, settled by where it's drawn; two line ends at one mark; and the field area
 * written outside a lot drawn too small. SYNTHETIC: a 19 by 12 m lot with a fence along its west side carrying on north past its corner,
 * a double wall along its north side, the two shots of its south-east post 14 cm apart, and the road's far side; drawn north up at 30
 * pixels a metre across and 37 down, as a sketch isn't to scale.
 */
import { describe, expect, it } from "vitest";
import { settleRead } from "../autosurvey/line-places";
import { acceptSketch, type SketchReadOutput } from "../autosurvey/sketch";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { auditLots } from "./audit";
import { interpretDocument } from "./findings";
import { interpretSketch, type LineProposal, type LotProposal } from "./interpret";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 300 + e, n: 400 + n, z: null, code: null });
const POINTS = [at("1", 0, 0), at("2", 0, 12), at("11", 0, 14), at("8", 0, -3), at("4", 19, 11.4), at("5", 19, 0), at("6", 18.9, 0.1), at("10", -6.5, 14), at("9", -6.5, 6), at("3", -0.6, 12.1)];
const P = (l: string) => POINTS.find((p) => p.pointId === l)!;
type XY = [number, number];
const ph = (e: number, n: number): XY => [230 + 30 * e, 900 - 37 * n];
const place = (l: string): XY => ph(P(l).e - 300, P(l).n - 400);
const FILES = ["s.jpg"];
const names = (ps: readonly SurveyPoint[]) => ps.map((p) => p.pointId);

const pt = (text: string, [x, y]: XY) => ({ image: 0, kind: "point" as const, text, from: "", to: "", near: "", certain: true, doubt: "", photoX: x, photoY: y });
type Ln = { points: string[]; places: XY[]; label?: string; style?: string; runsOn?: "start" | "end" | "both" };
const line = ({ points, places, label = "WF", style = "single", runsOn }: Ln) => ({ image: 0, points, places: places.map(([x, y]) => ({ x, y })), label, style, closes: false, certain: false, ...(runsOn ? { runsOn } : {}) });
/** Numbers written where their points are (3 in its box beside 2), and the lines given; settled by place and drawn as Farbaek would. */
function plan(lines: Ln[], pts: readonly SurveyPoint[] = POINTS) {
  const output = { readings: ["1", "2", "11", "8", "5", "6", "10", "9", "3"].map((l) => pt(l, place(l))), unreadable: [], lines: lines.map(line), symbols: [], areas: [] } as unknown as SketchReadOutput;
  const settled = settleRead(output, pts, FILES);
  const record = { ...acceptSketch(settled.output, FILES, "m", new Date("2026-11-29T17:00:00Z")), settled: settled.settled.map((s) => ({ file: "s.jpg", x: Math.round(s.x), y: Math.round(s.y), read: s.read, to: s.to, how: s.how, reads: 1, ...(s.along ? { along: s.along } : {}) })) };
  const doc = { ...emptyDocument(), codes: commonCodes(), sketch: record } as SurveyDocument;
  const r = interpretDocument(doc, pts)!;
  return { r, settled: settled.settled, lot: r.proposals.find((p): p is LotProposal => p.kind === "lot") ?? null, lines: r.proposals.filter((p): p is LineProposal => p.kind === "line") };
}

const WEST: Ln = { points: ["11", "2", "1", "8"], places: ["11", "2", "1", "8"].map(place), runsOn: "start" };
const NORTH: Ln = { points: ["2", "4"], places: [place("2"), place("4")], label: "MW", style: "double" };
// The wall's upper stroke, turning off the fence's end a wall's thickness above 2, read as a corner with no number.
const STROKE: Ln = { points: ["11", "corner", "4"], places: [place("11"), [place("2")[0] + 8, place("2")[1] - 14], place("4")], label: "MW" };
const EAST: Ln = { points: ["4", "5"], places: [place("4"), place("5")], runsOn: "both" };
const SOUTH: Ln = { points: ["1", "6"], places: [place("1"), place("6")], label: "MW", runsOn: "end" };

describe("a corner a line turns with no number written at it", () => {
  it("is the surveyed point drawn right there, square between its neighbours; a second stroke is drawn once and said", () => {
    const { r, settled, lot, lines } = plan([WEST, NORTH, STROKE, EAST, SOUTH]);
    expect(settled.map((s) => `${s.read}>${s.to}`)).toEqual(["corner>2"]);
    expect(r.corners).toBeUndefined();
    expect(lines.some((l) => names(l.points).join("-") === "11-2-4" || names(l.points).join("-") === "11-4")).toBe(false);
    expect(new Set(names(lot!.corners))).toEqual(new Set(["1", "2", "4", "5"]));
    const north = lines.find((l) => names(l.points).join("-") === "2-4")!;
    expect(north.evidence).toContain("A second stroke is drawn along it (11, 2 and 4, turning a corner with no number where point 2 is): it runs where the sketch's other lines already are, so it's drawn once.");
  });

  it("stays a square corner where no surveyed point is drawn at it, such as a rectangle's far corner", () => {
    const far: Ln = { ...STROKE, places: [place("11"), ph(19, 14), place("4")] };
    const { settled, r } = plan([WEST, NORTH, far, EAST, SOUTH]);
    expect(settled).toEqual([]);
    expect(r.corners).toHaveLength(1);
  });

  it("is never one of the line's own numbers, nor a point whose angle there isn't square", () => {
    // Drawn at 11's own place: 11 is the line's neighbour there.
    expect(plan([WEST, NORTH, { ...STROKE, places: [place("11"), place("11"), place("4")] }]).settled).toEqual([]);
    // Drawn between 11 and 2, nearer 11 (35 pixels) than 2 (39): 11 is passed over, and the corner is 2.
    expect(plan([WEST, NORTH, { ...STROKE, places: [place("11"), [place("11")[0], place("11")[1] + 35], place("4")] }]).settled.map((x) => `${x.read}>${x.to}`)).toEqual(["corner>2"]);
    // 4 moved so the angle at 2 is far from square (about 140 degrees).
    const slanted = POINTS.map((p) => (p.pointId === "4" ? { ...p, e: 300 + 10, n: 400 + 2 } : p));
    expect(plan([WEST, NORTH, STROKE], slanted).settled).toEqual([]);
  });

  it("is the one drawn nearest when it and a post beside it are one mark, and none when two such points are apart", () => {
    // As on the real job: an electric post 5 cm from the corner, written in its box just beside 2; both are square between 11 and 4.
    const post = POINTS.map((p) => (p.pointId === "3" ? { ...p, e: 300 - 0.04, n: 400 + 12.03 } : p));
    const boxed = (pts: readonly SurveyPoint[]) => {
      const output = { readings: [...["1", "2", "11", "8", "5", "6", "10", "9"].map((l) => pt(l, place(l))), pt("3", [place("2")[0] - 22, place("2")[1] - 4])], unreadable: [], lines: [WEST, NORTH, STROKE].map(line), symbols: [], areas: [] } as unknown as SketchReadOutput;
      return settleRead(output, pts, FILES).settled.map((s) => `${s.read}>${s.to}`);
    };
    expect(boxed(post)).toEqual(["corner>2"]);
    // A second point square between them (91 degrees) 0.6 m off, drawn nearly as near: which one the corner is isn't settled.
    const apart = post.map((p) => (p.pointId === "3" ? { ...p, e: 300 + 0.05, n: 400 + 11.4 } : p));
    expect(boxed(apart)).toEqual([]);
  });

  it("is drawn through the point when the line's legs aren't all drawn by other lines that are drawn", () => {
    // The west fence names a number the survey doesn't have, so it isn't drawn: the stroke is the only line from 11 to 2.
    const broken: Ln = { points: ["11", "2", "1", "99"], places: [place("11"), place("2"), place("1"), ph(0, -3)], runsOn: "start" };
    const { lines } = plan([broken, NORTH, STROKE, EAST, SOUTH]);
    const drawn = lines.find((l) => names(l.points)[0] === "11")!;
    expect(names(drawn.points)).toEqual(["11", "2", "4"]);
    expect(drawn.level).toBe("check");
    expect(drawn.evidence).toContain("It turns a square corner with no number written at it, drawn where point 2 is, going by where the other numbers are written, so Farbaek takes the corner as 2.");
  });
});

// Faults a second fresh review found in stage 318, each kept fixed.
describe("a corner settled at a point, after a second review", () => {
  it("drops only the second stroke, never the lines it rests on, and says the corner only on its own line", () => {
    // The fence 11-2-1, the stroke 11, corner, 4, and the wall drawn the other way round, 4-2-1: each covers the others' legs.
    const fence: Ln = { points: ["11", "2", "1"], places: ["11", "2", "1"].map(place) };
    const wall: Ln = { points: ["4", "2", "1"], places: ["4", "2", "1"].map(place), label: "MW" };
    const { lines } = plan([fence, STROKE, wall]);
    expect(lines.map((l) => names(l.points).join("-")).sort()).toEqual(["11-2-1", "4-2-1"]);
    expect(lines.flatMap((l) => l.evidence).filter((e) => e.startsWith("It turns a square corner"))).toEqual([]);
    // In the main case, the lines that drew 2 carry no corner wording and ask nothing about one.
    const main = plan([WEST, NORTH, STROKE, EAST, SOUTH]);
    expect(main.lines.flatMap((l) => l.evidence).filter((e) => e.startsWith("It turns a square corner"))).toEqual([]);
    expect(main.r.questions.filter((q) => q.text.includes("corner with no number"))).toEqual([]);
  });

  it("never lets two copies of a second stroke stand for each other", () => {
    // Two reads each gave the stroke, both settled at 2; only the fence draws 11-2, and nothing else draws 2-4.
    const copy = (id: string) => ({ id, file: "s.jpg", points: ["11", "2", "4"], label: "MW", style: "single" as const, closes: false, certain: false, reads: 1 });
    const r = interpretSketch({ lines: [copy("a"), copy("b"), { id: "w", file: "s.jpg", points: ["11", "2", "1", "8"], label: "WF", style: "single" as const, closes: false, certain: false, reads: 3 }], symbols: [], areas: [] }, POINTS, commonCodes(), {
      settled: [{ file: "s.jpg", read: "corner", to: "2", how: "corner", reads: 2, along: ["11", "4"] }],
    });
    expect(r.proposals.some((p) => p.kind === "line" && names(p.points).join("-") === "11-2-4")).toBe(true);
  });

  it("leaves a house's corner a square corner, though a boundary peg is drawn beside it", () => {
    // A house 31, 32, corner, 34 whose unsurveyed corner is drawn 23 pixels from peg 40, at about 82 degrees between its walls.
    const house = [...POINTS, at("31", 2, 2), at("32", 2, 8), at("34", 10, 2), at("40", 10.6, 8.4)];
    const output = { readings: [...["1", "2", "11", "8", "5", "6", "10", "9", "3"].map((l) => pt(l, place(l))), ...["31", "32", "34", "40"].map((l) => pt(l, ph(house.find((p) => p.pointId === l)!.e - 300, house.find((p) => p.pointId === l)!.n - 400)))], unreadable: [], lines: [WEST, NORTH, EAST, SOUTH, { points: ["31", "32", "corner", "34"], places: [ph(2, 2), ph(2, 8), ph(10, 8), ph(10, 2)], label: "P" }].map(line), symbols: [], areas: [] } as unknown as SketchReadOutput;
    expect(settleRead(output, house, FILES).settled.filter((s) => s.how === "corner")).toEqual([]);
  });
});

describe("two line ends at one mark", () => {
  it("meet there, so the lot closes, and that's said", () => {
    const { lot } = plan([WEST, NORTH, EAST, SOUTH]);
    expect(new Set(names(lot!.corners))).toEqual(new Set(["1", "2", "4", "5"]));
    expect(lot!.evidence).toContain("6 and 5 are 0.14 m apart, one mark on the sketch: the lines ending at each meet there.");
  });

  it("never join points farther apart, or a wall's two faces drawn through", () => {
    const apart = POINTS.map((p) => (p.pointId === "6" ? { ...p, e: 300 + 18.8, n: 400 + 0.15 } : p));
    const lot = plan([WEST, NORTH, EAST, SOUTH], apart).lot;
    expect(lot === null || !names(lot.corners).includes("1") || !names(lot.corners).includes("4")).toBe(true);
    // The north wall's two faces surveyed, 0.22 m apart, each drawn through: the lot keeps the side the reads drew.
    const faces = [...POINTS, at("12", 0, 12.22), at("14", 19, 11.62)];
    const ring: Ln = { points: ["2", "1", "5", "4"], places: ["2", "1", "5", "4"].map(place) };
    const outer: Ln = { points: ["12", "14"], places: [ph(0, 12.22), ph(19, 11.62)], label: "MW" };
    const r = plan([ring, NORTH, outer], faces);
    expect(new Set(names(r.lot!.corners))).toEqual(new Set(["1", "2", "4", "5"]));
    expect(r.lot!.evidence.some((e) => e.includes("one mark"))).toBe(false);
    // A half-brick wall, its faces 0.11 m apart, each drawn through from end to end: never joined either.
    const thin = [...POINTS, at("12", 0, 12.11), at("13", 9.5, 11.81), at("14", 19, 11.51)];
    const middle: Ln = { points: ["2", "7", "4"], places: [place("2"), ph(9.5, 11.7), place("4")], label: "MW", style: "double" };
    const t = plan([ring, middle, { points: ["12", "13", "14"], places: [ph(0, 12.11), ph(9.5, 11.81), ph(19, 11.51)], label: "MW" }], [...thin, at("7", 9.5, 11.7)]);
    expect(new Set(names(t.lot!.corners))).toEqual(new Set(["1", "2", "4", "5"]));
    expect(t.lot!.evidence.some((e) => e.includes("one mark"))).toBe(false);
  });

  it("never join a free-standing wall's two faces, whose ends run on side by side", () => {
    // A half-brick wall inside the lot, each face drawn on its own: four line ends, each 0.11 m from the other face's.
    const wall = [...POINTS, at("20", 3, 5), at("21", 15, 5), at("22", 3, 5.11), at("23", 15, 5.11)];
    const faces: Ln[] = [
      { points: ["20", "21"], places: [ph(3, 5), ph(15, 5)], label: "MW" },
      { points: ["22", "23"], places: [ph(3, 5.11), ph(15, 5.11)], label: "MW" },
    ];
    const ring: Ln = { points: ["2", "1", "5", "4"], places: ["2", "1", "5", "4"].map(place) };
    const r = plan([ring, NORTH, ...faces], wall);
    expect(new Set(names(r.lot!.corners))).toEqual(new Set(["1", "2", "4", "5"]));
    expect(r.r.questions.filter((q) => q.text.includes("smaller outline inside"))).toEqual([]);
    // Alone, the faces close round nothing.
    expect(plan(faces, wall).lot).toBeNull();
  });
});

describe("the field area written outside the plan's only lot", () => {
  const audit = (lot: string[], figures: { text: string; e: number; n: number }[], pts: readonly SurveyPoint[] = POINTS, features: string[][] = [["11", "2", "1", "8"], ["2", "4"], ["4", "5"], ["1", "6"]]): SurveyDocument => ({
    ...emptyDocument(),
    codes: commonCodes(),
    features: features.map((f, i) => ({ id: `f${i}`, layer: "WALLS", code: "WF", closed: false, points: f.map((l) => pts.find((p) => p.pointId === l)!.id) })) as SurveyDocument["features"],
    lots: [{ id: "L1", label: "", sup: "", note: "", points: lot.map((l) => P(l).id) }],
    provenance: { "lot:L1": { source: "ai_photo", reviewed: false } },
    sketch: {
      model: "m",
      readAt: "2026-11-29T17:00:00Z",
      files: ["s.jpg"],
      readings: [
        ...["1", "2", "11", "8", "4", "5", "10", "9"].map((l, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: l, from: "", to: "", near: "", photo: { x: place(l)[0], y: place(l)[1] } })),
        ...figures.map((f, i) => ({ id: `f${i + 1}`, file: "s.jpg", kind: "note" as const, text: f.text, from: "", to: "", near: "", photo: { x: ph(f.e, f.n)[0], y: ph(f.e, f.n)[1] } })),
      ],
      unreadable: [],
    },
  });
  const middle = { e: 9.5, n: 6 };

  it("doubts a lot drawn smaller than the land, when the figure is outside it", () => {
    const sliver = auditLots(audit(["2", "11", "4"], [{ text: "228.150", ...middle }]), POINTS)[0]!;
    expect(sliver.doubts).toEqual([`"228.150" is written on the sketch where a surveyor writes the field area, outside the lot as drawn, and the lot measures ${sliver.areaM2.toFixed(2)} m²: 92% less. It may leave out part of the land.`]);
  });

  it("never doubts the right lot, a lot larger than the figure, or when which figure is the area isn't settled", () => {
    expect(auditLots(audit(["1", "2", "4", "5"], [{ text: "225.700", ...middle }]), POINTS)[0]!.doubts).toEqual([]);
    expect(auditLots(audit(["1", "2", "4", "5"], [{ text: "61.25", e: 9.5, n: -2 }]), POINTS)[0]!.doubts).toEqual([]);
    expect(auditLots(audit(["2", "11", "4"], [{ text: "228.150", ...middle }, { text: "120.40", e: 5, n: 3 }]), POINTS)[0]!.doubts).toEqual([]);
    expect(auditLots(audit(["2", "11", "4"], [{ text: "5000.5", ...middle }]), POINTS)[0]!.doubts).toEqual([]);
    expect(auditLots(audit(["2", "11", "4"], [{ text: "228.150", e: 40, n: 6 }]), POINTS)[0]!.doubts).toEqual([]);
  });

  it("measures the drawing by the plan's own lines: a station far off widens nothing", () => {
    // A traverse station 80 m east, on no line: a neighbour's 240 m² written beyond the lot's east side is off the drawing.
    const far = [...POINTS, at("100", 80, 6)];
    expect(auditLots(audit(["1", "2", "4", "5"], [{ text: "240.50", e: 30, n: 6 }], far), far)[0]!.doubts).toEqual([]);
  });

  it("weighs a figure outside only when the plan has one lot", () => {
    const two = audit(["2", "11", "4"], [{ text: "228.150", ...middle }]);
    two.lots.push({ id: "L2", label: "", sup: "", note: "", points: ["1", "5", "6"].map((l) => P(l).id) });
    expect(auditLots(two, POINTS).find((a) => a.lotId === "L1")!.doubts).toEqual([]);
  });
});
