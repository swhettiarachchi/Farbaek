import { describe, expect, it } from "vitest";
import { emptyDocument } from "../document";
import { KEPT_LENGTH, KEPT_MOST, keepMessage, readKept, readyMessages, type ReadyMessage } from "./messages";
import { readCommand } from "./reader";

const doc = () => {
  const d = emptyDocument();
  d.lots = [
    { id: "a", label: "A", sup: "", points: ["1", "2", "3"], note: "" },
    { id: "b", label: "B", sup: "", points: ["2", "3", "4"], note: "" },
  ] as typeof d.lots;
  return d;
};
const all = (over: Partial<Parameters<typeof readyMessages>[0]> = {}): ReadyMessage[] => readyMessages({ doc: doc(), oldPlan: true, approved: false, readOnly: false, ...over }).flatMap((g) => g.items);

describe("ready messages", () => {
  it("each one that is sent at once is read by the local rules, so it works with the AI off", () => {
    const hidden = doc();
    hidden.layers.POINT_NUMBERS = { visible: false, locked: false };
    hidden.layers.DIMENSIONS = { visible: false, locked: false };
    hidden.settings = { ...hidden.settings, paper: "A3", scale: 500 };
    for (const m of [...all(), ...all({ doc: hidden }), ...all({ readOnly: true, oldPlan: false, approved: true })]) {
      if (m.how !== "send") continue;
      const read = readCommand(m.words);
      expect(read, m.words).not.toBeNull();
      if (read!.kind === "output") expect(read!.output.ops.map((o) => o.op), m.words).not.toContain("cannot");
    }
  });

  it("each one to finish reads once the surveyor puts their own value after it", () => {
    const values: Record<string, string> = {
      "scale 1 to ": "500",
      "plan number ": "12/2026",
      "village ": "Samplegama",
      "district ": "Gampaha",
      "previous plan number ": "4/1975",
      "north by ": "Temple Road",
      "add a note saying ": "Sample note",
      "add lot ": "C from points 1 to 4",
      "divide the land into ": "four",
      "save this lettering as ": "Boundary plans",
    };
    const open = all().filter((m) => m.how === "finish");
    expect(open.map((m) => m.words).sort()).toEqual(Object.keys(values).sort());
    for (const m of open) {
      expect(m.words.endsWith(" "), m.words).toBe(true);
      expect(m.label.endsWith(" …"), m.label).toBe(true);
      const read = readCommand(m.words + values[m.words]);
      expect(read, m.words).not.toBeNull();
      expect(read!.kind).toBe("output");
    }
  });

  it("never holds a value of its own: no figure but the paper's name and the scale's one", () => {
    for (const m of all()) expect(m.words.replace(/\bA[34]\b/g, "").replace(/^scale 1 to $/, ""), m.words).not.toMatch(/\d/);
  });

  it("follows the plan as it is", () => {
    const words = (o: Parameters<typeof all>[0]) => all(o).map((m) => m.words);
    expect(words({})).toContain("what is missing from the old plan");
    expect(words({ oldPlan: false })).not.toContain("what is missing from the old plan");
    expect(words({})).toContain("add today's date to the plan");
    const dated = doc();
    dated.sheet.planDate = "2026-12-01";
    expect(words({ doc: dated })).not.toContain("add today's date to the plan");
    expect(words({ approved: true })).not.toContain("add today's date to the plan");
    // Someone who can only look is offered nothing that would change the plan.
    const looking = readyMessages({ doc: doc(), oldPlan: true, approved: false, readOnly: true });
    expect(looking.map((g) => g.id)).not.toContain("plan");
    expect(looking.flatMap((g) => g.items).every((m) => m.how === "send")).toBe(true);
    expect(looking.flatMap((g) => g.items).map((m) => m.words)).not.toContain("save");
  });

  it("keeps the surveyor's own messages, newest first, once each, up to its limit", () => {
    expect(keepMessage(["hide the walls"], " A3 landscape ")).toEqual(["A3 landscape", "hide the walls"]);
    expect(keepMessage(["a", "Hide the walls"], "hide the walls")).toEqual(["hide the walls", "a"]);
    const full = Array.from({ length: KEPT_MOST }, (_, i) => `m${i}`);
    expect(keepMessage(full, "one more")).toBeNull();
    expect(keepMessage(full, "m3")).toHaveLength(KEPT_MOST);
    expect(keepMessage([], "x".repeat(900))![0]).toHaveLength(KEPT_LENGTH);
  });

  it("reads back only what it could have kept", () => {
    expect(readKept("no")).toEqual([]);
    expect(readKept([1, " a ", "A", "", null, "b"])).toEqual(["a", "b"]);
    expect(readKept(Array.from({ length: 40 }, (_, i) => `m${i}`))).toHaveLength(KEPT_MOST);
  });
});
