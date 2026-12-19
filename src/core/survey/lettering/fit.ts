/**
 * Measuring how a printed line is lettered (stage 371, ADR 0379): given a picture of the line and the words it says, which of the faces
 * here is nearest, how tall its capitals are, how wide, how far they lean and how thick the pen is.
 *
 * Nothing is guessed by a model. Each face's letters are laid out for the same words, put over the picture's ink, and compared with it;
 * the best is reported with how well it matched and how far ahead of the next face it was, so a poor match is said and not used. It is
 * the nearest of the faces a plan can be lettered in, which is not a claim that the print used that font.
 *
 * Pure numbers in and out: the same code runs in the browser and in the tests.
 */
import { BUILT_IN_FACES, builtInFace, letterShape, type BuiltInFace } from "./face";
import { CAP } from "./look";

/** A grey picture: 0 is black, 255 white, row by row. */
export interface Grey {
  w: number;
  h: number;
  data: ArrayLike<number>;
}

export interface LineFit {
  face: BuiltInFace;
  /** A capital's height, in the picture's pixels. */
  capPx: number;
  /** The letters' width, 1 being the face's own. */
  wide: number;
  /** Degrees the letters lean to the right. */
  slant: number;
  /** The pen's thickness, in the picture's pixels, taking `dark` for full ink. */
  penPx: number;
  /** How dark the line's darkest ink is, 0 to 1. A thin line in a soft scan never gets as dark as a thick one printed with the same ink. */
  dark: number;
  /** How well the letters lie over the ink, 0 to 1. */
  match: number;
  /** How far the next face was behind. */
  lead: number;
  /** Degrees the line is turned in the picture, clockwise. */
  turn: number;
  /** How well each face did, those left behind early as they stood then. */
  scores: Partial<Record<BuiltInFace, number>>;
}

/** Below this the words weren't found in the picture, or the lettering is like none of the faces. */
export const FIT_LEAST = 0.55;

interface Ink {
  w: number;
  h: number;
  v: Float32Array;
}
/** Ink as it was found, before faint grey was taken for paper, and the darkness that was taken for full ink. */
interface InkFound extends Ink {
  dark: Float32Array;
  full: number;
}

const at = (g: Grey, x: number, y: number) => g.data[Math.min(g.h - 1, Math.max(0, y)) * g.w + Math.min(g.w - 1, Math.max(0, x))]!;
const pick = (list: number[], share: number) => {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * share)))] ?? 0;
};

/** The ink of a picture, 0 to 1: how much darker than the paper round it each pixel is, whatever the light across the page. */
export function inkOf(g: Grey): InkFound {
  const cells = Math.max(1, Math.round(g.w / Math.max(24, g.h)));
  const step = g.w / cells;
  const paper = Array.from({ length: cells }, (_, c) => {
    const vals: number[] = [];
    for (let y = 0; y < g.h; y += 2) for (let x = Math.floor(c * step); x < (c + 1) * step; x += 2) vals.push(at(g, x, y));
    return pick(vals, 0.85);
  });
  const v = new Float32Array(g.w * g.h);
  const some: number[] = [];
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const c = Math.min(cells - 1, Math.max(0, x / step - 0.5));
      const i = Math.floor(c);
      const p = paper[i]! + ((paper[Math.min(cells - 1, i + 1)] ?? paper[i]!) - paper[i]!) * (c - i);
      const d = Math.max(0, p - at(g, x, y)) / Math.max(40, p);
      v[y * g.w + x] = d;
      if ((x + y) % 3 === 0) some.push(d);
    }
  }
  // The darkest few hundredths are full ink; faint paper texture is none.
  const full = Math.max(0.12, pick(some, 0.985));
  const dark = v.slice();
  for (let i = 0; i < v.length; i++) v[i] = Math.min(1, Math.max(0, (v[i]! / full - 0.18) / 0.82));
  return { w: g.w, h: g.h, v, dark, full };
}

/**
 * How dark full ink is in a picture, 0 to 1, from its darkest marks: a north arrow, a scale bar, thick capitals. Given in strips from top to
 * bottom, so a large scan needn't be held twice. Zero when nothing was given.
 */
export function inkDarkness(strips: Iterable<Grey>): number {
  const count = new Float64Array(256);
  let all = 0;
  for (const g of strips) {
    const cells = Math.max(1, Math.round(g.w / 64));
    for (let c = 0; c < cells; c++) {
      const [x0, x1] = [Math.floor((c * g.w) / cells), Math.floor(((c + 1) * g.w) / cells)];
      const here = new Float64Array(256);
      for (let y = 0; y < g.h; y++) for (let x = x0; x < x1; x++) here[Math.round(at(g, x, y))]!++;
      const n = (x1 - x0) * g.h;
      let [paper, lighter] = [255, 0];
      while (paper > 0 && (lighter += here[paper]!) < n * 0.15) paper--;
      // Shade, a stain or a table's top isn't paper with ink on it.
      if (paper < 90) continue;
      for (let v = 0; v < paper; v++) count[Math.round(((paper - v) / paper) * 255)]! += here[v]!;
      all += n;
    }
  }
  let [dark, seen] = [255, 0];
  while (dark > 0 && (seen += count[dark]!) < all * 0.001) dark--;
  return all === 0 ? 0 : dark / 255;
}

function sample(k: Ink, x: number, y: number): number {
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - x0, y - y0];
  const get = (a: number, b: number) => (a < 0 || b < 0 || a >= k.w || b >= k.h ? 0 : k.v[b * k.w + a]!);
  return (get(x0, y0) * (1 - fx) + get(x0 + 1, y0) * fx) * (1 - fy) + (get(x0, y0 + 1) * (1 - fx) + get(x0 + 1, y0 + 1) * fx) * fy;
}

/** How a line is turned in its picture: the angle at which its rows of ink are sharpest, to a quarter of a degree. */
function skew(k: Ink, most: number): number {
  let best = { a: 0, s: -1 };
  const score = (deg: number) => {
    const t = Math.tan((deg * Math.PI) / 180);
    const rows = new Float64Array(k.h * 2 + k.w);
    for (let y = 0; y < k.h; y++) for (let x = 0; x < k.w; x += 1) rows[Math.round(y - t * (x - k.w / 2)) + Math.floor(k.w / 2)]! += k.v[y * k.w + x]!;
    let s = 0;
    for (let i = 1; i < rows.length; i++) s += (rows[i]! - rows[i - 1]!) ** 2;
    return s;
  };
  for (let a = -most; a <= most + 1e-9; a += 1) {
    const s = score(a);
    if (s > best.s) best = { a, s };
  }
  for (const d of [-0.5, 0.5, -0.25, 0.25]) {
    const s = score(best.a + d);
    if (s > best.s) best = { a: best.a + d, s };
  }
  return best.a;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * The lines of words in the picture, the likeliest to be the one wanted first: much ink, near the picture's middle. A line is found by its
 * body, the rows its small letters fill, then taken up and down to where its ink ends, or to the thinnest row between it and the next
 * line: on a plan the tails of one line often reach the tops of the one under it.
 */
function bandsOf(k: Ink): { a: number; b: number }[] {
  const rows = new Float64Array(k.h);
  for (let y = 0; y < k.h; y++) for (let x = 0; x < k.w; x++) rows[y]! += k.v[y * k.w + x]!;
  const top = Math.max(...rows);
  if (top < 1.5) return [];
  const runs: { a: number; b: number }[] = [];
  for (let y = 0; y < k.h; y++) {
    if (rows[y]! <= top * 0.4) continue;
    const last = runs[runs.length - 1];
    if (last && y - last.b <= Math.max(2, (last.b - last.a + 1) * 0.5)) last.b = y;
    else runs.push({ a: y, b: y });
  }
  // Large capitals have much more ink at their tops, bars and feet than between them, with their stems all the way from one to the next.
  // Between two lines there is next to nothing somewhere, whatever tails and tops reach into it.
  const bodies = runs.reduce<{ a: number; b: number; end: number }[]>((out, r) => {
    const last = out[out.length - 1];
    const gap = last ? rows.subarray(last.b + 1, r.a) : null;
    const least = gap ? Math.min(...gap) : 0;
    if (last && gap && (least > top * 0.2 || (gap.length > Math.max(last.end, r.b - r.a + 1) && least > top * 0.1))) {
      last.b = r.b;
      last.end = r.b - r.a + 1;
    } else out.push({ ...r, end: r.b - r.a + 1 });
    return out;
  }, []);
  const bands = bodies.map((line, i) => {
    const thinnest = (from: number, to: number) => {
      let best = from;
      for (let y = from; y <= to; y++) if (rows[y]! < rows[best]!) best = y;
      return best;
    };
    const before = bodies[i - 1];
    const after = bodies[i + 1];
    const [up, down] = [before ? thinnest(before.b, line.a) : -1, after ? thinnest(line.b, after.a) : k.h];
    let [a, b] = [line.a, line.b];
    // A dot over an i stands a row or two clear of its stem: that gap is bridged.
    const inked = (y: number) => rows[y]! > top * 0.06;
    for (let y = line.a - 1, gap = 0; y > up && gap <= 2; y--) if (inked(y)) [a, gap] = [y, 0]; else gap++;
    for (let y = line.b + 1, gap = 0; y < down && gap <= 1; y++) if (inked(y)) [b, gap] = [y, 0]; else gap++;
    let ink = 0;
    for (let y = a; y <= b; y++) ink += rows[y]!;
    return { a, b, ink };
  });
  const weight = (b: { a: number; b: number; ink: number }) => b.ink / (1 + (2 * Math.abs((b.a + b.b) / 2 - k.h / 2)) / (k.h / 2));
  return bands.filter((b) => b.b - b.a >= 4).sort((p, q) => weight(q) - weight(p));
}

/**
 * Where the words start and end in a band. Told roughly where they are (`within`), the edges are the words' own nearest to it, so words
 * before or after them on the same line are left out; the next nearest edges follow, for when the place given was a word off.
 */
function boxesIn(k: Ink, band: { a: number; b: number }, within: readonly [number, number] | null): Box[] {
  const cols = new Float64Array(k.w);
  for (let y = band.a; y <= band.b; y++) for (let x = 0; x < k.w; x++) cols[x]! += k.v[y * k.w + x]!;
  const tall = band.b - band.a + 1;
  // Groups of ink with no more than the space inside a word between them.
  const words: [number, number][] = [];
  for (let x = 0; x < k.w; x++) {
    if (cols[x]! < 0.6) continue;
    const last = words[words.length - 1];
    if (last && x - last[1] <= Math.max(2, tall * 0.3)) last[1] = x;
    else words.push([x, x]);
  }
  if (words.length === 0) return [];
  const box = (x0: number, x1: number): Box | null => (x1 - x0 < 6 ? null : { x0, y0: band.a, x1: x1 + 1, y1: band.b + 1 });
  if (!within) return [box(words[0]![0], words[words.length - 1]![1])].filter((b): b is Box => b !== null);
  const byStart = [...words].sort((p, q) => Math.abs(p[0] - within[0]) - Math.abs(q[0] - within[0]));
  const byEnd = [...words].sort((p, q) => Math.abs(p[1] - within[1]) - Math.abs(q[1] - within[1]));
  const reach = Math.max(8, tall * 3);
  const second = (list: [number, number][], e: 0 | 1) => (list[1] && Math.abs(list[1][e] - within[e]) <= reach ? list[1][e] : null);
  const [s0, e0, s1, e1] = [byStart[0]![0], byEnd[0]![1], second(byStart, 0), second(byEnd, 1)];
  return [box(s0, e0), e1 === null ? null : box(s0, e1), s1 === null ? null : box(s1, e0)].filter((b): b is Box => b !== null);
}

type Seg = [number, number, number, number];
/** A face's words as strokes, capitals one unit high, unleaned, the line's start at 0. */
function strokesOf(face: BuiltInFace, text: string): Seg[] {
  const shape = letterShape({ kind: "text", x: 0, y: 0, text, size: 1 / CAP, weight: "regular", anchor: "start", font: "sans", rotate: 0, color: "ink", layer: "TITLE", look: { face: builtInFace(face) } });
  const out: Seg[] = [];
  let from: [number, number] = [0, 0];
  for (const c of shape?.commands ?? []) {
    if (c[0] === "M") from = [c[1], c[2]];
    else if (c[0] === "L") {
      out.push([from[0], from[1], c[1], c[2]]);
      from = [c[1], c[2]];
    }
  }
  return out;
}

/** The strokes put in a box: widened by `wide`, leaned, then scaled by `cap` pixels to a capital. */
const put = (segs: readonly Seg[], cap: number, wide: number, lean: number, dx: number, dy: number): Seg[] => segs.map(([a, b, c, d]) => [(a * wide - lean * b) * cap + dx, b * cap + dy, (c * wide - lean * d) * cap + dx, d * cap + dy]);

/**
 * A photograph isn't flat: held at an angle, its letters close up towards one end, and a page that curls bows its lines. So a long line is
 * let slide along itself (`along`) and bow (`up`) at its middle, its two ends staying where they are.
 */
type Bend = readonly [along: number, up: number];
function bent(segs: readonly Seg[], [along, up]: Bend): readonly Seg[] {
  if (along === 0 && up === 0) return segs;
  const { x0, x1 } = boxOf(segs);
  const at = (x: number) => (4 * (x - x0) * (x1 - x)) / Math.max(1, (x1 - x0) ** 2);
  return segs.map(([a, b, c, d]) => [a + along * at(a), b + up * at(a), c + along * at(c), d + up * at(c)]);
}

function boxOf(segs: readonly Seg[]): Box {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [a, c, d, e] of segs) {
    b.x0 = Math.min(b.x0, a, d);
    b.x1 = Math.max(b.x1, a, d);
    b.y0 = Math.min(b.y0, c, e);
    b.y1 = Math.max(b.y1, c, e);
  }
  return b;
}

/** Strokes drawn with a round pen on a grid, softened at the edge as a photograph softens them. */
function paint(segs: readonly Seg[], pen: number, w: number, h: number): Float32Array {
  const v = new Float32Array(w * h);
  const r = pen / 2;
  for (const [ax, ay, bx, by] of segs) {
    const [x0, x1] = [Math.max(0, Math.floor(Math.min(ax, bx) - r - 1)), Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r + 1))];
    const [y0, y1] = [Math.max(0, Math.floor(Math.min(ay, by) - r - 1)), Math.min(h - 1, Math.ceil(Math.max(ay, by) + r + 1))];
    const [dx, dy] = [bx - ax, by - ay];
    const len2 = dx * dx + dy * dy;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2));
        const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
        const c = Math.min(1, Math.max(0, r + 0.5 - d));
        if (c > v[y * w + x]!) v[y * w + x] = c;
      }
    }
  }
  return v;
}

function soften(v: Float32Array, w: number, h: number): Float32Array {
  const pass = (src: Float32Array, step: number, lines: number, len: number, jump: number) => {
    const out = new Float32Array(src.length);
    for (let i = 0; i < lines; i++)
      for (let j = 0; j < len; j++) {
        const at0 = i * jump + j * step;
        out[at0] = ((j > 0 ? src[at0 - step]! : 0) + src[at0]! * 2 + (j + 1 < len ? src[at0 + step]! : 0)) / 4;
      }
    return out;
  };
  return pass(pass(v, 1, h, w, w), w, w, h, 1);
}

/** How alike two pictures of ink are: 1 the same, 0 nothing in common. */
function alike(a: Float32Array, b: Float32Array): number {
  let [sa, sb] = [0, 0];
  for (let i = 0; i < a.length; i++) {
    sa += a[i]!;
    sb += b[i]!;
  }
  const [ma, mb] = [sa / a.length, sb / a.length];
  let [ab, aa, bb] = [0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    const [p, q] = [a[i]! - ma, b[i]! - mb];
    ab += p * q;
    aa += p * p;
    bb += q * q;
  }
  return aa > 0 && bb > 0 ? Math.max(0, ab / Math.sqrt(aa * bb)) : 0;
}

/**
 * The height the line is worked on at: tall enough to tell faces apart, small enough to try them all in a moment. A line small in its
 * picture has no more to show by being made larger than twice and a bit.
 */
const WORK = 44;
const workOn = (tall: number) => Math.min(WORK, Math.max(26, tall * 2.2));
const ROOM = 5;

export interface FitOptions {
  faces?: readonly BuiltInFace[];
  /** How far the line may be turned in the picture, degrees. */
  turnMost?: number;
  /** Where the words start and end across the picture, px and roughly, where more than them may be in it. */
  within?: readonly [number, number];
}
/** At this and over, the right words were found: no other place is looked at. */
const SURE = 0.72;

/** How a printed line is lettered, or null when its ink or its words can't be found. Words of one letter or none say too little to measure. */
export function fitLine(g: Grey, words: string, options: FitOptions = {}): LineFit | null {
  const text = words.replace(/\s+/g, " ").trim();
  if (text.replace(/[^\p{L}\p{N}]/gu, "").length < 2 || g.w < 12 || g.h < 8) return null;
  const raw = inkOf(g);
  const turn = skew(raw, options.turnMost ?? 4);
  const rad = (turn * Math.PI) / 180;
  const [cx, cy] = [g.w / 2, g.h / 2];
  const levelled = (v: Float32Array): Ink => {
    const [from, out] = [{ w: g.w, h: g.h, v }, new Float32Array(g.w * g.h)];
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) out[y * g.w + x] = sample(from, cx + (x - cx) * Math.cos(rad) - (y - cy) * Math.sin(rad), cy + (x - cx) * Math.sin(rad) + (y - cy) * Math.cos(rad));
    return { w: g.w, h: g.h, v: out };
  };
  const level = levelled(raw.v);
  // The likeliest place first; the others only when the words don't lie well over its ink.
  const bands = bandsOf(level);
  const places = [...(bands[0] ? boxesIn(level, bands[0], options.within ?? null) : []), ...(bands[1] ? boxesIn(level, bands[1], options.within ?? null).slice(0, 1) : [])];
  let best: ReturnType<typeof fitIn> = null;
  for (const b of places) {
    const r = fitIn(level, b, text, turn, options.faces ?? BUILT_IN_FACES);
    if (r && r.fit.match > (best?.fit.match ?? 0)) best = r;
    if (best && best.fit.match >= SURE) break;
  }
  return best ? { ...best.fit, penPx: best.pen(levelled(raw.dark), raw.full), dark: raw.full } : null;
}

/** The words' place in a picture, made the size it is worked on at: by the mean of what each pixel covers where that is smaller. */
function atWork(level: Ink, b: Box, k: number, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  const n = k < 1 ? 2 : 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) s += sample(level, b.x0 + (x - ROOM + (i + 0.5) / n) / k - 0.5, b.y0 + (y - ROOM + (j + 0.5) / n) / k - 0.5);
      out[y * w + x] = s / (n * n);
    }
  }
  return out;
}

/**
 * The pen whose strokes hold as much ink as the print does. A scan's softness spreads a line's ink without adding to it, so this is the
 * pen's own thickness where measuring across the line would give the blur's.
 */
function penOf(dark: Float32Array, full: number, segs: readonly Seg[], near: number, w: number, h: number): number {
  const reach = paint(segs, near + 5, w, h);
  const paper: number[] = [];
  for (let i = 0; i < dark.length; i++) if (reach[i] === 0) paper.push(dark[i]!);
  const none = pick(paper, 0.5);
  let ink = 0;
  for (let i = 0; i < dark.length; i++) if (reach[i]! > 0) ink += (dark[i]! - none) / Math.max(0.05, full - none);
  let pen = near;
  for (let round = 0; round < 6; round++) {
    let laid = 0;
    for (const v of paint(segs, pen, w, h)) laid += v;
    pen = Math.min(near * 3, Math.max(0.2, (pen * ink) / Math.max(1, laid)));
  }
  return pen;
}

/** The faces tried on the words in one place of the picture. */
function fitIn(level: Ink, b: Box, text: string, turn: number, faces: readonly BuiltInFace[]): { fit: Omit<LineFit, "penPx" | "dark">; pen: (dark: Ink, full: number) => number } | null {
  const k = Math.min(workOn(b.y1 - b.y0) / (b.y1 - b.y0), 1000 / (b.x1 - b.x0));
  const [w, h] = [Math.ceil((b.x1 - b.x0) * k) + ROOM * 2, Math.ceil((b.y1 - b.y0) * k) + ROOM * 2];
  const ink = atWork(level, b, k, w, h);
  const target = soften(ink, w, h);
  let total = 0;
  for (const v of ink) total += v;

  type Laid = { slant: number; penOver: number; grow: readonly [number, number, number, number]; bend: Bend; cap: number; wide: number; pen: number; s: number; segs: readonly Seg[] };
  // Only a line of some length has anywhere to slide or bow to.
  const long = w > h * 6;
  const leaned = (lay: (slant: number, penOver: number, grow: readonly [number, number, number, number], bend: Bend) => Laid, bend: Bend): Laid => [0, -6, 6, 10, 14, 18, 22].map((slant) => lay(slant, 1, [0, 0, 0, 0], bend)).reduce((a, l) => (l.s > a.s ? l : a));
  const rough: { face: BuiltInFace; best: Laid; lay: (slant: number, penOver: number, grow: readonly [number, number, number, number], bend: Bend) => Laid }[] = [];
  for (const face of faces) {
    const segs = strokesOf(face, text);
    if (segs.length === 0) continue;
    const flat = boxOf(segs);
    const tall = flat.y1 - flat.y0;
    if (!(tall > 0)) continue;
    // The pen's own thickness is part of the ink's box: found from how much ink there is for the length of the strokes.
    const lay = (slant: number, penOver: number, grow: readonly [number, number, number, number], bend: Bend): Laid => {
      const lean = Math.tan((slant * Math.PI) / 180);
      const [bx0, by0, bx1, by1] = [ROOM + grow[0], ROOM + grow[1], w - ROOM + grow[2], h - ROOM + grow[3]];
      let pen = 2;
      let [cap, wide] = [1, 1];
      for (let round = 0; round < 3; round++) {
        cap = Math.max(1, (by1 - by0 - pen) / tall);
        // The leaned words' width grows evenly with the width factor: two measures give the one that fills the box.
        const at1 = boxOf(put(segs, cap, 1, lean, 0, 0));
        const at2 = boxOf(put(segs, cap, 2, lean, 0, 0));
        const [w1, w2] = [at1.x1 - at1.x0, at2.x1 - at2.x0];
        wide = Math.min(3, Math.max(0.3, 1 + (bx1 - bx0 - pen - w1) / Math.max(1e-6, w2 - w1)));
        let length = 0;
        for (const [a, c, d, e] of put(segs, cap, wide, lean, 0, 0)) length += Math.hypot(d - a, e - c);
        pen = Math.min(cap * 0.5, Math.max(0.8, (total / Math.max(1, length)) * penOver));
      }
      const own = boxOf(put(segs, cap, wide, lean, 0, 0));
      const placed = bent(put(segs, cap, wide, lean, bx0 + pen / 2 - own.x0 - 0.5, by0 + pen / 2 - own.y0 - 0.5), bend);
      return { slant, penOver, grow, bend, cap, wide, pen, s: alike(soften(paint(placed, pen, w, h), w, h), target), segs: placed };
    };
    rough.push({ face, best: leaned(lay, [0, 0]), lay });
  }
  // Every face roughly, then only the three nearest with care: the best is never far behind at the start.
  rough.sort((p, q) => q.best.s - p.best.s);
  // How a long line slid in the photograph is the photograph's, not the face's: found with the two nearest faces, and every face is then
  // tried again with it. Without it the words in the middle lie beside their own ink, and every face looks alike.
  if (long && rough[0] && rough[0].best.s < 0.8) {
    const slid = rough.slice(0, 2).flatMap(({ best, lay }) => [-20, -16, -12, -8, -4, 4, 8, 12, 16, 20].flatMap((d) => [best.slant, 16].map((slant) => lay(slant, 1, [0, 0, 0, 0], [d, 0])))).reduce((a, l) => (l.s > a.s ? l : a));
    if (slid.s > rough[0].best.s + 0.03) {
      for (const r of rough) {
        const l = leaned(r.lay, slid.bend);
        if (l.s > r.best.s) r.best = l;
      }
      rough.sort((p, q) => q.best.s - p.best.s);
    }
  }
  let near = rough.slice(0, 3);
  // A little each way on the lean, the pen and the box's edges, until nothing helps; a face left behind by then isn't carried on with.
  for (const [step, behind] of [[2.4, 0.03], [1.2, 0.015], [0.6, 1]] as const) {
    near = near.map(({ face, best: start, lay }) => {
      let best = start;
      for (let round = 0; round < 4; round++) {
        const before = best.s;
        const moves = [
          ...[-1, 1].map((d) => () => lay(best.slant + d * step * 1.4, best.penOver, best.grow, best.bend)),
          ...[-1, 1].map((d) => () => lay(best.slant, Math.max(0.4, best.penOver * (1 + d * step * 0.09)), best.grow, best.bend)),
          ...(long ? [-1, 1].flatMap((d) => [() => lay(best.slant, best.penOver, best.grow, [best.bend[0] + d * step, best.bend[1]]), () => lay(best.slant, best.penOver, best.grow, [best.bend[0], best.bend[1] + d * step * 0.6])]) : []),
          ...[0, 1, 2, 3].flatMap((e) => [-1, 1].map((d) => () => lay(best.slant, best.penOver, best.grow.map((v, i) => (i === e ? v + d * step : v)) as [number, number, number, number], best.bend))),
        ];
        for (const move of moves) {
          const l = move();
          if (l.s > best.s) best = l;
        }
        if (best.s - before < 0.002) break;
      }
      return { face, best, lay };
    });
    const lead = Math.max(...near.map((n) => n.best.s));
    near = near.filter((n, i) => lead - n.best.s <= behind || (i === 0 && near.length === 1));
  }
  const tried = near.map(({ face, best }) => ({ face, capPx: best.cap / k, wide: best.wide, slant: best.slant, match: best.s, laid: best }));
  tried.sort((p, q) => q.match - p.match);
  const first = tried[0];
  if (!first) return null;
  const scores = Object.fromEntries([...rough.map((r) => [r.face, r.best.s] as const), ...tried.map((t) => [t.face, t.match] as const)]);
  const next = Math.max(0, ...Object.entries(scores).filter(([f]) => f !== first.face).map(([, v]) => v!));
  const { laid, ...found } = first;
  return {
    fit: { ...found, lead: Math.max(0, first.match - next), turn, scores },
    pen: (dark, full) => penOf(atWork(dark, b, k, w, h), full, laid.segs, laid.pen, w, h) / k,
  };
}
