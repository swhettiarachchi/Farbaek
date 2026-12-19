import { describe, expect, it } from "vitest";
import { canonicalize } from "../../trust/canonical-json";
import { surveyDocumentSchema } from "../document";
import { ofRole, letteredDocument, letteredSheet } from "./fixture";
import { LEARN_ROLES, cutOf, foundWords, learnStyle, learnedOnto, measureLine, mmPerPixel, type LetteringRead } from "./learn";
import { LETTER_ROLES, letteringStylesSchema, omit, type Lettering } from "./style";
import { pictureInPdf } from "./pdf-picture";
import { inkDarkness } from "./fit";
import { presetById } from "./presets";
import { cut, shoot } from "./raster.fixture";
import { sampleFound } from "./sample-scan";
import { styleOf } from "./dress";
import { CAP } from "./look";

const PX = 6;
/** A made-up old plan's picture, and what a read of it would say. */
function oldPlan(lettering: Lettering, px = PX) {
  const page = letteredSheet(letteredDocument(lettering)).pages[0]!;
  return { page, grey: shoot(page, { px, shade: 0.15 }), found: sampleFound(page) };
}
const CAD = presetById("preset:cad")!.styles;
const plan = surveyDocumentSchema.parse(letteredDocument());
const compose = (d: typeof plan) => letteredSheet(d).pages.flatMap((p) => p.items);

const { page, grey, found } = oldPlan(CAD);
const lines = found.lines.filter((l, i, all) => all.findIndex((x) => x.role === l.role) === i).map((l) => {
  const c = cutOf(l.at, grey.w, grey.h);
  return measureLine(l, cut(grey, c.x, c.y, c.w, c.h), c.within);
});
const learned = learnStyle(lines, mmPerPixel(found.frame, grey.w, grey.h, "A4"), inkDarkness([grey]));

describe("what a read of an old plan may say", () => {
  const line = (over: Partial<LetteringRead["lines"][number]> = {}): LetteringRead["lines"][number] => ({ kind: "title", words: "of an allotment of land", x: 100, y: 100, w: 300, h: 10, underlined: false, ...over });
  const read = (over: Partial<LetteringRead> = {}): LetteringRead => ({ turn: "none", frame: { x: 50, y: 40, w: 900, h: 920 }, lines: [line()], ...over });

  it("keeps places inside the picture, words with letters in them, and at most three lines of a kind", () => {
    const f = foundWords(read({ lines: [line(), line({ x: 990, w: 300 }), line({ w: 0 }), line({ words: " - " }), line({ h: 400 }), line({ words: "B" }), line({ words: "x".repeat(200) }), line(), line(), line({ kind: "region", words: "  SAMPLE   DISTRICT " })] }));
    expect(f.lines.map((l) => [l.role, l.words])).toEqual([["title", "of an allotment of land"], ["title", "of an allotment of land"], ["title", "of an allotment of land"], ["region", "SAMPLE DISTRICT"]]);
    expect(f.lines[1]!.at.x + f.lines[1]!.at.w).toBeLessThanOrEqual(1);
  });

  it("turns a picture on its side before anything is measured in it", () => {
    expect(foundWords(read({ turn: "left" }))).toEqual({ turn: 270, frame: null, lines: [] });
  });

  it("measures no heights where the border line isn't in the picture, or is only a part of the sheet", () => {
    expect(foundWords(read({ frame: { x: 0, y: 0, w: 0, h: 0 } })).frame).toBeNull();
    expect(foundWords(read({ frame: { x: 10, y: 10, w: 200, h: 300 } })).frame).toBeNull();
    expect(mmPerPixel(null, 1000, 1400, "A4")).toBeNull();
    const bare = learnStyle(lines, null);
    expect(bare.kinds.every((k) => k.heightMm === null && k.penMm === null && k.style.face !== undefined)).toBe(true);
    expect(learnedOnto(plan, bare, new Set(["title"]), { id: "old-plan", name: "x" }, compose).document.lettering!.roles!.title!.scale).toBeUndefined();
  });

  it("can be asked for every kind a plan letters but the tables overleaf", () => {
    expect([...LEARN_ROLES, "schedule"].sort()).toEqual(LETTER_ROLES.map((r) => r.id).sort());
  });
});

describe("learning a style from an old plan's picture", () => {
  it("finds the faces, the lean and the heights the old plan has", () => {
    const by = new Map(learned.kinds.map((k) => [k.role, k]));
    for (const role of ["region", "title", "heading"] as const) expect(by.get(role)?.face, role).toBe("complex");
    for (const role of ["bounded", "extent", "dates", "statement"] as const) expect(by.get(role)?.face, role).toBe("simplex");
    for (const k of learned.kinds) if (k.nearness === "close") expect(Math.abs(k.slant - 17), k.role).toBeLessThanOrEqual(4);
    for (const role of ["region", "title", "bounded", "dates"] as const) {
      const printed = ofRole({ pages: [page] } as never, role).sort((a, b) => b.text.length - a.text.length)[0]!.size * CAP;
      // The sheet's margin and an old plan's aren't the same: heights are about right, which is how they're said.
      expect(Math.abs(by.get(role)!.heightMm! - printed), role).toBeLessThan(printed * 0.14);
    }
    expect(learned.base).toMatchObject({ face: "simplex" });
    expect(learned.kinds.length).toBeGreaterThanOrEqual(9);
  });

  it("finds the old plan's pen", () => {
    const pens = learned.kinds.flatMap((k) => (k.penMm === null ? [] : [k.penMm]));
    expect(pens.length).toBeGreaterThanOrEqual(6);
    for (const p of pens) expect(Math.abs(p - (CAD.base?.pen ?? 0.25))).toBeLessThanOrEqual(0.1);
  });

  it("letters another plan the same way, and changes nothing on it but how its words look", () => {
    const roles = new Set(learned.kinds.map((k) => k.role));
    const r = learnedOnto(plan, learned, roles, { id: "old-plan", name: "From an old plan" }, compose);
    const without = (d: typeof plan) => canonicalize(omit(d, "lettering", "labelOffsets"));
    expect(without(r.document)).toBe(without(plan));
    const sheet = letteredSheet(r.document);
    for (const role of ["region", "bounded", "dates"] as const) {
      const size = Math.max(...ofRole(sheet, role).map((t) => t.size)) * CAP;
      expect(Math.abs(size - learned.kinds.find((k) => k.role === role)!.heightMm!), role).toBeLessThan(0.12);
    }
    // A kind the old plan didn't show is lettered as most of it is.
    expect(styleOf(r.document.lettering, "notes").face).toBe(learned.base.face);
    expect(letteringStylesSchema.safeParse(r.styles).success).toBe(true);
    expect(surveyDocumentSchema.safeParse(r.document).success).toBe(true);
    expect(JSON.stringify(r.styles)).not.toContain("District");
  });

  it("takes only the kinds that are ticked", () => {
    const r = learnedOnto(plan, learned, new Set(["title"]), { id: "old-plan", name: "x" }, compose);
    expect(Object.keys(r.document.lettering!.roles!)).toEqual(["title"]);
  });

  it("names the kinds it couldn't measure, and makes nothing up for them", () => {
    const blank = { ...found.lines[0]!, role: "notes" as const, fit: null };
    const r = learnStyle([...lines.filter((l) => l.role !== "notes"), blank], 0.2);
    expect(r.unread).toContain("notes");
    expect(r.kinds.some((k) => k.role === "notes")).toBe(false);
  });

  it("finds the sample old plan's own lettering, not a ready-made one", () => {
    const s = oldPlan({ base: { face: "duplex", slant: 12, wide: 0.9, pen: 0.2 }, roles: { title: { face: "triplex", slant: 0, wide: 1, scale: 1.1 } } });
    const two = s.found.lines.filter((l) => l.role === "title" || l.role === "bounded").map((l) => {
      const c = cutOf(l.at, s.grey.w, s.grey.h);
      return measureLine(l, cut(s.grey, c.x, c.y, c.w, c.h), c.within);
    });
    const r = learnStyle(two, mmPerPixel(s.found.frame, s.grey.w, s.grey.h, "A4"));
    expect(r.kinds.map((k) => [k.role, k.face])).toEqual([["title", "triplex"], ["bounded", "duplex"]]);
    expect(r.kinds[0]!.slant).toBe(0);
    expect(Math.abs(r.kinds[1]!.slant - 12)).toBeLessThanOrEqual(3);
  }, 60_000);
});

describe("the picture inside a scanned PDF", () => {
  const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const jpeg = (size: number) => `\xff\xd8\xff${"j".repeat(size)}`;
  it("takes out the first page's photograph, past a small logo", () => {
    const pdf = bytes(`%PDF-1.4\n1 0 obj<</Length 9>>stream\n${jpeg(300)}\nendstream\n2 0 obj<<>>stream\r\n${jpeg(40_000)}a\r\nendstream 3 0 obj<<>>stream\n${jpeg(41_000)}b\nendstream`);
    const p = pictureInPdf(pdf)!;
    expect([p[0], p[1], p[2], p.length]).toEqual([0xff, 0xd8, 0xff, 40_006]);
  });
  it("gives nothing for a drawn or broken PDF, or another file", () => {
    for (const s of ["%PDF-1.4\n1 0 obj<<>>stream\nBT (x) Tj ET\nendstream", `%PDF-1.4 stream\n${jpeg(50_000)}`, jpeg(50_000), ""]) expect(pictureInPdf(bytes(s))).toBeNull();
  });
});
