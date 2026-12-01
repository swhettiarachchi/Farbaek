/**
 * Reservation strips, and neighbours left off (stage 336, ADR 0339), on SYNTHETIC points: a 20 m square lot X (1, 2, 3, 4, its inside to
 * the left of each leg) whose side 1 to 2 faces a road, with a fence on its posts along 1 to 2.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { compareDocuments } from "../compare";
import { emptyDocument, surveyDocumentSchema, usedPointIds, type SurveyDocument } from "../document";
import { writeDxf } from "../export/dxf";
import type { SurveyPoint } from "../parcel";
import { addStrip, removeStrip, withStripWidth } from "../strips";
import { withConstructed } from "../construct";
import { applySketch } from "../sketchintel/apply";
import { interpretSketch } from "../sketchintel/interpret";
import type { SketchDrawing } from "../sketchintel/drawing";
import { buildPlan } from "../view";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e, n, z: null, code: null });
const E0 = 500_000;
const N0 = 600_000;
const POINTS = [at("1", E0, N0), at("2", E0 + 20, N0), at("3", E0 + 20, N0 + 20), at("4", E0, N0 + 20)];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const FENCE = { id: "fence", layer: "FENCES" as const, code: "WF", closed: false, points: [id("1"), id("2")] };
const doc = (more: Partial<SurveyDocument> = {}): SurveyDocument =>
  surveyDocumentSchema.parse({ ...emptyDocument(), codes: commonCodes(), lots: [{ id: "lotX", label: "X", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" }], features: [FENCE], ...more });
const plan = (d: SurveyDocument) => buildPlan({ points: POINTS, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });
const strip = (m = 0.3, d = doc()) => {
  const r = addStrip(d, POINTS, { from: id("1"), to: id("2"), m, source: "Plan No. 25/2016" });
  if ("problem" in r) throw new Error(r.problem);
  return r;
};

describe("a reservation strip along a lot's side", () => {
  it("runs the lot to the strip's outer edge, its extent including the strip", () => {
    const { document: d } = strip(0.3);
    const lot = plan(d).lots.lots[0]!;
    // 20 m by 20.3 m: the strip is south of 1 to 2, outside the lot.
    expect(lot.parcel!.areaM2).toBeCloseTo(406, 6);
    expect(plan(doc()).lots.lots[0]!.parcel!.areaM2).toBeCloseTo(400, 6);
    expect(d.strips).toEqual([expect.objectContaining({ lot: "lotX", from: id("1"), to: id("2"), m: 0.3, label: "Res. for Drain", source: "Plan No. 25/2016" })]);
    // The lot's corners there are the strip's, worked out, named after their posts.
    expect(d.lots[0]!.points).toEqual([d.strips![0]!.corners[0], d.strips![0]!.corners[1], id("3"), id("4")]);
    expect(d.constructed!.map((c) => c.kind === "square" ? "" : c.name)).toEqual(["1'", "2'"]);
  });

  it("is said, never stops the plan, and counts its posts for the approval", () => {
    const { document: d } = strip(0.3);
    const f = plan(d).findings.find((x) => x.code === "STRIP_CORNERS")!;
    expect(f).toMatchObject({ severity: "information", blocks: [] });
    expect(f.message).toBe("Lot X runs to the outer edge of its strip along 1 to 2 (Res. for Drain), 0.30 m outside the posts, from Plan No. 25/2016: its corners 1' and 2' there are worked out from that width, not surveyed.");
    expect(plan(d).blocksExport).toEqual([]);
    expect([id("1"), id("2")].every((x) => usedPointIds(d).has(x))).toBe(true);
  });

  it("draws the posts' line inside the strip and its words outside its outer edge", () => {
    const { document: d, id: sid } = strip(0.3);
    const items = plan(d).sheet.pages[0]!.items;
    const mine = items.filter((i) => i.entity === `strip:${sid}`);
    const line = mine.find((i) => i.kind === "path")!;
    const words = mine.find((i) => i.kind === "text")!;
    expect(words.kind === "text" && words.text).toBe("Res. for Drain");
    // The lot's side is drawn at the outer edge, south of the posts' line: down the page; the words lower still.
    const lotY = Math.max(...items.filter((i) => i.kind === "path" && i.entity === "lot:lotX").flatMap((i) => (i.kind === "path" ? i.points.map((p) => p[1]) : [])));
    const postsY = line.kind === "path" ? line.points[0]![1] : 0;
    expect(lotY).toBeGreaterThan(postsY);
    expect(words.kind === "text" && words.y).toBeGreaterThan(lotY);
  });

  it("changes width by its corners, and comes off leaving the lot on its posts exactly", () => {
    const { document: d, id: sid } = strip(0.3);
    expect(plan(withStripWidth(d, sid, 0.5)).lots.lots[0]!.parcel!.areaM2).toBeCloseTo(410, 6);
    const off = removeStrip(d, sid);
    expect(off.lots[0]!.points).toEqual(doc().lots[0]!.points);
    expect("strips" in off).toBe(false);
    expect("constructed" in off).toBe(false);
  });

  it("is refused where it can't be drawn, and said when its lot's side is gone", () => {
    expect(addStrip(doc(), POINTS, { from: id("1"), to: id("3"), m: 0.3, source: "deed" })).toEqual({ problem: "Those two points aren't next to each other on a lot's side." });
    expect(addStrip(doc(), POINTS, { from: id("1"), to: id("2"), m: 0.3, source: " " })).toEqual({ problem: "Say where the width is from: the old plan or the deed." });
    const { document: d } = strip(0.3);
    expect(addStrip(d, POINTS, { from: id("2"), to: id("3"), m: 0.3, source: "deed" })).toEqual({ problem: "A strip already ends at one of those corners: two strips meeting at one corner aren't drawn." });
    const broken = { ...d, lots: [] };
    expect(plan(broken).findings.find((x) => x.code === "STRIP_NOT_DRAWN")).toMatchObject({ blocks: ["export", "approval"] });
  });

  it("goes into the DXF and the comparison", () => {
    const { document: d } = strip(0.3);
    const dxf = writeDxf({ document: d, points: withConstructed(POINTS, d), lots: plan(d).lots, crs: null, scale: 500, projectName: "Synthetic", status: "DRAFT" });
    expect(dxf.split(/\r?\n/).map((l) => l.trim())).toContain("Res. for Drain");
    expect(compareDocuments(doc(), d, POINTS).map((c) => c.text)).toContain("A reservation strip along 1 to 2 was added, 0.30 m wide, from Plan No. 25/2016: the lot runs to its outer edge.");
    expect(compareDocuments(d, withStripWidth(d, d.strips![0]!.id, 0.4), POINTS).map((c) => c.text)).toContain("The reservation strip along 1 to 2 is 0.40 m wide now, not 0.30 m.");
  });
});

describe("neighbours' lines left off when a sketch is applied", () => {
  // Lot X from the sketch, a wall along 2 to 3 carried on past 3, a neighbour's wall from corner 4 west to 9, and a road's far side.
  const PTS = [...POINTS, at("9", E0 - 10, N0 + 20), at("10", E0 - 5, N0 - 8), at("11", E0 + 25, N0 - 8)];
  const pid = (n: string) => PTS.find((p) => p.pointId === n)!.id;
  const drawing: SketchDrawing = {
    lines: [
      { id: "l1", file: "s.jpg", points: ["1", "2", "3", "4"], label: "", style: "single", closes: true, certain: true, reads: 3 },
      { id: "l2", file: "s.jpg", points: ["2", "3"], label: "MW", style: "double", closes: false, certain: true, reads: 3, runsOn: "end" },
      { id: "l3", file: "s.jpg", points: ["4", "9"], label: "MW", style: "double", closes: false, certain: true, reads: 3 },
      { id: "l4", file: "s.jpg", points: ["10", "11"], label: "WF", style: "single", closes: false, certain: true, reads: 3, runsOn: "both" },
    ],
    symbols: [],
    areas: [{ id: "a1", file: "s.jpg", label: "X", around: ["1", "2", "3", "4"] }],
  };
  const applied = applySketch({ ...emptyDocument(), codes: commonCodes() }, interpretSketch(drawing, PTS, commonCodes()));
  const line = (a: string, b: string) => applied.document.features.find((f) => f.points.includes(pid(a)) && f.points.includes(pid(b)));

  it("stops a line at our corner, leaves off a neighbour's wall from it, and keeps a line elsewhere outside", () => {
    expect(applied.document.lots).toHaveLength(1);
    expect(line("2", "3")?.runsOn).toBeUndefined();
    expect(line("4", "9")).toBeUndefined();
    expect(line("10", "11")?.runsOn).toBe("both");
    expect(applied.skipped).toContain("A neighbour's line carrying on from a corner of the land wasn't drawn: only the boundary is.");
  });
});
