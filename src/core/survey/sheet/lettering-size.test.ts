/**
 * The size of the drawing's lettering (stage 359, ADR 0363), on SYNTHETIC data (src/core/survey/fixtures.ts): the surveyor's choice
 * sizes the words of the drawing on both sheet layouts and in the DXF, leaves the title, the frame and the schedule alone, changes
 * nothing on a plan that has no such setting, and goes on to their next plan.
 */
import { describe, expect, it } from "vitest";
import { defaultsFrom, withDefaults } from "../autosurvey/defaults";
import { compareDocuments } from "../compare";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "../document";
import { writeDxf } from "../export/dxf";
import { SAMPLE_POINTS, sampleDocument } from "../fixtures";
import { buildPlan } from "../view";
import type { SceneItem } from "./scene";
import { drawingText, TEXT_SCALE_CHOICES, textScaleName } from "./template";

type Text = Extract<SceneItem, { kind: "text" }>;
// Bearings and distances on the face, so the drawing's dimensions are among the words measured.
const doc = (settings: Partial<SurveyDocument["settings"]> = {}): SurveyDocument => {
  const d = sampleDocument();
  return { ...d, settings: { ...d.settings, faceDimensions: true, ...settings } };
};
const plan = (d: SurveyDocument) => buildPlan({ points: SAMPLE_POINTS, document: d, crsId: "EPSG:5235", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });
const texts = (d: SurveyDocument, page = 0) => plan(d).sheet.pages[page]!.items.filter((i): i is Text => i.kind === "text" && i.text !== "");
/** The sheet's own words: its title, notes, frame and status line. Everything else on the front page is the drawing's. */
const ofSheet = (t: Text) => t.layer === "TITLE" || t.layer === "SHEET";
/** Each word's size by what it is and says. A word written more than once at different sizes is left out: it can't be told apart. */
function sizes(list: Text[]): Map<string, number> {
  const out = new Map<string, number | null>();
  for (const t of list) {
    const key = `${t.layer}|${t.entity ?? ""}|${t.text}`;
    out.set(key, out.has(key) && out.get(key) !== t.size ? null : t.size);
  }
  return new Map([...out].filter((e): e is [string, number] => e[1] !== null));
}

describe.each(["classic", "panel"] as const)("the drawing's lettering on the %s sheet", (template) => {
  const before = texts(doc({ template }));

  it("is larger or smaller by the surveyor's choice, word for word", () => {
    for (const k of [0.85, 1.15, 1.3]) {
      const was = sizes(before.filter((t) => !ofSheet(t)));
      const now = sizes(texts(doc({ template, textScale: k })).filter((t) => !ofSheet(t)));
      const both = [...was.keys()].filter((key) => now.has(key));
      // Lot names, bearings and distances, point numbers, names beside the land and the road's name are all among them.
      for (const layer of ["LOT_TEXT", "DIMENSIONS", "ADJOINING", "ROADS", "BOUNDARY_MARKS"]) expect(both.filter((key) => key.startsWith(`${layer}|`)).length, layer).toBeGreaterThan(0);
      expect(both.length).toBeGreaterThan(15);
      for (const key of both) expect(now.get(key)! / was.get(key)!).toBeCloseTo(k, 9);
    }
  });

  it("leaves the title, the notes and the frame at the template's sizes", () => {
    const was = sizes(before.filter(ofSheet));
    const now = sizes(texts(doc({ template, textScale: 1.3 })).filter(ofSheet));
    const both = [...was.keys()].filter((key) => now.has(key));
    expect(both.length).toBeGreaterThan(10);
    for (const key of both) expect(now.get(key)).toBe(was.get(key));
  });

  it("is the template's own at Standard, and on a plan with no such setting", () => {
    const plain = (d: SurveyDocument) => JSON.stringify(plan(d).sheet.pages);
    expect(plain(doc({ template, textScale: 1 }))).toBe(plain(doc({ template })));
  });
});

describe("the lettering size", () => {
  it("leaves the boundaries schedule overleaf as it was", () => {
    const d = doc({ template: "classic" });
    expect(plan(d).sheet.pages.length).toBe(2);
    expect(JSON.stringify(plan(doc({ template: "classic", textScale: 1.3 })).sheet.pages[1]!.items.filter((i) => i.kind === "text"))).toBe(JSON.stringify(texts(d, 1)));
  });

  it("moves no line and no point: only words change", () => {
    const shapes = (d: SurveyDocument) =>
      JSON.stringify(plan(d).sheet.pages[0]!.items.filter((i) => i.kind !== "text" && (i.layer === "BOUNDARY" || i.layer === "POINTS" || i.layer === "ROADS" || i.layer === "WALLS")));
    expect(shapes(doc({ textScale: 1.3 }))).toBe(shapes(doc()));
    const a = plan(doc());
    const b = plan(doc({ textScale: 1.3 }));
    expect(b.sheet.scale).toBe(a.sheet.scale);
    expect(b.lots.lots.map((l) => l.parcel?.areaM2)).toEqual(a.lots.lots.map((l) => l.parcel?.areaM2));
  });

  it("is kept only when it isn't the template's, within limits", () => {
    const saved = (settings: Partial<SurveyDocument["settings"]>) => surveyDocumentSchema.safeParse(doc(settings));
    expect(Object.keys(surveyDocumentSchema.parse(doc()).settings)).not.toContain("textScale");
    expect(saved({ textScale: 1.15 }).success).toBe(true);
    for (const bad of [0.5, 2, Number.NaN]) expect(saved({ textScale: bad }).success).toBe(false);
    expect(drawingText({}, { label: 2.2, small: 1.9 })).toEqual({ label: 2.2, small: 1.9 });
    expect(drawingText({ textScale: 1.3 }, { label: 2, small: 1 })).toEqual({ label: 2.6, small: 1.3 });
  });

  it("is named for people", () => {
    expect(TEXT_SCALE_CHOICES.map((k) => textScaleName(k))).toEqual(["Smaller (85%)", "Standard", "Larger (115%)", "Larger (130%)"]);
    expect(textScaleName(undefined)).toBe("Standard");
  });

  it("goes on to the surveyor's next plan", () => {
    expect(withDefaults(emptyDocument(), defaultsFrom([{ name: "Last", document: doc({ textScale: 1.15 }) }])).settings.textScale).toBe(1.15);
    expect(withDefaults(emptyDocument(), defaultsFrom([{ name: "Last", document: doc() }])).settings.textScale).toBeUndefined();
  });

  it("is said between versions, and Standard is no change from a plan without the setting", () => {
    expect(compareDocuments(doc(), doc({ textScale: 1.15 }), SAMPLE_POINTS).map((c) => c.text)).toEqual(["Lettering on the drawing changed from standard to larger (115%)."]);
    expect(compareDocuments(doc({ textScale: 0.85 }), doc(), SAMPLE_POINTS).map((c) => c.text)).toEqual(["Lettering on the drawing changed from smaller (85%) to standard."]);
    expect(compareDocuments(doc(), doc({ textScale: 1 }), SAMPLE_POINTS)).toEqual([]);
  });

  const dxf = (d: SurveyDocument) => {
    const view = plan(d);
    return writeDxf({ document: d, points: SAMPLE_POINTS, lots: view.lots, crs: view.crs, scale: view.sheet.scale ?? 500, projectName: "Sample", status: "DRAFT" });
  };
  /** Each TEXT entity's layer, words, height and place (group codes 8, 1, 40, 10 and 20), in file order. */
  const words = (file: string) =>
    file.split("\r\n0\r\n").filter((e) => e.startsWith("TEXT\r\n")).map((e) => {
      const pairs = e.split("\r\n");
      const value = (code: string) => pairs[pairs.findIndex((p, i) => i % 2 === 1 && p.trim() === code) + 1]!;
      return { layer: value("8"), text: value("1"), height: Number(value("40")), x: Number(value("10")), y: Number(value("20")) };
    });
  /** A full clitch on the first lot's first side: a symbol drawn to the lettering's measure. */
  const marked = (settings: Partial<SurveyDocument["settings"]> = {}): SurveyDocument => {
    const d = doc(settings);
    const [from, to] = d.lots[0]!.points;
    return surveyDocumentSchema.parse({ ...d, clitches: [{ id: "c1", kind: "full", from, to, at: 0.5 }] });
  };

  it.each(["classic", "panel"] as const)("leaves an ownership mark the size it was on the %s sheet: a symbol, not lettering", (template) => {
    const stroke = (d: SurveyDocument) => {
      const path = plan(d).sheet.pages[0]!.items.find((i): i is Extract<SceneItem, { kind: "path" }> => i.kind === "path" && i.entity === "clitch:c1");
      expect(path).toBeDefined();
      return JSON.stringify(path!.points);
    };
    expect(stroke(marked({ template, textScale: 1.3 }))).toBe(stroke(marked({ template })));
    expect(stroke(marked({ template, textScale: 0.85 }))).toBe(stroke(marked({ template })));
  });

  it("leaves the DXF's ownership mark, its notes under the drawing and every line as they were", () => {
    const shapes = (file: string) => file.split("\r\n0\r\n").filter((e) => /^(?:LINE|POLYLINE|VERTEX|POINT|CIRCLE|ARC|LWPOLYLINE|INSERT)\r\n/.test(e));
    const [was, now] = [dxf(marked()), dxf(marked({ textScale: 1.3 }))];
    expect(shapes(was).length).toBeGreaterThan(20);
    expect(shapes(now)).toEqual(shapes(was));
    // The three notes under the drawing say what the file's numbers are: they are the file's, not the plan's lettering.
    const notes = (file: string) => words(file).filter((w) => w.layer === "TEXT").slice(-3);
    expect(notes(was).map((w) => w.text).join(" ")).toMatch(/Units: metres.*Text sized for 1:/);
    expect(notes(now)).toEqual(notes(was));
  });

  it("places the DXF's words from their lettered heights, so larger words don't run into each other", () => {
    const of = (file: string, text: string) => words(file).filter((w) => w.layer === "LOT_TEXT" && w.text === text)[0]!;
    const [was, now] = [dxf(doc()), dxf(doc({ textScale: 1.3 }))];
    // A lot's name stands over its extent: the gap between their baselines grows with the words.
    const name = "Lot B";
    const under = words(was).find((w, i, all) => w.layer === "LOT_TEXT" && all[i - 1]?.text !== name && all.slice(0, i).some((p) => p.text === name) && /\d/.test(w.text) && w.height < of(was, name).height && w.text.length > 2)!;
    const gap = (file: string) => of(file, name).y - words(file).find((w) => w.layer === "LOT_TEXT" && w.text === under.text)!.y;
    expect(gap(was)).toBeGreaterThan(0);
    expect(gap(now) / gap(was)).toBeCloseTo(1.3, 2);
    // The raised number after the name moves out and up with it.
    const sup = (file: string) => words(file).find((w) => w.layer === "LOT_TEXT" && w.text === "1")!;
    const dx = (file: string) => sup(file).x - of(file, name).x;
    const dy = (file: string) => sup(file).y - of(file, name).y;
    expect(dx(now) / dx(was)).toBeCloseTo(1.3, 2);
    expect(dy(now) / dy(was)).toBeCloseTo(1.3, 2);
  });

  it("letters the DXF's words as tall as the sheet's, and leaves its geometry alone", () => {
    const was = words(dxf(doc()));
    const now = words(dxf(doc({ textScale: 1.3 })));
    expect(now.map((w) => [w.layer, w.text])).toEqual(was.map((w) => [w.layer, w.text]));
    const drawing = was.map((w, i) => ({ ...w, ratio: now[i]!.height / w.height })).filter((w) => ["LOT_TEXT", "DIMENSIONS", "ADJOINING", "ROADS", "POINT_NUMBERS"].includes(w.layer));
    expect(drawing.length).toBeGreaterThan(10);
    for (const w of drawing) expect(w.ratio).toBeCloseTo(1.3, 2);
    // Lines, points and polylines are the same entities at the same places.
    const shapes = (file: string) => file.split("\r\n0\r\n").filter((e) => /^(?:LINE|POLYLINE|VERTEX|POINT|CIRCLE|ARC|LWPOLYLINE)\r\n/.test(e));
    expect(shapes(dxf(doc({ textScale: 1.3 })))).toEqual(shapes(dxf(doc())));
  });
});
