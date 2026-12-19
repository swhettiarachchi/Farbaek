/** What the checks, the sheet and the files say of points drawn by hand (stage 365, ADR 0373). SYNTHETIC points. */
import { describe, expect, it } from "vitest";
import { commonCodes } from "./codes";
import { withConstructed } from "./construct";
import { emptyDocument, pruneConstructed, surveyDocumentSchema, type SurveyDocument } from "./document";
import { areaWords, drawnCount, drawnFindings } from "./drawn";
import { writeDxf } from "./export/dxf";
import { KEEP_KEY } from "./keep-keys";
import { computeLots } from "./lots";
import { addPoint, addWords, moveLine, placeVertex, setDrawnAt, type Edited, type Hand } from "./manual";
import type { SurveyPoint } from "./parcel";
import { checkSurvey } from "./qc";
import { buildPlan } from "./view";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 500_000 + e, n: 600_000 + n, z: null, code: null });
const POINTS = [at("1", 0, 0), at("2", 20, 0), at("3", 20, 20), at("4", 0, 20), at("5", 4, 5), at("6", 16, 5)];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const doc = (more: Partial<SurveyDocument> = {}): SurveyDocument =>
  surveyDocumentSchema.parse({
    ...emptyDocument(),
    codes: commonCodes(),
    lots: [{ id: "lotA", label: "A", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" }],
    features: [{ id: "wall", layer: "WALLS", code: "MW", closed: false, points: ["5", "6"].map(id) }],
    ...more,
  });
let made = 0;
const hand: Hand = { points: POINTS, mint: () => `00000000-0000-4000-9000-${String(++made).padStart(12, "0")}`, follow: true };
const done = (r: Edited) => {
  if (!r.ok) throw new Error(r.problem);
  return r.doc;
};
const checks = (d: SurveyDocument) => checkSurvey({ points: withConstructed(POINTS, d), document: d, crs: null, crsConfirmed: false, lots: computeLots(withConstructed(POINTS, d), d.lots), surveyorProfile: false });
const A = { owner: "lot", id: "lotA" } as const;
const WALL = { owner: "feature", id: "wall" } as const;
const moved = () => done(placeVertex(doc(), hand, A, 1, { e: 500_021, n: 600_000, how: "placed" }));

describe("a lot with a corner drawn by hand", () => {
  it("waits for the surveyor's word before approval, and says how far the corner is from the surveyed point", () => {
    const [f, ...rest] = drawnFindings(moved(), POINTS);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ code: "LOT_CORNERS_DRAWN", severity: "professional_review", blocks: ["approval"], target: { kind: "lot", id: "lotA" }, keep: { kept: false } });
    expect(f!.message).toBe("Lot A has a corner drawn by hand, not surveyed: D1.");
    expect(f!.detail).toContain("D1 (1.00 m from surveyed point 2)");
    expect(f!.keep!.key).toMatch(KEEP_KEY);
  });

  it("stops asking once it's kept, and asks again when the corner is moved after that", () => {
    const d = moved();
    const key = drawnFindings(d, POINTS)[0]!.keep!.key;
    const kept = surveyDocumentSchema.parse({ ...d, kept: [key] });
    expect(drawnFindings(kept, POINTS)[0]).toMatchObject({ code: "LOT_CORNERS_DRAWN_KEPT", severity: "information", blocks: [], keep: { key, kept: true } });
    const again = done(setDrawnAt(kept, kept.constructed![0]!.id, { e: 500_021, n: 600_000.01 }));
    expect(drawnFindings(again, POINTS)[0]!.code).toBe("LOT_CORNERS_DRAWN");
    // Another name is the same corner.
    expect(drawnFindings({ ...kept, constructed: kept.constructed!.map((c) => (c.kind === "drawn" ? { ...c, name: "2a" } : c)) }, POINTS)[0]!.code).toBe("LOT_CORNERS_DRAWN_KEPT");
  });

  it("is among the plan's checks, with no second finding for the same corner", () => {
    const codes = checks(moved()).map((f) => f.code);
    expect(codes).toContain("LOT_CORNERS_DRAWN");
    expect(codes).not.toContain("LOT_CORNER_NOT_SURVEYED");
    expect(codes).not.toContain("CONSTRUCTED_CORNERS");
    expect(checks(doc()).some((f) => f.code.includes("DRAWN"))).toBe(false);
  });
});

describe("a line with points drawn by hand", () => {
  it("is said once, and stops nothing", () => {
    const d = done(moveLine(doc(), hand, WALL, 0, 1));
    const found = checks(d).filter((f) => f.code === "POINTS_DRAWN_BY_HAND");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ severity: "warning", blocks: [], target: { kind: "feature", id: "wall" } });
    expect(found[0]!.message).toBe("2 points on the plan were drawn by hand, not surveyed: D1 and D2.");
  });

  it("doesn't count where words start", () => {
    const d = done(addWords(doc(), hand, { e: 500_005, n: 600_010, how: "placed" }, "Paddy field"));
    expect(drawnFindings(d, POINTS)).toEqual([]);
    expect(drawnCount(d)).toBe(0);
  });
});

describe("what an edit did to the areas", () => {
  it("is said for each lot it changed, and nothing when it changed none", () => {
    expect(areaWords(doc(), moved(), POINTS)).toBe("Lot A is 410.00 m² now, 10.00 m² more.");
    expect(areaWords(moved(), doc(), POINTS)).toBe("Lot A is 400.00 m² now, 10.00 m² less.");
    expect(areaWords(doc(), done(moveLine(doc(), hand, WALL, 0, 1)), POINTS)).toBe("");
  });
});

describe("on the sheet and in the DXF", () => {
  const plan = (d: SurveyDocument) => buildPlan({ points: POINTS, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });

  it("draws the lot through the moved corner, with its new figures", () => {
    const view = plan(moved());
    const lot = view.lots.lots.find((r) => r.lot.id === "lotA")!;
    expect(lot.parcel!.areaM2).toBeCloseTo(410, 6);
  });

  it("draws a point added by itself as a cross and its name, and keeps it inside the drawing", () => {
    const d = pruneConstructed(done(addPoint(doc(), hand, { e: 500_045, n: 600_010, how: "typed" }, "BM1")));
    const view = plan(d);
    const entity = `pt:${d.constructed![0]!.id}`;
    const items = view.sheet.pages[0]!.items.filter((i) => "entity" in i && i.entity === entity);
    expect(items.filter((i) => i.kind === "path")).toHaveLength(2);
    expect(items.filter((i) => i.kind === "text").map((i) => (i.kind === "text" ? i.text : ""))).toEqual(["BM1"]);
  });

  it("puts it on layers of its own in the DXF, and writes no such layers without one", () => {
    const dxf = (d: SurveyDocument) => {
      const pts = withConstructed(POINTS, d);
      return writeDxf({ document: d, points: pts, lots: computeLots(pts, d.lots), crs: null, scale: 200, projectName: "Synthetic", status: "DRAFT" });
    };
    const file = dxf(done(addPoint(doc(), hand, { e: 500_045, n: 600_010, how: "typed" }, "BM1")));
    expect(file).toMatch(/POINT\r?\n\s*8\r?\nDRAWN_POINTS\r?\n\s*10\r?\n500045/);
    expect(file).toMatch(/DRAWN_NAMES[\s\S]*BM1/);
    expect(dxf(doc())).not.toContain("DRAWN_");
  });
});
