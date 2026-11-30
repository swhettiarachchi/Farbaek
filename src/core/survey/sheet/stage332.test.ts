/**
 * Clitches, the ownership marks across a boundary (stage 332, ADR 0335), on SYNTHETIC points: a 20 m square lot X (1, 2, 3, 4, its
 * inside to the left of each leg), a wall along 1 to 2, a building (7, 8, 9, 10) inside it, a well at 11, and the land beyond 2 to 3
 * labelled as a neighbour's lot.
 */
import { describe, expect, it } from "vitest";
import { clitchLeg, clitchSays, clitchStroke, landOnSide, landsBeside, type Clitch } from "../clitch";
import { commonCodes } from "../codes";
import { compareDocuments } from "../compare";
import { emptyDocument, surveyDocumentSchema, usedPointIds, type SurveyDocument } from "../document";
import { writeDxf } from "../export/dxf";
import { computeLots } from "../lots";
import type { SurveyPoint } from "../parcel";
import { approvalHash, buildPlan } from "../view";
import { SYMBOL_R_MM } from "./draw";

const at = (pointId: string, e: number, n: number, code: string | null = null): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e, n, z: null, code });
const E0 = 500_000;
const N0 = 600_000;
const POINTS = [
  at("1", E0, N0),
  at("2", E0 + 20, N0),
  at("3", E0 + 20, N0 + 20),
  at("4", E0, N0 + 20),
  at("7", E0 + 5, N0 + 5),
  at("8", E0 + 12, N0 + 5),
  at("9", E0 + 12, N0 + 11),
  at("10", E0 + 5, N0 + 11),
  at("11", E0 + 15, N0 + 15, "Well"),
  // For the review's cases: a wall 0.2 m inside the west side, a curved wall, a building along the south side, two shots of one post.
  at("21", E0 + 0.2, N0 + 3),
  at("22", E0 + 0.2, N0 + 17),
  at("31", E0 + 3, N0 + 10),
  at("32", E0 + 10, N0 + 17),
  at("33", E0 + 17, N0 + 10),
  at("41", E0 + 5, N0 + 0.2),
  at("42", E0 + 12, N0 + 0.2),
  at("43", E0 + 12, N0 + 4),
  at("44", E0 + 5, N0 + 4),
  at("51", E0 + 19, N0 + 10),
  at("52", E0 + 19.003, N0 + 10),
];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const byId = new Map(POINTS.map((p) => [p.id, p]));
const WALL = { id: "wall", layer: "WALLS" as const, code: "MW", closed: false, points: [id("1"), id("2")] };
const HOUSE = { id: "house", layer: "BUILDINGS" as const, code: "P", closed: true, points: ["7", "8", "9", "10"].map(id) };
const doc = (more: Partial<SurveyDocument> = {}): SurveyDocument =>
  surveyDocumentSchema.parse({
    ...emptyDocument(),
    codes: commonCodes(),
    lots: [{ id: "lotX", label: "X", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" }],
    features: [WALL, HOUSE],
    adjoining: [{ id: "adj", text: "Lot 7 in Plan No. 25/2016", lot: "lotX", from: id("2"), to: id("3") }],
    ...more,
  });
const plan = (d: SurveyDocument) => buildPlan({ points: POINTS, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });
const items = (d: SurveyDocument) => plan(d).sheet.pages[0]!.items;
type Path = Extract<ReturnType<typeof items>[number], { kind: "path" }>;
const stroke = (d: SurveyDocument, cid: string) => items(d).find((i): i is Path => i.kind === "path" && i.entity === `clitch:${cid}`);
/** The page's y of the side 1 to 2, the lot's bottom on the page. */
const southY = (d: SurveyDocument) => {
  const side = items(d).find((i): i is Path => i.kind === "path" && i.entity === "lot:lotX")!;
  return Math.max(...side.points.map((p) => p[1]));
};

const half = (more: Partial<Extract<Clitch, { kind: "half" }>> = {}): Clitch => ({ id: "c1", kind: "half", from: id("1"), to: id("2"), at: 0.5, side: "left", ...more });
const full = (more: Partial<Extract<Clitch, { kind: "full"; from: string }>> = {}): Clitch => ({ id: "c1", kind: "full", from: id("1"), to: id("2"), at: 0.5, ...more });

describe("a clitch as the plan keeps it", () => {
  it("is absent until the first, and a half always carries its side while a full or a well's never does", () => {
    expect("clitches" in doc()).toBe(false);
    expect(() => doc({ clitches: [half()] })).not.toThrow();
    expect(() => doc({ clitches: [{ id: "c1", kind: "half", from: id("1"), to: id("2"), at: 0.5 } as unknown as Clitch] })).toThrow();
    expect(() => doc({ clitches: [{ ...full(), side: "left" } as unknown as Clitch] })).toThrow();
    expect(() => doc({ clitches: [{ id: "w", kind: "half", point: id("11"), bearing: 0, side: "left" } as unknown as Clitch] })).toThrow();
    expect(() => doc({ clitches: [half({ to: id("1") })] })).toThrow();
    expect(() => doc({ clitches: [half(), full()] })).toThrow();
  });

  it("counts its points for the approval, which it changes", async () => {
    expect(usedPointIds(doc({ clitches: [{ id: "w", kind: "full", point: id("11"), bearing: 45 }] })).has(id("11"))).toBe(true);
    const hash = (d: SurveyDocument) => approvalHash({ document: d, crsId: "LOCAL", points: POINTS });
    expect(await hash(doc({ clitches: [half()] }))).not.toBe(await hash(doc()));
    expect(await hash(doc({ clitches: [half()] }))).not.toBe(await hash(doc({ clitches: [half({ side: "right" })] })));
  });

  it("stands on a building's side first, then a line, a lot's side, and nothing when its points aren't next to each other", () => {
    const d = doc();
    expect(clitchLeg(d, id("8"), id("7"))).toMatchObject({ kind: "building", layer: "BUILDINGS" });
    expect(clitchLeg(d, id("10"), id("7"))).toMatchObject({ kind: "building" });
    expect(clitchLeg(d, id("2"), id("1"))).toMatchObject({ kind: "line", layer: "WALLS", code: "MW" });
    expect(clitchLeg(d, id("4"), id("1"))).toMatchObject({ kind: "lot", layer: "BOUNDARY" });
    expect(clitchLeg(d, id("1"), id("3"))).toBeNull();
  });

  it("names the land on each side: the lot, the neighbour labelled beside the leg, or the side itself", () => {
    const d = doc();
    expect(landOnSide(d, byId, { from: id("1"), to: id("2"), at: 0.5 }, "left")).toEqual({ lot: "lotX" });
    expect(landOnSide(d, byId, { from: id("2"), to: id("1"), at: 0.5 }, "right")).toEqual({ lot: "lotX" });
    expect(landOnSide(d, byId, { from: id("1"), to: id("2"), at: 0.5 }, "right")).toBeNull();
    expect(landOnSide(d, byId, { from: id("2"), to: id("3"), at: 0.5 }, "right")).toEqual({ label: "Lot 7 in Plan No. 25/2016" });
    expect(clitchSays(d, POINTS, half())).toBe("A half clitch on the line from 1 to 2 (MW), on the side of lot X: it belongs to lot X.");
    expect(clitchSays(d, POINTS, half({ side: "right" }))).toBe("A half clitch on the line from 1 to 2 (MW), on the side of the land on the right looking from 1 to 2: it belongs to the land on the right looking from 1 to 2.");
    expect(clitchSays(d, POINTS, { id: "c2", kind: "full", from: id("2"), to: id("3"), at: 0.5 })).toBe('A full clitch on the line from 2 to 3: it belongs to lot X and the land labelled "Lot 7 in Plan No. 25/2016" together.');
  });
});

describe("a clitch on the sheet", () => {
  it("draws a half on its side of the line only, starting on the line, on its line's layer", () => {
    const d = doc({ clitches: [half()] });
    const s = stroke(d, "c1")!;
    expect(s.layer).toBe("WALLS");
    expect(s.points).toHaveLength(7);
    const y = southY(d);
    // Left of 1 to 2 (running east) is north: up the page, into lot X.
    expect(s.points[0]![1]).toBeCloseTo(y, 6);
    expect(s.points.slice(1).every((p) => p[1] < y)).toBe(true);
    const right = stroke(doc({ clitches: [half({ side: "right" })] }), "c1")!;
    expect(right.points.slice(1).every((p) => p[1] > y)).toBe(true);
  });

  it("keeps a half on the same land when its line's points are kept the other way round", () => {
    const d = doc({ clitches: [half({ from: id("2"), to: id("1"), side: "right" })] });
    expect(stroke(d, "c1")!.points.slice(1).every((p) => p[1] < southY(d))).toBe(true);
  });

  it("draws a full one across the line, its size on paper the same at any scale", () => {
    const tall = (d: SurveyDocument) => {
      const ys = stroke(d, "c1")!.points.map((p) => p[1]);
      return Math.max(...ys) - Math.min(...ys);
    };
    const d = doc({ clitches: [full()] });
    const s = stroke(d, "c1")!;
    expect(s.points).toHaveLength(13);
    const y = southY(d);
    expect(s.points.some((p) => p[1] < y - 0.1) && s.points.some((p) => p[1] > y + 0.1)).toBe(true);
    const at200 = doc({ clitches: [full()], settings: { ...doc().settings, scale: 200 } });
    expect(tall(at200)).toBeCloseTo(tall(d), 6);
    expect(tall(doc({ clitches: [full({ size: 2 })] }))).toBeCloseTo(tall(d) * 2, 6);
  });

  it("sits where along the line it's put, and turns its hooks the other way when asked", () => {
    const x = (d: SurveyDocument) => stroke(d, "c1")!.points[0]![0];
    const d = doc({ clitches: [half({ at: 0.25 })] });
    const lot = items(d).find((i): i is Path => i.kind === "path" && i.entity === "lot:lotX")!;
    const [x0, x1] = [Math.min(...lot.points.map((p) => p[0])), Math.max(...lot.points.map((p) => p[0]))];
    expect(x(d)).toBeCloseTo(x0 + (x1 - x0) * 0.25, 6);
    const hooks = (dd: SurveyDocument) => stroke(dd, "c1")!.points[3]![0] - stroke(dd, "c1")!.points[0]![0];
    expect(Math.sign(hooks(doc({ clitches: [half()] })))).toBe(-Math.sign(hooks(doc({ clitches: [half({ mirror: true })] }))));
  });

  it("is hidden with its line's layer, and isn't drawn when its line is gone", () => {
    const hidden = doc({ clitches: [half()], layers: { ...emptyDocument().layers, WALLS: { visible: false, locked: false } } });
    expect(stroke(hidden, "c1")).toBeUndefined();
    expect(stroke(doc({ clitches: [half()], features: [HOUSE] }), "c1")?.layer).toBe("BOUNDARY");
    expect(stroke(doc({ clitches: [half({ to: id("3") })] }), "c1")).toBeUndefined();
  });

  it("draws a well's across its rim, where its bearing points", () => {
    const d = doc({ clitches: [{ id: "c1", kind: "full", point: id("11"), bearing: 90 }] });
    const s = stroke(d, "c1")!;
    expect(s.layer).toBe("BOUNDARY_MARKS");
    const well = items(d).find((i) => i.kind === "circle" && i.entity === `pt:${id("11")}`) as Extract<ReturnType<typeof items>[number], { kind: "circle" }>;
    const mid = s.points[6]!;
    // Due east of the well's centre, on its rim.
    expect(mid[0] - well.cx).toBeCloseTo(SYMBOL_R_MM, 6);
    expect(mid[1]).toBeCloseTo(well.cy, 6);
  });

  it("draws the S from its centre out: a half is the full's half on its side", () => {
    const fullS = clitchStroke("full", [0, 0], [1, 0], [0, 1], 1);
    const halfS = clitchStroke("half", [0, 0], [1, 0], [0, 1], 1);
    expect(fullS[6]).toEqual([0, 0]);
    expect(halfS[0]).toEqual([0, 0]);
    expect(halfS.at(-1)![1]).toBeCloseTo(1, 9);
    expect(fullS[0]![1]).toBeCloseTo(-1, 9);
    expect(halfS.every((p, i) => Math.abs(p[0] - fullS[6 + i]![0]) < 1e-9 && Math.abs(p[1] - fullS[6 + i]![1]) < 1e-9)).toBe(true);
  });
});

describe("the checks on clitches", () => {
  const codes = (d: SurveyDocument) => plan(d).findings.map((f) => f.code);
  const finding = (d: SurveyDocument, code: string) => plan(d).findings.find((f) => f.code === code);

  it("stop the plan when a clitch's line or point is gone, or its well isn't one", () => {
    expect(finding(doc({ clitches: [half({ to: id("3") })] }), "CLITCH_NO_LINE")).toMatchObject({ severity: "error", blocks: ["export", "approval"], message: expect.stringContaining("1 to 3") });
    expect(finding(doc({ clitches: [half({ to: "00000000-0000-4000-8000-0000000000ff" })] }), "CLITCH_MISSING_POINT")).toMatchObject({ blocks: ["export", "approval"] });
    expect(finding(doc({ clitches: [{ id: "c1", kind: "full", point: id("7"), bearing: 0 }] }), "CLITCH_NOT_ON_WELL")).toMatchObject({ blocks: ["export", "approval"] });
    expect(codes(doc({ clitches: [half(), { id: "c2", kind: "full", point: id("11"), bearing: 0 }] })).filter((c) => c.startsWith("CLITCH"))).toEqual([]);
  });

  it("say a half on a building, and leave it half", () => {
    const d = doc({ clitches: [{ id: "c1", kind: "half", from: id("7"), to: id("8"), at: 0.5, side: "left" }] });
    expect(finding(d, "CLITCH_HALF_ON_BUILDING")).toMatchObject({ severity: "warning", blocks: [] });
    expect(stroke(d, "c1")!.points).toHaveLength(7);
    expect(d.clitches![0]!.kind).toBe("half");
  });

  it("hold the approval when two clitches on one line say different owners, and not when they say the same", () => {
    const opposite = doc({ clitches: [half(), half({ id: "c2", from: id("2"), to: id("1") })] });
    expect(finding(opposite, "CLITCHES_DISAGREE")).toMatchObject({ severity: "warning", blocks: ["approval"] });
    expect(codes(doc({ clitches: [half(), full({ id: "c2" })] }))).toContain("CLITCHES_DISAGREE");
    expect(codes(doc({ clitches: [half(), half({ id: "c2", from: id("2"), to: id("1"), side: "right", at: 0.3 })] }))).not.toContain("CLITCHES_DISAGREE");
  });

  it("say once that walls lettered small no longer get an S by themselves, until each wall has its clitch", () => {
    const ticks = { ...doc().settings, wallTicks: true as const };
    expect(finding(doc({ settings: ticks }), "WALLS_WITHOUT_CLITCH")).toMatchObject({ severity: "information", blocks: [] });
    expect(codes(doc({ settings: ticks, clitches: [half()] }))).not.toContain("WALLS_WITHOUT_CLITCH");
    expect(codes(doc())).not.toContain("WALLS_WITHOUT_CLITCH");
    // The S isn't drawn by itself: only the surveyor's clitch is.
    expect(items(doc({ settings: ticks })).some((i) => i.kind === "path" && i.entity === "feature:wall" && i.points.length === 9)).toBe(false);
  });
});

describe("a clitch in the DXF and the comparison", () => {
  const vertices = (d: SurveyDocument, layer: string) => {
    const dxf = writeDxf({ document: d, points: POINTS, lots: computeLots(POINTS, d.lots), crs: null, scale: 500, projectName: "Synthetic", status: "DRAFT" });
    const l = dxf.split(/\r?\n/).map((x) => x.trim());
    const out: [number, number][] = [];
    for (let i = 0; i + 5 < l.length; i++) if (l[i] === "VERTEX" && l[i + 2] === layer) out.push([Number(l[i + 4]), Number(l[i + 6])]);
    return out;
  };

  it("goes into the DXF on its line's layer, its half on the same side as on the sheet, as tall as on paper at the scale", () => {
    const before = vertices(doc(), "WALLS").length;
    const added = vertices(doc({ clitches: [half()] }), "WALLS").slice(before);
    expect(added).toHaveLength(7);
    expect(added[0]![1]).toBeCloseTo(N0, 6);
    expect(added.slice(1).every(([, n]) => n > N0)).toBe(true);
    // 0.85 of the small lettering (1.9 mm) at 1:500: 0.8075 m.
    expect(Math.max(...added.map(([, n]) => n)) - N0).toBeCloseTo(0.8075, 3);
    const well = vertices(doc({ clitches: [{ id: "c1", kind: "full", point: id("11"), bearing: 0 }] }), "BOUNDARY_MARKS").slice(vertices(doc(), "BOUNDARY_MARKS").length);
    expect(well).toHaveLength(13);
    expect(well[6]![1] - (N0 + 15)).toBeCloseTo((SYMBOL_R_MM * 500) / 1000, 6);
  });

  it("shows each clitch added, taken out, given another owner or drawn differently", () => {
    const said = (a: SurveyDocument, b: SurveyDocument) => compareDocuments(a, b, POINTS).map((c) => c.text);
    expect(said(doc(), doc({ clitches: [half()] }))).toContain("A half clitch on 1 to 2 was added.");
    expect(said(doc({ clitches: [half()] }), doc())).toContain("A half clitch on 1 to 2 was taken out.");
    expect(said(doc({ clitches: [half()] }), doc({ clitches: [full()] }))).toContain("A half clitch on 1 to 2 now says a different owner: it's a full clitch on 1 to 2.");
    expect(said(doc({ clitches: [half()] }), doc({ clitches: [half({ side: "right" })] }))).toContain("A half clitch on 1 to 2 now says a different owner: it's a half clitch on 1 to 2, on its right looking from 1 to 2.");
    expect(said(doc({ clitches: [half()] }), doc({ clitches: [half({ at: 0.3 })] }))).toContain("A half clitch on 1 to 2 is drawn differently now.");
  });
});

describe("the review's cases (stage 332)", () => {
  const WEST = { id: "west", layer: "WALLS" as const, code: "MW", closed: false, points: [id("21"), id("22")] };
  const westX = (d: SurveyDocument) => {
    const side = items(d).find((i): i is Path => i.kind === "path" && i.entity === "lot:lotX")!;
    return Math.min(...side.points.map((p) => p[0]));
  };
  const codes = (d: SurveyDocument) => plan(d).findings.map((f) => f.code);

  it("doesn't draw a clitch on a curve, and says so, rather than draw it on the chord", () => {
    const curve = { id: "curve", layer: "WALLS" as const, code: "MW", closed: false, points: ["31", "32", "33"].map(id), arcs: [{ from: 0, to: 2 }] };
    const d = doc({ features: [WALL, HOUSE, curve], clitches: [half({ from: id("31"), to: id("32") })] });
    expect(clitchLeg(d, id("31"), id("32"))).toMatchObject({ curved: true });
    expect(stroke(d, "c1")).toBeUndefined();
    expect(plan(d).findings.find((f) => f.code === "CLITCH_ON_CURVE")).toMatchObject({ severity: "error", blocks: ["export", "approval"] });
  });

  it("puts a wall's clitch on the lot's side only when the wall is drawn as that side", () => {
    // Drawn as the west side: its half starts on the side's line.
    const solid = doc({ features: [WALL, HOUSE, WEST], clitches: [half({ from: id("21"), to: id("22"), side: "right" })] });
    expect(stroke(solid, "c1")!.points[0]![0]).toBeCloseTo(westX(solid), 6);
    // Dashed, it's drawn as itself, 0.2 m inside: its half starts on it, east of the side, and stays east, into the lot.
    const dashed = doc({ features: [WALL, HOUSE, { ...WEST, dashed: true }], clitches: [half({ from: id("21"), to: id("22"), side: "right" })] });
    const s = stroke(dashed, "c1")!;
    expect(s.points[0]![0]).toBeGreaterThan(westX(dashed) + 0.1);
    expect(s.points.every((p) => p[0] >= s.points[0]![0] - 1e-9)).toBe(true);
  });

  it("crosses the boundary's line with a building's clitch where its side is drawn as the lot's", () => {
    const shed = { id: "shed", layer: "BUILDINGS" as const, code: "P", closed: true, points: ["41", "42", "43", "44"].map(id) };
    const d = doc({ features: [WALL, shed], clitches: [full({ from: id("41"), to: id("42") })] });
    const ys = stroke(d, "c1")!.points.map((p) => p[1]);
    expect(Math.min(...ys)).toBeLessThan(southY(d));
    expect(Math.max(...ys)).toBeGreaterThan(southY(d));
  });

  it("names each side by its side of the line when both are the same land", () => {
    // The house's side 7 to 8 stands 5 m inside lot X: both sides of it are the lot.
    const d = doc();
    expect(landOnSide(d, byId, { from: id("7"), to: id("8"), at: 0.5 }, "left")).toEqual({ lot: "lotX" });
    expect(landOnSide(d, byId, { from: id("7"), to: id("8"), at: 0.5 }, "right")).toEqual({ lot: "lotX" });
    expect(landsBeside(d, byId, { from: id("7"), to: id("8"), at: 0.5 }, "7", "8")).toEqual({ left: "the land on the left looking from 7 to 8", right: "the land on the right looking from 7 to 8" });
  });

  it("holds the approval when a wall drawn as the lot's side and the side itself carry clitches that disagree", () => {
    const side = { id: "c2", kind: "half" as const, from: id("4"), to: id("1"), at: 0.5, side: "left" as const };
    // 21 to 22 runs north along the west side; 4 to 1 runs south. The wall's half on its right (east, the lot) and the side's on its
    // left (east, the lot) agree; on its left (west) they don't.
    expect(codes(doc({ features: [WALL, HOUSE, WEST], clitches: [half({ from: id("21"), to: id("22"), side: "right" }), side] }))).not.toContain("CLITCHES_DISAGREE");
    expect(codes(doc({ features: [WALL, HOUSE, WEST], clitches: [half({ from: id("21"), to: id("22"), side: "left" }), side] }))).toContain("CLITCHES_DISAGREE");
  });

  it("says a clitch on two shots of one place has no line to cross", () => {
    const post = { id: "post", layer: "FENCES" as const, code: "WF", closed: false, points: [id("51"), id("52")] };
    const d = doc({ features: [WALL, HOUSE, post], clitches: [full({ from: id("51"), to: id("52") })] });
    expect(stroke(d, "c1")).toBeUndefined();
    expect(plan(d).findings.find((f) => f.code === "CLITCH_NO_LINE")?.message).toContain("in one place");
  });

  it("draws a well's rim in the DXF under its clitch", () => {
    const d = doc({ clitches: [{ id: "c1", kind: "full", point: id("11"), bearing: 0 }] });
    const dxf = writeDxf({ document: d, points: POINTS, lots: computeLots(POINTS, d.lots), crs: null, scale: 500, projectName: "Synthetic", status: "DRAFT" });
    expect(dxf.split(/\r?\n/).filter((l) => l.trim() === "CIRCLE")).toHaveLength(1);
  });
});
