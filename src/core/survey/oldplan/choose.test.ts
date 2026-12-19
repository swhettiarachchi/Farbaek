import { describe, expect, it } from "vitest";
import { cantKeep, choiceAs, choiceFor, choiceNow, choose, importMarks, noChoice, partAnswers, partOfChoice } from "./choose";
import { SAMPLE_POINTS, sampleDocument } from "../fixtures";
import { sampleRawRead } from "./sample";
import { ALL_POINTS, landPlan, wholeRead } from "./fixture";
import { mergeInto, mergePlan, startChoice } from "./merge";

const now = new Date("2026-12-19T08:00:00Z");
const input = (document = landPlan()) => ({ document, points: ALL_POINTS, raw: wholeRead(), now });

describe("what a request ticks", () => {
  it("ticks nothing when the plans are only compared", () => {
    const plan = mergePlan(input());
    expect(choiceFor(plan, null, { do: "compare", groups: null })!.taken.size).toBe(0);
  });

  it("leaves the first ticks to follow the plan, and adds a part asked for later to what was chosen", () => {
    const plan = mergePlan(input());
    expect(choiceFor(plan, null, { do: "bring", groups: ["dates"] })).toBeNull();
    const dates = startChoice(plan, ["dates"]);
    const both = choiceFor(plan, dates, { do: "bring", groups: ["drawing"] })!;
    for (const k of dates.taken.keys()) expect(both.taken.has(k)).toBe(true);
    expect(both.taken.size).toBeGreaterThan(dates.taken.size);
  });

  it("never ticks what the surveyor said to keep as their plan has it", () => {
    const plan = mergePlan(input());
    const first = [...startChoice(plan).taken.keys()][0]!;
    const after = choiceFor(plan, { ...noChoice(), mine: new Set([first]) }, { do: "bring", groups: null })!;
    expect(after.taken.has(first)).toBe(false);
  });
});

describe("what the surveyor unticked", () => {
  const plan = mergePlan(input());
  const village = plan.items.find((i) => i.key === "sheet.village")!;

  it("stays off when everything is asked for, and is ticked when its part is asked for by name", () => {
    const had = choose(startChoice(plan), [village], "none");
    expect(had.taken.has("sheet.village")).toBe(false);
    const everything = choiceFor(plan, had, { do: "bring", groups: null })!;
    expect(everything.taken.has("sheet.village")).toBe(false);
    expect(everything.taken.has("sheet.district")).toBe(true);
    const title = choiceFor(plan, everything, { do: "bring", groups: ["title"] })!;
    expect(title.taken.has("sheet.village")).toBe(true);
    expect(title.off!.has("sheet.village")).toBe(false);
    // Ticked by hand, it is on again too.
    expect(choose(had, [village], "take").off!.size).toBe(0);
  });

  it("goes with them when they say the plan is something else, where the list asks the same thing", () => {
    const same = mergePlan({ ...input(), as: "same" });
    const had = { ...choose(choose(startChoice(plan), [village], "none"), [plan.items.find((i) => i.key === "sheet.alias")!], "mine"), confirmed: new Set(["sheet.district", "sheet.previousPlan.number"]), edits: { "sheet.landName": "Kosgahawatta Estate" } };
    const turned = choiceAs(plan, same, had, null, "same");
    expect(turned.as).toBe("same");
    expect(turned.taken.has("sheet.village")).toBe(false);
    expect(turned.taken.has("sheet.alias")).toBe(false);
    expect(turned.mine.has("sheet.alias")).toBe(true);
    expect(turned.edits).toEqual({ "sheet.landName": "Kosgahawatta Estate" });
    expect([...turned.confirmed]).toEqual(["sheet.district"]);
    // The old plan's own number is this plan's now, and starts ticked.
    expect(turned.taken.has("sheet.planNumber")).toBe(true);
    expect(choiceAs(plan, same, null, null, "same")).toEqual(startChoice(same));
  });

  it("is kept apart when one part is put on alone", () => {
    const { now: on, rest } = partOfChoice(plan, startChoice(plan), ["dates"]);
    expect([...on.taken.keys()].every((k) => plan.items.find((i) => i.key === k)!.group === "dates")).toBe(true);
    expect(on.taken.size + rest.taken.size).toBe(startChoice(plan).taken.size);
    expect([...rest.taken.keys()].some((k) => on.taken.has(k))).toBe(false);
  });
});

describe("the answer to what was asked", () => {
  const plan = mergePlan({ document: sampleDocument(), points: SAMPLE_POINTS, raw: sampleRawRead(now), now });

  it("says how much of the old plan's is on this one, part by part, and names what isn't", () => {
    expect(partAnswers(plan, ["points", "measures", "codes"])).toEqual([
      "Points: all 7 on the old plan are on yours too.",
      "Measurements: 7 of 8 on the old plan agree with your survey. Different: Lot B, side 5 to 6. Old figures are never written over your survey's.",
      "Reference and short forms: 1 of 2 on the old plan is on yours too. Not on yours yet: ZR.",
    ]);
    expect(partAnswers(plan, ["dates"])).toEqual(["Dates: the one on the old plan is on yours too."]);
    expect(partAnswers(plan, ["read"])).toEqual(["About the read: none could be read on the old plan."]);
  });

  it("names the first few and counts the rest", () => {
    const [said] = partAnswers(mergePlan(input()), ["title"]);
    expect(said).toMatch(/^Title: .*Not on yours yet: .*, .* and \d+ more\.$/);
  });
});

describe("a choice and the plan it was made on", () => {
  it("is taken off when the plan says something else there by now", () => {
    const before = landPlan();
    const choice = startChoice(mergePlan(input(before)));
    expect(choice.taken.has("sheet.village")).toBe(true);
    const typed = landPlan();
    typed.sheet.village = "Typed since";
    const plan = mergePlan(input(typed));
    const left = choiceNow(plan, choice);
    expect(left.taken.has("sheet.village")).toBe(false);
    expect(left.taken.size).toBe(choice.taken.size - 1);
    expect(mergeInto(input(typed), left).document.sheet.village).toBe("Typed since");
    // Unchanged, it is the same choice.
    expect(choiceNow(mergePlan(input(before)), choice)).toBe(choice);
  });
});

describe("what is marked on the sheet", () => {
  it("marks the words of the title, the labels and the notes that were put on, and nothing for a list", () => {
    const r = mergeInto(input(), startChoice(mergePlan(input())));
    const marks = importMarks(r.document, r.put);
    expect(marks).toContain("sheet.village");
    expect(marks.some((m) => m.startsWith("adjoining:"))).toBe(true);
    expect(marks).not.toContain("codes");
    expect(marks).not.toContain("detailsRead.toPlace");
    const noted = r.put.find((p) => p.key === "notes");
    if (noted) expect(marks.some((m) => m.startsWith("note:"))).toBe(true);
    expect(new Set(marks).size).toBe(marks.length);
  });
});

describe("whether the result can be kept", () => {
  it("takes a plan with everything on it, and refuses one the save would refuse, before anything is changed", () => {
    const r = mergeInto(input(), startChoice(mergePlan(input())));
    expect(cantKeep(r.document)).toBeNull();
    expect(cantKeep({ ...r.document, sheet: { ...r.document.sheet, village: "x".repeat(5_000) } })).toContain("nothing was put on");
  });
});
