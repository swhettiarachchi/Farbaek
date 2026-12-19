/**
 * Editing by hand beside corners that are worked out (stage 365, ADR 0373), on SYNTHETIC points: square corners, a meeting, a tape offset
 * and a reservation strip's. Each of these was a way to lose a point, move one nobody touched, or make a plan that couldn't be saved.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "./codes";
import { clitchLeg, onWell } from "./clitch";
import { cornerId, withConstructed, type ConstructedPoint } from "./construct";
import { drawnFindings } from "./drawn";
import { emptyDocument, surveyDocumentSchema, usedPointIds, type SurveyDocument } from "./document";
import { addLine, allLines, insertVertex, legCount, lineOf, moveLine, moveSide, placeVertex, putBack, removeEntity, removeSide, removeVertex, setDrawnAt, type Edited, type Hand } from "./manual";
import type { SurveyPoint } from "./parcel";
import { addStrip, stripFindings } from "./strips";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e, n, z: null, code: null });
const [E, N] = [500_000, 600_000];
// A lot 1-2-3-4, 20 m by 10 m. A wall 5-6 along the north axis. A box 7, (corner), 8 squared off that wall.
const POINTS = [at("1", E, N), at("2", E + 20, N), at("3", E + 20, N + 10), at("4", E, N + 10), at("5", E + 40, N), at("6", E + 40, N + 30), at("7", E + 40, N + 4), at("8", E + 46, N + 9), at("9", E + 46, N + 20), at("10", E + 30, N + 20)];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const S = cornerId(id("7"), id("8"));
const MEET = "00000000-0000-4000-a000-000000000001";
const square: ConstructedPoint = { id: S, kind: "square", from: id("7"), to: id("8"), ref: [id("5"), id("6")] };
const meet: ConstructedPoint = { id: MEET, kind: "meet", name: "M1", a: [id("1"), id("2")], b: [id("8"), id("9")] };

const base = (more: Partial<SurveyDocument> = {}): SurveyDocument =>
  surveyDocumentSchema.parse({
    ...emptyDocument(),
    codes: commonCodes(),
    lots: [{ id: "lotA", label: "A", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" }],
    features: [
      { id: "wall", layer: "WALLS", code: "MW", closed: false, points: ["5", "6"].map(id) },
      { id: "box", layer: "BUILDINGS", code: "P", closed: false, points: [id("7"), S, id("8"), id("9")] },
      { id: "run", layer: "FENCES", code: "WF", closed: false, points: [id("2"), MEET, id("10")] },
    ],
    constructed: [square, meet],
    ...more,
  });
let made = 0;
const hand = (follow = true): Hand => ({ points: POINTS, mint: () => `00000000-0000-4000-9000-${String(++made).padStart(12, "0")}`, follow });
const all = (d: SurveyDocument) => new Map(withConstructed(POINTS, d).map((p) => [p.id, p]));
const known = new Set(POINTS.map((p) => p.id));
const saves = (d: SurveyDocument) => {
  surveyDocumentSchema.parse(d);
  expect([...usedPointIds(d)].filter((x) => !known.has(x))).toEqual([]);
  const places = all(d);
  for (const l of allLines(d)) for (const p of lineOf(d, l)!.list) expect(places.has(p)).toBe(true);
};
const ok = (r: Edited) => {
  if (!r.ok) throw new Error(r.problem);
  saves(r.doc);
  return r;
};
const spots = (d: SurveyDocument, ids: readonly string[]) => ids.map((x) => all(d).get(x)!).map((p) => `${(p.e - E).toFixed(3)},${(p.n - N).toFixed(3)}`);
const pts = (d: SurveyDocument, f: string) => d.features.find((x) => x.id === f)!.points;
const BOX = { owner: "feature", id: "box" } as const;
const WALL = { owner: "feature", id: "wall" } as const;
const LOT = { owner: "lot", id: "lotA" } as const;

describe("a square corner", () => {
  it("stands where the test says it does", () => expect(spots(base(), [S])).toEqual(["46.000,4.000"]));

  it("is never the end of another line: the line gets its own point at the same place", () => {
    const r = ok(addLine(base(), hand(), [{ id: id("3") }, { id: S }], { layer: "WALLS", code: "MW", closed: false }));
    const line = r.doc.features.at(-1)!;
    expect(line.points).toHaveLength(2);
    expect(spots(r.doc, line.points)).toEqual(["20.000,10.000", "46.000,4.000"]);
    const mid = ok(addLine(base(), hand(), [{ id: id("3") }, { id: S }, { id: id("5") }], { layer: "WALLS", code: "MW", closed: false }));
    expect(spots(mid.doc, mid.doc.features.at(-1)!.points)).toEqual(["20.000,10.000", "46.000,4.000", "40.000,0.000"]);
    const put = ok(placeVertex(base(), hand(), WALL, 0, { id: S }));
    expect(spots(put.doc, pts(put.doc, "wall"))).toEqual(["46.000,4.000", "40.000,30.000"]);
  });

  it("stays where it is when a corner is added beside it, or the one beside it comes off", () => {
    for (const place of [{ e: E + 43, n: N + 4, how: "placed" as const }, { e: E + 43, n: N - 2, how: "placed" as const }]) {
      const r = ok(insertVertex(base(), hand(), BOX, 0, place));
      expect(pts(r.doc, "box")).toHaveLength(5);
      expect(spots(r.doc, pts(r.doc, "box"))[2]).toBe("46.000,4.000");
      expect(r.words).toContain("The square corner beside it stays where it was, drawn by hand now as D2.");
    }
    const off = ok(removeVertex(base(), hand(), BOX, 0));
    expect(spots(off.doc, pts(off.doc, "box"))).toEqual(["46.000,4.000", "46.000,9.000", "46.000,20.000"]);
    const side = ok(removeSide(base(), hand(), BOX, 0));
    expect(spots(side.doc, pts(side.doc, "box"))[0]).toBe("46.000,4.000");
  });

  it("never leaves a line of one point: a wall of three keeps its two", () => {
    const d = base({ features: [{ id: "box", layer: "BUILDINGS", code: "P", closed: false, points: [id("7"), S, id("8")] }, { id: "wall", layer: "WALLS", code: "MW", closed: false, points: ["5", "6"].map(id) }], constructed: [square] });
    expect(pts(ok(removeVertex(d, hand(), BOX, 0)).doc, "box")).toHaveLength(2);
    expect(pts(ok(removeSide(d, hand(), BOX, 0)).doc, "box")).toHaveLength(2);
    expect(ok(removeEntity(d, hand(), `pt:${id("7")}`)).doc.features.find((f) => f.id === "box")!.points).toHaveLength(2);
  });

  it("is worked out the same way when a point beside it moves, squared to the same wall, and goes back with it", () => {
    const r = ok(placeVertex(base(), hand(), BOX, 0, { e: E + 40, n: N + 5, how: "placed" }));
    expect(spots(r.doc, pts(r.doc, "box"))).toEqual(["40.000,5.000", "46.000,5.000", "46.000,9.000", "46.000,20.000"]);
    expect(r.doc.constructed!.find((c) => c.kind === "square")).toMatchObject({ ref: [id("5"), id("6")] });
    const back = ok(putBack(r.doc, hand(), r.doc.constructed!.find((c) => c.kind === "drawn")!.id));
    expect(pts(back.doc, "box")).toEqual([id("7"), S, id("8"), id("9")]);
    expect(spots(back.doc, [S])).toEqual(["46.000,4.000"]);
  });

  it("keeps the direction it was squared to when that wall moves away from it", () => {
    const r = ok(moveLine(base(), hand(), WALL, 3, 0));
    expect(spots(r.doc, pts(r.doc, "box"))[1]).toBe("46.000,4.000");
  });
});

describe("a point worked out from others", () => {
  it("takes a line alone, but never a lot's corner, a dimension line or words with it", () => {
    // The fence alone goes onto the meeting itself.
    const alone = ok(placeVertex(base(), hand(), WALL, 0, { id: MEET }));
    expect(pts(alone.doc, "wall")[0]).toBe(MEET);
    // A lot's corner that follows, and a dimension line, get a drawn point there: the plan still saves.
    const d = base({ features: [{ id: "wall", layer: "WALLS", code: "MW", closed: false, points: [id("3"), id("6")] }, { id: "run", layer: "FENCES", code: "WF", closed: false, points: [id("2"), MEET, id("10")] }], constructed: [meet], dimensions: [{ id: "dim1", from: id("3"), to: id("5"), offset: 3 }] });
    const r = ok(placeVertex(d, hand(), WALL, 0, { id: MEET }));
    const p = pts(r.doc, "wall")[0]!;
    expect(p).not.toBe(MEET);
    expect(r.doc.lots[0]!.points[2]).toBe(p);
    expect(spots(r.doc, [p])).toEqual(spots(r.doc, [MEET]));
    const alone2 = ok(placeVertex({ ...d, lots: [] }, hand(), WALL, 0, { id: MEET }));
    expect(alone2.doc.dimensions![0]!.from).toBe(pts(alone2.doc, "wall")[0]);
  });
});

describe("a reservation strip beside the lot", () => {
  const strip = () => {
    const r = addStrip(base({ features: [], constructed: undefined }), POINTS, { from: id("1"), to: id("2"), m: 1, source: "the old plan" });
    if ("problem" in r) throw new Error(r.problem);
    return surveyDocumentSchema.parse(r.document);
  };
  const drawn = (d: SurveyDocument) => stripFindings(d, withConstructed(POINTS, d)).filter((f) => f.code === "STRIP_NOT_DRAWN");

  it("starts with its corners a metre outside the posts", () => {
    const d = strip();
    expect(spots(d, d.lots[0]!.points)).toEqual(["0.000,-1.000", "20.000,-1.000", "20.000,10.000", "0.000,10.000"]);
  });

  it("has its corner worked out from the side beside it now, whatever was there before", () => {
    // Corner 3 off: the side from the post runs to 4, so the strip's corner stands on the line 4 to 2.
    const off = ok(removeVertex(strip(), hand(), LOT, 2));
    expect(off.doc.lots[0]!.points).toHaveLength(3);
    expect(spots(off.doc, [off.doc.lots[0]!.points[1]!])).toEqual(["22.000,-1.000"]);
    expect(drawn(off.doc)).toEqual([]);
    // A corner added on the side leaves it; dragged, the strip's corner follows.
    const on = ok(insertVertex(strip(), hand(), LOT, 1, { e: E + 20, n: N + 5, how: "placed" }));
    expect(spots(on.doc, [on.doc.lots[0]!.points[1]!])).toEqual(["20.000,-1.000"]);
    const moved = ok(placeVertex(on.doc, hand(), LOT, 2, { e: E + 21, n: N + 5, how: "placed" }));
    expect(spots(moved.doc, [moved.doc.lots[0]!.points[1]!])).toEqual(["19.800,-1.000"]);
  });

  it("never leans on a drawn point the lot has let go, and a lot that leans on one waits for the surveyor", () => {
    const moved = ok(placeVertex(strip(), hand(), LOT, 2, { e: E + 22, n: N + 10, how: "placed" }));
    const point = moved.doc.constructed!.find((c) => c.kind === "drawn")!.id;
    expect(drawnFindings(moved.doc, POINTS).map((f) => f.code)).toEqual(["LOT_CORNERS_DRAWN"]);
    for (const r of [ok(removeVertex(moved.doc, hand(), LOT, 2)), ok(removeEntity(moved.doc, hand(), `pt:${point}`))]) {
      expect((r.doc.constructed ?? []).some((c) => c.kind === "drawn")).toBe(false);
      expect(r.doc.constructed!.every((c) => c.kind !== "strip" || c.next !== point)).toBe(true);
      expect(drawn(r.doc)).toEqual([]);
      expect(drawnFindings(r.doc, POINTS)).toEqual([]);
    }
    // One saved before this was fixed is still caught.
    const old = { ...moved.doc, lots: [{ ...moved.doc.lots[0]!, points: moved.doc.lots[0]!.points.map((p) => (p === point ? id("3") : p)) }] };
    expect(drawnFindings(old, POINTS).map((f) => f.code)).toEqual(["LOT_CORNERS_DRAWN"]);
  });

  it("takes no corner on its own outer edge", () => {
    const r = insertVertex(strip(), hand(), LOT, 0, { e: E + 10, n: N - 1, how: "placed" });
    expect(r.ok ? "" : r.problem).toContain("reservation strip's outer edge");
  });
});

describe("figures put by hand beside a lot's sides", () => {
  const put = { "leg:lotA:0": { dx: 1, dy: 1 }, "leg:lotA:2": { dx: 5, dy: -3 }, "leg:lotA:3": { dx: 7, dy: 0 }, "lot:lotA": { dx: 2, dy: 2 } };
  it("stay with their own sides when a corner goes in or comes off", () => {
    const d = base({ labelOffsets: put });
    expect(ok(insertVertex(d, hand(), LOT, 0, { e: E + 10, n: N, how: "placed" })).doc.labelOffsets).toEqual({ "leg:lotA:3": { dx: 5, dy: -3 }, "leg:lotA:4": { dx: 7, dy: 0 }, "lot:lotA": { dx: 2, dy: 2 } });
    expect(ok(removeVertex(d, hand(), LOT, 2)).doc.labelOffsets).toEqual({ "leg:lotA:0": { dx: 1, dy: 1 }, "leg:lotA:2": { dx: 7, dy: 0 }, "lot:lotA": { dx: 2, dy: 2 } });
  });
});

describe("coordinates no grid has", () => {
  it("are refused as they're typed, wherever they're typed", () => {
    const first = ok(placeVertex(base(), hand(), LOT, 1, { e: E + 21, n: N, how: "typed" })).doc;
    const point = first.constructed!.find((c) => c.kind === "drawn")!.id;
    const far = { e: 412_345_678, n: N, how: "typed" as const };
    for (const r of [placeVertex(first, hand(), LOT, 1, far), placeVertex(base(), hand(), LOT, 1, far), insertVertex(base(), hand(), LOT, 1, far), setDrawnAt(first, point, far), addLine(base(), hand(), [{ id: id("1") }, far], { layer: "WALLS", code: "MW", closed: false })]) expect(r.ok ? "" : r.problem).toContain("too large for a survey's grid");
  });
});

describe("many edits, one after another", () => {
  it("always leave a plan that saves, with every clitch on a line and every strip drawn", () => {
    // The same edits every time: a small generator of its own.
    let seed = 20261219;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % 100_000) / 100_000;
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
    let done = 0;
    for (let run = 0; run < 60; run++) {
      const started = addStrip(base({ clitches: [{ id: "c1", kind: "full", from: id("5"), to: id("6"), at: 0.4 }, { id: "c2", kind: "full", from: id("3"), to: id("4"), at: 0.5 }] as SurveyDocument["clitches"], dimensions: [{ id: "dim1", from: id("3"), to: id("5"), offset: 3 }], texts: [{ id: "t1", text: "Drain", at: id("5"), along: id("6") }] }), POINTS, { from: id("1"), to: id("2"), m: 1, source: "the old plan" });
      if ("problem" in started) throw new Error(started.problem);
      let d = surveyDocumentSchema.parse(started.document);
      for (let step = 0; step < 12; step++) {
        const ref = pick(allLines(d));
        const line = lineOf(d, ref)!;
        const place = rnd() < 0.5 ? { id: pick([...all(d).keys()]) } : { e: E + rnd() * 50, n: N + rnd() * 30, how: "placed" as const };
        const h = hand(rnd() < 0.7);
        const r = pick([() => placeVertex(d, h, ref, Math.floor(rnd() * line.list.length), place), () => insertVertex(d, h, ref, Math.floor(rnd() * legCount(line)), place), () => removeVertex(d, h, ref, Math.floor(rnd() * line.list.length)), () => moveSide(d, h, ref, Math.floor(rnd() * legCount(line)), rnd() * 4 - 2, rnd() * 4 - 2), () => removeSide(d, h, ref, Math.floor(rnd() * legCount(line))), () => moveLine(d, h, ref, rnd() * 4 - 2, rnd() * 4 - 2), () => removeEntity(d, h, `pt:${pick([...all(d).keys()])}`)])();
        if (!r.ok) continue;
        done++;
        d = r.doc;
        saves(d);
        expect(stripFindings(d, withConstructed(POINTS, d)).filter((f) => f.code === "STRIP_NOT_DRAWN")).toEqual([]);
        for (const c of d.clitches ?? []) if (!onWell(c)) expect(clitchLeg(d, c.from, c.to), `run ${run}, step ${step}: ${r.words}`).not.toBeNull();
      }
    }
    expect(done).toBeGreaterThan(300);
  });
});
