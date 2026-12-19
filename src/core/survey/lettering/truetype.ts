/**
 * Reading the letters out of a surveyor's own font file (stage 371, ADR 0379).
 *
 * A TrueType file is read in the person's browser and never sent anywhere: the letters a plan can need are taken as outlines, made
 * smaller, and kept with the plan. So the plan opens and prints in the same letters on any computer, whether or not the font is there,
 * and nothing else has to load, run or trust a font file.
 *
 * The file is untrusted. Every read is checked against its end, counts and depths have limits, and whatever can't be read is refused in
 * words. A font whose own settings say it may not be kept inside documents that are edited is refused too.
 */
import { parsePath, type LetterCommand } from "./face";
import { FACE_MAX_CHARS } from "./style";

export interface OwnFace {
  id: string;
  name: string;
  kind: "outline";
  cap: number;
  glyphs: Record<string, [number, string]>;
}
export type FontRead = { ok: true; face: OwnFace; missing: string[] } | { ok: false; message: string };

/** The largest file looked at: the fonts of one alphabet are far smaller, and the rest of a larger one is never read. */
export const FONT_FILE_MAX = 25 * 1024 * 1024;
/** What a plan is lettered with: English letters, figures and stops, and the survey signs. */
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
const SIGNS = [..."°′″²³×·±–—‘’“”½¼¾"];
/** Signs a font may leave out, written with the mark it has for them: the word still reads the same. */
const INSTEAD: Readonly<Record<string, string>> = { "′": "'", "″": '"', "–": "-", "—": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "×": "x" };
/** A font has to have these to letter a plan at all. */
const NEEDED = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,-"];

/** How tall a capital is kept, in whole units, finest first: at 2 mm tall, 400 units is a two-hundredth of a millimetre. */
const CAPS = [400, 280, 200];
/**
 * A font drawn like a rough pen has hundreds of points in a letter. Where it would weigh a plan down, its edges are kept as short straight
 * lines that stray from them by no more than this, in two-hundredths of a capital: at 2 mm tall, the most is 0.02 mm, a seventh of the
 * finest pen.
 */
const LOOSE = [0.8, 1.3, 2];
const LIMITS = { tables: 64, contours: 400, points: 4000, parts: 12, depth: 4 } as const;
/**
 * The work one file may ask for, all its letters together: points read, and steps taken to make them smaller. A letter made of others,
 * each made of others, can ask for millions of points in a few bytes. The fonts on a PC need under a tenth of either.
 */
const WORK = { points: 600_000, steps: 60_000_000 } as const;
interface Work {
  points: number;
  steps: number;
}
const spend = (work: Work, what: keyof Work, n: number) => {
  work[what] -= n;
  if (work[what] < 0) no("This font's letters have too much detail to keep with a plan.");
};

class Unreadable extends Error {}
const no = (message: string): never => {
  throw new Unreadable(message);
};

type Table = { at: number; length: number };
type Point = { x: number; y: number; on: boolean };

/** The letters of a font file, as a face a plan can keep, or why it can't. */
export function readFont(bytes: Uint8Array, fileName = "", maxChars = FACE_MAX_CHARS): FontRead {
  try {
    return read(bytes, fileName, maxChars);
  } catch (e) {
    if (e instanceof Unreadable) return { ok: false, message: e.message };
    return { ok: false, message: "This font file is damaged or isn't a font, so it can't be used." };
  }
}

function read(bytes: Uint8Array, fileName: string, maxChars: number): FontRead {
  if (bytes.byteLength > FONT_FILE_MAX) no("This file is larger than 25 MB. Choose the font's own .ttf file.");
  if (bytes.byteLength < 12) no("This file isn't a font.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
  // A collection (.ttc) holds several fonts in one file: the first is the one it's named after.
  const start = tag(0) === "ttcf" ? view.getUint32(12) : 0;
  if (start > view.byteLength - 12) no("Parts of this font file are missing, so it can't be used.");
  const kind = tag(start);
  if (kind === "OTTO") no("This font is an OpenType font with another kind of outlines (.otf), which Farbaek can't read yet. Use the font's .ttf file.");
  if (kind === "wOFF" || kind === "wOF2") no("This is a font made for web pages (.woff). Use the font's .ttf file.");
  if (kind !== "true" && view.getUint32(start) !== 0x00010000) no("This file isn't a TrueType font. Use a .ttf file. AutoCAD's own .shx fonts are already here as the CAD letterings.");

  const tables = new Map<string, Table>();
  const count = Math.min(view.getUint16(start + 4), LIMITS.tables);
  for (let i = 0; i < count; i++) {
    const row = start + 12 + i * 16;
    const [at, length] = [view.getUint32(row + 8), view.getUint32(row + 12)];
    if (at + length <= view.byteLength) tables.set(tag(row), { at, length });
  }
  const need = (t: string): Table => tables.get(t) ?? no("Parts of this font file are missing, so it can't be used.");

  const os2 = tables.get("OS/2");
  if (os2 && os2.length >= 10) {
    const may = view.getUint16(os2.at + 8);
    // The licence bits: 2 is "never in a document", 4 "only to look at and print", 0x100 "only whole", 0x200 "only its pictures of letters".
    if ((may & 0x0e) === 0x02 || (may & 0x0e) === 0x04 || (may & 0x300) !== 0) no("This font's own settings say it may not be kept inside a document that is edited, so Farbaek won't take its letters. Choose another font, or ask its maker for one that may.");
  }

  const head = need("head");
  const units = view.getUint16(head.at + 18);
  if (units < 16 || units > 16384) no("This font's measurements can't be read.");
  const longLoca = view.getInt16(head.at + 50) === 1;
  const glyphCount = view.getUint16(need("maxp").at + 4);
  const loca = need("loca");
  const glyf = need("glyf");
  const hmtx = need("hmtx");
  const advances = Math.max(1, view.getUint16(need("hhea").at + 34));
  const glyphOf = charMap(view, need("cmap"));

  const place = (g: number): Table | null => {
    if (g < 0 || g >= glyphCount) return null;
    const [a, b] = longLoca ? [view.getUint32(loca.at + g * 4), view.getUint32(loca.at + g * 4 + 4)] : [view.getUint16(loca.at + g * 2) * 2, view.getUint16(loca.at + g * 2 + 2) * 2];
    if (b <= a) return null;
    if (b > glyf.length) no("Parts of this font file are missing, so it can't be used.");
    return { at: glyf.at + a, length: b - a };
  };
  const advance = (g: number) => view.getUint16(hmtx.at + Math.min(g, advances - 1) * 4);
  const work: Work = { ...WORK };
  const outline = (g: number, depth = 0): Point[][] => {
    const at = place(g);
    if (!at) return [];
    const contours = view.getInt16(at.at);
    return contours >= 0 ? simple(view, at, contours, work) : composite(view, at, depth, outline, work);
  };

  const chars = [...ASCII, ...SIGNS];
  const found = new Map(chars.flatMap((c) => ((g) => (g > 0 ? [[c, g] as const] : []))(glyphOf(c.codePointAt(0)!))));
  for (const [sign, plain] of Object.entries(INSTEAD)) if (!found.has(sign) && found.has(plain)) found.set(sign, found.get(plain)!);
  const lacks = NEEDED.filter((c) => !found.has(c));
  if (lacks.length > 0) no(`This font has no ${lacks.slice(0, 8).join(" ")}${lacks.length > 8 ? " and others" : ""}, so a plan can't be lettered in it.`);
  const shapes = new Map([...found].map(([c, g]) => [c, { w: advance(g), contours: outline(g) }] as const));
  const tops = shapes.get("H")!.contours.flat().map((p) => p.y);
  const tall = Math.max(0, ...tops);
  if (tall < units * 0.2 || tall > units * 2) no("This font's capitals can't be measured, so it can't be used.");

  const name = fontName(view, tables.get("name")) || fileName.replace(/\.[a-z0-9]{2,4}$/i, "").trim() || "My font";
  const coarsest = CAPS.at(-1)!;
  const ways = [...CAPS.filter((c) => c <= Math.max(tall, coarsest)).map((cap) => ({ cap, loose: 0 })), ...LOOSE.map((loose) => ({ cap: coarsest, loose }))];
  for (const { cap, loose } of ways) {
    const k = cap / tall;
    const glyphs: OwnFace["glyphs"] = Object.fromEntries([...shapes].map(([c, s]) => [c, [Math.round(s.w * k), s.contours.map((p) => (loose ? straightened(p, k, loose, work) : curve(p, k))).join("")]]));
    const text = JSON.stringify(glyphs);
    // What a plan may keep of a letter (style.ts): a damaged file can ask for one wider or longer than any letter is.
    if (text.length > maxChars || Object.values(glyphs).some(([, d]) => d.length > 4000)) continue;
    if (Object.values(glyphs).some(([w]) => w > 8192)) no("This font's letters can't be read.");
    return { ok: true, face: { id: `own:${mark(text)}`, name: name.slice(0, 60), kind: "outline", cap, glyphs }, missing: SIGNS.filter((c) => !found.has(c)) };
  }
  return no("This font's letters have too much detail to keep with a plan. Fonts that imitate a very rough pen or a brush are like this: choose a smoother one.");
}

/** Which letter shape a character has: the Windows or Unicode table of the file, in its two usual forms. */
function charMap(view: DataView, t: Table): (code: number) => number {
  const n = Math.min(view.getUint16(t.at + 2), 32);
  let best: { at: number; format: number } | null = null;
  for (let i = 0; i < n; i++) {
    const platform = view.getUint16(t.at + 4 + i * 8);
    const encoding = view.getUint16(t.at + 4 + i * 8 + 2);
    const at = t.at + view.getUint32(t.at + 4 + i * 8 + 4);
    if (!(platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10)))) continue;
    const format = view.getUint16(at);
    if (format === 12 || (format === 4 && best?.format !== 12)) best = { at, format };
  }
  if (!best) return no("This font doesn't say which letter is which in a way Farbaek can read. Symbol fonts are like this.");
  const { at, format } = best;
  if (format === 12) {
    const groups = Math.min(view.getUint32(at + 12), 20_000);
    return (code) => {
      for (let i = 0; i < groups; i++) {
        const g = at + 16 + i * 12;
        if (code < view.getUint32(g)) return 0;
        if (code <= view.getUint32(g + 4)) return view.getUint32(g + 8) + code - view.getUint32(g);
      }
      return 0;
    };
  }
  const segments = Math.min(view.getUint16(at + 6) / 2, 10_000);
  return (code) => {
    for (let i = 0; i < segments; i++) {
      if (code > view.getUint16(at + 14 + i * 2)) continue;
      const from = view.getUint16(at + 16 + (segments + i) * 2);
      if (code < from) return 0;
      const delta = view.getUint16(at + 16 + (segments * 2 + i) * 2);
      const rangeAt = at + 16 + (segments * 3 + i) * 2;
      const range = view.getUint16(rangeAt);
      if (range === 0) return (code + delta) & 0xffff;
      const g = view.getUint16(rangeAt + range + (code - from) * 2);
      return g === 0 ? 0 : (g + delta) & 0xffff;
    }
    return 0;
  };
}

/** A letter drawn as its own contours. */
function simple(view: DataView, { at }: Table, contours: number, work: Work): Point[][] {
  if (contours === 0) return [];
  if (contours > LIMITS.contours) no("This font's letters have too much detail to keep with a plan.");
  const ends = Array.from({ length: contours }, (_, i) => view.getUint16(at + 10 + i * 2));
  const total = ends.at(-1)! + 1;
  if (total > LIMITS.points || ends.some((e, i) => i > 0 && e < ends[i - 1]!)) no("This font's letters can't be read.");
  spend(work, "points", total);
  let p = at + 10 + contours * 2;
  p += 2 + view.getUint16(p);
  const flags: number[] = [];
  while (flags.length < total) {
    const f = view.getUint8(p++);
    flags.push(f);
    if (f & 8) for (let n = view.getUint8(p++); n > 0 && flags.length < total; n--) flags.push(f);
  }
  const along = (short: number, same: number) => {
    let v = 0;
    return flags.map((f) => {
      if (f & short) v += f & same ? view.getUint8(p++) : -view.getUint8(p++);
      else if (!(f & same)) {
        v += view.getInt16(p);
        p += 2;
      }
      return v;
    });
  };
  const xs = along(2, 16);
  const ys = along(4, 32);
  return ends.map((e, i) => Array.from({ length: e + 1 - (i === 0 ? 0 : ends[i - 1]! + 1) }, (_, k) => ((n) => ({ x: xs[n]!, y: ys[n]!, on: (flags[n]! & 1) === 1 }))((i === 0 ? 0 : ends[i - 1]! + 1) + k)));
}

/** A letter made of others, such as one with an accent: each moved, and made larger, smaller or turned. */
function composite(view: DataView, { at }: Table, depth: number, outline: (g: number, depth: number) => Point[][], work: Work): Point[][] {
  if (depth >= LIMITS.depth) return no("This font's letters can't be read.");
  const out: Point[][] = [];
  let p = at + 10;
  for (let part = 0; part < LIMITS.parts; part++) {
    const flags = view.getUint16(p);
    const g = view.getUint16(p + 2);
    p += 4;
    const words = (flags & 1) !== 0;
    // Where a part is set by matching points rather than by a distance, it's left where it was drawn: no letter of a plan is made so.
    const byPoint = (flags & 2) === 0;
    const [dx, dy] = byPoint ? [0, 0] : words ? [view.getInt16(p), view.getInt16(p + 2)] : [view.getInt8(p), view.getInt8(p + 1)];
    p += words ? 4 : 2;
    const f = () => ((v) => ((p += 2), v))(view.getInt16(p) / 16384);
    let [a, b, c, d] = [1, 0, 0, 1];
    if (flags & 8) a = d = f();
    else if (flags & 0x40) [a, d] = [f(), f()];
    else if (flags & 0x80) [a, b, c, d] = [f(), f(), f(), f()];
    for (const contour of outline(g, depth + 1)) {
      spend(work, "points", contour.length);
      out.push(contour.map((q) => ({ x: q.x * a + q.y * c + dx, y: q.x * b + q.y * d + dy, on: q.on })));
    }
    if (!(flags & 0x20)) return out;
  }
  return no("This font's letters can't be read.");
}

/** One closed contour as path text, y down, in whole units: TrueType's two curve points in a row have a point of the line between them. */
function curve(points: Point[], k: number): string {
  if (points.length < 2) return "";
  const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true });
  const first = points.findIndex((p) => p.on);
  const ring = first >= 0 ? [...points.slice(first), ...points.slice(0, first)] : [mid(points.at(-1)!, points[0]!), ...points];
  const n = (v: number) => {
    const r = Math.round(v * k);
    if (!Number.isFinite(r) || Math.abs(r) > 99_999) no("This font's letters can't be read.");
    return r === 0 ? 0 : r;
  };
  const out: LetterCommand[] = [["M", n(ring[0]!.x), n(-ring[0]!.y)]];
  for (let i = 1; i <= ring.length; i++) {
    const p = ring[i % ring.length]!;
    if (p.on) {
      if (i < ring.length) out.push(["L", n(p.x), n(-p.y)]);
      continue;
    }
    const next = ring[(i + 1) % ring.length]!;
    const to = next.on ? next : mid(p, next);
    out.push(["Q", n(p.x), n(-p.y), n(to.x), n(-to.y)]);
    if (next.on) i++;
  }
  return `${out.map((c) => `${c[0]}${c.slice(1).join(" ")}`).join("")}Z`;
}

/** One closed contour as straight lines that stay within `loose` units of it. */
function straightened(points: Point[], k: number, loose: number, work: Work): string {
  const pts: [number, number][] = [];
  let at: [number, number] = [0, 0];
  for (const c of parsePath(curve(points, k * 4))) {
    if (c[0] === "Q") {
      const [x0, y0] = at;
      for (let i = 1; i <= 6; i++) {
        const t = i / 6;
        pts.push([(1 - t) ** 2 * x0 + 2 * t * (1 - t) * c[1] + t * t * c[3], (1 - t) ** 2 * y0 + 2 * t * (1 - t) * c[2] + t * t * c[4]]);
      }
      at = [c[3], c[4]];
    } else if (c[0] === "M" || c[0] === "L") pts.push((at = [c[1], c[2]]));
  }
  if (pts.length < 3) return "";
  // The line from the first point to the one farthest from it and back, each half made as straight as it may be.
  const far = pts.reduce((b, p, i) => (Math.hypot(p[0] - pts[0]![0], p[1] - pts[0]![1]) > Math.hypot(pts[b]![0] - pts[0]![0], pts[b]![1] - pts[0]![1]) ? i : b), 0);
  const kept = [...plainer(pts.slice(0, far + 1), loose * 4, work), ...plainer([...pts.slice(far), pts[0]!], loose * 4, work).slice(1, -1)];
  const said = kept.map(([x, y]) => [Math.round(x / 4) || 0, Math.round(y / 4) || 0] as const).filter((p, i, a) => i === 0 || p[0] !== a[i - 1]![0] || p[1] !== a[i - 1]![1]);
  return said.length < 3 ? "" : `${said.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("")}Z`;
}

/** The fewest of a line's own points that stay within a distance of all of them (Douglas and Peucker), without calling itself. */
function plainer(pts: [number, number][], most: number, work: Work): [number, number][] {
  const keep = new Set([0, pts.length - 1]);
  const spans: [number, number][] = [[0, pts.length - 1]];
  while (spans.length > 0) {
    const [a, b] = spans.pop()!;
    spend(work, "steps", b - a);
    const [[x1, y1], [x2, y2]] = [pts[a]!, pts[b]!];
    const len = Math.hypot(x2 - x1, y2 - y1);
    let [worst, at] = [most, -1];
    for (let i = a + 1; i < b; i++) {
      const [x, y] = pts[i]!;
      const d = len === 0 ? Math.hypot(x - x1, y - y1) : Math.abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / len;
      if (d > worst) [worst, at] = [d, i];
    }
    if (at > 0) {
      keep.add(at);
      spans.push([a, at], [at, b]);
    }
  }
  return pts.filter((_, i) => keep.has(i));
}

/** The font's own name: its full name in English, else its family's. Letters, figures and simple marks only. */
function fontName(view: DataView, t: Table | undefined): string {
  if (!t || t.length < 6) return "";
  const n = Math.min(view.getUint16(t.at + 2), 400);
  const texts = t.at + view.getUint16(t.at + 4);
  const names = new Map<number, string>();
  for (let i = 0; i < n; i++) {
    const r = t.at + 6 + i * 12;
    const [platform, id, length, at] = [view.getUint16(r), view.getUint16(r + 6), Math.min(view.getUint16(r + 8), 200), texts + view.getUint16(r + 10)];
    if ((id !== 1 && id !== 4) || names.has(id) || (platform === 3 && view.getUint16(r + 4) !== 0x409)) continue;
    const wide = platform !== 1;
    let s = "";
    for (let k = 0; k + (wide ? 1 : 0) < length; k += wide ? 2 : 1) s += String.fromCharCode(wide ? view.getUint16(at + k) : view.getUint8(at + k));
    const plain = s.replace(/[^\p{L}\p{N} .,&'()+-]/gu, "").replace(/\s+/g, " ").trim();
    if (plain) names.set(id, plain);
  }
  return names.get(4) ?? names.get(1) ?? "";
}

/** A short mark of what the letters are, so the same font brought twice is one font and a changed one is another. */
function mark(text: string): string {
  let [a, b] = [2166136261, 5381];
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    b = (Math.imul(b, 33) + text.charCodeAt(i)) | 0;
  }
  return (a >>> 0).toString(36).padStart(7, "0") + (b >>> 0).toString(36).padStart(7, "0");
}
