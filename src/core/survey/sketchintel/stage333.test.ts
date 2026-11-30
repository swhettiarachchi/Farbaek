/**
 * Clitches read from the field sketch (stage 333, ADR 0336), on SYNTHETIC points: a 20 m square lot X (1, 2, 3, 4, its inside to the left
 * of each leg) with a wall 1 to 2, and reads that saw clitches on it. Nothing read is ever drawn without the surveyor's press.
 */
import { describe, expect, it } from "vitest";
import { mergeSketchReads } from "../autosurvey/sketch-merge";
import type { SketchReadOutput } from "../autosurvey/sketch";
import { commonCodes } from "../codes";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "../document";
import { exceptionsFor } from "../exceptions";
import { KEEP_KEY } from "../keep-keys";
import type { SurveyPoint } from "../parcel";
import { buildPlan } from "../view";
import { clitchKey, readClitches, sketchClitchFindings } from "./clitch-reads";
import { correctedDrawing } from "./corrected";
import { acceptDrawing, type SketchClitch, type SketchDrawing } from "./drawing";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e, n, z: null, code: null });
const POINTS = [at("1", 1000, 2000), at("2", 1020, 2000), at("3", 1020, 2020), at("4", 1000, 2020), at("5", 1030, 2000)];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const WALL = { id: "wall", layer: "WALLS" as const, code: "MW", closed: false, points: [id("1"), id("2")] };

let k = 0;
const read = (from: string, to: string, kind: SketchClitch["kind"], side: SketchClitch["side"], more: Partial<SketchClitch> = {}): SketchClitch => ({ id: `k${++k}`, file: "s.jpg", from, to, kind, side, along: "middle", certain: true, ...more });
const drawing = (clitches: SketchClitch[]): SketchDrawing => ({ lines: [], symbols: [], areas: [], clitches });
const doc = (clitches: SketchClitch[], more: Partial<SurveyDocument> = {}): SurveyDocument =>
  surveyDocumentSchema.parse({
    ...emptyDocument(),
    codes: commonCodes(),
    lots: [{ id: "lotX", label: "X", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" }],
    features: [WALL],
    sketch: { model: "claude-opus-5-5", readAt: "2026-11-30T09:00:00Z", files: ["s.jpg"], readings: [], unreadable: [], drawing: drawing(clitches) },
    ...more,
  });

describe("what the reader gives", () => {
  const clean = (s: string, max: number) => s.trim().slice(0, max);
  const invisible = (s: string) => /[\u200b-\u200f]/.test(s);
  const base = { lines: [], symbols: [], areas: [] };

  it("keeps a clitch on a photo sent, of a known kind and side, with its place along the line in words", () => {
    const d = acceptDrawing({ ...base, clitches: [{ image: 0, from: "1", to: "2", kind: "half", side: "inside", along: "near the second", certain: true }] }, ["s.jpg"], clean, invisible);
    expect(d.clitches).toEqual([{ id: "k1", file: "s.jpg", from: "1", to: "2", kind: "half", side: "inside", along: "near the second", certain: true }]);
  });

  it("gives a full one no side and a half said to have none an unsure one, and drops what can't be kept", () => {
    const d = acceptDrawing(
      {
        ...base,
        clitches: [
          { image: 0, from: "1", to: "2", kind: "full", side: "inside", along: "middle", certain: true },
          { image: 0, from: "1", to: "2", kind: "half", side: "none", along: "middle", certain: false },
          { image: 3, from: "1", to: "2", kind: "full", side: "none", along: "middle", certain: true },
          { image: 0, from: "1", to: "2", kind: "quarter", side: "none", along: "middle", certain: true },
          { image: 0, from: "1", to: "1", kind: "full", side: "none", along: "middle", certain: true },
          { image: 0, from: "1\u200b", to: "2", kind: "full", side: "none", along: "middle", certain: true },
        ],
      },
      ["s.jpg"],
      clean,
      invisible,
    );
    expect(d.clitches?.map((c) => [c.kind, c.side])).toEqual([
      ["full", "none"],
      ["half", "unsure"],
    ]);
    expect("clitches" in acceptDrawing(base, ["s.jpg"], clean, invisible)).toBe(false);
  });

  it("keeps every read's clitches apart when the reads are merged, so each read counts", () => {
    const one = (side: string): SketchReadOutput => ({ readings: [], unreadable: [], lines: [], symbols: [], areas: [], clitches: [{ image: 0, from: "1", to: "2", kind: "half", side, along: "middle", certain: true }] });
    expect(mergeSketchReads(one("inside"), one("inside"), one("outside")).clitches?.map((c) => c.side)).toEqual(["inside", "inside", "outside"]);
  });

  it("reads a clitch's numbers with the surveyor's corrections", () => {
    const fixed = correctedDrawing(drawing([read("7", "2", "full", "none")]), [{ file: "s.jpg", label: "7", to: "1", by: null, at: "2026-11-30T09:00:00Z" }]);
    expect(fixed.clitches?.[0]).toMatchObject({ from: "1", to: "2" });
  });
});

describe("a clitch the sketch draws, offered to the surveyor", () => {
  it("offers a half on the land's side, as every read saw it, and never draws it by itself", () => {
    const d = doc([read("1", "2", "half", "inside"), read("1", "2", "half", "inside"), read("2", "1", "half", "inside", { along: "near the second" })]);
    const [r] = readClitches(d, POINTS);
    expect(r!.offers).toEqual([{ kind: "half", from: id("1"), to: id("2"), side: "left", at: 0.5, reads: 3, words: "half, on the side of lot X" }]);
    expect(r!.text).toBe("The sketch draws a clitch on 1 to 2 (MW). Whose it is is yours to say: add it as the sketch draws it, or leave it off.");
    const plan = buildPlan({ points: POINTS, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });
    expect(d.clitches).toBeUndefined();
    expect(plan.sheet.pages[0]!.items.some((i) => i.entity?.startsWith("clitch:"))).toBe(false);
    expect(plan.findings.find((f) => f.code === "SKETCH_CLITCH")).toMatchObject({ severity: "professional_review", blocks: ["approval"] });
  });

  it("offers each reading when the reads disagree, most reads first, nothing chosen", () => {
    const d = doc([read("1", "2", "half", "inside"), read("1", "2", "half", "inside"), read("1", "2", "full", "none")]);
    expect(readClitches(d, POINTS)[0]!.offers.map((o) => [o.kind, o.side, o.reads])).toEqual([
      ["half", "left", 2],
      ["full", undefined, 1],
    ]);
  });

  it("offers a half on either side when its side wasn't clear, and every reading when half or full wasn't", () => {
    expect(readClitches(doc([read("1", "2", "half", "unsure")]), POINTS)[0]!.offers.map((o) => o.side)).toEqual(["left", "right"]);
    expect(readClitches(doc([read("1", "2", "unsure", "unsure", { certain: false })]), POINTS)[0]!.offers.map((o) => `${o.kind}:${o.side ?? ""}`)).toEqual(["full:", "half:left", "half:right"]);
    expect(readClitches(doc([read("1", "2", "half", "outside")]), POINTS)[0]!.offers[0]).toMatchObject({ side: "right", words: "half, on the side of the land on the right looking from 1 to 2" });
  });

  it("says it can't go on when its line isn't drawn or a number isn't surveyed, with nothing to press", () => {
    const [notDrawn] = readClitches(doc([read("1", "3", "full", "none")]), POINTS);
    expect(notDrawn).toMatchObject({ offers: [], text: "The sketch draws a clitch on 1 to 3, but the plan draws no line from 1 to 3, so it can't go on yet." });
    const [unknown] = readClitches(doc([read("1", "9", "full", "none")]), POINTS);
    expect(unknown!.text).toBe("The sketch draws a clitch on 1 to 9, but 9 isn't a surveyed point, so it can't be put on the plan.");
    expect(sketchClitchFindings(doc([read("1", "9", "full", "none")]), POINTS)[0]).toMatchObject({ code: "SKETCH_CLITCH_UNPLACED", severity: "information", blocks: [] });
  });

  it("is answered once the surveyor puts any clitch on that line, whatever the reads saw", () => {
    const d = doc([read("1", "2", "half", "inside")], { clitches: [{ id: "c1", kind: "full", from: id("2"), to: id("1"), at: 0.5 }] });
    expect(readClitches(d, POINTS)).toEqual([]);
  });

  it("can be left off, with a key the server takes, and is then a note", () => {
    const d = doc([read("1", "2", "half", "inside")]);
    const f = sketchClitchFindings(d, POINTS)[0]!;
    expect(f.keep).toEqual({ key: clitchKey(id("1"), id("2")), kept: false });
    expect(KEEP_KEY.test(f.keep!.key)).toBe(true);
    const kept = sketchClitchFindings({ ...d, kept: [f.keep!.key] }, POINTS)[0]!;
    expect(kept).toMatchObject({ code: "SKETCH_CLITCH_KEPT", severity: "information", blocks: [], keep: { kept: true } });
  });

  it("reaches the surveyor's card with its offers", () => {
    const d = doc([read("1", "2", "half", "inside")]);
    const plan = buildPlan({ points: POINTS, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });
    const all = Object.values(exceptionsFor(d, POINTS, plan.findings)).flat();
    const card = all.find((e) => e.code === "SKETCH_CLITCH");
    expect(card?.clitch?.offers).toHaveLength(1);
    expect(card?.keep?.key).toBe(clitchKey(id("1"), id("2")));
  });

  it("says a building's side takes a full clitch, and still offers only what was read", () => {
    const house = { id: "house", layer: "BUILDINGS" as const, code: "P", closed: true, points: ["1", "2", "5"].map(id) };
    const [r] = readClitches(doc([read("1", "2", "half", "inside")], { features: [house] }), POINTS);
    expect(r!.offers.map((o) => o.kind)).toEqual(["half"]);
    expect(r!.evidence).toContain("It's on a building's side: a building in a lot takes a full clitch, as you draw them.");
  });
});
