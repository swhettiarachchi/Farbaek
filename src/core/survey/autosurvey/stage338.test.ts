/**
 * Marks drawn with no number, and the reader told to look for every one (stage 338, ADR 0341). SYNTHETIC: a 20 by 12 m lot and the marks
 * round it, on a photo drawn north up at 20 units a metre, so where each point is drawn is known. 4 and 11 are one mark on the ground
 * (6 cm apart), and their numbers aren't read.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { SKETCH_READ_PROMPT } from "@/server/ai/sketch-reader";
import { applySketch } from "../sketchintel/apply";
import { interpretDocument } from "../sketchintel/findings";
import { landRings, neighbourCut, neighbourFindings, placeOnLand } from "../sketchintel/neighbours";
import { mergeSettled, settleRead } from "./line-places";
import { mergeSketchReads } from "./sketch-merge";
import { acceptSketch, type SketchReadOutput } from "./sketch";

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [-8, 12], 7: [-8, 24], 8: [10, -6], 9: [30, 6], 10: [10, 20], 11: [20.05, 0.03], 12: [32, 0], 13: [11.5, -6] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const pid = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const ph = (label: string) => ({ x: 200 + 20 * XY[label]![0], y: 700 - 20 * XY[label]![1] });
const FILES = ["s.jpg"];
type Reading = SketchReadOutput["readings"][number];
const point = (text: string): Reading => ({ image: 0, kind: "point", text, from: "", to: "", near: "", certain: true, doubt: "", photoX: ph(text).x, photoY: ph(text).y });
const CLEAR = ["1", "2", "3", "5", "6", "7", "9", "10"].map(point);
const box = (at: string, place: { x: number; y: number }, label = "") => ({ image: 0, kind: "post", label, at, place });
const read = (symbols: ReturnType<typeof box>[], lines: unknown[] = []): SketchReadOutput => ({ readings: CLEAR, unreadable: [], lines: lines as SketchReadOutput["lines"], symbols: symbols as SketchReadOutput["symbols"], areas: [] });
/** A read settled and kept as the plan keeps it, with the surveyor's habit for a plain box (a concrete post). */
const record = (out: SketchReadOutput) => {
  const s = settleRead(out, POINTS, FILES);
  const settled = mergeSettled([s.settled]);
  return { ...acceptSketch(s.output, FILES, "m", new Date("2026-12-01T00:00:00Z")), settled: settled.map((x) => ({ file: FILES[x.image]!, x: Math.round(x.x), y: Math.round(x.y), read: x.read, to: x.to, how: x.how, reads: x.reads })) };
};
const docOf = (out: SketchReadOutput): SurveyDocument => ({ ...emptyDocument(), codes: commonCodes(), sketchHabits: [{ style: "box", code: "CP" }], sketch: record(out) }) as SurveyDocument;

describe("a mark drawn with no number at it", () => {
  it("is put at the surveyed point drawn there, said, and waits for a look", () => {
    const doc = docOf(read([box("?", ph("8"))]));
    expect(doc.sketch!.drawing!.symbols.map((s) => s.at)).toEqual(["8"]);
    expect(doc.sketch!.settled).toEqual([expect.objectContaining({ read: "?", to: "8", how: "mark" })]);
    const mark = interpretDocument(doc, POINTS)!.proposals.find((p) => p.kind === "symbol")!;
    expect(mark).toMatchObject({ kind: "symbol", code: "CP", level: "check" });
    expect(mark.evidence[0]).toBe("A post is drawn on s.jpg with no number written at it: Farbaek put it at 8, the surveyed point the sketch's other numbers place there.");
  });

  it("is its own number's when that's written beside it, is the same mark when read twice, and is never a tree's", () => {
    // 8 read 45 px beside the box, 13 1.5 m from 8 (review of stage 338: the box went to the other point).
    const beside = { ...read([box("?", ph("8"))]), readings: [...CLEAR, { ...point("8"), photoX: ph("8").x + 45 }] } as SketchReadOutput;
    expect(docOf(beside).sketch!.drawing!.symbols.map((s) => s.at)).toEqual(["8"]);
    // The same box read with its number and without: one mark.
    expect(docOf(read([box("8", ph("8")), box("?", ph("8"))])).sketch!.drawing!.symbols.map((s) => s.at)).toEqual(["8"]);
    // A tree drawn with no number may stand anywhere: it's asked, never put at a point.
    expect(docOf(read([{ ...box("?", ph("8")), kind: "tree" }])).sketch!.drawing!.symbols.map((s) => s.at)).toEqual([""]);
  });

  it("is asked where two shots of one mark are, naming them", () => {
    const doc = docOf(read([box("?", ph("4"), "BS")]));
    expect(doc.sketch!.drawing!.symbols).toEqual([expect.objectContaining({ at: "", label: "BS", near: ["4", "11"] })]);
    expect(interpretDocument(doc, POINTS)!.questions.map((q) => q.text)).toContain('A post ("BS") is drawn on the sketch with no point number at it, where 4 and 11 are: one mark on the ground, 0.06 m apart.');
  });

  it("stays two marks when two reads each draw a box with no number at two places", () => {
    const merged = mergeSketchReads(read([box("", { x: 100, y: 100 })]), read([box("", { x: 400, y: 600 })]));
    expect(merged.symbols).toHaveLength(2);
    expect(mergeSketchReads(read([box("", { x: 100, y: 100 })]), read([box("", { x: 120, y: 110 })])).symbols).toHaveLength(1);
  });

  it("on a neighbour's line past our corner is left off with it, and said", () => {
    // Lot 1-2-3-4; the fence along 1 to 4 carried on past 4 to the post at 12, a neighbour's.
    const lot = { image: 0, points: ["1", "2", "3", "4"], places: ["1", "2", "3", "4"].map(ph), label: "", style: "single", closes: true, certain: true, runsOn: "none" };
    const fence = { image: 0, points: ["1", "4", "12"], places: ["1", "4", "12"].map(ph), label: "WF", style: "single", closes: false, certain: true, runsOn: "none" };
    // The post at 12 drawn with no number, put there by its place, then left off as the neighbour's.
    const out = { ...read([box("?", ph("12"))], [lot, fence]), areas: [{ image: 0, label: "X", around: ["1", "2", "3", "4"] }] } as SketchReadOutput;
    const doc = docOf(out);
    const applied = applySketch(doc, interpretDocument(doc, POINTS)!, { points: POINTS });
    expect((applied.document.symbols ?? []).some((s) => s.point === pid("12"))).toBe(false);
    expect(applied.document.sketch!.neighbours).toEqual(expect.arrayContaining([{ points: ["12"], label: "CP" }]));
    expect(neighbourFindings(applied.document, POINTS)[0]!.message).toContain("the CP at 12");
  });
});

describe("the reader", () => {
  it("is told to give every mark, numbered or not, with its place, and how turned letters and numbers look", () => {
    expect(SKETCH_READ_PROMPT).toContain("or a post's box, a peg or a stone drawn on it with no number written at it at all, write ? there");
    expect(SKETCH_READ_PROMPT).toContain("Look at every corner, every numbered point and every end of a line for its box, dot or circle");
    expect(SKETCH_READ_PROMPT).toContain("MW and WF turned along a line are easily taken one for the other");
    expect(SKETCH_READ_PROMPT).toContain("a turned 4 like an arrowhead or a flag");
  });
});

describe("our land along a curved side (review of stage 338)", () => {
  // Lot 1, 2, 20, 3, 4 with its side from 2 to 3 a curve (radius 26 m) bulging east through 20, and a fence's shots on the curve.
  const at = (n: string, e: number, nn: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${n.padStart(12, "0")}`, pointId: n, e: 5000 + e, n: 6000 + nn, z: null, code: null });
  const PTS = [at("1", 0, 0), at("2", 20, 0), at("20", 22, 10), at("3", 20, 20), at("4", 0, 20), at("21", 21.69, 6), at("31", 21.69, 14)];
  const cid = (n: string) => PTS.find((p) => p.pointId === n)!.id;
  const doc = { ...emptyDocument(), lots: [{ id: "lotC", label: "C", sup: "", points: ["1", "2", "20", "3", "4"].map(cid), note: "", arcs: [{ from: 1, to: 3 }] }] } as SurveyDocument;

  it("keeps a fence along the curve as ours, never a neighbour's", () => {
    const rings = landRings(doc, PTS);
    expect(placeOnLand(PTS.find((p) => p.pointId === "21")!, rings)).toBe("side");
    expect(neighbourCut(["2", "21", "20", "31", "3"].map((n) => PTS.find((p) => p.pointId === n)!), rings)).toBeNull();
  });
});
