import { describe, expect, it } from "vitest";
import { lettersApart, looseQuestion } from "./questions";
import { readCommand } from "./reader";

const topic = (w: string) => {
  const r = readCommand(w);
  return r?.kind === "output" && r.output.ops.length === 1 && r.output.ops[0]!.op === "answer" ? r.output.ops[0]!.topic : null;
};

describe("questions about the whole plan, however they're typed", () => {
  it("reads the surveyor's own question, misspelt, with no AI", () => {
    expect(topic("did you upload previes plan details")).toBe("old_plan");
  });

  it("reads other ways of asking about the old plan", () => {
    for (const w of [
      "did you upload the previous plan details",
      "have you put the old plan details in the new plan?",
      "upload previous plan",
      "add old plan details to this plan",
      "is the old plan information added",
      "old plan details not added why",
      "Are all my previous survey plan details included in the new plan?",
      "didn't you add the old deed details",
      "what did you take from the uploaded scan",
      "previus plan detals are missing",
      "PREVIOUS PLAN DETAILS",
    ])
      expect(topic(w), w).toBe("old_plan");
  });

  it("reads the other questions of the whole plan", () => {
    for (const w of ["can we print this plan now", "is my plan ready for printing yet", "why can't i print it"]) expect(topic(w), w).toBe("print");
    for (const w of ["is there any mistake in my plan", "are there some problems in this drawing", "tell me the errors"]) expect(topic(w), w).toBe("checks");
    for (const w of ["what more do i need to complete the plan", "is the plan finished now", "what is not complete yet"]) expect(topic(w), w).toBe("missing");
    for (const w of ["how many perches is this land", "tell me the total area please", "what is the size of the whole land"]) expect(topic(w), w).toBe("total_area");
    for (const w of ["are my points ok", "is any point wrong"]) expect(topic(w), w).toBe("points");
  });

  it("leaves anything with a value, a name or a change in it to the model", () => {
    for (const w of [
      "previous plan number is 806/1999",
      "old plan made by Perera",
      "the previous plan name",
      "remove the old plan details",
      "hide the missing details",
      "change the area",
      "delete the wrong point",
      "add the previous plan date",
      "divide the land area",
      "the old plan surveyor",
      "put Samarawickrama in the old plan details",
      "copy the old plan Galle",
      "make the print bigger",
      "print lot details",
      "පරණ පිඹුරේ විස්තර දැම්මද",
      "plan",
      "old",
    ])
      expect(looseQuestion(w), w).toBeNull();
  });

  it("never turns a letter or two into another meaning for short words", () => {
    // "plant" is a letter from "plan", "arena" from "area": neither is taken for it.
    expect(looseQuestion("previous plant details")).toBeNull();
    expect(looseQuestion("what is the arena")).toBeNull();
    expect(lettersApart("previes", "previous", 2)).toBe(2);
    expect(lettersApart("detials", "details", 2)).toBe(1);
    expect(lettersApart("area", "everything", 2)).toBe(3);
  });

  it("gives up on a long explanation", () => {
    expect(looseQuestion(`please ${"just please ".repeat(10)} the old plan details`)).toBeNull();
  });
});
