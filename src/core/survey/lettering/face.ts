/**
 * Faces: the shapes letters are drawn with (stage 371, ADR 0379).
 *
 * A plan's words are drawn in the sheet's own font (Geist), or in a face: a set of letters kept as strokes a pen follows, as CAD
 * programs letter a plan, or as outlines that are filled, as a computer font is. A face is plain data, so the screen, the PDF, the SVG
 * and the checks draw and measure the very same shapes: there is one place (`letterShape`) where a word becomes lines.
 *
 * Letters are kept in the face's own units: x to the right from where the letter starts, y down from the line it stands on, and `cap`
 * units from that line to the top of a capital.
 */
import { HERSHEY } from "./faces-data";
import { CAP, type Look, type SceneText } from "./look";

export type LetterCommand = readonly ["M", number, number] | readonly ["L", number, number] | readonly ["Q", number, number, number, number] | readonly ["C", number, number, number, number, number, number] | readonly ["Z"];

export interface Face {
  id: string;
  name: string;
  /** Strokes drawn with a pen of one thickness, or outlines that are filled. */
  kind: "stroke" | "outline";
  /** How tall a capital is, in the face's units. */
  cap: number;
  /** Each letter: how far it moves the next one on, and its shape as M, L, Q, C and Z with whole or decimal numbers. */
  glyphs: Readonly<Record<string, readonly [number, string]>>;
}

export const BUILT_IN_FACES = ["simplex", "duplex", "complex", "triplex", "italic", "italic-bold", "script", "script-bold"] as const;
export type BuiltInFace = (typeof BUILT_IN_FACES)[number];

/** What each built-in face is called here, and the AutoCAD font drawn from the same letters, which a DXF names. */
export const FACE_INFO: Record<BuiltInFace, { name: string; about: string; shx: string }> = {
  simplex: { name: "CAD Simplex", about: "One stroke, plain: the usual lettering of CAD plans", shx: "romans.shx" },
  duplex: { name: "CAD Duplex", about: "Two strokes side by side, plain and heavier", shx: "romand.shx" },
  complex: { name: "CAD Complex", about: "Thin letters with serifs, for headings", shx: "romanc.shx" },
  triplex: { name: "CAD Triplex", about: "Heavy letters with serifs", shx: "romant.shx" },
  italic: { name: "CAD Italic", about: "Letters with serifs that lean", shx: "italicc.shx" },
  "italic-bold": { name: "CAD Italic Heavy", about: "Heavy letters with serifs that lean", shx: "italict.shx" },
  script: { name: "Script", about: "Joined-up letters in one stroke, like a pen", shx: "scripts.shx" },
  "script-bold": { name: "Script Heavy", about: "Joined-up letters, heavier", shx: "scriptc.shx" },
};

/** The Hershey letters stand 21 units tall, from 12 above their middle line to 9 below it. */
const HERSHEY_CAP = 21;
const HERSHEY_BASE = 9;

const path = (strokes: readonly (readonly [number, number])[][]): string => strokes.map((s) => s.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`).join("")).join("");

type Strokes = [number, number][][];
const shift = (s: Strokes, dx: number, dy: number, k = 1): Strokes => s.map((l) => l.map(([x, y]) => [round(x * k + dx), round(y * k + dy)]));
const round = (v: number) => Math.round(v * 100) / 100;

type Raw = Record<string, { w: number; strokes: Strokes }>;
/** A Hershey set's letters as strokes, each from its own left edge and the line the letters stand on. */
function lettersOf(id: BuiltInFace): Raw {
  const raw: Raw = {};
  const at = (c: string) => c.charCodeAt(0) - 82;
  HERSHEY[id].split("\n").forEach((line, i) => {
    const l = at(line[0]!);
    const strokes: Strokes = [];
    let s: [number, number][] = [];
    for (let k = 2; k + 1 < line.length; k += 2) {
      if (line[k] === " " && line[k + 1] === "R") {
        if (s.length) strokes.push(s);
        s = [];
      } else s.push([at(line[k]!) - l, at(line[k + 1]!) - HERSHEY_BASE]);
    }
    if (s.length) strokes.push(s);
    raw[i === 95 ? "°" : String.fromCharCode(32 + i)] = { w: at(line[1]!) - l, strokes };
  });
  return raw;
}

/** The letters of one Hershey set, with the survey signs it lacks made from the ones it has. */
function hersheyFace(id: BuiltInFace): Face {
  const raw = lettersOf(id);
  // This set's stops stand a tenth of a capital above the line, so "12.05" reads "12·05": the heavier serif set's stand on it, as printed
  // plans have them.
  if (id === "complex") {
    const other = lettersOf("triplex");
    for (const mark of [".", ",", ":", ";"]) raw[mark] = other[mark]!;
  }
  const digit = (d: string, k: number, dx: number, dy: number) => shift(raw[d]!.strokes, dx, dy, k);
  const ring = (cx: number, cy: number, r: number): [number, number][] => Array.from({ length: 13 }, (_, k) => [round(cx + Math.cos((k * Math.PI) / 6) * r), round(cy + Math.sin((k * Math.PI) / 6) * r)]);
  const small = (d: string) => ({ w: Math.round(raw[d]!.w * 0.6), strokes: digit(d, 0.6, 0, -8.4) });
  const tick = (x: number): [number, number][] => [[x + 2, -21], [x, -15]];
  // The space between words is as wide as a capital is tall, as CAD's versions of these sets have it: measured on printed plans, where the
  // sets' own narrower space matched the words 10 to 20 parts in a hundred worse.
  raw[" "] = { w: HERSHEY_CAP, strokes: [] };
  // Signs the set doesn't have, or has in another shape: minutes and seconds as ticks, raised figures, the multiplication sign, dashes.
  raw["°"] = { w: 10, strokes: [ring(5, -17.5, 3.2)] };
  raw["′"] = { w: 7, strokes: [tick(2.5)] };
  raw["″"] = { w: 11, strokes: [tick(2.5), tick(6.5)] };
  raw["²"] = small("2");
  raw["³"] = small("3");
  raw["×"] = { w: 18, strokes: [[[3, -15], [15, -3]], [[15, -15], [3, -3]]] };
  raw["–"] = { w: 18, strokes: [[[2, -9], [16, -9]]] };
  raw["—"] = { w: 28, strokes: [[[2, -9], [26, -9]]] };
  raw["·"] = { w: 10, strokes: shift(raw["."]!.strokes, 0, -8) };
  raw["±"] = { w: 26, strokes: [...shift(raw["+"]!.strokes, 0, -3, 1), [[4, 0], [22, 0]]] };
  for (const q of ["’", "‘"]) raw[q] = raw["'"]!;
  for (const q of ["“", "”"]) raw[q] = raw['"']!;
  for (const [sign, a, b] of [["½", "1", "2"], ["¼", "1", "4"], ["¾", "3", "4"]] as const) {
    const w = raw[a]!.w * 0.5;
    raw[sign] = { w: Math.round(w + 9 + raw[b]!.w * 0.5), strokes: [...digit(a, 0.5, 0, -10.5), [[w - 1, 1], [w + 8, -21]], ...digit(b, 0.5, w + 8, 0)] };
  }
  return { id, name: FACE_INFO[id].name, kind: "stroke", cap: HERSHEY_CAP, glyphs: Object.fromEntries(Object.entries(raw).map(([ch, g]) => [ch, [g.w, path(g.strokes)] as const])) };
}

const made = new Map<string, Face>();
export const isBuiltInFace = (id: string): id is BuiltInFace => (BUILT_IN_FACES as readonly string[]).includes(id);
export function builtInFace(id: BuiltInFace): Face {
  let f = made.get(id);
  if (!f) made.set(id, (f = hersheyFace(id)));
  return f;
}

/** A letter's shape, read once from its text. */
const read = new WeakMap<Face, Map<string, readonly LetterCommand[]>>();
export function letterCommands(face: Face, ch: string): readonly LetterCommand[] {
  let m = read.get(face);
  if (!m) read.set(face, (m = new Map()));
  let c = m.get(ch);
  if (!c) m.set(ch, (c = parsePath(face.glyphs[ch]?.[1] ?? "")));
  return c;
}

const COUNT = { M: 2, L: 2, Q: 4, C: 6, Z: 0 } as const;
/** A letter's path as commands; null-safe: anything it can't read ends the letter there. */
export function parsePath(d: string): LetterCommand[] {
  const out: LetterCommand[] = [];
  for (const m of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const op = m[1] as keyof typeof COUNT;
    const n = (m[2]!.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    if (n.length !== COUNT[op] || n.some((v) => !Number.isFinite(v))) return out;
    out.push([op, ...n] as unknown as LetterCommand);
  }
  return out;
}

/** How many lines and curves a text is in a face: what it costs to draw and to print. */
export function partsIn(face: Face, text: string): number {
  let n = 0;
  for (const ch of text) n += letterCommands(face, ch).length;
  return n;
}

/** Whether the face has every letter of the text. One it lacks is drawn in the sheet's font instead, the whole text of it. */
export function covers(face: Face, text: string): boolean {
  for (const ch of text) if (!face.glyphs[ch] && ch !== " ") return false;
  return true;
}

const advanceOf = (face: Face, ch: string) => face.glyphs[ch]?.[0] ?? face.cap * 0.7;

/** How far the text moves along in a face, mm: each letter's own width times the width factor, and the spacing between letters. */
export function faceAdvance(face: Face, text: string, size: number, look: Pick<Look, "wide" | "track">): number {
  const k = ((size * CAP) / face.cap) * (look.wide ?? 1);
  const letters = [...text];
  return letters.reduce((s, ch) => s + advanceOf(face, ch) * k, 0) + Math.max(0, letters.length - 1) * (look.track ?? 0) * size;
}

/** The pen a stroke face is drawn with when none is chosen, mm: thin for small words, heavier for large ones and for bold. */
export function penFor(size: number, look: Look | undefined, weight: SceneText["weight"]): number {
  if (look?.pen !== undefined) return look.pen;
  return Math.round(Math.min(0.5, Math.max(0.13, size * 0.072)) * (weight === "bold" ? 1.7 : 1) * 1000) / 1000;
}

export interface LetterShape {
  commands: LetterCommand[];
  /** Where in the commands each word after the first starts, and a long word's next dozen letters. */
  breaks: number[];
  /** The pen's thickness, mm, or null when the shape is filled. */
  pen: number | null;
}

/** A steady number from 0 to 1 for a place in a text: the same letter in the same word always wavers the same way. */
function steady(seed: number, n: number): number {
  let h = Math.imul(seed ^ (n * 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const seedOf = (text: string) => [...text].reduce((h, ch) => Math.imul(h ^ ch.codePointAt(0)!, 16777619), 2166136261);

/**
 * A text in a face, as lines and curves on the page in mm: placed by its anchor, leaned and turned about its own point, exactly where
 * every output draws it. Null when the text has no face, or has a letter its face lacks: it's drawn in the sheet's font.
 *
 * `hand` lets each letter waver a little in height, lean and place, as a hand does. It is the same every time, so a plan never changes
 * between the screen and the print, and it never moves the next letter, so nothing measured changes either.
 */
export function letterShape(t: SceneText): LetterShape | null {
  const face = t.look?.face;
  if (!face || !covers(face, t.text)) return null;
  const look = t.look!;
  const k = (t.size * CAP) / face.cap;
  const wide = look.wide ?? 1;
  const total = faceAdvance(face, t.text, t.size, look);
  let x = t.anchor === "middle" ? -total / 2 : t.anchor === "end" ? -total : 0;
  const lean = Math.tan(((t.slant ?? 0) * Math.PI) / 180);
  const rad = (t.rotate * Math.PI) / 180;
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
  const hand = look.hand ?? 0;
  const seed = hand ? seedOf(t.text) : 0;
  const commands: LetterCommand[] = [];
  const breaks: number[] = [];
  let since = 0;
  [...t.text].forEach((ch, i) => {
    since = ch === " " ? PIECE_LETTERS : since + 1;
    if (ch !== " " && since > PIECE_LETTERS) {
      if (commands.length > 0) breaks.push(commands.length);
      since = 1;
    }
    const w = [0, 1, 2, 3].map((n) => (hand ? (steady(seed, i * 4 + n) - 0.5) * 2 * hand : 0));
    const [tall, tilt, up, side] = [1 + w[0]! * 0.07, w[1]! * 0.07, w[2]! * t.size * 0.035, w[3]! * t.size * 0.02];
    const put = (gx: number, gy: number): [number, number] => {
      const y = gy * k * tall + up;
      const px = x + side + gx * k * wide - (lean + tilt) * y;
      return [t.x + px * cos - y * sin, t.y + px * sin + y * cos];
    };
    for (const c of letterCommands(face, ch)) {
      if (c[0] === "Z") commands.push(c);
      else if (c[0] === "M" || c[0] === "L") commands.push([c[0], ...put(c[1], c[2])]);
      else if (c[0] === "Q") commands.push(["Q", ...put(c[1], c[2]), ...put(c[3], c[4])]);
      else commands.push(["C", ...put(c[1], c[2]), ...put(c[3], c[4]), ...put(c[5], c[6])]);
    }
    x += advanceOf(face, ch) * k * wide + (look.track ?? 0) * t.size;
  });
  return { commands, breaks, pen: face.kind === "stroke" ? penFor(t.size, look, t.weight) : null };
}

/**
 * A shape in pieces, each a word or a dozen letters at most. Chrome draws one long thin filled shape of many letters so faintly at some
 * sizes that the words can't be read, and the same letters a word at a time sharply, so every place that draws a shape draws its pieces.
 */
export const PIECE_LETTERS = 12;
export const shapePieces = (shape: Pick<LetterShape, "commands" | "breaks">): LetterCommand[][] =>
  [0, ...shape.breaks].map((from, i) => shape.commands.slice(from, shape.breaks[i] ?? shape.commands.length)).filter((c) => c.length > 0);

/** Lines and curves as SVG path data, to the thousandth of a millimetre. */
export function shapeData(shape: Pick<LetterShape, "commands">): string {
  const n = (v: number) => String(Math.round(v * 1000) / 1000);
  return shape.commands.map((c) => c[0] + (c as readonly (string | number)[]).slice(1).map((v) => n(v as number)).join(" ")).join("");
}
