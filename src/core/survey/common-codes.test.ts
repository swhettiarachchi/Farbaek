/** The common list's wire fence (stage 312), the codes a practising surveyor's legends added (stage 327), and plans given the list before. */
import { describe, expect, it } from "vitest";
import { codesAreCommonList, commonCodes, COMMON_CODES, DSR_CODES, lookupCode } from "./codes";
import { classifyArea, classifyLine } from "./sketchintel/classify";

describe("the common list's wire fence", () => {
  it("draws WF, as a surveyor's Reference writes it, as a dashed fence line", () => {
    expect(lookupCode(commonCodes(), "WF")).toEqual({ code: "WF", meaning: "Wire Fence", kind: "line", line: "dashed", legend: true });
    expect(classifyLine("WF", "single", commonCodes()).kind).toBe("fence");
  });

  it("keeps a plan given the list before it on the common list, and one the surveyor changed off it", () => {
    const before = COMMON_CODES.filter((c) => c.code !== "WF" && !["WLF", "IP", "IR", "Br"].includes(c.code)).map((c) => ({ ...c }));
    expect(codesAreCommonList(commonCodes())).toBe(true);
    expect(codesAreCommonList(before)).toBe(true);
    expect(codesAreCommonList(before.slice(1))).toBe(false);
    expect(codesAreCommonList([...before, { code: "WF", meaning: "Wire Fence", kind: "line", line: "dashed", legend: true }])).toBe(false);
  });
});

describe("the codes a practising surveyor's own Reference legends add (stage 327)", () => {
  it("has every code of his seven legends, with his meaning, and its kind", () => {
    const his: [string, string, string][] = [
      ["U", "Undefined", "line"],
      ["MW", "Masonry Wall", "line"],
      ["RW", "Retaining Wall", "line"],
      ["B", "Bank", "line"],
      ["BFDn", "Boundary Foundation", "line"],
      ["WF", "Wire Fence", "line"],
      ["WLF", "Wire Live Fence", "line"],
      ["LF", "Live Fence", "line"],
      ["MDn", "Masonry Drain", "line"],
      ["EDn", "Earth Drain", "line"],
      ["CP", "Concrete Post", "mark"],
      ["EP", "Electric Post", "mark"],
      ["TP", "Telephone Post", "mark"],
      ["IP", "Iron Pipe", "mark"],
      ["IR", "Iron Stake", "mark"],
      ["St", "Stake", "mark"],
      ["OSt", "Old Stake", "mark"],
      ["M", "Mark", "mark"],
      ["P", "Permanent Building", "outline"],
      ["T", "Toilet", "outline"],
      ["Br", "Bath Room", "outline"],
    ];
    for (const [code, meaning, kind] of his) expect(lookupCode(commonCodes(), code), code).toMatchObject({ code, meaning, kind });
  });

  it("reads them on a sketch as what they are: a fence along a line, a building part inside an area", () => {
    expect(classifyLine("WLF", "single", commonCodes()).kind).toBe("fence");
    expect(classifyArea("Br", commonCodes()).kind).toBe("building");
  });

  it("keeps the Survey Department's own meaning on its list: IR there is an iron rod, as its annex 3 writes", () => {
    expect(DSR_CODES.find((c) => c.code === "IR")?.meaning).toBe("Iron Rod");
    expect(lookupCode(commonCodes(), "IR")?.meaning).toBe("Iron Stake");
  });

  it("keeps a plan given the list just before them on the common list", () => {
    const justBefore = COMMON_CODES.filter((c) => !["WLF", "IP", "IR", "Br"].includes(c.code)).map((c) => ({ ...c }));
    expect(codesAreCommonList(justBefore)).toBe(true);
    // A list the surveyor changed, though it carries the new codes, isn't the common list.
    expect(codesAreCommonList(commonCodes().map((c) => (c.code === "IR" ? { ...c, meaning: "Iron Rod" } : c)))).toBe(false);
  });
});
