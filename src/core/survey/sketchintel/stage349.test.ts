/**
 * Stage 349 (ADR 0351): the check reads each line's code the right way up. SYNTHETIC throughout: the stage 340 test's 20 by 12 m lot for
 * where the check looks, a photo drawn here with a line at a known slant for the strips, and the stage 302 test's lot for the rule. No
 * model is called; OpenAI is a labelled fake that never reaches the network.
 */
import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { commonCodes } from "../codes";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { applySketch } from "./apply";
import { sketchCheckSchema, type SketchCheck } from "./check-record";
import { withCheckedWords, wordsToSettle } from "./check-words";
import { closeUpPlaces, turnToRunAcross } from "./close-ups";
import type { SketchLine } from "./drawing";
import { interpretDocument } from "./findings";
import { acceptCheck, checkItems, sketchCheckFindings } from "./verify";

vi.mock("server-only", () => ({}));
const { cutCloseUps, CLOSE_UP, STRIP_SHARE } = await import("../../../server/survey/close-ups");
const { sketchCheckMessage, SKETCH_CHECK_PROMPT } = await import("../../../server/ai/sketch-checker");
const { createOpenAiSketchChecker } = await import("../../../server/ai/openai-sketch-checker");

describe("the turn that makes a line run across", () => {
  it("is 0 for a level line, 90 for an upright one and -45 for one sloping down to the right, whichever way it's drawn", () => {
    expect(turnToRunAcross([0, 0], [10, 0])).toBe(0);
    expect(turnToRunAcross([10, 0], [0, 0])).toBe(0);
    expect(turnToRunAcross([0, 0], [0, 10])).toBe(90);
    expect(turnToRunAcross([0, 10], [0, 0])).toBe(90);
    expect(turnToRunAcross([0, 0], [10, 10])).toBe(-45);
    expect(turnToRunAcross([10, 10], [0, 0])).toBe(-45);
    expect(turnToRunAcross([0, 0], [10, -10])).toBe(45);
  });
});

// The stage 340 lot: a wall MW along 2 to 3 with its word written above it, a fence WF along 1 to 2, and a post at 8.
const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [-8, 12], 7: [-8, 24], 8: [10, -6] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const id = (l: string) => POINTS.find((p) => p.pointId === l)!.id;
const ph = (l: string) => ({ x: 200 + 20 * XY[l]![0], y: 700 - 20 * XY[l]![1] });
const LOT: SurveyDocument = {
  ...emptyDocument(),
  codes: commonCodes(),
  lots: [{ id: "L1", label: "", sup: "", note: "", points: ["1", "2", "3", "4"].map(id) }],
  features: [
    { id: "wall", layer: "WALLS", code: "MW", closed: false, points: [id("2"), id("3")] },
    { id: "fence", layer: "FENCES", code: "WF", closed: false, points: [id("1"), id("2")] },
  ],
  symbols: [{ id: "s1", point: id("8"), code: "CP" }],
  sketch: {
    model: "claude-opus-5-5",
    readAt: "2026-12-01T09:00:00Z",
    files: ["s.jpg"],
    readings: [
      ...["1", "2", "3", "4", "5", "6", "7", "8"].map((l, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: l, from: "", to: "", near: "", photo: ph(l) })),
      { id: "r9", file: "s.jpg", kind: "feature" as const, text: "MW", from: "", to: "", near: "", photo: { x: 300, y: 430 } },
    ],
    unreadable: [],
  },
} as SurveyDocument;

describe("where the check reads the writing along a line", () => {
  it("carries the line's key and the turn that makes its leg run across", () => {
    const places = closeUpPlaces(LOT, POINTS, ["s.jpg"]);
    expect(places[0]).toMatchObject({ what: "the writing along the line through 2, 3", key: "feature:wall", turn: 0 });
    expect(places[1]).toMatchObject({ what: "the writing along the line through 1, 2", key: "feature:fence", turn: 90 });
    expect(places[0]!.mark).toBeUndefined();
    expect(places.slice(2).every((p) => p.mark === true && p.turn === undefined)).toBe(true);
  });

  it("keeps its turn when a corner shares the crop, and says the corner is there too", () => {
    const near = { ...LOT, sketch: { ...LOT.sketch!, readings: [...LOT.sketch!.readings, { id: "r10", file: "s.jpg", kind: "feature" as const, text: "WF", from: "", to: "", near: "", photo: { x: 190, y: 485 } }] } } as SurveyDocument;
    const at2 = closeUpPlaces(near, POINTS, ["s.jpg"]).find((p) => p.what.includes("point 2"))!;
    expect(at2).toMatchObject({ key: "feature:fence", turn: 90, mark: true });
  });

  it("turns no writing for a line that isn't its own: a word at a corner as near both lines, or a neighbour's nearer word, is looked at square", () => {
    const tie = { ...LOT, sketch: { ...LOT.sketch!, readings: [...LOT.sketch!.readings, { id: "r10", file: "s.jpg", kind: "feature" as const, text: "WF", from: "", to: "", near: "", photo: { x: 210, y: 470 } }] } } as SurveyDocument;
    const at2 = closeUpPlaces(tie, POINTS, ["s.jpg"]).find((p) => p.what.includes("point 2"))!;
    expect(at2.key).toBeUndefined();
    expect(at2.turn).toBeUndefined();
    // The fence's only writing nearby is the wall's MW, beside the corner: the fence gets no strips of it.
    const wallsWord = { ...LOT, sketch: { ...LOT.sketch!, readings: [...LOT.sketch!.readings.filter((r) => r.kind === "point"), { id: "r9", file: "s.jpg", kind: "feature" as const, text: "MW", from: "", to: "", near: "", photo: { x: 240, y: 445 } }] } } as SurveyDocument;
    const places = closeUpPlaces(wallsWord, POINTS, ["s.jpg"]);
    expect(places.filter((p) => p.key === "feature:fence")).toEqual([]);
  });

  it("turns none of a line's writing when one of its places can't be sent, so one writing never speaks for a side written twice", () => {
    // The wall written at two places, and nine more fences each written once: the limit cuts the wall's second place.
    const extra = Array.from({ length: 9 }, (_, i) => ({ id: `f${i}`, layer: "FENCES" as const, code: "WF", closed: false, points: [id("5"), id("6")] }));
    const many = {
      ...LOT,
      features: [...extra, ...LOT.features],
      sketch: { ...LOT.sketch!, readings: [...LOT.sketch!.readings, { id: "r10", file: "s.jpg", kind: "feature" as const, text: "WF", from: "", to: "", near: "", photo: { x: 520, y: 430 } }] },
    } as SurveyDocument;
    const places = closeUpPlaces(many, POINTS, ["s.jpg"]);
    expect(places.some((p) => p.what === "the writing along the line through 2, 3")).toBe(true);
    expect(places.filter((p) => p.key === "feature:wall")).toEqual([]);
  });
});

/** A photo of paper with one dark pen line through (cx, cy) at `deg` degrees (y down), drawn here. */
async function photoWithLine(deg: number, cx = 480, cy = 640) {
  const r = (deg * Math.PI) / 180;
  const [dx, dy] = [Math.cos(r) * 400, Math.sin(r) * 400];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="1280"><rect width="100%" height="100%" fill="#f4f1ea"/><line x1="${cx - dx}" y1="${cy - dy}" x2="${cx + dx}" y2="${cy + dy}" stroke="#202020" stroke-width="6"/></svg>`;
  return { name: "s.jpg", mediaType: "image/jpeg" as const, data: await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer() };
}
/** Share of a strip's columns with a dark pixel in its middle band, and in its top and bottom quarters. */
async function across(data: Buffer): Promise<{ middle: number; edges: number; width: number; height: number }> {
  const { data: px, info } = await sharp(data).greyscale().raw().toBuffer({ resolveWithObject: true });
  const dark = (x: number, y: number) => px[y * info.width + x]! < 110;
  let middle = 0;
  let edges = 0;
  for (let x = 0; x < info.width; x++) {
    let m = false;
    let e = false;
    for (let y = 0; y < info.height; y++) {
      if (!dark(x, y)) continue;
      if (Math.abs(y - info.height / 2) <= info.height * 0.1) m = true;
      if (y < info.height / 4 || y > (info.height * 3) / 4) e = true;
    }
    middle += Number(m);
    edges += Number(e);
  }
  return { middle: middle / info.width, edges: edges / info.width, width: info.width, height: info.height };
}

describe("the strips the check gets", () => {
  for (const deg of [90, 35, -60]) {
    it(`turn a line drawn at ${deg} degrees to run across, both ways up`, async () => {
      const photo = await photoWithLine(deg);
      const seen = 0.988; // a 960 by 1280 photo is seen a little under its pixels
      const turn = turnToRunAcross([0, 0], [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]);
      const cut = await cutCloseUps([photo], [{ image: 0, x: Math.round(480 * seen), y: Math.round(640 * seen), what: "the writing along the line through 1, 2", key: "feature:f", turn }]);
      expect(cut.map((c) => [c.turned, c.key, c.what])).toEqual([
        ["along", "feature:f", "the writing along the line through 1, 2, turned so its line runs across"],
        ["other", "feature:f", "the writing along the line through 1, 2, the same turned the other way up"],
      ]);
      const side = Math.round(960 * CLOSE_UP.share);
      for (const c of cut) {
        const a = await across(c.image.data);
        expect(a.width).toBe(side * CLOSE_UP.zoom);
        expect(Math.abs(a.height - Math.round(side * STRIP_SHARE) * CLOSE_UP.zoom)).toBeLessThanOrEqual(3);
        // The line runs the whole way across the middle, and nowhere near the top or the bottom.
        expect(a.middle).toBeGreaterThan(0.95);
        expect(a.edges).toBeLessThan(0.05);
      }
    });
  }

  it("keep the square too where a corner or a mark shares the place, and stay full of paper at the photo's edge", async () => {
    const photo = await photoWithLine(0, 480, 20);
    const cut = await cutCloseUps([photo], [{ image: 0, x: 474, y: 20, what: "the writing along the line through 1, 2; point 2", key: "feature:f", turn: 0, mark: true }]);
    expect(cut.map((c) => c.turned ?? "square")).toEqual(["square", "along", "other"]);
    expect(cut[1]!.what).toBe("the writing along the line through 1, 2, turned so its line runs across");
    // Beyond the top edge is white paper, not black.
    const { data: px, info } = await sharp(cut[1]!.image.data).greyscale().raw().toBuffer({ resolveWithObject: true });
    expect(px[2 * info.width + 2]!).toBeGreaterThan(200);
  });
});

describe("the check, asked which way up", () => {
  it("is told which item each strip is for and which way it's turned, by both companies' checks", async () => {
    const photo = await photoWithLine(90);
    const strips = await cutCloseUps([photo], [{ image: 0, x: 474, y: 632, what: "the writing along the line through 1, 2", key: "feature:fence", turn: 90 }]);
    const items = checkItems(LOT, POINTS);
    const fence = items.findIndex((it) => it.key === "feature:fence");
    const listed = JSON.parse(sketchCheckMessage([photo], items, [], strips)).closeUps;
    expect(listed.map((c: { closeUp: string; item?: number; turned?: string }) => [c.closeUp, c.item, c.turned])).toEqual([
      ["C1", fence, "along its line"],
      ["C2", fence, "the other way up"],
    ]);
    expect(SKETCH_CHECK_PROMPT).toContain("For every pair, in writings, give the close-up where it stands the right way up, by its name (C3)");
    expect(SKETCH_CHECK_PROMPT).toContain("A line written at two places may carry two different words: read each pair for itself.");
    expect(SKETCH_CHECK_PROMPT).toContain("read WF only where the F stands the right way up");
    const calls: RequestInit[] = [];
    const fetcher = (async (_url: string, init: RequestInit) => {
      calls.push(init);
      return new Response(JSON.stringify({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ items: [], missing: [], places: [] }) }] }], usage: {} }));
    }) as unknown as typeof fetch;
    await createOpenAiSketchChecker({ key: "test-key-not-real", fetcher }).check([photo], items, undefined, [], strips);
    const schema = JSON.parse(String(calls[0]!.body)).text.format.schema;
    expect(schema.required).toContain("writings");
    expect(schema.properties.writings.items.required).toEqual(["closeUp", "written"]);
  });

  it("keeps what it read the right way up at each place along a line, from strips of that line's own pairs only", () => {
    const items = checkItems(LOT, POINTS);
    const fence = items.findIndex((it) => it.key === "feature:fence");
    // C1 a corner's square; C2 and C3 one pair of the fence's writing; C4 and C5 its writing at a second place; C6 a wall's strip.
    const strips = [{ x: 1, y: 1 }, { key: "feature:fence", turned: "along", x: 200, y: 500 }, { key: "feature:fence", turned: "other", x: 200, y: 500 }, { key: "feature:fence", turned: "along", x: 200, y: 650 }, { key: "feature:fence", turned: "other", x: 200, y: 650 }, { key: "feature:wall", turned: "along", x: 400, y: 430 }];
    const answer = (writings: { closeUp: string; written: string }[]) => ({ items: [{ item: fence, verdict: "drawn" as const, note: "", written: "WF" }], missing: [], places: [], writings });
    const take = (w: { closeUp: string; written: string }[]) => acceptCheck(answer(w), items, ["s.jpg"], "m", new Date(), (s) => s, () => false, [], strips).items[0]!.uprights;
    expect(take([{ closeUp: "C2", written: "WF" }, { closeUp: "C5", written: "WF" }])).toEqual(["WF", "WF"]);
    // One place told, the other not: the second is empty.
    expect(take([{ closeUp: "C3", written: "WF" }])).toEqual(["WF", ""]);
    // A pair answered two ways says neither.
    expect(take([{ closeUp: "C2", written: "WF" }, { closeUp: "C3", written: "MW" }, { closeUp: "C4", written: "MW" }])).toEqual(["", "MW"]);
    expect(take([{ closeUp: "C2", written: "WF" }, { closeUp: "C3", written: "WF" }])).toEqual(["WF", ""]);
    // A corner's square, another line's strip, a name that isn't one: nothing kept.
    expect(take([{ closeUp: "C1", written: "WF" }, { closeUp: "C6", written: "WF" }, { closeUp: "C9", written: "WF" }, { closeUp: "the second", written: "WF" }])).toBeUndefined();
    expect(take([])).toBeUndefined();
    const kept = acceptCheck(answer([{ closeUp: "C2", written: "WF" }]), items, ["s.jpg"], "m", new Date(), (s) => s, () => false, [], strips);
    expect(sketchCheckSchema.safeParse(kept).success).toBe(true);
  });

  it("gets a line written at two places as two pairs", () => {
    const twice = { ...LOT, sketch: { ...LOT.sketch!, readings: [...LOT.sketch!.readings, { id: "r10", file: "s.jpg", kind: "feature" as const, text: "WF", from: "", to: "", near: "", photo: { x: 520, y: 430 } }] } } as SurveyDocument;
    const wall = closeUpPlaces(twice, POINTS, ["s.jpg"]).filter((p) => p.key === "feature:wall");
    expect(wall.map((p) => [p.x, p.y, p.turn])).toEqual([
      [300, 430, 0],
      [520, 430, 0],
    ]);
  });
});

// The stage 302 lot for the rule: 10 by 20 m, its top line 4 to 3 drawn double with MW.
const pt = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 500_000 + e, n: 600_000 + n, z: null, code: null });
const PTS = [pt("1", 0, 0), pt("2", 10, 0), pt("3", 10, 20), pt("4", 0, 20), pt("5", 12, 20), pt("6", 5, 10), pt("7", 2, 15)];
const line = (lid: string, points: string[], over: Partial<SketchLine> = {}): SketchLine => ({ id: lid, file: "s.jpg", points, label: "MW", style: "double", closes: false, certain: false, reads: 3, ...over });
const LINES = [line("l1", ["1", "2"]), line("l2", ["2", "3"], { reads: 1 }), line("l3", ["4", "3"]), line("l4", ["3", "5"]), line("l6", ["4", "1"])];
const photo = (e: number, n: number) => ({ x: Math.round(100 + 25 * e), y: Math.round(560 - 25 * n) });
const NUMBERS = PTS.map((p, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: p.pointId, from: "", to: "", near: "", photo: photo(p.e - 500_000, p.n - 600_000) }));
/** The top line's own writing, above its middle: read as `text`, with a doubt or without. */
const topWord = (text: string, certain: boolean) => ({ id: "r90", file: "s.jpg", kind: "feature" as const, text, from: "", to: "", near: "", photo: photo(5, 20.4), ...(certain ? {} : { certain: false as const, doubt: "turned writing; MW or WF" }) });

function readAndChecked(o: { word?: ReturnType<typeof topWord> | null; written?: string; uprights?: string[] | null; cross?: { written: string; uprights: string[] | null } } = {}): SurveyDocument {
  const readings = [...NUMBERS, ...(o.word === null ? [] : [o.word ?? topWord("MW", false)])];
  const base: SurveyDocument = { ...emptyDocument(), codes: commonCodes(), sketch: { model: "claude-sonnet-5-5", readAt: "2026-12-01T10:00:00Z", files: ["s.jpg"], readings, unreadable: [], drawing: { lines: LINES, symbols: [], areas: [] } } };
  const drawn = applySketch(base, interpretDocument(base, PTS)!).document;
  const items = checkItems(drawn, PTS);
  const isTop = (pts: string[]) => pts.join(",") === "4,3" || pts.join(",") === "3,4";
  const verdict = (written: string, uprights: string[] | null) => (it: (typeof items)[number]): SketchCheck["items"][number] => ({ key: it.key, points: it.points, verdict: "drawn", note: "", ...(isTop(it.points) ? { written, ...(uprights ? { uprights } : {}) } : {}) });
  const written = o.written ?? "WF";
  const check: SketchCheck = { model: "claude-sonnet-5-5", at: "2026-12-01T10:03:00Z", items: items.map(verdict(written, o.uprights === undefined ? [written] : o.uprights)), missing: [] };
  const cross: SketchCheck | undefined = o.cross ? { model: "gpt-6.1-terra", at: "2026-12-01T10:03:00Z", items: items.map(verdict(o.cross.written, o.cross.uprights)), missing: [] } : undefined;
  return { ...drawn, sketch: { ...drawn.sketch!, check, ...(cross ? { crossCheck: cross } : {}) } };
}
const top = (d: SurveyDocument) => d.features.find((f) => f.points.length === 2 && [f.points[0], f.points[1]].sort().join("|") === [PTS[2]!.id, PTS[3]!.id].sort().join("|"))!;
const lots = (d: SurveyDocument) => d.lots.map((l) => [...l.points].sort().join("|")).sort();
const at = new Date("2026-12-01T10:04:00Z");

describe("a word the reads weren't sure of, read by the check the right way up", () => {
  it("is drawn as the check read it, said on the line, and the lot is untouched", () => {
    const doc = readAndChecked();
    expect(top(doc)).toMatchObject({ code: "MW", layer: "WALLS" });
    const settled = withCheckedWords(doc, PTS, at);
    expect(settled.words).toEqual([{ lines: ["l3"], word: "WF", was: "MW", at: at.toISOString() }]);
    expect(top(settled.document)).toMatchObject({ code: "WF", layer: "FENCES" });
    expect(lots(settled.document)).toEqual(lots(doc));
    expect(settled.document.sketch?.checkedWords).toEqual(settled.words);
    // The line says why, waits for the surveyor, and is never among those confirmed together.
    const p = interpretDocument(settled.document, PTS)!.proposals.find((x) => x.kind === "line" && x.from.includes("l3"))!;
    expect(p.evidence).toContain("An independent check of the sketch read WF along it the right way up, on a close-up turned along the line, where the reads gave MW without being sure of it, so it's drawn as WF. Check it on the sketch.");
    expect(p.level).toBe("check");
    expect(settled.document.provenance[`feature:${top(settled.document).id}`]).toMatchObject({ source: "ai_photo" });
    expect(settled.document.provenance[`feature:${top(settled.document).id}`]?.reviewed).toBeFalsy();
    // The check now agrees with the plan: no doubt about its word.
    expect(sketchCheckFindings(settled.document, PTS).some((f) => f.code === "SKETCH_CHECK_WORD")).toBe(false);
    expect(surveyDocumentSchema.safeParse(settled.document).success).toBe(true);
  });

  it("also when its writing was read two ways, but never when no writing of its own was read at all", () => {
    const twoWays = { ...topWord("MW", true), certain: false as const, doubt: "read once as MW and once as WF" } as ReturnType<typeof topWord>;
    expect(withCheckedWords(readAndChecked({ word: twoWays }), PTS, at).words.map((w) => w.word)).toEqual(["WF"]);
    expect(withCheckedWords(readAndChecked({ word: null }), PTS, at).words).toEqual([]);
  });

  it("never takes a building's code for a line, and the doubt card says the right way up only of what was read so", () => {
    expect(withCheckedWords(readAndChecked({ written: "T" }), PTS, at).words).toEqual([]);
    const sure = readAndChecked({ word: topWord("MW", true), written: "WF", uprights: ["MW"] });
    const card = sketchCheckFindings(sure, PTS).find((f) => f.code === "SKETCH_CHECK_WORD")!;
    expect(card.message).not.toContain("the right way up");
  });

  it("is left as the reads gave it, and doubted, when the reads were sure of their word", () => {
    const doc = readAndChecked({ word: topWord("MW", true) });
    const settled = withCheckedWords(doc, PTS, at);
    expect(settled.words).toEqual([]);
    expect(settled.document).toBe(doc);
    const card = sketchCheckFindings(doc, PTS).find((f) => f.code === "SKETCH_CHECK_WORD")!;
    expect(card.message).toContain('reads "WF" written along it on the sketch the right way up, on a close-up turned along the line, where the plan has MW.');
  });

  it("is left alone when the check didn't read it the right way up, read two codes, or read one not on the list", () => {
    for (const o of [{ uprights: null }, { written: "WF, MW" }, { written: "XQ" }, { written: "MW" }, { written: "", uprights: null }]) {
      const doc = readAndChecked(o);
      expect(withCheckedWords(doc, PTS, at).document).toBe(doc);
    }
  });

  it("is left alone when a second check read another code the right way up, and settled when it agrees or wasn't sure which way", () => {
    expect(withCheckedWords(readAndChecked({ cross: { written: "MW", uprights: ["MW"] } }), PTS, at).words).toEqual([]);
    expect(withCheckedWords(readAndChecked({ cross: { written: "WF", uprights: ["WF"] } }), PTS, at).words.map((w) => w.word)).toEqual(["WF"]);
    expect(withCheckedWords(readAndChecked({ cross: { written: "MW", uprights: null } }), PTS, at).words.map((w) => w.word)).toEqual(["WF"]);
  });

  it("needs every place along the line read as the same code: a side carrying two words, or a place it couldn't tell, is asked", () => {
    expect(withCheckedWords(readAndChecked({ written: "WF, MW", uprights: ["WF", "MW"] }), PTS, at).words).toEqual([]);
    expect(withCheckedWords(readAndChecked({ uprights: ["WF", ""] }), PTS, at).words).toEqual([]);
    expect(withCheckedWords(readAndChecked({ uprights: ["WF", "WF"] }), PTS, at).words.map((w) => w.word)).toEqual(["WF"]);
  });

  it("is never the surveyor's line, nor a line the check's verdict no longer fits", () => {
    const doc = readAndChecked();
    const key = `feature:${top(doc).id}`;
    const confirmed = { ...doc, provenance: { ...doc.provenance, [key]: { source: "ai_photo" as const, reviewed: true } } };
    expect(withCheckedWords(confirmed, PTS, at).document).toBe(confirmed);
    const moved = { ...doc, sketch: { ...doc.sketch!, check: { ...doc.sketch!.check!, items: doc.sketch!.check!.items.map((v) => (v.key === key ? { ...v, points: ["4", "5"] } : v)) } } };
    expect(wordsToSettle(moved, interpretDocument(moved, PTS), at)).toEqual([]);
  });

  it("leaves a plan without a check, and every record from before it, as they were", () => {
    const doc = readAndChecked();
    const unchecked = { ...doc, sketch: { ...doc.sketch!, check: undefined } };
    expect(withCheckedWords(unchecked, PTS, at).document).toBe(unchecked);
    const parsed = surveyDocumentSchema.parse(doc);
    expect(parsed.sketch && "checkedWords" in parsed.sketch).toBe(false);
    expect(parsed.sketch?.check?.items.find((v) => v.written)?.uprights).toEqual(["WF"]);
  });
});
