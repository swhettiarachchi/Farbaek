import { describe, expect, it } from "vitest";
import { wholeRead } from "./fixture";
import { keepImport, keptImport, type ReadInHand } from "./kept-import";

const hand = (): ReadInHand => ({
  raw: wholeRead(),
  words: "Import all the details",
  open: true,
  groups: null,
  choice: { as: "same", taken: new Map([["sheet.village", ""]]), mine: new Set(["sheet.alias"]), confirmed: new Set(["sheet.village"]), off: new Set(["sheet.district"]), edits: { "sheet.landName": "Kosgahawatta" } },
});
/** As the browser gives it back: plain data. */
const stored = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;

describe("an old plan's read kept in the browser", () => {
  it("comes back with every choice, the unticked ones with it", () => {
    expect(keptImport("p1", stored(keepImport("p1", hand())))).toEqual(hand());
  });

  it("still opens one kept before unticked things were remembered", () => {
    const old = stored(keepImport("p1", hand())) as { choice: { off?: string[] } };
    delete old.choice.off;
    const back = keptImport("p1", old)!;
    expect(back.choice!.off).toBeUndefined();
    expect(back.choice!.taken.get("sheet.village")).toBe("");
  });

  it("is another plan's for another project, and nothing when its form isn't known", () => {
    expect(keptImport("p2", stored(keepImport("p1", hand())))).toBeNull();
    expect(keptImport("p1", { ...(stored(keepImport("p1", hand())) as object), v: 99 })).toBeNull();
    expect(keptImport("p1", null)).toBeNull();
  });
});
