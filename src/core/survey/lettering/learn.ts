/**
 * Taking the lettering of an old plan from its scan (stage 371, ADR 0381): where each kind of words stands is found by the model, which
 * copies a few of them and says where they are; everything about how they look is then measured by code from the scan's own pixels
 * (fit.ts), on the surveyor's device. What can't be measured is said, never made up, and nothing the old plan says goes on the new one.
 *
 * What comes of it is an ordinary lettering style: the nearest of the faces a plan can be lettered in, with its width, its lean and its
 * pen, and each kind's height in proportion to the sheet's frame.
 */
import { z } from "zod";
import { PAPER_SIZES, type PaperSize, type SurveyDocument } from "../document";
import type { SceneItem } from "../sheet/scene";
import { applyStyles, setHeight, stylesOf, type Compose } from "./edit";
import { FACE_INFO, type BuiltInFace } from "./face";
import { FIT_LEAST, fitLine, type Grey, type LineFit } from "./fit";
import { EXACT_ROLES, LETTER_ROLES, STYLE_LIMITS, roleName, type LetteringStyles, type LetterRole, type TextStyle } from "./style";

/** The kinds that can be learned: every one but the tables overleaf, which an old plan's face doesn't have. */
export const LEARN_ROLES = LETTER_ROLES.map((r) => r.id).filter((r) => r !== "schedule") as [LetterRole, ...LetterRole[]];

/** A place in the picture, in thousandths of its width and height. */
const place = { x: z.number().int(), y: z.number().int(), w: z.number().int(), h: z.number().int() };
/** What the model gives back: words and where they are. Nothing about how they look is asked of it but the line under them. */
export const LetteringReadSchema = z.object({
  /** How the picture has to be turned for its words to read; everything else is empty until it is. */
  turn: z.enum(["none", "right", "over", "left"]),
  /** The drawn line round the whole sheet; all 0 where the scan doesn't show it. */
  frame: z.object(place),
  lines: z.array(z.object({ kind: z.enum(LEARN_ROLES), words: z.string(), ...place, underlined: z.boolean() })),
});
export type LetteringRead = z.infer<typeof LetteringReadSchema>;

/** A place as shares of the picture. */
export interface Part {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface FoundLine {
  role: LetterRole;
  words: string;
  at: Part;
  underlined: boolean;
}
export interface FoundWords {
  /** Degrees clockwise the picture has to be turned before it can be measured. */
  turn: 0 | 90 | 180 | 270;
  frame: Part | null;
  lines: FoundLine[];
}

/** The most lines of a kind that are measured, and of all of them. */
const PER_KIND = 3;
const LINES_MOST = 48;
/** The frame takes up at least this much of a scan of a whole plan; less is something else. */
const FRAME_LEAST = 0.35;

const share = (p: { x: number; y: number; w: number; h: number }): Part | null => {
  const [x0, y0] = [Math.max(0, p.x / 1000), Math.max(0, p.y / 1000)];
  const [x1, y1] = [Math.min(1, (p.x + p.w) / 1000), Math.min(1, (p.y + p.h) / 1000)];
  return x1 - x0 > 0.002 && y1 - y0 > 0.001 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
};

/** What the model found, held to what can be measured: places inside the picture, words of letters, a few lines of each kind. */
export function foundWords(read: LetteringRead): FoundWords {
  if (read.turn !== "none") return { turn: ({ right: 90, over: 180, left: 270 } as const)[read.turn], frame: null, lines: [] };
  const frame = share(read.frame);
  const of = new Map<LetterRole, number>();
  const lines: FoundLine[] = [];
  for (const l of read.lines) {
    const words = l.words.normalize("NFC").replace(/\s+/g, " ").trim();
    const at = share(l);
    const n = of.get(l.kind) ?? 0;
    if (!at || at.h > 0.12 || n >= PER_KIND || lines.length >= LINES_MOST) continue;
    if (words.length > 120 || words.replace(/[^\p{L}\p{N}]/gu, "").length < 2) continue;
    of.set(l.kind, n + 1);
    lines.push({ role: l.kind, words, at, underlined: l.underlined });
  }
  return { turn: 0, frame: frame && frame.w >= FRAME_LEAST && frame.h >= FRAME_LEAST ? frame : null, lines };
}

/** The part of the picture cut out to measure a line, px, with room round it for a place that's a little off, and where its words are in it. */
export function cutOf(at: Part, width: number, height: number): { x: number; y: number; w: number; h: number; within: [number, number] } {
  const [lx, ly, lw, lh] = [at.x * width, at.y * height, at.w * width, at.h * height];
  const up = Math.max(lh * 0.8, height * 0.005);
  const side = Math.max(lh * 1.2, width * 0.008);
  const [x0, y0] = [Math.max(0, Math.floor(lx - side)), Math.max(0, Math.floor(ly - up))];
  const [x1, y1] = [Math.min(width, Math.ceil(lx + lw + side)), Math.min(height, Math.ceil(ly + lh + up))];
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, within: [lx - x0, lx + lw - x0] };
}

export interface MeasuredLine extends FoundLine {
  fit: LineFit | null;
}
/** One line measured in its cut. */
export const measureLine = (line: FoundLine, grey: Grey, within: readonly [number, number]): MeasuredLine => ({ ...line, fit: fitLine(grey, line.words, { turnMost: 4, within }) });

/** How near the lettering is to what was measured, said in words: a share of likeness means nothing to anyone. */
export type Nearness = "close" | "near" | "rough";
const nearness = (match: number): Nearness => (match >= 0.84 ? "close" : match >= 0.7 ? "near" : "rough");

export interface LearnedKind {
  role: LetterRole;
  name: string;
  /** The line it was measured from: shown beside the result on this screen, and kept nowhere. */
  words: string;
  at: Part;
  face: BuiltInFace;
  faceName: string;
  /** A capital's height beside the sheet's frame, mm on this plan's paper; null where the scan shows no frame to measure by. */
  heightMm: number | null;
  wide: number;
  slant: number;
  penMm: number | null;
  nearness: Nearness;
  style: TextStyle;
}
export interface Learned {
  kinds: LearnedKind[];
  /** Kinds seen on the old plan whose lettering couldn't be measured: too small, too faint, or like none of the faces here. */
  unread: LetterRole[];
  /** What most of its words have in common: every kind it doesn't show takes it. */
  base: TextStyle;
}

const middle = (list: readonly number[]): number => {
  const s = [...list].sort((a, b) => a - b);
  return s.length === 0 ? 0 : s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const clamp = (v: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, v));
/** A style with only what it sets: a width of 1 and no lean are what words have anyway, and are said only over a base that differs. */
const only = (s: TextStyle): TextStyle => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) as TextStyle;
const to = (v: number, step: number) => Number((Math.round(v / step) * step).toFixed(3));

/** A pen's line at least this wide in the scan, px, for it to be measured. */
const PEN_PX = 1;

/**
 * The face each kind is lettered in: the one that lay best over all of its lines. Where two did nearly as well, the one more of the
 * drawing is in: a drawing has one or two faces, and a hundredth of a likeness isn't a third.
 */
function facesChosen(lines: readonly (FoundLine & { fit: LineFit })[]): Map<LetterRole, BuiltInFace> {
  const faces = [...new Set(lines.flatMap((l) => Object.keys(l.fit.scores) as BuiltInFace[]))];
  const roles = [...new Set(lines.map((l) => l.role))];
  const mean = (ls: typeof lines, f: BuiltInFace) => ls.reduce((s, l) => s + (l.fit.scores[f] ?? 0) * l.fit.match, 0) / Math.max(1e-6, ls.reduce((s, l) => s + l.fit.match, 0));
  const won = new Map<BuiltInFace, number>();
  for (const l of lines) won.set(l.fit.face, (won.get(l.fit.face) ?? 0) + l.fit.match * (l.fit.lead + 0.01));
  return new Map(
    roles.map((role) => {
      const mine = lines.filter((l) => l.role === role);
      const ranked = faces.map((f) => ({ f, s: mean(mine, f) })).sort((a, b) => b.s - a.s);
      const close = ranked.filter((r) => ranked[0]!.s - r.s <= 0.03);
      return [role, close.reduce((a, r) => ((won.get(r.f) ?? 0) > (won.get(a.f) ?? 0) ? r : a), close[0]!).f] as const;
    }),
  );
}

/**
 * A drawing is lettered with one lean, one width and one pen, or a few of each: a line measured a degree or two off the others was lettered
 * as they were, and takes what they have in common. One that is plainly different keeps its own.
 */
function shared(values: readonly number[], near: number): (v: number) => number {
  const left = [...values];
  const groups: number[] = [];
  while (left.length > 0) {
    // The value with the most others near it, then those taken out, and again.
    const best = left.reduce((a, v) => (left.filter((x) => Math.abs(x - v) <= near).length > left.filter((x) => Math.abs(x - a) <= near).length ? v : a), left[0]!);
    const mine = left.filter((x) => Math.abs(x - best) <= near);
    groups.push(middle(mine));
    for (const x of mine) left.splice(left.indexOf(x), 1);
  }
  return (v) => groups.reduce((a, g) => (Math.abs(g - v) < Math.abs(a - v) ? g : a), groups[0] ?? v);
}

/**
 * The style the measured lines come to. `mmPerPx` takes a height in the scan to a height on this plan's paper, or is null where the scan
 * shows no frame: then everything but the heights is learned. `dark` is how dark full ink is in the scan (`inkDarkness`), which is what
 * tells a thin line from a pale one; without it the darkest line measured stands for it.
 */
export function learnStyle(lines: readonly MeasuredLine[], mmPerPx: number | null, dark = 0): Learned {
  const good = lines.filter((l): l is FoundLine & { fit: LineFit } => l.fit !== null && l.fit.match >= FIT_LEAST);
  const kindsSeen = [...new Set(lines.map((l) => l.role))];
  const faceOf = facesChosen(good);
  // The line of each kind that was measured best stands for it.
  const best = kindsSeen.flatMap((role) => {
    const mine = good.filter((l) => l.role === role).sort((a, b) => b.fit.match - a.fit.match);
    return mine[0] ? [{ ...mine[0], fit: { ...mine[0].fit, face: faceOf.get(role) ?? mine[0].fit.face }, underlined: mine.some((l) => l.underlined) }] : [];
  });
  const sure = best.filter((l) => nearness(l.fit.match) !== "rough");
  const from = sure.length > 0 ? sure : best;
  const lean = shared(from.map((l) => l.fit.slant), 4.5);
  const width = shared(from.map((l) => l.fit.wide), 0.07);
  // A pen is measured only where its line is a pixel across or more: thinner, the sheet's own pen for words of that height is used.
  const full = Math.max(dark, ...good.map((l) => l.fit.dark));
  const penPx = (l: FoundLine & { fit: LineFit }) => (l.fit.penPx * l.fit.dark) / full;
  const penSeen = (l: FoundLine & { fit: LineFit }) => mmPerPx !== null && penPx(l) >= PEN_PX;
  const pens = from.filter(penSeen).map((l) => penPx(l) * mmPerPx!);
  const pen = shared(pens, 0.06);

  const kinds = best.map((l): LearnedKind => {
    const slant = Math.round(lean(l.fit.slant));
    const wide = to(width(l.fit.wide), 0.05);
    const penMm = !penSeen(l) || mmPerPx === null ? null : clamp(to(pen(penPx(l) * mmPerPx), 0.05), STYLE_LIMITS.pen);
    const letters = l.words.replace(/[^\p{L}]/gu, "");
    const style = only({
      face: l.fit.face,
      wide: clamp(wide, STYLE_LIMITS.wide),
      // A few degrees are the scan, not the lettering: nobody letters a plan leaning three degrees.
      slant: Math.abs(slant) < 5 ? 0 : clamp(slant, STYLE_LIMITS.slant),
      ...(penMm !== null ? { pen: penMm } : {}),
      // Capitals only where a whole line is in them, and never for words whose capitals are part of what they say.
      ...(!EXACT_ROLES.has(l.role) && letters.length >= 4 && letters === letters.toUpperCase() ? { case: "upper" as const } : {}),
      ...(l.underlined ? { under: true } : {}),
    });
    const heightMm = mmPerPx === null ? null : to(l.fit.capPx * mmPerPx, 0.05);
    return { role: l.role, name: roleName(l.role), words: l.words, at: l.at, face: l.fit.face, faceName: FACE_INFO[l.fit.face].name, heightMm, wide, slant: style.slant ?? 0, penMm, nearness: nearness(l.fit.match), style };
  });
  kinds.sort((a, b) => LEARN_ROLES.indexOf(a.role) - LEARN_ROLES.indexOf(b.role));
  return { kinds, unread: kindsSeen.filter((r) => !best.some((l) => l.role === r)), base: commonOf(kinds) };
}

/** The lettering most of the kinds share. */
function commonOf(kinds: readonly LearnedKind[]): TextStyle {
  const key = (k: LearnedKind) => JSON.stringify([k.style.face, k.style.wide ?? 1, k.style.slant ?? 0]);
  const count = new Map<string, number>();
  for (const k of kinds) count.set(key(k), (count.get(key(k)) ?? 0) + 1);
  const top = [...kinds].sort((a, b) => count.get(key(b))! - count.get(key(a))!)[0];
  if (!top) return {};
  const pens = kinds.filter((k) => key(k) === key(top)).flatMap((k) => (k.style.pen !== undefined ? [k.style.pen] : []));
  return only({ face: top.style.face, wide: top.style.wide, slant: top.style.slant, ...(pens.length ? { pen: to(middle(pens), 0.05) } : {}) });
}

/**
 * Takes a height in the scan to one on paper, mm: the short side of the old plan's frame is as long as the paper it was printed on allows
 * (`paper`, with the margins a sheet of that size has here), or null where the scan shows no frame. A photograph is never square to its
 * paper and a margin is a choice, so a height found this way is about right, not exact, and is said as "about".
 */
export function mmPerPixel(frame: Part | null, width: number, height: number, paper: PaperSize): number | null {
  if (!frame) return null;
  const short = Math.min(frame.w * width, frame.h * height);
  return short > 0 ? (PAPER_SIZES[paper][0] - 2 * OLD_MARGIN[paper]) / short : null;
}
/** The margin from a paper's edge to its frame, mm: what printed plans of this kind leave (docs/survey/PLAN_LETTERING.md). */
const OLD_MARGIN: Readonly<Record<PaperSize, number>> = { A4: 11.5, A3: 12, A2: 12, A1: 15 };

/**
 * What was learned, put on a plan: the kinds chosen take their own look and height, and every other kind what most of the old plan has.
 * The style that comes of it is what can be kept by name. Kinds this plan doesn't show keep the sheet's own height, and are named.
 */
export function learnedOnto(doc: SurveyDocument, learned: Learned, roles: ReadonlySet<LetterRole>, from: { id: string; name: string }, compose: Compose, keepOwn = false): { document: SurveyDocument; styles: LetteringStyles; noHeight: LetterRole[] } {
  const chosen = learned.kinds.filter((k) => roles.has(k.role));
  const styles: LetteringStyles = { base: learned.base, roles: Object.fromEntries(chosen.map((k) => [k.role, { ...k.style }])) };
  let next = applyStyles(doc, styles, from, { keepOwn }).document;
  const there = new Set(compose(next).flatMap((i: SceneItem) => (i.kind === "text" && i.role ? [i.role] : [])));
  const noHeight: LetterRole[] = [];
  for (const k of chosen) {
    if (k.heightMm === null) continue;
    if (!there.has(k.role)) noHeight.push(k.role);
    else next = setHeight(next, [{ kind: "role", role: k.role }], k.heightMm, compose).document;
  }
  return { document: next, styles: stylesOf(next), noHeight };
}
