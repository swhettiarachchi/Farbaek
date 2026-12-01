/**
 * Stage 346 (ADR 0348): the symbol library and symbols placed on the plan by hand. The plan and points are Farbaek's SYNTHETIC sample;
 * every placed symbol here is made up.
 */
import { describe, expect, it } from "vitest";
import { compareDocuments } from "./compare";
import { withCorrections } from "./corrections";
import { PLACED_SYMBOLS_MAX, surveyDocumentSchema, type PlacedSymbol, type SurveyDocument } from "./document";
import { writeDxf } from "./export/dxf";
import { pointUses } from "./field-points";
import { SAMPLE_POINTS, sampleDocument } from "./fixtures";
import type { SurveyPoint } from "./parcel";
import { quadsOverlap, textQuad } from "./sheet/draw";
import { toPage, type SceneItem, type SceneText } from "./sheet/scene";
import { CATEGORY_NAMES, glyphParts, librarySymbol, reach, searchSymbols, SYMBOL_CATEGORIES, SYMBOL_LIBRARY } from "./symbols/library";
import { lineSegments, newPlacedSymbol, placementProblem, snapPlacement, turnAs, turnOnLine, updatePlaced, withoutPlaced, withPlaced, setPlacedShown } from "./symbols/placed";
import { approvalHash, buildPlan } from "./view";

const pt = (n: string) => SAMPLE_POINTS.find((p) => p.pointId === n)!;
const sym = (id: string) => librarySymbol(id)!;
const plan = (doc: SurveyDocument, points: readonly SurveyPoint[] = SAMPLE_POINTS) => buildPlan({ points, document: doc, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });
const items = (doc: SurveyDocument, entity: string, points: readonly SurveyPoint[] = SAMPLE_POINTS) => plan(doc, points).sheet.pages[0]!.items.filter((i) => i.entity === entity);
const place = (doc: SurveyDocument, id: string, symbol: string, at: PlacedSymbol["at"], extra: Partial<PlacedSymbol> = {}) => withPlaced(doc, { ...newPlacedSymbol(sym(symbol), at, id), ...extra });
// A free place inside lot B3, clear of its lines.
const inside = { e: 500040, n: 600035 };

describe("placed symbols in the plan document", () => {
  it("are absent until the first, so earlier plans parse and hash as they did", async () => {
    const doc = sampleDocument();
    expect(doc.placedSymbols).toBeUndefined();
    expect(surveyDocumentSchema.parse(JSON.parse(JSON.stringify(doc))).placedSymbols).toBeUndefined();
    const before = await approvalHash({ document: doc, crsId: "LOCAL", points: SAMPLE_POINTS });
    const one = place(doc, "s1", "electric-post", inside);
    expect(await approvalHash({ document: one, crsId: "LOCAL", points: SAMPLE_POINTS })).not.toBe(before);
    // Removing the last one takes the field away, so it hashes as before any was placed.
    const none = withoutPlaced(one, "s1");
    expect(none.placedSymbols).toBeUndefined();
    expect(await approvalHash({ document: none, crsId: "LOCAL", points: SAMPLE_POINTS })).toBe(before);
  });

  it("keeps to its limits", () => {
    const ok = place(sampleDocument(), "s1", "gate", inside);
    expect(surveyDocumentSchema.safeParse(ok).success).toBe(true);
    const bad = (patch: Partial<PlacedSymbol>) => surveyDocumentSchema.safeParse({ ...ok, placedSymbols: { shown: true, items: [{ ...ok.placedSymbols!.items[0]!, ...patch }] } }).success;
    expect(bad({ size: 0.4 })).toBe(false);
    expect(bad({ size: 3.1 })).toBe(false);
    expect(bad({ rotate: 400 })).toBe(false);
    expect(bad({ symbol: "Gate!" })).toBe(false);
    expect(bad({ at: { e: 1e9, n: 0 } })).toBe(false);
    expect(bad({ at: { point: "not-a-uuid" } })).toBe(false);
    const twice = { ...ok, placedSymbols: { shown: true, items: [ok.placedSymbols!.items[0]!, ok.placedSymbols!.items[0]!] } };
    expect(surveyDocumentSchema.safeParse(twice).success).toBe(false);
  });

  it("brings a symbol's point into the approval, which then covers that point's coordinates", async () => {
    const extra: SurveyPoint = { id: "00000000-0000-4000-8000-000000000099", pointId: "99", e: 500010, n: 600030, z: 25, code: null };
    const points = [...SAMPLE_POINTS, extra];
    const moved = points.map((p) => (p.id === extra.id ? { ...p, e: p.e + 0.05 } : p));
    const doc = sampleDocument();
    const hash = (d: SurveyDocument, ps: readonly SurveyPoint[]) => approvalHash({ document: d, crsId: "LOCAL", points: ps });
    expect(await hash(doc, moved)).toBe(await hash(doc, points));
    const withMark = place(doc, "s1", "bench-mark", { point: extra.id });
    expect(await hash(withMark, moved)).not.toBe(await hash(withMark, points));
  });
});

describe("the library", () => {
  it("has every entry once, in a category, with a source, and room enough for its drawing", () => {
    expect(new Set(SYMBOL_LIBRARY.map((s) => s.id)).size).toBe(SYMBOL_LIBRARY.length);
    for (const s of SYMBOL_LIBRARY) {
      expect(SYMBOL_CATEGORIES).toContain(s.category);
      expect(s.source.ref.length).toBeGreaterThan(5);
      expect(reach(glyphParts(s))).toBeLessThanOrEqual(s.r + 1e-9);
      // Boundary and control marks go only at surveyed points, and only crossings and gates turn to a line.
      expect(s.atPoint === true).toBe(s.category === "control" || s.category === "boundary");
      if (s.turn) expect(["water", "access"]).toContain(s.category);
      if (s.draw === "mark") expect(s.code).toBeTruthy();
    }
    expect(Object.keys(CATEGORY_NAMES)).toEqual([...SYMBOL_CATEGORIES]);
  });

  it("is found by name, code, Sinhala code or category", () => {
    expect(searchSymbols("ep")[0]!.id).toBe("electric-post");
    expect(searchSymbols("EP")[0]!.id).toBe("electric-post");
    expect(searchSymbols("වික").map((s) => s.id)).toEqual(["electric-post"]);
    expect(searchSymbols("gate").map((s) => s.id)).toEqual(["gate", "gateway"]);
    expect(searchSymbols("control and").length).toBe(SYMBOL_LIBRARY.filter((s) => s.category === "control").length);
    expect(searchSymbols("")).toHaveLength(SYMBOL_LIBRARY.length);
    expect(searchSymbols("no such thing")).toEqual([]);
  });
});

describe("where a symbol may go", () => {
  it("keeps boundary and control marks to surveyed points, once each, and never where the point's own code draws it", () => {
    const doc = sampleDocument();
    expect(placementProblem(doc, sym("bench-mark"), inside, SAMPLE_POINTS)).toMatch(/only at a surveyed point/);
    expect(placementProblem(doc, sym("bench-mark"), { point: pt("5").id }, SAMPLE_POINTS)).toBeNull();
    expect(placementProblem(doc, sym("electric-post"), inside, SAMPLE_POINTS)).toBeNull();
    const once = place(doc, "s1", "bench-mark", { point: pt("5").id });
    expect(placementProblem(once, sym("bench-mark"), { point: pt("5").id }, SAMPLE_POINTS)).toBe("Point 5 already has a bench mark placed at it.");
    // Point 6 is coded MW in the sample; a point coded EP is drawn as EP already.
    const ep: SurveyPoint = { ...pt("6"), id: "00000000-0000-4000-8000-000000000098", pointId: "98", code: "EP" };
    expect(placementProblem(doc, sym("electric-post"), { point: ep.id }, [...SAMPLE_POINTS, ep])).toBe("Point 98 is already drawn as EP by its code, so it isn't drawn twice.");
    const full = { ...doc, placedSymbols: { shown: true, items: Array.from({ length: PLACED_SYMBOLS_MAX }, (_, i) => newPlacedSymbol(sym("electric-post"), { e: 500040 + i * 0.01, n: 600035 }, `s${i}`)) } };
    expect(placementProblem(full, sym("electric-post"), inside, SAMPLE_POINTS)).toMatch(/up to 500/);
  });

  it("snaps to a surveyed point first, then a line, then stays where it was tapped", () => {
    const pts = [{ id: "a", x: 10, y: 10 }];
    const segs = [{ a: [0, 20] as [number, number], b: [40, 20] as [number, number] }];
    expect(snapPlacement(11, 11, pts, segs, 3, { snap: true })).toEqual({ kind: "point", id: "a", x: 10, y: 10 });
    expect(snapPlacement(25, 21, pts, segs, 3, { snap: true })).toEqual({ kind: "line", x: 25, y: 20, angle: 0 });
    expect(snapPlacement(25, 30, pts, segs, 3, { snap: true })).toEqual({ kind: "free", x: 25, y: 30 });
    expect(snapPlacement(11, 11, pts, segs, 3, { snap: false })).toEqual({ kind: "free", x: 11, y: 11 });
    // A mark that goes only at a point still finds one with snapping off, and never a line.
    expect(snapPlacement(11, 11, pts, segs, 3, { snap: false, pointOnly: true }).kind).toBe("point");
    expect(snapPlacement(25, 21, pts, segs, 3, { snap: true, pointOnly: true }).kind).toBe("free");
  });

  it("snaps only onto lines on the ground: never a leader's arrow, a clitch or the sheet's frame", () => {
    const path = (layer: SceneItem["layer"], entity?: string): SceneItem => ({ kind: "path", points: [[0, 0], [10, 0]], closed: false, width: 0.2, color: "ink", layer, ...(entity ? { entity } : {}) });
    const segs = lineSegments([path("BOUNDARY"), path("WALLS"), path("ADJOINING"), path("SHEET"), path("DIMENSIONS"), path("WALLS", "clitch:c1"), path("SYMBOLS")]);
    expect(segs).toHaveLength(2);
  });

  it("turns along a line or across it, within a quarter turn of upright", () => {
    expect(turnOnLine(sym("gate"), 3)).toBe(3);
    expect(turnOnLine(sym("gate"), 178)).toBe(-2);
    expect(turnOnLine(sym("culvert"), 0)).toBe(90);
    expect(turnOnLine(sym("culvert"), 10)).toBe(-80);
    expect(turnAs("along", -91)).toBe(89);
  });
});

describe("drawing them", () => {
  it("draws a free one at its grid place, the same size on paper at any scale, and its words beside it", () => {
    const doc = place(sampleDocument(), "s1", "electric-post", inside);
    for (const scale of [500, 1000]) {
      const d = { ...doc, settings: { ...doc.settings, scale } };
      const v = plan(d).sheet.viewport!;
      const [x, y] = toPage(v, inside.e, inside.n);
      const [c] = items(d, "sym:s1").filter((i): i is Extract<SceneItem, { kind: "circle" }> => i.kind === "circle");
      expect(c).toMatchObject({ cx: expect.closeTo(x, 9), cy: expect.closeTo(y, 9), r: 0.5, layer: "SYMBOLS" });
      expect(items(d, "symw:s1").map((t) => (t as SceneText).text)).toEqual(["EP"]);
    }
  });

  it("turns and sizes the drawing, and follows its surveyed point when the point is corrected", () => {
    const doc = place(sampleDocument(), "s1", "gate", inside, { rotate: 90, size: 2 });
    const dashed = items(doc, "sym:s1").find((i) => i.kind === "path" && i.dash)! as Extract<SceneItem, { kind: "path" }>;
    const [[x0, y0], [x1, y1]] = [dashed.points[0]!, dashed.points.at(-1)!];
    // The opening, 3 mm along the gate, twice as long and now running down the page.
    expect(Math.abs(x1 - x0)).toBeLessThan(1e-9);
    expect(Math.abs(y1 - y0)).toBeCloseTo(6, 9);
    const atPoint = place(sampleDocument(), "s2", "bench-mark", { point: pt("5").id });
    const corrected = withCorrections(SAMPLE_POINTS, [{ id: "c1", point: pt("5").id, e: pt("5").e + 1, n: pt("5").n, z: pt("5").z, code: pt("5").code, was: { e: pt("5").e, n: pt("5").n, z: pt("5").z, code: pt("5").code }, restores: false, reason: "Mistyped", by: null, at: "2026-12-01T09:00:00Z" }]);
    const bar = (ps: readonly SurveyPoint[]) => (items(atPoint, "sym:s2", ps)[0] as Extract<SceneItem, { kind: "path" }>).points[0]![0];
    expect(bar(corrected) - bar(SAMPLE_POINTS)).toBeCloseTo(1000 / plan(atPoint).sheet.scale!, 6);
    expect(items(atPoint, "symw:s2").map((t) => (t as SceneText).text)).toEqual(["22.90"]);
  });

  it("draws nothing for one hidden, or for all while they're switched off, and keeps them in the plan", () => {
    const doc = place(place(sampleDocument(), "s1", "electric-post", inside), "s2", "well", { e: 500030, n: 600030 });
    expect(items(updatePlaced(doc, "s1", { hidden: true }), "sym:s1")).toEqual([]);
    expect(items(updatePlaced(doc, "s1", { hidden: true }), "sym:s2").length).toBeGreaterThan(0);
    const off = setPlacedShown(doc, false);
    expect([...items(off, "sym:s1"), ...items(off, "sym:s2")]).toEqual([]);
    expect(off.placedSymbols!.items).toHaveLength(2);
  });

  it("keeps the plan's words clear of a symbol, and its own words clear of the plan's", () => {
    // In the middle of lot B3, where its letter is written.
    const b3 = plan(sampleDocument()).lots.lots.find((r) => r.lot.label === "B" && r.lot.sup === "3")!.parcel!;
    const doc = place(sampleDocument(), "s1", "surface-monument", { e: b3.labelAt.e, n: b3.labelAt.n }, {});
    const page = plan(doc).sheet.pages[0]!;
    const box = page.items.filter((i) => i.entity === "sym:s1");
    const xs = box.flatMap((i) => (i.kind === "path" ? i.points.map((p) => p[0]) : i.kind === "circle" ? [i.cx - i.r, i.cx + i.r] : []));
    const ys = box.flatMap((i) => (i.kind === "path" ? i.points.map((p) => p[1]) : i.kind === "circle" ? [i.cy - i.r, i.cy + i.r] : []));
    const symQuad: [number, number][] = [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)], [Math.min(...xs), Math.max(...ys)]];
    const texts = page.items.filter((i): i is SceneText => i.kind === "text" && i.layer !== "SHEET" && i.layer !== "TITLE");
    expect(texts.filter((t) => quadsOverlap(textQuad(t), symQuad)).map((t) => t.text)).toEqual([]);
    const doc2 = place(sampleDocument(), "s2", "electric-post", inside);
    const page2 = plan(doc2).sheet.pages[0]!;
    const words = page2.items.filter((i): i is SceneText => i.kind === "text" && i.entity === "symw:s2");
    const others = page2.items.filter((i): i is SceneText => i.kind === "text" && i.entity !== "symw:s2" && i.layer !== "SHEET" && i.layer !== "TITLE");
    expect(words.filter((w) => others.some((o) => quadsOverlap(textQuad(w), textQuad(o))))).toEqual([]);
  });

  it("lists a coded one by its code and a drawn one by its picture in the Reference", () => {
    const doc = place(place(sampleDocument(), "s1", "telephone-post", inside), "s2", "gate", { e: 500030, n: 600030 });
    const page = plan(doc).sheet.pages[0]!;
    const legend = page.items.filter((i) => i.entity === "legend");
    const words = legend.filter((i): i is SceneText => i.kind === "text").map((t) => t.text);
    expect(words).toContain("TP");
    expect(words).toContain("Telephone Post");
    expect(words).toContain("Gate");
    // The gate's picture: its dashed opening, drawn in the Reference.
    expect(legend.some((i) => i.kind === "path" && i.dash)).toBe(true);
  });
});

describe("the DXF", () => {
  const dxf = (doc: SurveyDocument) => {
    const v = plan(doc);
    return writeDxf({ document: doc, points: SAMPLE_POINTS, lots: v.lots, crs: v.crs, scale: 500, projectName: "Sample", status: "Draft (synthetic test)" }).replace(/\r\n/g, "\n");
  };

  it("carries each symbol as a block inserted at its grid place, turned and sized to plot as the sheet prints it", () => {
    const doc = place(sampleDocument(), "s1", "gate", inside, { rotate: 30, size: 2 });
    const out = dxf(doc);
    expect(out).toContain("0\nSECTION\n2\nBLOCKS\n0\nBLOCK\n8\n0\n2\nFB_GATE\n");
    const insert = out.slice(out.indexOf("0\nINSERT\n"));
    expect(insert.startsWith("0\nINSERT\n8\nSYMBOLS\n2\nFB_GATE\n10\n500040.0000\n20\n600035.0000\n30\n0.0\n41\n1.000000\n42\n1.000000\n43\n1.000000\n50\n-30.0000\n")).toBe(true);
    expect(out).toContain("2\nSYMBOLS\n70\n0\n62\n7\n");
    // A dashed stroke is its dashes in the block; a paper mask has no R12 entity and is left out.
    expect((out.slice(out.indexOf("FB_GATE"), out.indexOf("ENDBLK")).match(/0\nPOLYLINE\n/g) ?? []).length).toBeGreaterThan(3);
  });

  it("writes the words beside it, and nothing while hidden or switched off", () => {
    const doc = place(sampleDocument(), "s1", "electric-post", inside);
    expect(dxf(doc)).toContain("8\nSYMBOL_WORDS\n");
    for (const d of [updatePlaced(doc, "s1", { hidden: true }), setPlacedShown(doc, false)]) {
      const out = dxf(d);
      expect(out).not.toContain("INSERT");
      expect(out).not.toContain("BLOCKS");
      expect(out).not.toContain("SYMBOLS");
    }
  });
});

describe("checks, History and the Points tab", () => {
  it("says how many are placed by hand, one this version doesn't know, and one off the drawing", () => {
    const doc = place(place(sampleDocument(), "s1", "electric-post", inside), "s2", "bench-mark", { point: pt("5").id });
    const f = plan(doc).findings;
    expect(f.find((x) => x.code === "SYMBOLS_BY_HAND")).toMatchObject({ severity: "information", blocks: [], message: "One symbol is placed by hand away from surveyed points." });
    const unknown = { ...doc, placedSymbols: { shown: true, items: [...doc.placedSymbols!.items, { ...doc.placedSymbols!.items[0]!, id: "s3", symbol: "hovercraft" }] } };
    expect(plan(unknown).findings.find((x) => x.code === "SYMBOL_UNKNOWN")?.message).toContain('"hovercraft"');
    expect(items(unknown, "sym:s3").length).toBeGreaterThan(0);
    const far = place(sampleDocument(), "s4", "electric-post", { e: 510000, n: 610000 });
    expect(plan(far).findings.find((x) => x.code === "SYMBOL_OUTSIDE")?.message).toBe("The electric post at E 510000.000, N 610000.000 is outside the sheet's drawing, so it doesn't print.");
    expect(plan(sampleDocument()).findings.some((x) => x.code.startsWith("SYMBOL"))).toBe(false);
  });

  it("says in History what was placed, moved, turned, hidden and removed", () => {
    const a = place(sampleDocument(), "s1", "electric-post", inside);
    const words = (x: SurveyDocument, y: SurveyDocument) => compareDocuments(x, y, SAMPLE_POINTS).map((c) => c.text);
    expect(words(sampleDocument(), a)).toContain("Electric post placed at E 500040.000, N 600035.000.");
    const b = updatePlaced(a, "s1", { at: { point: pt("4").id }, rotate: 15 });
    expect(words(a, b)).toEqual(expect.arrayContaining(["Electric post moved from E 500040.000, N 600035.000 to point 4.", "Electric post at point 4 is turned or sized differently."]));
    expect(words(b, updatePlaced(b, "s1", { hidden: true }))).toContain("Electric post at point 4 is hidden.");
    expect(words(b, withoutPlaced(b, "s1"))).toContain("Electric post at point 4 removed.");
    expect(words(a, setPlacedShown(a, false))).toContain("The placed symbols are hidden: they stay in the plan, and don't print.");
  });

  it("lists a symbol against its point on the Points tab", () => {
    const doc = place(sampleDocument(), "s1", "bench-mark", { point: pt("5").id });
    expect(pointUses(doc, SAMPLE_POINTS).get(pt("5").id)?.map((u) => u.words)).toContain("Bench mark placed here");
  });
});

describe("after the review", () => {
  it("writes a bench mark's height from its point as it is now: moved to another point, or the point corrected", () => {
    const doc = place(sampleDocument(), "s1", "bench-mark", { point: pt("5").id });
    const words = (d: SurveyDocument, ps: readonly SurveyPoint[] = SAMPLE_POINTS) => items(d, "symw:s1", ps).map((t) => (t as SceneText).text);
    expect(words(doc)).toEqual(["22.90"]);
    expect(words(updatePlaced(doc, "s1", { at: { point: pt("4").id } }))).toEqual(["22.80"]);
    const corrected = withCorrections(SAMPLE_POINTS, [{ id: "c1", point: pt("5").id, e: pt("5").e, n: pt("5").n, z: 23.15, code: pt("5").code, was: { e: pt("5").e, n: pt("5").n, z: pt("5").z, code: pt("5").code }, restores: false, reason: "Wrong target height", by: null, at: "2026-12-01T09:00:00Z" }]);
    expect(words(doc, corrected)).toEqual(["23.15"]);
    // Words the surveyor types stay theirs; empty is none; left out, they're the usual ones again.
    expect(words(updatePlaced(doc, "s1", { words: "BM 1" }))).toEqual(["BM 1"]);
    expect(words(updatePlaced(doc, "s1", { words: "" }))).toEqual([]);
    expect(words(updatePlaced(updatePlaced(doc, "s1", { words: "BM 1" }), "s1", { words: undefined }))).toEqual(["22.90"]);
    expect(compareDocuments(doc, updatePlaced(doc, "s1", { words: "" }), SAMPLE_POINTS).map((c) => c.text)).toContain("Bench mark at point 5 has no words now.");
  });

  it("doesn't count a hidden symbol, or all while switched off, as a use of its point", () => {
    const doc = place(sampleDocument(), "s1", "bench-mark", { point: pt("5").id });
    const uses = (d: SurveyDocument) => (pointUses(d, SAMPLE_POINTS).get(pt("5").id) ?? []).filter((u) => u.entity === "sym:s1");
    expect(uses(doc)).toHaveLength(1);
    expect(uses(updatePlaced(doc, "s1", { hidden: true }))).toEqual([]);
    expect(uses(setPlacedShown(doc, false))).toEqual([]);
  });

  it("says when a symbol's point isn't in the project, rather than that it's off the drawing", () => {
    const doc = place(sampleDocument(), "s1", "bench-mark", { point: "00000000-0000-4000-8000-000000000777" });
    const f = plan(doc).findings.filter((x) => x.code.startsWith("SYMBOL"));
    expect(f.map((x) => x.code)).toEqual(["SYMBOL_POINT_GONE"]);
    expect(f[0]!.message).toBe("A bench mark stands at a point that isn't in this project any more, so it isn't drawn.");
  });

  it("draws a symbol across the line between two sheets on both, each its own part", () => {
    const several: SurveyDocument = { ...sampleDocument(), settings: { ...sampleDocument().settings, severalSheets: true as const, scale: 200 } };
    const fronts = plan(several).sheet.pages.filter((p) => p.role === "front");
    expect(fronts.length).toBeGreaterThan(1);
    // On the first sheet's right edge, where the second begins.
    const v = fronts[0]!.viewport!;
    const edgeE = v.centreE + (v.w / 2) * (v.scale / 1000);
    const doc = place(several, "s1", "bridge", { e: edgeE, n: v.centreN });
    const on = plan(doc).sheet.pages.filter((p) => p.role === "front" && p.items.some((i) => i.entity === "sym:s1"));
    expect(on.length).toBeGreaterThanOrEqual(2);
    expect(plan(doc).findings.some((x) => x.code === "SYMBOL_OUTSIDE")).toBe(false);
  });

  it("draws a symbol under the corners and marks, so a gate's paper never hides one", () => {
    const doc = place(sampleDocument(), "s1", "gate", { point: pt("5").id }, { size: 3 });
    const page = plan(doc).sheet.pages[0]!;
    const mask = page.items.findIndex((i) => i.entity === "sym:s1" && i.kind === "path" && i.fill === "paper");
    const corner = page.items.findIndex((i) => i.kind === "circle" && i.entity !== undefined && i.entity.endsWith(pt("5").id) && i.layer !== "SYMBOLS");
    expect(mask).toBeGreaterThanOrEqual(0);
    expect(corner).toBeGreaterThan(mask);
  });
});
