/** A copy of a plan that isn't finished (stage 369, ADR 0378): the mark is on every page, under the plan, and changes nothing of it. */
import { describe, expect, it } from "vitest";
import { SAMPLE_POINTS, sampleDocument } from "../fixtures";
import { buildPlan } from "../view";
import { NOT_FINISHED, copyLine, copyPrints, markedCopy } from "./marked-copy";
import { textWidth, type SceneText, type SheetPage } from "./scene";
import { setOrientation, setPaper } from "./print-ready";

const sheet = (paper: "A4" | "A3" | "A2" | "A1", orientation: "portrait" | "landscape", layout?: "classic" | "panel") => {
  const d = sampleDocument();
  setPaper(d, paper);
  setOrientation(d, orientation);
  if (layout) d.settings.template = layout;
  return buildPlan({ points: SAMPLE_POINTS, document: d, crsId: "EPSG:5235", crsConfirmation: "Sample", surveyor: null, approval: null, version: 1 }).sheet.pages;
};

/** The four corners of a word turned about its own point, in page millimetres. */
function corners(t: SceneText): [number, number][] {
  const w = textWidth(t.text, t.size);
  const a = (t.rotate * Math.PI) / 180;
  return [[-w / 2, 0], [w / 2, 0], [w / 2, -t.size * 0.72], [-w / 2, -t.size * 0.72]].map(([x, y]) => [t.x + x! * Math.cos(a) - y! * Math.sin(a), t.y + x! * Math.sin(a) + y! * Math.cos(a)]);
}

describe("a marked copy", () => {
  it("has the mark on every page, before everything the page draws, and leaves the plan's own items as they were", () => {
    const pages = sheet("A4", "portrait");
    expect(pages.length).toBeGreaterThan(1);
    const before = structuredClone(pages);
    const copy = markedCopy(pages, 2);
    expect(pages).toEqual(before);
    expect(copy).toHaveLength(pages.length);
    copy.forEach((p, i) => {
      expect(p.items[0]).toMatchObject({ kind: "text", text: NOT_FINISHED, color: "wash", anchor: "middle" });
      expect(p.items[1]).toMatchObject({ kind: "text", text: copyLine(2), color: "red" });
      expect(p.items.slice(2)).toEqual(pages[i]!.items);
      expect([p.widthMm, p.heightMm, p.role]).toEqual([pages[i]!.widthMm, pages[i]!.heightMm, pages[i]!.role]);
    });
  });

  it("keeps the mark and its line on the paper, at every size and either way up", () => {
    for (const paper of ["A4", "A3", "A2", "A1"] as const) {
      for (const way of ["portrait", "landscape"] as const) {
        const [p] = markedCopy(sheet(paper, way), 12) as [SheetPage];
        for (const t of p.items.slice(0, 2) as SceneText[]) {
          for (const [x, y] of corners(t)) {
            // Four millimetres is what an office printer leaves at the edge.
            expect(x, `${paper} ${way}`).toBeGreaterThan(4);
            expect(x, `${paper} ${way}`).toBeLessThan(p.widthMm - 4);
            expect(y, `${paper} ${way}`).toBeGreaterThan(3.5);
            expect(y, `${paper} ${way}`).toBeLessThan(p.heightMm - 4);
          }
        }
        // The big words run up the page, across its middle.
        const big = p.items[0] as SceneText;
        expect(textWidth(big.text, big.size)).toBeGreaterThan(Math.hypot(p.widthMm, p.heightMm) * 0.6);
        expect(big.rotate).toBeLessThan(0);
      }
    }
  });

  it("puts the line above the sheet's frame, in either layout, so it covers nothing of the plan", () => {
    for (const layout of ["classic", "panel"] as const) {
      const pages = sheet("A4", "portrait", layout);
      const [p] = markedCopy(pages, 1) as [SheetPage];
      const line = p.items[1] as SceneText;
      const tops = pages[0]!.items.flatMap((i) => (i.kind === "path" ? i.points.map(([, y]) => y) : i.kind === "text" && i.text && i.rotate === 0 ? [i.y - i.size * 0.75] : []));
      expect(line.y, layout).toBeLessThan(Math.min(...tops));
    }
  });

  it("says how many checks are open and that it isn't to be signed, and never calls the plan approved, verified or ready", () => {
    expect(copyLine(1)).toBe("NOT FINISHED: 1 check is still open in Farbaek. For checking only. Do not sign it or give it out as the plan.");
    expect(copyLine(3)).toContain("3 checks are still open");
    expect(`${NOT_FINISHED} ${copyLine(2)}`).not.toMatch(/approved|verified|certified|ready|final/i);
  });

  it("can't be made of a sheet with nothing on it", () => {
    expect(copyPrints([{ code: "NO_POINTS" }])).toBe(false);
    expect(copyPrints([{ code: "LOT_DOUBTED" }, { code: "BOUNDARY_NOT_SET" }])).toBe(true);
    expect(copyPrints([])).toBe(true);
  });
});

describe("what marks a print and approval", () => {
  it("never lets a plan be approved that can't be printed without the mark", () => {
    const d = sampleDocument();
    d.sheet.landName = "සාම්පල වත්ත";
    const v = buildPlan({ points: SAMPLE_POINTS, document: d, crsId: "EPSG:5235", crsConfirmation: "Sample", surveyor: null, approval: null, version: 1 });
    expect(v.blocksExport.map((f) => f.code)).toContain("TEXT_SCRIPT_NOT_SUPPORTED");
    const held = new Set(v.blocksApproval.map((f) => f.code));
    for (const f of v.blocksExport) expect(held.has(f.code), f.code).toBe(true);
    // Every reader of the checks sees the same: the card's words, the assistant and the approve form.
    for (const f of v.findings) if (f.blocks.includes("export")) expect(f.blocks, f.code).toContain("approval");
  });
});
