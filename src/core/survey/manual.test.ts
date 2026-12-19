/**
 * Editing the plan by hand (stage 365, ADR 0373), on SYNTHETIC points: two 20 m square lots side by side that share the side 2 to 3, a wall
 * 5 to 6 inside the first, and a fence 2 to 7 that starts at their shared corner.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "./codes";
import { drawnByHand, withConstructed } from "./construct";
import { emptyDocument, pruneConstructed, surveyDocumentSchema, usedPointIds, type SurveyDocument } from "./document";
import { computeLots } from "./lots";
import { addDimension, addLine, addLot, addPoint, addWords, freeName, insertVertex, lineWords, moveLine, moveSide, moveSideOff, nameProblem, placeVertex, putBack, rectangleOn, removeEntities, removeEntity, removeSide, removeVertex, renameDrawn, setDrawnAt, setLeg, type Edited, type Hand } from "./manual";
import type { SurveyPoint } from "./parcel";
import { approvalHash } from "./view";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e, n, z: null, code: null });
const E0 = 500_000;
const N0 = 600_000;
const POINTS = [at("1", E0, N0), at("2", E0 + 20, N0), at("3", E0 + 20, N0 + 20), at("4", E0, N0 + 20), at("5", E0 + 4, N0 + 5), at("6", E0 + 16, N0 + 5), at("7", E0 + 20, N0 - 10), at("8", E0 + 40, N0), at("9", E0 + 40, N0 + 20)];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;

const PLAN: Partial<SurveyDocument> = {
  lots: [
    { id: "lotA", label: "A", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" },
    { id: "lotB", label: "B", sup: "", points: ["2", "8", "9", "3"].map(id), note: "" },
  ],
  features: [
    { id: "wall", layer: "WALLS", code: "MW", closed: false, points: ["5", "6"].map(id) },
    { id: "fence", layer: "FENCES", code: "WF", closed: false, points: ["2", "7"].map(id) },
  ],
  adjoining: [{ id: "adj1", text: "Land claimed by X", lot: "lotA", from: id("1"), to: id("2") }],
};
const doc = (more: Partial<SurveyDocument> = {}): SurveyDocument => surveyDocumentSchema.parse({ ...emptyDocument(), codes: commonCodes(), ...PLAN, ...more });

let made = 0;
const hand = (follow = true): Hand => ({ points: POINTS, mint: () => `00000000-0000-4000-9000-${String(++made).padStart(12, "0")}`, follow });
const ok = (r: Edited) => {
  if (!r.ok) throw new Error(r.problem);
  // Every edit leaves a plan that saves: it fits the schema, and every point it names is the survey's or drawn by hand.
  surveyDocumentSchema.parse(r.doc);
  const known = new Set(POINTS.map((p) => p.id));
  expect([...usedPointIds(r.doc)].filter((x) => !known.has(x))).toEqual([]);
  return r;
};
const problem = (r: Edited) => (r.ok ? `(it was done: ${r.words})` : r.problem);
const names = (d: SurveyDocument, ids: readonly string[]) => {
  const all = new Map(withConstructed(POINTS, d).map((p) => [p.id, p.pointId]));
  return ids.map((x) => all.get(x) ?? "?").join(" ");
};
const lot = (d: SurveyDocument, x: string) => d.lots.find((l) => l.id === x)!;
const line = (d: SurveyDocument, x: string) => d.features.find((f) => f.id === x)!;
const area = (d: SurveyDocument, x: string) => computeLots(withConstructed(POINTS, d), d.lots).lots.find((r) => r.lot.id === x)!.parcel!.areaM2;
const place = (d: SurveyDocument, name: string) => drawnByHand(d).find((p) => p.pointId === name)!;

const A = { owner: "lot", id: "lotA" } as const;
const WALL = { owner: "feature", id: "wall" } as const;
const FENCE = { owner: "feature", id: "fence" } as const;

describe("a corner put somewhere else", () => {
  it("is drawn by hand there, the survey keeps the point, and every line that meets there follows", () => {
    const r = ok(placeVertex(doc(), hand(), A, 1, { e: E0 + 21, n: N0, how: "placed" }));
    expect(names(r.doc, lot(r.doc, "lotA").points)).toBe("1 D1 3 4");
    // The shared corner stays shared: lot B and the fence go with it, so there is no gap between the lots.
    expect(names(r.doc, lot(r.doc, "lotB").points)).toBe("D1 8 9 3");
    expect(names(r.doc, line(r.doc, "fence").points)).toBe("D1 7");
    expect(r.doc.constructed).toEqual([expect.objectContaining({ kind: "drawn", name: "D1", of: id("2"), e: E0 + 21, n: N0, how: "placed" })]);
    expect(area(r.doc, "lotA") + area(r.doc, "lotB")).toBeCloseTo(800, 6);
    expect(area(r.doc, "lotA")).toBeCloseTo(410, 6);
    // The neighbour's words stay beside the same side.
    expect(names(r.doc, [r.doc.adjoining[0]!.from, r.doc.adjoining[0]!.to])).toBe("1 D1");
    expect(r.words).toBe("Corner 2 is drawn at D1 now, 1.00 m from where it was surveyed. Point 2 stays as it was measured. Lot B and the WF line moved with it.");
    expect(POINTS.find((p) => p.pointId === "2")).toMatchObject({ e: E0 + 20, n: N0 });
  });

  it("moves alone when joined lines don't follow, and says what stayed", () => {
    const r = ok(placeVertex(doc(), hand(false), A, 1, { e: E0 + 19, n: N0, how: "placed" }));
    expect(names(r.doc, lot(r.doc, "lotA").points)).toBe("1 D1 3 4");
    expect(names(r.doc, lot(r.doc, "lotB").points)).toBe("2 8 9 3");
    expect(r.words).toContain("Lot B and the WF line stay where they were.");
  });

  it("is the same drawn point when it's moved again, not a second one", () => {
    const first = ok(placeVertex(doc(), hand(), A, 1, { e: E0 + 21, n: N0, how: "placed" })).doc;
    const r = ok(placeVertex(first, hand(), { owner: "lot", id: "lotB" }, 0, { e: E0 + 22, n: N0 + 0.5, how: "placed" }));
    expect(r.doc.constructed).toHaveLength(1);
    expect(place(r.doc, "D1")).toMatchObject({ e: E0 + 22, n: N0 + 0.5 });
    expect(r.words).toContain("Corner D1 is moved, 1.12 m from where it was.");
  });

  it("splits from a drawn point only where it must: the line that moves gets its own, the others keep theirs", () => {
    const first = ok(placeVertex(doc(), hand(), A, 1, { e: E0 + 21, n: N0, how: "placed" })).doc;
    const r = ok(placeVertex(first, hand(false), FENCE, 0, { e: E0 + 25, n: N0, how: "placed" }));
    expect(names(r.doc, line(r.doc, "fence").points)).toBe("D2 7");
    expect(names(r.doc, lot(r.doc, "lotA").points)).toBe("1 D1 3 4");
    // D2 stands in for the same surveyed point as D1 did.
    expect(r.doc.constructed!.map((c) => c.kind === "drawn" && c.of)).toEqual([id("2"), id("2")]);
  });

  it("goes onto another point of the plan, and the lines joined there go too", () => {
    const r = ok(placeVertex(doc(), hand(), A, 1, { id: id("7") }));
    expect(names(r.doc, lot(r.doc, "lotA").points)).toBe("1 7 3 4");
    expect(names(r.doc, lot(r.doc, "lotB").points)).toBe("7 8 9 3");
    expect(r.doc.constructed).toBeUndefined();
    // The fence already runs to 7 beside it: it would have no length, so it stays.
    expect(names(r.doc, line(r.doc, "fence").points)).toBe("2 7");
    expect(r.words).toContain("Corner 2 is now 7");
    expect(r.words).toContain("The WF line stays where it was.");
  });

  it("refuses the corner beside it, a locked layer and no move at all, and changes nothing", () => {
    const d = doc();
    const copy = structuredClone(d);
    expect(problem(placeVertex(d, hand(), A, 1, { id: id("3") }))).toContain("3 is already next to it");
    expect(problem(placeVertex(d, hand(), A, 1, { e: E0 + 20.0002, n: N0, how: "placed" }))).toBe("That's where it already is.");
    expect(problem(placeVertex(doc({ layers: { ...emptyDocument().layers, BOUNDARY: { visible: true, locked: true } } }), hand(), A, 1, { e: E0 + 22, n: N0, how: "placed" }))).toContain("locked");
    expect(d).toEqual(copy);
  });

  it("leaves a line on a locked layer where it is, and says so", () => {
    const locked = doc({ layers: { ...emptyDocument().layers, FENCES: { visible: true, locked: true } } });
    const r = ok(placeVertex(locked, hand(), A, 1, { e: E0 + 21, n: N0, how: "placed" }));
    expect(names(r.doc, line(r.doc, "fence").points)).toBe("2 7");
    expect(r.words).toContain("The WF line is on a locked layer, so it stays.");
  });

  it("is used where it was surveyed again when it's put back", () => {
    const moved = ok(placeVertex(doc(), hand(), A, 1, { e: E0 + 21, n: N0, how: "placed" })).doc;
    const r = ok(putBack(moved, hand(), moved.constructed![0]!.id));
    expect(r.doc.lots).toEqual(doc().lots);
    expect(r.doc.features).toEqual(doc().features);
    expect(r.doc.adjoining).toEqual(doc().adjoining);
    expect(r.doc.constructed).toBeUndefined();
    expect(r.words).toBe("Point 2 is used again, where it was surveyed.");
  });
});

describe("a whole line moved", () => {
  it("keeps its shape, moves alone, and leaves the surveyed points", () => {
    const r = ok(moveLine(doc(), hand(), WALL, 0.5, -1.2));
    const pts = line(r.doc, "wall").points.map((x) => drawnByHand(r.doc).find((p) => p.id === x)!);
    expect(pts.map((p) => [p.e, p.n])).toEqual([[E0 + 4.5, N0 + 3.8], [E0 + 16.5, N0 + 3.8]]);
    expect(r.words).toBe("The MW line is moved 1.30 m. 2 of its points are drawn by hand now: the surveyed points stay where they were measured.");
    // Moved again, the same two points move.
    const again = ok(moveLine(r.doc, hand(), WALL, 1, 0));
    expect(again.doc.constructed).toHaveLength(2);
    expect(again.words).toBe("The MW line is moved 1.00 m.");
  });

  it("never carries the boundary it stood on, whatever is set for joined lines", () => {
    const r = ok(moveLine(doc(), hand(true), FENCE, 2, 0));
    expect(r.doc.lots).toEqual(doc().lots);
    expect(r.words).toContain("Lot A and lot B stay where they were.");
  });

  it("takes its dimension and clitch with it, and leaves one another line still needs", () => {
    const d = doc({
      dimensions: [
        { id: "dim1", from: id("5"), to: id("6"), offset: 6 },
        { id: "dim2", from: id("5"), to: id("1"), offset: 6 },
      ],
      clitches: [{ id: "c1", kind: "half", side: "left", from: id("5"), to: id("6"), at: 0.25 }],
    });
    const r = ok(moveLine(d, hand(), WALL, 0, 1));
    const [x, y] = line(r.doc, "wall").points;
    expect(r.doc.dimensions![0]).toMatchObject({ from: x, to: y });
    expect(r.doc.clitches![0]).toMatchObject({ from: x, to: y, at: 0.25, side: "left" });
    // One end on the line and no other line there: it follows too.
    expect(r.doc.dimensions![1]).toMatchObject({ from: x, to: id("1") });
  });

  it("keeps its curves", () => {
    const d = doc({ features: [{ id: "bend", layer: "FENCES", code: "", closed: false, points: ["5", "6", "2"].map(id), arcs: [{ from: 0, to: 2 }] }] });
    expect(line(ok(moveLine(d, hand(), { owner: "feature", id: "bend" }, 3, 3)).doc, "bend").arcs).toEqual([{ from: 0, to: 2 }]);
  });
});

describe("one side moved", () => {
  it("takes its two ends, so the sides beside it turn to meet them, and the lot beside follows", () => {
    const r = ok(moveSide(doc(), hand(), A, 1, 1, 0));
    expect(names(r.doc, lot(r.doc, "lotA").points)).toBe("1 D1 D2 4");
    expect(names(r.doc, lot(r.doc, "lotB").points)).toBe("D1 8 9 D2");
    expect(area(r.doc, "lotA")).toBeCloseTo(420, 6);
    expect(area(r.doc, "lotB")).toBeCloseTo(380, 6);
  });

  it("moves square to itself by a typed distance, to its left looking along it", () => {
    // Side 1 to 2 runs east: its left is north, into the lot.
    const r = ok(moveSideOff(doc(), hand(), A, 0, 0.5));
    expect(area(r.doc, "lotA")).toBeCloseTo(390, 6);
    expect(place(r.doc, "D1")).toMatchObject({ e: E0, n: N0 + 0.5 });
  });
});

describe("a side given its length or bearing", () => {
  it("moves its far end along it, exactly", () => {
    const r = ok(setLeg(doc(), hand(), WALL, 0, { distance: 15.125 }));
    expect(place(r.doc, "D1")).toMatchObject({ e: E0 + 4 + 15.125, n: N0 + 5 });
    expect(names(r.doc, line(r.doc, "wall").points)).toBe("5 D1");
    expect(r.doc.constructed![0]).toMatchObject({ how: "leg", of: id("6") });
  });

  it("turns it to a bearing, and can keep the far end and move the near one", () => {
    const r = ok(setLeg(doc(), hand(), WALL, 0, { bearing: 0, distance: 10 }));
    expect(place(r.doc, "D1")).toMatchObject({ e: E0 + 4, n: N0 + 15 });
    const near = ok(setLeg(doc(), hand(), WALL, 0, { distance: 10 }, "from"));
    expect(names(near.doc, line(near.doc, "wall").points)).toBe("D1 6");
    expect(place(near.doc, "D1")).toMatchObject({ e: E0 + 6, n: N0 + 5 });
  });

  it("refuses what isn't a length", () => {
    expect(problem(setLeg(doc(), hand(), WALL, 0, { distance: 0 }))).toContain("between 0.001");
    expect(problem(setLeg(doc(), hand(), WALL, 0, { distance: Number.NaN }))).toContain("between 0.001");
    expect(problem(setLeg(doc(), hand(), WALL, 3, { distance: 4 }))).toContain("isn't on the plan");
  });
});

describe("points on and off a line", () => {
  it("adds one to a side, and what stood on the side stays where it was", () => {
    const d = doc({ clitches: [{ id: "c1", kind: "half", side: "right", from: id("2"), to: id("1"), at: 0.1 }] });
    const r = ok(insertVertex(d, hand(), A, 0, { e: E0 + 15, n: N0, how: "placed" }));
    expect(names(r.doc, lot(r.doc, "lotA").points)).toBe("1 D1 2 3 4");
    // The neighbour's words are beside the longer half; the clitch was 2 m from point 2, and still is, looking the same way.
    expect(names(r.doc, [r.doc.adjoining[0]!.from, r.doc.adjoining[0]!.to])).toBe("1 D1");
    expect(names(r.doc, [(r.doc.clitches![0] as { from: string }).from, (r.doc.clitches![0] as { to: string }).to])).toBe("2 D1");
    expect((r.doc.clitches![0] as { at: number }).at).toBeCloseTo(0.4, 9);
    expect(area(r.doc, "lotA")).toBeCloseTo(400, 6);
  });

  it("takes one off, and what stood on either side stands on the one they make", () => {
    const d = doc({ clitches: [{ id: "c1", kind: "half", side: "right", from: id("2"), to: id("1"), at: 0.1 }] });
    const r = ok(insertVertex(d, hand(), A, 0, { e: E0 + 15, n: N0, how: "placed" }));
    const off = ok(removeVertex(r.doc, hand(), A, 1));
    expect(off.doc.lots).toEqual(d.lots);
    expect(off.doc.adjoining).toEqual(d.adjoining);
    expect(off.doc.clitches![0]).toMatchObject({ from: id("2"), to: id("1") });
    expect((off.doc.clitches![0] as { at: number }).at).toBeCloseTo(0.1, 9);
    expect(off.doc.constructed).toBeUndefined();
    expect(off.words).toBe("D1 is taken off lot A.");
  });

  it("keeps the fewest points a line can have", () => {
    expect(problem(removeVertex(doc(), hand(), WALL, 0))).toContain("two points at least");
    expect(problem(removeVertex(doc({ lots: [{ id: "lotA", label: "A", sup: "", points: ["1", "2", "3"].map(id), note: "" }], adjoining: [] }), hand(), A, 0))).toContain("three corners at least");
  });

  it("takes one side off a line: shorter at its end, two lines in its middle, an outline opened", () => {
    const chain = { id: "w", layer: "WALLS" as const, code: "MW", closed: false, runsOn: "both" as const, points: ["1", "5", "6", "2", "8"].map(id) };
    const w = { owner: "feature", id: "w" } as const;
    const one = doc({ features: [chain] });
    expect(names(one, line(ok(removeSide(one, hand(), w, 0)).doc, "w").points)).toBe("5 6 2 8");
    expect(names(one, line(ok(removeSide(one, hand(), w, 3)).doc, "w").points)).toBe("1 5 6 2");
    const cut = ok(removeSide(one, hand(), w, 1));
    expect(cut.words).toBe("The side 5 to 6 is taken off the MW line. It's two lines now.");
    expect(cut.doc.features.map((f) => `${f.code} ${names(cut.doc, f.points)} ${f.runsOn}`)).toEqual(["MW 1 5 start", "MW 6 2 8 end"]);
    surveyDocumentSchema.parse(cut.doc);
    const house = doc({ features: [{ ...chain, closed: true, runsOn: undefined }] });
    const open = ok(removeSide(house, hand(), w, 1));
    expect(line(open.doc, "w").closed).toBe(false);
    expect(names(open.doc, line(open.doc, "w").points)).toBe("6 2 8 1 5");
    expect(names(house, line(ok(removeSide(house, hand(), w, 4)).doc, "w").points)).toBe("1 5 6 2 8");
    // A line with one side goes altogether, and a lot's boundary never loses one.
    const last = doc({ features: [{ ...chain, points: ["1", "5"].map(id) }] });
    expect(ok(removeSide(last, hand(), w, 0)).doc.features).toEqual([]);
    expect(problem(removeSide(doc(), hand(), A, 0))).toContain("has to close");
  });

  it("keeps the curves of a line that loses a side elsewhere, and draws the one it was part of straight", () => {
    const bend = { id: "w", layer: "FENCES" as const, code: "", closed: false, points: ["1", "5", "6", "2", "7", "8"].map(id), arcs: [{ from: 2, to: 4 }] };
    const w = { owner: "feature", id: "w" } as const;
    const d = doc({ features: [bend] });
    expect(line(ok(removeSide(d, hand(), w, 0)).doc, "w").arcs).toEqual([{ from: 1, to: 3 }]);
    expect(ok(removeSide(d, hand(), w, 1)).doc.features.map((f) => f.arcs)).toEqual([undefined, [{ from: 0, to: 2 }]]);
    const r = ok(removeSide(d, hand(), w, 2));
    expect(r.doc.features.map((f) => f.arcs)).toEqual([undefined, undefined]);
    expect(r.words).toContain("drawn straight now");
    const ring = doc({ features: [{ ...bend, closed: true }] });
    expect(line(ok(removeSide(ring, hand(), w, 0)).doc, "w").arcs).toEqual([{ from: 1, to: 3 }]);
  });

  it("moves a line's curves along, and says when one can't be kept", () => {
    const d = doc({ features: [{ id: "bend", layer: "FENCES", code: "", closed: false, points: ["1", "5", "6", "2", "7"].map(id), arcs: [{ from: 1, to: 3 }] }] });
    const bend = { owner: "feature", id: "bend" } as const;
    expect(line(ok(insertVertex(d, hand(), bend, 0, { e: E0 + 1, n: N0 + 1, how: "placed" })).doc, "bend").arcs).toEqual([{ from: 2, to: 4 }]);
    const broken = ok(insertVertex(d, hand(), bend, 1, { e: E0 + 8, n: N0 + 9, how: "placed" }));
    expect(line(broken.doc, "bend").arcs).toBeUndefined();
    expect(broken.words).toContain("drawn straight now");
    expect(line(ok(removeVertex(d, hand(), bend, 0)).doc, "bend").arcs).toEqual([{ from: 0, to: 2 }]);
  });
});

describe("drawing", () => {
  it("a line through a surveyed point and places on the sheet", () => {
    const r = ok(addLine(doc(), hand(), [{ id: id("4") }, { e: E0 + 3, n: N0 + 25, how: "placed" }, { e: E0 + 8.00049, n: N0 + 25, how: "leg" }], { layer: "DRAINS", code: "", closed: false }));
    const f = r.doc.features.at(-1)!;
    expect(r.entity).toBe(`feature:${f.id}`);
    expect(names(r.doc, f.points)).toBe("4 D1 D2");
    expect(place(r.doc, "D2").e).toBe(E0 + 8);
    expect(r.words).toBe("The drain is drawn through 3 points, 2 of them placed by hand.");
  });

  it("an outline closed by tapping its first point isn't given it twice", () => {
    const r = ok(addLine(doc(), hand(), [{ id: id("5") }, { id: id("6") }, { id: id("3") }, { id: id("5") }], { layer: "BUILDINGS", code: "H", closed: true }));
    expect(names(r.doc, r.doc.features.at(-1)!.points)).toBe("5 6 3");
  });

  it("a curve through three places, refused when they're straight", () => {
    const r = ok(addLine(doc(), hand(), [{ id: id("1") }, { e: E0 + 10, n: N0 - 3, how: "placed" }, { id: id("2") }], { layer: "ROADS", code: "", closed: false, curve: true }));
    expect(r.doc.features.at(-1)!.arcs).toEqual([{ from: 0, to: 2 }]);
    expect(problem(addLine(doc(), hand(), [{ id: id("1") }, { e: E0 + 10, n: N0, how: "placed" }, { id: id("2") }], { layer: "ROADS", code: "", closed: false, curve: true }))).toContain("one straight line");
  });

  it("a rectangle on a side, as deep as the third place", () => {
    const [a, b, c, d] = rectangleOn({ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 3, n: 4 })!;
    expect([a, b, c, d]).toEqual([{ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 10, n: 4 }, { e: 0, n: 4 }]);
    expect(rectangleOn({ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 3, n: 0 })).toBeNull();
  });

  it("a lot, with no label until the surveyor gives one", () => {
    const r = ok(addLot(doc(), hand(), [{ id: id("7") }, { id: id("8") }, { e: E0 + 40, n: N0 - 10, how: "typed" }]));
    const l = r.doc.lots.at(-1)!;
    expect(names(r.doc, l.points)).toBe("7 8 D1");
    expect(l.label).toBe("");
    expect(r.words).toContain("Give it its label");
    expect(problem(addLot(doc(), hand(), [{ id: id("7") }, { id: id("8") }]))).toContain("three corners");
  });

  it("a point by itself is kept until it's taken off, and one left by a removed line isn't", () => {
    const d = ok(addPoint(doc(), hand(), { e: E0 + 1, n: N0 + 1, how: "typed" }, "BM1")).doc;
    expect(pruneConstructed(d).constructed).toHaveLength(1);
    const drawn = ok(addLine(d, hand(), [{ e: E0, n: N0 + 30, how: "placed" }, { e: E0 + 5, n: N0 + 30, how: "placed" }], { layer: "WALLS", code: "", closed: false }));
    expect(drawn.doc.constructed).toHaveLength(3);
    const off = ok(removeEntity(drawn.doc, hand(), drawn.entity!));
    expect(off.doc.constructed!.map((c) => c.kind === "drawn" && c.name)).toEqual(["BM1"]);
    const pt = ok(removeEntity(off.doc, hand(), `pt:${off.doc.constructed![0]!.id}`));
    expect(pt.doc.constructed).toBeUndefined();
  });

  it("words start where they were put, on ground of their own", () => {
    const r = ok(addWords(doc(), hand(), { e: E0 + 10, n: N0 + 12, how: "placed" }, "  Cart track "));
    expect(r.doc.texts).toEqual([expect.objectContaining({ text: "Cart track" })]);
    expect(place(r.doc, "T1")).toMatchObject({ e: E0 + 10, n: N0 + 12 });
    expect(r.doc.labelOffsets[`text:${r.doc.texts![0]!.id}`]).toMatchObject({ slot: 0 });
    const gone = ok(removeEntity(r.doc, hand(), r.entity!));
    expect(gone.doc.texts).toBeUndefined();
    expect(gone.doc.constructed).toBeUndefined();
    expect(gone.doc.labelOffsets).toEqual({});
  });

  it("a dimension between a surveyed point and a drawn one, once", () => {
    const d = ok(addPoint(doc(), hand(), { e: E0 + 3, n: N0 + 4, how: "placed" })).doc;
    const p = d.constructed![0]!.id;
    const r = ok(addDimension(d, hand(), id("1"), p, 6));
    expect(r.words).toContain("5.00 m");
    expect(problem(addDimension(r.doc, hand(), p, id("1"), 6))).toContain("already has a dimension line");
  });
});

describe("a drawn point by itself", () => {
  const d = () => ok(placeVertex(doc(), hand(), A, 1, { e: E0 + 21, n: N0, how: "placed" })).doc;

  it("takes typed coordinates, and everything drawn to it follows", () => {
    const start = d();
    const r = ok(setDrawnAt(start, start.constructed![0]!.id, { e: E0 + 20.5, n: N0 + 0.25 }));
    expect(place(r.doc, "D1")).toMatchObject({ e: E0 + 20.5, n: N0 + 0.25 });
    expect(r.doc.constructed![0]).toMatchObject({ how: "typed", of: id("2") });
    expect(r.words).toContain("Lot A, lot B and the WF line follow it.");
  });

  it("takes another name, never a surveyed number or one that's taken", () => {
    const start = d();
    const p = start.constructed![0]!.id;
    expect(place(ok(renameDrawn(start, hand(), p, "2a")).doc, "2a").id).toBe(p);
    expect(problem(renameDrawn(start, hand(), p, "3"))).toContain("surveyed point's number");
    expect(problem(renameDrawn(start, hand(), id("3"), "X"))).toContain("keeps its number");
    expect(nameProblem(start, POINTS, "d1")).toContain("already called");
    expect(freeName(start, POINTS)).toBe("D2");
    expect(freeName(doc(), [...POINTS, at("d1", 0, 0)])).toBe("D2");
  });

  it("isn't a surveyed point: one of those is corrected on the Points step, never moved here", () => {
    expect(problem(setDrawnAt(doc(), id("2"), { e: 0, n: 0 }))).toContain("Points step");
  });
});

describe("taking things off", () => {
  it("a surveyed point comes off its lines and stays in the survey", () => {
    const r = ok(removeEntity(doc({ features: [{ id: "wall", layer: "WALLS", code: "MW", closed: false, points: ["5", "6", "3"].map(id) }] }), hand(), `pt:${id("6")}`));
    expect(names(r.doc, line(r.doc, "wall").points)).toBe("5 3");
    expect(r.words).toBe("Point 6 is taken off the MW line. The survey keeps the point.");
    expect(problem(removeEntity(doc(), hand(), `pt:${id("6")}`))).toContain("can't do without it");
    expect(problem(removeEntity(doc(), hand(), `pt:${id("9")}`.replace(id("9"), id("5"))))).toContain("The MW line can't do without it");
  });

  it("a lot goes with its neighbours' words, and a line with the clitch and the dimension only it carried", () => {
    const r = ok(removeEntity(doc(), hand(), "lot:lotA"));
    expect(r.doc.lots.map((l) => l.id)).toEqual(["lotB"]);
    expect(r.doc.adjoining).toEqual([]);
    const own = ok(moveLine(doc({ clitches: [{ id: "c1", kind: "full", from: id("5"), to: id("6"), at: 0.5 }], dimensions: [{ id: "dim1", from: id("5"), to: id("6"), offset: 6 }] }), hand(), WALL, 1, 1)).doc;
    const off = ok(removeEntity(own, hand(), "feature:wall"));
    expect(off.doc.clitches).toBeUndefined();
    expect(off.doc.dimensions).toBeUndefined();
    expect(off.doc.constructed).toBeUndefined();
    expect(off.words).toContain("1 dimension line and 1 clitch on it went with it.");
  });

  it("several at once are one edit, all or none", () => {
    const r = ok(removeEntities(doc(), hand(), ["feature:wall", "feature:fence", "adjoining:adj1"]));
    expect(r.doc.features).toEqual([]);
    expect(r.words).toBe("3 things are removed.");
    const locked = doc({ layers: { ...emptyDocument().layers, FENCES: { visible: true, locked: true } } });
    expect(problem(removeEntities(locked, hand(), ["feature:wall", "feature:fence"]))).toContain("locked");
  });

  it("the sheet's own parts aren't deleted", () => {
    expect(problem(removeEntity(doc(), hand(), "sheet:title"))).toContain("Sheet tab");
  });
});

describe("what a plan with drawn points is", () => {
  it("is approved whole: a drawn point's place is in what the approval covers", async () => {
    const d = ok(placeVertex(doc(), hand(), A, 1, { e: E0 + 21, n: N0, how: "placed" })).doc;
    const moved = ok(setDrawnAt(d, d.constructed![0]!.id, { e: E0 + 21, n: N0 + 0.001 })).doc;
    const hash = (x: SurveyDocument) => approvalHash({ document: x, crsId: "LOCAL", points: POINTS });
    expect(await hash(d)).not.toBe(await hash(moved));
    expect(await hash(d)).toBe(await hash(structuredClone(d)));
  });

  it("names its lines in words", () => {
    expect(lineWords(doc(), A)).toBe("lot A");
    expect(lineWords(doc(), WALL)).toBe("the MW line");
    expect(lineWords(doc({ features: [{ id: "h", layer: "BUILDINGS", code: "", closed: true, points: ["5", "6", "3"].map(id) }] }), { owner: "feature", id: "h" })).toBe("the building");
  });
});
