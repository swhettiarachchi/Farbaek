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
import { clitchKey, readClitches, sketchClitchFindings, withSketchClitches } from "./clitch-reads";
import { withoutWaitingSketchItems } from "./apply";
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

  it("keeps the stroke a full one is drawn on (stage 335), gives a half said to have none an unsure one, and drops what can't be kept", () => {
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
      ["full", "inside"],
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
  it("offers a half on the land's side, as every read saw it, and reading the plan never draws it", () => {
    const d = doc([read("1", "2", "half", "inside", { read: 1 }), read("1", "2", "half", "inside", { read: 2 }), read("2", "1", "half", "inside", { along: "near the second", read: 3 })]);
    const [r] = readClitches(d, POINTS);
    expect(r!.offers).toEqual([{ kind: "half", from: id("1"), to: id("2"), side: "left", at: 0.5, reads: 3, words: "half, on the side of lot X" }]);
    expect(r!.text).toBe("The sketch draws a clitch on 1 to 2 (MW). Whose it is is yours to say: add it as the sketch draws it, or leave it off.");
    const plan = buildPlan({ points: POINTS, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });
    expect(d.clitches).toBeUndefined();
    expect(plan.sheet.pages[0]!.items.some((i) => i.entity?.startsWith("clitch:"))).toBe(false);
    expect(plan.findings.find((f) => f.code === "SKETCH_CLITCH")).toMatchObject({ severity: "professional_review", blocks: ["approval"] });
  });

  it("offers each reading when the reads disagree, most reads first, nothing chosen", () => {
    const d = doc([read("1", "2", "half", "inside", { read: 1 }), read("1", "2", "half", "inside", { read: 2 }), read("1", "2", "full", "none", { read: 3 })]);
    expect(readClitches(d, POINTS)[0]!.clear).toBe(false);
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

describe("a clitch the sketch draws plainly, drawn as the sketch draws it (the owner, 2026-11-30)", () => {
  const three = (side: SketchClitch["side"], kind: SketchClitch["kind"] = "half") => [1, 2, 3].map((r) => read("1", "2", kind, side, { read: r }));

  it("draws a half outside the lot, as sketched, waiting for the surveyor's confirmation", () => {
    const d = doc(three("outside"));
    expect(readClitches(d, POINTS)[0]!.clear).toBe(true);
    const r = withSketchClitches(d, POINTS);
    expect(r.document.clitches).toEqual([{ id: "sk-cl-1", kind: "half", from: id("1"), to: id("2"), at: 0.5, side: "right" }]);
    expect(r.document.provenance["clitch:sk-cl-1"]).toEqual({ source: "ai_photo", reviewed: false });
    expect(r.added).toEqual(["clitch:sk-cl-1"]);
    // Drawn, its card is answered; on the confirm list it's named as read from the sketch.
    const plan = buildPlan({ points: POINTS, document: r.document, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });
    expect(plan.findings.some((f) => f.code === "SKETCH_CLITCH")).toBe(false);
    expect(plan.sheet.pages[0]!.items.some((i) => i.entity === "clitch:sk-cl-1")).toBe(true);
  });

  it("draws nothing when one read alone saw it, a read wasn't sure, or the reads disagree: those are asked", () => {
    expect(withSketchClitches(doc([read("1", "2", "half", "outside", { read: 1 })]), POINTS).added).toEqual([]);
    expect(withSketchClitches(doc([read("1", "2", "half", "outside", { read: 1 }), read("1", "2", "half", "outside", { read: 2, certain: false })]), POINTS).added).toEqual([]);
    expect(withSketchClitches(doc([read("1", "2", "half", "outside", { read: 1 }), read("1", "2", "half", "inside", { read: 2 })]), POINTS).added).toEqual([]);
    expect(withSketchClitches(doc(three("unsure")), POINTS).added).toEqual([]);
  });

  it("counts a read once, though it gave the mark twice", () => {
    const d = doc([read("1", "2", "full", "none", { read: 1 }), read("1", "2", "full", "none", { read: 1 })]);
    expect(readClitches(d, POINTS)[0]).toMatchObject({ clear: false, offers: [{ reads: 1 }] });
  });

  it("leaves a line as the surveyor said: their own clitch, or left off", () => {
    const own = doc(three("outside"), { clitches: [{ id: "c1", kind: "full", from: id("1"), to: id("2"), at: 0.5 }] });
    expect(withSketchClitches(own, POINTS).document.clitches).toEqual(own.clitches);
    const left = doc(three("outside"), { kept: [clitchKey(id("1"), id("2"))] });
    expect(withSketchClitches(left, POINTS).added).toEqual([]);
  });

  it("is drawn again by a new read only while nobody has confirmed it", () => {
    const drawn = withSketchClitches(doc(three("outside")), POINTS).document;
    // A new read clears what the last one drew and nobody confirmed, so it can draw what it reads.
    expect(withoutWaitingSketchItems(drawn).clitches).toBeUndefined();
    const confirmed = { ...drawn, provenance: { ...drawn.provenance, "clitch:sk-cl-1": { source: "ai_photo" as const, reviewed: true } } };
    expect(withoutWaitingSketchItems(confirmed).clitches).toHaveLength(1);
    expect(withSketchClitches(confirmed, POINTS).document.clitches).toHaveLength(1);
  });

  it("says a number two points share as shared, and a stretch with no length as having no line", () => {
    const twice = [...POINTS, { ...at("2", 1050, 2050), id: "00000000-0000-4000-8000-0000000000aa" }];
    expect(readClitches(doc([read("1", "2", "full", "none")]), twice)[0]!.text).toContain("2 is the number of more than one surveyed point");
    const shot = [...POINTS, at("6", 1020.002, 2000)];
    const d = doc([read("2", "6", "full", "none")], { features: [WALL, { id: "post", layer: "FENCES" as const, code: "WF", closed: false, points: [id("2"), "00000000-0000-4000-8000-000000000006"] }] });
    expect(readClitches(d, shot)[0]).toMatchObject({ offers: [], text: expect.stringContaining("in one place") });
  });

  it("keeps each read's clitches when three reads are merged, at most 60 each", () => {
    const many = (n: number): SketchReadOutput => ({ readings: [], unreadable: [], lines: [], symbols: [], areas: [], clitches: Array.from({ length: n }, (_, i) => ({ image: 0, from: String(i + 1), to: String(i + 2), kind: "full", side: "none", along: "middle", certain: true })) });
    const merged = mergeSketchReads(many(70), many(25), many(25)).clitches ?? [];
    expect(merged.filter((c) => c.read === 1)).toHaveLength(60);
    expect(merged.filter((c) => c.read === 3)).toHaveLength(25);
  });
});
