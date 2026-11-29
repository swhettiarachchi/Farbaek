/**
 * The fit of where numbers are written, and the photo's own frame (stage 316, ADR 0320). SYNTHETIC: a 20 by 12.5 m lot and the marks round
 * it, on a tall photo drawn north up at 30 pixels a metre, so its lower part runs past 1000.
 */
import { describe, expect, it } from "vitest";
import { acceptSketch, photoPlace } from "../autosurvey/sketch";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { checkPlaces } from "./places";
import { photoPlaces, type PlacedNumber } from "./placement";
import { acceptCheck, checkItems, sketchCheckFindings, sketchCheckSchema } from "./verify";
import { cleanSketchText } from "../autosurvey/sketch";
import { hasInvisible } from "../import/delimited";

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12.5], 3: [20, 12.5], 4: [20, 0], 5: [-8, 0], 6: [-8, 12.5], 7: [10, 20], 8: [10, -6], 9: [30, 6], 10: [-8, 25], 11: [25, 25] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 400 + e, n: 900 + n, z: null, code: null }));
const at = (l: string) => ({ x: 300 + 30 * XY[l]![0], y: 1000 - 30 * XY[l]![1] });
const placed = (label: string, where: { x: number; y: number }): PlacedNumber => ({ label, file: "s.jpg", ...where });

describe("the fit of where numbers are written", () => {
  it("counts a number read two ways by the place it's right at, so misreads written once can't outvote it", () => {
    // As on the owner's second job: numbers written clearly in one corner (21 to 24) that a wrong, tilted fit passes through too; a
    // station (30) drawn out of scale and two misreads (27, 28) written once, all where that wrong fit puts their points; and 25 to 29's
    // own numbers, each read a second time somewhere else, so each is written twice.
    const xy: Record<string, [number, number]> = { 20: [0, 0], 21: [0, 12.5], 22: [0.6, 12.2], 23: [-1.2, 13.4], 24: [0.9, 13.9], 25: [20, 12.5], 26: [20, 0], 27: [15, 2], 28: [18, 6], 29: [-8, 6], 30: [10, 6], 31: [5, 5] };
    const points: SurveyPoint[] = Object.entries(xy).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-0000000000${pointId}`, pointId, e: 400 + e, n: 900 + n, z: null, code: null }));
    const right = (l: string) => ({ x: 300 + 30 * xy[l]![0], y: 1000 - 30 * xy[l]![1] });
    // The wrong fit: the right one, tilted about the corner of clear numbers.
    const wrong = (l: string) => ({ x: right(l).x + 30 * (xy[l]![1] - 13), y: right(l).y + 20 * xy[l]![0] });
    const written = [
      ...["20", "21", "22", "23", "24", "31"].map((l) => placed(l, right(l))),
      ...["25", "26", "29"].flatMap((l) => [placed(l, right(l)), placed(l, { x: right(l).x + 400, y: right(l).y + 350 })]),
      ...["27", "28", "30"].map((l) => placed(l, wrong(l))),
    ];
    const place = photoPlaces(written, points, "s.jpg")!;
    for (const l of ["20", "25", "26", "31"]) {
      const p = place(points.find((x) => x.pointId === l)!);
      expect(Math.hypot(p.x - right(l).x, p.y - right(l).y)).toBeLessThan(5);
    }
  });
});

describe("the photo's own frame", () => {
  it("keeps a place past 1000, where a tall photo's lower part is, and drops one off the photo", () => {
    expect(photoPlace(410, 1180)).toEqual({ x: 410, y: 1180 });
    expect(photoPlace(-3, 20)).toBeNull();
    const r = acceptSketch({ readings: [{ image: 0, kind: "point", text: "8", from: "", to: "", near: "", certain: true, doubt: "", photoX: 600, photoY: 1180 }], unreadable: [] }, ["s.jpg"], "claude-opus-5-5", new Date("2026-11-29T10:00:00Z"));
    expect(r.readings[0]?.photo).toEqual({ x: 600, y: 1180 });
  });

  it("puts a point low on a tall photo in the places the check is asked about", () => {
    const doc: SurveyDocument = {
      ...emptyDocument(),
      codes: commonCodes(),
      lots: [{ id: "L1", label: "", sup: "", note: "", points: ["1", "2", "3", "4"].map((l) => POINTS.find((p) => p.pointId === l)!.id) }],
      provenance: { "lot:L1": { source: "ai_photo", reviewed: false } },
      sketch: { model: "m", readAt: "2026-11-29T10:00:00Z", files: ["s.jpg"], readings: ["1", "2", "3", "4", "5", "6", "7"].map((l, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: l, from: "", to: "", near: "", photo: at(l) })), unreadable: [] },
    };
    expect(checkPlaces(doc, POINTS, ["s.jpg"]).find((p) => p.point === "8")).toMatchObject({ point: "8", ...at("8") });
  });
});

describe("a check that can't find the numbers where they were placed", () => {
  it("raises no doubt from its places, and says so", () => {
    const doc: SurveyDocument = {
      ...emptyDocument(),
      codes: commonCodes(),
      lots: [{ id: "L1", label: "", sup: "", note: "", points: ["1", "2", "3", "4"].map((l) => POINTS.find((p) => p.pointId === l)!.id) }],
      provenance: { "lot:L1": { source: "ai_photo", reviewed: false } },
      sketch: { model: "m", readAt: "2026-11-29T10:00:00Z", files: ["s.jpg"], readings: ["1", "2", "3", "4", "5", "6", "7"].map((l, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: l, from: "", to: "", near: "", photo: at(l) })), unreadable: [] },
    };
    const places = checkPlaces(doc, POINTS, ["s.jpg"]);
    const blank = places.map((_, place) => ({ place, seen: "nothing" as const, written: "", note: "" }));
    const check = sketchCheckSchema.parse(acceptCheck({ items: [{ item: 0, verdict: "drawn", note: "" }], missing: [], places: blank }, checkItems(doc, POINTS), ["s.jpg"], "m", new Date("2026-11-29T10:01:00Z"), cleanSketchText, hasInvisible, places));
    const f = sketchCheckFindings({ ...doc, sketch: { ...doc.sketch!, check } }, POINTS);
    expect(f.some((x) => x.code === "SKETCH_PLACE_DOUBT")).toBe(false);
    expect(f.find((x) => x.code === "SKETCH_PLACES_UNUSABLE")?.message).toBe("The check didn't find most of the plan's points' numbers where Farbaek placed them on the sketch (0 of 4), so what it saw at each place isn't used.");
  });
});

// Faults a fresh review found in stage 316, each kept fixed.
describe("places and the guard, after a fresh review", () => {
  const base = (): SurveyDocument => ({
    ...emptyDocument(),
    codes: commonCodes(),
    lots: [{ id: "L1", label: "", sup: "", note: "", points: ["1", "2", "3", "4"].map((l) => POINTS.find((p) => p.pointId === l)!.id) }],
    provenance: { "lot:L1": { source: "ai_photo", reviewed: false } },
    sketch: { model: "m", readAt: "2026-11-29T10:00:00Z", files: ["s.jpg"], readings: ["1", "2", "3", "4", "5", "6", "7"].map((l, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: l, from: "", to: "", near: "", photo: at(l) })), unreadable: [] },
  });

  it("asks only about places on the photo, by its size in pixels when the read kept it", () => {
    // 9 falls at x 1200, past the right edge of a photo 1,100 across.
    const doc = { ...base(), sketch: { ...base().sketch!, sizes: [{ file: "s.jpg", width: 1100, height: 1300 }] } };
    const places = checkPlaces(doc, POINTS, ["s.jpg"]);
    expect(places.some((p) => p.point === "9")).toBe(false);
    expect(places.some((p) => p.point === "8")).toBe(true);
  });

  it("counts only answers that settle something: a real swap among unreadable boxes still holds approval", () => {
    const doc = base();
    const places = checkPlaces(doc, POINTS, ["s.jpg"]);
    const at4 = places.findIndex((p) => p.point === "4");
    const answers = places.map((p, place) => ({ place, seen: (p.point === "1" ? "number" : p.point === "4" ? "other_number" : "mark") as "number" | "other_number" | "mark", written: p.point === "4" ? "7" : "", note: "" }));
    const check = sketchCheckSchema.parse(acceptCheck({ items: [{ item: 0, verdict: "drawn", note: "" }], missing: [], places: answers }, checkItems(doc, POINTS), ["s.jpg"], "m", new Date("2026-11-29T10:01:00Z"), cleanSketchText, hasInvisible, places));
    const f = sketchCheckFindings({ ...doc, sketch: { ...doc.sketch!, check } }, POINTS);
    expect(at4).toBeGreaterThanOrEqual(0);
    expect(f.some((x) => x.code === "SKETCH_PLACES_UNUSABLE")).toBe(false);
    expect(f.filter((x) => x.code === "SKETCH_PLACE_DOUBT").map((x) => x.message)).toEqual([`Where point 4 falls on the sketch, an independent check sees "7" written, not 4.`]);
  });
});
