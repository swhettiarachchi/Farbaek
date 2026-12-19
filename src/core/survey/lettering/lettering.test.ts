import { describe, expect, it } from "vitest";
import { surveyDocumentSchema } from "../document";
import { SAMPLE_POINTS } from "../fixtures";
import { sheetSvg } from "../export/svg";
import { computeLots } from "../lots";
import { PRINT_COLORS, advanceWidth } from "../sheet/scene";
import { drawnText, textBox } from "./drawn";
import { pieceThere } from "./dress";
import { BUILT_IN_FACES, builtInFace, covers, letterShape, shapeData } from "./face";
import { letteredDocument, letteredSheet, ofRole, textsOf } from "./fixture";
import { CAP } from "./look";
import { LETTERING_PRESETS } from "./presets";
import { EXACT_ROLES, LETTER_ROLES, letteringSchema, letteringStylesSchema, omit, tidy, type Lettering } from "./style";

const words = (l?: Lettering) => textsOf(letteredSheet(letteredDocument(l))).map((t) => t.text);

describe("a plan's lettering (stage 371)", () => {
  it("leaves a plan nobody lettered as it was: no look, no shape, the sheet's own font", () => {
    const sheet = letteredSheet(letteredDocument());
    expect(textsOf(sheet).every((t) => t.look === undefined && drawnText(t).shape === null)).toBe(true);
    // An empty lettering is none at all.
    expect(JSON.stringify(letteredSheet(letteredDocument({})))).toBe(JSON.stringify(sheet));
    expect(tidy({ base: {}, roles: { title: {} }, items: {} })).toBeUndefined();
  });

  it("gives every kind of words on the sheet its role, so there is nothing a surveyor can't letter but the north point", () => {
    const sheet = letteredSheet(letteredDocument());
    // What has none: the north point, and what Farbaek says about the plan itself, which isn't the surveyor's to letter or leave off.
    const without = textsOf(sheet).filter((t) => !t.role).map((t) => t.text);
    expect(without.filter((t) => t !== "N" && !/DRAFT|surveyor's signature|Farbaek Survey Studio|not yet checked/.test(t))).toEqual([]);
    const seen = new Set(textsOf(sheet).map((t) => t.role));
    for (const r of ["surveyor-name", "surveyor", "plan-number", "heading", "subheading", "title", "region", "bounded", "extent", "signature", "reference", "notes", "scale", "schedule", "points", "bearings", "dimensions", "lots", "adjoining", "words"]) expect(seen, r).toContain(r);
  });

  it("letters one kind without touching another", () => {
    const plain = letteredSheet(letteredDocument());
    for (const { id } of LETTER_ROLES) {
      if (ofRole(plain, id).length === 0) continue;
      const styled = letteredSheet(letteredDocument({ roles: { [id]: { face: "complex", slant: 12 } } }));
      expect(ofRole(styled, id).every((t) => t.look?.face?.id === "complex" && t.slant === 12), id).toBe(true);
      // A piece's heading and the surveyor's name take their piece's style until they have their own.
      const others = textsOf(styled).filter((t) => t.role !== id && t.role !== "subheading" && !(id === "surveyor" && t.role === "surveyor-name"));
      expect(others.every((t) => t.look === undefined), id).toBe(true);
    }
  });

  it("prints a height the surveyor sets at that height, whatever room the sheet has", () => {
    for (const scale of [0.8, 1.25, 1.6]) {
      const plain = ofRole(letteredSheet(letteredDocument({ roles: { title: { scale: 1 } } })), "title")[0]!;
      const set = ofRole(letteredSheet(letteredDocument({ roles: { title: { scale } } })), "title")[0]!;
      expect(set.size / plain.size).toBeCloseTo(scale, 3);
    }
  });

  it("keeps a boundary note's lines as it's made larger or smaller, so it doesn't change shape under the surveyor's hand", () => {
    const linesAt = (scale: number) => ofRole(letteredSheet(letteredDocument({ roles: { adjoining: { scale } } })), "adjoining").map((t) => t.text).sort();
    const plain = linesAt(1);
    // At nearly twice the size, one note no longer fits beside its side and is written along it, in the lines that fit there.
    for (const scale of [0.6, 1.3, 1.6]) expect(linesAt(scale), String(scale)).toEqual(plain);
  });

  it("never changes what a figure or an identifier says, whatever is asked of its capitals", () => {
    const upper: Lettering = { base: { case: "upper" } };
    const [plain, styled] = [letteredSheet(letteredDocument()), letteredSheet(letteredDocument(upper))];
    for (const role of EXACT_ROLES) expect(ofRole(styled, role).map((t) => t.text).sort(), role).toEqual(ofRole(plain, role).map((t) => t.text).sort());
    expect(ofRole(styled, "adjoining").some((t) => t.text.includes("LAND CLAIMED BY"))).toBe(true);
  });

  it("leaves the survey alone: the same lots, areas, points and figures under every ready-made style", () => {
    const plain = letteredDocument();
    const lots = JSON.stringify(computeLots(SAMPLE_POINTS, plain.lots));
    for (const p of LETTERING_PRESETS) {
      const d = letteredDocument(p.styles);
      expect(JSON.stringify(computeLots(SAMPLE_POINTS, d.lots))).toBe(lots);
      expect(omit(d, "lettering")).toEqual(plain);
      const exact = (l?: Lettering) => textsOf(letteredSheet(letteredDocument(l))).filter((t) => ["points", "codes", "lots", "bearings", "dimensions", "schedule"].includes(t.role ?? "")).map((t) => t.text).join(" ").split(" ").sort();
      expect(exact(p.styles), p.id).toEqual(exact());
    }
  });

  it("keeps the drawing's scale when the surveyor set it, and only an automatic one gives way to larger words", () => {
    const at = (l: Lettering | undefined, scale: number | null) => letteredSheet(letteredDocument(l, { scale })).scale;
    const large: Lettering = { base: { face: "simplex", scale: 1.3, wide: 1.2 } };
    expect([at(undefined, 500), at(large, 500)]).toEqual([500, 500]);
    expect(at(undefined, null)).toBe(500);
    expect(at({ base: { face: "simplex", slant: 10 } }, null)).toBe(500);
    expect(at(large, null)).toBeGreaterThan(500);
  });

  it("leaves a piece off when asked, but never the scale", () => {
    const off = words({ items: { "sheet:notes": { hidden: true }, "sheet:scale": { hidden: true } } });
    expect(off.join("|")).not.toContain("A sample note.");
    expect(off.some((t) => t.startsWith("Scale"))).toBe(true);
  });

  it("turns a piece about its own middle, so it stays where it was", () => {
    const key = "adjoining:a9";
    const mid = (l?: Lettering) => {
      const pts = textsOf(letteredSheet(letteredDocument(l))).filter((t) => t.entity === key).flatMap((t) => textBox(t));
      const [xs, ys] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
      return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    };
    const [plain, turned] = [mid({ items: { [key]: { face: "simplex" } } }), mid({ items: { [key]: { face: "simplex", turn: 90 } } })];
    expect(Math.hypot(plain[0]! - turned[0]!, plain[1]! - turned[1]!)).toBeLessThan(0.5);
    const t = textsOf(letteredSheet(letteredDocument({ items: { [key]: { turn: 90 } } }))).find((x) => x.entity === key)!;
    expect(t.rotate).toBe(90);
  });

  it("puts added words on the paper where they were put, each line under the last", () => {
    const l: Lettering = { words: [{ id: "w001", x: 0.5, y: 0.25, text: "Not to be used\nfor construction" }] };
    const d = letteredDocument(l);
    const ts = textsOf(letteredSheet(d)).filter((t) => t.entity === "own:w001");
    expect(ts.map((t) => t.text)).toEqual(["Not to be used", "for construction"]);
    expect(ts[0]!.x).toBe(ts[1]!.x);
    expect(ts[1]!.y).toBeGreaterThan(ts[0]!.y);
    expect(surveyDocumentSchema.safeParse(d).success).toBe(true);
  });

  it("keeps every built-in face able to write a plan, degrees and minutes included", () => {
    for (const id of BUILT_IN_FACES) {
      const face = builtInFace(id);
      expect(covers(face, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;-+/()&'\"°%"), id).toBe(true);
      // Its capitals are as tall as the sheet's font's at the same size: a height means one thing in every face.
      const shape = letterShape({ kind: "text", x: 0, y: 0, text: "H", size: 10, weight: "regular", anchor: "start", font: "sans", rotate: 0, color: "ink", layer: "TITLE", look: { face } })!;
      const ys = shape.commands.flatMap((c) => (c.length >= 3 ? [c[c.length - 1] as number] : []));
      expect(Math.max(...ys) - Math.min(...ys), id).toBeCloseTo(10 * CAP, 1);
    }
  });

  it("draws the same letters in the SVG as the sheet lays out, and each in the print's ink", () => {
    const sheet = letteredSheet(letteredDocument(LETTERING_PRESETS[0]!.styles));
    const page = sheet.pages[0]!;
    const svg = sheetSvg(page, { title: "t", description: "d" });
    const lettered = page.items.filter((i) => i.kind === "text" && i.look?.face);
    expect(lettered.length).toBeGreaterThan(20);
    for (const t of lettered) if (t.kind === "text" && t.text.trim()) expect(svg).toContain(shapeData(drawnText(t).shape!).slice(0, 40));
    expect(svg).toContain(PRINT_COLORS.ink);
  });

  it("measures wider, spaced and lettered words as they're drawn, so nothing laid out by width is cut", () => {
    const base = advanceWidth("Surveyed on", 3);
    expect(advanceWidth("Surveyed on", 3, "sans", { wide: 1.5 })).toBeCloseTo(base * 1.5, 6);
    expect(advanceWidth("Surveyed on", 3, "sans", { track: 0.1 })).toBeCloseTo(base + 10 * 0.1 * 3, 6);
    // Every preset, every paper: no word of the title block runs off the page.
    for (const p of LETTERING_PRESETS)
      for (const paper of ["A4", "A3"] as const) {
        const s = letteredSheet(letteredDocument(p.styles, { paper }));
        for (const pg of s.pages) for (const i of pg.items) if (i.kind === "text") for (const [x, y] of textBox(i)) expect(x >= 0 && x <= pg.widthMm && y >= 0 && y <= pg.heightMm, `${p.id} ${paper} ${i.text}`).toBe(true);
      }
  });

  it("is checked when it's saved: no unknown setting, no size out of reach, no font data that isn't a letter", () => {
    expect(letteringSchema.safeParse({ base: { face: "simplex", scale: 9 } }).success).toBe(false);
    expect(letteringSchema.safeParse({ base: { font: "Arial" } }).success).toBe(false);
    expect(letteringSchema.safeParse({ roles: { owner: { scale: 1 } } }).success).toBe(false);
    const face = (glyphs: Record<string, [number, string]>) => ({ base: { face: "own:abcdef1" }, faces: [{ id: "own:abcdef1", name: "Mine", kind: "outline", cap: 700, glyphs }] });
    expect(letteringSchema.safeParse(face({ A: [600, "M0 0L300 700L600 0Z"] })).success).toBe(true);
    expect(letteringSchema.safeParse(face({ A: [600, "<script>"] })).success).toBe(false);
    expect(letteringSchema.safeParse(face({ A: [600, "M0 0L300"] })).success).toBe(false);
    // A profile carries how words look, never a piece of one plan.
    expect(letteringStylesSchema.safeParse({ items: {} }).success).toBe(false);
    for (const p of LETTERING_PRESETS) expect(letteringStylesSchema.safeParse(p.styles).success, p.id).toBe(true);
  });

  it("knows which pieces a plan still has", () => {
    const d = letteredDocument();
    expect(pieceThere(d, "adjoining:a9")).toBe(true);
    expect(pieceThere(d, "adjoining:gone")).toBe(false);
    expect(pieceThere(d, "sheet:title")).toBe(true);
    expect(pieceThere(d, "sheet:nothing")).toBe(false);
  });
});
