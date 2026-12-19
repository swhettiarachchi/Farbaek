/**
 * The sheet scene: a plan sheet as plain drawing primitives on paper, in
 * millimetres, origin at the top-left corner, y downward. The screen preview,
 * the PDF writer and the checks all read this one structure, so what is
 * printed is exactly what was reviewed (ADR 0201).
 */
import type { LayerId } from "../document";
import { covers, faceAdvance, penFor } from "../lettering/face";
import type { Look } from "../lettering/look";

/** `wash` is the mark that lies under an unfinished copy (stage 369): pale enough to read the plan through, dark enough for a black printer. */
export type SceneColor = "ink" | "muted" | "faint" | "red" | "paper" | "wash";
/** The sheet's colours on paper: what the PDF and the SVG print (stage 359). The screen draws the same scene in the app's own tokens. */
export const PRINT_COLORS: Record<SceneColor, string> = { ink: "#000000", muted: "#4a4a4a", faint: "#8a8a8a", red: "#b3261e", paper: "#ffffff", wash: "#f0cdc9" };
/**
 * The plan's layers, the sheet's own parts, the field points drawn for checking (stage 344): their X marks and their labels, and the
 * symbols the surveyor placed (stage 346), which are drawn on their own layer, never one of the plan document's.
 */
export type SceneLayer = LayerId | "SHEET" | "FIELD_POINTS" | "FIELD_LABELS" | "SYMBOLS";

interface Tagged {
  layer: SceneLayer;
  /** The drawing entity this primitive belongs to, for selection in the editor. */
  entity?: string;
}

export interface ScenePath extends Tagged {
  kind: "path";
  points: [number, number][];
  closed: boolean;
  /** Stroke width, mm. */
  width: number;
  color: SceneColor;
  fill?: SceneColor;
  /** Dash pattern, mm. */
  dash?: number[];
}

export interface SceneText extends Tagged {
  kind: "text";
  x: number;
  y: number;
  text: string;
  /** Font size, mm. */
  size: number;
  weight: "regular" | "bold";
  font: "sans" | "mono";
  anchor: "start" | "middle" | "end";
  /** Degrees, clockwise on the page, about (x, y). */
  rotate: number;
  color: SceneColor;
  /** Degrees the letters lean right (slanted CAD lettering), about the text's own baseline point. */
  slant?: number;
  /** Which of its label's places it was drawn at (ADR 0242), so a drag measures its offset from that place. */
  slot?: number;
  /** Where a drag keeps its offset when it isn't the entity: the classic sheet's own parts, `sheet:<part>` (stage 351, ADR 0353). */
  offsetKey?: string;
  /** The plan's field its words come from, so they can be changed where they're printed (stage 351): `sheet.<field>`, `note:<i>`. */
  source?: string;
  /** How its letters are drawn (stage 371, ADR 0379): a face, their width and spacing, the pen. None: the sheet's font as it is. */
  look?: Look;
  /** Which of the plan's lettering styles it takes (stage 371): set only on words whose style a person can choose. */
  role?: string;
}

export interface SceneCircle extends Tagged {
  kind: "circle";
  cx: number;
  cy: number;
  r: number;
  width: number;
  color: SceneColor;
  fill?: SceneColor;
}

export type SceneItem = ScenePath | SceneText | SceneCircle;

export interface SheetPage {
  widthMm: number;
  heightMm: number;
  /** "Front" for the plan, "Overleaf" for schedules. */
  role: "front" | "overleaf";
  items: SceneItem[];
  /** For one of several sheets (ADR 0275): how the model maps onto this sheet, and which sheet it is. */
  viewport?: Viewport;
  sheet?: { n: number; of: number };
  /** Where the drawing is on a front page (stage 344): what the field points are drawn into, after the plan is composed. */
  drawing?: SheetDrawing;
}

/** A front page's drawing, for what's drawn over it once the plan is composed (stage 344): the field points. */
export interface SheetDrawing {
  /** Where the drawing and its words may go on this page, mm: x0, y0, x1, y1. */
  area: [number, number, number, number];
  /** The page's items before this index are the frame and the drawing; the title block, legend and panels after it paint over them. */
  end: number;
  viewport: Viewport;
  /** The sheet's small lettering and thin line, mm. */
  small: number;
  thin: number;
}

/** How model coordinates map onto the front page. */
export interface Viewport {
  /** The drawing area on the page, mm. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Scale denominator: 1 : scale. */
  scale: number;
  /** The model point (E, N) at the viewport's centre. */
  centreE: number;
  centreN: number;
}

/** Model (E, N, metres) to page (x, y, mm). One metre on the ground is 1000 / scale mm on paper. */
export function toPage(v: Viewport, e: number, n: number): [number, number] {
  const k = 1000 / v.scale;
  return [v.x + v.w / 2 + (e - v.centreE) * k, v.y + v.h / 2 - (n - v.centreN) * k];
}

/** Page (x, y, mm) back to model (E, N, metres): for clicks in the editor. */
export function toModel(v: Viewport, x: number, y: number): { e: number; n: number } {
  const k = 1000 / v.scale;
  return { e: v.centreE + (x - v.x - v.w / 2) / k, n: v.centreN - (y - v.y - v.h / 2) / k };
}

/**
 * Geist's advance widths for printable ASCII (U+0020 to U+007E), in
 * thousandths of the font size, measured from the embedded font
 * (android/app/src/main/assets/fonts/geist.ttf) with fontkit.
 */
const GEIST_ASCII = "250,213,346,478,629,802,620,178,274,274,430,558,201,419,201,480,663,384,619,613,615,626,624,524,604,624,297,297,544,540,544,559,906,668,680,703,698,603,590,700,713,270,597,640,580,877,743,739,650,733,672,640,552,689,667,945,606,576,544,347,455,347,426,557,248,551,595,546,595,561,395,594,581,244,260,590,267,877,581,573,595,595,379,524,392,575,536,819,585,537,549,389,264,389,523".split(",").map(Number);
/** The same for the survey symbols the sheet writes, measured likewise. */
const GEIST_EXTRA: Record<string, number> = { "°": 404, "′": 211, "″": 333, "²": 348, "×": 502, "–": 591, "’": 203 };

/**
 * Text width in mm, from the font's measured advances (Geist Mono is 0.6 em
 * for every character), with a 4% margin on all text (which also covers the
 * stroke that draws bold), so wrapping and the overflow checks err toward
 * "too long". Characters not in the table count as 0.7 em.
 */
export function textWidth(text: string, size: number, font: "sans" | "mono" = "sans", look?: Look): number {
  return advanceWidth(text, size, font, look) * 1.04;
}

/** The font's own advance for the text, mm, with no margin: for placing one piece of text right after another. */
export function advanceWidth(text: string, size: number, font: "sans" | "mono" = "sans", look?: Look): number {
  if (look) {
    if (look.face && covers(look.face, text)) return faceAdvance(look.face, text, size, look);
    return advanceWidth(text, size, font) * (look.wide ?? 1) + Math.max(0, [...text].length - 1) * (look.track ?? 0) * size;
  }
  let em = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    em += font === "mono" ? 600 : c >= 32 && c <= 126 ? GEIST_ASCII[c - 32]! : (GEIST_EXTRA[ch] ?? 700);
  }
  return (em / 1000) * size;
}

/** Wraps text into lines no wider than `width` mm, breaking at spaces; a single over-long word is kept whole. */
export function wrap(text: string, size: number, width: number, font: "sans" | "mono" = "sans", look?: Look): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = "";
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (line && textWidth(next, size, font, look) > width) {
        out.push(line);
        line = w;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

/** A text drawn in the sheet's font, whose letters stand at a width or spacing of their own: where its first letter starts, from its point. */
export function fontStart(t: SceneText): number {
  const w = advanceWidth(t.text, t.size, t.font, t.look);
  return t.anchor === "middle" ? -w / 2 : t.anchor === "end" ? -w : 0;
}

/** The line under a text whose look asks for one, on the page in mm, with its pen; or null. */
export function underline(t: SceneText): { points: [[number, number], [number, number]]; width: number } | null {
  if (!t.look?.under || !t.text) return null;
  const x0 = fontStart(t);
  const x1 = x0 + advanceWidth(t.text, t.size, t.font, t.look);
  const y = t.size * 0.3;
  const lean = Math.tan(((t.slant ?? 0) * Math.PI) / 180) * y;
  const rad = (t.rotate * Math.PI) / 180;
  const at = (x: number): [number, number] => [t.x + (x - lean) * Math.cos(rad) - y * Math.sin(rad), t.y + (x - lean) * Math.sin(rad) + y * Math.cos(rad)];
  return { points: [at(x0), at(x1)], width: t.look.face ? penFor(t.size, t.look, t.weight) : Math.max(0.13, t.size * 0.06) };
}
