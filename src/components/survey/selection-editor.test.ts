/** Choosing points by their numbers (stage 253, ADR 0261). Drawing a line is hand-tools.test.ts. SYNTHETIC points only. */
import { describe, expect, it } from "vitest";
import type { SurveyPoint } from "@/core/survey/parcel";
import { pointsFromNumbers } from "./selection-editor";

const pt = (id: string, pointId: string): SurveyPoint => ({ id, pointId, e: 0, n: 0, z: null, code: null });
const POINTS = [pt("a", "1"), pt("b", "2"), pt("c", "3"), pt("d", "7"), pt("e", "7")];

describe("points by the numbers the surveyor types", () => {
  it("takes commas, semicolons or spaces, in order, each one surveyed point", () => {
    expect(pointsFromNumbers("1, 2 3", POINTS)).toEqual({ ids: ["a", "b", "c"] });
    expect(pointsFromNumbers(" 3,2,,1 ", POINTS)).toEqual({ ids: ["c", "b", "a"] });
    expect(pointsFromNumbers("1; 2;3", POINTS)).toEqual({ ids: ["a", "b", "c"] });
  });
  it("never invents a point", () => {
    expect(pointsFromNumbers("1, 9", POINTS)).toEqual({ problem: "There's no point 9 on this plan." });
  });
  it("never picks between two that share a number, unless the item already uses one of them", () => {
    expect(pointsFromNumbers("1, 7", POINTS)).toEqual({ problem: "More than one surveyed point is numbered 7, so the number alone can't say which. Renumber one in the survey files, or keep the corner that's there." });
    expect(pointsFromNumbers("1, 7", POINTS, ["a", "e"])).toEqual({ ids: ["a", "e"] });
  });
});

it("a name typed in the other case is the same name, when only one point has it", () => {
  const all = [...POINTS, pt("x", "D1"), pt("y", "T2"), pt("z", "t2")];
  expect(pointsFromNumbers("1 d1", all)).toEqual({ ids: ["a", "x"] });
  expect(pointsFromNumbers("t2", all)).toEqual({ ids: ["z"] });
  expect(pointsFromNumbers("d9", all)).toEqual({ problem: "There's no point d9 on this plan." });
});
