/** What lettering may not do (stage 371), each found in review: too many letters to print, capitals over an identifier, a height it can't reach, a piece left off with another. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SceneText } from "../sheet/scene";
import { buildPlan, planSheet } from "../view";
import { PARTS_MAX, dress, leftOff, letterParts } from "./dress";
import { textAt, textBox } from "./drawn";
import { setHeight, shiftStyle } from "./edit";
import { letteredDocument, letteredSheet, ofRole, sampleInput, textsOf } from "./fixture";
import { CAP } from "./look";
import { builtInFace, letterShape, shapePieces } from "./face";
import { LETTER_PARTS_MAX, letteringSchema, type Lettering, type LetteringStyles } from "./style";
import { readFont } from "./truetype";

const said = (texts: readonly SceneText[]) => texts.map((t) => t.text).join(" ");

describe("letters too many to draw", () => {
  /** A font as finely drawn as one may be: its everyday letters each as many lines as a letter can have. */
  const fine = (parts: number): NonNullable<LetteringStyles["faces"]>[number] => {
    const d = `M0 0${"L9 9L0 0".repeat(Math.floor(parts / 2))}`;
    const every = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
    return { id: "own:finefont", name: "Finely drawn", kind: "outline", cap: 100, glyphs: Object.fromEntries(every.map((ch) => [ch, [60, "eaotnirsld".includes(ch) ? d : "M0 0L0 100L60 0Z"] as [number, string]])) };
  };
  it("refuses a letter of more lines than one may have, and one that isn't a letter", () => {
    const face = fine(900);
    const ok = (glyph: string) => letteringSchema.safeParse({ faces: [{ ...face, glyphs: { a: [10, glyph] } }] }).success;
    expect(ok(face.glyphs["a"]![1])).toBe(true);
    expect(ok(`M0 0${"Z".repeat(3000)}`)).toBe(false);
    expect(ok(`M0 0${"L1 1".repeat(LETTER_PARTS_MAX)}`.slice(0, 4000))).toBe(true);
    expect(ok("M0 0L999999999 0")).toBe(false);
  });

  it("letters the plan in the sheet's own font instead, on the screen as in print, and says so", () => {
    const lettering = { base: { face: "own:finefont" }, faces: [fine(960)] };
    const notes = Array.from({ length: 6 }, () => "Boundaries are as pointed out by the owners present at the time of the survey, and old stones stand where they are noted on this sheet.");
    const input = { ...sampleInput(lettering), document: { ...letteredDocument(lettering), notes } };
    expect(letterParts(letteredSheet(input.document).pages)).toBeGreaterThan(PARTS_MAX);
    const drawn = planSheet(input);
    expect(letterParts(drawn.pages)).toBeLessThanOrEqual(PARTS_MAX);
    const plan = buildPlan(input);
    expect(plan.findings.filter((f) => f.code === "LETTERS_TOO_MANY")).toHaveLength(1);
    expect(plan.findings.find((f) => f.code === "LETTERS_TOO_MANY")).toMatchObject({ severity: "information", blocks: [] });
    // What the plan says is what it said.
    expect(said(drawn.pages.flatMap((p) => p.items.filter((i): i is SceneText => i.kind === "text")))).toBe(said(planSheet({ ...input, document: { ...letteredDocument(), notes } }).pages.flatMap((p) => p.items.filter((i): i is SceneText => i.kind === "text"))));
  });

  it("says nothing of a plan lettered in a built-in font", () => {
    expect(buildPlan(sampleInput({ base: { face: "triplex" } })).findings.some((f) => f.code === "LETTERS_TOO_MANY")).toBe(false);
  });

  it("gives up on a font file whose letters are made of letters made of letters", () => {
    const file = new Uint8Array(readFileSync("android/app/src/main/assets/fonts/geist.ttf"));
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const row = (tag: string) => Array.from({ length: view.getUint16(4) }, (_, i) => 12 + i * 16).find((at) => String.fromCharCode(...file.slice(at, at + 4)) === tag)!;
    const [glyf, loca] = [row("glyf"), row("loca")];
    // This file keeps where each letter begins as half its place, in two bytes.
    expect(view.getInt16(view.getUint32(row("head") + 8) + 50)).toBe(0);
    const old = file.slice(view.getUint32(glyf + 8), view.getUint32(glyf + 8) + view.getUint32(glyf + 12));
    const made = (of: number) => {
      const out = new DataView(new ArrayBuffer(10 + 12 * 6 + 2));
      out.setInt16(0, -1);
      for (let i = 0; i < 12; i++) {
        out.setUint16(10 + i * 6, i < 11 ? 0x22 : 0x02);
        out.setUint16(12 + i * 6, of);
      }
      return new Uint8Array(out.buffer);
    };
    const size = made(0).length;
    // The letter drawn from the file's twelfth shape is made of twelve of the next, each of twelve more, and those of a real one.
    const g = 12;
    const copy = new Uint8Array(file.length + old.length + 3 * size);
    copy.set(file);
    copy.set(old, file.length);
    [made(g + 1), made(g + 2), made(10)].forEach((l, i) => copy.set(l, file.length + old.length + i * size));
    const v = new DataView(copy.buffer);
    v.setUint32(glyf + 8, file.length);
    v.setUint32(glyf + 12, old.length + 3 * size);
    for (let i = 0; i < 4; i++) v.setUint16(v.getUint32(loca + 8) + (g + i) * 2, (old.length + i * size) / 2);
    const started = performance.now();
    const r = readFont(copy, "nested.ttf");
    expect(performance.now() - started).toBeLessThan(5000);
    expect(!r.ok && r.message).toContain("too much detail");
  });
});

describe("what capitals leave as it's written", () => {
  const upper = (role: Parameters<typeof dress>[1]) => dress({ roles: { [role]: { case: "upper" } } }, role);
  it.each([
    ["Road 6.00 m wide", "ROAD 6.00 m WIDE"],
    ["Extent 0.1012 ha and 12 m² of it", "EXTENT 0.1012 ha AND 12 m² OF IT"],
    ["Land depicted in Plan No. 123a", "LAND DEPICTED IN PLAN NO. 123a"],
    ["Assessment No. 45/2b, 5th Lane", "ASSESSMENT NO. 45/2b, 5TH LANE"],
    ["a wall of 2 men", "A WALL OF 2 MEN"],
  ])("%s", (typed, printed) => expect(upper("notes").say(typed)).toBe(printed));

  it("keeps the parts it's told are exact, and still starts words with a capital round them", () => {
    expect(upper("title").say("marked lots a and b1 called", [[12, 13]])).toBe("MARKED LOTS a AND b1 CALLED");
    expect(dress({ roles: { title: { case: "start" } } }, "title").say("lot a of the land", [[4, 5]])).toBe("Lot a Of The Land");
  });

  const lot = (doc: ReturnType<typeof letteredDocument>) => ({ ...doc, lots: doc.lots.map((l, i) => (i === 0 ? { ...l, label: "a", sup: "x" } : l)) });
  it.each(["classic", "panel"] as const)("leaves a lot's letter in the title as the plan has it, on the %s sheet", (template) => {
    const doc = lot(letteredDocument({ roles: { title: { case: "upper" }, reference: { case: "upper" } } }, { template }));
    const title = said(ofRole(letteredSheet(doc), "title"));
    expect(title).toMatch(template === "classic" ? /LOTS? a/ : /Lots? ax?|LOTS? ax?/);
    expect(title).not.toMatch(/LOTS? A\b/);
  });

  it("leaves a code in the Reference as it's written on both sheets", () => {
    for (const template of ["classic", "panel"] as const) {
      const of = (l?: Lettering) => ofRole(letteredSheet(letteredDocument(l, { template })), "reference").map((t) => t.text);
      const [plain, big] = [of(), of({ roles: { reference: { case: "upper" } } })];
      expect(big).not.toEqual(plain);
      expect(big.map((t) => t.split(/\s/)[0])).toEqual(plain.map((t) => (template === "classic" && plain.indexOf(t) % 2 === 1 ? t.toUpperCase() : t).split(/\s/)[0]));
    }
  });
});

describe("a size out of reach", () => {
  const doc = letteredDocument();
  const compose = (d: typeof doc) => letteredSheet(d).pages.flatMap((p) => p.items);
  const cap = (d: typeof doc, role: string) => Math.max(...ofRole(letteredSheet(d), role).map((t) => t.size)) * CAP;
  it("isn't set to something near it: the words stay, and what they can be is said", () => {
    const r = setHeight(doc, [{ kind: "role", role: "notes" }], 14, compose);
    expect(r).toMatchObject({ changed: false, document: doc });
    expect(r.left[0]).toMatch(/Notes: on this sheet they can be printed from [\d.]+ to [\d.]+ mm high, so 14 mm wasn't set/);
    const fits = setHeight(doc, [{ kind: "role", role: "notes" }], 3, compose);
    expect(fits).toMatchObject({ changed: true, left: [] });
    expect(cap(fits.document, "notes")).toBeCloseTo(3, 1);
  });
  it("goes as far as it can a step at a time, and says where it stopped", () => {
    const r = shiftStyle(doc, [{ kind: "role", role: "points" }], { scale: 5 }, compose);
    expect(r.changed).toBe(true);
    expect(r.left).toEqual(["Point numbers: that's as tall as they go."]);
    expect(shiftStyle(doc, [{ kind: "role", role: "points" }], { wide: 1.2 }, compose).left).toEqual([]);
    expect(shiftStyle(r.document, [{ kind: "role", role: "points" }], { wide: 0.2 }, compose).left).toEqual(["Point numbers: that's as narrow as they go."]);
  });
});

describe("a piece left off", () => {
  it("takes no other with it: a lot's extent prints without its number, and the number without the extent", () => {
    // The panel sheet of one lot writes its extent under its number.
    const all = letteredDocument(undefined, { template: "panel" });
    const doc = { ...all, lots: all.lots.slice(0, 1) };
    const id = doc.lots[0]!.id;
    const drawn = (items: Lettering["items"]) => textsOf(letteredSheet({ ...doc, lettering: { items } })).filter((t) => t.entity === `lot:${id}` || t.entity === `lot-extent:${id}`);
    const [both, extent, number] = [drawn({}), drawn({ [`lot:${id}`]: { hidden: true } }), drawn({ [`lot-extent:${id}`]: { hidden: true } })];
    const kinds = (t: SceneText[]) => new Set(t.map((x) => x.entity!.split(":")[0]));
    expect(kinds(both)).toEqual(new Set(["lot", "lot-extent"]));
    expect(kinds(extent)).toEqual(new Set(["lot-extent"]));
    expect(extent.map((t) => [t.x, t.y, t.text])).toEqual(both.filter((t) => t.entity!.startsWith("lot-extent")).map((t) => [t.x, t.y, t.text]));
    expect(kinds(number)).toEqual(new Set(["lot"]));
  });

  it("is left off the panel sheet too, with the pieces that sheet has", () => {
    const panel = (l?: Lettering) => letteredSheet(letteredDocument(l, { template: "panel" }));
    const off: Lettering = { items: { "sheet:boundaries": { hidden: true }, "sheet:title": { scale: 1.4 }, "sheet:signature": { hidden: true } } };
    expect(ofRole(panel(), "bounded").length).toBeGreaterThan(0);
    expect(ofRole(panel(off), "bounded")).toEqual([]);
    expect(Math.max(...ofRole(panel(off), "title").map((t) => t.size))).toBeGreaterThan(Math.max(...ofRole(panel(), "title").map((t) => t.size)));
    // Only what this sheet would have printed is said to be left off.
    expect(leftOff(letteredDocument(off, { template: "panel" })).map(([name]) => name)).toHaveLength(1);
    expect(leftOff(letteredDocument(off)).map(([name]) => name)).toHaveLength(2);
  });
});

describe("how letters are handed to a drawing", () => {
  const shape = (text: string) => letterShape({ kind: "text", x: 5, y: 5, text, size: 3, weight: "regular", anchor: "start", font: "sans", rotate: 0, color: "ink", layer: "TITLE", look: { face: builtInFace("simplex") } })!;
  it("is a word at a time, or a dozen letters of a longer one, and every line of them once", () => {
    const s = shape("Land claimed by ABCDEFGHIJKLMNOPQRSTUVWXYZ  owner");
    const pieces = shapePieces(s);
    expect(pieces).toHaveLength(3 + 3 + 1);
    expect(pieces.flat()).toEqual(s.commands);
    for (const p of pieces) expect(p[0]![0]).toBe("M");
    expect(shapePieces(shape(" "))).toEqual([]);
    expect(shapePieces(shape("A"))).toHaveLength(1);
  });
});

describe("a press on a piece of several lines", () => {
  it("is on the line under it, or the nearest one between two", () => {
    const lines = ofRole(letteredSheet(letteredDocument()), "bounded");
    expect(lines.length).toBeGreaterThan(2);
    for (const t of lines) {
      const box = textBox(t);
      const [x, y] = [box.reduce((n, p) => n + p[0], 0) / 4, box.reduce((n, p) => n + p[1], 0) / 4];
      expect(textAt(lines, x, y)?.text).toBe(t.text);
    }
    expect(textAt([], 0, 0)).toBeNull();
  });
});
