/**
 * A road read on the sketch but written only as one of the plan's codes (stage 311, ADR 0315): "MW" beside a road is the masonry wall, never
 * the road's name, yet the reader saw a road there, so it's drawn without a name for the surveyor to give. SYNTHETIC points.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import type { SketchDrawing, SketchLine } from "./drawing";
import { interpretDocument } from "./findings";
import type { RoadProposal } from "./interpret";

const codes = commonCodes();
const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e, n, z: null, code: null });
let k = 0;
const line = (points: string[], o: Partial<SketchLine> = {}): SketchLine => ({ id: `l${++k}`, file: "s.jpg", points, label: "MW", style: "double", closes: false, certain: true, ...o });
const SQUARE = [at("1", 0, 0), at("2", 10, 0), at("3", 10, 10), at("4", 0, 10), at("90", -6, 13.5), at("91", 2, 13.52), at("92", 8, 13.48), at("93", 16, 13.5)];
const DRAWN: SketchDrawing = { lines: [line(["1", "2", "3", "4"], { closes: true }), line(["90", "91", "92", "93"])], symbols: [], areas: [] };

const sketchDoc = (readings: { text: string; certain?: false }[]): SurveyDocument => ({
  ...emptyDocument(),
  codes,
  sketch: { model: "claude-opus-5-5", readAt: "2026-11-29T03:00:00Z", files: ["s.jpg"], readings: readings.map((r, i) => ({ id: `r${i}`, file: "s.jpg", kind: "road" as const, from: "", to: "", near: "", ...r })), unreadable: [], drawing: DRAWN },
});
const roads = (doc: SurveyDocument) => (interpretDocument(doc, SQUARE)?.proposals ?? []).filter((p): p is RoadProposal => p.kind === "road");

describe("a road written as a code", () => {
  it("is drawn without a name, never named after the code", () => {
    const drawn = roads(sketchDoc([{ text: "MW" }]));
    expect(drawn).toHaveLength(1);
    expect(drawn[0]!.name).toBe("");
    expect(drawn[0]!.edgeA.map((p) => p.pointId)).toEqual(["4", "3"]);
  });

  it("gives way to a road's name written beside it", () => {
    expect(roads(sketchDoc([{ text: "MW" }, { text: "Temple Road" }])).map((r) => r.name)).toEqual(["Temple Road"]);
  });

  it("draws nothing when read with doubt, or when no road was read", () => {
    expect(roads(sketchDoc([{ text: "MW", certain: false }]))).toEqual([]);
    expect(roads(sketchDoc([]))).toEqual([]);
  });
});

// Faults a fresh review found in stage 311, each kept fixed.
describe("a road written as a code, after a fresh review", () => {
  it("says what it rests on, never a gate, and asks for the road's name", () => {
    const read = interpretDocument(sketchDoc([{ text: "MW" }]), SQUARE)!;
    const road = read.proposals.find((p): p is RoadProposal => p.kind === "road")!;
    expect(road.evidence[0]).toBe(`A road is read on the sketch beside the lot, written only as "MW", a code on the plan's list rather than a road's name.`);
    expect(road.evidence.join(" ")).not.toContain("gate");
    expect(read.questions.filter((q) => q.item === road.id).map((q) => q.text)).toEqual(["The road's name isn't read from the sketch."]);
  });

  it("is drawn without a name when the code is also given as the road's area", () => {
    const doc = sketchDoc([{ text: "MW" }]);
    const withArea = { ...doc, sketch: { ...doc.sketch!, drawing: { ...DRAWN, areas: [{ id: "a1", file: "s.jpg", label: "MW", around: [] }] } } };
    expect(roads(withArea).map((r) => r.name)).toEqual([""]);
  });

  it("draws nothing for a code that can't name a road, and never asks about a code read with doubt as a road's name", () => {
    expect(roads(sketchDoc([{ text: "LF" }]))).toEqual([]);
    const doubtful = interpretDocument(sketchDoc([{ text: "MW", certain: false }]), SQUARE)!;
    expect(doubtful.questions.some((q) => q.text.includes('"MW"'))).toBe(false);
  });
});
