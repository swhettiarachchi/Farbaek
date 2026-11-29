/**
 * Everything read on the sketch, accounted for (stage 315, ADR 0319). SYNTHETIC: a 20 by 12.5 m lot (250 m²) drawn from the sketch, on a
 * photo drawn north up at 20 units a metre.
 */
import { describe, expect, it } from "vitest";
import { rivalDoubt } from "../autosurvey/sketch-merge";
import type { SketchReading } from "../autosurvey/sketch";
import { commonCodes } from "../codes";
import { crsById } from "../crs";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { accountFinding, accountForSketch } from "./account";

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12.5], 3: [20, 12.5], 4: [20, 0], 5: [-8, 0], 6: [-8, 12.5], 7: [10, 20], 8: [10, -6] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 500.5 + e, n: 700.25 + n, z: null, code: null }));
const id = (l: string) => POINTS.find((p) => p.pointId === l)!.id;
const ph = (l: string) => ({ x: 200 + 20 * XY[l]![0], y: 800 - 20 * XY[l]![1] });
let k = 0;
const reading = (kind: SketchReading["kind"], text: string, at: { x: number; y: number } | null, o: Partial<SketchReading> = {}): SketchReading => ({ id: `r${++k}`, file: "s.jpg", kind, text, from: "", to: "", near: "", ...(at ? { photo: at } : {}), ...o });

const doc = (): SurveyDocument => ({
  ...emptyDocument(),
  codes: commonCodes(),
  lots: [{ id: "L1", label: "", sup: "", note: "", points: ["1", "2", "3", "4"].map(id) }],
  features: [{ id: "f1", layer: "FENCES", code: "WF", closed: false, points: ["1", "2"].map(id) }],
  sheet: { ...emptyDocument().sheet, surveyDate: "2026-10-12" },
  provenance: { "lot:L1": { source: "ai_photo", reviewed: false } },
  sketch: {
    model: "claude-opus-5-5",
    readAt: "2026-11-29T09:00:00Z",
    files: ["s.jpg"],
    readings: [
      ...["1", "2", "3", "4", "5", "6", "7"].map((l) => reading("point", l, ph(l))),
      reading("point", "77", { x: 900, y: 100 }),
      reading("distance", "20.00", { x: 400, y: 790 }, { from: "1", to: "4" }),
      reading("note", "12/10/2026", { x: 700, y: 40 }),
      reading("note", "712.750", { x: 40, y: 530 }),
      reading("note", "492.500", { x: 40, y: 550 }),
      reading("note", "249.397", { x: 400, y: 680 }),
      reading("feature", "WF", { x: 210, y: 680 }, { certain: false, doubt: rivalDoubt("WF", "MW") }),
      reading("feature", "MW", { x: 212, y: 684 }, { certain: false, doubt: rivalDoubt("MW", "WF") }),
      reading("note", "0.19", { x: 420, y: 600 }),
    ],
    unreadable: ["a mark in the post's box at the top right"],
  },
});

describe("everything read on the sketch, accounted for", () => {
  it("says what each reading became, or that nothing uses it", () => {
    const a = accountForSketch(doc(), POINTS, crsById("LOCAL")!);
    const as = Object.fromEntries(a.map((x) => [`${x.kind} ${x.text}`, x.as]));
    expect(as["point 1"]).toBe("point 1 on the plan");
    // A surveyed point the plan doesn't draw is named with what nothing uses.
    expect(as["point 5"]).toBeNull();
    expect(as["point 77"]).toBeNull();
    expect(as["distance 20.00"]).toBe("the distance from 1 to 4, checked against the coordinates (it agrees)");
    expect(as["note 12/10/2026"]).toBe("the survey date");
    // A date the plan doesn't take as its survey date.
    expect(accountForSketch({ ...doc(), sheet: { ...doc().sheet, surveyDate: "2026-10-14" } }, POINTS, crsById("LOCAL")!).find((x) => x.text === "12/10/2026")?.as).toBe("a date written on the sketch, not the survey date");
    // Without a confirmed coordinate system, a measurement is compared once it is.
    expect(accountForSketch(doc(), POINTS, null).find((x) => x.kind === "distance")?.as).toBe("the distance from 1 to 4, compared once the coordinate system is confirmed");
    expect(as["note 712.750"]).toBe("point 6's coordinates, which the survey has");
    expect(as["note 249.397"]).toBe("the field area, against the lot's 250.00 m²");
    expect(as["feature WF"]).toBe("the word along 1-2");
    expect(as["feature MW"]).toBe(`read two ways at one place: the plan takes "WF", the word along 1-2`);
    expect(as["note 0.19"]).toBeNull();
  });

  it("is said on the plan: how many are used, and what isn't, by what it says", () => {
    expect(accountFinding(doc(), POINTS, crsById("LOCAL")!)).toEqual([
      {
        code: "SKETCH_ACCOUNTED",
        severity: "information",
        message: "Everything read on the sketch, accounted for: 11 of 16 things written on it are on the plan or checked against the survey.",
        target: { kind: "project" },
        detail: `Not used: "5", "6", "7", "77", "0.19". 1 more thing on the photos couldn't be read at all.`,
        action: "Look at what isn't used: if any of it belongs on the plan, add it on the Plan step.",
        blocks: [],
      },
    ]);
    expect(accountFinding({ ...doc(), sketch: null }, POINTS, null)).toEqual([]);
  });
});
