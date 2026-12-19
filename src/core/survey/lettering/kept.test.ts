/** The lettering where it meets the rest of a plan (stage 371): the DXF, words typed where they're printed, and the paper's edge. */
import { describe, expect, it } from "vitest";
import { writeDxf } from "../export/dxf";
import { SAMPLE_POINTS } from "../fixtures";
import { computeLots } from "../lots";
import { withWords, wordsFor } from "../sheet/in-place";
import { textBox } from "./drawn";
import { letteredDocument, letteredSheet, ofRole } from "./fixture";
import type { Lettering } from "./style";

const dxf = (lettering?: Lettering) => {
  const document = letteredDocument(lettering);
  return writeDxf({ document, points: SAMPLE_POINTS, lots: computeLots(SAMPLE_POINTS, document.lots), crs: null, scale: 500, projectName: "Synthetic", status: "DRAFT" });
};
/** A DXF's entities, each as its pairs. */
const entities = (file: string) => {
  const lines = file.split("\r\n");
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([lines[i]!.trim(), lines[i + 1]!]);
  const out: [string, string][][] = [];
  for (const p of pairs) if (p[0] === "0") out.push([p]); else out.at(-1)?.push(p);
  return out;
};
const of = (e: [string, string][], code: string) => e.find(([c]) => c === code)?.[1];
const kind = (file: string, name: string) => entities(file).filter((e) => e[0]![1] === name);

describe("a lettered plan in a DXF", () => {
  const styles: Lettering = { base: { face: "simplex", slant: 17 }, roles: { lots: { face: "complex", wide: 0.9, scale: 1.5 }, adjoining: { case: "upper" } } };
  it("names AutoCAD's font of the same letters, with their width and lean", () => {
    const file = dxf(styles);
    expect(kind(file, "STYLE").map((e) => [of(e, "2"), of(e, "3")])).toEqual(expect.arrayContaining([["FB_SIMPLEX", "romans.shx"], ["FB_COMPLEX", "romanc.shx"]]));
    const lot = kind(file, "TEXT").find((e) => of(e, "8") === "LOT_TEXT" && of(e, "1")?.startsWith("Lot "))!;
    const plain = kind(dxf(), "TEXT").find((e) => of(e, "8") === "LOT_TEXT" && of(e, "1")?.startsWith("Lot "))!;
    expect(of(lot, "7")).toBe("FB_COMPLEX");
    expect(Number(of(lot, "41"))).toBeCloseTo(0.9);
    expect(Number(of(lot, "51"))).toBeCloseTo(17);
    expect(Number(of(lot, "40"))).toBeCloseTo(Number(of(plain, "40")) * 1.5, 2);
    // Every font a word names is in the file's list: a reader refuses one that isn't.
    const named = new Set(kind(file, "STYLE").map((e) => of(e, "2")));
    for (const t of entities(file)) if (of(t, "7")) expect(named.has(of(t, "7"))).toBe(true);
  });
  it("moves no line and changes no figure, and leaves a plan nobody lettered as it was", () => {
    const lines = (l?: Lettering) => entities(dxf(l)).filter((e) => !["TEXT", "STYLE", "TABLE", "ENDTAB"].includes(e[0]![1]));
    expect(lines(styles)).toEqual(lines());
    const said = (l?: Lettering, layer = "DIMENSIONS") => kind(dxf(l), "TEXT").filter((e) => of(e, "8") === layer).map((e) => of(e, "1"));
    expect(said(styles)).toEqual(said());
    expect(said(styles, "ADJOINING")).toEqual(said(undefined, "ADJOINING").map((t) => t!.toUpperCase()));
    expect(kind(dxf(), "STYLE")).toHaveLength(1);
  });
  it("leaves off what the sheet leaves off", () => {
    const d = letteredDocument();
    const key = `adjoining:${d.adjoining[0]!.id}`;
    const n = (l?: Lettering) => kind(dxf(l), "TEXT").filter((e) => of(e, "8") === "ADJOINING").length;
    expect(n({ items: { [key]: { hidden: true } } })).toBe(n() - 1);
  });
});

describe("words added by hand", () => {
  const doc = letteredDocument({ words: [{ id: "w001", x: 0.5, y: 0.25, text: "Not to be used" }, { id: "w002", x: 0.5, y: 0.5, text: "Other words" }] });
  it("are typed where they stand, keep their lines, and change nothing else", () => {
    expect(wordsFor(doc, "own:w001")).toMatchObject({ value: "Not to be used", lines: true });
    const r = withWords(doc, "own:w001", "  Not to be used \n for construction\n");
    expect("document" in r && r.document.lettering!.words!.map((w) => w.text)).toEqual(["Not to be used\nfor construction", "Other words"]);
    expect("document" in r && { ...r.document, lettering: null }).toEqual({ ...doc, lettering: null });
    expect(doc.lettering!.words![0]!.text).toBe("Not to be used");
  });
  it("can't be left empty or made too long, and aren't found once they're gone", () => {
    expect(withWords(doc, "own:w001", " ")).toHaveProperty("problem");
    expect(withWords(doc, "own:w001", "x".repeat(401))).toHaveProperty("problem");
    expect(wordsFor(doc, "own:gone")).toBeNull();
  });
});

describe("large letters at the paper's edge", () => {
  it("keeps where a road leads inside the sheet's frame however large it's lettered", () => {
    for (const scale of [1, 1.8, 3])
      for (const paper of ["A4", "A3"] as const) {
        const sheet = letteredSheet(letteredDocument({ roles: { roads: { scale } } }, { paper }));
        const page = sheet.pages[0]!;
        const texts = ofRole(sheet, "roads");
        expect(texts.length).toBeGreaterThan(1);
        for (const t of texts) for (const [x, y] of textBox(t)) expect(x >= 0 && x <= page.widthMm && y >= 0 && y <= page.heightMm, `${scale} ${paper} ${t.text}`).toBe(true);
      }
  });
});
