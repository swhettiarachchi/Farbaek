/**
 * Two words along one side, and a mark's code written beside its number (stage 325, ADR 0328). SYNTHETIC: a 20 by 12 m lot on a photo
 * drawn north up at 20 units a metre, as on the owner's second real job: its north wall drawn double with MW written clearly along it, its
 * south side drawn single with WF written in its middle and MW near its east end; and EP written beside point 5's number, where a post is
 * drawn with nothing written at it. (On the job a read named that post BS; since stage 329 BS is a boundary stone, a code.)
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { accountForSketch } from "./account";
import { applySketch } from "./apply";
import type { SketchLine, SketchSymbol } from "./drawing";
import { interpretDocument } from "./findings";
import type { LineProposal, SymbolProposal } from "./interpret";

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [-8, 12], 7: [-8, 24], 8: [10, -6], 9: [30, 6] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const ph = (l: string) => ({ x: 200 + 20 * XY[l]![0], y: 700 - 20 * XY[l]![1] });
/** A place along the line from a to b, a share t of the way, and a little to one side. */
const along = (a: string, b: string, t: number, dy = 8) => ({ x: ph(a).x + t * (ph(b).x - ph(a).x), y: ph(a).y + t * (ph(b).y - ph(a).y) + dy });
let k = 0;
const line = (points: string[], label: string, style: SketchLine["style"] = "single", reads = 3): SketchLine => ({ id: `l${++k}`, file: "s.jpg", points, label, style, closes: false, certain: false, reads });
type Word = { text: string; at: { x: number; y: number }; kind?: "feature" | "note" };
const doc = (lines: SketchLine[], words: Word[], symbols: SketchSymbol[] = [], points = POINTS): SurveyDocument => ({
  ...emptyDocument(),
  codes: commonCodes(),
  sketch: {
    model: "claude-opus-5-5",
    readAt: "2026-11-30T09:00:00Z",
    files: ["s.jpg"],
    readings: [
      ...points.map((p, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: p.pointId, from: "", to: "", near: "", photo: ph(p.pointId) })),
      ...words.map((w, i) => ({ id: `r${i + 40}`, file: "s.jpg", kind: w.kind ?? ("feature" as const), text: w.text, from: "", to: "", near: "", photo: w.at, certain: false as const, doubt: `${w.text}, written turned` })),
    ],
    unreadable: [],
    drawing: { lines, symbols, areas: [] },
  },
});
const proposals = (d: SurveyDocument, points = POINTS) => interpretDocument(d, points)!.proposals;
const through = (d: SurveyDocument, pts: string) => proposals(d).find((p): p is LineProposal => p.kind === "line" && p.points.map((x) => x.pointId).join("-") === pts);
const WALL = line(["2", "3"], "MW", "double");
const WALL_WORD: Word = { text: "MW", at: along("2", "3", 0.5, -8) };
const TWO_WORDS = "MW is written along it as well as WF, at another place: two words along one side. It's drawn as the wall, MW. Check which it is on the sketch.";

describe("a wall's word and a fence's word along one side", () => {
  it("draws the side as the wall and waits for a look, whichever word the reads gave the line", () => {
    const words = [WALL_WORD, { text: "WF", at: along("1", "4", 0.45) }, { text: "MW", at: along("1", "4", 0.85) }];
    const fence = through(doc([WALL, line(["1", "4"], "WF")], words), "1-4")!;
    expect(fence.code).toBe("MW");
    expect(fence.readAs).toBe("WF");
    expect(fence.level).toBe("check");
    expect(fence.evidence).toContain(TWO_WORDS);
    // The reads gave the wall: it stays, and the fence's word is said.
    const wall = through(doc([WALL, line(["1", "4"], "MW")], words), "1-4")!;
    expect(wall.code).toBe("MW");
    expect(wall.alsoReadAs).toBe("WF");
    expect(wall.evidence).toContain("WF is written along it too, at another place than MW: two words along one side. It's drawn as the wall, MW, as the reads gave it. Check which it is on the sketch.");
  });

  it("doesn't count one writing read as a wall by one read and a fence by another, marked or not", () => {
    // Each writing read MW and WF a few pixels apart, at both ends of the west side: neither is a word of its own.
    const west = line(["1", "2"], "WF");
    const words = [WALL_WORD, { text: "WF", at: along("1", "2", 0.2, 0) }, { text: "MW", at: { x: along("1", "2", 0.2, 0).x + 1, y: along("1", "2", 0.2, 0).y + 4 } }, { text: "WF", at: along("1", "2", 0.8, 0) }, { text: "MW", at: { x: along("1", "2", 0.8, 0).x + 2, y: along("1", "2", 0.8, 0).y } }];
    const p = through(doc([WALL, west], words), "1-2")!;
    expect(p.code).toBe("WF");
    expect(p.evidence.some((e) => e.includes("two words along one side"))).toBe(false);
  });

  it("leaves a line only one read drew, a side with one kind of word, and a neighbour's word at a shared corner", () => {
    const words = [WALL_WORD, { text: "WF", at: along("1", "4", 0.45) }, { text: "MW", at: along("1", "4", 0.85) }];
    expect(through(doc([WALL, line(["1", "4"], "WF", "single", 1)], words), "1-4")!.code).toBe("WF");
    expect(through(doc([WALL, line(["1", "4"], "WF")], [WALL_WORD, { text: "WF", at: along("1", "4", 0.45) }, { text: "WF", at: along("1", "4", 0.85) }]), "1-4")!.code).toBe("WF");
    // MW written along the east side, beside the south side's corner at 4: the east side's word, nearer it than the south side.
    const east = line(["4", "3"], "MW", "double");
    const nearCorner = { text: "MW", at: { x: ph("4").x + 8, y: ph("4").y - 40 } };
    expect(through(doc([WALL, east, line(["1", "4"], "WF")], [WALL_WORD, { text: "WF", at: along("1", "4", 0.45) }, nearCorner]), "1-4")!.code).toBe("WF");
  });

  it("is applied once: the side the plan draws is the wall, not the wall and the fence both", () => {
    const words = [WALL_WORD, { text: "WF", at: along("1", "4", 0.45) }, { text: "MW", at: along("1", "4", 0.85) }];
    const d = doc([WALL, line(["1", "4"], "WF")], words);
    const out = applySketch(d, interpretDocument(d, POINTS)!).document;
    const south = out.features.filter((f) => f.points.length === 2 && new Set(f.points).has(POINTS[0]!.id) && new Set(f.points).has(POINTS[3]!.id));
    expect(south.map((f) => f.code)).toEqual(["MW"]);
  });
});

describe("what the surveyor is told", () => {
  it("names the fence's word actually written, and accounts a code written beside a number as the mark the plan draws", () => {
    // The line read as WF, with LF (a live fence) written in its middle and MW near its end.
    const words = [WALL_WORD, { text: "LF", at: along("1", "4", 0.45) }, { text: "MW", at: along("1", "4", 0.85) }];
    const p = through(doc([WALL, line(["1", "4"], "WF")], words), "1-4")!;
    expect(p.evidence).toContain("MW is written along it as well as LF, at another place: two words along one side. It's drawn as the wall, MW. Check which it is on the sketch.");
    // EP5 beside 5, with no symbol read there: the plan draws EP at 5, and the account says so.
    const d = doc([WALL], [WALL_WORD, { text: "EP5", at: { x: ph("5").x - 12, y: ph("5").y - 4 }, kind: "note" }]);
    const applied = applySketch(d, interpretDocument(d, POINTS)!).document;
    expect((applied.symbols ?? []).map((s) => s.code)).toEqual(["EP"]);
    const said = accountForSketch(applied, POINTS, null).find((a) => a.text === "EP5");
    expect(said?.as).toBe("the EP at point 5");
  });
});

describe("a mark's code written beside a number", () => {
  const POST: SketchSymbol = { id: "s1", file: "s.jpg", kind: "post", label: "", at: "5" };
  const symbolAt = (d: SurveyDocument, l: string, points = POINTS) => proposals(d, points).find((p): p is SymbolProposal => p.kind === "symbol" && p.point.pointId === l);
  const beside = (l: string, dx = -20, dy = -4) => ({ x: ph(l).x + dx, y: ph(l).y + dy });

  it("names a post whose own label names no code, and waits for a look", () => {
    const p = symbolAt(doc([WALL], [WALL_WORD, { text: "EP", at: beside("5"), kind: "note" }], [POST]), "5")!;
    expect(p.code).toBe("EP");
    expect(p.level).toBe("check");
    expect(p.evidence).toContain("EP is written beside 5 on the sketch: drawn as electric post (EP).");
    // Written with its number as one note ("EP5"): the same.
    expect(symbolAt(doc([WALL], [WALL_WORD, { text: "EP5", at: beside("5", -12), kind: "note" }], [POST]), "5")!.code).toBe("EP");
  });

  it("draws the mark when no symbol was read at the number at all", () => {
    const p = symbolAt(doc([WALL], [WALL_WORD, { text: "EP", at: beside("5"), kind: "note" }]), "5")!;
    expect(p.code).toBe("EP");
    expect(p.level).toBe("check");
    expect(p.evidence[0]).toBe("EP is written beside 5 on s.jpg: drawn as electric post (EP) at the point.");
  });

  it("takes nothing written nearer another number, farther than 60, with another number, two different codes, or a line's code", () => {
    // Between 5 and 6, nearer 6: not 5's.
    const between = { x: (ph("5").x + ph("6").x) / 2, y: ph("6").y + 40 };
    expect(symbolAt(doc([WALL], [WALL_WORD, { text: "EP", at: between, kind: "note" }]), "5")).toBeUndefined();
    expect(symbolAt(doc([WALL], [WALL_WORD, { text: "EP", at: beside("5", -70, 0), kind: "note" }]), "5")).toBeUndefined();
    expect(symbolAt(doc([WALL], [WALL_WORD, { text: "EP6", at: beside("5"), kind: "note" }]), "5")).toBeUndefined();
    expect(symbolAt(doc([WALL], [WALL_WORD, { text: "EP", at: beside("5"), kind: "note" }, { text: "CP", at: beside("5", 20, 4), kind: "note" }]), "5")).toBeUndefined();
    expect(symbolAt(doc([WALL], [WALL_WORD, { text: "MW", at: beside("5"), kind: "note" }]), "5")).toBeUndefined();
  });

  it("adds nothing, and asks nothing, for a post with no code drawn where another symbol's label names the point's code", () => {
    const named: SketchSymbol = { id: "s2", file: "s.jpg", kind: "other", label: "EP", at: "5" };
    for (const symbols of [[POST, named], [named, POST]]) {
      const i = interpretDocument(doc([WALL], [WALL_WORD], symbols), POINTS)!;
      expect(i.proposals.filter((p) => p.kind === "symbol").map((p) => (p.kind === "symbol" ? `${p.code}@${p.point.pointId}` : ""))).toEqual(["EP@5"]);
      expect(i.questions.some((q) => q.text.includes("more than one"))).toBe(false);
    }
  });

  it("never draws over a point the survey already coded as a mark", () => {
    const coded = POINTS.map((p) => (p.pointId === "5" ? { ...p, code: "CP" } : p));
    expect(symbolAt(doc([WALL], [WALL_WORD, { text: "EP", at: beside("5"), kind: "note" }], [], coded), "5", coded)).toBeUndefined();
  });

  it("draws what's written beside the number over a post's own label naming another mark, and asks where that one is (stage 329)", () => {
    // Before stage 329 the post's own label was kept. On the second real job a read put the box labelled BS at 3, where EP is written.
    const labelled: SketchSymbol = { ...POST, label: "CP" };
    const d = doc([WALL], [WALL_WORD, { text: "EP", at: beside("5"), kind: "note" }], [labelled]);
    const p = symbolAt(d, "5")!;
    expect(p.code).toBe("EP");
    expect(p.level).toBe("check");
    const q = interpretDocument(d, POINTS)!.questions.find((x) => x.from.includes("s1"))!;
    expect(q.text).toBe('A post with "CP" written at it is drawn at point 5 on the sketch, but EP is written beside 5: it\'s drawn as an electric post (EP). Where the concrete post (CP) is isn\'t settled, so it isn\'t drawn.');
    // A label naming the same mark as the writing: drawn as that mark, nothing asked.
    const same = doc([WALL], [WALL_WORD, { text: "EP", at: beside("5"), kind: "note" }], [{ ...POST, label: "EP" }]);
    expect(symbolAt(same, "5")!.code).toBe("EP");
    expect(interpretDocument(same, POINTS)!.questions.some((x) => x.from.includes("s1"))).toBe(false);
  });
});
