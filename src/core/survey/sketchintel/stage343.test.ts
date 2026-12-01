/**
 * The other shot of a post, read by most reads (stage 343, ADR 0345), and a carried point drawn where the sketch's stroke goes. SYNTHETIC:
 * lot 1-5-4-2 with its south-east corner's post shot twice (5, and 6 12 cm west of it), as on plan 2936's live read: two reads drew the east
 * fence to 6, one to 5, and a wall's outer stroke from 11 past corner 2 to 4. No model is called: the checks' verdicts are written here.
 */
import { describe, expect, it } from "vitest";
import { sketchRecordSchema } from "../autosurvey/sketch";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { applySketch } from "./apply";
import { carriedOnPhoto } from "./carry";
import type { SketchDrawing } from "./drawing";
import { interpretDocument, placedNumbers } from "./findings";
import { planOnSketch } from "./overlay";
import { photoPlaces } from "./placement";
import { checkPlaces } from "./places";
import { withCarriedLines, withLinePutBack, withSecondReading } from "./second-reading";
import { checkItems, sketchCheckFindings } from "./verify";

type XY = Record<string, [number, number]>;
const pointsOf = (xy: XY): SurveyPoint[] => Object.entries(xy).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const AT = new Date("2026-12-01T14:00:00Z");
const L = (id: string, points: string[], label: string, reads: number, extra: Partial<SketchDrawing["lines"][number]> = {}) => ({ id, file: "s.jpg", points, label, style: "single" as const, closes: false, certain: false, reads, ...extra });

/** The plan as a merged read of this sketch draws it, each item waiting for the surveyor. */
function read(points: readonly SurveyPoint[], lines: SketchDrawing["lines"], over: Partial<NonNullable<SurveyDocument["sketch"]>> = {}): SurveyDocument {
  const d: SurveyDocument = {
    ...emptyDocument(),
    codes: commonCodes(),
    sketch: { model: "claude-opus-5-5", readAt: "2026-12-01T13:00:00Z", files: ["s.jpg"], readings: [], unreadable: [], drawing: { lines, symbols: [], areas: [] }, ...over },
  };
  return applySketch(d, interpretDocument(d, points)!, { points }).document;
}
const lotOf = (d: SurveyDocument, points: readonly SurveyPoint[]) => d.lots.map((l) => l.points.map((id) => points.find((p) => p.id === id)!.pointId).sort().join(" "));
const linesOf = (d: SurveyDocument, points: readonly SurveyPoint[]) => d.features.map((f) => f.points.map((id) => points.find((p) => p.id === id)!.pointId).join("-")).sort();

describe("a line left out for the other shot of a post", () => {
  const P = pointsOf({ 1: [0, 0], 2: [0, 12], 4: [20, 12], 5: [20, 0], 6: [19.88, 0], 11: [-1, 16] });
  const LINES = [
    L("l1", ["1", "2"], "WF", 3),
    L("l2", ["2", "4"], "MW", 3),
    L("l3", ["11", "4"], "MW", 1),
    L("l4", ["4", "5"], "WF", 1),
    L("l5", ["1", "6"], "WF", 3),
    L("l6", ["6", "5"], "", 1),
    L("l8", ["4", "6"], "WF", 2),
    L("l9", ["11", "2"], "", 1),
  ];
  /** Both checks as on the live read: 4 to 5 drawn, 4 to 6 and the lot round 6 not. */
  const checked = (d: SurveyDocument): SurveyDocument => ({
    ...d,
    sketch: {
      ...d.sketch!,
      check: {
        model: "claude-opus-5-5",
        at: AT.toISOString(),
        items: checkItems(d, P).map((it) => ({ key: it.key, points: it.points, verdict: it.kind === "lot" || it.points.join(",") === "4,6" ? ("not_drawn" as const) : ("drawn" as const), note: "" })),
        missing: [],
      },
    },
  });

  it("counts its reads for the line the check finds, so the lot is drawn round the post the check finds and not round a stroke one read drew", () => {
    const before = checked(read(P, LINES));
    expect(lotOf(before, P)).toEqual(["1 2 4 6"]);
    // Left out alone, the lines two reads agree on no longer close, and every line's largest outline runs round the wall's outer stroke
    // to 11: why the second reading kept the line before this stage.
    const alone = interpretDocument({ ...before, sketch: { ...before.sketch!, leftOut: [{ line: "l8", points: ["4", "6"], note: "", at: AT.toISOString() }] } }, P)!;
    expect(alone.proposals.find((p) => p.kind === "lot")!.kind === "lot" && (alone.proposals.find((p) => p.kind === "lot") as { corners: SurveyPoint[] }).corners.map((c) => c.pointId)).toContain("11");
    const s = withSecondReading(before, P, AT);
    expect(s.leftOut).toEqual([{ line: "l8", points: ["4", "6"], note: "", at: AT.toISOString(), instead: ["l4"] }]);
    expect(lotOf(s.document, P)).toEqual(["1 2 4 5"]);
    expect(linesOf(s.document, P)).not.toContain("4-6");
    expect(linesOf(s.document, P)).toContain("4-5");
    // Said on both: the line left out, and the line its reads count for, which waits for the surveyor.
    expect(sketchCheckFindings(s.document, P).find((f) => f.code === "SKETCH_LEFT_OUT")?.message).toBe(
      "Farbaek left out the line through 4, 6: an independent check of the sketch finds the line through 4, 5 drawn instead, ending at the other shot of the same post, and doesn't find this one. The reads that drew it count for that line.",
    );
    const east = interpretDocument(s.document, P)!.proposals.find((p) => p.kind === "line" && p.from.includes("l4"))!;
    expect(east.level).toBe("check");
    expect(east.evidence).toContain("The reads that drew the line through 4 and 6 count for this one: an independent check of the sketch finds this one drawn instead, ending at the other shot of the same post, so that one was left out.");
    expect(sketchRecordSchema.safeParse(s.document.sketch).success).toBe(true);
    // Put back in one press: the lot is drawn round 6 again.
    const back = withLinePutBack(s.document, P, "l8")!;
    expect(lotOf(back.document, P)).toEqual(["1 2 4 6"]);
  });

  it("counts reads only for a line that's drawn and read by count, and never from a line left out with doubt", () => {
    const d = read(P, LINES);
    const lot = (leftOut: NonNullable<NonNullable<SurveyDocument["sketch"]>["leftOut"]>) => {
      const i = interpretDocument({ ...d, sketch: { ...d.sketch!, leftOut } }, P)!;
      return (i.proposals.find((p) => p.kind === "lot") as { corners: SurveyPoint[] } | undefined)?.corners.map((c) => c.pointId).sort().join(" ");
    };
    const at = AT.toISOString();
    expect(lot([{ line: "l8", points: ["4", "6"], note: "", at, instead: ["l4"] }])).toBe("1 2 4 5");
    // Named, but itself left out: nothing is counted.
    expect(lot([{ line: "l8", points: ["4", "6"], note: "", at, instead: ["l4"] }, { line: "l4", points: ["4", "5"], note: "", at }])).not.toBe("1 2 4 5");
    // Left out with no line named (read once, with doubt): nothing is counted.
    expect(lot([{ line: "l8", points: ["4", "6"], note: "", at }])).toContain("11");
    const record = { model: "m", readAt: at, files: ["s.jpg"], readings: [], unreadable: [] };
    expect(sketchRecordSchema.safeParse({ ...record, leftOut: [{ line: "l8", points: ["4", "6"], note: "", at, instead: ["x4"] }] }).success).toBe(false);
    expect(sketchRecordSchema.safeParse({ ...record, leftOut: [{ line: "l8", points: ["4", "6"], note: "", at, instead: [] }] }).success).toBe(false);
  });

  it("counts reads only while the named line is still its twin and has fewer reads, and says only what's true (review of stage 343)", () => {
    const at = AT.toISOString();
    const left = { line: "l8", points: ["4", "6"], note: "", at, instead: ["l4"] };
    const leftSaid = (d: SurveyDocument, pts: readonly SurveyPoint[]) => sketchCheckFindings({ ...d, sketch: { ...d.sketch!, check: { model: "claude-opus-5-5", at, items: [], missing: [] } } }, pts).find((f) => f.code === "SKETCH_LEFT_OUT")?.message;
    const lotNow = (d: SurveyDocument, pts: readonly SurveyPoint[]) => (interpretDocument(d, pts)!.proposals.find((p) => p.kind === "lot") as { corners: SurveyPoint[] } | undefined)?.corners.map((c) => c.pointId).sort().join(" ");
    // The surveyor corrects 5 to 9, a point 13 m from 6: 4 to 9 is no longer 4 to 6's twin, so nothing is counted for it.
    const P9 = pointsOf({ 1: [0, 0], 2: [0, 12], 4: [20, 12], 5: [20, 0], 6: [19.88, 0], 11: [-1, 16], 9: [30, -8] });
    const base = read(P9, [...LINES, L("l10", ["9", "1"], "WF", 3)]);
    const corrected: SurveyDocument = { ...base, sketch: { ...base.sketch!, leftOut: [left], corrections: [{ file: "s.jpg", label: "5", to: "9", by: null, at }] } };
    expect(lotNow(corrected, P9)).not.toBe("1 2 4 9");
    expect(interpretDocument(corrected, P9)!.proposals.some((p) => p.evidence.some((e) => e.startsWith("The reads that drew")))).toBe(false);
    expect(leftSaid(corrected, P9)).toBe("Farbaek left out the line through 4, 6: an independent check of the sketch doesn't find it drawn.");
    // Its twin drawn by more reads than it: counting changes nothing, so it isn't said, and the twin isn't held back for it.
    const more = read(P, LINES.map((l) => (l.id === "l4" ? { ...l, reads: 3 } : l)));
    const twinFirst: SurveyDocument = { ...more, sketch: { ...more.sketch!, leftOut: [left] } };
    expect(leftSaid(twinFirst, P)).toBe("Farbaek left out the line through 4, 6: an independent check of the sketch finds the line through 4, 5 drawn instead, ending at the other shot of the same post, and doesn't find this one.");
    expect(interpretDocument(twinFirst, P)!.proposals.find((p) => p.kind === "line" && p.from.includes("l4"))!.evidence.some((e) => e.startsWith("The reads that drew"))).toBe(false);
    // A line left out once, with doubt, names no twin when the second reading leaves it out.
    const once = checked(read(P, LINES.map((l) => (l.id === "l8" ? { ...l, reads: 1 } : l))));
    expect(withSecondReading(once, P, AT).leftOut.every((l) => l.instead === undefined)).toBe(true);
  });
});

describe("a point a line was carried to, on the photo", () => {
  // The far side 10-9 runs on to 7, which has no number written at it; 10 and 9 are written 100 px nearer the lot than to scale, as a
  // sketch squeezes a road's far side in.
  const XY0: XY = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 11: [10, 15], 10: [-8, 30], 9: [-8, 18], 7: [-8.1, 12] };
  const P = pointsOf(XY0);
  const ph = (l: string, dx = 0) => ({ x: 200 + 20 * XY0[l]![0] + dx, y: 700 - 20 * XY0[l]![1] });
  const readings = ["1", "2", "3", "4", "11", "10", "9"].map((l, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: l, from: "", to: "", near: "", photo: ph(l, l === "10" || l === "9" ? 100 : 0) }));
  const FAR = { id: "l1", file: "s.jpg", points: ["10", "9"], label: "WF", style: "single" as const, closes: false, certain: true, runsOn: "end" as const };
  const plan = () => {
    const d: SurveyDocument = {
      ...emptyDocument(),
      codes: commonCodes(),
      sketch: { model: "claude-opus-5-5", readAt: "2026-12-01T13:00:00Z", files: ["s.jpg"], readings, unreadable: [], drawing: { lines: [FAR], symbols: [{ id: "s1", file: "s.jpg", kind: "post", label: "", at: "7" }], areas: [] } },
    };
    return withCarriedLines(applySketch(d, interpretDocument(d, P)!, { points: P }).document, P, AT).document;
  };

  it("is drawn where the sketch's stroke carries on to, straight on from its two numbers, not where the fit puts it", () => {
    const d = plan();
    const fit = photoPlaces(placedNumbers(d.sketch!.readings), P, "s.jpg")!;
    const seven = P.find((p) => p.pointId === "7")!;
    const on = carriedOnPhoto(d, P, "s.jpg", fit).get(seven.id)!;
    // 10 at (140, 100) and 9 at (140, 340) as written; 7 is 6 m on past 9 from a 12 m stroke: half as far again.
    expect(on.x).toBeCloseTo(140, 0);
    expect(on.y).toBeCloseTo(460, 0);
    expect(Math.abs(fit(seven).x - on.x)).toBeGreaterThan(50);
    const o = planOnSketch(d, P, "s.jpg")!;
    const at = (l: string) => o.points.find((q) => q.label === l)!.at;
    expect(at("7")).toEqual([140, 460]);
    // Straight with 10 and 9 on the photo, as the sketch draws the stroke.
    const [a, b, c] = [at("10"), at("9"), at("7")];
    expect(Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))).toBeLessThan(1);
    // The check is asked about it there too.
    expect(checkPlaces(d, P, ["s.jpg"]).find((v) => v.point === "7")).toMatchObject({ x: 140, y: 460 });
  });

  it("says what a check saw at a point only where the check looked for it", () => {
    const d = plan();
    const fit = photoPlaces(placedNumbers(d.sketch!.readings), P, "s.jpg")!(P.find((p) => p.pointId === "7")!);
    const place = (x: number, y: number) => ({ point: "7", file: "s.jpg", x: Math.round(x), y: Math.round(y), seen: "nothing" as const, written: "", note: "", used: false });
    const withPlace = (x: number, y: number): SurveyDocument => ({ ...d, sketch: { ...d.sketch!, check: { model: "claude-opus-5-5", at: AT.toISOString(), items: [], missing: [], places: [place(x, y)] } } });
    const seen = (doc: SurveyDocument) => planOnSketch(doc, P, "s.jpg")!.points.find((q) => q.label === "7")!.seen;
    // Looked where the fit put it, before the line was carried: says nothing about where 7 is drawn now.
    expect(seen(withPlace(fit.x, fit.y))).toBeUndefined();
    expect(seen(withPlace(140, 460))).toEqual({ what: "nothing", written: "" });
  });

  it("keeps the doubt at a point drawn at its settled place, where the check was asked to look (review of stage 343)", () => {
    const d = plan();
    const asked = checkPlaces(d, P, ["s.jpg"]).find((v) => v.point === "9")!;
    // 9 settled 60 px right of where the check is asked about it: drawn there, and the check's "nothing" there still shows.
    const settled: SurveyDocument = {
      ...d,
      sketch: {
        ...d.sketch!,
        settled: [{ file: "s.jpg", x: asked.x + 60, y: asked.y, read: "?", to: "9", how: "mark", reads: 1 }],
        check: { model: "claude-opus-5-5", at: AT.toISOString(), items: [], missing: [], places: [{ point: "9", file: "s.jpg", x: asked.x, y: asked.y, seen: "nothing", written: "", note: "", used: true }] },
      },
    };
    const o = planOnSketch(settled, P, "s.jpg")!;
    const q = o.points.find((x) => x.label === "9");
    expect(q?.at).toEqual([asked.x + 60, asked.y]);
    expect(q?.seen).toEqual({ what: "nothing", written: "" });
  });
});
