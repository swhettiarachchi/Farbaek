/**
 * Stage 329 (ADR 0332): a practising surveyor's answers. His lines are drawn solid; BS is a boundary stone; his iron stake is the
 * Department's iron rod; and a code may be written on a sketch in Sinhala, as the Survey Department prints it beside the English one.
 * SYNTHETIC: a 20 by 12 m lot on a photo drawn north up at 20 units a metre.
 */
import { describe, expect, it } from "vitest";
import { commonCodes, lookupCode } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { SINHALA_CODES, sinhalaCode, sinhalaEntry } from "../sinhala-codes";
import { classifyArea, classifyLine, symbolEntry } from "./classify";
import type { SketchLine, SketchSymbol } from "./drawing";
import { interpretDocument } from "./findings";
import type { LineProposal, SymbolProposal } from "./interpret";

describe("his line styles", () => {
  it("draws every line of his legends solid, as he does, and the net fence from other surveyors' plans still dashed", () => {
    for (const code of ["U", "B", "BFDn", "WLF", "LF", "MDn", "EDn", "WF", "MW", "RW"]) expect(lookupCode(commonCodes(), code)?.line, code).toBe("solid");
    expect(lookupCode(commonCodes(), "NF")?.line).toBe("dashed");
  });

  it("has BS, a boundary stone, as a mark drawn as a dot alone and not in the Reference, and keeps IR his iron stake", () => {
    expect(lookupCode(commonCodes(), "BS")).toEqual({ code: "BS", meaning: "Boundary Stone", kind: "mark", line: "solid", legend: false, dot: true });
    // No other entry is a dot alone.
    expect(commonCodes().filter((c) => c.dot).map((c) => c.code)).toEqual(["BS"]);
    expect(lookupCode(commonCodes(), "IR")?.meaning).toBe("Iron Stake");
  });
});

describe("the Survey Department's Sinhala codes", () => {
  it("are matched whole, as written, and stand for the plan's code of the same meaning", () => {
    expect(sinhalaCode(" කවැ ")?.code).toBe("WF");
    expect(sinhalaCode("කවැට")).toBeNull();
    expect(sinhalaEntry("කවැ", commonCodes())?.entry?.code).toBe("WF");
    // The Department's earth drain is Dn; his list writes EDn for it.
    expect(sinhalaEntry("කා", commonCodes())?.entry?.code).toBe("EDn");
    expect(sinhalaEntry("ස්", commonCodes())?.entry?.code).toBe("P");
    // Never by letters alone: the Department's IR is an iron rail, his IR an iron stake; its temporary building isn't his toilet, T.
    expect(sinhalaEntry("යක", commonCodes())).toMatchObject({ official: { code: "IR", meaning: "Iron Rail" }, entry: null });
    expect(sinhalaEntry("තා", commonCodes())?.entry).toBeNull();
  });

  it("are each one code of the Department's, never two codes for one Sinhala form", () => {
    expect(new Set(SINHALA_CODES.map((c) => c.si)).size).toBe(SINHALA_CODES.length);
    expect(SINHALA_CODES.every((c) => c.si === c.si.normalize("NFC") && /^[\u0D80-\u0DFF]+$/.test(c.si))).toBe(true);
  });

  it("read on a sketch as what they are: a fence along a line, a building's box, a post's mark", () => {
    const wf = classifyLine("කවැ", "single", commonCodes());
    expect(wf).toMatchObject({ kind: "fence", code: { code: "WF" }, fromWriting: true });
    expect(wf.why).toBe("කවැ is the Survey Department's Sinhala code for a wire fence, WF in the code list");
    expect(classifyArea("ස්", commonCodes())).toMatchObject({ kind: "building", code: { code: "P" } });
    expect(symbolEntry("post", "වික", commonCodes())).toMatchObject({ entry: { code: "EP" }, fromLabel: true });
  });

  it("say what one the list has no code for is, and never draw it as another", () => {
    const bw = classifyLine("මාතා", "single", commonCodes());
    expect(bw).toMatchObject({ kind: "wall", code: null, fromWriting: true });
    expect(bw.why).toBe('"මාතා" is the Survey Department\'s Sinhala code for a boundary wall (BW), which the code list doesn\'t have');
    expect(classifyArea("තා", commonCodes())).toMatchObject({ kind: "building", code: null });
    // A Sinhala word Farbaek already knows keeps its meaning: ඇළ is a drain.
    expect(classifyLine("ඇළ", "single", commonCodes()).kind).toBe("drain");
  });
});

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [2, 12] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const ph = (l: string) => ({ x: 200 + 20 * XY[l]![0], y: 700 - 20 * XY[l]![1] });
let k = 0;
const line = (points: string[], label: string, style: SketchLine["style"] = "single"): SketchLine => ({ id: `l${++k}`, file: "s.jpg", points, label, style, closes: false, certain: false, reads: 3 });
type Word = { text: string; at: { x: number; y: number } };
const doc = (lines: SketchLine[], words: Word[], symbols: SketchSymbol[] = [], points = POINTS.filter((p) => p.pointId !== "6")): SurveyDocument => ({
  ...emptyDocument(),
  codes: commonCodes(),
  sketch: {
    model: "claude-opus-5-5",
    readAt: "2026-11-30T09:00:00Z",
    files: ["s.jpg"],
    readings: [
      ...points.map((p, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: p.pointId, from: "", to: "", near: "", photo: ph(p.pointId) })),
      ...words.map((w, i) => ({ id: `r${i + 40}`, file: "s.jpg", kind: "note" as const, text: w.text, from: "", to: "", near: "", photo: w.at })),
    ],
    unreadable: [],
    drawing: { lines, symbols, areas: [] },
  },
});
const BASE = POINTS.filter((p) => p.pointId !== "6");
const LOT = [line(["1", "2"], "MW", "double"), line(["2", "3"], "MW", "double"), line(["3", "4"], "MW", "double"), line(["4", "1"], "MW", "double")];
const beside = (l: string) => ({ x: ph(l).x - 20, y: ph(l).y - 4 });

describe("on the plan", () => {
  it("draws a line with a Sinhala code as the plan's code, and a Sinhala mark written beside a number", () => {
    const d = doc([...LOT, line(["5", "1"], "කවැ")], [{ text: "වික", at: beside("5") }]);
    const ps = interpretDocument(d, BASE)!.proposals;
    const fence = ps.find((p): p is LineProposal => p.kind === "line" && p.label === "කවැ")!;
    expect(fence.code).toBe("WF");
    const mark = ps.find((p): p is SymbolProposal => p.kind === "symbol" && p.point.pointId === "5")!;
    expect(mark.code).toBe("EP");
  });

  it("never draws a code written between two numbers at the nearer, and asks where it is", () => {
    // 6 is 40 units from 2 on the photo; BS written 25 from 2 and 32 from 6.
    const d = doc(LOT, [{ text: "BS", at: { x: 215, y: 440 } }], [], POINTS);
    const i = interpretDocument(d, POINTS)!;
    expect(i.proposals.some((p) => p.kind === "symbol")).toBe(false);
    expect(i.questions.map((q) => q.text)).toContain("BS is written on the sketch near 2 and 6, but not clearly beside any one of them, so boundary stone (BS) isn't drawn.");
    // Twice as near 2 as any other number: 2's.
    const clear = interpretDocument(doc(LOT, [{ text: "BS", at: { x: 192, y: 452 } }], [], POINTS), POINTS)!;
    expect(clear.proposals.find((p): p is SymbolProposal => p.kind === "symbol")?.point.pointId).toBe("2");
  });

  it("draws the box labelled BS as a boundary stone at the point it's drawn at", () => {
    const d = doc(LOT, [], [{ id: "s1", file: "s.jpg", kind: "post", label: "BS", at: "2" }]);
    const mark = interpretDocument(d, BASE)!.proposals.find((p): p is SymbolProposal => p.kind === "symbol" && p.point.pointId === "2")!;
    expect(mark).toMatchObject({ code: "BS", meaning: "Boundary Stone" });
  });
});

describe("a mark the sketch gives a point, on the plan", () => {
  const sheetOf = async (symbols: { id: string; code: string; point: string }[]) => {
    const { surveyDocumentSchema } = await import("../document");
    const { buildPlan } = await import("../view");
    const { writeDxf } = await import("../export/dxf");
    const { computeLots } = await import("../lots");
    const d = surveyDocumentSchema.parse({ ...emptyDocument(), codes: commonCodes(), lots: [{ id: "lotA", label: "A", sup: "", points: ["1", "2", "3", "4"].map(pid), note: "" }], symbols });
    const items = buildPlan({ points: POINTS, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null }).sheet.pages[0]!.items;
    const dxf = writeDxf({ document: d, points: POINTS, lots: computeLots(POINTS, d.lots), crs: null, scale: 500, projectName: "Synthetic", status: "DRAFT" });
    return { items, dxf };
  };
  const pid = (l: string) => POINTS.find((p) => p.pointId === l)!.id;
  const dotAt = (items: Awaited<ReturnType<typeof sheetOf>>["items"], l: string) => items.some((i) => i.kind === "circle" && i.fill === "ink" && (i.entity === `mark:${pid(l)}` || i.entity === `pt:${pid(l)}`));

  it("is lettered at a lot's corner, listed in the Reference, and written in the DXF", async () => {
    const { items, dxf } = await sheetOf([{ id: "s1", code: "EP", point: pid("2") }]);
    expect(items.some((i) => i.kind === "text" && i.entity === `mark:${pid("2")}` && i.text === "EP")).toBe(true);
    expect(items.some((i) => i.kind === "text" && i.text === "Electric Post")).toBe(true);
    expect(dxf).toMatch(/\nEP\r?\n/);
  });

  it("draws any other mark as before, an open circle with its code beside it", async () => {
    // Whether other marks are dots too, as a concrete post is in the standard, is asked of the surveyor; nothing is changed by a guess.
    const { items } = await sheetOf([{ id: "s1", code: "CP", point: pid("5") }]);
    expect(dotAt(items, "5")).toBe(false);
    expect(items.some((i) => i.kind === "text" && i.entity === `mark:${pid("5")}` && i.text === "CP")).toBe(true);
  });

  it("draws a numbered boundary stone at a corner as a dot alone too, and writes it in the DXF as a filled donut", async () => {
    const { buildPlan } = await import("../view");
    const { writeDxf } = await import("../export/dxf");
    const { computeLots } = await import("../lots");
    const { surveyDocumentSchema } = await import("../document");
    const pts = POINTS.map((p) => (p.pointId === "2" ? { ...p, code: "BS1" } : p));
    const d = surveyDocumentSchema.parse({ ...emptyDocument(), codes: commonCodes(), lots: [{ id: "lotA", label: "A", sup: "", points: ["1", "2", "3", "4"].map(pid), note: "" }] });
    const items = buildPlan({ points: pts, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null }).sheet.pages[0]!.items;
    expect(dotAt(items, "2")).toBe(true);
    expect(items.some((i) => i.kind === "text" && /^BS/.test(i.text))).toBe(false);
    const dxf = writeDxf({ document: d, points: pts, lots: computeLots(pts, d.lots), crs: null, scale: 500, projectName: "Synthetic", status: "DRAFT" });
    expect(dxf).not.toMatch(/\nBS1?\r?\n/);
    // R12's donut: a closed polyline on the marks' layer, as wide as the dot's radius, of two half circles.
    expect(dxf).toMatch(/POLYLINE\r?\n\s*8\r?\nBOUNDARY_MARKS/);
    expect(dxf).toMatch(/\n\s*42\r?\n1\.000000000\r?\n/);
  });

  it("keeps a code's own look when it's changed off a mark: a dot alone is a mark's only", async () => {
    const { dotAlone } = await import("../sheet/draw");
    expect(dotAlone({ code: "BS", meaning: "Boundary Stone", kind: "mark", line: "solid", legend: false, dot: true })).toBe(true);
    expect(dotAlone({ code: "BS", meaning: "Boundary Stone", kind: "symbol", line: "solid", legend: false, dot: true })).toBe(false);
  });

  it("says a version changed when only a code's dot changed", async () => {
    const { compareDocuments } = await import("../compare");
    const before = {
      ...emptyDocument(),
      codes: commonCodes().map((c) => {
        const was = { ...c };
        delete was.dot;
        return was;
      }),
    };
    const after = { ...emptyDocument(), codes: commonCodes() };
    expect(compareDocuments(before, after, POINTS).map((c) => c.text)).toContain("BS changed.");
  });

  it("draws a boundary stone as a dot alone, at a corner or off the lot: no code beside it, nothing in the Reference", async () => {
    for (const l of ["2", "5"]) {
      const { items, dxf } = await sheetOf([{ id: "s1", code: "BS", point: pid(l) }]);
      expect(dotAt(items, l), l).toBe(true);
      expect(items.some((i) => i.kind === "text" && (i.text === "BS" || i.text === "Boundary Stone"))).toBe(false);
      expect(dxf).toMatch(/POLYLINE\r?\n\s*8\r?\nBOUNDARY_MARKS/);
      expect(dxf).not.toMatch(/\nBS\r?\n/);
    }
  });

  it("reads a small box with a dot inside as a boundary stone only with BS written at it; alone, it's asked (stage 331)", () => {
    expect(symbolEntry("stone", "BS", commonCodes())).toMatchObject({ entry: { code: "BS" }, fromLabel: true });
    const written = doc(LOT, [], [{ id: "s1", file: "s.jpg", kind: "stone", label: "BS", at: "2" }]);
    expect(interpretDocument(written, BASE)!.proposals.find((p): p is SymbolProposal => p.kind === "symbol")).toMatchObject({ code: "BS", point: { pointId: "2" } });
    // A read can't always see the dot: on the second real job it called the surveyor's plain boxes stones.
    expect(symbolEntry("stone", "", commonCodes())).toMatchObject({ entry: null });
    const alone = doc(LOT, [], [{ id: "s1", file: "s.jpg", kind: "stone", label: "", at: "2" }]);
    const i = interpretDocument(alone, BASE)!;
    expect(i.proposals.some((p) => p.kind === "symbol")).toBe(false);
    expect(i.questions.find((q) => q.from.includes("s1"))?.text).toBe("A small box with a dot inside, as field notes draw a boundary stone, is drawn at point 2 on the sketch, with nothing written at it.");
  });
});

describe("what a fresh review found", () => {
  const ALL = POINTS;
  const at6 = (words: Word[], symbols: SketchSymbol[] = [], points = ALL) => interpretDocument(doc(LOT, words, symbols, points), points)!;

  it("never draws a Sinhala building the list has no code for as the list's only building, and asks", async () => {
    const { interpretSketch } = await import("./interpret");
    const r = interpretSketch({ lines: LOT, symbols: [], areas: [{ id: "a1", file: "s.jpg", label: "තා", around: ["1", "2", "3", "4"] }] }, BASE, commonCodes());
    const b = r.proposals.find((p) => p.kind === "building")!;
    expect(b.kind === "building" && b.code).toBe("");
    expect(r.questions.some((q) => q.text.startsWith('"තා" is the Survey Department\'s Sinhala code for a temporary building (T)') && q.text.endsWith("the building is drawn without a code."))).toBe(true);
  });

  it("asks about a Sinhala line code the list lacks whose kind Farbaek doesn't draw, as for any unknown word", () => {
    expect(classifyLine("ජ", "single", commonCodes())).toMatchObject({ kind: "line", code: null, fromWriting: false });
  });

  it("counts only numbers within reach when asking whether a mark is clearly beside one", () => {
    // EP 41 from 2, and 6 is 64 away, out of reach: 2's.
    const i = at6([{ text: "EP", at: { x: 190, y: 420 } }]);
    expect(i.proposals.find((p): p is SymbolProposal => p.kind === "symbol")?.point.pointId).toBe("2");
    expect(i.questions.some((q) => q.text.includes("not clearly beside"))).toBe(false);
  });

  it("never says a symbol's name written between two numbers isn't drawn: a symbol is drawn where the sketch draws it", () => {
    const i = at6([{ text: "Well", at: { x: 215, y: 440 } }], [{ id: "s1", file: "s.jpg", kind: "well", label: "", at: "2" }]);
    expect(i.proposals.some((p) => p.kind === "symbol" && p.code === "Well")).toBe(true);
    expect(i.questions.some((q) => q.text.includes("not clearly beside"))).toBe(false);
  });

  it("asks nothing about a symbol's label at a point the survey coded as a mark: that code is kept, and said", () => {
    const coded = BASE.map((p) => (p.pointId === "5" ? { ...p, code: "CP" } : p));
    const d = doc(LOT, [{ text: "EP", at: beside("5") }], [{ id: "s1", file: "s.jpg", kind: "post", label: "BS", at: "5" }], coded);
    const qs = interpretDocument(d, coded)!.questions.filter((q) => q.from.includes("s1")).map((q) => q.text);
    expect(qs).toEqual(["Point 5 is coded CP (concrete post) in the survey, and the sketch draws a post there."]);
  });

  it("letters a corner with its own mark, numbered too, before one the sketch gives it, and else with the given mark", async () => {
    const { cornerCode } = await import("../sheet/draw");
    const d = { ...emptyDocument(), codes: commonCodes(), symbols: [{ id: "s1", code: "BS", point: BASE[1]!.id }] } as SurveyDocument;
    expect(cornerCode(d, { ...BASE[1]!, code: "St1" })).toBe("St1");
    expect(cornerCode(d, { ...BASE[1]!, code: "XX" })).toBe("BS");
    expect(cornerCode(d, BASE[1]!)).toBe("BS");
  });

  it("accounts for a Sinhala mark the plan draws as its English code", async () => {
    const { applySketch } = await import("./apply");
    const { accountForSketch } = await import("./account");
    const d = doc(LOT, [{ text: "වික", at: beside("5") }]);
    const applied = applySketch(d, interpretDocument(d, BASE)!).document;
    expect(accountForSketch(applied, BASE, null).find((a) => a.text === "වික")?.as).toBe("the EP at point 5");
  });
});

describe("the boundary stone's symbol, as a third review found", () => {
  it("is never the Survey Department's station on a sunk stone: on that list nothing names a boundary stone, so it's asked", async () => {
    const { dsrCodes } = await import("../codes");
    expect(symbolEntry("stone", "", dsrCodes()).entry).toBeNull();
    expect(symbolEntry("stone", "", dsrCodes()).candidates).toEqual([]);
  });

  it("takes the plain post where one read saw a dot in the box and another didn't (stage 331), and asks one question, not two", () => {
    const d = doc(LOT, [], [
      { id: "s1", file: "s.jpg", kind: "stone", label: "", at: "2" },
      { id: "s2", file: "s.jpg", kind: "post", label: "", at: "2" },
    ]);
    const i = interpretDocument(d, BASE)!;
    expect(i.proposals.some((p) => p.kind === "symbol")).toBe(false);
    expect(i.questions.some((q) => q.from.includes("s1"))).toBe(false);
    expect(i.questions.find((q) => q.from.includes("s2"))?.habit).toBe("box");
    // With BS written at the stone, the stone is what's drawn, and the plain post adds nothing.
    const written = doc(LOT, [], [
      { id: "s1", file: "s.jpg", kind: "stone", label: "BS", at: "2" },
      { id: "s2", file: "s.jpg", kind: "post", label: "", at: "2" },
    ]);
    const w = interpretDocument(written, BASE)!;
    expect(w.proposals.filter((p) => p.kind === "symbol").map((p) => (p.kind === "symbol" ? p.code : ""))).toEqual(["BS"]);
    expect(w.questions.some((q) => q.from.includes("s2"))).toBe(false);
  });
});

describe("one straight line drawn as two, as the owner saw on the road's far side", () => {
  const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null });
  const far = [at("10", -20, 30), at("9", -20.12, 18.3), at("7", -20, 13.3), at("12", -10, 18.3)];
  const pts = [...POINTS, ...far];
  const fid = (l: string) => pts.find((p) => p.pointId === l)!.id;
  const plan = async (second: string[]) => {
    const { surveyDocumentSchema } = await import("../document");
    const { buildPlan } = await import("../view");
    const { writeDxf } = await import("../export/dxf");
    const { computeLots } = await import("../lots");
    const d = surveyDocumentSchema.parse({
      ...emptyDocument(),
      codes: commonCodes(),
      features: [
        { id: "f1", layer: "FENCES", code: "WF", closed: false, points: ["10", "9"].map(fid), runsOn: "both" },
        { id: "f2", layer: "FENCES", code: "WF", closed: false, points: second.map(fid) },
      ],
    });
    const items = buildPlan({ points: pts, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null }).sheet.pages[0]!.items;
    const dxf = writeDxf({ document: d, points: pts, lots: computeLots(pts, d.lots), crs: null, scale: 500, projectName: "Synthetic", status: "DRAFT" });
    return { paths: items.filter((i) => i.kind === "path" && i.entity === "feature:f1").length, dxfLines: dxf.split(/\r?\n/).filter((l) => l.trim() === "POLYLINE").length };
  };

  it("draws no stub past an end where another line goes on nearly straight from it: that line is where it carries on", async () => {
    // 10 to 9, carrying on past both ends, and 9 to 7, 0.12 m off straight: the line, and the stub past 10 only.
    expect((await plan(["9", "7"])).paths).toBe(2);
  });

  it("keeps the stub where the next line turns away from the end", async () => {
    // 9 to 12 leaves at a right angle: the line, and a stub past each end.
    expect((await plan(["9", "12"])).paths).toBe(3);
  });

  it("writes the DXF the same way: one stub fewer where the line goes on straight", async () => {
    const straight = await plan(["9", "7"]);
    const turned = await plan(["9", "12"]);
    expect(turned.dxfLines - straight.dxfLines).toBe(1);
  });
});
