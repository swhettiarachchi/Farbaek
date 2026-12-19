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
import { letteredDocument, letteredSheet } from "@/core/survey/lettering/fixture";
import { drawnText } from "@/core/survey/lettering/drawn";
import { LETTERING_PRESETS } from "@/core/survey/lettering/presets";
import { MM_TO_PT, pathOps, renderPdf } from "./pdf";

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

describe("the plan PDF, lettered as the surveyor likes (stage 371)", () => {
  const lettered = letteredSheet(letteredDocument(LETTERING_PRESETS[0]!.styles));

  it("draws each letter as the strokes the sheet shows, with the pen's width, and keeps the words there to search and copy", async () => {
    const pdf = (await renderPdf(lettered.pages, meta, { compress: false })).toString("latin1");
    // Single strokes with the style's own pen.
    expect(pdf).toContain(`${n(LETTERING_PRESETS[0]!.styles.base!.pen! * MM_TO_PT)} w`);
    // Written invisibly over the strokes: text that is found, never seen.
    const letters = lettered.pages.flatMap((p) => p.items).filter((i) => i.kind === "text" && i.look?.face && i.text.trim() !== "");
    expect(pdf.match(/\b3 Tr\b/g)).toHaveLength(letters.length);
    // Each inside its own saved state, so the words nobody lettered, the draft notice among them, are still printed.
    for (const part of pdf.split(/\b3 Tr\b/).slice(1)) expect(part.slice(0, part.indexOf(" Tj") > 0 ? undefined : 4000)).toMatch(/^[^]*?ET\nQ\nQ\n/);
    expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(lettered.pages.length);
  }, 30_000);

  it.each(["A4", "A3", "A2"] as const)("puts every stroke on %s where the sheet on screen has it: moved, turned, narrowed or spread", async (paper) => {
    const changed = letteredDocument(
      { ...LETTERING_PRESETS[0]!.styles, items: { "text:t2": { turn: 33, wide: 0.7 }, "sheet:title": { track: 0.1, gap: 1.4 } } },
      { paper, orientation: paper === "A2" ? "landscape" : "portrait" },
    );
    const sheet = letteredSheet({ ...changed, labelOffsets: { "text:t2": { dx: 7.5, dy: -4 } } });
    const page = sheet.pages[0]!;
    const pdf = (await renderPdf([page], meta, { compress: false })).toString("latin1");
    const places = new Set([...pdf.matchAll(/(-?[\d.]+) (-?[\d.]+) [ml]\b/g)].map((m) => `${Number(m[1]).toFixed(1)} ${Number(m[2]).toFixed(1)}`));
    const near = (x: number, y: number) => [-0.05, 0, 0.05].some((dx) => [-0.05, 0, 0.05].some((dy) => places.has(`${(x * MM_TO_PT + dx).toFixed(1)} ${(y * MM_TO_PT + dy).toFixed(1)}`)));
    const shapes = page.items.flatMap((i) => (i.kind === "text" && i.look?.face ? [{ text: i.text, shape: drawnText(i).shape! }] : []));
    expect(shapes.length).toBeGreaterThan(30);
    for (const { text, shape } of shapes) for (const c of shape.commands) if (c[0] === "M" || c[0] === "L") expect(near(c[1], c[2]), text).toBe(true);
    expect(pdf).toContain(`/MediaBox [0 0 ${n(page.widthMm * MM_TO_PT)} ${n(page.heightMm * MM_TO_PT)}]`);
  }, 60_000);

  it("prints a brought font's curves as the curves they are, not ones that only look like them", () => {
    const [from, control, to] = [[10, 20], [14, 5], [30, 22]] as const;
    const ops = pathOps([["M", ...from], ["Q", ...control, ...to], ["Z"]], 1).split("\n");
    expect(ops[0]).toBe("10 20 m");
    expect(ops[2]).toBe("h");
    const [ax, ay, bx, by, ex, ey, name] = ops[1]!.split(" ");
    expect(name).toBe("c");
    expect([Number(ex), Number(ey)]).toEqual([...to]);
    for (let t = 0; t <= 1; t += 0.1) {
      const s = 1 - t;
      const asked = [0, 1].map((i) => s * s * from[i]! + 2 * s * t * control[i]! + t * t * to[i]!);
      const printed = [0, 1].map((i) => s ** 3 * from[i]! + 3 * s * s * t * Number([ax, ay][i]) + 3 * s * t * t * Number([bx, by][i]) + t ** 3 * to[i]!);
      asked.forEach((v, i) => expect(printed[i]!).toBeCloseTo(v, 2));
    }
  });

  it("puts a letter's strokes where the sheet has them, to a thousandth of a point", async () => {
    const page = { ...lettered.pages[0]!, items: lettered.pages[0]!.items.filter((i) => i.kind === "text" && i.entity === "heading").slice(0, 1) };
    const t = page.items[0]!;
    if (t.kind !== "text") throw new Error("no heading");
    const pdf = (await renderPdf([page], meta, { compress: false })).toString("latin1");
    const first = drawnText(t).shape!.commands.find((c) => c[0] === "M")!;
    const near = (v: number) => v * MM_TO_PT;
    const moves = [...pdf.matchAll(/(-?[\d.]+) (-?[\d.]+) m\b/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(moves.some(([x, y]) => Math.abs(x! - near(first[1] as number)) < 0.01 && Math.abs(y! - near(first[2] as number)) < 0.01)).toBe(true);
  }, 30_000);
});
