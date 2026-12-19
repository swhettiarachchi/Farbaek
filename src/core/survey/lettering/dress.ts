/**
 * How one text of a plan is dressed (stage 371, ADR 0379): its kind's style and its own over it, as what the sheet needs to lay it out
 * and draw it. The sheet asks before it measures, so a wider or taller style takes part in where lines break and labels go.
 *
 * A plan with no lettering gets the plain dress, which changes nothing: the sheet is composed to the last figure as it was.
 */
import type { SurveyDocument } from "../document";
import { advanceWidth, fontStart, type SceneColor, type SceneItem, type SceneText } from "../sheet/scene";
import { partsIn } from "./face";
import type { Look } from "./look";
import { EXACT_ROLES, LINED_ROLES, PART_OF, faceById, isLetterRole, omit, over, roleName, type ItemStyle, type Lettering, type LetterRole, type TextStyle } from "./style";

export interface Dress {
  /** How much taller than the sheet's own. */
  k: number;
  /** Whether the height is one the surveyor set, which the sheet then keeps to however much room it has. */
  fixed?: boolean;
  /** Space between lines, as a share of the sheet's own. */
  gap: number;
  look?: Look;
  hidden: boolean;
  /** What a text of this dress carries over the sheet's own. */
  put: Partial<Pick<SceneText, "look" | "weight" | "slant" | "color" | "font">>;
  /** The words as they're written: in capitals when the style asks, but for the parts of them given as exact. */
  say: (words: string, exact?: readonly Part[]) => string;
}
/** A part of a text, from one letter to before another. */
export type Part = readonly [from: number, to: number];

const same = (s: string) => s;
export const PLAIN: Dress = { k: 1, gap: 1, hidden: false, put: {}, say: same };
/** Faces that lean by themselves: the sheet's slant isn't added to them unless the style says a slant. */
const LEANING = new Set(["italic", "italic-bold", "script", "script-bold"]);

const starts = (s: string) => s.replace(/(^|[\s(/-])(\p{Ll})/gu, (_, a: string, b: string) => a + b.toUpperCase());
const uppers = (s: string) => s.toUpperCase();

/** Letters joined to a figure are part of what it says ("123a", "PP/Co/45"), but for the ending of a count ("5th Lane"). */
const WITH_FIGURE = /[\p{L}\p{N}/-]*\p{N}[\p{L}\p{N}/-]*/gu;
const COUNT = /^\d+(?:st|nd|rd|th)$/i;
/** A unit after its figure: "6.00 m" is a length, "6.00 M" isn't. */
const UNIT = /(?<=\p{N} ?)(?:mm|cm|km|m²|m2|m|ha|ft|sq\. ?m)(?![\p{L}\p{N}])/gu;

/**
 * Words with their capitals changed, and nothing that identifies or measures: figures with letters, units and the parts given stay as
 * they're written, whatever is asked of the words round them.
 */
function cased(s: string, change: (words: string) => string, exact: readonly Part[]): string {
  const keep: Part[] = [...exact];
  for (const m of s.matchAll(WITH_FIGURE)) if (!COUNT.test(m[0])) keep.push([m.index, m.index + m[0].length]);
  for (const m of s.matchAll(UNIT)) keep.push([m.index, m.index + m[0].length]);
  let [out, at] = ["", 0];
  for (const [from, to] of keep.sort((a, b) => a[0] - b[0])) {
    if (to <= at) continue;
    const start = Math.max(from, at);
    out += change(s.slice(at, start)) + s.slice(start, to);
    at = to;
  }
  return out + change(s.slice(at));
}

export function dressFor(l: Lettering | undefined, style: ItemStyle, role: LetterRole): Dress {
  if (Object.keys(style).length === 0) return PLAIN;
  const face = faceById(l, style.face) ?? undefined;
  const look: Look = {
    ...(face ? { face } : {}),
    ...(style.wide !== undefined && style.wide !== 1 ? { wide: style.wide } : {}),
    ...(style.track ? { track: style.track } : {}),
    ...(style.pen !== undefined ? { pen: style.pen } : {}),
    ...(style.under ? { under: true } : {}),
    ...(style.hand ? { hand: style.hand } : {}),
  };
  const has = Object.keys(look).length > 0;
  const slant = style.slant ?? (face && LEANING.has(face.id) ? 0 : undefined);
  const exact = EXACT_ROLES.has(role);
  return {
    k: style.scale ?? 1,
    ...(style.scale !== undefined ? { fixed: true } : {}),
    gap: style.gap ?? 1,
    hidden: style.hidden === true,
    ...(has ? { look } : {}),
    put: {
      ...(has ? { look } : {}),
      ...(style.weight ? { weight: style.weight } : {}),
      ...(slant !== undefined ? { slant: slant === 0 ? undefined : slant } : {}),
      ...(style.color ? { color: style.color as SceneColor } : {}),
      ...(style.face === "mono" ? { font: "mono" as const } : {}),
    },
    say: exact || !style.case || style.case === "typed" ? same : ((change) => (s: string, parts: readonly Part[] = []) => cased(s, change, parts))(style.case === "upper" ? uppers : starts),
  };
}

/**
 * What a kind of words, and one piece of it, is styled as once everything that applies is put together: every word's style, then the
 * kind's whose piece it's in (`under`, for a small heading), then its own kind's, then the piece's own.
 */
export function styleOf(l: Lettering | undefined, role: LetterRole, key?: string, under: LetterRole | undefined = PART_OF[role]): ItemStyle {
  if (!l) return {};
  const own: ItemStyle | undefined = key ? l.items?.[key] : undefined;
  const kind = under ? over(over(l.base, l.roles?.[under]), l.roles?.[role]) : over(l.base, l.roles?.[role]);
  return over(kind, own as TextStyle | undefined) as ItemStyle;
}

const cache = new WeakMap<Lettering, Map<string, Dress>>();
/** The dress of a kind of words, or of one piece of it by the key its place is kept under. */
export function dress(l: Lettering | undefined, role: LetterRole, key?: string, under?: LetterRole): Dress {
  if (!l) return PLAIN;
  let m = cache.get(l);
  if (!m) cache.set(l, (m = new Map()));
  const id = `${role}|${under ?? ""}|${key && l.items?.[key] ? key : ""}`;
  let d = m.get(id);
  if (!d) m.set(id, (d = dressFor(l, styleOf(l, role, key, under ?? PART_OF[role]), role)));
  return d;
}

/** The most lines and curves a plan's letters may come to: more take a server or a phone too long to draw and to print. */
export const PARTS_MAX = 1_000_000;

/** What a plan's lettering comes to, as the lines and curves of every letter on its sheets. */
export function letterParts(pages: readonly { items: readonly SceneItem[] }[]): number {
  let n = 0;
  for (const p of pages) for (const i of p.items) if (i.kind === "text" && i.look?.face) n += partsIn(i.look.face, i.text);
  return n;
}

/** The lettering with the tables overleaf, or every word, back in the sheet's own font: for a plan whose letters are too many to draw. */
export function plainer(l: Lettering, which: "tables" | "all"): Lettering {
  if (which === "tables") return { ...l, roles: { ...l.roles, schedule: { ...l.roles?.schedule, face: "sheet" } } };
  const bare = <T extends TextStyle>(s: Record<string, T | undefined> | undefined) => Object.fromEntries(Object.entries(s ?? {}).map(([k, v]) => [k, v ? omit(v, "face") : v]));
  return { ...l, ...(l.base ? { base: omit(l.base, "face") } : {}), roles: bare(l.roles) as Lettering["roles"], items: bare(l.items) as Lettering["items"] };
}

/** Which kind of words a drawing's text is, by the thing it belongs to. Null for what isn't styled by kind (the north point). */
export function roleOfEntity(entity: string): LetterRole | null {
  const kind = entity.slice(0, Math.max(0, entity.indexOf(":")));
  switch (kind) {
    case "pt":
    case "fp":
      return "points";
    case "mark":
    case "feature":
      return "codes";
    case "leg":
      return "bearings";
    case "dim":
      return "dimensions";
    case "lot":
    case "lot-extent":
      return "lots";
    case "adjoining":
      return "adjoining";
    case "road":
    case "road-width":
    case "road-dir-0":
    case "road-dir-1":
      return "roads";
    case "own":
    case "text":
    case "strip":
    case "symw":
      return "words";
    default:
      return null;
  }
}

/** Where a text's own style is kept: a sheet part's under its piece's key, as its place is; anything else under its entity. */
export const styleKeyOf = (t: Pick<SceneText, "entity" | "offsetKey">): string | null => t.offsetKey ?? t.entity ?? null;

type QuadOf = (t: SceneText) => readonly (readonly [number, number])[];
type At = readonly [number, number];

/** The middle of some page points' box. */
function middle(points: readonly At[]): [number, number] {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

/** How a piece's lines are lined up: its own choice, else its kind's, on the kinds that have lines. */
function lineUp(l: Lettering, t: SceneText, key: string | null): "start" | "middle" | "end" | null {
  const at = t.role && isLetterRole(t.role) ? t.role : null;
  const role = at ? (PART_OF[at] ?? at) : null;
  return role && LINED_ROLES.has(role) ? (styleOf(l, role, key ?? undefined).align ?? null) : null;
}

/** The lines of a piece moved along themselves until their starts, middles or ends stand under one another. */
function aligned(items: readonly SceneItem[], l: Lettering): readonly SceneItem[] {
  if (![l.base, ...Object.values(l.roles ?? {}), ...Object.values(l.items ?? {})].some((s) => s?.align)) return items;
  const pieces = new Map<string, { how: "start" | "middle" | "end"; texts: SceneText[] }>();
  for (const i of items) {
    if (i.kind !== "text") continue;
    const key = styleKeyOf(i);
    const how = key ? lineUp(l, i, key) : null;
    if (key && how) pieces.set(key, { how, texts: [...(pieces.get(key)?.texts ?? []), i] });
  }
  const by = new Map<SceneText, number>();
  for (const { how, texts } of pieces.values()) {
    const rad = (texts[0]!.rotate * Math.PI) / 180;
    // Along the words, and down from line to line, in the words' own directions.
    const along = (t: SceneText) => t.x * Math.cos(rad) + t.y * Math.sin(rad) + fontStart(t);
    const down = (t: SceneText) => -t.x * Math.sin(rad) + t.y * Math.cos(rad);
    const lines: { at: number; texts: SceneText[]; from: number; to: number }[] = [];
    for (const t of texts) {
      const [v, a] = [down(t), along(t)];
      const b = a + advanceWidth(t.text, t.size, t.font, t.look);
      // A raised suffix belongs to the line it's raised on.
      const line = lines.find((x) => Math.abs(x.at - v) < t.size * 0.7);
      if (line) {
        line.texts.push(t);
        line.from = Math.min(line.from, a);
        line.to = Math.max(line.to, b);
      } else lines.push({ at: v, texts: [t], from: a, to: b });
    }
    if (lines.length < 2) continue;
    const [from, to] = [Math.min(...lines.map((x) => x.from)), Math.max(...lines.map((x) => x.to))];
    for (const x of lines) {
      const move = how === "start" ? from - x.from : how === "end" ? to - x.to : (from + to) / 2 - (x.from + x.to) / 2;
      for (const t of x.texts) by.set(t, move);
    }
  }
  if (by.size === 0) return items;
  return items.map((i) => {
    const move = i.kind === "text" ? by.get(i) : undefined;
    if (!move || i.kind !== "text") return i;
    const rad = (i.rotate * Math.PI) / 180;
    return { ...i, x: i.x + move * Math.cos(rad), y: i.y + move * Math.sin(rad) };
  });
}

/**
 * Pieces the surveyor turned, turned about their own middle once everything is laid out: all of a piece together (a lot's number with
 * its raised part, a label's lines, the Reference with its rule), so they keep to one another. Nothing but words turns on the drawing;
 * a sheet's piece turns whole.
 */
function turned(items: readonly SceneItem[], l: Lettering, quadOf: QuadOf): readonly SceneItem[] {
  const turns = new Map(Object.entries(l.items ?? {}).flatMap(([k, s]) => (s.turn !== undefined ? [[k, s.turn] as const] : [])));
  if (turns.size === 0) return items;
  const texts = new Map<string, SceneText[]>();
  for (const i of items) {
    if (i.kind !== "text") continue;
    const key = styleKeyOf(i);
    if (key && turns.has(key)) texts.set(key, [...(texts.get(key) ?? []), i]);
  }
  const plan = new Map<string, { by: number; about: [number, number] }>();
  for (const [key, ts] of texts) {
    const by = turns.get(key)! - ts[0]!.rotate;
    if (Math.abs(by % 360) > 1e-9) plan.set(key, { by, about: middle(ts.flatMap((t) => quadOf(t))) });
  }
  if (plan.size === 0) return items;
  return items.map((i) => {
    const key = i.kind === "text" ? styleKeyOf(i) : i.entity && plan.has(`sheet:${i.entity}`) ? `sheet:${i.entity}` : null;
    const t = key ? plan.get(key) : undefined;
    if (!t) return i;
    const rad = (t.by * Math.PI) / 180;
    const at = (x: number, y: number): [number, number] => [t.about[0] + (x - t.about[0]) * Math.cos(rad) - (y - t.about[1]) * Math.sin(rad), t.about[1] + (x - t.about[0]) * Math.sin(rad) + (y - t.about[1]) * Math.cos(rad)];
    if (i.kind === "text") {
      const [x, y] = at(i.x, i.y);
      return { ...i, x, y, rotate: Math.round(upright(i.rotate + t.by) * 1e6) / 1e6 };
    }
    if (i.kind === "path") return { ...i, points: i.points.map(([x, y]) => at(x, y)) };
    const [cx, cy] = at(i.cx, i.cy);
    return { ...i, cx, cy };
  });
}

/** An angle from -180 to 180. */
export const upright = (deg: number): number => {
  const a = ((deg % 360) + 360) % 360;
  return a > 180 ? a - 360 : a;
};

/** A drawing's or a sheet's pieces lined up and turned as the surveyor set them; the very same list when nothing is. */
export function arrange(items: SceneItem[], l: Lettering | undefined, quadOf: QuadOf): SceneItem[] {
  return l ? (turned(aligned(items, l), l, quadOf) as SceneItem[]) : items;
}
/** The same, put back in the list it came in. */
export function arrangeHere(items: SceneItem[], l: Lettering | undefined, quadOf: QuadOf): void {
  const next = arrange(items, l, quadOf);
  if (next === items) return;
  items.length = 0;
  for (const i of next) items.push(i);
}

/** Where words put on the paper by hand are kept: their place's and style's key. */
export const ownKey = (id: string) => `own:${id}`;

/** Words the surveyor put on the paper by hand, where they were put on the frame, each line under the last. */
export function ownWords(doc: Pick<SurveyDocument, "lettering" | "labelOffsets">, frame: { x: number; y: number; w: number; h: number }, plain: number, slant: number, quadOf: QuadOf): SceneItem[] {
  const out: SceneItem[] = [];
  for (const w of doc.lettering?.words ?? []) {
    const key = ownKey(w.id);
    const d = dress(doc.lettering, "words", key);
    if (d.hidden) continue;
    const size = plain * d.k;
    const o = doc.labelOffsets[key] ?? { dx: 0, dy: 0 };
    d.say(w.text).split("\n").forEach((line, i) => {
      if (line.trim()) out.push({ kind: "text", x: frame.x + w.x * frame.w + o.dx, y: frame.y + w.y * frame.h + o.dy + i * size * 1.35 * d.gap, text: line.trim(), size, weight: "regular", font: "sans", anchor: "start", rotate: 0, color: "ink", layer: "TITLE", entity: key, offsetKey: key, source: key, role: "words", ...(slant ? { slant } : {}), ...d.put });
    });
  }
  return arrange(out, doc.lettering, quadOf);
}

/** What a piece with a style of its own is, as a person would call it. */
export function pieceName(key: string): string {
  if (key.startsWith("sheet:")) return roleName(PART_ROLE[key.slice(6)] ?? "");
  if (key.startsWith("own:")) return "Words you added";
  const role = roleOfEntity(key);
  return role ? roleName(role) : "Words";
}
/** Which kind of words each movable piece of the sheet is. */
export const PART_ROLE: Readonly<Record<string, LetterRole>> = { surveyor: "surveyor", "plan-number": "plan-number", title: "title", region: "region", boundaries: "bounded", extent: "extent", dates: "dates", statement: "statement", signature: "signature", heading: "heading", scale: "scale", legend: "reference", notes: "notes" };

/** The kind of words a piece is, by the key its place and style are kept under; null for what takes no style. */
export function roleOfKey(key: string): LetterRole | null {
  if (key.startsWith("sheet:")) return PART_ROLE[key.slice(6)] ?? null;
  if (key.startsWith("own:")) return "words";
  return roleOfEntity(key);
}

/** Pieces that always print: without the scale or the heading of a planned division, a plan can be misread. */
export const ALWAYS_PRINTED: ReadonlySet<string> = new Set(["sheet:scale"]);

/** Whether the plan still has the thing a piece of words belongs to: a style kept for a lot since deleted says nothing. */
export function pieceThere(doc: SurveyDocument, key: string): boolean {
  const [kind, ...rest] = key.split(":");
  const id = rest.join(":");
  switch (kind) {
    case "sheet":
      return id in PART_ROLE;
    case "own":
      return (doc.lettering?.words ?? []).some((w) => w.id === id);
    case "lot":
    case "lot-extent":
      return doc.lots.some((l) => l.id === id);
    case "leg": {
      const lot = doc.lots.find((l) => l.id === rest[0]);
      return lot !== undefined && Number(rest[1]) < lot.points.length;
    }
    case "road":
    case "road-width":
    case "road-dir-0":
    case "road-dir-1":
      return doc.roads.some((r) => r.id === id);
    case "adjoining":
      return doc.adjoining.some((a) => a.id === id);
    case "feature":
      return doc.features.some((f) => f.id === id);
    case "text":
      return (doc.texts ?? []).some((t) => t.id === id);
    case "dim":
      return (doc.dimensions ?? []).some((x) => x.id === id);
    case "strip":
      return (doc.strips ?? []).some((x) => x.id === id);
    case "symw":
      return (doc.placedSymbols?.items ?? []).some((x) => x.id === id);
    default:
      return roleOfKey(key) !== null;
  }
}

/** The pieces the surveyor chose to leave off the sheet, by key. */
export const leftOffKeys = (doc: SurveyDocument): string[] => Object.entries(doc.lettering?.items ?? {}).flatMap(([key, s]) => (s.hidden && !ALWAYS_PRINTED.has(key) && pieceThere(doc, key) ? [key] : []));

/** The pieces of the title block the panel layout has too, lettered and left off there as on the classic one. Its other rows are its own. */
const PANEL_PIECES: ReadonlySet<string> = new Set(["plan-number", "title", "extent", "boundaries", "legend", "dates"].map((p) => `sheet:${p}`));

/** What the surveyor chose to leave off the sheet, by kind with how many: only what the layout in use would print. */
export function leftOff(doc: SurveyDocument | null): [string, number][] {
  const out = new Map<string, number>();
  const classic = doc?.settings.template === "classic";
  for (const key of doc ? leftOffKeys(doc).filter((k) => classic || !k.startsWith("sheet:") || PANEL_PIECES.has(k)) : []) out.set(pieceName(key), (out.get(pieceName(key)) ?? 0) + 1);
  return [...out];
}
