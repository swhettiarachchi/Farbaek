/**
 * Stage 353 (ADR 0356): a read waiting for review is kept in the browser and brought back after a reload, only on the version of the
 * plan it was read on. Synthetic sample plan; no real survey data.
 */
import { describe, expect, it } from "vitest";
import { acceptDraft, applyReview, withEdits, type DraftOutput } from "./ai-draft";
import { emptyDocument, type SurveyDocument } from "./document";
import { REVIEW_KEPT_MS, bringBack, keepReview, type KeptChoices, type KeptResult } from "./kept-review";
import type { SurveyPoint } from "./parcel";

const pt = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null });
const POINTS = [pt("1", 0, 0), pt("2", 20, 0), pt("3", 20, 10), pt("5", 10, 10), pt("4", 0, 10)];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const empty = (): DraftOutput => ({ lots: [], roads: [], adjoining: [], fields: [], notes: [], questions: [], placed: [], legend: [] });

function plan(): SurveyDocument {
  const doc: SurveyDocument = { ...emptyDocument(), lots: [{ id: "lot-x", label: "", sup: "", note: "", points: ["1", "2", "3", "5", "4"].map(id) }] };
  doc.sheet.landName = "Sample Watta";
  return doc;
}

/** A photo's read with a bit of everything: title fields, a neighbour on a side, a suggestion, the cited earlier plan and a question. */
function photoRead(doc: SurveyDocument, version = 4): KeptResult {
  const r = acceptDraft(
    {
      ...empty(),
      fields: [
        { field: "landName", value: "Sample Kele", evidence: "Sample Kele" },
        { field: "village", value: "Sample Village", evidence: "Sample Village" },
        { field: "parentLots", value: "lot X", evidence: "marked lot X" },
      ],
      placed: [{ kind: "neighbour", text: "Land claimed by A. Sample", side: "north", order: "", evidence: "Land claimed by A. Sample" }],
      cited: { lot: "X", parentLots: "lot 1/2", planNumber: "SAMPLE-0", planDate: "01.01.2000", planBy: "B. Sample", planByDesignation: "Licensed Surveyor", evidence: "resurvey of lot 1/2 in Plan No.SAMPLE-0" },
      questions: ["Which district is the land in?"],
    },
    { document: doc, points: POINTS, source: "ai_photo", brief: "", now: new Date("2026-12-02T08:00:00Z") },
  );
  return { ...r, source: "ai_photo", baseVersion: version, model: "sample-model" };
}

/** IndexedDB keeps a value by the structured clone; JSON is stricter still, so a review that survives both survives the store. */
const throughStore = (v: unknown) => JSON.parse(JSON.stringify(structuredClone(v))) as unknown;
const reviewed = (doc: SurveyDocument, r: KeptResult, c: KeptChoices) => withEdits(applyReview(doc, r, c), c.edits);
const NOW = Date.parse("2026-12-02T08:00:00Z");
const KEPT = { since: NOW - 3_600_000 };
const none = (): KeptChoices => ({ removed: new Set(), confirmed: new Set(), adopted: new Set(), redraw: false, edits: {} });

describe("a review kept across a reload (stage 353)", () => {
  it("comes back as it was left on the same version: the read, each choice and the plan they make", () => {
    const doc = plan();
    const r = photoRead(doc);
    expect(r.suggestions?.map((s) => s.key)).toEqual(["sheet.landName"]);
    expect(r.redraw).toBeDefined();
    const neighbour = r.accepted.find((a) => a.key.startsWith("adjoining:"))!.key;
    const village = "sheet.village";
    expect(r.accepted.map((a) => a.key)).toContain(village);
    const choices: KeptChoices = { removed: new Set([village]), confirmed: new Set(["sheet.parentLots"]), adopted: new Set(["sheet.landName"]), redraw: true, edits: { [neighbour]: "Land claimed by C. Sample" } };

    const back = bringBack(throughStore(keepReview("project-1", r, choices, KEPT)), { projectId: "project-1", version: 4 }, NOW);
    if (back.status !== "back") throw new Error(back.status);
    expect(back.result.source).toBe("ai_photo");
    expect(back.result.model).toBe("sample-model");
    expect(back.result.questions).toEqual(["Which district is the land in?"]);
    expect(back.result.redraw).toEqual(r.redraw);
    expect([...back.choices.removed]).toEqual([village]);
    expect([...back.choices.confirmed]).toEqual(["sheet.parentLots"]);
    expect([...back.choices.adopted]).toEqual(["sheet.landName"]);
    expect(back.choices.redraw).toBe(true);
    expect(back.choices.edits).toEqual({ [neighbour]: "Land claimed by C. Sample" });

    // The plan the save would send is the same plan, choice for choice.
    const before = reviewed(doc, r, choices);
    const after = reviewed(doc, back.result, back.choices);
    expect(after).toEqual(before);
    expect(after.sheet.landName).toBe("Sample Kele");
    expect(after.adjoining.map((a) => a.text)).toEqual(["Land claimed by C. Sample"]);
    expect(after.provenance["sheet.parentLots"]?.reviewed).toBe(true);
  });

  it("is put away once the plan has moved on from the version it was read on, saying which and whether its save had been sent", () => {
    const kept = keepReview("project-1", photoRead(plan(), 4), none(), KEPT);
    expect(bringBack(throughStore(kept), { projectId: "project-1", version: 5 }, NOW)).toEqual({ status: "moved", readOn: 4, sent: false });
    // Kept again just before its save was sent: a reload that finds the plan moved on can say the save may have gone through.
    const sent = keepReview("project-1", photoRead(plan(), 4), none(), { ...KEPT, sent: true });
    expect(bringBack(throughStore(sent), { projectId: "project-1", version: 5 }, NOW)).toEqual({ status: "moved", readOn: 4, sent: true });
    expect(bringBack(throughStore(sent), { projectId: "project-1", version: 4 }, NOW).status).toBe("back");
  });

  it("is never brought back into another project, a kept value of another format or one whose plan no longer reads", () => {
    const kept = keepReview("project-1", photoRead(plan()), none(), KEPT);
    const now = { projectId: "project-1", version: 4 };
    expect(bringBack(throughStore(kept), { projectId: "project-2", version: 4 }, NOW).status).toBe("unreadable");
    expect(bringBack({ ...kept, v: 2 }, now, NOW).status).toBe("unreadable");
    expect(bringBack(null, now, NOW).status).toBe("unreadable");
    expect(bringBack("a review", now, NOW).status).toBe("unreadable");
    // A plan format that has changed since it was kept: its document no longer parses as a plan.
    expect(bringBack({ ...kept, result: { ...kept.result, document: { ...kept.result.document, lots: "lot X" } } }, now, NOW).status).toBe("unreadable");
    expect(bringBack({ ...kept, result: { ...kept.result, source: "ai_sketch" } }, now, NOW).status).toBe("unreadable");
  });

  it("drops choices about what isn't in the read, so none points at an item that isn't there", () => {
    const r = photoRead(plan());
    const kept = keepReview("project-1", r, { removed: new Set(["lot:gone"]), confirmed: new Set(["sheet.parentLots", "road:gone"]), adopted: new Set(["sheet.village"]), redraw: false, edits: { "adjoining:gone": "Land claimed by D. Sample" } }, KEPT);
    const back = bringBack(throughStore(kept), { projectId: "project-1", version: 4 }, NOW);
    if (back.status !== "back") throw new Error(back.status);
    expect([...back.choices.removed]).toEqual([]);
    expect([...back.choices.confirmed]).toEqual(["sheet.parentLots"]);
    expect([...back.choices.adopted]).toEqual([]);
    expect(back.choices.edits).toEqual({});
    // The cited plan's press needs the cited plan.
    const plain = keepReview("project-1", { ...r, redraw: undefined }, { ...none(), redraw: true }, KEPT);
    const backPlain = bringBack(throughStore(plain), { projectId: "project-1", version: 4 }, NOW);
    expect(backPlain.status === "back" && backPlain.choices.redraw).toBe(false);
  });

  it("keeps a description's draft too, with its own lots", () => {
    const doc = plan();
    const r = acceptDraft({ ...empty(), lots: [{ label: "A", sup: "", note: "", corners: ["1", "2", "3", "4"], evidence: "Lot A, points 1 2 3 4" }] }, { document: doc, points: POINTS, source: "ai_brief", brief: "Lot A, points 1 2 3 4.", now: new Date("2026-12-02T08:00:00Z") });
    const kept = keepReview("project-1", { ...r, source: "ai_brief", baseVersion: 1, model: "sample-model" }, none(), KEPT);
    const back = bringBack(throughStore(kept), { projectId: "project-1", version: 1 }, NOW);
    if (back.status !== "back") throw new Error(back.status);
    expect(back.result.source).toBe("ai_brief");
    expect(back.result.document.lots.map((l) => l.label)).toEqual(["A"]);
  });
});

describe("a kept review's limits (stage 353, after a fresh review)", () => {
  it("lasts a week from the read, however often it's opened and kept again", () => {
    const r = photoRead(plan());
    const old = keepReview("project-1", r, none(), { since: NOW - REVIEW_KEPT_MS - 1 });
    expect(bringBack(throughStore(old), { projectId: "project-1", version: 4 }, NOW)).toEqual({ status: "expired" });
    const lastDay = keepReview("project-1", r, none(), { since: NOW - REVIEW_KEPT_MS + 60_000 });
    const back = bringBack(throughStore(lastDay), { projectId: "project-1", version: 4 }, NOW);
    // What comes back keeps the time of the read, so keeping it again never starts a new week.
    expect(back.status === "back" && back.since).toBe(NOW - REVIEW_KEPT_MS + 60_000);
    // A time ahead of the device's clock is not trusted either.
    expect(bringBack(throughStore(keepReview("project-1", r, none(), { since: NOW + 2 * 3_600_000 })), { projectId: "project-1", version: 4 }, NOW).status).toBe("expired");
  });

  it("comes back with long words: a long pasted word is cut, never what makes the review unreadable", () => {
    const r = photoRead(plan());
    const neighbour = r.accepted.find((a) => a.key.startsWith("adjoining:"))!.key;
    const long = { ...r, accepted: r.accepted.map((a) => (a.key === "sheet.village" ? { ...a, label: "Village: ".concat("x".repeat(6_000)) } : a)), dropped: [{ what: "w".repeat(5_000), why: "Too long" }] };
    const kept = keepReview("project-1", long, { ...none(), edits: { [neighbour]: "y".repeat(9_000) } }, KEPT);
    const back = bringBack(throughStore(kept), { projectId: "project-1", version: 4 }, NOW);
    if (back.status !== "back") throw new Error(back.status);
    expect(back.choices.edits[neighbour]).toHaveLength(2_000);
    expect(back.result.dropped[0]?.what).toHaveLength(5_000);
    // Saving cuts it again to what the field holds.
    expect(withEdits(applyReview(plan(), back.result, back.choices), back.choices.edits).adjoining[0]?.text.length).toBeLessThanOrEqual(200);
  });
});
