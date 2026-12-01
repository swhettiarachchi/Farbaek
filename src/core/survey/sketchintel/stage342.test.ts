/**
 * A line carried on to the surveyed point it reaches (stage 342, ADR 0344). SYNTHETIC: a wall 4-1-2-3 and a fence on the road's far side
 * drawn from 10 past 9, running on, with the next shot 7 straight on beyond 9 (as plan 2936's far side, whose box at 7 has no number). No
 * model is called: what a check found is written here as Farbaek keeps it.
 */
import { describe, expect, it } from "vitest";
import { sketchRecordSchema } from "../autosurvey/sketch";
import { commonCodes } from "../codes";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { applySketch } from "./apply";
import { CARRY, carriedDrawing, linesToCarry, straightOn } from "./carry";
import type { SketchDrawing } from "./drawing";
import { interpretDocument } from "./findings";
import { withCarriedLines } from "./second-reading";
import { sketchCheckFindings } from "./verify";

type XY = Record<string, [number, number]>;
/** 7 lies 0.1 m off the far side's line, 6 m on from 9; 12 is farther on, and 13 off to the side. */
const BASE: XY = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 10: [-8, 30], 9: [-8, 18], 7: [-8.1, 12], 12: [-8.2, 6], 13: [-20, 5] };
const pointsOf = (xy: XY): SurveyPoint[] => Object.entries(xy).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const POINTS = pointsOf(BASE);
const AT = new Date("2026-12-01T12:00:00Z");
const WALL = { id: "l1", file: "s.jpg", points: ["4", "1", "2", "3"], label: "MW", style: "single" as const, closes: false, certain: true };
const FAR = { id: "l2", file: "s.jpg", points: ["10", "9"], label: "WF", style: "single" as const, closes: false, certain: true, runsOn: "end" as const };

/** The plan as a read of this sketch draws it, each item waiting for the surveyor. */
function read(o: { lines?: SketchDrawing["lines"]; symbols?: SketchDrawing["symbols"]; points?: readonly SurveyPoint[] } = {}): SurveyDocument {
  const points = o.points ?? POINTS;
  const d: SurveyDocument = {
    ...emptyDocument(),
    codes: commonCodes(),
    sketch: { model: "claude-opus-5-5", readAt: "2026-12-01T11:00:00Z", files: ["s.jpg"], readings: [], unreadable: [], drawing: { lines: o.lines ?? [WALL, FAR], symbols: o.symbols ?? [], areas: [] } },
  };
  return applySketch(d, interpretDocument(d, points)!, { points }).document;
}
/** The plan with a check that found these lines drawn on the sketch and not on the plan. */
const found = (d: SurveyDocument, missing: string[][], which: "check" | "crossCheck" = "check", model = which === "check" ? "claude-opus-5-5" : "gpt-6.1-terra"): SurveyDocument => ({
  ...d,
  sketch: { ...d.sketch!, [which]: { model, at: AT.toISOString(), items: [], missing: missing.map((points) => ({ file: "s.jpg", points, label: "" })) } },
});
const lines = (d: SurveyDocument, points = POINTS) => d.features.map((f) => `${f.points.map((id) => points.find((p) => p.id === id)!.pointId).join("-")}${f.runsOn ? ` on ${f.runsOn}` : ""}`);

describe("a line carried on to the point it reaches", () => {
  it("carries the far side on to 7 when the check finds the line from 9 to 7 drawn, says why, and waits for the surveyor", () => {
    const before = found(read(), [["9", "7"]]);
    expect(lines(before)).toEqual(["4-1-2-3", "10-9 on end"]);
    expect(sketchCheckFindings(before, POINTS).some((f) => f.code === "SKETCH_CHECK_MISSING")).toBe(true);
    const c = withCarriedLines(before, POINTS, AT);
    expect(c.carried).toEqual([{ line: "l2", end: "end", from: "9", to: "7", seen: ["check"], by: ["claude-opus-5-5"], at: AT.toISOString() }]);
    // The line now ends at 7 and no longer runs on there.
    expect(lines(c.document)).toEqual(["4-1-2-3", "10-9-7"]);
    expect(c.removed).toHaveLength(1);
    expect(c.added).toHaveLength(1);
    const key = c.added[0]!;
    expect(c.document.provenance[key]).toMatchObject({ source: "ai_photo" });
    expect(c.document.provenance[key]?.reviewed).toBeFalsy();
    const i = interpretDocument(c.document, POINTS)!;
    const line = i.proposals.find((p) => p.kind === "line" && p.from.includes("l2"))!;
    expect(line.level).toBe("check");
    expect(line.evidence.join(" ")).toContain("Carried on from 9 to 7 by Farbaek: the sketch draws the line running on past 9, 7 is the next surveyed point straight on (within 0.10 m of the line from 10 through 9, carried on), and an independent check of the sketch by Claude Opus 5.5 found the line from 9 to 7 drawn.");
    expect(i.questions.find((q) => q.answeredBy === "confirm" && /carried/.test(q.text))?.text).toBe(
      'Farbaek carried the line 10, 9 and 7 ("WF") on from 9 to 7, the next surveyed point straight on: the reads drew it running on past 9, and an independent check of the sketch by Claude Opus 5.5 found the line from 9 to 7 drawn.',
    );
    // The check's line is drawn now, so it's no longer asked for.
    expect(sketchCheckFindings(c.document, POINTS).some((f) => f.code === "SKETCH_CHECK_MISSING")).toBe(false);
    expect(surveyDocumentSchema.safeParse(c.document).success).toBe(true);
    // Done once: the step after the checks never carries it twice.
    expect(withCarriedLines(c.document, POINTS, AT).carried).toEqual([]);
  });

  it("takes the second check by another company's model, named, and a post drawn at the point, with no check at all", () => {
    const cross = withCarriedLines(found(read(), [["10", "9", "7"]], "crossCheck"), POINTS, AT);
    expect(cross.carried.map((c) => c.seen)).toEqual([["crossCheck"]]);
    expect(interpretDocument(cross.document, POINTS)!.questions.some((q) => q.text.includes("a second check by GPT-6.1 Terra found the line from 9 to 7 drawn"))).toBe(true);
    const post = withCarriedLines(read({ symbols: [{ id: "s1", file: "s.jpg", kind: "post", label: "", at: "7" }] }), POINTS, AT);
    expect(post.carried.map((c) => [c.to, c.seen])).toEqual([["7", ["mark"]]]);
    expect(lines(post.document)).toEqual(["4-1-2-3", "10-9-7"]);
    expect(interpretDocument(post.document, POINTS)!.questions.some((q) => q.text.endsWith("and a post or stone is drawn at 7."))).toBe(true);
  });

  it("never carries a line on the coordinates alone, past a bend, past a nearer point, or to a point drawn by something else", () => {
    // Nothing but the coordinates: the line stays as read, running on.
    expect(withCarriedLines(read(), POINTS, AT).carried).toEqual([]);
    // A tree drawn at 7 is no mark of a line's end.
    expect(withCarriedLines(read({ symbols: [{ id: "s1", file: "s.jpg", kind: "tree", label: "", at: "7" }] }), POINTS, AT).carried).toEqual([]);
    // 7 off the line by more than the engine's measure for a side: the line would turn there, and 12 is the point straight on.
    const bent = pointsOf({ ...BASE, 7: [-8.6, 12] });
    expect(straightOn(bent.find((p) => p.pointId === "10")!, bent.find((p) => p.pointId === "9")!, bent)?.point.pointId).toBe("12");
    expect(withCarriedLines(found(read({ points: bent }), [["9", "7"]]), bent, AT).carried).toEqual([]);
    // A point nearer on the way: the check's line to 7 would pass it.
    const nearer = pointsOf({ ...BASE, 12: [-8.05, 15] });
    expect(withCarriedLines(found(read({ points: nearer }), [["9", "7"]]), nearer, AT).carried).toEqual([]);
    // 7 already on another line the sketch draws.
    const busy = read({ lines: [WALL, FAR, { id: "l3", file: "s.jpg", points: ["7", "13"], label: "WF", style: "single", closes: false, certain: true }] });
    expect(withCarriedLines(found(busy, [["9", "7"]]), POINTS, AT).carried).toEqual([]);
    // A line not drawn running on at that end.
    const { runsOn: _drop, ...ended } = FAR;
    void _drop;
    expect(withCarriedLines(found(read({ lines: [WALL, ended] }), [["9", "7"]]), POINTS, AT).carried).toEqual([]);
    expect(withCarriedLines(found(read({ lines: [WALL, { ...FAR, runsOn: "start" }] }), [["9", "7"]]), POINTS, AT).carried).toEqual([]);
  });

  it("never carries a line cut back at our corner, a short stroke, a stroke round a corner with no number, or on a check's line of another kind", () => {
    // Lot 1-2-3-4 from the wall and a fence 3-4 drawn on past corner 4, with 7 straight on: what's past our corner is the neighbour's.
    const lot = pointsOf({ 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 7: [20.05, -6] });
    const fenced = found(read({ points: lot, lines: [WALL, { ...FAR, points: ["3", "4"] }] }), [["4", "7"]]);
    expect(fenced.lots).toHaveLength(1);
    expect(withCarriedLines(fenced, lot, AT).carried).toEqual([]);
    // A last stroke 1 m long can't carry a line 25 m on to a post 4 m to its side; one under a metre gives no direction at all.
    const far = pointsOf({ 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 10: [-8, 30], 9: [-8, 29], 13: [-12, 4] });
    expect(withCarriedLines(read({ points: far, symbols: [{ id: "s1", file: "s.jpg", kind: "post", label: "", at: "13" }] }), far, AT).carried).toEqual([]);
    const close = pointsOf({ ...BASE, 9: [-8, 29.5] });
    expect(straightOn(close.find((p) => p.pointId === "10")!, close.find((p) => p.pointId === "9")!, close)).toBeNull();
    // A square corner with no number before the end: the last stroke runs from the corner, not from 10.
    const turned = pointsOf({ 11: [-20, 0], 10: [0, 0], 9: [10, 10], 7: [15, 15] });
    const round = read({ points: turned, lines: [{ ...WALL, points: ["11", "10"] }, { ...FAR, points: ["10", "corner", "9"] }], symbols: [{ id: "s1", file: "s.jpg", kind: "post", label: "", at: "7" }] });
    expect(withCarriedLines(round, turned, AT).carried).toEqual([]);
    // The check found a wall from 9 to 7, and the far side is a fence: never carried, and the check's line is still asked for.
    const walled = read();
    const wall = { ...walled, sketch: { ...walled.sketch!, check: { model: "claude-opus-5-5", at: AT.toISOString(), items: [], missing: [{ file: "s.jpg", points: ["9", "7"], label: "MW" }] } } };
    expect(withCarriedLines(wall, POINTS, AT).carried).toEqual([]);
    expect(sketchCheckFindings(wall, POINTS).some((f) => f.code === "SKETCH_CHECK_MISSING")).toBe(true);
    const fence = { ...wall, sketch: { ...wall.sketch, check: { ...wall.sketch.check, missing: [{ file: "s.jpg", points: ["9", "7"], label: "WF" }] } } };
    expect(withCarriedLines(fence, POINTS, AT).carried.map((c) => c.to)).toEqual(["7"]);
    // A check's line round a corner with no number between 9 and 7 isn't a straight leg between them.
    expect(withCarriedLines(found(read(), [["9", "corner", "7"]]), POINTS, AT).carried).toEqual([]);
  });

  it("leaves a line the surveyor confirmed as it is", () => {
    const d = found(read(), [["9", "7"]]);
    const key = Object.keys(d.provenance).find((k) => k.startsWith("feature:") && lines({ ...d, features: d.features.filter((f) => `feature:${f.id}` === k) })[0]?.startsWith("10-9"))!;
    const confirmed: SurveyDocument = { ...d, provenance: { ...d.provenance, [key]: { ...d.provenance[key]!, reviewed: true } } };
    expect(linesToCarry(confirmed, interpretDocument(confirmed, POINTS), POINTS, AT)).toEqual([]);
  });

  it("draws a carried line as read once it no longer ends where it was carried from, and keeps the record honest", () => {
    const drawing: SketchDrawing = { lines: [{ ...FAR, points: ["10", "8"] }], symbols: [], areas: [] };
    const carried = [{ line: "l2", end: "end" as const, from: "9", to: "7", seen: ["check" as const], at: AT.toISOString() }];
    expect(carriedDrawing(drawing, carried)).toEqual({ drawing, applied: [] });
    // Another line, or a stroke the surveyor joined, reaching 7 after a correction: the carried line would join it, so it's drawn as read.
    const joined: SketchDrawing = { lines: [FAR, { ...WALL, id: "l3", points: ["7", "13"] }], symbols: [], areas: [] };
    expect(carriedDrawing(joined, carried).applied).toEqual([]);
    expect(carriedDrawing({ lines: [FAR], symbols: [], areas: [] }, carried, [{ points: ["13", "7"] }]).applied).toEqual([]);
    expect(carriedDrawing({ lines: [FAR], symbols: [], areas: [] }, carried).applied).toEqual(carried);
    // Run on at both ends and carried at one: it still runs on at the other.
    const both = carriedDrawing({ lines: [{ ...FAR, runsOn: "both" }], symbols: [], areas: [] }, [{ ...carried[0]!, from: "9" }]);
    expect(both.drawing.lines[0]).toMatchObject({ points: ["10", "9", "7"], runsOn: "start" });
    const record = { model: "m", readAt: "2026-12-01T11:00:00Z", files: ["s.jpg"], readings: [], unreadable: [] };
    expect(sketchRecordSchema.safeParse({ ...record, carried }).success).toBe(true);
    expect(sketchRecordSchema.safeParse({ ...record, carried: [{ ...carried[0]!, by: ["gpt-6.1-terra"] }] }).success).toBe(true);
    expect(sketchRecordSchema.safeParse({ ...record, carried: [{ ...carried[0]!, line: "x1" }] }).success).toBe(false);
    expect(sketchRecordSchema.safeParse({ ...record, carried: [{ ...carried[0]!, seen: [] }] }).success).toBe(false);
    expect(sketchRecordSchema.safeParse({ ...record, carried: [{ ...carried[0]!, seen: ["guess"] }] }).success).toBe(false);
    expect(CARRY.onLineM).toBe(0.25);
  });
});
