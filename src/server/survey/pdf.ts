import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import PDFDocument from "pdfkit";
import { drawnText } from "@/core/survey/lettering/drawn";
import { shapePieces, type LetterShape } from "@/core/survey/lettering/face";
import { pageLabels } from "@/core/survey/sheet/print";
import { advanceWidth, PRINT_COLORS as COLORS, type SceneItem, type SceneText, type SheetPage } from "@/core/survey/sheet/scene";
import { SURVEY_ENGINE_VERSION } from "@/core/survey/version";

/**
 * Vector PDF of a composed sheet scene (ADR 0200). PDFKit (MIT) draws real
 * paths and text with embedded fonts, never a picture of the sheet. Every
 * millimetre in the scene becomes 72 / 25.4 points, so a drawing at 1:500
 * prints at 1:500 when printed at 100%. The file asks viewers not to scale
 * it when printing (PDF 1.6 PrintScaling None), which is a request viewers
 * may ignore: the sheet itself tells people to print at actual size.
 */

export const MM_TO_PT = 72 / 25.4;

let fonts: { sans: Buffer; mono: Buffer } | null = null;
function loadFonts(): { sans: Buffer; mono: Buffer } {
  // Geist and Geist Mono (SIL Open Font License, android/app/src/main/assets/fonts/OFL.txt), embedded as subsets.
  fonts ??= {
    sans: readFileSync(join(process.cwd(), "android/app/src/main/assets/fonts/geist.ttf")),
    mono: readFileSync(join(process.cwd(), "android/app/src/main/assets/fonts/geist-mono.ttf")),
  };
  return fonts;
}

/** The sheet's fonts as base64, for a file that carries them as text: the plan's SVG (stage 359). */
let fonts64: { sans: string; mono: string } | null = null;
export function sheetFontsBase64(): { sans: string; mono: string } {
  const f = loadFonts();
  fonts64 ??= { sans: f.sans.toString("base64"), mono: f.mono.toString("base64") };
  return fonts64;
}

export interface PdfMeta {
  title: string;
  subject: string;
  /** Fixed for a given export, so the same version always produces the same file. */
  createdAt: Date;
}

export function renderPdf(pages: readonly SheetPage[], meta: PdfMeta, options: { compress?: boolean; planPages?: boolean } = {}): Promise<Buffer> {
  const f = loadFonts();
  const first = pages[0];
  if (!first) return Promise.reject(new Error("Nothing to print."));
  const doc = new PDFDocument({
    size: [first.widthMm * MM_TO_PT, first.heightMm * MM_TO_PT],
    margin: 0,
    autoFirstPage: false,
    pdfVersion: "1.7",
    // Uncompressed only so tests can read the drawing operators back.
    compress: options.compress ?? true,
    // Makes PDFKit create the viewer preferences object (and close it itself when the file ends).
    displayTitle: true,
    info: { Title: meta.title, Subject: meta.subject, Creator: `Farbaek Survey Studio (${SURVEY_ENGINE_VERSION})`, Producer: "Farbaek Survey Studio", CreationDate: meta.createdAt, ModDate: meta.createdAt },
  });
  // Viewers that honour it print at 100%. PDFKit writes plain strings as PDF names: /PrintScaling /None.
  const prefs = (doc as unknown as { _root: { data: { ViewerPreferences?: { data: Record<string, unknown> } } } })._root.data.ViewerPreferences;
  if (prefs) prefs.data.PrintScaling = "None";
  doc.registerFont("sans", f.sans);
  doc.registerFont("mono", f.mono);

  for (const page of pages) {
    doc.addPage({ size: [page.widthMm * MM_TO_PT, page.heightMm * MM_TO_PT], margin: 0 });
    for (const item of page.items) draw(doc, item);
  }
  // The pages' names in a viewer (stage 352, ADR 0354): "Plan" or "Sheet 1", then "Schedule", for a plan's sheets only (a report's pages
  // aren't a plan and its schedule). A String object, unlike a plain string, is written as PDF text, not a name.
  if (options.planPages) {
    const kit = doc as unknown as { _root: { data: Record<string, unknown> }; ref: (data: unknown) => { end: () => void } };
    const labels = kit.ref({ Nums: pageLabels(pages).flatMap((r) => [r.start, { ...(r.numbered ? { S: "D" } : {}), P: Object(r.prefix) as unknown }]) });
    labels.end();
    kit._root.data.PageLabels = labels;
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}

/**
 * Words lettered in a face (stage 371, ADR 0379): the letters as real lines and curves, the same ones the screen shows, so no reader can
 * put another font in their place. Under them the words themselves, set to the same place and width and not painted, so the plan can
 * still be searched and its words copied.
 */
function drawShape(doc: PDFKit.PDFDocument, item: SceneText, shape: LetterShape): void {
  const k = MM_TO_PT;
  doc.save();
  if (shape.commands.length > 0) {
    // A word at a time, as the screen draws them: a viewer that draws as Chrome does would show one long thin shape too faintly to read.
    if (shape.pen === null) doc.fillColor(COLORS[item.color]);
    else doc.lineWidth(shape.pen * k).lineJoin("round").lineCap("round").strokeColor(COLORS[item.color]);
    for (const commands of shapePieces(shape)) doc.addContent(`${pathOps(commands, k)}\n${shape.pen === null ? "f" : "S"}`);
  }
  doc.restore();
  doc.save();
  doc.font("sans").fontSize(item.size * k);
  if (item.rotate) doc.rotate(item.rotate, { origin: [item.x * k, item.y * k] });
  const own = doc.widthOfString(item.text);
  const wide = (advanceWidth(item.text, item.size, item.font, item.look) * k) / (own || 1);
  const start = item.anchor === "middle" ? -own / 2 : item.anchor === "end" ? -own : 0;
  doc.transform(wide, 0, 0, 1, item.x * k * (1 - wide), 0);
  // Text mode 3: neither filled nor stroked.
  doc.addContent("3 Tr");
  doc.text(item.text, item.x * k + start, item.y * k, { baseline: "alphabetic", lineBreak: false, fill: true });
  doc.restore();
}

/**
 * Letters as one piece of PDF drawing, in points. Written here rather than through PDFKit's own path calls for two reasons. It keeps each
 * line and curve apart until the page is done, which a sheet of lettered tables is too much of; and it writes a curve with one control
 * point as another curve that only looks like it, so a font's round letters would print a little out of shape.
 */
export function pathOps(commands: LetterShape["commands"], k: number): string {
  const out: string[] = [];
  const n = (v: number) => {
    const r = Math.round(v * k * 1000) / 1000;
    return r === 0 ? "0" : String(r);
  };
  let [x, y] = [0, 0];
  for (const c of commands) {
    if (c[0] === "Z") out.push("h");
    else if (c[0] === "M" || c[0] === "L") {
      out.push(`${n(c[1])} ${n(c[2])} ${c[0] === "M" ? "m" : "l"}`);
      [x, y] = [c[1], c[2]];
    } else if (c[0] === "Q") {
      // The same curve with the two control points a PDF's curves have.
      const [cx, cy, ex, ey] = [c[1], c[2], c[3], c[4]];
      out.push(`${n(x + (2 / 3) * (cx - x))} ${n(y + (2 / 3) * (cy - y))} ${n(ex + (2 / 3) * (cx - ex))} ${n(ey + (2 / 3) * (cy - ey))} ${n(ex)} ${n(ey)} c`);
      [x, y] = [ex, ey];
    } else {
      out.push(`${n(c[1])} ${n(c[2])} ${n(c[3])} ${n(c[4])} ${n(c[5])} ${n(c[6])} c`);
      [x, y] = [c[5], c[6]];
    }
  }
  return out.join("\n");
}

function draw(doc: PDFKit.PDFDocument, item: SceneItem): void {
  const k = MM_TO_PT;
  if (item.kind === "path") {
    if (item.points.length < 2) return;
    doc.save();
    doc.lineWidth(item.width * k).lineJoin("round").lineCap("butt");
    // A pattern's first dash and gap, as every plan so far was printed. The screen and the SVG draw a match line's whole pattern (long
    // dash, gap, short dash, gap); printing that here changes an approved plan's PDF, so it waits for a new engine version (stage 359).
    if (item.dash && item.dash.length >= 2) doc.dash(item.dash[0]! * k, { space: item.dash[1]! * k });
    const [x0, y0] = item.points[0]!;
    doc.moveTo(x0 * k, y0 * k);
    for (const [x, y] of item.points.slice(1)) doc.lineTo(x * k, y * k);
    if (item.closed) doc.closePath();
    if (item.fill) doc.fillAndStroke(COLORS[item.fill], COLORS[item.color]);
    else doc.stroke(COLORS[item.color]);
    doc.restore();
    return;
  }
  if (item.kind === "circle") {
    doc.save();
    doc.lineWidth(item.width * k).circle(item.cx * k, item.cy * k, item.r * k);
    if (item.fill) doc.fillAndStroke(COLORS[item.fill], COLORS[item.color]);
    else doc.stroke(COLORS[item.color]);
    doc.restore();
    return;
  }
  if (!item.text) return;
  const { shape, fitted, under } = drawnText(item);
  if (under) {
    doc.save();
    const [[ax, ay], [bx, by]] = under.points;
    doc.lineWidth(under.width * k).lineCap("butt").moveTo(ax * k, ay * k).lineTo(bx * k, by * k).stroke(COLORS[item.color]);
    doc.restore();
  }
  if (shape) return drawShape(doc, item, shape);
  const size = item.size * k;
  doc.save();
  doc.font(item.font === "mono" ? "mono" : "sans").fontSize(size).fillColor(COLORS[item.color]);
  if (item.rotate) doc.rotate(item.rotate, { origin: [item.x * k, item.y * k] });
  // Slanted lettering: shear x by y about the baseline point, the same lean as the preview's skewX.
  if (item.slant) {
    const tan = Math.tan((item.slant * Math.PI) / 180);
    doc.transform(1, 0, -tan, 1, tan * item.y * k, 0);
  }
  const bold = item.weight === "bold";
  if (bold) doc.lineWidth(size * 0.045).strokeColor(COLORS[item.color]);
  // Wider or narrower letters, or farther apart (stage 371, ADR 0379): set from where the first one starts, as on the screen.
  if (fitted) {
    doc.transform(fitted.wide, 0, 0, 1, item.x * k * (1 - fitted.wide), 0);
    doc.text(item.text, (item.x + fitted.start / fitted.wide) * k, item.y * k, { baseline: "alphabetic", lineBreak: false, stroke: bold, fill: true, ...(fitted.spacing ? { characterSpacing: fitted.spacing * k } : {}) });
    doc.restore();
    return;
  }
  const width = doc.widthOfString(item.text);
  const x = item.anchor === "middle" ? item.x * k - width / 2 : item.anchor === "end" ? item.x * k - width : item.x * k;
  doc.text(item.text, x, item.y * k, { baseline: "alphabetic", lineBreak: false, stroke: bold, fill: true });
  doc.restore();
}
