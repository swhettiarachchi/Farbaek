/**
 * Stage 351 (ADR 0353): the plan's words changed where they're printed, and the classic sheet's own parts dragged. All data is
 * SYNTHETIC (src/core/survey/fixtures.ts), labelled as such.
 */
import { describe, expect, it } from "vitest";
import { crsById } from "../crs";
import { runsText, titleSentence } from "../description";
import type { SurveyDocument } from "../document";
import { SAMPLE_POINTS, sampleDocument } from "../fixtures";
import { computeLots } from "../lots";
import { composeSheet } from "./compose";
import { textQuad, quadsOverlap } from "./draw";
import { advanceWidth } from "./scene";
import { movableLabel, offsetKeyForEntity, offsetKeyOf, SHEET_PARTS } from "./entities";
import { applyOps } from "../assistant/apply";
import { sourceOf, withWords, wordsFor } from "./in-place";
import type { SceneItem, SceneText } from "./scene";
import { SRI_LANKA_CADASTRAL_V1 } from "./template";
import { boxPoint, sheetPoint } from "./view-math";

const SLD99 = crsById("EPSG:5235")!;
const sheetOf = (d: SurveyDocument) =>
  composeSheet({ template: SRI_LANKA_CADASTRAL_V1, document: d, points: SAMPLE_POINTS, lots: computeLots(SAMPLE_POINTS, d.lots), crs: SLD99, crsConfirmation: "Confirmed by Test Person on 2026-11-15", surveyor: null, approval: null });
const front = (d: SurveyDocument) => sheetOf(d).pages.find((p) => p.role === "front")!;
const texts = (items: readonly SceneItem[]) => items.filter((i): i is SceneText => i.kind === "text");

describe("words carry the field they show (stage 351)", () => {
  it("tags the title sentence's parts with their fields, the words unchanged", () => {
    const doc = sampleDocument();
    const runs = titleSentence(doc.sheet, doc.lots);
    const fieldOf = (text: string) => runs.find((r) => r.text === text)?.field;
    expect(fieldOf("SAMPLE WATTA")).toBe("sheet.landName");
    expect(fieldOf("B")).toBe("sheet.parentLots");
    expect(fieldOf("SAMPLE-0")).toBe("sheet.previousPlan.number");
    expect(fieldOf("15.01.2020")).toBe("sheet.previousPlan.date");
    expect(fieldOf("A. Sample")).toBe("sheet.previousPlan.by");
    expect(fieldOf("Sample")).toBe("sheet.village");
    expect(fieldOf("Sample Pattu")).toBe("sheet.pattu");
    expect(fieldOf("Sample Korale")).toBe("sheet.korale");
    // Fixed words carry none, and the sentence reads as it did.
    expect(runs.filter((r) => r.text.includes("situated at")).every((r) => r.field === undefined)).toBe(true);
    expect(runsText(runs)).toContain("depicted in Plan No.SAMPLE-0 dated 15.01.2020 made by A. Sample, Licensed Surveyor situated at Sample Village in Sample Pattu of Sample Korale");
    // An empty field shows dots that are that field's, to fill where they're printed.
    const blank = titleSentence({ ...doc.sheet, village: "", landName: "" }, doc.lots);
    expect(blank.filter((r) => r.text === "..........").map((r) => r.field)).toEqual(["sheet.landName", "sheet.village"]);
  });

  it("prints the sentence's pieces with no space at either end, and breaks its lines only at a space (review)", () => {
    const doc = sampleDocument();
    doc.sheet.previousPlan.number = "1234";
    doc.sheet.previousPlan.filing = "D.C. Colombo";
    const title = texts(front(doc).items).filter((t) => t.layer === "TITLE" && t.y > 0);
    // A browser drops a text's leading space: every piece's spaces are kept in where it stands, not in its words.
    expect(title.filter((t) => t.text !== t.text.trim()).map((t) => t.text)).toEqual([]);
    // Read back line by line, a gap where a space stood: the sentence's own words, and no line starts with what ends a word.
    const sentence = runsText(titleSentence(doc.sheet, doc.lots));
    const fields = /^sheet\.(landName|alias|parentLots|previousPlan\.|village|pattu|korale)/;
    const ys = [...new Set(title.filter((t) => t.source && fields.test(t.source)).map((t) => t.y))];
    const lines = ys.map((y) =>
      title
        .filter((t) => Math.abs(t.y - y) < t.size * 0.5)
        .sort((p, q) => p.x - q.x)
        .reduce((s, t, i, all) => (i === 0 ? t.text : s + (t.x - (all[i - 1]!.x + advanceWidth(all[i - 1]!.text, all[i - 1]!.size)) > t.size * 0.1 ? " " : "") + t.text), ""),
    );
    const joined = lines.join(" ");
    expect(sentence).toContain("(Filed of record in D.C. Colombo)");
    for (const piece of ["Plan No.1234", "D.C. Colombo)", "Sample Pattu of Sample Korale"]) expect(joined).toContain(piece);
    expect(lines.some((l) => /^[),.]/.test(l))).toBe(false);
  });

  it("prints every title block field with its source, and each source names a field", () => {
    const doc = sampleDocument();
    doc.sheet.partitionDate = "";
    const page = front(doc);
    const sources = new Set(texts(page.items).flatMap((t) => (t.source ? [t.source] : [])));
    for (const want of ["sheet.planNumber", "sheet.landName", "sheet.village", "sheet.district", "sheet.province", "sheet.boundaries.north", "sheet.boundaries.west", "sheet.statement", "sheet.surveyDate", "sheet.planDate", "note:0"]) {
      expect(sources.has(want), want).toBe(true);
    }
    for (const s of sources) expect(wordsFor(doc, s), s).not.toBeNull();
    // A row of bounded as follows is its side's field, label and all.
    expect(texts(page.items).filter((t) => t.source === "sheet.boundaries.north").map((t) => t.text)).toEqual(["North by", ":-", "Land of the sample neighbour"]);
    // Worked-out words never have one: the extent, the scale, the road's width.
    expect(texts(page.items).filter((t) => t.entity === "extent" || t.entity === "scale" || (t.entity ?? "").startsWith("road-width:")).every((t) => !sourceOf(t))).toBe(true);
  });

  it("finds a drawn label's field by what it is", () => {
    const page = front(sampleDocument());
    const of = (entity: string) => sourceOf(texts(page.items).find((t) => t.entity === entity)!);
    expect(of("adjoining:adj-west")).toBe("adjoining:adj-west");
    expect(of("road:road-1")).toBe("road:road-1");
    expect(of("road-dir-0:road-1")).toBe("road-start:road-1");
    expect(of("road-dir-1:road-1")).toBe("road-end:road-1");
    expect(sourceOf({ kind: "path", points: [], closed: false, width: 0.1, color: "ink", layer: "TITLE", entity: "title" })).toBeNull();
  });
});

describe("changing words in place (stage 351)", () => {
  it("keeps the words in the field they came from, and checks a field Farbaek filled", () => {
    const doc = sampleDocument();
    doc.provenance["sheet.boundaries.north"] = { source: "ai_photo", reviewed: false };
    const r = withWords(doc, "sheet.boundaries.north", "  Land claimed by   Mangala & Road ");
    if (!("document" in r)) throw new Error(r.problem);
    expect(r.changed).toBe(true);
    expect(r.document.sheet.boundaries.north).toBe("Land claimed by Mangala & Road");
    expect(r.document.provenance["sheet.boundaries.north"]).toEqual({ source: "ai_photo", reviewed: true });
    // The plan it was given is untouched.
    expect(doc.sheet.boundaries.north).toBe("Land of the sample neighbour");
    // The new words are what the sheet prints.
    expect(texts(front(r.document).items).some((t) => t.source === "sheet.boundaries.north" && t.text.startsWith("Land claimed by Mangala"))).toBe(true);
  });

  it("never opens a road's worked-out width as its name, and keeps a date as an old plan wrote it when it isn't changed (review)", () => {
    const doc = sampleDocument();
    doc.roads[0]!.name = "";
    const width = texts(front(doc).items).filter((t) => t.entity === "road:road-1" || t.entity === "road-width:road-1");
    expect(width.length).toBeGreaterThan(0);
    expect(width.every((t) => t.entity === "road-width:road-1" && sourceOf(t) === null)).toBe(true);
    const old = sampleDocument();
    old.sheet.previousPlan.date = "15.01.2020";
    expect(withWords(old, "sheet.previousPlan.date", "15.01.2020")).toEqual({ document: old, changed: false });
    expect(withWords(old, "sheet.previousPlan.date", "Jan 2020")).toEqual({ problem: "Earlier plan's date needs a date." });
  });

  it("moves a title piece by its piece's key when the assistant is asked to (review)", () => {
    const moved = applyOps(sampleDocument(), [{ kind: "label", entity: "title", dx: 0, dy: -5, quote: "move the title up" }], SAMPLE_POINTS);
    if (!moved.ok) throw new Error(moved.error);
    expect(moved.doc.labelOffsets).toMatchObject({ "sheet:title": { dx: 0, dy: -5 } });
    expect(moved.doc.labelOffsets.title).toBeUndefined();
    const back = applyOps(moved.doc, [{ kind: "label_back", entity: "title", quote: "put the title back" }], SAMPLE_POINTS);
    expect(back.ok && back.doc.labelOffsets["sheet:title"]).toBeFalsy();
    expect(offsetKeyForEntity("adjoining:adj-west")).toBe("adjoining:adj-west");
  });

  it("changes a drawn label, a road's name and its ends, and a note", () => {
    const doc = sampleDocument();
    doc.provenance["road:road-1"] = { source: "ai_photo", reviewed: false };
    const step = (d: SurveyDocument, source: string, value: string) => {
      const r = withWords(d, source, value);
      if (!("document" in r)) throw new Error(r.problem);
      return r.document;
    };
    let d = step(doc, "adjoining:adj-west", "Land claimed by Mangala");
    d = step(d, "road:road-1", "5th Lane of Janatha Mawatha");
    d = step(d, "road-start:road-1", "From 5th Lane");
    d = step(d, "road-end:road-1", "To Houses and the well");
    expect(d.adjoining.find((a) => a.id === "adj-west")!.text).toBe("Land claimed by Mangala");
    expect(d.roads[0]).toMatchObject({ name: "5th Lane of Janatha Mawatha", start: "From 5th Lane", end: "To Houses and the well" });
    // A road's words don't check its edges.
    expect(d.provenance["road:road-1"]).toEqual({ source: "ai_photo", reviewed: false });
    // A note emptied is taken off the notes.
    expect(step(d, "note:0", " ").notes).toEqual([]);
  });

  it("says why words can't be kept, and changes nothing for the same words", () => {
    const doc = sampleDocument();
    expect(withWords(doc, "sheet.landName", "x".repeat(121))).toEqual({ problem: "Land name takes 120 letters at most." });
    expect(withWords(doc, "sheet.surveyDate", "14.10.2026")).toEqual({ problem: "Surveyed on needs a date." });
    expect(withWords(doc, "adjoining:adj-west", "  ")).toMatchObject({ problem: expect.stringContaining("remove it on the Selected tab") });
    expect(withWords(doc, "adjoining:gone", "Land")).toEqual({ problem: "Those words aren't on the plan any more." });
    expect(withWords(doc, "note:7", "A note")).toEqual({ problem: "Those words aren't on the plan any more." });
    expect(withWords(doc, "sheet.unknown", "A")).toEqual({ problem: "Those words aren't on the plan any more." });
    const same = withWords(doc, "sheet.landName", " Sample   Watta ");
    expect(same).toEqual({ document: doc, changed: false });
    // A title field may be left empty: the sheet shows dots to fill.
    const empty = withWords(doc, "sheet.village", "");
    expect("document" in empty && empty.document.sheet.village).toBe("");
    expect(withWords(doc, "sheet.planDate", "2026-10-19")).toMatchObject({ changed: true });
  });
});

describe("dragging the classic sheet's own parts (stage 351)", () => {
  it("marks each part's words with the key its offset is kept under, in the classic layout only", () => {
    const page = front(sampleDocument());
    const parts = new Set<string>(SHEET_PARTS);
    const partTexts = texts(page.items).filter((t) => parts.has(t.entity ?? ""));
    expect(new Set(partTexts.map((t) => t.entity))).toEqual(new Set(["surveyor", "plan-number", "title", "region", "boundaries", "extent", "dates", "statement", "signature", "heading", "scale", "legend", "notes"]));
    for (const t of partTexts) {
      expect(t.offsetKey).toBe(`sheet:${t.entity}`);
      expect(offsetKeyOf(t)).toBe(`sheet:${t.entity}`);
      expect(movableLabel(t)).toBe(true);
    }
    // The north arrow, the check line and the draft notice stay where the sheet puts them.
    expect(texts(page.items).filter((t) => t.layer === "TITLE" && !parts.has(t.entity ?? "")).every((t) => !movableLabel(t))).toBe(true);
    // The panel layout's title block never takes an offset, so it's never offered for dragging.
    const panel = sampleDocument();
    panel.settings.template = "panel";
    expect(texts(front(panel).items).filter((t) => t.layer === "TITLE").some((t) => t.offsetKey || movableLabel(t))).toBe(false);
  });

  it("moves a whole piece by its offset, nothing else, and puts it back", () => {
    const doc = sampleDocument();
    const before = front(doc);
    const moved = structuredClone(doc);
    moved.labelOffsets["sheet:boundaries"] = { dx: 6, dy: -4 };
    moved.labelOffsets["sheet:legend"] = { dx: -3, dy: 2 };
    const after = front(moved);
    const at = (items: readonly SceneItem[], entity: string) => texts(items).filter((t) => t.entity === entity).map((t) => [t.text, t.x, t.y] as const);
    const shifted = (rows: ReturnType<typeof at>, dx: number, dy: number) => rows.map(([t, x, y]) => [t, x + dx, y + dy] as const);
    expect(at(after.items, "boundaries")).toEqual(shifted(at(before.items, "boundaries"), 6, -4));
    expect(at(after.items, "legend")).toEqual(shifted(at(before.items, "legend"), -3, 2));
    // The Reference's underline goes with the legend.
    const line = (items: readonly SceneItem[]) => items.find((i) => i.kind === "path" && i.layer === "TITLE" && i.entity === "legend" && i.points.length === 2);
    const [l0, l1] = [line(before.items), line(after.items)];
    expect(l0 && l1 && l0.kind === "path" && l1.kind === "path" ? [l1.points[0]![0] - l0.points[0]![0], l1.points[0]![1] - l0.points[0]![1]] : null).toEqual([-3, 2]);
    for (const e of ["title", "region", "extent", "statement", "signature", "plan-number"]) expect(at(after.items, e), e).toEqual(at(before.items, e));
    // Put back: the offset gone, the piece is where the sheet puts it.
    delete moved.labelOffsets["sheet:boundaries"];
    delete moved.labelOffsets["sheet:legend"];
    expect(texts(front(moved).items).map((t) => [t.text, t.x, t.y])).toEqual(texts(before.items).map((t) => [t.text, t.x, t.y]));
  });

  it("keeps the drawing's words clear of a piece moved over the drawing", () => {
    const doc = sampleDocument();
    const page = front(doc);
    const drawing = page.drawing!;
    const draw = (p: typeof page) => texts(p.items.slice(0, p.drawing!.end)).filter((t) => t.layer !== "TITLE" && t.layer !== "SHEET");
    // The statement, dragged up into the middle of the drawing.
    const st = texts(page.items).find((t) => t.entity === "statement")!;
    const [mx, my] = [(drawing.area[0] + drawing.area[2]) / 2, (drawing.area[1] + drawing.area[3]) / 2];
    const moved = structuredClone(doc);
    moved.labelOffsets["sheet:statement"] = { dx: Math.round(mx - st.x - 20), dy: Math.round(my - st.y) };
    const after = front(moved);
    const piece = texts(after.items).filter((t) => t.entity === "statement").map(textQuad);
    expect(piece.length).toBeGreaterThan(0);
    const covered = draw(after).filter((t) => piece.some((q) => quadsOverlap(textQuad(t), q)));
    expect(covered.map((t) => t.text)).toEqual([]);
  });

  it("opens the words at the place they're printed, the inverse of a tap", () => {
    const view: [number, number, number, number] = [10, 20, 200, 100];
    const box = { left: 30, top: 40, width: 800, height: 600 };
    const [px, py] = boxPoint(view, box, 55, 70);
    expect(sheetPoint(view, box, box.left + px, box.top + py).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([55, 70]);
  });
});
