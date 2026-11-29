/**
 * Farbaek's own audit of a lot it drew from a sketch (stage 313, ADR 0317). SYNTHETIC: a 20 by 12.5 m lot (250 m²) on a photo drawn north
 * up at 20 units a metre, with the marks round it.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { emptyDocument, type DrawingFeature, type SurveyDocument } from "../document";
import { exceptionsFor } from "../exceptions";
import type { SurveyPoint } from "../parcel";
import { auditFindings, auditLots, coordinatesOnSketch } from "./audit";

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12.5], 3: [20, 12.5], 4: [20, 0], 5: [-8, 0], 6: [-8, 12.5], 7: [10, 20], 8: [10, -6], 9: [10, 6.25], 10: [30, 6], 11: [10.05, 12.45], 12: [4, 12.45], 13: [4, 9], 14: [6, 12.55], 15: [14, 12.44], 16: [10, 12.56] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 500 + e, n: 700 + n, z: null, code: null }));
const id = (l: string) => POINTS.find((p) => p.pointId === l)!.id;
const ph = (l: string) => ({ x: 200 + 20 * XY[l]![0], y: 800 - 20 * XY[l]![1] });
let k = 0;
const feature = (labels: string[], code = "MW", closed = false): DrawingFeature => ({ id: `f${++k}`, layer: "WALLS", code, closed, points: labels.map(id) }) as DrawingFeature;

/** A plan Farbaek drew from a sketch: the lot 1-2-3-4, waiting for the surveyor, with the numbers written where their points are. */
const plan = (over: Partial<SurveyDocument> = {}, readings: { text: string; at: { x: number; y: number }; kind?: string }[] = []): SurveyDocument => ({
  ...emptyDocument(),
  codes: commonCodes(),
  lots: [{ id: "L1", label: "", sup: "", note: "", points: ["1", "2", "3", "4"].map(id) }],
  provenance: { "lot:L1": { source: "ai_photo", reviewed: false } },
  sketch: {
    model: "claude-opus-5-5",
    readAt: "2026-11-29T07:00:00Z",
    files: ["s.jpg"],
    readings: [
      ...["1", "2", "3", "4", "5", "6", "7", "8"].map((l, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: l, from: "", to: "", near: "", photo: ph(l) })),
      ...readings.map((r, i) => ({ id: `r${i + 20}`, file: "s.jpg", kind: (r.kind ?? "note") as "note", text: r.text, from: "", to: "", near: "", photo: r.at })),
    ],
    unreadable: [],
  },
  ...over,
});

describe("Farbaek's own audit of a lot it drew", () => {
  it("doubts a lot the independent check doesn't find drawn, and holds export until it's corrected or confirmed", () => {
    const doc = plan({ sketch: { ...plan().sketch!, check: { model: "m", at: "2026-11-29T07:01:00Z", items: [{ key: "lot:L1", points: ["1", "2", "3", "4"], verdict: "not_drawn", note: "The lot's right side is 3 to 10." }], missing: [] } } });
    expect(auditLots(doc, POINTS)[0]!.doubts).toEqual([`An independent reading of the sketch doesn't find it drawn so: "The lot's right side is 3 to 10.".`]);
    const [finding] = auditFindings(doc, POINTS);
    expect(finding).toMatchObject({ code: "LOT_DOUBTED", severity: "error", blocks: ["export", "approval"], message: "Farbaek's own check doubts the lot as drawn (250.00 m²): look at it before anything else." });
    const card = exceptionsFor(doc, POINTS, [finding!]).fix.find((e) => e.code === "LOT_DOUBTED");
    expect(card?.step).toBe("boundary");
    // The surveyor confirmed the lot: their word stands.
    expect(auditFindings({ ...doc, provenance: { "lot:L1": { source: "ai_photo", reviewed: true } } }, POINTS)).toEqual([]);
  });

  it("weighs only the check's verdict on the lot as it is now, and not one the surveyor kept as drawn", () => {
    const verdict = (points: string[]) => ({ ...plan().sketch!, check: { model: "m", at: "2026-11-29T07:01:00Z", items: [{ key: "lot:L1", points, verdict: "not_drawn" as const, note: "" }], missing: [] } });
    expect(auditLots(plan({ sketch: verdict(["1", "2", "10", "4"]) }), POINTS)[0]!.doubts).toEqual([]);
    expect(auditLots(plan({ sketch: verdict(["1", "2", "3", "4"]), kept: ["check:i0"] }), POINTS)[0]!.doubts).toEqual([]);
  });

  it("doubts a lot a fence runs through, never one whose wall jogs along its side, whose house is built up to it, or that a drain crosses", () => {
    const fence = plan({ features: [feature(["7", "9", "8"], "WF")] });
    expect(auditLots(fence, POINTS)[0]!.doubts).toEqual(["The wall or fence 7-9-8 (WF) runs through it, more than a metre inside and outside: land isn't bounded with its own fence across it."]);
    // A boundary wall jogging a few centimetres either side of the lot's north side, and a house built up to it, its wall 6 cm over.
    const fine = plan({ features: [feature(["2", "14", "15", "3"]), feature(["12", "13", "9", "16"], "P", true), feature(["7", "9", "8"], "EDn")] });
    expect(auditLots(fine, POINTS)[0]!.doubts).toEqual([]);
  });

  it("weighs the area written inside the lot on the sketch: a match is said, a different one is a doubt, a coordinate, a level or a stray figure is neither", () => {
    const middle = ph("9");
    expect(auditFindings(plan({}, [{ text: "249.397", at: middle }]), POINTS)).toEqual([
      { code: "LOT_AREA_AGREES", severity: "information", message: `The lot's 250.00 m² agrees with "249.397" written inside it on the sketch.`, target: { kind: "lot", id: "L1" }, action: "Nothing to do.", blocks: [] },
    ]);
    expect(auditLots(plan({}, [{ text: "180.25", at: middle }]), POINTS)[0]!.doubts).toEqual([`"180.25" is written inside it on the sketch, as a surveyor writes the field area, and it measures 250.00 m²: 39% more.`]);
    // Near the survey's coordinates (a point's easting written beside it), far from any area the lot could have, or outside it.
    expect(auditLots(plan({}, [{ text: "510.250", at: middle }]), POINTS)[0]!.written).toBeNull();
    expect(auditLots(plan({}, [{ text: "12.45", at: middle }]), POINTS)[0]!.doubts).toEqual([]);
    expect(auditLots(plan({}, [{ text: "180.25", at: ph("5") }]), POINTS)[0]!.written).toBeNull();
    // A spot level written beside a point with a level near it.
    const levelled = POINTS.map((p) => (p.pointId === "9" ? { ...p, z: 181.4 } : p));
    expect(auditLots(plan({}, [{ text: "180.25", at: middle }]), levelled)[0]!.written).toBeNull();
    // Two figures inside it: which is the area isn't settled.
    expect(auditLots(plan({}, [{ text: "180.25", at: middle }, { text: "320.5", at: ph("13") }]), POINTS)[0]!.doubts).toEqual([]);
  });

  it("takes the plan's own area, a curved side's segment included", () => {
    // The north side 2-11-3 drawn as a curve through 11, which sits 5 cm inside the straight side: the plan's area takes the curve's
    // segment off (249.33 m²), where the straight pieces would give 249.50 m².
    const curved = plan({ lots: [{ id: "L1", label: "", sup: "", note: "", points: ["1", "2", "11", "3", "4"].map(id), arcs: [{ from: 1, to: 3 }] }] });
    const a = auditLots(curved, POINTS)[0]!;
    expect(a.areaM2).toBeCloseTo(249.333, 2);
  });

  it("says, but never doubts on, a side resting on a line the check rejected, a lot drawn after the check, or corners written out of place", () => {
    const rejected = plan({
      features: [{ ...feature(["2", "3"]), id: "w1" }],
      sketch: { ...plan().sketch!, check: { model: "m", at: "2026-11-29T07:01:00Z", items: [{ key: "feature:w1", points: ["2", "3"], verdict: "not_drawn", note: "" }, { key: "lot:OLD", points: ["1", "2", "10"], verdict: "not_drawn", note: "" }], missing: [] } },
    });
    const a = auditLots(rejected, POINTS)[0]!;
    expect(a.doubts).toEqual([]);
    expect(a.notes).toEqual(["It was drawn after the independent check rejected the lot before it, so it hasn't been checked against the sketch itself.", "Its side 2-3 comes from a line the independent check doesn't find drawn."]);
    expect(auditFindings(rejected, POINTS)).toEqual([]);
  });

  it("audits only lots Farbaek drew from a sketch and the surveyor hasn't confirmed, which have their own card to confirm", () => {
    expect(auditLots(plan({ provenance: {} }), POINTS)).toEqual([]);
    expect(auditLots(plan({ provenance: { "lot:L1": { source: "auto", reviewed: false } } }), POINTS)).toEqual([]);
    expect(auditLots(plan({ provenance: { "lot:L1": { source: "ai_brief", reviewed: false } } }), POINTS)).toEqual([]);
  });

  it("says when coordinates written on the sketch are a surveyed point's, never for a station on round figures, or a pair that isn't", () => {
    const doc = plan({}, [
      { text: "712.500", at: { x: 120, y: 520 } },
      { text: "492.000", at: { x: 120, y: 540 } },
      { text: "1025.487", at: { x: 700, y: 100 } },
      { text: "981.308", at: { x: 700, y: 120 } },
      // Point 1 is at 500.000, 700.000: an origin on round figures.
      { text: "700.000", at: { x: 400, y: 950 } },
      { text: "500.000", at: { x: 400, y: 970 } },
    ]);
    expect(coordinatesOnSketch(doc, POINTS)).toEqual([{ id: id("6"), pointId: "6", written: ["712.500", "492.000"], offM: 0 }]);
    expect(auditFindings(doc, POINTS).find((f) => f.code === "SKETCH_COORDINATES_AGREE")?.message).toBe("The sketch writes 6's coordinates as 712.500 and 492.000, and the survey files have them within 1 mm: a sign the sketch was drawn for this survey.");
  });
});
