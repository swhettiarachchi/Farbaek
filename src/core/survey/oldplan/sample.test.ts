import { describe, expect, it } from "vitest";
import { surveyDocumentSchema } from "../document";
import { SAMPLE_POINTS, sampleDocument } from "../fixtures";
import { keepImport, keptImport } from "./kept-import";
import { mergeInto, mergePlan, startChoice } from "./merge";
import { rawReadSchema } from "./read";
import { sampleOldPlanSvg, sampleRawRead } from "./sample";
import { buildPlan } from "../view";

const now = new Date("2026-12-19T08:00:00Z");
const input = { document: sampleDocument(), points: SAMPLE_POINTS, raw: sampleRawRead(now), now };

describe("the sample old plan", () => {
  it("is a read like any other, with something of every kind to look at", () => {
    expect(rawReadSchema.safeParse(input.raw).success).toBe(true);
    const plan = mergePlan(input);
    for (const c of ["differs", "new", "unclear", "same"] as const) expect(plan.counts[c], c).toBeGreaterThan(0);
    // The one side printed longer than the survey has it is pointed out, and can't be put on.
    const side = plan.items.filter((i) => i.group === "measures" && i.category === "differs");
    expect(side.map((i) => i.take)).toEqual([null]);
    // The well is printed on the drawing; only the note about it is written by hand.
    expect(plan.items.find((i) => i.group === "place")!.trust!.level).toBe("sure");
    expect(plan.items.filter((i) => i.group === "notes").every((i) => i.trust!.why.includes("It is written by hand on the paper."))).toBe(true);
  });

  it("goes on the Sample without touching a point, a lot or what the Sample says already", () => {
    const r = mergeInto(input, startChoice(mergePlan(input)));
    expect(surveyDocumentSchema.safeParse(r.document).success).toBe(true);
    expect(r.document.lots).toEqual(input.document.lots);
    expect(r.document.sheet.alias).toBe("Sampleduwa");
    expect(r.document.sheet.boundaries).toEqual(input.document.sheet.boundaries);
    expect(r.put.length).toBeGreaterThan(2);
  });

  it("says what differs as it is, and lifts no check by adding a code", () => {
    const r = mergeInto(input, startChoice(mergePlan(input)));
    const view = buildPlan({ points: SAMPLE_POINTS, corrections: [], document: r.document, crsId: "EPSG:5235", crsConfirmation: null, surveyor: null, approval: null });
    const road = view.transfer!.lines.find((l) => l.words === "To the Sample Temple")!;
    // The road is the surveyor's own and says something else at that end: nothing was ever put on, so nothing was taken off.
    expect(road).toMatchObject({ state: "differs", now: input.document.roads[0]!.end });
    expect(r.document.codes.some((c) => c.code === "ZR")).toBe(true);
    expect(view.findings.some((f) => f.code === "LEGEND_UNREVIEWED")).toBe(true);
  });

  it("says on its face that it is a sample", () => {
    const svg = sampleOldPlanSvg();
    expect(svg).toContain(">SAMPLE</text>");
    expect(svg).toContain("Not a real plan");
    expect(svg.startsWith("<svg")).toBe(true);
  });
});

describe("a read kept in the browser", () => {
  it("comes back with every choice made on it, and only for its own project", () => {
    const choice = { ...startChoice(mergePlan(input)), as: "same" as const, mine: new Set(["sheet.boundaries.east"]), confirmed: new Set(["sheet.alias"]), edits: { "sheet.alias": "Sampleduwa East" } };
    const hand = { raw: input.raw, words: "Add the missing dates", open: true, groups: ["dates" as const], choice, scansKept: true };
    const stored = JSON.parse(JSON.stringify(keepImport("p1", hand))) as unknown;
    expect(keptImport("p1", stored)).toEqual(hand);
    expect(keptImport("p2", stored)).toBeNull();
    expect(keptImport("p1", keepImport("p1", { ...hand, choice: null }))!.choice).toBeNull();
  });

  it("is put away when it doesn't fit the form a read has now", () => {
    const stored = keepImport("p1", { raw: input.raw, words: "", open: true, groups: null, choice: null }) as Record<string, unknown>;
    expect(keptImport("p1", { ...stored, v: 2 })).toBeNull();
    expect(keptImport("p1", { ...stored, raw: { ...input.raw, details: {} } })).toBeNull();
    expect(keptImport("p1", null)).toBeNull();
  });
});
