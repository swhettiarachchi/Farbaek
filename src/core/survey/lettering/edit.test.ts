import { describe, expect, it } from "vitest";
import { surveyDocumentSchema } from "../document";
import { SAMPLE_POINTS } from "../fixtures";
import { offsetKeyOf } from "../sheet/entities";
import type { SceneText } from "../sheet/scene";
import { styleKeyOf, styleOf } from "./dress";
import { addWords, applyStyles, clearStyle, duplicateWords, giveStyle, keepPlaces, lineUpMoves, moveWords, removeWords, sameStyles, setHeight, setStyle, shiftStyle, sizeOfPiece, stylesOf, takeStyle } from "./edit";
import { letteredDocument, letteredSheet, ofRole, textsOf } from "./fixture";
import { sampleProject } from "@/server/survey/sample";
import { planSheet } from "../view";
import { pieceFrame } from "./drawn";
import { CAP } from "./look";
import { LETTERING_PRESETS, presetById } from "./presets";
import { letteringSummary, preferredLettering, readLetteringProfile, withPreferredLettering } from "./profile";
import { letteringChanges } from "./say";
import { omit } from "./style";

const doc = letteredDocument();
const page = letteredSheet(doc).pages[0]!;
const compose = (d: typeof doc) => letteredSheet(d).pages.flatMap((p) => p.items);
const capOf = (d: typeof doc, role: string) => Math.max(...ofRole(letteredSheet(d), role).map((t) => t.size)) * CAP;
const key = "adjoining:a9";
const frame = { x: 10, y: 10, w: 190, h: 277 };
const surveyed = (d: typeof doc) => ({ lots: d.lots, texts: d.texts, adjoining: d.adjoining, roads: d.roads, dimensions: d.dimensions, sheet: d.sheet });

describe("changing a plan's lettering (stage 371)", () => {
  it("sets a kind, a piece, or every word, and says when nothing changed", () => {
    const a = setStyle(doc, [{ kind: "role", role: "points" }], { scale: 0.7 });
    expect(a.changed).toBe(true);
    expect(a.document.lettering).toEqual({ roles: { points: { scale: 0.7 } } });
    expect(setStyle(a.document, [{ kind: "role", role: "points" }], { scale: 0.7 }).changed).toBe(false);
    const b = setStyle(a.document, [{ kind: "item", key }], { face: "script", turn: 30 });
    expect(b.document.lettering?.items?.[key]).toEqual({ face: "script", turn: 30 });
    // Every word means every word: a kind's own height gives way.
    const c = setStyle(b.document, [{ kind: "all" }], { scale: 1.2 });
    expect(styleOf(c.document.lettering, "points").scale).toBe(1.2);
    expect(c.document.lettering?.items?.[key]?.face).toBe("script");
    for (const r of [a, b, c]) {
      expect(surveyed(r.document)).toEqual(surveyed(doc));
      expect(surveyDocumentSchema.safeParse(r.document).success).toBe(true);
    }
  });

  it("takes a setting off with null, and leaves no empty lettering behind", () => {
    const a = setStyle(doc, [{ kind: "role", role: "title" }], { slant: 10 });
    const b = setStyle(a.document, [{ kind: "role", role: "title" }], { slant: null });
    expect("lettering" in b.document).toBe(false);
  });

  it("won't change capitals where they're part of an identifier, turn a kind, or leave off the scale, and says why", () => {
    const a = setStyle(doc, [{ kind: "role", role: "points" }], { case: "upper" });
    expect(a.changed).toBe(false);
    expect(a.left.join(" ")).toContain("capitals stay");
    expect(setStyle(doc, [{ kind: "role", role: "title" }], { turn: 10 }).left.join(" ")).toContain("single pieces");
    const s = setStyle(doc, [{ kind: "item", key: "sheet:scale" }], { hidden: true });
    expect(s.changed).toBe(false);
    expect(s.left.join(" ")).toContain("scale is always printed");
    expect(setStyle(doc, [{ kind: "item", key: "adjoining:gone" }], { scale: 2 }).left.join(" ")).toContain("aren't on the plan");
  });

  it("changes from what each is now: every word larger keeps the headings larger than the notes", () => {
    const start = applyStyles(doc, presetById("preset:cad")!.styles, { id: "preset:cad", name: "CAD plan" }).document;
    const r = shiftStyle(start, [{ kind: "all" }], { scale: 1.1 }, compose);
    for (const role of ["title", "plan-number", "bounded", "surveyor-name"]) expect(capOf(r.document, role) / capOf(start, role), role).toBeCloseTo(1.1, 1);
    const heavy = shiftStyle(start, [{ kind: "role", role: "title" }], { pen: 1.5 }, compose);
    expect(styleOf(heavy.document.lettering, "title").pen).toBeCloseTo(0.35 * 1.5, 3);
    // The sheet's own font has no pen: heavier is bold.
    expect(styleOf(shiftStyle(doc, [{ kind: "role", role: "title" }], { pen: 1.5 }, compose).document.lettering, "title").weight).toBe("bold");
    const t = shiftStyle(doc, [{ kind: "item", key }], { turn: 10 }, compose);
    const was = textsOf(letteredSheet(doc)).find((x) => x.entity === key)!.rotate;
    expect(t.document.lettering?.items?.[key]?.turn).toBeCloseTo(was + 10, 3);
  });

  it("makes words larger from what's printed, even where the sheet had already enlarged them to fill its room", () => {
    for (const role of ["title", "region", "extent", "bounded"] as const) {
      const larger = shiftStyle(doc, [{ kind: "role", role }], { scale: 1.15 }, compose).document;
      expect(capOf(larger, role) / capOf(doc, role), role).toBeCloseTo(1.15, 1);
      const set = setHeight(doc, [{ kind: "role", role }], 2.2, compose).document;
      expect(capOf(set, role), role).toBeCloseTo(2.2, 1);
    }
    expect(setHeight(doc, [{ kind: "all" }], 2, compose)).toMatchObject({ changed: false });
    const one = setHeight(doc, [{ kind: "item", key }], 3, compose).document;
    expect(sizeOfPiece(compose(one), key)! * CAP).toBeCloseTo(3, 2);
  });

  it("keeps a label where it stands when it's made larger by hand, and turned as it was", () => {
    const before = compose(doc);
    const at = (d: typeof doc) => pieceFrame(compose(d).flatMap((i) => (i.kind === "text" && styleKeyOf(i) === key ? [i] : [])), 0)!;
    const raw = setHeight(doc, [{ kind: "item", key }], 4, compose).document;
    const kept = keepPlaces(before, raw, [key], compose);
    expect(Math.hypot(at(kept).x - at(doc).x, at(kept).y - at(doc).y)).toBeLessThan(0.1);
    expect(at(kept).angle).toBeCloseTo(at(doc).angle, 1);
    expect(at(kept).h).toBeGreaterThan(at(doc).h * 1.5);
    // Only where its words are drawn changed: nothing else on the plan did.
    expect(omit(kept, "labelOffsets", "lettering")).toEqual(omit(doc, "labelOffsets", "lettering"));
    // The sheet's own blocks are laid out round one another, and aren't held.
    expect(keepPlaces(before, raw, ["sheet:title"], compose)).toBe(raw);
  });

  it("holds it there even where words that size would first have been put along the line", () => {
    const sample = sampleProject();
    const was = sample.drawing.document;
    const drawn = (document: typeof was) => planSheet({ points: sample.points, document, crsId: sample.project.crsId, crsConfirmation: null, surveyor: null, approval: null }).pages.flatMap((p) => p.items);
    const before = drawn(was);
    for (const a of was.adjoining) {
      const one = `adjoining:${a.id}`;
      const at = (d: typeof was) => pieceFrame(drawn(d).flatMap((i) => (i.kind === "text" && styleKeyOf(i) === one ? [i] : [])), 0)!;
      const kept = keepPlaces(before, setHeight(was, [{ kind: "item", key: one }], 2.7, drawn).document, [one], drawn);
      expect(Math.hypot(at(kept).x - at(was).x, at(kept).y - at(was).y)).toBeLessThan(0.1);
      expect(at(kept).angle).toBe(at(was).angle);
    }
  });

  it("stops at the limits instead of passing them", () => {
    let d = doc;
    for (let i = 0; i < 8; i++) d = shiftStyle(d, [{ kind: "role", role: "points" }], { scale: 1.5, wide: 1.5 }, compose).document;
    expect(styleOf(d.lettering, "points")).toMatchObject({ scale: 3, wide: 2 });
    expect(surveyDocumentSchema.safeParse(d).success).toBe(true);
  });

  it("copies how one piece looks to others, at the same printed height", () => {
    const a = setStyle(doc, [{ kind: "item", key: "sheet:title" }], { face: "complex", slant: 12, scale: 1.4 }).document;
    const pg = letteredSheet(a).pages[0]!;
    const taken = takeStyle(a, "sheet:title", pg.items)!;
    const b = giveStyle(a, [{ kind: "item", key }, { kind: "role", role: "words" }], taken, compose).document;
    const after = letteredSheet(b).pages[0]!;
    expect(sizeOfPiece(after.items, key)).toBeCloseTo(taken.size, 1);
    const t = after.items.find((i): i is SceneText => i.kind === "text" && i.entity === key)!;
    expect(t.look?.face?.id).toBe("complex");
    expect(t.slant).toBe(12);
    expect(after.items.filter((i): i is SceneText => i.kind === "text" && i.role === "words").every((x) => x.look?.face?.id === "complex")).toBe(true);
    // What it says, and which way it runs, are its own.
    expect(b.lettering?.items?.[key]?.turn).toBeUndefined();
  });

  it("applies a saved style whole, to some kinds, or around what was lettered by hand", () => {
    const mine = setStyle(doc, [{ kind: "item", key }], { face: "script", turn: 20 }).document;
    const styles = presetById("preset:cad")!.styles;
    const whole = applyStyles(mine, styles, { id: "p", name: "Father's" }).document;
    expect(whole.lettering?.items?.[key]).toEqual({ turn: 20 });
    expect(whole.lettering?.from).toEqual({ id: "p", name: "Father's" });
    expect(applyStyles(mine, styles, { id: "p", name: "Father's" }, { keepOwn: true }).document.lettering?.items?.[key]).toEqual({ face: "script", turn: 20 });
    const some = applyStyles(doc, styles, { id: "p", name: "Father's" }, { roles: ["title"] }).document;
    expect(some.lettering?.base).toBeUndefined();
    expect(some.lettering?.roles?.title).toMatchObject({ face: "complex", slant: 17 });
    expect(some.lettering?.from).toBeUndefined();
  });

  it("saves a plan's lettering as a style that gives the same sheet on another plan", () => {
    const a = applyStyles(doc, presetById("preset:cad")!.styles, { id: "x", name: "x" }).document;
    const b = setStyle(a, [{ kind: "item", key: "sheet:plan-number" }], { scale: 1.5 }).document;
    const saved = stylesOf(b);
    expect(saved).not.toHaveProperty("items");
    const again = applyStyles(letteredDocument(), saved, { id: "y", name: "y" }).document;
    expect(ofRole(letteredSheet(again), "plan-number").map((t) => [t.size, t.look?.face?.id])).toEqual(ofRole(letteredSheet(b), "plan-number").map((t) => [t.size, t.look?.face?.id]));
    expect(sameStyles(saved, stylesOf(again))).toBe(true);
    expect(sameStyles(saved, presetById("preset:cad")!.styles)).toBe(false);
  });

  it("takes the style off again: what's left off stays off, and added words stay", () => {
    let d = applyStyles(doc, LETTERING_PRESETS[0]!.styles, { id: "x", name: "x" }).document;
    d = setStyle(d, [{ kind: "item", key: "sheet:notes" }], { hidden: true, scale: 1.2 }).document;
    d = addWords(d, "w001", "Sample", { x: 0.4, y: 0.4 }).document;
    const r = clearStyle(d, [{ kind: "all" }]).document;
    expect(r.lettering).toEqual({ items: { "sheet:notes": { hidden: true } }, words: [{ id: "w001", x: 0.4, y: 0.4, text: "Sample" }] });
  });

  it("adds, copies and takes away words, and refuses a copy of a figure", () => {
    const a = addWords(doc, "w001", "  Not for\r\nconstruction ", { x: 0.5, y: 0.5 }, { face: "simplex" });
    expect(a.key).toBe("own:w001");
    expect(a.document.lettering?.words?.[0]?.text).toBe("Not for\nconstruction");
    const pg = letteredSheet(a.document).pages[0]!;
    const c = duplicateWords(a.document, "w002", "own:w001", pg.items, frame);
    expect(c.document.lettering?.words?.map((w) => w.text)).toEqual(["Not for\nconstruction", "Not for\nconstruction"]);
    const n = duplicateWords(doc, "w003", key, page.items, frame);
    expect(n.document.lettering?.words?.[0]?.text).toBe("Land claimed by\nA. Sample");
    const leg = textsOf(letteredSheet(doc)).find((t) => t.role === "bearings")!;
    const no = duplicateWords(doc, "w004", offsetKeyOf(leg)!, page.items, frame);
    expect(no.changed).toBe(false);
    expect(no.left[0]).toContain("come from the survey");
    const moved = moveWords(c.document, [{ key: "own:w001", dx: 4, dy: 0 }], pg.items);
    const gone = removeWords(moved, ["own:w001", key]).document;
    expect(gone.lettering?.words?.map((w) => w.id)).toEqual(["w002"]);
    expect(gone.labelOffsets).not.toHaveProperty("own:w001");
    expect(gone.adjoining).toEqual(doc.adjoining);
    expect(addWords(doc, "w005", "   ", { x: 0, y: 0 }).changed).toBe(false);
  });

  it("moves where words are written and nothing that was measured", () => {
    const before = JSON.stringify([doc.lots, SAMPLE_POINTS]);
    const d = moveWords(doc, [{ key, dx: 5, dy: -3 }, { key, dx: 500, dy: 0 }], page.items);
    expect(d.labelOffsets[key]).toMatchObject({ dx: 200, dy: -3 });
    expect(JSON.stringify([d.lots, SAMPLE_POINTS])).toBe(before);
    expect(doc.labelOffsets).not.toHaveProperty(key);
  });

  it("lines pieces up by an edge or the middle, or spaces them evenly", () => {
    const pieces = [{ key: "a", box: [0, 0, 10, 4] }, { key: "b", box: [3, 10, 23, 14] }, { key: "c", box: [20, 12, 24, 30] }] as const;
    expect(lineUpMoves(pieces, "left").map((m) => m.dx)).toEqual([0, -3, -20]);
    expect(lineUpMoves(pieces, "right").map((m) => m.dx)).toEqual([14, 1, 0]);
    expect(lineUpMoves(pieces, "middle").map((m) => m.dy)).toEqual([13, 3, -6]);
    expect(lineUpMoves(pieces, "down").map((m) => m.dy)).toEqual([0, -0.5, 0]);
    expect(lineUpMoves(pieces.slice(0, 1), "left")).toEqual([]);
  });
});

describe("a saved lettering style", () => {
  const me = "11111111-1111-4111-8111-111111111111";
  const row = (body: unknown) => ({ id: "22222222-2222-4222-8222-222222222222", name: "Father's plans", version: 2, body, updated_at: "2026-12-19T00:00:00Z" });
  const good = { kind: "lettering", styles: presetById("preset:cad")!.styles, about: "From an old plan", usedBy: [me] };

  it("is read only when it fits, and never mistakes an office profile for one", () => {
    expect(readLetteringProfile(row(good))?.name).toBe("Father's plans");
    expect(readLetteringProfile(row({ ...good, kind: undefined }))).toBeNull();
    expect(readLetteringProfile(row({ crsId: null, equipment: [], codes: null, sheet: null, statement: "" }))).toBeNull();
    expect(readLetteringProfile(row({ ...good, styles: { items: {} } }))).toBeNull();
  });

  it("letters a new plan for the surveyor who chose it, and no one else's, and never over a plan's own", () => {
    const p = readLetteringProfile(row(good))!;
    expect(preferredLettering([p], me)).toBe(p);
    expect(preferredLettering([p], "33333333-3333-4333-8333-333333333333")).toBeNull();
    expect(withPreferredLettering(doc, p).lettering?.from?.name).toBe("Father's plans");
    expect(withPreferredLettering(doc, null)).toBe(doc);
    const own = setStyle(doc, [{ kind: "role", role: "title" }], { scale: 1.2 }).document;
    expect(withPreferredLettering(own, p)).toBe(own);
  });

  it("says what it holds and what changed in plain words", () => {
    const lines = letteringSummary(good.styles);
    expect(lines[0]).toContain("Every word: CAD Simplex");
    expect(lines.at(-1)).toMatch(/And \d+ more kinds of words\./);
    const a = applyStyles(doc, good.styles, { id: "p", name: "Father's plans" }).document;
    const b = setStyle(a, [{ kind: "item", key: "sheet:notes" }], { hidden: true }).document;
    expect(letteringChanges(doc.lettering, a.lettering)[0]).toBe('The lettering style "Father\'s plans" was applied.');
    expect(letteringChanges(a.lettering, b.lettering)).toEqual(["1 piece of text was left off the sheet: notes."]);
  });
});
