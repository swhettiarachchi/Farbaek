/**
 * A line shorter on paper than its word isn't lettered (stage 326, ADR 0329), on SYNTHETIC points: a 20 m square lot, a stroke between
 * two shots of its south-east post 12 cm apart with a fence's word along it, as on the owner's second real job, and a 2 m wall stub off its
 * north-west corner. The fence is a net fence (NF), drawn dashed, so it's drawn apart from the boundary: a wire fence is drawn solid since
 * stage 329, and a solid stroke along the boundary is drawn as the boundary.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { emptyDocument, surveyDocumentSchema, type DrawingFeature, type SurveyDocument } from "../document";
import { writeDxf } from "../export/dxf";
import { computeLots } from "../lots";
import type { SurveyPoint } from "../parcel";
import { buildPlan } from "../view";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e, n, z: null, code: null });
const E0 = 500_000;
const N0 = 600_000;
// The lot 1-2-3-4; 6 is the south-east post 2 shot again 12 cm away; 11 is 2 m north of 4, the wall stub's end; 7 is half a metre off 2.
const POINTS = [at("1", E0, N0), at("2", E0 + 20, N0), at("3", E0 + 20, N0 + 20), at("4", E0, N0 + 20), at("6", E0 + 19.92, N0 + 0.09), at("11", E0, N0 + 22), at("7", E0 + 20.35, N0 - 0.35)];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const feature = (fid: string, nums: string[], code: string, layer: DrawingFeature["layer"]): DrawingFeature => ({ id: fid, layer, code, closed: false, points: nums.map(id) });
const STROKE = feature("stroke", ["6", "2"], "NF", "FENCES");
const STUB = feature("stub", ["4", "11"], "MW", "WALLS");
const SHORT = feature("short", ["2", "7"], "NF", "FENCES");
const doc = (scale: number, features: DrawingFeature[] = [STROKE, STUB]): SurveyDocument =>
  surveyDocumentSchema.parse({
    ...emptyDocument(),
    codes: commonCodes(),
    lots: [{ id: "lotX", label: "X", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" }],
    features,
    settings: { ...emptyDocument().settings, scale },
  });
const items = (d: SurveyDocument) => buildPlan({ points: POINTS, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null }).sheet.pages[0]!.items;
const lettered = (d: SurveyDocument, fid: string) => items(d).some((i) => i.kind === "text" && i.entity === `feature:${fid}`);
const drawn = (d: SurveyDocument, fid: string) => items(d).some((i) => i.kind === "path" && i.entity === `feature:${fid}`);

describe("a line too short on paper for its word", () => {
  it("is drawn but not lettered: a stroke between two shots of one post doesn't write its word on the corner", () => {
    const d = doc(500);
    expect(drawn(d, "stroke")).toBe(true);
    expect(lettered(d, "stroke")).toBe(false);
    // A 2 m wall stub, 4 mm of paper, still carries its MW.
    expect(lettered(d, "stub")).toBe(true);
  });

  it("is lettered at a scale where its word fits beside it, and keeps its code in the legend and the DXF", () => {
    // Half a metre: 1 mm of paper at 1:500, 10 mm at 1:50.
    expect(lettered(doc(500, [SHORT]), "short")).toBe(false);
    expect(lettered(doc(50, [SHORT]), "short")).toBe(true);
    const d = doc(500);
    // The Reference still lists it: a fence the plan draws.
    expect(items(d).some((i) => i.kind === "text" && i.text === "Net Fence")).toBe(true);
    const dxf = writeDxf({ document: d, points: POINTS, lots: computeLots(POINTS, d.lots), crs: null, scale: 500, projectName: "Synthetic", status: "DRAFT" });
    expect(dxf).toContain("FENCES");
  });
});
