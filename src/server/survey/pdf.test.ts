/**
 * Reads the PDF Farbaek writes back as bytes: page size, print scaling,
 * embedded fonts, page count, and the drawing's true scale measured from the
 * PDF's own path operators. Data is SYNTHETIC (src/core/survey/fixtures.ts).
 */
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { crsById } from "@/core/survey/crs";
import { SAMPLE_POINTS, sampleDocument } from "@/core/survey/fixtures";
import { computeLots } from "@/core/survey/lots";
import { composeSheet } from "@/core/survey/sheet/compose";
import { toPage } from "@/core/survey/sheet/scene";
import { SRI_LANKA_CADASTRAL_V1 } from "@/core/survey/sheet/template";
import { MM_TO_PT, renderPdf } from "./pdf";

const doc = sampleDocument();
const lots = computeLots(SAMPLE_POINTS, doc.lots);
const parcel = lots.lots[0]!.parcel!;
const sheet = composeSheet({ template: SRI_LANKA_CADASTRAL_V1, document: doc, points: SAMPLE_POINTS, lots, crs: crsById("EPSG:5235"), crsConfirmation: "Confirmed by Test Person on 2026-11-15", surveyor: null, approval: null });
const meta = { title: "Sample plan", subject: "Synthetic test", createdAt: new Date("2026-11-15T00:00:00Z") };

/** PDFKit writes numbers rounded to six decimals, without trailing zeros. */
const n = (v: number) => String(Math.round(v * 1e6) / 1e6);

describe("the plan PDF", () => {
  it("is a PDF 1.7 on A4 portrait (the classic layout) that asks not to be scaled, with embedded fonts, slanted lettering and an overleaf", async () => {
    const pdf = (await renderPdf(sheet.pages, meta, { compress: false })).toString("latin1");
    expect(pdf.startsWith("%PDF-1.7")).toBe(true);
    expect(pdf).toContain("/PrintScaling /None");
    expect(pdf).toContain(`/MediaBox [0 0 ${n(210 * MM_TO_PT)} ${n(297 * MM_TO_PT)}]`);
    // Slanted lettering: a shear of tan 15° in the text transforms.
    expect(pdf).toContain(`1 0 ${n(-Math.tan((15 * Math.PI) / 180))} 1`);
    expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(2);
    expect(pdf.match(/\/FontFile2/g)!.length).toBeGreaterThanOrEqual(2);
    expect(pdf).not.toContain("/BaseFont /Helvetica");
  }, 30_000);

  it("names a plan's pages for a viewer: the plan, then the schedule (stage 352)", async () => {
    const pdf = (await renderPdf(sheet.pages, meta, { compress: false, planPages: true })).toString("latin1");
    expect(pdf).toMatch(new RegExp("/PageLabels [0-9]+ 0 R"));
    expect(pdf).toContain("/P (Plan)");
    expect(pdf).toContain("/P (Schedule)");
  }, 30_000);

  it("never calls the pages of anything else, such as the checks report, a plan and its schedule", async () => {
    const pdf = (await renderPdf(sheet.pages, meta, { compress: false })).toString("latin1");
    expect(pdf).not.toContain("/PageLabels");
    expect(pdf).not.toContain("/P (Plan)");
  }, 30_000);

  it("draws the boundary at exactly the plan's scale", async () => {
    const pdf = (await renderPdf(sheet.pages, meta, { compress: false })).toString("latin1");
    const v = sheet.viewport!;
    const [x0, y0] = toPage(v, parcel.vertices[0]!.e, parcel.vertices[0]!.n);
    const [x1, y1] = toPage(v, parcel.vertices[1]!.e, parcel.vertices[1]!.n);
    // The boundary path's first two operators, as PDFKit writes them in its top-down user space.
    const move = `${n(x0 * MM_TO_PT)} ${n(y0 * MM_TO_PT)} m`;
    const line = `${n(x1 * MM_TO_PT)} ${n(y1 * MM_TO_PT)} l`;
    const at = pdf.indexOf(`${move}\n${line}`);
    expect(at).toBeGreaterThan(0);
    const lengthPt = Math.hypot((x1 - x0) * MM_TO_PT, (y1 - y0) * MM_TO_PT);
    const expectedPt = ((parcel.legs[0]!.distance * 1000) / v.scale) * MM_TO_PT;
    expect(lengthPt).toBeCloseTo(expectedPt, 6);
    // And 10 m on the ground is 10 × 1000 / scale mm of paper, in points.
    expect(((10 * 1000) / v.scale) * MM_TO_PT).toBeCloseTo((10_000 / v.scale) * (72 / 25.4), 9);
  }, 30_000);

  it("prints a dash pattern's first dash and gap, as every approved plan was printed (the whole pattern waits for a new engine version)", async () => {
    const line = (dash: number[]) => ({ kind: "path" as const, points: [[10, 10], [100, 10]] as [number, number][], closed: false, width: 0.25, color: "ink" as const, dash, layer: "SHEET" as const });
    const pdf = (await renderPdf([{ widthMm: 210, heightMm: 297, role: "front", items: [line([4, 1.2, 0.8, 1.2]), line([2, 1])] }], meta, { compress: false })).toString("latin1");
    expect(pdf).toContain(`[${n(4 * MM_TO_PT)} ${n(1.2 * MM_TO_PT)}] 0 d`);
    expect(pdf).toContain(`[${n(2 * MM_TO_PT)} ${n(1 * MM_TO_PT)}] 0 d`);
    expect(pdf).not.toContain(`${n(0.8 * MM_TO_PT)} ${n(1.2 * MM_TO_PT)}] 0 d`);
  }, 30_000);

  it("is the same size for the same version", async () => {
    const a = await renderPdf(sheet.pages, meta);
    const b = await renderPdf(sheet.pages, meta);
    expect(a.length).toBe(b.length);
  }, 30_000);

  it("prints a title piece where it was dragged on the sheet, by exactly its offset, and nothing else moved (stage 351)", async () => {
    // Each text as the PDF places it: its position, then its glyphs.
    const runs = (pdf: string) => [...pdf.matchAll(/(-?[\d.]+) (-?[\d.]+) Tm\n\/F\d+ [\d.]+ Tf\n(\[[^\n]*\] TJ)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]), glyphs: m[3] }));
    const statement = sheet.pages[0]!.items.find((i) => i.kind === "text" && i.offsetKey === "sheet:statement");
    expect(statement?.kind === "text" && statement.text).toBe("The boundaries were surveyed as pointed out by the land owner");
    const moved = structuredClone(doc);
    moved.labelOffsets["sheet:statement"] = { dx: 5, dy: 0 };
    const movedSheet = composeSheet({ template: SRI_LANKA_CADASTRAL_V1, document: moved, points: SAMPLE_POINTS, lots, crs: crsById("EPSG:5235"), crsConfirmation: "Confirmed by Test Person on 2026-11-15", surveyor: null, approval: null });
    const before = runs((await renderPdf(sheet.pages, meta, { compress: false })).toString("latin1"));
    const after = runs((await renderPdf(movedSheet.pages, meta, { compress: false })).toString("latin1"));
    expect(after).toHaveLength(before.length);
    const changed = before.flatMap((b, i) => (b.x !== after[i]!.x || b.y !== after[i]!.y || b.glyphs !== after[i]!.glyphs ? [i] : []));
    expect(changed.length).toBeGreaterThan(0);
    for (const i of changed) {
      // The statement's words, 5 mm to the right on the paper, the same words at the same height.
      expect(before[i]!.x).toBeCloseTo((statement!.kind === "text" ? statement!.x : 0) * MM_TO_PT, 3);
      expect(after[i]!.x - before[i]!.x).toBeCloseTo(5 * MM_TO_PT, 5);
      expect(after[i]!.y).toBe(before[i]!.y);
      expect(after[i]!.glyphs).toBe(before[i]!.glyphs);
    }
  }, 30_000);
});
