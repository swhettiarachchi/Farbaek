/**
 * A practising surveyor's conventions (stage 335, ADR 0338), on SYNTHETIC points: a 20 m square lot X (1, 2, 3, 4, its inside to the left
 * of each leg), a fence along 1 to 2 and a wall along 2 to 3.
 * - A line drawn double: a second line beside it, as he draws the reservation strip on each side of a road (the posts' line, and the
 *   strip's edge on the road's side).
 * - A wall the sketch draws as two lines, with an S on one of them, printed as one line with a half clitch on that side.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { compareDocuments } from "../compare";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "../document";
import { writeDxf } from "../export/dxf";
import { computeLots } from "../lots";
import type { SurveyPoint } from "../parcel";
import { readClitches, withSketchClitches } from "../sketchintel/clitch-reads";
import type { SketchClitch, SketchLine } from "../sketchintel/drawing";
import { buildPlan } from "../view";
import { doubleLine } from "./draw";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e, n, z: null, code: null });
const E0 = 500_000;
const N0 = 600_000;
const POINTS = [at("1", E0, N0), at("2", E0 + 20, N0), at("3", E0 + 20, N0 + 20), at("4", E0, N0 + 20)];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const FENCE = { id: "fence", layer: "FENCES" as const, code: "WF", closed: false, points: [id("1"), id("2")] };
const WALL = { id: "wall", layer: "WALLS" as const, code: "MW", closed: false, points: [id("2"), id("3")] };
const doc = (more: Partial<SurveyDocument> = {}): SurveyDocument =>
  surveyDocumentSchema.parse({ ...emptyDocument(), codes: commonCodes(), lots: [{ id: "lotX", label: "X", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" }], features: [FENCE, WALL], ...more });
const plan = (d: SurveyDocument) => buildPlan({ points: POINTS, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });
type Path = Extract<ReturnType<typeof plan>["sheet"]["pages"][number]["items"][number], { kind: "path" }>;
const paths = (d: SurveyDocument, entity: string) => plan(d).sheet.pages[0]!.items.filter((i): i is Path => i.kind === "path" && i.entity === entity);

describe("a line drawn double", () => {
  // 1 to 2 runs east: its right is south, outside lot X, toward a road.
  const fence = (side: "left" | "right", m = 0.3) => doc({ features: [{ ...FENCE, double: { side, m } }, WALL] });

  it("is absent until set, and keeps its side and distance", () => {
    expect("double" in doc().features[0]!).toBe(false);
    expect(fence("right").features[0]!.double).toEqual({ side: "right", m: 0.3 });
    expect(() => doc({ features: [{ ...FENCE, double: { side: "right", m: 0 } } as never, WALL] })).toThrow();
  });

  it("draws a second line beside it, on its side, as far off on paper as on the ground at the scale", () => {
    const single = paths(doc(), "feature:fence");
    const two = paths(fence("right"), "feature:fence");
    expect(two.length).toBe(single.length + 1);
    const second = two.at(-1)!;
    const scale = plan(fence("right")).sheet.scale!;
    // The fence is drawn as the lot's side, at the side's page y; south is down the page.
    const y = Math.max(...paths(doc(), "lot:lotX").flatMap((p) => p.points.map((q) => q[1])));
    expect(second.points[0]![1] - y).toBeCloseTo((0.3 * 1000) / scale, 6);
    expect(paths(fence("left"), "feature:fence").at(-1)!.points[0]![1] - y).toBeCloseTo(-(0.3 * 1000) / scale, 6);
  });

  it("meets itself at a corner where the two legs' second lines meet", () => {
    const corner = doubleLine([{ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 10, n: 10 }], false, { side: "left", m: 1 });
    expect(corner[0]).toEqual({ e: 0, n: 1 });
    expect(corner[1]!.e).toBeCloseTo(9, 9);
    expect(corner[1]!.n).toBeCloseTo(1, 9);
    expect(corner[2]).toEqual({ e: 9, n: 10 });
  });

  it("goes into the DXF beside the line, and shows in the comparison", () => {
    const vertices = (d: SurveyDocument) => {
      const l = writeDxf({ document: d, points: POINTS, lots: computeLots(POINTS, d.lots), crs: null, scale: 500, projectName: "Synthetic", status: "DRAFT" }).split(/\r?\n/).map((x) => x.trim());
      const out: [number, number][] = [];
      for (let i = 0; i + 6 < l.length; i++) if (l[i] === "VERTEX" && l[i + 2] === "FENCES") out.push([Number(l[i + 4]), Number(l[i + 6])]);
      return out;
    };
    const added = vertices(fence("right")).slice(vertices(doc()).length);
    expect(added).toEqual([
      [E0, N0 - 0.3],
      [E0 + 20, N0 - 0.3],
    ]);
    expect(compareDocuments(doc(), fence("right"), POINTS).map((c) => c.text)).toContain("1 line is drawn double differently now, or no longer.");
  });

  it("has a full clitch on it span both its lines", () => {
    const d = doc({ features: [{ ...FENCE, double: { side: "right", m: 0.3 } }, WALL], clitches: [{ id: "c1", kind: "full", from: id("1"), to: id("2"), at: 0.5 }] });
    const ys = paths(d, "clitch:c1")[0]!.points.map((p) => p[1]);
    const scale = plan(d).sheet.scale!;
    const y = Math.max(...paths(doc(), "lot:lotX").flatMap((p) => p.points.map((q) => q[1])));
    const gap = (0.3 * 1000) / scale;
    // Centred between the two lines, reaching past both.
    expect((Math.max(...ys) + Math.min(...ys)) / 2).toBeCloseTo(y + gap / 2, 6);
    expect(Math.min(...ys)).toBeLessThan(y);
    expect(Math.max(...ys)).toBeGreaterThan(y + gap);
  });
});

describe("a wall the sketch draws as two lines, with an S on one of them", () => {
  const line = (points: string[], style: SketchLine["style"]): SketchLine => ({ id: `l${points.join("")}`, file: "s.jpg", points, label: "MW", style, closes: false, certain: true, reads: 3 });
  const read = (r: number, more: Partial<SketchClitch> = {}): SketchClitch => ({ id: `k${r}`, file: "s.jpg", from: "2", to: "3", kind: "full", side: "outside", along: "middle", certain: true, read: r, ...more });
  const sketched = (style: SketchLine["style"], reads: SketchClitch[]) =>
    doc({ sketch: { model: "claude-opus-5-5", readAt: "2026-12-01T09:00:00Z", files: ["s.jpg"], readings: [], unreadable: [], drawing: { lines: [line(["2", "3"], style)], symbols: [], areas: [], clitches: reads } } });

  it("is printed with a half clitch on the side of the line the S is drawn on, drawn as sketched when the reads agree", () => {
    const d = sketched("double", [read(1), read(2), read(3)]);
    const [r] = readClitches(d, POINTS);
    expect(r!.offers).toEqual([expect.objectContaining({ kind: "half", side: "right", reads: 3 })]);
    expect(r!.evidence).toContain("The sketch draws this wall as two lines with an S on one of them: your plans print such a wall as one line with a half clitch on the side of the line the S is drawn on.");
    // 2 to 3 runs north: its right is east, outside lot X.
    expect(withSketchClitches(d, POINTS).document.clitches).toEqual([expect.objectContaining({ kind: "half", side: "right" })]);
  });

  it("offers full or a half on either side, never drawn, when the reads didn't say which line the S is on (review of stage 335)", () => {
    const d = sketched("double", [read(1, { side: "none" }), read(2, { kind: "unsure", side: "unsure" })]);
    const [r] = readClitches(d, POINTS);
    expect(r!.offers.map((o) => `${o.kind}:${o.side ?? ""}`).sort()).toEqual(["full:", "half:left", "half:right"]);
    expect(r!.clear).toBe(false);
  });

  it("keeps an S across both lines full: a shared wall", () => {
    const d = sketched("double", [read(1, { side: "across" }), read(2, { side: "across" })]);
    expect(readClitches(d, POINTS)[0]!.offers).toEqual([expect.objectContaining({ kind: "full" })]);
  });

  it("finds the wall drawn double across a number the sketch couldn't read", () => {
    const d = doc({ sketch: { model: "claude-opus-5-5", readAt: "2026-12-01T09:00:00Z", files: ["s.jpg"], readings: [], unreadable: [], drawing: { lines: [{ ...line(["?", "2", "3"], "double"), id: "l7" }], symbols: [], areas: [], clitches: [read(1), read(2)] } } });
    expect(readClitches(d, POINTS)[0]!.offers).toEqual([expect.objectContaining({ kind: "half", side: "right" })]);
  });

  it("never turns a building's S into a half: a building takes a full clitch", () => {
    const house = { id: "house", layer: "BUILDINGS" as const, code: "P", closed: true, points: ["1", "2", "3", "4"].map(id) };
    const d = doc({ features: [house], sketch: { model: "claude-opus-5-5", readAt: "2026-12-01T09:00:00Z", files: ["s.jpg"], readings: [], unreadable: [], drawing: { lines: [{ ...line(["1", "2", "3", "4"], "double"), id: "l8", closes: true }], symbols: [], areas: [], clitches: [read(1), read(2)] } } });
    const [r] = readClitches(d, POINTS);
    expect(r!.offers).toEqual([expect.objectContaining({ kind: "full" })]);
    expect(r!.clear).toBe(true);
  });

  it("leaves a full S on a line the sketch draws single as a full clitch", () => {
    const d = sketched("single", [read(1, { side: "none" }), read(2, { side: "none" })]);
    expect(readClitches(d, POINTS)[0]!.offers).toEqual([expect.objectContaining({ kind: "full" })]);
  });
});

describe("the review's cases for lines drawn double (stage 335)", () => {
  it("draws the second line beside the line as printed, when a wall is drawn as the lot's side", () => {
    // A wall 0.15 m inside lot X's east side, printed on that side, its second line 0.3 m to its right (east, outside).
    const pts = [...POINTS, at("5", E0 + 19.85, N0 + 2), at("6", E0 + 19.85, N0 + 18)];
    const wall = { id: "inner", layer: "WALLS" as const, code: "MW", closed: false, points: [pts[4]!.id, pts[5]!.id], double: { side: "right" as const, m: 0.3 } };
    const d = surveyDocumentSchema.parse({ ...doc(), features: [FENCE, wall] });
    const view = buildPlan({ points: pts, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });
    const items = view.sheet.pages[0]!.items.filter((i): i is Path => i.kind === "path");
    const lotX = Math.max(...items.filter((i) => i.entity === "lot:lotX").flatMap((i) => i.points.map((q) => q[0])));
    const second = items.filter((i) => i.entity === "feature:inner").at(-1)!;
    expect(second.points[0]![0] - lotX).toBeCloseTo((0.3 * 1000) / view.sheet.scale!, 6);
  });

  it("is never bent or crossed over by two shots of one post, and cuts across a sharp turn", () => {
    const line = (...xy: [number, number][]) => xy.map(([e, n]) => ({ e, n }));
    // Two shots 12 cm apart, a little off the line: one straight second line, 0.3 m away all along.
    const shots = doubleLine(line([0, 0], [10, 0], [9.88, 0.01], [20, 0]), false, { side: "left", m: 0.3 });
    expect(shots.every((q) => Math.abs(q.n - 0.3) < 0.002)).toBe(true);
    // The same point twice: no bulge.
    expect(doubleLine(line([0, 0], [10, 0], [10, 0], [20, 0]), false, { side: "left", m: 0.3 }).every((q) => Math.abs(q.n - 0.3) < 1e-9)).toBe(true);
    // A turn back of 150 degrees: cut across, both parallels 0.3 m off.
    const sharp = doubleLine(line([0, 0], [10, 0], [0, 5.77]), false, { side: "right", m: 0.3 });
    expect(sharp).toHaveLength(4);
    // Too short to draw beside.
    expect(doubleLine(line([0, 0], [0.1, 0]), false, { side: "left", m: 0.3 })).toEqual([]);
  });
});
