import { describe, expect, it } from "vitest";
import { surveyDocumentSchema, type SurveyDocument } from "../document";
import { ALL_POINTS, SCAN, SCAN_TWO, copyOf, details, field, landPlan, line, noOwn, rawRead, wholeRead } from "./fixture";
import { inventoryOnSave, scansStanding } from "./inventory";
import { mergeInto, mergePlan, startChoice, type MergeChoice } from "./merge";
import { importPatch, saysTakenBack, takeBackImport, takenBackFindings, type ImportPatch } from "./take-back";

const AT = "2026-12-19T08:00:00.000Z";
const put = (document: SurveyDocument, raw = wholeRead()) => mergeInto({ document, points: ALL_POINTS, raw }, startChoice(mergePlan({ document, points: ALL_POINTS, raw }))).document;
/** Only these of the read's items, as a surveyor who unticked the rest. */
const putOnly = (document: SurveyDocument, keys: string[], raw = wholeRead(), more: Partial<MergeChoice> = {}) => {
  const plan = mergePlan({ document, points: ALL_POINTS, raw });
  return mergeInto({ document, points: ALL_POINTS, raw }, { mine: new Set(), confirmed: new Set(), edits: {}, ...more, taken: new Map(plan.items.filter((i) => keys.includes(i.key)).map((i) => [i.key, i.now])) }).document;
};
const patchOf = (before: SurveyDocument, after: SurveyDocument, scans: { sha256: string }[] = [SCAN]) => importPatch(before, after, scans);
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
    const r = takeBackImport(after, patchOf(before, after));
    expect(r).toEqual({ document: before, left: [], said: [], others: [] });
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
    const r = takeBackImport(now, patchOf(before, after));
    expect(r.document.sheet).toMatchObject({ landName: "Kosgahawatta East", korale: "Typed since", village: "", alias: "" });
    expect(r.document.provenance["sheet.landName"]).toEqual({ source: "ai_photo", reviewed: true });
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
    expect(takeBackImport(after, patchOf(before, after)).document).toEqual(before);
  });

  it("a guess nobody had checked is a guess again, however the import's own word was checked", () => {
    const before = landPlan();
    before.sheet.village = "Otherville";
    before.provenance["sheet.village"] = { source: "ai_photo", reviewed: false };
    const after = putOnly(before, ["sheet.village"]);
    expect(after.sheet.village).toBe("Sampletown");
    const now = structuredClone(after);
    now.provenance["sheet.village"] = { source: "ai_photo", reviewed: true };
    const r = takeBackImport(now, patchOf(before, after));
    expect(r.document.sheet.village).toBe("Otherville");
    expect(r.document.provenance["sheet.village"]).toEqual({ source: "ai_photo", reviewed: false });
    // And a word the surveyor typed themself has no mark, as before.
    const typed = landPlan();
    typed.sheet.village = "Otherville";
    const over = putOnly(typed, ["sheet.village"]);
    over.provenance["sheet.village"] = { source: "ai_photo", reviewed: true };
    expect(takeBackImport(over, patchOf(typed, putOnly(typed, ["sheet.village"]))).document.provenance).toEqual({});
  });

  it("names a note the surveyor reworded since, and leaves its mark with it", () => {
    const before = landPlan();
    const raw = rawRead({ list: { lines: [line("The wall on the north is ruined.", "note"), line("A second note altogether", "note")], own: noOwn(), cut: "no" } });
    const keys = mergePlan({ document: before, points: ALL_POINTS, raw }).items.filter((i) => i.group === "notes").map((i) => i.key);
    const after = putOnly(before, keys, raw);
    expect(after.notes).toHaveLength(2);
    const now = structuredClone(after);
    now.notes[0] = "The wall on the north side is ruined.";
    const r = takeBackImport(now, patchOf(before, after));
    expect(r.document.notes).toEqual(["The wall on the north side is ruined."]);
    expect(r.left).toEqual(["The wall on the north side is ruined."]);
    expect(r.document.provenance.notes).toEqual({ source: "ai_photo", reviewed: false });
    expect(takeBackImport(after, patchOf(before, after))).toMatchObject({ document: before, left: [], said: [] });
  });
});

describe("one of several imports taken back", () => {
  it("from one scan, the first goes and the plan is still checked against the paper for the second", () => {
    const before = landPlan();
    const one = putOnly(before, ["sheet.landName"]);
    const two = putOnly(one, ["sheet.village", "sheet.district"]);
    const r = takeBackImport(two, patchOf(before, one), [{ patch: patchOf(one, two), stands: true, later: true }]);
    expect(r.document.sheet).toMatchObject({ landName: "", village: "Sampletown", district: "Gampaha" });
    expect(r.document.detailsRead!.sources).toEqual([SCAN]);
    expect(r.document.detailsRead!.inventory).toHaveLength(15);
    expect(r.document.detailsRead!.own!.planNumber).toBe("1234");
    expect(Object.keys(r.document.detailsRead!.trace!).sort()).toEqual(["sheet.district", "sheet.village"]);
    // No line says it filled the land's name any more.
    expect(r.document.detailsRead!.inventory!.flatMap((l) => l.for ?? [])).not.toContain("sheet.landName");
    expect(r.said).toEqual(["The list of what old plan.jpg says stays with your plan, as other details from it are still on it."]);
    expect(surveyDocumentSchema.safeParse(r.document).success).toBe(true);
    // The save has nothing to let go: the scan is still read into the plan.
    const saved = save(two, saysTakenBack(two, r.document, AT));
    expect(saved.detailsRead!.inventory).toHaveLength(15);
    expect(takenBackFindings(saved)).toEqual([]);
    // The second one taken back as well: nothing of the paper is left.
    const none = takeBackImport(r.document, r.others[0]!);
    expect(none.document).toEqual(before);
  });

  it("a detail read from the scan by another way since keeps it too", () => {
    const before = landPlan();
    const one = putOnly(before, ["sheet.landName"]);
    const two = putOnly(one, ["sheet.village"]);
    expect(takeBackImport(two, patchOf(before, one)).document.detailsRead!.sources).toEqual([SCAN]);
  });

  it("from two scans, in either order, each takes its own record with it", () => {
    const before = landPlan();
    const one = put(before);
    const two = put(one, secondRead());
    const [first, second] = [patchOf(before, one), patchOf(one, two, [SCAN_TWO])];
    // The first one first: the second scan is now the plan's first, and its lines and details follow it.
    const r = takeBackImport(two, first, [{ patch: second, stands: true, later: true }]);
    expect(r.document.sheet).toMatchObject({ landName: "", pattu: "Sample Pattu" });
    expect(r.document.detailsRead!.sources).toEqual([SCAN_TWO]);
    expect(r.document.detailsRead!.inventory!.map((l) => [l.words, l.file])).toEqual([["Sample Pattu", 1]]);
    expect(r.document.detailsRead!.trace!["sheet.pattu"]!.file).toBe(1);
    expect(r.document.detailsRead!.figures).toBeUndefined();
    expect(r.said).toEqual([]);
    const saved = save(two, saysTakenBack(two, r.document, AT));
    expect(saved.detailsRead!.sources).toEqual([SCAN_TWO]);
    expect(saved.detailsRead!.inventory!.map((l) => [l.words, l.file])).toEqual([["Sample Pattu", 1]]);
    expect(saved.detailsRead!.takenBack!.map((t) => t.sha256)).toEqual([SCAN.sha256]);
    // Then the second: nothing is left of either, on the plan or in what is saved.
    const none = takeBackImport(r.document, r.others[0]!);
    expect(none.document).toEqual(before);
    const last = save(saved, saysTakenBack(saved, none.document, AT));
    expect(last.detailsRead!.inventory).toBeUndefined();
    expect(last.detailsRead!.takenBack).toHaveLength(2);
    // The second one first: the plan is as the first import left it.
    expect(takeBackImport(two, second, [{ patch: first, stands: true, later: false }]).document).toEqual(one);
  });

  it("a line the reader gave no scan for goes when no scan stands, and not before", () => {
    const before = landPlan();
    const raw = rawRead({ details: details({ fields: [field("village", "Sampletown")] }), list: { lines: [line("Sampletown", "title"), line("Filed in case 22", "other", { file: "" })], own: noOwn(), cut: "no" } });
    const one = put(before, raw);
    expect(one.detailsRead!.inventory![1]!.file).toBeUndefined();
    const two = put(one, secondRead());
    const r = takeBackImport(two, patchOf(before, one), [{ patch: patchOf(one, two, [SCAN_TWO]), stands: true, later: true }]).document;
    expect(r.detailsRead!.inventory!.map((l) => l.words)).toEqual(["Filed in case 22", "Sample Pattu", "Temple Road"]);
    const alone = takeBackImport(one, patchOf(before, one)).document;
    expect(save(one, saysTakenBack(one, alone, AT)).detailsRead!.inventory).toBeUndefined();
  });

  it("says when sides the surveyor had checked go with their scan", () => {
    const before = landPlan();
    const one = put(before);
    const now = structuredClone(one);
    now.detailsRead!.figures!.lots[0]!.legs[0]!.checked = true;
    const r = takeBackImport(now, patchOf(before, one));
    expect(r.document).toEqual(before);
    expect(r.said).toEqual(["What you checked or put right on its bearings and distances went with it. Undo brings it all back."]);
  });

  it("figures put in place of an earlier read's go, and the earlier ones come back with what was checked on them", () => {
    const before = put(landPlan());
    before.detailsRead!.figures!.lots[0]!.legs[0]!.checked = true;
    const z = copyOf({ lots: [{ ...copyOf().lots[0]!, label: "Z" }] });
    const raw = { ...secondRead(), copies: [z, z] };
    const after = putOnly(before, ["figures"], raw);
    expect(after.detailsRead!.figures!.lots.map((l) => [l.label, l.file])).toEqual([["Z", 2]]);
    const r = takeBackImport(after, patchOf(before, after, [SCAN_TWO]));
    expect(r.document.detailsRead!.figures).toEqual(before.detailsRead!.figures);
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

  it("takes only the scans it names, and each line still says its own scan", () => {
    const first = put(landPlan());
    const both = put(first, secondRead());
    expect(both.detailsRead!.inventory!.length).toBeGreaterThan(15);
    const undone = save(both, saysTakenBack(both, first, AT));
    expect(undone.detailsRead!.sources).toEqual([SCAN]);
    expect(undone.detailsRead!.inventory).toEqual(first.detailsRead!.inventory);
    // The first scan named alone: its lines go, and the second's now say the first place in the list.
    const named = [{ sha256: SCAN.sha256, name: SCAN.name, at: AT }];
    const kept = { ...both.detailsRead!, sources: [SCAN_TWO], takenBack: named, inventory: [] };
    expect(scansStanding(both.detailsRead!, kept)).toEqual(new Map([[2, 1]]));
    expect(inventoryOnSave(both.detailsRead, kept)!.inventory!.map((l) => [l.words, l.file])).toEqual([["Sample Pattu", 1]]);
    // A scan that is only left out, and not named, takes nothing with it: every line stays, with the scan it is from.
    const quiet = { ...both.detailsRead!, sources: [SCAN_TWO], takenBack: undefined, inventory: [] };
    expect(scansStanding(both.detailsRead!, quiet)).toBeNull();
    const held = inventoryOnSave(both.detailsRead, quiet)!;
    expect(held.sources).toEqual([SCAN_TWO, SCAN]);
    expect(held.inventory).toHaveLength(both.detailsRead!.inventory!.length);
    expect(held.inventory!.find((l) => l.words === "Sample Pattu")!.file).toBe(1);
    expect(held.inventory!.find((l) => l.words === "Scale 1:500")!.file).toBe(2);
  });

  it("a scan taken back and read again before the save is listed after the other, and every line follows its scan", () => {
    const both = put(put(landPlan()), secondRead());
    const turned = { ...both.detailsRead!, sources: [SCAN_TWO, SCAN], inventory: [] };
    const saved = inventoryOnSave(both.detailsRead, turned)!;
    expect(saved.inventory!.find((l) => l.words === "Sample Pattu")!.file).toBe(1);
    expect(saved.inventory!.find((l) => l.words === "Scale 1:500")!.file).toBe(2);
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

describe("any imports, taken back in any order", () => {
  /** A fixed sequence of numbers from 0 up to 1, so a failure can be run again. */
  const numbers = (seed: number) => () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };
  const reads = () => {
    const z = copyOf({ lots: [{ ...copyOf().lots[0]!, label: "Z" }] });
    return [
      wholeRead(),
      { ...secondRead(), copies: [z, z] as [typeof z, typeof z] },
      rawRead({ sources: [SCAN_TWO], at: "2026-12-19T07:30:00.000Z", details: details({ fields: [field("previousPlanNumber", "777", "Plan No. 777"), field("village", "Othertown"), field("district", "Colombo")], legend: [{ code: "QZ", meaning: "Another meaning" }] }), list: { lines: [line("Plan No. 777", "plan_number"), line("Othertown", "title"), line("The wall on the north is ruined.", "note"), line("Another note altogether", "note")], own: { ...noOwn(), planNumber: "777", by: "D. Another", lot: "7" }, cut: "no" } }),
    ];
  };

  it("always give back the plan as it was, with the surveyor's own edits, and can be saved at every step", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const random = numbers(seed * 7_919);
      const some = (chance: number) => random() < chance;
      let doc = landPlan();
      if (some(0.4)) Object.assign(doc.sheet, { village: "Typed village" });
      if (some(0.3)) [doc.sheet.district, doc.provenance["sheet.district"]] = ["Guessed", { source: "auto", reviewed: false }];
      const expected = structuredClone(doc);
      const made: { patch: ImportPatch; stands: boolean }[] = [];
      const steps = 2 + Math.floor(random() * 3);
      for (let n = 0; n < steps; n++) {
        const raw = reads()[Math.floor(random() * 3)]!;
        const as = some(0.3) ? ("same" as const) : some(0.3) ? ("resurvey" as const) : undefined;
        const input = { document: doc, points: ALL_POINTS, raw };
        const items = mergePlan({ ...input, ...(as ? { as } : {}) }).items.filter((i) => i.take);
        const taken = new Map(items.filter(() => some(0.6)).map((i) => [i.key, i.now]));
        const after = mergeInto(input, { ...(as ? { as } : {}), taken, mine: new Set(), confirmed: new Set([...taken.keys()].filter(() => some(0.4))), edits: {} }).document;
        made.push({ patch: importPatch(doc, after, raw.sources), stands: true });
        doc = after;
        // Work of the surveyor's own between two imports.
        if (some(0.5)) for (const d of [doc, expected]) d.sheet.remarks = `Typed after import ${n + 1}`;
        if (some(0.3)) for (const d of [doc, expected]) d.notes = [...d.notes, `Own note ${n + 1}`];
      }
      const order = made.map((_, i) => i).sort(() => random() - 0.5);
      for (const i of order) {
        const others = made.flatMap((m, j) => (j === i ? [] : [{ ...m, later: j > i }]));
        const r = takeBackImport(doc, made[i]!.patch, others);
        expect([seed, i, r.left]).toEqual([seed, i, []]);
        expect([seed, i, surveyDocumentSchema.safeParse(r.document).success]).toEqual([seed, i, true]);
        made[i]!.stands = false;
        made.filter((_, j) => j !== i).forEach((m, k) => (m.patch = r.others[k]!));
        doc = r.document;
      }
      expect({ seed, ...doc }).toEqual({ seed, ...expected });
    }
  });
});
