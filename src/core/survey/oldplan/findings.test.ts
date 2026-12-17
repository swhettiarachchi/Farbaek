/**
 * What the plan's checks say of an old plan's figures, and what a start says of a read (stage 360, ADR 0365). SYNTHETIC: a made-up
 * lot of 30 by 20 m.
 */
import { describe, expect, it } from "vitest";
import { emptyDocument, type SurveyDocument } from "../document";
import { checkFigures, mergeFigures, type FiguresOutput } from "./figures";
import { areaSentence, closureSentence, oldFigureFindings } from "./findings";
import { figuresSentence, oldPlanProjectName, startedSentence } from "./start";

type Leg = FiguresOutput["lots"][number]["legs"][number];
const leg = (from: string, to: string, bearing: string, distance: string): Leg => ({ from, to, bearing, distance, clear: "clear" });
const RECT = [leg("1", "2", "90° 00' 00\"", "30.00"), leg("2", "3", "180° 00' 00\"", "20.00"), leg("3", "4", "270° 00' 00\"", "30.00"), leg("4", "1", "0° 00' 00\"", "20.00")];
const copy = (legs: Leg[], extent = "0 A. 0 R. 23.72 P."): FiguresOutput => ({ lots: [{ label: "X", sup: "", extent, from: "table", file: "1", page: "1", part: "bottom", legs }], coordinates: [], distanceUnit: "metres", north: "", scale: "", questions: [] });
const AT = "2026-12-17T08:00:00.000Z";
const plan = (first: FiguresOutput, second: FiguresOutput = first, drawn = false): SurveyDocument => {
  const record = mergeFigures(first, second, AT).record;
  return { ...emptyDocument(), detailsRead: { at: AT, toPlace: [], legend: [], figures: drawn ? { ...record, drawn: { at: AT, lots: ["X"] } } : record } };
};
const codes = (doc: SurveyDocument, points: number) => oldFigureFindings(doc, points).map((f) => f.code);

describe("what the plan's checks say of an old plan's figures", () => {
  it("says nothing for a plan that keeps none", () => {
    expect(oldFigureFindings(emptyDocument(), 0)).toEqual([]);
  });

  it("says figures are waiting while nothing is drawn from them, and nothing once a survey's own points are in", () => {
    const f = oldFigureFindings(plan(copy(RECT)), 0);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ code: "OLD_FIGURES_WAITING", severity: "information", blocks: [] });
    expect(f[0]!.message).toBe("The old plan's bearings and distances for lot X are kept with this plan, not yet drawn.");
    expect(codes(plan(copy(RECT)), 12)).toEqual([]);
  });

  it("says on a plan drawn from them that its points weren't measured, and nothing more when the figures are clean", () => {
    const f = oldFigureFindings(plan(copy(RECT), copy(RECT), true), 4);
    expect(f.map((x) => x.code)).toEqual(["PLAN_FROM_OLD_FIGURES"]);
    expect(f[0]).toMatchObject({ severity: "professional_review", blocks: [] });
    expect(f[0]!.message).toBe("This plan's points were worked out from the bearings and distances an old plan prints (lot X), from an assumed starting point. They weren't measured on the ground.");
    expect(f[0]!.detail).toContain("The old plan doesn't say which north its bearings are from.");
  });

  it("names a drawn lot whose copies differ, whose figures don't close, or whose area isn't the printed extent", () => {
    const wrong = [RECT[0]!, leg("2", "3", "180° 00' 00\"", "26.00"), RECT[2]!, RECT[3]!];
    expect(codes(plan(copy(RECT), copy(wrong), true), 4)).toEqual(["PLAN_FROM_OLD_FIGURES", "OLD_FIGURES_READS_DIFFER"]);
    const miss = oldFigureFindings(plan(copy(wrong), copy(wrong), true), 4);
    expect(miss.map((x) => x.code)).toContain("OLD_FIGURES_DONT_CLOSE");
    const said = miss.find((x) => x.code === "OLD_FIGURES_DONT_CLOSE")!;
    expect(said.message).toMatch(/^Lot X's figures from the old plan miss closing by 6\.000 m, more than their rounding explains/);
    // In a rectangle either of two opposite sides would explain it, so neither is pointed at: a pointer is given only when one figure alone does.
    expect(said.detail).toBe("No single figure explains it: a figure is misread, or the old plan's own figures don't close.");
    expect(said.action).toContain("Nothing was adjusted to make it close.");
    expect(codes(plan(copy(RECT, "0 A. 0 R. 32.72 P."), copy(RECT, "0 A. 0 R. 32.72 P."), true), 4)).toEqual(["PLAN_FROM_OLD_FIGURES", "OLD_FIGURES_AREA_DIFFERS"]);
  });

  it("stops saying a side differs once the surveyor has checked it", () => {
    const wrong = [RECT[0]!, leg("2", "3", "180° 00' 00\"", "26.00"), RECT[2]!, RECT[3]!];
    const doc = plan(copy(RECT), copy(wrong), true);
    doc.detailsRead!.figures!.lots[0]!.legs[1]!.checked = true;
    expect(codes(doc, 4)).toEqual(["PLAN_FROM_OLD_FIGURES"]);
  });
});

describe("what a start says of a read", () => {
  const sheet = (landName: string, number: string): SurveyDocument => ({ ...emptyDocument(), sheet: { ...emptyDocument().sheet, landName, previousPlan: { ...emptyDocument().sheet.previousPlan, number } } });
  const NOW = new Date("2026-12-17T08:00:00Z");
  it("names the project from the surveyor's words, else from what was read, else the day: never a made-up name", () => {
    expect(oldPlanProjectName("  My   job ", sheet("Sample Watta", "806/1999"), NOW)).toBe("My job");
    expect(oldPlanProjectName("", sheet("Sample Watta", "806/1999"), NOW)).toBe("Sample Watta, from Plan 806/1999");
    expect(oldPlanProjectName("", sheet("Sample Watta", ""), NOW)).toBe("Sample Watta");
    expect(oldPlanProjectName("", sheet("", "806/1999"), NOW)).toBe("From Plan 806/1999");
    expect(oldPlanProjectName("", sheet("", ""), NOW)).toBe("From an old plan, 17 Dec 2026");
    expect(oldPlanProjectName("x".repeat(300), sheet("", ""), NOW)).toHaveLength(120);
  });

  const said = { reads: 2 as const, lots: 2, sides: 9, coordinates: 0, replaces: false, dropped: [], questions: [] };
  it("says what the figures came to, with how many copies stand behind them", () => {
    expect(figuresSentence(undefined)).toBe("");
    expect(figuresSentence(said)).toBe("Copied twice and set side by side: the bearings and distances of 2 lots (9 sides).");
    expect(figuresSentence({ ...said, reads: 1, lots: 1, sides: 4, coordinates: 6, replaces: true })).toBe("Copied once, since the second copy didn't come back, so nothing can be called agreed: the bearings and distances of 1 lot (4 sides) and 6 listed coordinates. They take the place of the figures read before.");
    expect(figuresSentence({ ...said, lots: 0, sides: 0 })).toBe("No bearings, distances or coordinates were found printed on it.");
    expect(figuresSentence({ ...said, reads: 0, lots: 0, sides: 0, missed: "The figures couldn't be copied this time." })).toBe("The figures couldn't be copied this time.");
  });

  it("says what a started plan holds", () => {
    expect(startedSentence(1, { ...said, lots: 1, sides: 4 })).toBe("1 detail read from the old plan and put on the new plan, each waiting for you to confirm it. The figures of 1 lot are kept for you to check, then draw from.");
    expect(startedSentence(0, said)).toBe("No title details could be read from the old plan. The figures of 2 lots are kept for you to check, then draw from.");
  });
});

describe("what the figures card says of one lot", () => {
  const checkOf = (legs: Leg[], extent = "0 A. 0 R. 23.72 P.", unit: "metres" | "" = "metres") => {
    const record = mergeFigures({ ...copy(legs, extent), distanceUnit: unit }, { ...copy(legs, extent), distanceUnit: unit }, AT).record;
    return checkFigures(record)[0]!;
  };

  it("says how the figures close, with what their rounding explains", () => {
    expect(closureSentence(checkOf(RECT))).toBe("Its figures close exactly round 100.00 m.");
    const off = [RECT[0]!, leg("2", "3", "180° 00' 00\"", "20.01"), RECT[2]!, RECT[3]!];
    expect(closureSentence(checkOf(off))).toMatch(/^Its figures miss closing by 0\.010 m round 100\.01 m, which the rounding of the printed figures explains \(up to \d+\.\d{3} m\)\.$/);
    const wrong = [RECT[0]!, leg("2", "3", "180° 00' 00\"", "26.00"), RECT[2]!, RECT[3]!];
    expect(closureSentence(checkOf(wrong))).toMatch(/^Its figures miss closing by 6\.000 m round 106\.00 m\. The rounding of the printed figures explains up to \d+\.\d{3} m\. No single figure explains it/);
  });

  it("says why a closure can't be worked out yet, and never a figure in its place", () => {
    expect(closureSentence(checkOf([RECT[0]!, leg("2", "3", "", "20.00"), RECT[2]!, RECT[3]!]))).toBe("Its closure can't be worked out yet: 1 side has no bearing or distance Farbaek can read for certain.");
    expect(closureSentence(checkOf(RECT, "0 A. 0 R. 23.72 P.", ""))).toBe("Its closure can't be worked out yet: the unit of its distances isn't known.");
    expect(closureSentence(checkOf([]))).toBe("No sides were read for it.");
    expect(areaSentence(checkOf(RECT, "0 A. 0 R. 23.72 P.", ""))).toBe("");
  });

  it("sets the area the figures enclose beside the extent the plan prints", () => {
    expect(areaSentence(checkOf(RECT))).toBe("The area its figures enclose is 600.0 m\u00b2 (0A 0R 23.72P). The plan prints 0 A. 0 R. 23.72 P.: they agree within 1%.");
    expect(areaSentence(checkOf(RECT, "0 A. 0 R. 32.72 P."))).toMatch(/^The area its figures enclose is 600\.0 m\u00b2 \(0A 0R 23\.72P\)\. The plan prints 0 A\. 0 R\. 32\.72 P\.: they differ by 227\.6 m\u00b2 \(27\.5%\)\.$/);
    expect(areaSentence(checkOf(RECT, ""))).toBe("The area its figures enclose is 600.0 m\u00b2 (0A 0R 23.72P). The plan prints no extent for it that Farbaek can read, so there is nothing to set it against.");
  });
});
