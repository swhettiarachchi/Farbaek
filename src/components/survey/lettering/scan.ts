/**
 * An old plan's picture in this browser, ready to have its letters measured (stage 371, ADR 0381): decoded, turned when it's on its side,
 * and kept as large as helps. The measuring itself is in core (lettering/learn.ts and fit.ts); here it only gets the pixels, a line at a
 * time, so the page never stops answering.
 */
import { inkDarkness, type Grey } from "@/core/survey/lettering/fit";
import { cutOf, measureLine, type FoundWords, type MeasuredLine, type Part } from "@/core/survey/lettering/learn";
import { pictureInPdf } from "@/core/survey/lettering/pdf-picture";
import { PHOTO_SIDE, decodePhoto } from "../photo";

/** The long side a picture is kept at to measure from: letters stay large enough to tell apart, and a phone's memory holds it. */
const MEASURE_SIDE = 2800;

export interface PlanPicture {
  name: string;
  canvas: HTMLCanvasElement;
}

const canvasOf = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("canvas");
  // See-through parts of a scan are paper, not black.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return [canvas, context];
};

export const NOT_A_PICTURE = "This file couldn't be opened as a picture. Use a photo of the plan, or a scan saved as JPEG, PNG or PDF.";
const PDF_WITHOUT = "This PDF holds no scanned picture to measure letters from. Save the page as a picture, or photograph the printed plan.";

/** The file as a picture to measure, or why it can't be one. */
export async function openPicture(file: Blob, name: string): Promise<{ picture: PlanPicture } | { error: string }> {
  try {
    let source: Blob = file;
    if (file.type === "application/pdf" || /\.pdf$/i.test(name)) {
      const inside = pictureInPdf(new Uint8Array(await file.arrayBuffer()));
      if (!inside) return { error: PDF_WITHOUT };
      source = new Blob([inside], { type: "image/jpeg" });
    }
    const photo = await decodePhoto(source);
    const k = Math.min(1, MEASURE_SIDE / Math.max(photo.width, photo.height));
    const [canvas, context] = canvasOf(photo.width * k, photo.height * k);
    context.imageSmoothingQuality = "high";
    context.drawImage(photo.image, 0, 0, canvas.width, canvas.height);
    photo.done();
    return { picture: { name, canvas } };
  } catch {
    return { error: NOT_A_PICTURE };
  }
}

/** The picture turned clockwise by a quarter, a half or three quarters. */
export function turned(p: PlanPicture, degrees: 90 | 180 | 270): PlanPicture {
  const { width: w, height: h } = p.canvas;
  const [canvas, context] = degrees === 180 ? canvasOf(w, h) : canvasOf(h, w);
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((degrees * Math.PI) / 180);
  context.drawImage(p.canvas, -w / 2, -h / 2);
  return { ...p, canvas };
}

/** The picture as it is sent to be read: the size the reader sees best, as a JPEG. */
export async function toSend(p: PlanPicture): Promise<File> {
  const k = Math.min(1, PHOTO_SIDE / Math.max(p.canvas.width, p.canvas.height));
  const [canvas, context] = canvasOf(p.canvas.width * k, p.canvas.height * k);
  context.imageSmoothingQuality = "high";
  context.drawImage(p.canvas, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", 0.88));
  return new File([blob], "old-plan.jpg", { type: "image/jpeg" });
}

function greyOf(context: CanvasRenderingContext2D, c: { x: number; y: number; w: number; h: number }): Grey {
  const px = context.getImageData(c.x, c.y, c.w, c.h).data;
  const data = new Uint8Array(c.w * c.h);
  for (let k = 0; k < data.length; k++) data[k] = Math.round(px[k * 4]! * 0.299 + px[k * 4 + 1]! * 0.587 + px[k * 4 + 2]! * 0.114);
  return { w: c.w, h: c.h, data };
}

/** How dark full ink is on the sheet: what lies within its border, or the picture's middle where no border was found. */
function darkness(context: CanvasRenderingContext2D, p: PlanPicture, frame: Part | null): number {
  const at = frame ?? { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
  const [x, y, w, h] = [at.x * p.canvas.width, at.y * p.canvas.height, at.w * p.canvas.width, at.h * p.canvas.height].map(Math.round) as [number, number, number, number];
  return inkDarkness(
    (function* () {
      for (let top = y; top < y + h; top += 64) yield greyOf(context, { x, y: top, w, h: Math.min(64, y + h - top) });
    })(),
  );
}

/** A line this near its letters needs no second line of its kind to be sure. */
const ENOUGH = 0.86;
const breathe = () => new Promise<void>((resolve) => window.setTimeout(resolve, 0));

/**
 * The found lines measured one after another, the first of each kind before the second of any, with the page drawn in between. A kind whose
 * first line was measured well isn't measured again. Stops where it is when told to, and gives null.
 */
export async function measureFound(p: PlanPicture, found: FoundWords, on: { step: (done: number, of: number) => void; stopped: () => boolean }): Promise<{ lines: MeasuredLine[]; dark: number } | null> {
  const context = p.canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return { lines: [], dark: 0 };
  const place = new Map<string, number>();
  const lines = found.lines
    .map((line) => {
      const n = place.get(line.role) ?? 0;
      place.set(line.role, n + 1);
      return { line, n };
    })
    .sort((a, b) => a.n - b.n);
  const out: MeasuredLine[] = [];
  const sure = new Set<string>();
  for (const [i, { line }] of lines.entries()) {
    on.step(i, lines.length);
    await breathe();
    if (on.stopped()) return null;
    if (sure.has(line.role)) continue;
    const c = cutOf(line.at, p.canvas.width, p.canvas.height);
    const m = measureLine(line, greyOf(context, c), c.within);
    if (m.fit && m.fit.match >= ENOUGH) sure.add(line.role);
    out.push(m);
  }
  on.step(lines.length, lines.length);
  return { lines: out, dark: darkness(context, p, found.frame) };
}
