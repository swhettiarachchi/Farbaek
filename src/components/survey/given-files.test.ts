import { describe, expect, it } from "vitest";
import { takeFiles, whatStays } from "./given-files";

const item = (key: string, kind: "data" | "photo" | "unread" = "data") => ({ key, kind });

describe("files given to a plan", () => {
  it("takes as many as there is room for, counting the ones still being opened, and says how many it left out", () => {
    expect(takeFiles(["a", "b"], 0, 0, 12)).toEqual({ taken: ["a", "b"], over: null });
    expect(takeFiles(["a", "b", "c"], 9, 1, 12)).toEqual({ taken: ["a", "b"], over: "1 more file was left out: Farbaek takes 12 at a time. Update the plan with these first, then add the rest." });
    expect(takeFiles(["a", "b"], 12, 0, 12).taken).toEqual([]);
    expect(takeFiles(["a", "b"], 12, 4, 12).over).toMatch(/^2 more files were left out/);
  });

  it("keeps a file given while the update ran, which was never sent", () => {
    const r = whatStays([item("sketch", "photo"), item("late")], new Set(["sketch"]), new Set(["sketch"]));
    expect(r).toEqual({ stay: [item("late")], consent: false });
  });

  it("keeps photos that couldn't be read, with the say-so given for them, and asks again once another is among them", () => {
    const agreed = new Set(["s1", "s2"]);
    expect(whatStays([item("csv"), item("s1", "photo"), item("s2", "photo")], new Set(["csv"]), agreed)).toEqual({ stay: [item("s1", "photo"), item("s2", "photo")], consent: true });
    expect(whatStays([item("s1", "photo"), item("new", "photo")], new Set(), agreed).consent).toBe(false);
  });

  it("is empty when everything went on, and then nothing is agreed to", () => {
    expect(whatStays([item("csv"), item("s1", "photo"), item("odd", "unread")], new Set(["csv", "s1", "odd"]), new Set(["s1"]))).toEqual({ stay: [], consent: false });
  });
});
