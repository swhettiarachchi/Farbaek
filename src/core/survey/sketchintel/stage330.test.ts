/**
 * Stage 330 (ADR 0333): a practising surveyor's own sketch habit for a plain small box. He draws a concrete post as a small box with nothing
 * written at it, for his own convenience, where the standard is a dot with CP beside it: so it's his habit, said by him on a card, never a
 * default. SYNTHETIC: a 20 by 12 m lot, posts drawn at 5 and 6 off it, and EP written beside 7.
 */
import { describe, expect, it } from "vitest";
import { commonCodes, dsrCodes } from "../codes";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "../document";
import { exceptionsFor } from "../exceptions";
import type { Finding } from "../qc";
import type { SurveyPoint } from "../parcel";
import { withHabitPosts } from "./apply";
import { habitChoices, habitEntry, habitSaid, symbolEntry, type SketchHabit } from "./classify";
import type { SketchLine, SketchSymbol } from "./drawing";
import { interpretDocument, sketchQuestionFindings } from "./findings";
import type { SymbolProposal } from "./interpret";

const BOX: SketchHabit = { style: "box", code: "CP" };
const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [-8, 12], 7: [30, 6], 9: [20.1, 0.08], 10: [-8.1, 0.08] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const P = (l: string) => POINTS.find((p) => p.pointId === l)!;
const ph = (l: string) => ({ x: 200 + 20 * XY[l]![0], y: 700 - 20 * XY[l]![1] });
let k = 0;
const line = (points: string[], label: string): SketchLine => ({ id: `l${++k}`, file: "s.jpg", points, label, style: "double", closes: false, certain: false, reads: 3 });
const LOT = [line(["1", "2"], "MW"), line(["2", "3"], "MW"), line(["3", "4"], "MW"), line(["4", "1"], "MW")];
const post = (id: string, at: string, label = "", kind: SketchSymbol["kind"] = "post"): SketchSymbol => ({ id, file: "s.jpg", kind, label, at });
const doc = (symbols: SketchSymbol[], habits: SketchHabit[] = [], words: { text: string; at: { x: number; y: number } }[] = [], written: readonly SurveyPoint[] = POINTS): SurveyDocument => ({
  ...emptyDocument(),
  codes: commonCodes(),
  ...(habits.length ? { sketchHabits: habits } : {}),
  sketch: {
    model: "claude-opus-5-5",
    readAt: "2026-11-30T09:00:00Z",
    files: ["s.jpg"],
    readings: [
      ...written.map((p, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: p.pointId, from: "", to: "", near: "", photo: ph(p.pointId) })),
      ...words.map((w, i) => ({ id: `r${i + 40}`, file: "s.jpg", kind: "note" as const, text: w.text, from: "", to: "", near: "", photo: w.at })),
    ],
    unreadable: [],
    drawing: { lines: LOT, symbols, areas: [] },
  },
});
const symbolsOf = (d: SurveyDocument) => interpretDocument(d, POINTS)!.proposals.filter((p): p is SymbolProposal => p.kind === "symbol");

describe("the habit itself", () => {
  it("takes a mark that names a post, says itself as the surveyor would, and offers the list's posts", () => {
    expect(habitEntry(BOX, commonCodes())?.code).toBe("CP");
    expect(habitEntry({ style: "box", code: "MW" }, commonCodes())).toBeNull();
    expect(habitEntry({ style: "box", code: "BS" }, commonCodes())).toBeNull();
    expect(habitSaid("box", habitEntry(BOX, commonCodes())!)).toBe("a post's mark at a point, with nothing written at it, is a concrete post (CP)");
    expect(habitChoices("box", commonCodes(), []).map((c) => c.code)).toEqual(["CP", "EP", "TP"]);
    // The Survey Department's list names its own posts.
    expect(habitChoices("box", dsrCodes(), []).map((c) => c.code)).toEqual(["CoP", "WoP", "EP"]);
  });

  it("names a post drawn with nothing written at it, and nothing else", () => {
    expect(symbolEntry("post", "", commonCodes(), [BOX])).toMatchObject({ entry: { code: "CP" }, fromHabit: true });
    // Without it, the list has three posts and none is chosen.
    expect(symbolEntry("post", "", commonCodes())).toMatchObject({ entry: null });
    // Anything written at it is the sketch's own word; a box with a dot inside is a boundary stone.
    expect(symbolEntry("post", "EP", commonCodes(), [BOX]).entry?.code).toBe("EP");
    expect(symbolEntry("stone", "BS", commonCodes(), [BOX]).entry?.code).toBe("BS");
    // A box a read saw a dot in, with nothing written at it (stage 331): his habit names it, as a read that saw no dot would have; without
    // the habit, nothing does; with writing that names nothing, nothing does either.
    expect(symbolEntry("stone", "", commonCodes(), [BOX])).toMatchObject({ entry: { code: "CP" }, fromHabit: true });
    expect(symbolEntry("stone", "", commonCodes()).entry).toBeNull();
    expect(symbolEntry("stone", "5", commonCodes(), [BOX]).entry).toBeNull();
    expect(symbolEntry("stone", "post", commonCodes()).entry).toBeNull();
    expect(symbolEntry("stone", "boundary stone", commonCodes()).entry?.code).toBe("BS");
    expect(symbolEntry("other", "", commonCodes(), [BOX]).entry).toBeNull();
  });

  it("is kept in the plan beside the line habits", () => {
    const d = surveyDocumentSchema.parse({ ...emptyDocument(), sketchHabits: [{ style: "double", code: "MW" }, { style: "crossed", code: "WF" }, { style: "hatched", code: "P" }, BOX] });
    expect(d.sketchHabits?.map((h) => h.style)).toEqual(["double", "crossed", "hatched", "box"]);
  });
});

describe("on the plan", () => {
  it("asks about a plain post, and its card offers the habit", () => {
    const d = doc([post("s1", "5"), post("s2", "6")]);
    expect(symbolsOf(d)).toEqual([]);
    const i = interpretDocument(d, POINTS)!;
    const q = i.questions.filter((x) => x.habit === "box");
    expect(q.map((x) => x.text)).toEqual([
      "A post is drawn at point 5, and the code list has more than one: CP (concrete post), EP (electric post) and TP (telephone post).",
      "A post is drawn at point 6, and the code list has more than one: CP (concrete post), EP (electric post) and TP (telephone post).",
    ]);
    const findings: Finding[] = sketchQuestionFindings(i, d);
    expect(findings.filter((f) => f.habit?.style === "box")).toHaveLength(2);
    const cards = exceptionsFor(d, POINTS, findings);
    const offered = [...cards.fix, ...cards.confirm, ...cards.note].filter((e) => e.habit?.style === "box");
    expect(offered).toHaveLength(2);
    expect(offered[0]!.habit!.choices).toEqual([
      { code: "CP", thing: "a concrete post" },
      { code: "EP", thing: "an electric post" },
      { code: "TP", thing: "a telephone post" },
    ]);
  });

  it("draws each plain post as the surveyor's habit names it, said as his, and asks nothing", () => {
    const d = doc([post("s1", "5"), post("s2", "6")], [BOX]);
    const ps = symbolsOf(d);
    expect(ps.map((p) => `${p.code}@${p.point.pointId}`)).toEqual(["CP@5", "CP@6"]);
    expect(ps[0]!.level).toBe("strong");
    expect(ps[0]!.evidence).toContain("Nothing is written at it: a post's mark at a point, with nothing written at it, is a concrete post (CP) on your sketches, as you said.");
    expect(interpretDocument(d, POINTS)!.questions.some((q) => q.habit)).toBe(false);
  });

  it("draws what's written beside a post's number over the habit: the sketch's own writing", () => {
    const d = doc([post("s1", "7")], [BOX], [{ text: "EP", at: { x: ph("7").x - 20, y: ph("7").y - 4 } }]);
    expect(symbolsOf(d).map((p) => `${p.code}@${p.point.pointId}`)).toEqual(["EP@7"]);
  });

  it("adds nothing where a boundary stone written BS is drawn at the same point", () => {
    const d = doc([post("s1", "5"), post("s2", "5", "BS", "stone")], [BOX]);
    expect(symbolsOf(d).map((p) => `${p.code}@${p.point.pointId}`)).toEqual(["BS@5"]);
  });

  it("draws the post where another read saw a dot in its box with nothing written (stage 331): the reads disagree on the dot", () => {
    const d = doc([post("s1", "5"), post("s2", "5", "", "stone")], [BOX]);
    expect(symbolsOf(d).map((p) => `${p.code}@${p.point.pointId}`)).toEqual(["CP@5"]);
  });
});

describe("saying the habit", () => {
  it("puts the posts it names on the plan, waiting for the surveyor, and nothing else", () => {
    const before = doc([post("s1", "5"), post("s2", "6"), post("s3", "7", "EP")]);
    const said = { ...before, sketchHabits: [BOX] };
    const r = withHabitPosts(said, interpretDocument(said, POINTS)!, "CP");
    expect(r.added).toBe(2);
    expect((r.document.symbols ?? []).map((s) => `${s.code}@${POINTS.find((p) => p.id === s.point)!.pointId}`)).toEqual(["CP@5", "CP@6"]);
    for (const s of r.document.symbols ?? []) expect(r.document.provenance[`symbol:${s.id}`]).toEqual({ source: "ai_photo", reviewed: false });
    // No lot or line is added by it.
    expect(r.document.lots).toEqual(said.lots);
    expect(r.document.features).toEqual(said.features);
  });

  it("never puts a post where the plan already gives the point a symbol", () => {
    const base = doc([post("s1", "5"), post("s2", "6")], [BOX]);
    const given = { ...base, symbols: [{ id: "x1", code: "EP", point: P("5").id }] };
    const r = withHabitPosts(given, interpretDocument(given, POINTS)!, "CP");
    expect((r.document.symbols ?? []).map((s) => `${s.code}@${POINTS.find((p) => p.id === s.point)!.pointId}`)).toEqual(["EP@5", "CP@6"]);
  });
});

describe("what a fresh review found", () => {
  it("holds the habit back one shot from a mark the sketch names otherwise, and asks why", () => {
    // A boundary stone at 4 (a read saw the dot), and a plain post at 9, 0.13 m away (another read missed it).
    const stone = doc([post("s1", "4", "BS", "stone"), post("s2", "9")], [BOX]);
    expect(symbolsOf(stone).map((p) => `${p.code}@${p.point.pointId}`)).toEqual(["BS@4"]);
    const q = interpretDocument(stone, POINTS)!.questions.find((x) => x.from.includes("s2"))!;
    expect(q.evidence).toContain("Your sketch habit for a post with nothing written at it isn't used here: the sketch names a mark at 4, 0.13 m away, which may be this one.");
    // EP written clearly beside 4, and the plain box tied to 9 by a read (9's own number written elsewhere on the photo, not read here).
    const ep = doc([post("s1", "9")], [BOX], [{ text: "EP", at: { x: ph("4").x - 20, y: ph("4").y - 4 } }], POINTS.filter((p) => p.pointId !== "9"));
    expect(symbolsOf(ep).map((p) => `${p.code}@${p.point.pointId}`)).toEqual(["EP@4"]);
  });

  it("holds the habit back where different codes are written beside the number", () => {
    const d = doc([post("s1", "7")], [BOX], [
      { text: "EP", at: { x: ph("7").x - 20, y: ph("7").y - 4 } },
      { text: "TP", at: { x: ph("7").x + 22, y: ph("7").y + 4 } },
    ]);
    expect(symbolsOf(d)).toEqual([]);
    expect(interpretDocument(d, POINTS)!.questions.find((x) => x.from.includes("s1"))!.evidence).toContain("Your sketch habit for a post with nothing written at it isn't used here: different codes are written beside 7.");
  });

  it("takes the posts it drew off the plan when it's forgotten or said as another, never one the surveyor confirmed", async () => {
    const { withoutHabitPosts } = await import("./apply");
    const said = { ...doc([post("s1", "5"), post("s2", "6")]), sketchHabits: [BOX] };
    const drawn = withHabitPosts(said, interpretDocument(said, POINTS)!, "CP").document;
    const first = drawn.symbols![0]!;
    // He confirmed the first.
    const confirmed = { ...drawn, provenance: { ...drawn.provenance, [`symbol:${first.id}`]: { source: "ai_photo" as const, reviewed: true } } };
    const r = withoutHabitPosts(confirmed, interpretDocument(confirmed, POINTS)!, "CP");
    expect(r.removed).toBe(1);
    expect((r.document.symbols ?? []).map((s) => s.id)).toEqual([first.id]);
    // Said as EP instead: the unconfirmed CP comes off and EP goes on in its place.
    const asEp = { ...r.document, sketchHabits: [{ style: "box" as const, code: "EP" }] };
    const swapped = withHabitPosts(asEp, interpretDocument(asEp, POINTS)!, "EP").document;
    expect((swapped.symbols ?? []).map((s) => `${s.code}@${POINTS.find((p) => p.id === s.point)!.pointId}`)).toEqual(["CP@5", "EP@6"]);
  });

  it("offers every post on a list with four of them", () => {
    const d = { ...doc([post("s1", "5")]), codes: dsrCodes() };
    const cards = exceptionsFor(d, POINTS, sketchQuestionFindings(interpretDocument(d, POINTS)!, d));
    expect([...cards.fix, ...cards.confirm, ...cards.note].find((e) => e.habit)?.habit?.choices.map((c) => c.code)).toEqual(["CoP", "WoP", "EP", "TP"]);
  });
});

describe("one post drawn at two shots of it", () => {
  it("is drawn once, at the lot's corner, and said", () => {
    // 9 is 0.13 m from the lot's corner 4: one box, tied to either shot by two reads.
    const ps = symbolsOf(doc([post("s1", "4"), post("s2", "9")], [BOX]));
    expect(ps.map((p) => `${p.code}@${p.point.pointId}`)).toEqual(["CP@4"]);
    expect(ps[0]!.from).toEqual(["s1", "s2"]);
    expect(ps[0]!.evidence).toContain("Also drawn at 9, 0.13 m away: one mark on the sketch, read at each shot of it. Drawn once, at the lot's corner 4.");
    expect(ps[0]!.level).toBe("check");
  });

  it("stays as read where neither shot is the lot's corner, or the marks differ", () => {
    expect(symbolsOf(doc([post("s1", "5"), post("s2", "10")], [BOX])).map((p) => `${p.code}@${p.point.pointId}`)).toEqual(["CP@5", "CP@10"]);
    // Two marks the sketch names differently, one shot apart: both stay as written.
    expect(symbolsOf(doc([post("s1", "4", "EP"), post("s2", "9", "CP")])).map((p) => `${p.code}@${p.point.pointId}`)).toEqual(["EP@4", "CP@9"]);
  });
});

describe("a small box with a dot inside and nothing written at it (stage 331)", () => {
  it("takes the code written beside its number, as a plain post does", () => {
    const d = doc([post("s1", "7", "", "stone")], [], [{ text: "EP", at: { x: ph("7").x - 20, y: ph("7").y - 4 } }]);
    expect(symbolsOf(d).map((p) => `${p.code}@${p.point.pointId}`)).toEqual(["EP@7"]);
  });

  it("is asked about alone, with the card offering his habit for a plain box", () => {
    const d = doc([post("s1", "5", "", "stone")]);
    expect(symbolsOf(d)).toEqual([]);
    const q = interpretDocument(d, POINTS)!.questions.find((x) => x.from.includes("s1"))!;
    expect(q.text).toBe("A small box with a dot inside, as field notes draw a boundary stone, is drawn at point 5 on the sketch, with nothing written at it.");
    expect(q.evidence[0]).toBe("A read of a photo can't always see a dot in a small box, so it isn't drawn as a boundary stone. If it is one, write BS at it on the sketch and read it again.");
    expect(q.habit).toBe("box");
  });

  it("is drawn by his habit once he's said it, waiting for a look, and said so", () => {
    const ps = symbolsOf(doc([post("s1", "5", "", "stone")], [BOX]));
    expect(ps.map((p) => `${p.code}@${p.point.pointId}`)).toEqual(["CP@5"]);
    expect(ps[0]!.level).toBe("check");
    expect(ps[0]!.evidence).toContain("A read saw a dot in this box, but nothing is written at it, and a read can't always see a dot: a post's mark at a point, with nothing written at it, is a concrete post (CP) on your sketches, as you said.");
  });
});

describe("what a fresh review of stage 331 found", () => {
  it("never draws one box twice: a plain post and a box with a dot at one point, with EP beside its number", () => {
    const d = doc([post("s1", "7"), post("s2", "7", "", "stone")], [], [{ text: "EP", at: { x: ph("7").x - 20, y: ph("7").y - 4 } }]);
    expect(symbolsOf(d).map((p) => `${p.code}@${p.point.pointId}`)).toEqual(["EP@7"]);
  });

  it("lets a post one shot away decide a box another read saw a dot in", () => {
    // A stone read at corner 4, a plain post at 9, 0.13 m away: one box.
    const d = doc([post("s1", "4", "", "stone"), post("s2", "9")], [BOX]);
    expect(symbolsOf(d).map((p) => `${p.code}@${p.point.pointId}`)).toEqual(["CP@9"]);
    expect(interpretDocument(d, POINTS)!.questions.some((q) => q.from.includes("s1"))).toBe(false);
  });

  it("names the list's own boundary stone, and says when the list has none", () => {
    const dsr = { ...doc([post("s1", "5", "", "stone")]), codes: dsrCodes() };
    expect(interpretDocument(dsr, POINTS)!.questions.find((q) => q.from.includes("s1"))?.text).toBe("A small box with a dot inside, as field notes draw a boundary stone, is drawn at point 5 on the sketch, but the code list has no boundary stone to draw it with.");
  });

  it("lets the survey's own code stand, and asks only where it isn't a boundary stone", () => {
    const coded = (code: string) => POINTS.map((p) => (p.pointId === "5" ? { ...p, code } : p));
    const d = doc([post("s1", "5", "", "stone")]);
    expect(interpretDocument(d, coded("BS"))!.questions.some((q) => q.from.includes("s1"))).toBe(false);
    expect(interpretDocument(d, coded("CP"))!.questions.find((q) => q.from.includes("s1"))?.text).toBe("Point 5 is coded CP (concrete post) in the survey, and the sketch draws a small box with a dot inside there.");
  });

  it("says when different codes are written beside its number, and when what's written names nothing", () => {
    const d = doc([post("s1", "7", "", "stone")], [], [
      { text: "EP", at: { x: ph("7").x - 20, y: ph("7").y - 4 } },
      { text: "TP", at: { x: ph("7").x + 22, y: ph("7").y + 4 } },
    ]);
    expect(interpretDocument(d, POINTS)!.questions.find((q) => q.from.includes("s1"))?.evidence).toContain("Different marks are written beside 7: EP and TP.");
    const odd = doc([post("s1", "5", "post", "stone")]);
    expect(symbolsOf(odd)).toEqual([]);
    expect(interpretDocument(odd, POINTS)!.questions.find((q) => q.from.includes("s1"))?.text).toBe('A small box with a dot inside, as field notes draw a boundary stone, is drawn at point 5 on the sketch, with "post" written at it, which names no mark.');
  });
});

describe("the reads' merge (stage 331)", () => {
  it("keeps the symbol with writing at it whichever read comes first, so BS is never lost to the reads' order", async () => {
    const { mergeSketchReads } = await import("../autosurvey/sketch-merge");
    const read = (label: string) => ({ readings: [], unreadable: [], lines: [], symbols: [{ image: 0, kind: "stone", label, at: "2" }], areas: [] });
    for (const order of [[read(""), read("BS")], [read("BS"), read("")]]) {
      const m = mergeSketchReads(order[0]!, order[1]!);
      expect((m.symbols ?? []).map((s) => `${s.kind}:${s.label}@${s.at}`)).toEqual(["stone:BS@2"]);
    }
  });
});
