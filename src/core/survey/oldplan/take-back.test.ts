import { describe, expect, it } from "vitest";
import { surveyDocumentSchema, type SurveyDocument } from "../document";
import { ALL_POINTS, SCAN, SCAN_TWO, details, field, landPlan, line, noOwn, rawRead, wholeRead } from "./fixture";
import { inventoryOnSave } from "./inventory";
import { mergeInto, mergePlan, startChoice } from "./merge";
import { importPatch, saysTakenBack, standing, takeBackImport, takenBackFindings } from "./take-back";

const AT = "2026-12-19T08:00:00.000Z";
const put = (document: SurveyDocument, raw = wholeRead()) => mergeInto({ document, points: ALL_POINTS, raw }, startChoice(mergePlan({ document, points: ALL_POINTS, raw }))).document;
const secondRead = () => rawRead({ sources: [SCAN_TWO], at: "2026-12-19T07:00:00.000Z", details: details({ fields: [field("pattu", "Sample Pattu")] }), list: { lines: [line("Sample Pattu", "title"), line("Temple Road", "road")], own: noOwn(), cut: "no" } });
/** A save as the server makes it: the stored lines stand but for what was taken back. */
const save = (stored: SurveyDocument, sent: SurveyDocument): SurveyDocument => {
  const read = inventoryOnSave(stored.detailsRead, sent.detailsRead);
  const next = { ...sent };
  delete next.detailsRead;
  return read ? { ...next, detailsRead: read } : next;
};

describe("an import taken back", () => {
  it("leaves the plan exactly as it was", () => {
    const before = landPlan();
    before.sheet.district = "Gampaha";
    const after = put(before);
    const r = takeBackImport(after, importPatch(before, after));
    expect(r).toEqual({ document: before, left: [] });
  });

  it("keeps what the surveyor did since, and names what they changed of the import itself", () => {
    const before = landPlan();
    const after = put(before);
    const now = structuredClone(after);
    now.sheet.landName = "Kosgahawatta East";
    now.provenance["sheet.landName"] = { source: "ai_photo", reviewed: true };
    now.sheet.korale = "Typed since";
    now.notes.push("Typed since");
    now.adjoining[0]!.text = "Land claimed by A. Sampler and others";
    now.lots[0]!.note = "Res. for Access";
    const r = takeBackImport(now, importPatch(before, after));
    expect(r.document.sheet).toMatchObject({ landName: "Kosgahawatta East", korale: "Typed since", village: "", alias: "" });
    expect(r.document.notes).toEqual(["Typed since"]);
    expect(r.document.lots[0]!.note).toBe("Res. for Access");
    expect(r.document.adjoining.map((a) => a.text)).toEqual(["Land claimed by A. Sampler and others"]);
    expect(r.document.roads[0]!.name).toBe("");
    expect(r.document.detailsRead).toBeUndefined();
    expect(r.left).toEqual(expect.arrayContaining(["Land called", "Land claimed by A. Sampler and others"]));
    expect(r.left).toHaveLength(2);
    expect(surveyDocumentSchema.safeParse(r.document).success).toBe(true);
  });

  it("what it wrote over comes back", () => {
    const before = landPlan({ codes: [{ code: "BW", meaning: "Barbed Wire", kind: "line", line: "solid", legend: true }] });
    before.sheet.village = "Otherville";
    const raw = wholeRead();
    const plan = mergePlan({ document: before, points: ALL_POINTS, raw });
    const after = mergeInto({ document: before, points: ALL_POINTS, raw }, { ...startChoice(plan), taken: new Map(plan.items.filter((i) => i.take).map((i) => [i.key, i.now])) }).document;
    expect([after.sheet.village, after.codes[0]!.meaning, after.codes.length, after.settings.scale]).toEqual(["Sampletown", "Boundary Wall", 2, 500]);
    expect(takeBackImport(after, importPatch(before, after)).document).toEqual(before);
  });

  it("a scan read since keeps its own record, and that is said", () => {
    const before = landPlan();
    const after = put(before);
    const later = put(after, secondRead());
    const r = takeBackImport(later, importPatch(before, after));
    expect(r.document.sheet).toMatchObject({ landName: "", pattu: "Sample Pattu" });
    expect(r.document.detailsRead!.sources).toEqual([SCAN, SCAN_TWO]);
    expect(r.left.join(" ")).toContain("another scan was read since");
  });
});

describe("a save after an import was taken back", () => {
  it("lets that scan's lines go, and the plan says it was read from it once", () => {
    const before = landPlan();
    const stored = put(before);
    const sent = saysTakenBack(stored, before, AT);
    const saved = save(stored, sent);
    expect(saved.detailsRead!.inventory).toBeUndefined();
    expect(saved.detailsRead!.takenBack).toEqual([{ sha256: SCAN.sha256, name: SCAN.name, at: AT }]);
    expect(takenBackFindings(saved)).toMatchObject([{ code: "OLD_PLAN_TAKEN_BACK", severity: "information", blocks: [] }]);
    expect(surveyDocumentSchema.safeParse(saved).success).toBe(true);
    // Said for good: the next save, from an editor that never heard of it, keeps it.
    expect(save(saved, before).detailsRead!.takenBack).toHaveLength(1);
  });

  it("without the surveyor's word every stored line stays, as before", () => {
    const stored = put(landPlan());
    expect(save(stored, landPlan()).detailsRead!.inventory).toHaveLength(15);
    const half = { ...stored.detailsRead!, inventory: stored.detailsRead!.inventory!.slice(0, 3) };
    expect(save(stored, { ...stored, detailsRead: half }).detailsRead!.inventory).toHaveLength(15);
  });

  it("takes only the scans it names, and only the last ones read", () => {
    const first = put(landPlan());
    const both = put(first, secondRead());
    expect(both.detailsRead!.inventory!.length).toBeGreaterThan(15);
    const undone = save(both, saysTakenBack(both, first, AT));
    expect(undone.detailsRead!.sources).toEqual([SCAN]);
    expect(undone.detailsRead!.inventory).toEqual(first.detailsRead!.inventory);
    // The first scan named alone, with the second still on the plan: a line would say the wrong scan, so nothing goes.
    const wrong = { ...both.detailsRead!, sources: [SCAN_TWO], takenBack: [{ sha256: SCAN.sha256, name: SCAN.name, at: AT }] };
    expect(standing(both.detailsRead!, wrong)).toBeNull();
    expect(inventoryOnSave(both.detailsRead, wrong)!.inventory!.length).toBe(both.detailsRead!.inventory!.length);
  });

  it("a scan read again is back, and no longer said to be taken back", () => {
    const stored = put(landPlan());
    const undone = save(stored, saysTakenBack(stored, landPlan(), AT));
    const again = save(undone, put(undone));
    expect(again.detailsRead!.takenBack).toBeUndefined();
    expect(again.detailsRead!.inventory).toHaveLength(15);
    expect(takenBackFindings(again)).toEqual([]);
  });
});
