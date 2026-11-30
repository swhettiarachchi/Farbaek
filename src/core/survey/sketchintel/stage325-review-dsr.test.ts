/**
 * More of what a fresh review of stage 325 found (ADR 0328), on SYNTHETIC points: a mark beside a number read two ways, and the wall's word
 * MW, which the Survey Department's list also has as a mark, written along a wall by its corner's number.
 */
import { describe, expect, it } from "vitest";
import { commonCodes, dsrCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import type { SketchLine } from "./drawing";
import { interpretDocument } from "./findings";
import type { SymbolProposal } from "./interpret";

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [-8, 12], 7: [-8, 24], 8: [10, -6], 9: [30, 6] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const ph = (l: string) => ({ x: 200 + 20 * XY[l]![0], y: 700 - 20 * XY[l]![1] });
const line = (id: string, points: string[], label: string, style: SketchLine["style"] = "single", reads = 3): SketchLine => ({ id, file: "s.jpg", points, label, style, closes: false, certain: false, reads });
type R = { text: string; at: { x: number; y: number }; kind: "feature" | "note" | "point"; doubt?: string };
const doc = (lines: SketchLine[], extra: R[], codes = commonCodes()): SurveyDocument => ({
  ...emptyDocument(),
  codes,
  sketch: {
    model: "claude-opus-5-5",
    readAt: "2026-11-30T09:00:00Z",
    files: ["s.jpg"],
    readings: [
      ...POINTS.map((p, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: p.pointId, from: "", to: "", near: "", photo: ph(p.pointId) })),
      ...extra.map((w, i) => ({ id: `r${i + 40}`, file: "s.jpg", kind: w.kind, text: w.text, from: "", to: "", near: "", photo: w.at, ...(w.doubt ? { certain: false as const, doubt: w.doubt } : {}) })),
    ],
    unreadable: [],
    drawing: { lines, symbols: [], areas: [] },
  },
});
const symbols = (d: SurveyDocument) => interpretDocument(d, POINTS)!.proposals.filter((p): p is SymbolProposal => p.kind === "symbol").map((p) => `${p.code}@${p.point.pointId}`);

describe("more", () => {
  it("EP beside a number read two ways (5 by one read, 9 by another, one writing): not put at 9", () => {
    const p5 = ph("5");
    const d = doc([line("l1", ["2", "3"], "MW", "double")], [
      { text: "9", at: { x: p5.x - 3, y: p5.y }, kind: "point", doubt: "read once as 9 and once as 5" },
      { text: "EP", at: { x: p5.x - 20, y: p5.y - 4 }, kind: "note" },
    ]);
    expect(symbols(d)).not.toContain("EP@9");
  });

  it("on the Survey Department's list, the wall's word MW along a wall, written by its corner's number, isn't a mark on the wall at the corner", () => {
    // The wall 2-3 drawn double with MW written along it a little way from 2.
    const p2 = ph("2");
    const d = doc([line("l1", ["2", "3"], "MW", "double")], [{ text: "MW", at: { x: p2.x + 40, y: p2.y - 12 }, kind: "feature" }], dsrCodes());
    expect(symbols(d)).toEqual([]);
  });
});
