/**
 * How a text of the sheet is put on the screen, in the PDF and in the SVG (stage 371, ADR 0379): the one answer all three draw, so what
 * is printed is what was seen. Either a shape (a face's letters, as lines and curves), or the sheet's own font with its letters wider
 * or farther apart.
 */
import { advanceWidth, fontStart, underline, type SceneText } from "../sheet/scene";
import { letterShape, type LetterShape } from "./face";

export interface DrawnText {
  /** The letters as a shape on the page, in mm, or null for the sheet's own font. */
  shape: LetterShape | null;
  /** In the sheet's font with a width or spacing: how far its first letter starts from the text's point, its width factor, and the space added between letters before it's widened, mm. */
  fitted: { start: number; wide: number; spacing: number } | null;
  under: ReturnType<typeof underline>;
}

const PLAIN: DrawnText = { shape: null, fitted: null, under: null };

export function drawnText(t: SceneText): DrawnText {
  const { look } = t;
  if (!look) return PLAIN;
  const shape = letterShape(t);
  const wide = look.wide ?? 1;
  const fitted = !shape && (wide !== 1 || look.track) ? { start: fontStart(t), wide, spacing: ((look.track ?? 0) * t.size) / wide } : null;
  return { shape, fitted, under: underline(t) };
}

/** A piece's box on the page, turned as its words are: its middle, its size along and across them, and their angle. */
export interface PieceFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
}

/** The box round some texts drawn at one angle (a lot's number with its raised part, a title's lines), or null for none. */
export function pieceFrame(texts: readonly SceneText[], pad = 0.6): PieceFrame | null {
  const first = texts.find((t) => t.text.trim() !== "");
  if (!first) return null;
  const rad = (first.rotate * Math.PI) / 180;
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
  const pts = texts.filter((t) => t.text.trim() !== "").flatMap((t) => textBox(t, pad).map(([x, y]) => [x * cos + y * sin, -x * sin + y * cos] as const));
  const [us, vs] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
  const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  const [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2];
  return { x: u * cos - v * sin, y: u * sin + v * cos, w: u1 - u0, h: v1 - v0, angle: first.rotate };
}

/** Which of a piece's texts a place on the sheet is on: the nearest when it's between them. A tap on a frame round them all is a tap on one. */
export function textAt(texts: readonly SceneText[], x: number, y: number): SceneText | null {
  let best: { t: SceneText; off: number } | null = null;
  for (const t of texts) {
    if (t.text.trim() === "") continue;
    const rad = (t.rotate * Math.PI) / 180;
    const along = (px: number, py: number) => [px * Math.cos(rad) + py * Math.sin(rad), -px * Math.sin(rad) + py * Math.cos(rad)] as const;
    const box = textBox(t).map(([px, py]) => along(px, py));
    const [u, v] = along(x, y);
    const [us, vs] = [box.map((p) => p[0]), box.map((p) => p[1])];
    // How far outside its box the place is, counting a line above or below for more than a gap along the line it's on.
    const out = (at: number, all: readonly number[]) => Math.max(Math.min(...all) - at, 0, at - Math.max(...all));
    const off = Math.hypot(out(u, us), 2 * out(v, vs));
    if (!best || off < best.off) best = { t, off };
  }
  return best?.t ?? null;
}

/** A text's outline on the page: its real width, from a little under its letters to their tops, leaned and turned with it. */
export function textBox(t: SceneText, pad = 0): [number, number][] {
  const w = advanceWidth(t.text, t.size, t.font, t.look);
  const x0 = fontStart(t);
  const rad = (t.rotate * Math.PI) / 180;
  const lean = Math.tan(((t.slant ?? 0) * Math.PI) / 180);
  const at = (x: number, y: number): [number, number] => {
    const px = x - lean * y;
    return [t.x + px * Math.cos(rad) - y * Math.sin(rad), t.y + px * Math.sin(rad) + y * Math.cos(rad)];
  };
  const [top, bottom] = [-t.size * 0.76 - pad, t.size * 0.22 + pad];
  return [at(x0 - pad, top), at(x0 + w + pad, top), at(x0 + w + pad, bottom), at(x0 - pad, bottom)];
}
