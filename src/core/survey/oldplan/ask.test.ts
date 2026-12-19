import { describe, expect, it } from "vitest";
import { readCommand } from "../assistant/reader";
import { oldPlanAsk, type AskWhere } from "./ask";
import { MERGE_GROUPS, type MergeGroup } from "./merge";

const none: AskWhere = { attached: false, read: false, open: false };
const attached: AskWhere = { attached: true, read: false, open: false };
const read: AskWhere = { attached: false, read: true, open: false };
const open: AskWhere = { attached: false, read: true, open: true };

describe("what is asked of an old plan", () => {
  it("with a scan attached, any words bring it over, and a question compares it", () => {
    const whole = "Scan and read this uploaded old survey plan. Extract all the relevant information and incorporate it accurately into the survey plan I have already generated using FARBAEK.";
    expect(oldPlanAsk(whole, attached)).toEqual({ do: "bring", groups: null });
    expect(oldPlanAsk("Import all the details from this uploaded plan.", attached)).toEqual({ do: "bring", groups: null });
    expect(oldPlanAsk("", attached)).toEqual({ do: "bring", groups: null });
    expect(oldPlanAsk("මේ පරණ පිඹුර කියවන්න", attached)).toEqual({ do: "bring", groups: null });
    expect(oldPlanAsk("Compare the dates in both plans", attached)).toEqual({ do: "compare", groups: ["dates"] });
    expect(oldPlanAsk("add plan 1234's title", attached)).toEqual({ do: "bring", groups: ["title"] });
  });

  it("reads the surveyor's own requests once an old plan is read", () => {
    const said: [string, string, string[] | null][] = [
      ["Add the original title to my current plan.", "bring", ["title"]],
      ["Check whether all the old point numbers are included.", "compare", ["points"]],
      ["Transfer the descriptions and short forms.", "bring", ["notes", "bounded", "drawing", "codes"]],
      ["Compare the dates in both plans.", "compare", ["dates"]],
      ["Add the missing measurements.", "bring", ["measures"]],
      ["Check the boundaries against the old plan.", "compare", ["bounded", "drawing", "measures"]],
      ["Show me which information has not been transferred.", "check", null],
      ["Correct the missing labels.", "bring", ["drawing"]],
      ["Check everything again before printing.", "check", null],
    ];
    for (const [words, what, groups] of said) {
      const ask = oldPlanAsk(words, read);
      expect([words, ask?.do, ask?.groups && [...ask.groups].sort()]).toEqual([words, what, groups && [...groups].sort()]);
    }
    expect(oldPlanAsk("Update the existing plan using the confirmed information.", open)).toEqual({ do: "apply", groups: null });
  });

  it("never does what it is told not to", () => {
    for (const words of ["Don't import the old plan", "Do not add the dates from the old plan", "Don’t transfer the old notes", "never put the old plan's title on mine", "No, don't add the missing labels", "Do not put anything from the old plan on mine"])
      for (const where of [read, open]) expect([words, oldPlanAsk(words, where)]).toEqual([words, expect.objectContaining({ do: "compare", refused: true })]);
    expect(oldPlanAsk("read this old plan but don't add anything yet", attached)).toMatchObject({ do: "compare", refused: true });
    expect(oldPlanAsk("Do not use the confirmed ones", open)).toMatchObject({ do: "compare", refused: true });
  });

  it("leaves out the parts it is told to leave out, and only those", () => {
    const parts = (words: string, where = read) => {
      const ask = oldPlanAsk(words, where);
      return [ask?.do, ask?.groups && [...ask.groups].sort(), ask?.refused];
    };
    const but = (...out: MergeGroup[]) => MERGE_GROUPS.filter((g) => !out.includes(g)).sort();
    expect(parts("Import everything from the old plan except the dates")).toEqual(["bring", but("dates"), undefined]);
    expect(parts("import all the details but not the notes", attached)).toEqual(["bring", but("notes"), undefined]);
    expect(parts("Transfer the old plan without the labels")).toEqual(["bring", but("drawing"), undefined]);
    expect(parts("add the old title and dates, leave out the notes")).toEqual(["bring", ["dates", "title"], undefined]);
  });

  it("reads a \"not\" that says how things are as no refusal", () => {
    for (const words of ["Add the missing dates that are not on my plan", "Import the notes that have not been transferred yet", "add what is not included from the old plan"]) expect([words, oldPlanAsk(words, read)?.refused]).toEqual([words, undefined]);
    expect(oldPlanAsk("Show me which information has not been transferred.", read)).toEqual({ do: "check", groups: null });
  });

  it("applies one part when one is named", () => {
    expect(oldPlanAsk("Put the confirmed dates on the plan", open)).toEqual({ do: "apply", groups: ["dates"] });
  });

  it("forgives a letter or two", () => {
    expect(oldPlanAsk("transfar the descriptons from the old plan", read)?.do).toBe("bring");
    expect(oldPlanAsk("compere the boundries with the old plan", read)?.do).toBe("compare");
  });

  it("asks for the scan when the old plan is named and none is read", () => {
    expect(oldPlanAsk("Import all the details from this uploaded plan.", none)).toEqual({ do: "bring", groups: null });
    expect(oldPlanAsk("Compare the dates in both plans", none)).toEqual({ do: "compare", groups: ["dates"] });
  });

  it("takes a question about the old plan as a question, and answers it first", () => {
    for (const words of ["did you upload previes plan details", "Did you read the old plan?", "is everything from the old plan here?", "have you added the old plan", "do you have the previous plan"])
      for (const where of [none, read]) expect([words, oldPlanAsk(words, where)]).toEqual([words, { do: "check", groups: null, asked: true }]);
    // A part of it asked about is compared; a request stays one.
    expect(oldPlanAsk("Have the dates been transferred from the old plan?", read)).toEqual({ do: "compare", groups: ["dates"] });
    expect(oldPlanAsk("can you import the old plan", none)).toEqual({ do: "bring", groups: null });
  });

  it("leaves everything else to the assistant", () => {
    for (const words of ["add a lot from points 1 to 5", "the village is Sampletown", "hide the point numbers", "add a note: the old plan shows a wall", "put the old plan number 1234 in the title", "delete the old plan label", "what is the total area", "make the labels larger", "add today's date", "put a date on the plan", "check the points"]) expect([words, oldPlanAsk(words, open)]).toEqual([words, null]);
    expect(oldPlanAsk("add the missing dates", none)).toBeNull();
  });

  it("takes over no sentence the assistant's own rules read as a change", () => {
    for (const words of ["Add the original title to my current plan.", "Transfer the descriptions and short forms.", "Correct the missing labels.", "Add the missing measurements.", "Check everything again before printing."]) {
      const own = readCommand(words);
      expect([words, own === null || (own.kind === "output" && own.output.ops.every((o) => o.op === "answer"))]).toEqual([words, true]);
    }
  });
});
