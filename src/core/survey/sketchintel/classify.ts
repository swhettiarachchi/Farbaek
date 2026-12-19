/**
 * What a sketch's line, symbol or area is, from what is written at it and how it is drawn (stage 241, ADR 0249). Tested rules only:
 * a code in the plan's code library first (MW is the library's masonry wall), then words in English and Sinhala, then how the line is
 * drawn, which is weaker evidence and said to be. Nothing written is changed: the label is kept as written beside its reading.
 */
import { codeBase, codeOf, lookupCode, type CodeEntry } from "../codes";
import type { DrawingFeature } from "../document";
import { sinhalaEntry } from "../sinhala-codes";
import type { SketchLineStyle, SketchSymbolKind } from "./drawing";

/** "building" is a wall of a building: a line with a building's code (P, Permanent Building), drawn as a line like any other. */
export const LINE_KINDS = ["wall", "fence", "drain", "road", "gate", "building", "line"] as const;
export type LineKind = (typeof LINE_KINDS)[number];

export interface LineClass {
  kind: LineKind;
  /** The library entry the label names, when it names one. */
  code: CodeEntry | null;
  /** Why, in a phrase. */
  why: string;
  /** False when only the way it's drawn says what it is. */
  fromWriting: boolean;
  /** Set when the surveyor's own habit says what a line drawn this way is (stage 298): their word, so nothing is asked. */
  fromHabit?: boolean;
}

/**
 * A surveyor's sketch habit (stage 298, ADR 0304): a line drawn this way, with nothing written along it, is this code on their sketches.
 * Or (stage 330, ADR 0333) a small box drawn at a point with nothing written at it, a post as the reader calls it, is this mark: a
 * practising surveyor draws a concrete post so, for his own convenience, where the standard is a dot with CP beside it.
 */
export interface SketchHabit {
  style: HabitStyle;
  code: string;
}

/** The ways of drawing a line a habit can be said for: double, with x marks, or hatched (short marks across it, stage 301); and a box (stage 330). */
export const HABIT_STYLES = ["double", "crossed", "hatched", "box"] as const;
export type HabitStyle = (typeof HABIT_STYLES)[number];
export const isHabitStyle = (style: string): style is HabitStyle => (HABIT_STYLES as readonly string[]).includes(style);

/**
 * The kinds a habit for a style may name: walls for a double line; fences for a line with x marks, as wire fences are drawn, or a
 * building's walls, which some surveyors hatch (stage 298, the owner's word for their father's sketches).
 */
export const HABIT_KINDS: Record<SketchHabit["style"], readonly LineKind[]> = { double: ["wall"], crossed: ["fence", "building"], hatched: ["building", "wall"], box: [] };

/** What a habit for a style may be, said: "a wall", "a fence or a building's wall". */
export const HABIT_TAKES: Record<SketchHabit["style"], string> = { double: "a wall", crossed: "a fence or a building's wall", hatched: "a building's wall or a wall", box: "a post" };

/** How a style is said: "a double line", "a line with x marks". */
export const STYLE_WORDS: Record<SketchHabit["style"], string> = { double: "a double line", crossed: "a line with x marks", hatched: "a hatched line", box: "a post's mark at a point, with nothing written at it," };

/**
 * Whether a code list entry is one a habit for this style may name: a line or an outline of a kind the style is drawn for; for a box, a
 * mark that names a post (CP, EP, TP on the common list).
 */
const habitFits = (style: SketchHabit["style"], c: CodeEntry) =>
  style === "box" ? c.kind === "mark" && /\bpost\b/i.test(c.meaning) : (c.kind === "line" || c.kind === "outline") && HABIT_KINDS[style].includes(kindOfEntry(c));

/**
 * The codes a habit for this style may name (stage 298): the code list's lines and outlines of the kinds the style is drawn for (walls for a
 * double line; fences or a building for x marks), the ones written most on this sketch first, at most three, with the first of each kind
 * among them so a building isn't crowded out by fences.
 */
export function habitChoices(style: SketchHabit["style"], codes: readonly CodeEntry[], written: readonly string[], limit = 3): CodeEntry[] {
  const count = (c: CodeEntry) => written.filter((w) => entryOf(w.trim(), codes)?.code === c.code).length;
  const fitting = codes
    .filter((c) => habitFits(style, c))
    .map((c, i) => ({ c, n: count(c), i }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((x) => x.c);
  const chosen = new Set(HABIT_KINDS[style].flatMap((k) => fitting.filter((c) => kindOfEntry(c) === k).slice(0, 1)).slice(0, limit));
  for (const c of fitting) if (chosen.size < limit) chosen.add(c);
  return fitting.filter((c) => chosen.has(c));
}

/**
 * The code list's line or outline a habit names, of the kind its style is drawn for (MW the masonry wall, never MW the mark on a wall), or
 * null when this list has none: a habit carried onto a plan with another list does nothing there, and isn't said to.
 */
export function habitEntry(habit: SketchHabit, codes: readonly CodeEntry[]): CodeEntry | null {
  return codes.find((c) => c.code === habit.code && habitFits(habit.style, c)) ?? null;
}

/** "a masonry wall", "an iron fence": a code's meaning as a thing a line is. */
export const asThing = (meaning: string) => `${/^[aeiou]/i.test(meaning.trim()) ? "an" : "a"} ${meaning.trim().toLowerCase()}`;

/** What a line with this code is, said: "a masonry wall", or for a building's code "a wall of a permanent building". */
export const lineThing = (entry: CodeEntry) => (kindOfEntry(entry) === "building" ? `a wall of ${asThing(entry.meaning)}` : asThing(entry.meaning));

/** A habit as the surveyor said it: "a double line is a masonry wall (MW)", "a line with x marks is a wall of a permanent building (P)". */
export const habitSaid = (style: SketchHabit["style"], entry: CodeEntry) => `${STYLE_WORDS[style]} is ${lineThing(entry)} (${entry.code})`;

/** Words that name a kind of line, in English and Sinhala, tried in this order. */
const WORDS: { kind: LineKind; re: RegExp; why: string }[] = [
  // A road's name: "Temple Mawatha", "2nd Lane", "Station Road", or a name run together with an abbreviated Mawatha ("templemw2").
  // "Mw." needs its own pattern: a word boundary can't follow the dot.
  { kind: "road", re: /\b(road|rd|lane|mawatha|path|street|avenue|veediya|para)\b|[a-z]{3,}\s+mw\.?(?=\s|\d|$)|[a-z]{3,}mw\s?\d|(?:^|\s)(?:පාර|මාවත|වීදිය|පටු\s*මඟ)(?:\s|$)/i, why: "it names a road" },
  // A gate is an opening in the boundary, between its two posts: part of the lot's side, never a road.
  { kind: "gate", re: /\b(gate|gateway)\b|ගේට්ටු/i, why: "it names a gate, an opening in the boundary" },
  { kind: "drain", re: /\b(drain|canal|ela|ditch|culvert|gutter)\b|කාණු|ඇළ/i, why: "it names a drain" },
  { kind: "fence", re: /\b(fence|wire|barbed|hedge)\b|වැට/i, why: "it names a fence" },
  { kind: "wall", re: /\b(wall|parapet)\b|බිත්ති|තාප්ප/i, why: "it names a wall" },
];

/** A library entry's kind of line, from its meaning. */
export function kindOfEntry(e: CodeEntry): LineKind {
  const m = e.meaning.toLowerCase();
  if (/\bwall\b/.test(m)) return "wall";
  // A building's outline code on a line is a wall of that building (P, Permanent Building), never a free-standing wall.
  if (e.kind === "outline" && /\bbuilding\b/.test(m)) return "building";
  if (/\b(fence|hedge)\b/.test(m)) return "fence";
  if (/\b(drain|ditch|canal)\b/.test(m)) return "drain";
  if (/\b(road|tar edge|edge)\b/.test(m)) return "road";
  return "line";
}

/**
 * A label that is one code, or a numbered string of one (MW, MW2): the library's entry for it, or null. A Survey Department's Sinhala code
 * (කවැ) is the list's entry of its meaning (stage 329).
 */
function entryOf(label: string, codes: readonly CodeEntry[]): CodeEntry | null {
  const word = codeOf(label);
  if (!word || word !== label.trim()) return null;
  return lookupCode(codes, word) ?? (codeBase(word) !== word ? lookupCode(codes, codeBase(word)) : null) ?? sinhalaEntry(word, codes)?.entry ?? null;
}

/**
 * Why a written code is the list's entry: "WF is the code list's wire fence", or for a Sinhala code "කවැ is the Survey Department's
 * Sinhala code for a wire fence, WF in the code list".
 */
function codeWhy(t: string, entry: CodeEntry): string {
  const si = sinhalaEntry(t, [entry]);
  return si?.entry ? `${t} is the Survey Department's Sinhala code for ${asThing(si.official.meaning)}, ${entry.code} in the code list` : `${t} is the code list's ${entry.meaning.toLowerCase()}`;
}

/** A Survey Department's Sinhala code the list has no code of its meaning for, said: never drawn as another code. */
function sinhalaUnknown(t: string, codes: readonly CodeEntry[]): string | null {
  const si = sinhalaEntry(t, codes);
  return si && !si.entry ? `"${t}" is the Survey Department's Sinhala code for ${asThing(si.official.meaning)} (${si.official.code}), which the code list doesn't have` : null;
}

export function classifyLine(label: string, style: SketchLineStyle, codes: readonly CodeEntry[], habits: readonly SketchHabit[] = []): LineClass {
  const t = label.trim();
  const entry = t ? entryOf(t, codes) : null;
  if (entry && (entry.kind === "line" || entry.kind === "outline")) return { kind: kindOfEntry(entry), code: entry, why: codeWhy(t, entry), fromWriting: true };
  for (const w of WORDS) if (t && w.re.test(t)) return { kind: w.kind, code: null, why: w.why, fromWriting: true };
  // A Department's Sinhala code the list has no code for (මාතා, a boundary wall): what it is, as a word for it would say, with no code.
  const si = t ? sinhalaEntry(t, codes) : null;
  if (si && !si.entry && (si.official.kind === "line" || si.official.kind === "outline")) {
    const kind = kindOfEntry({ code: si.official.code, meaning: si.official.meaning, kind: si.official.kind, line: "solid", legend: true });
    // A kind Farbaek draws (a wall, a fence, a drain) is settled by it; any other (a channel, a ridge, a curb) is asked about.
    return { kind, code: null, why: sinhalaUnknown(t, codes)!, fromWriting: kind !== "line" };
  }
  // Nothing written along it, and the surveyor has said what a line drawn this way is on their sketches (stage 298): their word.
  const habit = !t && isHabitStyle(style) ? habits.find((h) => h.style === style) : undefined;
  const own = habit ? habitEntry(habit, codes) : null;
  if (habit && own) return { kind: kindOfEntry(own), code: own, why: `it's drawn as ${STYLE_WORDS[habit.style]}, which is ${lineThing(own)} (${own.code}) on your sketches, as you said`, fromWriting: false, fromHabit: true };
  if (style === "double") return { kind: "wall", code: null, why: "it's drawn as a double line, as walls are, with nothing written along it", fromWriting: false };
  if (style === "crossed") return { kind: "fence", code: null, why: "it's drawn with x marks along it, as wire fences are, with nothing written along it", fromWriting: false };
  return { kind: "line", code: null, why: t ? `"${t}" isn't a code in the code list or a word Farbaek knows` : "nothing is written along it", fromWriting: false };
}

/** The drawing layer a kind of line goes on. */
export const LAYER_OF: Record<LineKind, DrawingFeature["layer"]> = { wall: "WALLS", fence: "FENCES", drain: "DRAINS", road: "ROADS", gate: "FENCES", building: "BUILDINGS", line: "BUILDINGS" };

/**
 * Words that name each kind of symbol, in English and Sinhala: a well (ළිඳ), a tree (ගස), a post (කණුව), a gate (ගේට්ටුව), a boundary stone
 * (මායිම් ගල, stage 329).
 */
const KIND_WORDS: Record<SketchSymbolKind, RegExp | null> = {
  well: /\bwell\b|ළිඳ/i,
  tree: /\btree\b|(?:^|\s)ගස(?:\s|$)/i,
  post: /\bpost\b|කණුව/i,
  gate: /\bgate\b|ගේට්ටු/i,
  // A boundary stone, never any stone: the Survey Department's list has a station on a sunk stone (stnss), which isn't one.
  stone: /\bboundary\s+stone\b|මායිම්\s*ගල/i,
  other: null,
};

/** Whether a symbol's label is a word for its kind ("well", "ළිඳ"). */
export const namesKind = (kind: SketchSymbolKind, label: string) => Boolean(KIND_WORDS[kind]?.test(label));

/**
 * The code list's entry for a symbol: by its label as a code, else the library's only symbol or mark whose meaning names the kind
 * (Well). When more than one does (a post: concrete, electric, wooden…), none is chosen: `candidates` says which could be.
 */
export function symbolEntry(
  kind: SketchSymbolKind,
  label: string,
  codes: readonly CodeEntry[],
  habits: readonly SketchHabit[] = [],
): { entry: CodeEntry | null; fromLabel: boolean; candidates: CodeEntry[]; fromHabit?: true } {
  const byLabel = label.trim() ? entryOf(label.trim(), codes) : null;
  if (byLabel && (byLabel.kind === "symbol" || byLabel.kind === "mark")) return { entry: byLabel, fromLabel: true, candidates: [byLabel] };
  const word = KIND_WORDS;
  const re = word[kind];
  const candidates = re ? codes.filter((c) => (c.kind === "symbol" || c.kind === "mark") && re.test(c.meaning)) : [];
  // A box with a dot inside and nothing naming it (stage 331): a read of a photo can't reliably see the dot, and on the owner's second real
  // job it called plain boxes, the surveyor's concrete posts, boundary stones. Never drawn as one by its shape alone: only its writing, a
  // code above or words for a boundary stone, names it. With nothing at all written at it, the surveyor's own habit for a plain box does,
  // as a read that saw no dot would have.
  if (kind === "stone" && !namesKind("stone", label)) {
    const h = label.trim() ? undefined : habits.find((x) => x.style === "box");
    const own = h ? habitEntry(h, codes) : null;
    return own ? { entry: own, fromLabel: false, candidates: [own], fromHabit: true } : { entry: null, fromLabel: false, candidates };
  }
  // A small box with nothing written at it, which the surveyor said is one post on their sketches (stage 330): their word. Never a box
  // with a dot inside (a boundary stone), nor one with anything written at it.
  if (kind === "post" && !label.trim() && candidates.length !== 1) {
    const h = habits.find((x) => x.style === "box");
    const own = h ? habitEntry(h, codes) : null;
    if (own) return { entry: own, fromLabel: false, candidates: [own], fromHabit: true };
  }
  return { entry: candidates.length === 1 ? candidates[0]! : null, fromLabel: false, candidates };
}

export type AreaKind = "building" | "lot" | "road" | "land";

/** The code list's only outline whose meaning is a building (the common list's P, Permanent Building), or null when none or several are. */
export function buildingEntry(codes: readonly CodeEntry[]): CodeEntry | null {
  const found = codes.filter((c) => c.kind === "outline" && /\bbuilding\b/i.test(c.meaning));
  return found.length === 1 ? found[0]! : null;
}

/** Whether writing names a gate (gate, ගේට්ටුව). */
export const isGateWord = (text: string) => /\b(gate|gateway)\b|ගේට්ටු/i.test(text.trim());

/** A road's name written in an area: English, an abbreviated Mawatha, or Sinhala (පාර, මාවත, වීදිය, පටු මඟ). */
const ROAD_NAME = /(?:^|\s)(?:road|rd|lane|mawatha|street|avenue|veediya|para|path|mw)\.?(?:\s+(?:no\.?\s*)?\d+[a-z]?)?$|(?:^|\s)(?:පාර|මාවත|වීදිය|පටු\s*මඟ)(?:\s+\d+)?$/i;
/** Writing about someone's land or a lot, which may name the road beside it: never a road's name. */
const LAND_WORDS = /^(?:land|lands|property|premises|lot)\b|\b(?:land of|claimed by|owned by|property of)\b|ඉඩම/i;

/** Whether writing is a road's name: it ends in a road word (Temple Road, 2nd Lane, පන්සල පාර), and isn't about someone's land. */
export const isRoadName = (text: string) => ROAD_NAME.test(text.trim()) && !LAND_WORDS.test(text.trim());

/** What a labelled area is: a building (P, house), a lot (its letter, or "lot X"), a road (its name), or someone's land (any other writing). */
export function classifyArea(label: string, codes: readonly CodeEntry[]): { kind: AreaKind; name: string; code: CodeEntry | null; why: string } {
  const t = label.trim();
  const entry = entryOf(t, codes);
  if (entry && entry.kind === "outline") return { kind: "building", name: t, code: entry, why: codeWhy(t, entry) };
  // A Department's Sinhala code for a building the list has no code for (තා, a temporary building, where T is a toilet): a building.
  const building = sinhalaEntry(t, codes);
  if (building && !building.entry && building.official.kind === "outline") return { kind: "building", name: t, code: null, why: sinhalaUnknown(t, codes)! };
  // Never writing about someone's land ("Land of NHDA", "Home garden of …"): a building's word inside it names the land, not a building.
  if (!LAND_WORDS.test(t) && /\b(house|building|bldg|shop|shed)\b|ගෙය|ගෙදර|නිවස|ගොඩනැගිල්ල/i.test(t)) return { kind: "building", name: t, code: null, why: "it names a building" };
  if (isRoadName(t)) return { kind: "road", name: t, code: null, why: "it names a road" };
  // "Lot 12", "lot 3A", "Lot B": a lot by name. A single letter ("B") is a lot too, even where it's also a mark's or symbol's code: only
  // an outline's code (P, a building) is read as the outline, above. A longer code (MW, CP2) written in an area isn't a lot's name.
  const named = /^lot\s+(\d{1,4}[A-Z]?|[A-Z]{1,2}\d{0,3})$/i.exec(t);
  if (named) return { kind: "lot", name: named[1]!.toUpperCase(), code: null, why: "it names a lot" };
  const letter = /^([A-Z]{1,2}\d{0,3})$/i.exec(t);
  if (letter && (t.length === 1 || !entry)) return { kind: "lot", name: letter[1]!.toUpperCase(), code: null, why: "a letter alone marks a lot" };
  return { kind: "land", name: t, code: null, why: "other writing in an area, such as an owner's name" };
}
