/**
 * What a fresh review of stage 325 found (ADR 0328), each now a test, on SYNTHETIC points: marks written beside numbers next to wells,
 * gates, posts on other photos, doubtful writing and leading zeros, and a line round two sides with a fence's word on one and a wall's on the other.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import type { SketchLine, SketchSymbol } from "./drawing";
import { interpretDocument } from "./findings";
import type { LineProposal, SymbolProposal } from "./interpret";

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [-8, 12], 7: [-8, 24], 8: [10, -6], 9: [30, 6] };
const mk = (xy: Record<string, [number, number]>): SurveyPoint[] => Object.entries(xy).map(([pointId, [e, n]], i) => ({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const POINTS = mk(XY);
const ph = (l: string, xy = XY) => ({ x: 200 + 20 * xy[l]![0], y: 700 - 20 * xy[l]![1] });
const along = (a: string, b: string, t: number, dy = 8) => ({ x: ph(a).x + t * (ph(b).x - ph(a).x), y: ph(a).y + t * (ph(b).y - ph(a).y) + dy });
let k = 0;
const line = (points: string[], label: string, style: SketchLine["style"] = "single", reads = 3, file = "s.jpg"): SketchLine => ({ id: `l${++k}`, file, points, label, style, closes: false, certain: false, reads });
type Word = { text: string; at: { x: number; y: number }; kind?: "feature" | "note"; file?: string; doubt?: string };
const doc = (lines: SketchLine[], words: Word[], symbols: SketchSymbol[] = [], points = POINTS, files = ["s.jpg"], xy = XY): SurveyDocument => ({
  ...emptyDocument(),
  codes: commonCodes(),
  sketch: {
    model: "claude-opus-5-5",
    readAt: "2026-11-30T09:00:00Z",
    files,
    readings: [
      ...files.flatMap((f, j) => points.map((p, i) => ({ id: `r${j * 30 + i + 1}`, file: f, kind: "point" as const, text: p.pointId, from: "", to: "", near: "", photo: ph(p.pointId, xy) }))),
      ...words.map((w, i) => ({ id: `r${i + 100}`, file: w.file ?? "s.jpg", kind: w.kind ?? ("feature" as const), text: w.text, from: "", to: "", near: "", photo: w.at, certain: false as const, doubt: w.doubt ?? `${w.text}, written turned` })),
    ],
    unreadable: [],
    drawing: { lines, symbols, areas: [] },
  },
});
const interp = (d: SurveyDocument, points = POINTS) => interpretDocument(d, points)!;
const symbolsAt = (d: SurveyDocument, l: string, points = POINTS) => interp(d, points).proposals.filter((p): p is SymbolProposal => p.kind === "symbol" && p.point.pointId === l);
const through = (d: SurveyDocument, pts: string) => interp(d).proposals.find((p): p is LineProposal => p.kind === "line" && p.points.map((x) => x.pointId).join("-") === pts);
const WALL = line(["2", "3"], "MW", "double");
const WALL_WORD: Word = { text: "MW", at: along("2", "3", 0.5, -8) };
const beside = (l: string, dx = -20, dy = -4) => ({ x: ph(l).x + dx, y: ph(l).y + dy });

describe("marks beside numbers", () => {
  it("a well drawn at 5 stays a well when a post's code is written beside 5", () => {
    const well: SketchSymbol = { id: "s1", file: "s.jpg", kind: "well", label: "", at: "5" };
    const got = symbolsAt(doc([WALL], [WALL_WORD, { text: "CP", at: beside("5"), kind: "note" }], [well]), "5");
    expect(got.map((p) => p.code)).toEqual(["Well"]);
  });

  it("a well labelled in Sinhala (ළිඳ) stays a well", () => {
    const well: SketchSymbol = { id: "s1", file: "s.jpg", kind: "well", label: "ළිඳ", at: "5" };
    const got = symbolsAt(doc([WALL], [WALL_WORD, { text: "CP", at: beside("5"), kind: "note" }], [well]), "5");
    expect(got.map((p) => p.code)).toEqual(["Well"]);
  });

  it("a gate drawn at 5 isn't silently turned into a concrete post", () => {
    const gate: SketchSymbol = { id: "s1", file: "s.jpg", kind: "gate", label: "", at: "5" };
    const i = interp(doc([WALL], [WALL_WORD, { text: "CP", at: beside("5"), kind: "note" }], [gate]));
    const got = i.proposals.filter((p): p is SymbolProposal => p.kind === "symbol" && p.point.pointId === "5");
    // Before the change: no symbol, and a question that the code list has no gate.
    expect(got.map((p) => p.code)).toEqual([]);
  });

  it("a post drawn on one photo, its code written on another: no question says nothing is drawn while EP is drawn", () => {
    const post: SketchSymbol = { id: "s1", file: "b.jpg", kind: "post", label: "BS", at: "5" };
    const d = doc([WALL], [WALL_WORD, { text: "EP", at: beside("5"), kind: "note", file: "a.jpg" }], [post], POINTS, ["s.jpg", "a.jpg", "b.jpg"]);
    const i = interp(d);
    const drawn = i.proposals.filter((p): p is SymbolProposal => p.kind === "symbol" && p.point.pointId === "5").map((p) => p.code);
    const said = i.questions.filter((q) => /nothing is drawn at the point/.test(q.evidence.join(" ")) && /point 5/.test(q.text));
    expect({ drawn, said: said.length }).toEqual(drawn.length > 0 ? { drawn, said: 0 } : { drawn, said: said.length });
  });

  it("two photos with different codes beside one number: neither is taken (or it's asked)", () => {
    const d = doc([WALL], [WALL_WORD, { text: "EP", at: beside("5"), kind: "note", file: "a.jpg" }, { text: "CP", at: beside("5"), kind: "note", file: "b.jpg" }], [], POINTS, ["s.jpg", "a.jpg", "b.jpg"]);
    const i = interp(d);
    const drawn = i.proposals.filter((p): p is SymbolProposal => p.kind === "symbol" && p.point.pointId === "5").map((p) => p.code);
    const asked = i.questions.some((q) => /\b5\b/.test(q.text) && /EP|CP/.test(q.text));
    expect(drawn.length === 0 || asked).toBe(true);
  });

  it("one writing read as EP by one read and BS by another isn't taken as EP", () => {
    const at = beside("5");
    const d = doc([WALL], [WALL_WORD, { text: "EP", at, kind: "note", doubt: "read once as EP and once as BS" }, { text: "BS", at: { x: at.x + 3, y: at.y }, kind: "note", doubt: "read once as BS and once as EP" }]);
    expect(symbolsAt(d, "5").map((p) => p.code)).toEqual([]);
  });

  it("a point numbered with a leading zero (05 in the survey and on the sketch) gets its mark", () => {
    const xy: Record<string, [number, number]> = { ...XY, "05": [-8, 0] };
    delete (xy as Record<string, unknown>)["5"];
    const pts = mk(xy);
    const d = doc([line(["2", "3"], "MW", "double")], [WALL_WORD, { text: "EP", at: { x: ph("05", xy).x - 20, y: ph("05", xy).y - 4 }, kind: "note" }], [], pts, ["s.jpg"], xy);
    const got = interp(d, pts).proposals.filter((p): p is SymbolProposal => p.kind === "symbol" && p.point.pointId === "05");
    expect(got.map((p) => p.code)).toEqual(["EP"]);
  });

  it("a post at 5 labelled EP, its EP also read as a note a little nearer 6: one electric post, not two", () => {
    // 5 and 6 close together on the photo: put 6 just above 5.
    const xy: Record<string, [number, number]> = { ...XY, 6: [-8, 2.5] };
    const pts = mk(xy);
    const post: SketchSymbol = { id: "s1", file: "s.jpg", kind: "post", label: "EP", at: "5" };
    const p5 = ph("5", xy);
    const p6 = ph("6", xy);
    // The EP written between them, a little nearer 6's writing (which is 50 px above 5's).
    const at = { x: p5.x - 18, y: (p5.y + p6.y) / 2 - 4 };
    const d = doc([line(["2", "3"], "MW", "double")], [WALL_WORD, { text: "EP", at, kind: "note" }], [post], pts, ["s.jpg"], xy);
    const all = interp(d, pts).proposals.filter((p): p is SymbolProposal => p.kind === "symbol").map((p) => `${p.code}@${p.point.pointId}`);
    expect(all).toEqual(["EP@5"]);
  });

  it("a well drawn with no number, its word Well written beside 7: not drawn at 7 while asked that its place can't come from the sketch", () => {
    const well: SketchSymbol = { id: "s1", file: "s.jpg", kind: "well", label: "Well", at: "" };
    const i = interp(doc([WALL], [WALL_WORD, { text: "Well", at: beside("7") }], [well]));
    const drawn = i.proposals.filter((p): p is SymbolProposal => p.kind === "symbol").map((p) => `${p.code}@${p.point.pointId}`);
    const asked = i.questions.some((q) => /no point number at it/.test(q.text));
    expect(drawn.length > 0 && asked).toBe(false);
  });
});

describe("a wall's word and a fence's word", () => {
  it("one line round two sides, WF along one and MW along the other: not 'two words along one side'", () => {
    // 1-4-3: the south side and the east side as one line, WF in the south side's middle, MW in the east side's middle.
    const words = [WALL_WORD, { text: "WF", at: along("1", "4", 0.5) }, { text: "MW", at: { x: ph("4").x + 8, y: (ph("4").y + ph("3").y) / 2 } }];
    const p = through(doc([WALL, line(["1", "4", "3"], "WF")], words), "1-4-3")!;
    expect(p.code).toBe("WF");
  });
});
