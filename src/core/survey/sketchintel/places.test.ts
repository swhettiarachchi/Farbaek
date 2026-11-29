/**
 * The independent check looks at where Farbaek puts each surveyed point on the photo (stage 315, ADR 0319). SYNTHETIC: a 20 by 12 m lot on
 * a photo drawn north up at 20 units a metre. No model is called: the answers are written here as a model would give them.
 */
import { describe, expect, it } from "vitest";
import { cleanSketchText } from "../autosurvey/sketch";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import { hasInvisible } from "../import/delimited";
import type { SurveyPoint } from "../parcel";
import { KEEP_KEY } from "../keep-keys";
import { checkPlaces } from "./places";
import { acceptCheck, checkItems, sketchCheckFindings, sketchCheckSchema } from "./verify";
import { sketchCheckMessage, SKETCH_CHECK_PROMPT } from "../../../server/ai/sketch-checker";

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [-8, 12], 7: [-8, 24], 8: [10, -6], 9: [30, 6], 10: [400, 400] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const id = (l: string) => POINTS.find((p) => p.pointId === l)!.id;
const ph = (l: string) => ({ x: 200 + 20 * XY[l]![0], y: 700 - 20 * XY[l]![1] });
/** The lot 1-2-3-4 from the sketch, with the numbers 1 to 8 read where their points are; 9 isn't written. */
const doc = (over: Partial<SurveyDocument> = {}): SurveyDocument => ({
  ...emptyDocument(),
  codes: commonCodes(),
  lots: [{ id: "L1", label: "", sup: "", note: "", points: ["1", "2", "3", "4"].map(id) }],
  provenance: { "lot:L1": { source: "ai_photo", reviewed: false } },
  sketch: {
    model: "claude-opus-5-5",
    readAt: "2026-11-29T09:00:00Z",
    files: ["s.jpg"],
    readings: ["1", "2", "3", "4", "5", "6", "7", "8"].map((l, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: l, from: "", to: "", near: "", photo: ph(l) })),
    unreadable: [],
  },
  ...over,
});

describe("where each surveyed point falls on the photo", () => {
  it("is where its number is written, or where the fit puts it; the plan's points first, nothing off the photo", () => {
    const places = checkPlaces(doc(), POINTS, ["s.jpg"]);
    expect(places.slice(0, 4).map((p) => p.point).sort()).toEqual(["1", "2", "3", "4"]);
    expect(places.find((p) => p.point === "9")).toEqual({ point: "9", image: 0, ...ph("9"), used: false });
    expect(places.some((p) => p.point === "10")).toBe(false);
    // Without enough numbers read to fit the photo, nothing is placed.
    expect(checkPlaces(doc({ sketch: { ...doc().sketch!, readings: doc().sketch!.readings.slice(0, 3) } }), POINTS, ["s.jpg"])).toEqual([]);
  });

  it("goes to the check with the plan, which is told to say what is there and never to move it", () => {
    const places = checkPlaces(doc(), POINTS, ["s.jpg"]);
    const message = JSON.parse(sketchCheckMessage([{ name: "s.jpg", mediaType: "image/jpeg", data: Buffer.from([]) }], checkItems(doc(), POINTS), places));
    expect(message.places[0]).toEqual({ place: 0, image: 0, point: places[0]!.point, x: places[0]!.x, y: places[0]!.y });
    expect(SKETCH_CHECK_PROMPT).toContain("Never move a place, and never say where a point should be.");
  });
});

describe("what the check sees at each place", () => {
  const places = checkPlaces(doc(), POINTS, ["s.jpg"]);
  const at = (point: string) => places.findIndex((p) => p.point === point);
  const checked = (answers: { place: number; seen: "number" | "other_number" | "mark" | "nothing" | "unsure"; written?: string; note?: string }[]) =>
    sketchCheckSchema.parse(
      acceptCheck({ items: [{ item: 0, verdict: "drawn", note: "" }], missing: [], places: answers.map((a) => ({ written: "", note: "", ...a })) }, checkItems(doc(), POINTS), ["s.jpg"], "claude-opus-5-5", new Date("2026-11-29T09:01:00Z"), cleanSketchText, hasInvisible, places),
    );

  it("is kept once a place, on a photo that was sent, with what's written only for another number", () => {
    const c = checked([
      { place: at("1"), seen: "number", note: "anything" },
      { place: at("2"), seen: "other_number", written: " 7 ", note: "A 7 is written at the corner." },
      { place: at("2"), seen: "number" },
      { place: 999, seen: "nothing" },
      { place: at("9"), seen: "mark", written: "9", note: "A post's box, its number smudged." },
      // "Another number" with nothing written is a mark; with the point's own number, the number.
      { place: at("3"), seen: "other_number", written: "", note: "Something at the corner." },
      { place: at("4"), seen: "other_number", written: "04", note: "" },
    ]);
    expect(c.places).toEqual([
      { point: "1", file: "s.jpg", ...ph("1"), seen: "number", written: "", note: "", used: true },
      { point: "2", file: "s.jpg", ...ph("2"), seen: "other_number", written: "7", note: "A 7 is written at the corner.", used: true },
      { point: "9", file: "s.jpg", ...ph("9"), seen: "mark", written: "", note: "A post's box, its number smudged.", used: false },
      { point: "3", file: "s.jpg", ...ph("3"), seen: "mark", written: "", note: "Something at the corner.", used: true },
      { point: "4", file: "s.jpg", ...ph("4"), seen: "number", written: "", note: "", used: true },
    ]);
  });

  it("holds approval where a point the plan uses has another number or nothing, says a mark at a point it doesn't use, and counts the places", () => {
    const c = checked([
      { place: at("1"), seen: "number" },
      { place: at("2"), seen: "other_number", written: "7", note: "" },
      { place: at("3"), seen: "nothing", note: "Blank paper." },
      { place: at("4"), seen: "number" },
      { place: at("9"), seen: "mark", note: "A post's box." },
    ]);
    const d = doc({ sketch: { ...doc().sketch!, check: c } });
    const f = sketchCheckFindings(d, POINTS);
    expect(f.filter((x) => x.code === "SKETCH_PLACE_DOUBT").map((x) => [x.message, x.blocks])).toEqual([
      [`Where point 2 falls on the sketch, an independent check sees "7" written, not 2.`, ["approval"]],
      ["Where point 3 falls on the sketch, an independent check sees nothing drawn.", ["approval"]],
    ]);
    expect(f.find((x) => x.code === "SKETCH_PLACE_UNUSED")?.message).toBe("Where point 9 falls on the sketch, an independent check sees a mark whose number can't be read, and the plan doesn't use 9.");
    expect(f.find((x) => x.code === "SKETCH_CHECKED")?.message).toBe("The plan was checked against the sketch: 1 of 1 item the check was asked about is drawn so there, and 2 of the 5 places it looked at show the point's own number.");
    // Every key the findings give, the server's "keep as drawn" takes; kept, the doubt is said as kept.
    for (const x of f) if (x.keep) expect(KEEP_KEY.test(x.keep.key)).toBe(true);
    const keptKey = f.find((x) => x.code === "SKETCH_PLACE_DOUBT")!.keep!.key;
    const kept = sketchCheckFindings({ ...d, kept: [keptKey] }, POINTS);
    expect(kept.filter((x) => x.code === "SKETCH_PLACE_DOUBT")).toHaveLength(1);
    expect(kept.some((x) => x.code === "SKETCH_CHECK_KEPT" && x.keep?.key === keptKey)).toBe(true);
  });

  // Faults a fresh review found in stage 315, each kept fixed.
  it("never doubts a point another photo shows, one the plan didn't draw when it was checked, or one marked only by a symbol", () => {
    // Two photos: point 3 is numbered on the first, and falls on blank margin on the second.
    const two = checkPlaces(doc({ sketch: { ...doc().sketch!, files: ["s.jpg", "t.jpg"], readings: [...doc().sketch!.readings, ...doc().sketch!.readings.map((r) => ({ ...r, id: `${r.id}t`, file: "t.jpg" }))] } }), POINTS, ["s.jpg", "t.jpg"]);
    const on = (point: string, image: number) => two.findIndex((p) => p.point === point && p.image === image);
    const both = sketchCheckSchema.parse(acceptCheck({ items: [], missing: [], places: [{ place: on("3", 0), seen: "number", written: "", note: "" }, { place: on("3", 1), seen: "nothing", written: "", note: "" }] }, [], ["s.jpg", "t.jpg"], "m", new Date("2026-11-29T09:01:00Z"), cleanSketchText, hasInvisible, two));
    expect(sketchCheckFindings(doc({ sketch: { ...doc().sketch!, check: both } }), POINTS).some((x) => x.code === "SKETCH_PLACE_DOUBT")).toBe(false);
    // Point 9 wasn't drawn when checked; a line through it added since doesn't let the old answer hold approval.
    const c = checked([{ place: at("9"), seen: "nothing", note: "Blank." }]);
    const later = doc({ sketch: { ...doc().sketch!, check: c }, features: [{ id: "f9", layer: "WALLS", code: "MW", closed: false, points: [id("4"), id("9")] }] });
    expect(sketchCheckFindings(later, POINTS).some((x) => x.code === "SKETCH_PLACE_DOUBT")).toBe(false);
    // A point the plan marks only with a symbol is drawn: it's never said to be unused.
    const marked = doc({ symbols: [{ id: "s1", code: "CP", point: id("9") }], sketch: { ...doc().sketch!, check: checked([{ place: at("9"), seen: "mark", note: "A box." }]) } });
    expect(sketchCheckFindings(marked, POINTS).some((x) => x.code === "SKETCH_PLACE_UNUSED")).toBe(false);
  });
});
