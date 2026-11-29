/** The common list's wire fence (stage 312), and plans given the list before it. */
import { describe, expect, it } from "vitest";
import { codesAreCommonList, commonCodes, COMMON_CODES, lookupCode } from "./codes";
import { classifyLine } from "./sketchintel/classify";

describe("the common list's wire fence", () => {
  it("draws WF, as a surveyor's Reference writes it, as a dashed fence line", () => {
    expect(lookupCode(commonCodes(), "WF")).toEqual({ code: "WF", meaning: "Wire Fence", kind: "line", line: "dashed", legend: true });
    expect(classifyLine("WF", "single", commonCodes()).kind).toBe("fence");
  });

  it("keeps a plan given the list before it on the common list, and one the surveyor changed off it", () => {
    const before = COMMON_CODES.filter((c) => c.code !== "WF").map((c) => ({ ...c }));
    expect(codesAreCommonList(commonCodes())).toBe(true);
    expect(codesAreCommonList(before)).toBe(true);
    expect(codesAreCommonList(before.slice(1))).toBe(false);
    expect(codesAreCommonList([...before, { code: "WF", meaning: "Wire Fence", kind: "line", line: "dashed", legend: true }])).toBe(false);
  });
});
