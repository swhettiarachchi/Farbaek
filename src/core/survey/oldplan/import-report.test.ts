import { describe, expect, it } from "vitest";
import { emptyDocument, type SurveyDocument } from "../document";
import { buildPlan } from "../view";
import { againstKey } from "./against-plan";
import { ALL_POINTS, LAND, copyOf, landPlan, printedLegs, wholeRead } from "./fixture";
import { oldPlanReport, reportRowText } from "./import-report";
import { mergeInto, mergePlan, startChoice, type MergeChoice } from "./merge";

const view = (document: SurveyDocument) => buildPlan({ points: ALL_POINTS, document, crsId: "local", crsConfirmation: null, surveyor: null, approval: null });
const report = (document: SurveyDocument) => {
  const v = view(document);
  return oldPlanReport({ doc: document, transfer: v.transfer, against: v.against, findings: v.findings })!;
};
const section = (document: SurveyDocument, id: string) => report(document).sections.find((s) => s.id === id)?.rows ?? [];

describe("the last look after an import", () => {
  const doc = landPlan();
  doc.sheet.village = "Sampletown";
  doc.sheet.district = "Colombo";
  const raw = wholeRead();
  const input = { document: doc, points: ALL_POINTS, raw };
  const merged = mergeInto(input, startChoice(mergePlan(input))).document;

  it("says what came over, what waits, what is missing and what differs", () => {
    const r = report(merged);
    expect(r.read).toBe("Read from old plan.jpg.");
    expect(section(merged, "confirm").map((x) => x.what)).toEqual(expect.arrayContaining(["Land called", "Adjoining land: Land claimed by A. Sampler"]));
    expect(section(merged, "missing").map((x) => x.what)).toEqual(expect.arrayContaining(["Well", "The wall on the north is ruined."]));
    expect(section(merged, "transferred")).toEqual([]);
    expect(r.figures[0]).toBe("5 sides agree with the old plan's figures.");
    expect(r.open).toBeGreaterThan(0);
    expect(r.verdict).toContain("isn't settled");
    expect(r.stops.approval).toBeGreaterThan(0);
  });

  it("moves a detail to brought over once the surveyor confirms it, with where it was read", () => {
    const next = structuredClone(merged);
    next.provenance["sheet.landName"] = { source: "ai_photo", reviewed: true };
    const row = section(next, "transferred").find((x) => x.what === "Land called")!;
    expect(row).toMatchObject({ now: "Kosgahawatta", old: "Kosgahawatta alias Delgahawatta", where: "old plan.jpg, top middle" });
    expect(reportRowText(row)).toBe("Land called (old plan: Kosgahawatta alias Delgahawatta; this plan: Kosgahawatta), old plan.jpg, top middle.");
  });

  it("lists a side that differs until the surveyor says the survey's figures stand", () => {
    const legs = printedLegs(LAND);
    legs[2] = { ...legs[2]!, distance: "12.00" };
    const copy = copyOf({ lots: [{ label: "X", sup: "", extent: "", from: "table", file: "1", page: "1", part: "top_right", legs }] });
    const inp = { document: landPlan(), points: ALL_POINTS, raw: { ...wholeRead(), copies: [copy, copy] } };
    const d = mergeInto(inp, startChoice(mergePlan(inp))).document;
    expect(section(d, "measures").map((x) => x.what)).toContain("Side 3 to 4 of lot X");
    const said = { ...d, kept: [againstKey(view(d).against!)] };
    expect(section(said, "measures").map((x) => x.what)).not.toContain("Side 3 to 4 of lot X");
    expect(report(said).figures.at(-1)).toBe("Where they differ, you said this survey's figures stand.");
  });

  it("never calls the plan verified, whatever is settled", () => {
    const all = mergePlan(input);
    const choice: MergeChoice = { ...startChoice(all), taken: new Map(all.items.filter((i) => i.take).map((i) => [i.key, i.now])), confirmed: new Set(all.items.map((i) => i.key)) };
    const done = mergeInto(input, choice).document;
    const words = JSON.stringify(report(done));
    expect(words).not.toMatch(/verified|certif|guarantee/i);
  });

  it("is nothing on a plan no old plan was read into", () => {
    expect(oldPlanReport({ doc: emptyDocument(), transfer: undefined, against: undefined, findings: [] })).toBeNull();
  });
});
