/** Which plan editor stays open when the page draws again (stage 365). */
import { describe, expect, it } from "vitest";
import { keptFor, type KeptEditor } from "./kept-editor";

describe("the editor across saves", () => {
  const open: KeptEditor = { n: 3, versions: [5, 6], point: null };
  it("stays for the version it opened on and for the ones it saved itself", () => {
    expect(keptFor(open, 5, null)).toBe(open);
    expect(keptFor(open, 6, null)).toBe(open);
  });
  it("opens afresh on a version somebody or something else saved, and on a link to another point", () => {
    expect(keptFor(open, 7, null)).toEqual({ n: 4, versions: [7], point: null });
    expect(keptFor(open, 6, "p1")).toEqual({ n: 4, versions: [6], point: "p1" });
  });
});
