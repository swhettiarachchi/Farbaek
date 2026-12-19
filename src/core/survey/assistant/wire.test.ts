import { describe, expect, it } from "vitest";
import { ASSIST_OPS, AssistOutputSchema } from "./ops";
import { AssistWireSchema, partsGuide, readWire, SPEC, type AssistWire } from "./wire";

type Parts = [AssistWire["ops"][number]["parts"][number]["name"], string][];
const one = (op: AssistWire["ops"][number]["op"], quote: string, parts: Parts = []) => ({ op, quote, parts: parts.map(([name, value]) => ({ name, value })) });
const read = (...ops: AssistWire["ops"]) => readWire({ say: "", ops });

describe("the model's answer, read back into operations", () => {
  it("reads what Claude answered to the surveyor's own words, misspelt", () => {
    // As Claude Haiku 5.5 answered in the Console on 2026-12-19, with the assistant's own instructions and a made-up plan.
    const answered = { say: "I'll check what the old plan details are and whether they're all on this plan.", ops: [one("answer", "did you upload previes plan details", [["topic", "old_plan"]])] };
    expect(AssistWireSchema.safeParse(answered).success).toBe(true);
    expect(readWire(answered)).toEqual({ output: { say: answered.say, ops: [{ op: "answer", topic: "old_plan", target: "" }] }, unread: 0 });
  });

  it("reads several operations in the order said", () => {
    const { output, unread } = read(one("add_lot", "make lot B with points 3 to 6", [["label", "lot B"], ["corners", "points 3 to 6"]]), one("set_layer", "hide the point numbers", [["layer", "POINT_NUMBERS"], ["visible", "off"]]));
    expect(unread).toBe(0);
    expect(output.ops).toEqual([
      { op: "add_lot", label: "lot B", corners: { from: "words", quote: "points 3 to 6" }, note: "", quote: "make lot B with points 3 to 6" },
      { op: "set_layer", layer: "POINT_NUMBERS", visible: "off", locked: "keep", quote: "hide the point numbers" },
    ]);
  });

  it("tells picked points from said ones, and none from either", () => {
    const corners = (v: string | null) => (read(one("add_lot", "q", v === null ? [["label", "lot C"]] : [["label", "lot C"], ["corners", v]])).output.ops[0] as { corners: unknown }).corners;
    expect(corners("selection")).toEqual({ from: "selection", quote: "" });
    expect(corners("Selection")).toEqual({ from: "selection", quote: "" });
    expect(corners("none")).toEqual({ from: "none", quote: "" });
    expect(corners(null)).toEqual({ from: "none", quote: "" });
    expect(corners("one two three")).toEqual({ from: "words", quote: "one two three" });
  });

  it("keeps the surveyor's words exactly: no case, space or figure changed", () => {
    expect(read(one("set_field", "Previous plan No. 806/1999 ", [["field", "previousPlanNumber"], ["value", " No. 806/1999 "]])).output.ops[0]).toEqual({ op: "set_field", field: "previousPlanNumber", value: " No. 806/1999 ", quote: "Previous plan No. 806/1999 " });
  });

  it("takes an item of a list whatever its capitals, and an unsaid one as its default", () => {
    expect(read(one("set_sheet", "A3", [["setting", "Paper"], ["value", "A3"]])).output.ops[0]).toMatchObject({ setting: "paper", value: "A3" });
    expect(read(one("divide", "divide lot A into four", [["lot", "A"], ["by", "area"], ["count", "four"]])).output.ops[0]).toEqual({ op: "divide", lot: "A", by: "area", count: "four", values: "", unit: "", lines: "", side: "", quote: "divide lot A into four" });
    expect(read(one("move_label", "move it left", [["target", "selection"], ["direction", "left"]])).output.ops[0]).toMatchObject({ amount: "some" });
    expect(read(one("add_feature", "a closed wall", [["layer", "WALLS"], ["closed", "yes"], ["points", "points 1 to 4"]])).output.ops[0]).toMatchObject({ closed: true });
  });

  it("leaves out an operation that names nothing on its list, counts it, and keeps the rest", () => {
    const { output, unread } = read(one("set_layer", "hide the trees", [["layer", "TREES"], ["visible", "off"]]), one("answer", "the area", [["topic", "total_area"]]), one("set_field", "owner", [["value", "x"]]));
    expect(output.ops.map((o) => o.op)).toEqual(["answer"]);
    expect(unread).toBe(2);
  });

  it("gives a question its choices, one part for each", () => {
    expect(read(one("ask", "", [["question", "Which lot?"], ["choices", "Lot A"], ["choices", " "], ["choices", "Lot B"]])).output.ops[0]).toEqual({ op: "ask", question: "Which lot?", choices: ["Lot A", "Lot B"] });
  });

  it("covers every operation, each made whole from its first choices, and lists each in the instructions", () => {
    const guide = partsGuide().split("\n");
    expect(guide).toHaveLength(ASSIST_OPS.length);
    for (const [i, op] of ASSIST_OPS.entries()) {
      expect(guide[i]).toMatch(new RegExp(`^- ${op}: `));
      const parts: Parts = Object.entries(SPEC[op]).map(([name, p]) => [name as Parts[number][0], typeof p === "object" ? p.of[0]! : p === "flag" ? "yes" : "words"]);
      const { output, unread } = read(one(op, "q", parts));
      expect(unread, op).toBe(0);
      expect(AssistOutputSchema.safeParse(output).success, op).toBe(true);
    }
  });

  it("every choice on every list is one the operation really takes", () => {
    for (const op of ASSIST_OPS)
      for (const [name, part] of Object.entries(SPEC[op]))
        if (typeof part === "object")
          for (const choice of [...part.of, ...(part.unsaid === undefined ? [] : [part.unsaid])]) {
            const parts: Parts = Object.entries(SPEC[op]).map(([n, p]) => [n as Parts[number][0], n === name ? choice : typeof p === "object" ? p.of[0]! : p === "flag" ? "yes" : "words"]);
            expect(read(one(op, "q", parts)).unread, `${op}.${name}=${choice}`).toBe(0);
          }
  });
});
