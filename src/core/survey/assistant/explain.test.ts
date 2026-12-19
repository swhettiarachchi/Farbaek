import { describe, expect, it } from "vitest";
import { SAMPLE_POINTS, sampleDocument } from "../fixtures";
import { checkTurn } from "./check";
import { assistContext } from "./context";
import { answer, type Answer } from "./answer";
import { EXPLAIN_MAX, EXPLAINED_BY, explained } from "./explain";
import type { AssistOp } from "./ops";
import { readCommand } from "./reader";

const doc = sampleDocument();
const show = (text: string) => explained(text, doc);

describe("a general explanation in the AI's words", () => {
  it("is shown as written when it is general", () => {
    const text = "A bearing is the direction of a line, measured clockwise from north. Surveyors use it with the distance to say where the next corner is.";
    expect(show(text)).toBe(text);
    expect(show("Open Plan tools, then Sheet. A4 suits a small land, and A3 a larger one.")).toBe("Open Plan tools, then Sheet. A4 suits a small land, and A3 a larger one.");
    expect(show("A half clitch says the wall belongs to the land on one side.")).not.toBe("");
    expect(show("I have to ask you which wall you mean.")).not.toBe("");
  });

  it("leaves out a sentence with a figure, in digits, words or another script, and keeps the rest", () => {
    expect(show("A perch is a unit of area. It is 25.29 square metres. An acre is larger.")).toBe("A perch is a unit of area. An acre is larger.");
    expect(show("There are one hundred and sixty perches in an acre.")).toBe("");
    expect(show("It is half a metre wide.")).toBe("");
    expect(show("It is ൧ metre.")).toBe("");
  });

  it("leaves out what only the plan may say: its names, its lots and its neighbours", () => {
    const own = sampleDocument();
    own.sheet.landName = "Samplewatta";
    own.sheet.boundaries.north = "Paddy field of S. Example";
    const lot = own.lots[0]!;
    lot.label = "B";
    lot.sup = "";
    expect(explained("Samplewatta is a large land. A land has a name on its plan.", own)).toBe("A land has a name on its plan.");
    expect(explained("On the north is the paddy field of S. Example.", own)).toBe("");
    expect(explained("You can say lot B, and Farbaek finds it.", own)).toBe("");
    expect(explained("A lot by the road needs access.", own)).not.toBe("");
  });

  it("leaves what a short form on this plan stands for to the plan's own list", () => {
    const at = [{ ...SAMPLE_POINTS[0]!, code: "XQ wall corner" }];
    expect(explained("WF means a wire fence. A fence can be a boundary.", doc, at)).toBe("A fence can be a boundary.");
    expect(explained('"XQ" stands for something. Ask who surveyed it.', doc, at)).toBe("Ask who surveyed it.");
    for (const s of ["A fence is written as WF (wire fence).", "Posts are short forms too: concrete post (CP).", "MW, for a masonry wall.", "St (stake) is a mark."]) expect(explained(s, doc, at), s).toBe("");
    expect(explained("GPS is a way to find where a point is.", doc, at)).not.toBe("");
    expect(explained("Well, that depends on the land.", doc, at)).not.toBe("");
    expect(explained("A well is drawn as a small circle.", doc, at)).not.toBe("");
  });

  it("never says that something was done", () => {
    for (const t of ["Done.", "I've changed the paper.", "I have moved the label.", "I added a road.", "Your plan is now approved."]) expect(show(t)).toBe("");
    expect(show("You can undo any change.")).not.toBe("");
  });

  it("stops at a whole sentence when it runs long", () => {
    const long = show(Array.from({ length: 40 }, () => "A surveyor walks the boundary and measures each corner.").join(" "));
    expect(long.length).toBeLessThanOrEqual(EXPLAIN_MAX);
    expect(long.endsWith("corner.")).toBe(true);
    expect(EXPLAINED_BY).toMatch(/AI/);
  });
});

describe("what a short form means", () => {
  const ask = (words: string, over = doc) => {
    const r = readCommand(words);
    if (r?.kind !== "output") return null;
    const c = checkTurn({ instruction: words, output: r.output, doc: over, points: SAMPLE_POINTS, selection: [], refs: {}, inputMethod: "typed" });
    const op = c.ops[0];
    return op?.kind === "answer" ? answer(op, { doc: over, points: SAMPLE_POINTS, findings: [], scale: null, suggestedScale: null }) : c;
  };

  it("is read without AI and answered from the plan's own list", () => {
    for (const w of ["what is MW", "What does mw mean?", "meaning of MW", "explain MW", "what MW means"]) expect(ask(w), w).toMatchObject({ title: "What MW means", rows: [["MW", "Masonry Wall"], ["Points with it", "1"]] });
    const own = sampleDocument();
    own.codes = [{ code: "MW", meaning: "Mud Wall", kind: "line", line: "solid", legend: true }];
    const a = ask("what is MW", own) as Answer;
    expect(a.rows[0]).toEqual(["MW", "Mud Wall"]);
    expect(a.note).not.toMatch(/common list/);
  });

  it("says one isn't listed rather than guess it", () => {
    const own = sampleDocument();
    own.codes = own.codes.filter((c) => c.code !== "WLF");
    expect(ask("what is WLF", own)).toMatchObject({ rows: [], note: expect.stringContaining("doesn't say what it means") });
  });

  it("leaves other words to the AI, and refuses a code nobody said", () => {
    for (const w of ["what is bearing", "what is GPS", "what is B", "what is a lot"]) expect(readCommand(w), w).toBeNull();
    const r = checkTurn({ instruction: "what is that mark", output: { say: "", ops: [{ op: "answer", topic: "code", target: "MW" }] }, doc, points: SAMPLE_POINTS, selection: [], refs: {}, inputMethod: "typed" });
    expect([r.ops, r.dropped[0]?.what]).toEqual([[], "What a short form means"]);
  });
});

describe("a turn that explains", () => {
  const turn = (instruction: string, ops: AssistOp[]) => checkTurn({ instruction, output: { say: "", ops }, doc, points: SAMPLE_POINTS, selection: [], refs: assistContext({ doc, points: SAMPLE_POINTS, selection: [], recent: [], step: "plan" }).refs, inputMethod: "typed" });

  it("carries the explanation and changes nothing", () => {
    const r = turn("explane me simple what is bearing", [{ op: "explain", text: "A bearing is the direction of a line, measured clockwise from north." }]);
    expect(r).toEqual({ say: "", ops: [], dropped: [], question: null, cannot: null, explain: "A bearing is the direction of a line, measured clockwise from north." });
  });

  it("answers a second question from the plan beside it", () => {
    const r = turn("what is a perch and what is the area", [{ op: "explain", text: "A perch is a unit of area." }, { op: "answer", topic: "total_area", target: "" }]);
    expect([r.explain, r.ops.map((o) => o.kind)]).toEqual(["A perch is a unit of area.", ["answer"]]);
  });

  it("keeps both explanations of two questions, a paragraph each, and no more than there is room for", () => {
    const r = turn("is bearing from north and what paper is good if land is small", [{ op: "explain", text: "Yes, clockwise from north." }, { op: "explain", text: "A4 is usually enough for a small land." }]);
    expect(r.explain).toBe("Yes, clockwise from north.\nA4 is usually enough for a small land.");
    const long = "A surveyor walks the boundary and measures each corner. ".repeat(10);
    expect(turn("many", Array.from({ length: 6 }, () => ({ op: "explain" as const, text: long }))).explain.length).toBeLessThanOrEqual(EXPLAIN_MAX * 2 + 1);
  });

  it("says why when nothing of it may be shown", () => {
    const r = turn("how big is it", [{ op: "explain", text: "It is 2267 square metres." }]);
    expect(r.explain).toBe("");
    expect(r.dropped).toEqual([{ what: "An explanation", why: expect.stringContaining("only the plan may give") }]);
  });
});
