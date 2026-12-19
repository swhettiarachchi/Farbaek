/** The drawing tools, place by place, and what the panel shows of a line (stage 365, ADR 0373). SYNTHETIC points. */
import { describe, expect, it } from "vitest";
import { commonCodes } from "./codes";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "./document";
import { addPlace, canFinish, changedPieces, dimensionOffset, draftLines, DRAW_TOOLS, finishDraft, lineStyles, moveShape, nearestSide, refKey, refsOf, sidesOf, sideWords, snapMove, TOOL_KEYS, toolWords, usesOf, type Draft, type DrawTool, type Put } from "./hand-tools";
import type { Edited, Hand } from "./manual";
import type { SurveyPoint } from "./parcel";
import { snapPoints, snapSegments, SNAP_DEFAULTS } from "./snap";
import type { SheetPage, Viewport } from "./sheet/scene";
import { entitiesAt } from "./sheet/entities";
import { sameGround, sheetPoint, type View } from "./sheet/view-math";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null });
const POINTS = [at("1", 0, 0), at("2", 20, 0), at("3", 20, 20), at("4", 0, 20), at("5", -5, -10), at("6", 25, -10), at("7", -5, -6), at("8", 25, -6)];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const doc = (more: Partial<SurveyDocument> = {}): SurveyDocument =>
  surveyDocumentSchema.parse({
    ...emptyDocument(),
    codes: commonCodes(),
    lots: [{ id: "lotA", label: "A", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" }],
    roads: [{ id: "r1", name: "Temple Road", width: "none", edgeA: ["5", "6"].map(id), edgeB: ["7", "8"].map(id), start: "", end: "" }],
    ...more,
  });
let made = 0;
const hand: Hand = { points: POINTS, mint: () => `00000000-0000-4000-9000-${String(++made).padStart(12, "0")}`, follow: true };
const on = (n: string): Put => ({ id: id(n), name: n, e: POINTS.find((p) => p.pointId === n)!.e, n: POINTS.find((p) => p.pointId === n)!.n, how: "placed" });
const free = (e: number, n: number): Put => ({ name: "", e: 1000 + e, n: 2000 + n, how: "placed" });
const give = (tool: DrawTool, ...puts: Put[]) => {
  let r = { draft: { tool, places: [] } as Draft, finished: false, closed: false };
  for (const p of puts) r = addPlace(r.draft, p);
  return r;
};
const opts = { style: { layer: "WALLS" as const, code: "MW" }, closed: false, scale: 200 };
const ok = (r: Edited) => {
  if (!r.ok) throw new Error(r.problem);
  surveyDocumentSchema.parse(r.doc);
  return r;
};

describe("a tool, place by place", () => {
  it("a line goes on until it's finished: the last place again finishes it, the first again closes it", () => {
    expect(give("line", on("1"), on("1")).draft.places).toHaveLength(1);
    expect(canFinish(give("line", on("1")).draft)).toBe(false);
    expect(give("line", on("1"), free(5, 5), free(5, 5))).toMatchObject({ finished: true, closed: false });
    expect(give("line", on("1"), on("2"), on("3"), on("1"))).toMatchObject({ finished: true, closed: true });
    // With two places, the first again is the way back along the line, not a shape.
    expect(give("line", on("1"), on("2"), on("1"))).toMatchObject({ finished: false });
  });

  it("a rectangle and a curve finish on their third place, a point on its first", () => {
    expect(give("rectangle", free(0, 0), free(5, 0))).toMatchObject({ finished: false });
    expect(give("rectangle", free(0, 0), free(5, 0), free(5, 3))).toMatchObject({ finished: true, closed: true });
    expect(give("curve", free(0, 0), free(5, 2), free(10, 0))).toMatchObject({ finished: true, closed: false });
    expect(give("point", free(0, 0))).toMatchObject({ finished: true });
    expect(give("measure", free(0, 0), free(5, 2), free(10, 0), free(0, 0))).toMatchObject({ finished: false });
  });

  it("says what to do next at every step, and each tool has a key of its own", () => {
    for (const t of DRAW_TOOLS) for (const n of [0, 1, 2, 3]) expect(toolWords(t, n)).toMatch(/\.$/);
    expect(new Set(Object.values(TOOL_KEYS)).size).toBe(DRAW_TOOLS.length);
  });
});

describe("what a finished tool adds", () => {
  it("a line through a surveyed point and a place", () => {
    const r = ok(finishDraft(doc(), hand, give("line", on("1"), free(5, 5)).draft, opts));
    expect(r.doc.features).toHaveLength(1);
    expect(r.doc.features[0]).toMatchObject({ layer: "WALLS", code: "MW", closed: false });
    expect(r.doc.features[0]!.points[0]).toBe(id("1"));
  });

  it("a rectangle's four corners, square to its first side", () => {
    const r = ok(finishDraft(doc(), hand, give("rectangle", free(0, 0), free(6, 8), free(0, 8)).draft, opts));
    const sides = sidesOf(r.doc, POINTS, { owner: "feature", id: r.doc.features[0]!.id });
    expect(sides).toHaveLength(4);
    expect(sides[0]!.distance).toBeCloseTo(10, 3);
    expect(sides[2]!.distance).toBeCloseTo(10, 3);
    expect(((sides[1]!.bearing! - sides[0]!.bearing! + 540) % 180) - 0).toBeCloseTo(90, 1);
  });

  it("a dimension between two points, where its line was put", () => {
    const r = ok(finishDraft(doc(), hand, give("dimension", on("1"), on("2"), free(10, 2)).draft, opts));
    expect(r.doc.dimensions![0]).toMatchObject({ from: id("1"), to: id("2"), offset: 10 });
    expect(finishDraft(doc(), hand, give("dimension", on("1"), free(3, 3)).draft, opts)).toMatchObject({ ok: false });
    expect(dimensionOffset({ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 5, n: -1 }, 200)).toBe(-5);
    // Never on the line itself, and never further than the plan holds.
    expect(dimensionOffset({ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 5, n: 0.01 }, 200)).toBe(2);
    expect(dimensionOffset({ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 5, n: 500 }, 200)).toBe(40);
  });

  it("words and a point; a point where one is already says so", () => {
    expect(ok(finishDraft(doc(), hand, give("text", free(2, 2)).draft, { ...opts, words: "Well" })).doc.texts).toHaveLength(1);
    expect(finishDraft(doc(), hand, give("text", free(2, 2)).draft, opts)).toEqual({ ok: false, problem: "Type the words first." });
    expect(ok(finishDraft(doc(), hand, give("point", free(2, 2)).draft, { ...opts, label: "BM1" })).words).toContain("Point BM1");
    expect(finishDraft(doc(), hand, give("point", on("3")).draft, opts)).toEqual({ ok: false, problem: "Point 3 is already there." });
    expect(finishDraft(doc(), hand, give("measure", free(0, 0), free(1, 1)).draft, opts).ok).toBe(false);
  });
});

describe("what is drawn on the way", () => {
  it("the side to the pointer, the side that would close it, and a rectangle before it's finished", () => {
    expect(draftLines(give("line", free(0, 0), free(5, 0)).draft, { e: 1009, n: 2000 })).toMatchObject({ drawn: [[{ e: 1000 }, { e: 1005 }]], coming: [[{ e: 1005 }, { e: 1009 }]] });
    expect(draftLines(give("lot", free(0, 0), free(5, 0)).draft, { e: 1009, n: 2005 }).coming).toHaveLength(2);
    expect(draftLines(give("rectangle", free(0, 0), free(5, 0)).draft, { e: 1002, n: 2003 }).coming[0]).toEqual([{ e: 1005, n: 2000, name: "", how: "placed" }, { e: 1005, n: 2003 }, { e: 1000, n: 2003 }, { e: 1000, n: 2000, name: "", how: "placed" }]);
    expect(draftLines(give("curve", free(0, 0), free(5, 2)).draft, { e: 1010, n: 2000 }).coming[0]!.length).toBeGreaterThan(5);
    expect(draftLines(give("line", free(0, 0)).draft, null)).toEqual({ drawn: [], coming: [] });
    // A dimension line is shown where it would stand: beside its points, on the pointer's side.
    const dim: Draft = { tool: "dimension", places: [free(0, 0), free(10, 0)] };
    expect(draftLines(dim, { e: 1004, n: 2003 }).coming).toEqual([[expect.objectContaining({ e: 1000, n: 2000 }), { e: 1000, n: 2003 }, { e: 1010, n: 2003 }, expect.objectContaining({ e: 1010, n: 2000 })]]);
    expect(draftLines(dim, null)).toMatchObject({ drawn: [[{ e: 1000 }, { e: 1010 }]], coming: [] });
  });

  it("a side said as its length and bearing", () => {
    expect(sideWords({ e: 0, n: 0 }, { e: 3, n: 4 })).toBe("5.000 m at 036°52′12″");
    expect(sideWords({ e: 0, n: 0 }, { e: 0, n: 0 })).toBe("0.000 m");
  });
});

describe("what a new line can be, and where a dragged one lands", () => {
  it("the code list by what it means, the shape's own first, each on its layer, then the layers with no code", () => {
    const lines = lineStyles(commonCodes(), "line");
    expect(lines.find((x) => x.style.code === "MW")).toEqual({ key: "line:MW", words: "Masonry Wall (MW)", style: { layer: "WALLS", code: "MW" } });
    expect(lines.find((x) => x.style.code === "WF")!.style.layer).toBe("FENCES");
    expect(lineStyles(commonCodes(), "outline")[0]).toEqual({ key: "outline:P", words: "Permanent Building (P)", style: { layer: "BUILDINGS", code: "P" } });
    expect(lines.at(-1)!.style.code).toBe("");
    expect(new Set(lines.map((x) => x.key)).size).toBe(lines.length);
    // A code that is only a mark is never offered as a line.
    expect(lines.some((x) => x.style.code === "EP")).toBe(false);
  });

  it("a dragged line's own end lands on a point near it; with none near, the place it was held by lands", () => {
    const input = { points: snapPoints(doc(), POINTS), segments: [], switches: SNAP_DEFAULTS };
    const own = [{ e: 1003, n: 2003 }, { e: 1008, n: 2003 }];
    // Held by its middle: its first end comes within half a metre of point 1 and goes onto it.
    const r = snapMove(own, { e: 1005.5, n: 2003 }, { e: 1002.7, n: 2000.2 }, 0.5, input);
    expect(r.snap).toMatchObject({ kind: "point", words: "Point 1" });
    expect([r.dE, r.dN]).toEqual([-3, -3]);
    const open = snapMove(own, { e: 1005.5, n: 2003 }, { e: 1007, n: 2009 }, 0.5, input);
    expect([open.dE, open.dN]).toEqual([1.5, 6]);
  });
});

describe("what the panel shows", () => {
  it("a lot's sides in order with the closing one, a curve's marked", () => {
    const sides = sidesOf(doc(), POINTS, { owner: "lot", id: "lotA" });
    expect(sides.map((s) => `${s.from.name}-${s.to.name} ${s.distance} ${s.bearing}`)).toEqual(["1-2 20 90", "2-3 20 0", "3-4 20 270", "4-1 20 180"]);
    const bent = doc({ lots: [{ id: "lotA", label: "A", sup: "", points: ["1", "2", "3", "4"].map(id), note: "", arcs: [{ from: 3, to: 5 }] }] });
    expect(sidesOf(bent, POINTS, { owner: "lot", id: "lotA" }).map((s) => s.curved)).toEqual([true, false, false, true]);
  });

  it("where a point is used, and what a selection is", () => {
    const d = doc({ texts: [{ id: "t1", text: "Gate", at: id("1") }] });
    expect(usesOf(d, id("1")).map((u) => u.words)).toEqual(["lot A", '"Gate"']);
    expect(refsOf(d, "leg:lotA:2").map(refKey)).toEqual(["lot:lotA"]);
    expect(refsOf(d, "road:r1").map(refKey)).toEqual(["road-A:r1", "road-B:r1"]);
    expect(refsOf(d, "text:t1")).toEqual([]);
    expect(refsOf(d, "lot:gone")).toEqual([]);
    expect(refsOf(d, null)).toEqual([]);
  });

  it("a road moved with both its edges", () => {
    const r = ok(moveShape(doc(), hand, refsOf(doc(), "road:r1"), 0, -1));
    const [a, b] = [sidesOf(r.doc, POINTS, { owner: "road", id: "r1", edge: "A" }), sidesOf(r.doc, POINTS, { owner: "road", id: "r1", edge: "B" })];
    expect(a[0]!.distance).toBe(30);
    expect(b[0]!.distance).toBe(30);
    expect(r.words).toContain("both edges");
  });

  it("what a drag would change, and only that", () => {
    const d = doc();
    const r = ok(moveShape(d, hand, refsOf(d, "road:r1"), 1, 0));
    const pieces = changedPieces(snapSegments(d, POINTS), snapSegments(r.doc, POINTS));
    expect(pieces.map(([a, b]) => [a.e, a.n, b.e, b.n])).toEqual([[996, 1990, 1026, 1990], [996, 1994, 1026, 1994]]);
    expect(changedPieces(snapSegments(d, POINTS), snapSegments(d, POINTS))).toEqual([]);
  });

  it("the side under a tap, or none when the tap is too far from it", () => {
    const refs = refsOf(doc(), "lot:lotA");
    expect(nearestSide(doc(), POINTS, refs, { e: 1020.1, n: 2007 }, 0.5)).toMatchObject({ leg: 1 });
    expect(nearestSide(doc(), POINTS, refs, { e: 1010, n: 2010 }, 0.5)).toBeNull();
  });
});

describe("looking at the sheet while drawing", () => {
  const ink = { closed: false, width: 0.2, color: "ink", layer: "WALLS" } as const;
  const page = {
    widthMm: 210,
    heightMm: 297,
    items: [
      { kind: "path", points: [[0, 50], [100, 50]], ...ink, entity: "feature:wall" },
      { kind: "path", points: [[0, 50.5], [100, 50.5]], ...ink, layer: "BOUNDARY", entity: "lot:a" },
      { kind: "circle", cx: 50, cy: 50.2, r: 0.5, color: "ink", width: 0.1, layer: "POINTS", entity: "pt:p1" },
      { kind: "text", x: 80, y: 50, text: "Wall", size: 2, rotate: 90, weight: "regular", anchor: "start", font: "sans", color: "ink", layer: "TEXT", entity: "text:t1" },
    ],
  } as unknown as SheetPage;

  it("everything under a tap, nearest first, so the small thing on a line can be picked", () => {
    expect(entitiesAt(page, 50, 50.1, 2)).toEqual(["pt:p1", "feature:wall", "lot:a"]);
    expect(entitiesAt(page, 50, 50.1, 2, new Set(["BOUNDARY"]))).toEqual(["pt:p1", "feature:wall"]);
    // Words turned down the page are found along them, not across.
    expect(entitiesAt(page, 80.2, 53, 1)).toEqual(["text:t1"]);
    expect(entitiesAt(page, 83.5, 53, 1)).toEqual([]);
  });

  it("keeps the same ground under the pointer when the sheet lays itself out again, and the whole sheet when that's shown", () => {
    const was: Viewport = { x: 10, y: 10, w: 190, h: 180, scale: 200, centreE: 1000, centreN: 2000 };
    const now: Viewport = { ...was, scale: 500, centreE: 1010, centreN: 1995 };
    const view: View = [60, 60, 50, 70];
    const next = sameGround(view, was, now, page);
    const box = { left: 0, top: 0, width: 500, height: 700 };
    const ground = (v: View, p: Viewport, x: number, y: number) => {
      const [mx, my] = sheetPoint(v, box, x, y);
      return [p.centreE + ((mx - p.x - p.w / 2) * p.scale) / 1000, p.centreN - ((my - p.y - p.h / 2) * p.scale) / 1000];
    };
    for (const [x, y] of [[0, 0], [250, 350], [480, 100]] as const) {
      const [a, b] = [ground(view, was, x, y), ground(next, now, x, y)];
      expect(b[0]).toBeCloseTo(a[0]!, 6);
      expect(b[1]).toBeCloseTo(a[1]!, 6);
    }
    expect(sameGround([0, 0, 210, 297], was, now, page)).toEqual([0, 0, 210, 297]);
    // The title block under the drawing stays where it was.
    expect(sameGround([60, 220, 50, 60], was, now, page)).toEqual([60, 220, 50, 60]);
    expect(sameGround(view, was, { ...was }, page)).toBe(view);
  });
});
