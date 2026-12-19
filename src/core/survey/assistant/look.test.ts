/** The assistant after changes by hand, and on one point or line (stage 365, ADR 0373). SYNTHETIC points only. */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "../document";
import { addWords, placeVertex, setLeg, type Edited, type Hand } from "../manual";
import type { SurveyPoint } from "../parcel";
import type { Finding } from "../qc";
import { buildPlan } from "../view";
import { answer, type AnswerInput } from "./answer";
import { checkTurn } from "./check";
import { assistContext } from "./context";
import { checksSince, pointDoubts, typedMeasuresBeside } from "./look";
import { NEXT_WORDS, whatNext } from "./proactive";
import { looseQuestion } from "./questions";
import { readCommand } from "./reader";

const at = (pointId: string, e: number, n: number, code: string | null = null): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 500_000 + e, n: 500_000 + n, z: null, code });
const POINTS = [at("1", 0, 0, "BS"), at("2", 20, 0), at("3", 20, 20), at("4", 0, 20), at("5", -5, -10), at("6", 25, -10), at("7", 5, 5), at("8", 10, 5)];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const doc = (lot: string[] = ["1", "2", "3", "4"]): SurveyDocument =>
  surveyDocumentSchema.parse({ ...emptyDocument(), codes: commonCodes(), lots: [{ id: "lotA", label: "A", sup: "", points: lot.map(id), note: "" }], features: [{ id: "f1", layer: "WALLS", code: "MW", closed: false, points: ["7", "8"].map(id) }] });
let made = 0;
const hand: Hand = { points: POINTS, mint: () => `00000000-0000-4000-9000-${String(++made).padStart(12, "0")}`, follow: true };
const ok = (r: Edited): SurveyDocument => {
  if (!r.ok) throw new Error(r.problem);
  return surveyDocumentSchema.parse(r.doc);
};
const checks = (d: SurveyDocument, points = POINTS) => buildPlan({ points, document: d, crsId: "EPSG:5235", crsConfirmation: "Confirmed (synthetic test)", surveyor: null, approval: null }).findings;
const input = (d: SurveyDocument, before: SurveyDocument | null = null, points = POINTS): AnswerInput => ({ doc: d, points, findings: checks(d, points), scale: 200, suggestedScale: 200, before: before ? { doc: before, findings: checks(before, points) } : null });
const changes = (d: SurveyDocument, before: SurveyDocument) => answer({ kind: "answer", topic: "changes", lotId: null, quote: "" }, input(d, before));
const picked = (d: SurveyDocument, entity: string | undefined, points = POINTS) => answer({ kind: "answer", topic: "picked", lotId: null, quote: "", ...(entity ? { entity } : {}) }, input(d, null, points));
const rowsOf = (rows: [string, string][]) => rows.map(([a, b]) => `${a}: ${b}`).join("\n");

/** What the local rules make of words, checked against the plan as the panel does. */
function said(words: string, d = doc(), selection: string[] = []) {
  const read = readCommand(words);
  if (read?.kind !== "output") return null;
  const ctx = assistContext({ doc: d, points: POINTS, selection, recent: [], step: "plan" });
  return checkTurn({ instruction: words, output: read.output, doc: d, points: POINTS, selection, refs: ctx.refs, inputMethod: "typed", today: "2026-12-19" });
}

describe("what was changed by hand", () => {
  it("says so when nothing was", () => {
    expect(changes(doc(), doc())).toMatchObject({ rows: [], note: expect.stringContaining("Nothing has changed") });
  });

  it("names each change, and the check that came up with it", () => {
    const before = doc();
    const now = ok(placeVertex(before, hand, { owner: "lot", id: "lotA" }, 2, { e: 500_024, n: 500_020, how: "placed" }));
    const a = changes(now, before);
    expect(rowsOf(a.rows)).toContain("Lot A's corners changed from 1 2 3 4 to 1 2 D1 4.");
    // A lot with a corner nobody surveyed waits for the surveyor's word before approval.
    expect(rowsOf(a.rows)).toMatch(/Now stops approval: Lot A has a corner drawn by hand, not surveyed: D1\./);
    expect(a.go).toEqual({ step: "check", label: "Open the checks" });
    expect(a.note).toContain("The survey's own points haven't moved.");
    // No figure is said aloud but a count of things.
    expect(a.speak).not.toMatch(/\d/);
  });

  it("finds a typed measure left beside a side that moved, and leaves the rest alone", () => {
    const words = ok(addWords(doc(), hand, { e: 500_021, n: 500_010, how: "placed" }, "20.00 m"));
    const both = ok(addWords(words, hand, { e: 499_999, n: 500_010, how: "placed" }, "Wall 20.00 m"));
    const named = ok(addWords(both, hand, { e: 500_021, n: 500_012, how: "placed" }, "Plan No. 12"));
    const now = ok(placeVertex(named, hand, { owner: "lot", id: "lotA" }, 2, { e: 500_024, n: 500_020, how: "placed" }));
    // The east side moved; the west side didn't, and a plan's number is no measure.
    expect(typedMeasuresBeside(named, now, POINTS, 100)).toEqual(["20.00 m"]);
    expect(rowsOf(changes(now, named).rows)).toContain('Didn\'t follow: "20.00 m" is words typed beside a line that changed.');
    expect(typedMeasuresBeside(named, named, POINTS, 100)).toEqual([]);
    // Words typed after the line moved were typed for where it is now.
    expect(typedMeasuresBeside(doc(), now, POINTS, 100)).toEqual([]);
  });

  it("counts a check once, whether it stops anything or not, and leaves notes out", () => {
    const f = (code: string, severity: Finding["severity"]): Finding => ({ code, severity, message: code, target: { kind: "project" }, action: "", blocks: [] });
    expect(checksSince([f("A", "warning"), f("C", "error")], [f("A", "warning"), f("B", "warning"), f("I", "information")])).toMatchObject({ raised: [{ code: "B" }], cleared: [{ code: "C" }] });
  });

  it("is brought up by itself only when a check came up with the changes", () => {
    const d = doc();
    const base = { doc: d, points: POINTS, findings: [], approved: false, readOnly: false };
    expect(whatNext({ ...base, raisedByEdits: 2 })[0]).toMatchObject({ id: "changes:2", text: expect.stringContaining("2 checks came up with your changes"), choices: [{ send: NEXT_WORDS.changes }, { dismiss: true }] });
    expect(whatNext(base).some((p) => p.id.startsWith("changes"))).toBe(false);
  });
});

describe("the point picked", () => {
  it("is given by its coordinates, what uses it, and nothing wrong where nothing is", () => {
    const a = picked(doc(), `pt:${id("1")}`);
    expect(a.title).toBe("Point 1");
    expect(a.rows).toEqual([["What it is", "A surveyed point, coded BS"], ["Northing", "500000.000"], ["Easting", "500000.000"], ["Used by", "lot A"]]);
    expect(a.note).toContain("Nothing here looks wrong with it");
    expect(a.go).toMatchObject({ step: "points" });
  });

  it("says which two points are the wrong way round when a boundary crosses itself", () => {
    const d = doc(["1", "3", "2", "4"]);
    const texts = pointDoubts(d, POINTS, id("3"), []).map((x) => x.text);
    expect(texts).toEqual(["Lot A crosses itself. With 3 and 2 the other way round it doesn't."]);
    expect(rowsOf(picked(d, `pt:${id("3")}`).rows)).toContain("Check the order of the two against the field book.");
  });

  it("finds two marks in one place, one far from the rest, and a line that turns back at it", () => {
    const twin = [...POINTS, at("9", 20.004, 0)];
    expect(pointDoubts(doc(), twin, id("2"), [])[0]).toMatchObject({ text: "It stands 4 mm from point 9: the two are probably one mark." });
    const far = [...POINTS, at("9", 900, 0)];
    expect(pointDoubts(doc(), far, far.at(-1)!.id, [])[0]!.text).toMatch(/^It stands 8\d\d\.\d m from the nearest other point/);
    const back = surveyDocumentSchema.parse({ ...doc(), features: [{ id: "f1", layer: "WALLS", code: "MW", closed: false, points: ["5", "6", "1"].map(id) }] });
    const spike = [...POINTS.filter((p) => p.pointId !== "1"), { ...POINTS[0]!, e: 500_000, n: 499_991 }];
    expect(pointDoubts(back, spike, id("6"), []).some((x) => x.text.startsWith("The MW line turns back on itself here"))).toBe(true);
  });

  it("says a drawn point is drawn, which surveyed point it stands in for, and where that is put right", () => {
    const d = ok(placeVertex(doc(), hand, { owner: "lot", id: "lotA" }, 2, { e: 500_024, n: 500_020, how: "placed" }));
    const made = d.constructed!.find((c) => c.kind === "drawn")!;
    const a = picked(d, `pt:${made.id}`);
    expect(a.rows[0]).toEqual(["What it is", "Drawn by hand, in place of surveyed point 3, 4.000 m from it"]);
    expect(a.note).toContain("Drag it on the sheet");
    expect(a.go).toBeUndefined();
  });

  it("asks for something to be picked when nothing is, and says when it's gone", () => {
    expect(picked(doc(), undefined).note).toContain("Nothing is picked");
    expect(picked(doc(), "pt:00000000-0000-4000-8000-00000000dead").note).toContain("isn't on the plan any more");
    expect(picked(doc(), "note:0").note).toContain("no measurements of its own");
  });
});

describe("the line picked", () => {
  it("gives each side from its points' coordinates, the way round and the area", () => {
    const a = picked(doc(), "lot:lotA");
    expect(a.title).toBe("Lot A");
    expect(a.rows).toEqual([
      ["1 to 2", "20.000 m at 090°00′00″"],
      ["2 to 3", "20.000 m at 000°00′00″"],
      ["3 to 4", "20.000 m at 270°00′00″"],
      ["4 to 1", "20.000 m at 180°00′00″"],
      ["Around it", "80.000 m"],
      ["Area", "400.00 m²"],
    ]);
    expect(a.note).toContain("Worked out from surveyed points only.");
  });

  it("gives one side when a side is picked, and says which end is drawn by hand", () => {
    const d = ok(setLeg(doc(), hand, { owner: "lot", id: "lotA" }, 1, { distance: 25 }));
    const a = picked(d, "leg:lotA:1");
    expect(a.title).toBe("A side of lot A");
    expect(a.rows).toHaveLength(1);
    expect(a.rows[0]![1]).toContain("25.000 m");
    expect(a.note).toMatch(/^D\d+ is drawn by hand, not surveyed\. The other ends are surveyed\./);
  });
});

describe("the words for them, read with no AI", () => {
  const topic = (w: string) => said(w)?.ops.map((o) => (o.kind === "answer" ? o.topic : o.kind))[0] ?? null;

  it("asks what changed", () => {
    for (const w of [NEXT_WORDS.changes, "Check the changes I made", "What did I change?", "what have I changed on this plan", "Did I break anything?", "did my changes affect anything else", "Check whether the related measurements need updating", "does anything else need updating", "Find any inconsistencies after my edits", "check everything again after my changes", "what's changed since I saved", "are there mistakes in my edits"])
      expect(topic(w), w).toBe("changes");
  });

  it("looks into what is picked, or the point named", () => {
    for (const w of ["check the selected point", "What's wrong with this point?", "Investigate the selected point", "is this point right", "this corner looks wrong", "what are the dimensions of this boundary", "Calculate the dimensions of this new line", "how long is this side", "what is the bearing of this line", "tell me about this lot"])
      expect(topic(w), w).toBe("picked");
    expect(said("check this point", doc(), [`pt:${id("4")}`])!.ops[0]).toMatchObject({ topic: "picked", entity: `pt:${id("4")}` });
    expect(said("What's wrong with point 3?")!.ops[0]).toMatchObject({ topic: "picked", entity: `pt:${id("3")}` });
    const d = ok(placeVertex(doc(), hand, { owner: "lot", id: "lotA" }, 2, { e: 500_024, n: 500_020, how: "placed" }));
    const drawn = d.constructed!.find((c) => c.kind === "drawn")!;
    expect(said(`check point ${drawn.name.toLowerCase()}`, d)!.ops[0]).toMatchObject({ topic: "picked", entity: `pt:${drawn.id}` });
    // A number the survey doesn't have is said, never guessed.
    expect(said("check point 99")).toMatchObject({ ops: [], dropped: [{ why: '"99" isn\'t on the plan. Pick it on the sheet, then ask again.' }] });
  });

  it("leaves a request to change something alone", () => {
    for (const w of ["change the area", "edit this point", "change lot A", "delete my changes", "change this line to a fence"]) expect(looseQuestion(w), w).toBeNull();
    for (const w of ["move point 3", "change this line to a fence", "delete this line"]) expect(topic(w), w).not.toBe("picked");
  });
});
