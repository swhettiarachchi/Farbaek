/**
 * Changing a plan's lettering (stage 371, ADR 0379): the one set of operations the editor's controls and the assistant both use, so a
 * change asked for in words is the change the panel makes.
 *
 * Every operation returns a new document and says in plain words what it left alone and why. None of them touches a point, a lot, a
 * measurement or any of the survey's words: only `lettering` and, for moving, `labelOffsets`, which holds where words are written and
 * nothing that was measured.
 */
import type { SurveyDocument } from "../document";
import { offsetKeyOf } from "../sheet/entities";
import { advanceWidth, fontStart, type SceneItem, type SceneText } from "../sheet/scene";
import { pieceFrame } from "./drawn";
import { ALWAYS_PRINTED, ownKey, pieceName, pieceThere, roleOfKey, styleKeyOf, styleOf, upright } from "./dress";
import { lineSegments, nearestLine } from "../symbols/placed";
import type { LetterDo } from "./words";
import { penFor } from "./face";
import { CAP } from "./look";
import { EXACT_ROLES, FACES_MAX, ITEMS_MAX, LINED_ROLES, LETTER_ROLES, OWN_WORDS_MAX, PART_OF, STYLE_KEYS, STYLE_LIMITS, isLetterRole, omit, over, roleName, tidy, type ItemStyle, type Lettering, type LetteringStyles, type LetterRole, type OwnWords, type TextStyle } from "./style";

/** What a change is made to: every word, a kind of words, or one piece by the key its place is kept under. */
export type LetterTarget = { kind: "all" } | { kind: "role"; role: LetterRole } | { kind: "item"; key: string };
/** A change: what's set to a value, and, with null, what goes back to what applies without it. */
export type StylePatch = { [K in keyof ItemStyle]?: ItemStyle[K] | null };
/** A change from what each is now: taller by a factor, leaning by some degrees. */
export interface StyleShift {
  scale?: number;
  wide?: number;
  pen?: number;
  gap?: number;
  /** Added to the letter spacing, ems. */
  track?: number;
  /** Added to the lean, degrees. */
  slant?: number;
  /** Added to the angle, degrees clockwise. */
  turn?: number;
}

export interface LetterChange {
  document: SurveyDocument;
  changed: boolean;
  /** What was left as it was, and why. */
  left: string[];
}

const limit = (v: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, v));
const tidyNumber = (v: number) => Math.round(v * 1000) / 1000;

/** The kind a target's words are, or null for every word. */
export const roleOfTarget = (t: LetterTarget): LetterRole | null => (t.kind === "all" ? null : t.kind === "role" ? t.role : roleOfKey(t.key));

/** The document with another lettering: nothing kept for pieces that are gone, and none at all when nothing is set. */
export function withLettering(doc: SurveyDocument, l: Lettering): SurveyDocument {
  const next = { ...doc };
  delete next.lettering;
  const full: SurveyDocument = { ...next, lettering: l };
  const items = l.items ? Object.fromEntries(Object.entries(l.items).filter(([k]) => pieceThere(full, k))) : undefined;
  const t = tidy({ ...l, ...(items ? { items } : {}) });
  return t ? { ...next, lettering: t } : next;
}

const done = (doc: SurveyDocument, l: Lettering, left: string[] = []): LetterChange => {
  const document = withLettering(doc, l);
  return { document, changed: JSON.stringify(document.lettering ?? null) !== JSON.stringify(doc.lettering ?? null), left: [...new Set(left)] };
};
const copyOf = (doc: SurveyDocument): Lettering => structuredClone(doc.lettering ?? {});

/** What of a change a target can take, and why the rest isn't for it. */
function allowed<T extends StylePatch>(t: LetterTarget, patch: T, left: string[]): T {
  const role = roleOfTarget(t);
  const out = { ...patch };
  const name = t.kind === "item" ? pieceName(t.key) : role ? roleName(role) : "Words";
  if (role && EXACT_ROLES.has(role) && out.case && out.case !== "typed") {
    delete out.case;
    left.push(`${name}: capitals stay as they are, since they're part of what the words say.`);
  }
  if (role && out.align && !LINED_ROLES.has(PART_OF[role] ?? role)) {
    delete out.align;
    left.push(`${name}: these aren't lines under one another, so they can't be lined up.`);
  }
  if (t.kind !== "item" && (out.turn !== undefined || out.hidden !== undefined)) {
    delete out.turn;
    delete out.hidden;
    left.push(`${name}: choose single pieces to turn them or leave them off.`);
  }
  if (t.kind === "item" && out.hidden && ALWAYS_PRINTED.has(t.key)) {
    delete out.hidden;
    left.push("The scale is always printed: without it the plan can't be read.");
  }
  return out;
}

const merged = (style: ItemStyle | undefined, patch: StylePatch): ItemStyle => {
  const out: Record<string, unknown> = { ...style };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (v === null) delete out[k];
    else out[k] = v;
  }
  return out as ItemStyle;
};

/** A style's own setting of these names taken off, for a change that is to reach everything under it. */
const without = (style: TextStyle | undefined, keys: readonly string[]): TextStyle => Object.fromEntries(Object.entries(style ?? {}).filter(([k]) => !keys.includes(k))) as TextStyle;

/**
 * Sets how words look. Changing every word also changes the kinds and pieces that had a setting of their own for the same thing, since
 * "every" means every; changing a kind leaves pieces set apart by hand, unless `through` says they follow.
 */
export function setStyle(doc: SurveyDocument, targets: readonly LetterTarget[], patch: StylePatch, options: { through?: boolean } = {}): LetterChange {
  const l = copyOf(doc);
  const left: string[] = [];
  for (const t of targets) {
    const p = allowed(t, patch, left);
    const keys = Object.keys(p).filter((k) => p[k as keyof StylePatch] !== undefined);
    if (keys.length === 0) continue;
    if (t.kind === "all") {
      l.base = merged(l.base, p) as TextStyle;
      for (const [r, s] of Object.entries(l.roles ?? {})) l.roles![r as LetterRole] = without(s, keys);
      for (const [k, s] of Object.entries(l.items ?? {})) l.items![k] = without(s as TextStyle, keys) as ItemStyle;
    } else if (t.kind === "role") {
      l.roles = { ...l.roles, [t.role]: merged(l.roles?.[t.role], p) as TextStyle };
      if (options.through) for (const [k, s] of Object.entries(l.items ?? {})) if (roleOfKey(k) === t.role) l.items![k] = without(s as TextStyle, keys) as ItemStyle;
    } else {
      if (!pieceThere(doc, t.key)) {
        left.push("Some of these words aren't on the plan any more.");
        continue;
      }
      if (!l.items?.[t.key] && Object.keys(l.items ?? {}).length >= ITEMS_MAX) {
        left.push(`At most ${ITEMS_MAX} pieces can have a style of their own: set the kind of words instead.`);
        continue;
      }
      l.items = { ...l.items, [t.key]: merged(l.items?.[t.key], p) };
    }
  }
  return done(doc, l, left);
}

/** What a plan's sheets draw: for a change that depends on how tall words are printed now, and what they come to. */
export type Compose = (doc: SurveyDocument) => readonly SceneItem[];

/** The largest size a piece's words are drawn at: a lot's letter, not the figure raised beside it. */
export const sizeOfPiece = (items: readonly SceneItem[], key: string): number | null => {
  const sizes = items.flatMap((i) => (i.kind === "text" && offsetKeyOf(i) === key ? [i.size] : []));
  return sizes.length ? Math.max(...sizes) : null;
};
/** The largest size a kind's words are drawn at, or a piece's; null for every word, and for words the sheet doesn't have. */
export const sizeOfTarget = (items: readonly SceneItem[], t: LetterTarget): number | null => {
  if (t.kind === "item") return sizeOfPiece(items, t.key);
  if (t.kind === "all") return null;
  const sizes = items.flatMap((i) => (i.kind === "text" && i.role === t.role ? [i.size] : []));
  return sizes.length ? Math.max(...sizes) : null;
};

const scaleOf = (doc: SurveyDocument, t: LetterTarget): number => {
  const role = roleOfTarget(t);
  return (role ? styleOf(doc.lettering, role, t.kind === "item" ? t.key : undefined).scale : doc.lettering?.base?.scale) ?? 1;
};

/** What a target's words are called at the start of a sentence. */
const nameOf = (t: LetterTarget): string => (t.kind === "item" ? pieceName(t.key) : t.kind === "role" ? roleName(t.role) : "Words");

/**
 * Words brought to the sizes they're to be printed at, mm. The sheet enlarges lettering nobody set when it has room, so a share of the
 * height isn't known until it's laid out: what it comes to is looked at and put right, at most three times.
 */
function toSizes(doc: SurveyDocument, wanted: readonly { t: LetterTarget; size: number; now: number }[], compose: Compose): SurveyDocument {
  let next = doc;
  let todo = wanted.filter((w) => w.size > 0 && w.now > 0);
  for (let i = 0; i < 3 && todo.length > 0; i++) {
    for (const w of todo) next = setStyle(next, [w.t], { scale: tidyNumber(limit((scaleOf(next, w.t) * w.size) / w.now, STYLE_LIMITS.scale)) }).document;
    if (i === 2) break;
    const items = compose(next);
    todo = todo.flatMap((w) => {
      const now = sizeOfTarget(items, w.t);
      return now && Math.abs(now / w.size - 1) > 0.004 ? [{ ...w, now }] : [];
    });
  }
  return next;
}

/**
 * Words that can't be made as tall or as low as asked: from 0.4 to 3 times the sheet's own height is as far as they go. They're left as
 * they are, and what they can be is said, so nothing is ever said to be printed at a height it isn't.
 */
function outOfReach(doc: SurveyDocument, t: LetterTarget, size: number, now: number): string | null {
  const own = now / scaleOf(doc, t);
  const [low, high] = STYLE_LIMITS.scale.map((s) => own * s * CAP) as [number, number];
  const want = size * CAP;
  if (want <= high * 1.005 && want >= low * 0.995) return null;
  const said = (v: number) => Number(v.toFixed(1));
  return `${nameOf(t)}: on this sheet they can be printed from ${said(low)} to ${said(high)} mm high, so ${said(want)} mm wasn't set.`;
}

/** Sets how tall the capitals are printed, mm: what a surveyor means by a text's height. */
export function setHeight(doc: SurveyDocument, targets: readonly LetterTarget[], capMm: number, compose: Compose): LetterChange {
  const items = compose(doc);
  const left: string[] = [];
  const wanted = targets.flatMap((t) => {
    const now = sizeOfTarget(items, t);
    const far = now === null ? null : outOfReach(doc, t, capMm / CAP, now);
    if (now === null) left.push(t.kind === "all" ? "Every word at one height would lose the headings: choose a kind of words." : "Those words aren't on the sheet, so their height can't be measured.");
    else if (far) left.push(far);
    return now === null || far ? [] : [{ t, size: capMm / CAP, now }];
  });
  const document = toSizes(doc, wanted, compose);
  return { document, changed: JSON.stringify(document.lettering ?? null) !== JSON.stringify(doc.lettering ?? null), left: [...new Set(left)] };
}

/** One style changed from what applies to it now, its height aside. */
function shifted(now: ItemStyle, by: StyleShift, size: number, turnNow: number): StylePatch {
  const out: StylePatch = {};
  if (by.wide) out.wide = tidyNumber(limit((now.wide ?? 1) * by.wide, STYLE_LIMITS.wide));
  if (by.gap) out.gap = tidyNumber(limit((now.gap ?? 1) * by.gap, STYLE_LIMITS.gap));
  if (by.track) out.track = tidyNumber(limit((now.track ?? 0) + by.track, STYLE_LIMITS.track));
  if (by.slant) out.slant = tidyNumber(limit((now.slant ?? 0) + by.slant, STYLE_LIMITS.slant));
  if (by.turn) out.turn = tidyNumber(upright((now.turn ?? turnNow) + by.turn));
  if (by.pen) {
    // The sheet's own font has no pen: it's heavier in bold, and lighter without.
    if (!now.face || now.face === "sheet" || now.face === "mono") out.weight = by.pen > 1 ? "bold" : "regular";
    else out.pen = tidyNumber(limit(penFor(size, now.pen !== undefined ? { pen: now.pen } : undefined, now.weight ?? "regular") * by.pen, STYLE_LIMITS.pen));
  }
  return out;
}

/** Kinds that follow the piece they're in until they're set apart: a change to every word reaches them through it. */
const FOLLOWING: ReadonlySet<LetterRole> = new Set(["surveyor-name", "subheading"]);

/**
 * Changes how words look from what they are now: taller, narrower, heavier, turned a little. What was set apart under the target moves
 * with it, so "every word larger" keeps the headings larger than the notes. Heights are changed from what's printed.
 */
export function shiftStyle(doc: SurveyDocument, targets: readonly LetterTarget[], by: StyleShift, compose: Compose): LetterChange {
  let next = doc;
  const left: string[] = [];
  const l = doc.lettering;
  const items = compose(doc);
  const sizes: { t: LetterTarget; size: number; now: number }[] = [];
  const set = (t: LetterTarget, patch: StylePatch) => {
    if (Object.keys(patch).length === 0) return;
    const r = setStyle(next, [t], patch);
    next = r.document;
    left.push(...r.left);
  };
  // What's asked in one step goes as far as it can, and where it stops is said.
  const stopped = (t: LetterTarget, name: "scale" | "wide", from: number, by: number) => {
    const [min, max] = STYLE_LIMITS[name];
    if (from * by > max * 1.005) left.push(`${nameOf(t)}: that's as ${name === "scale" ? "tall" : "wide"} as they go.`);
    else if (from * by < min * 0.995) left.push(`${nameOf(t)}: that's as ${name === "scale" ? "low" : "narrow"} as they go.`);
  };
  const taller = (t: LetterTarget) => {
    if (!by.scale) return;
    stopped(t, "scale", scaleOf(doc, t), by.scale);
    const now = sizeOfTarget(items, t);
    if (now) sizes.push({ t, size: now * by.scale, now });
    else set(t, { scale: tidyNumber(limit(scaleOf(doc, t) * by.scale, STYLE_LIMITS.scale)) });
  };
  for (const t of targets) {
    if (t.kind === "item") {
      const drawn = items.find((i): i is SceneText => i.kind === "text" && offsetKeyOf(i) === t.key);
      const now = styleOf(l, roleOfKey(t.key) ?? "words", t.key);
      set(t, shifted(now, by, drawn?.size ?? 2.5, drawn?.rotate ?? 0));
      if (by.wide) stopped(t, "wide", now.wide ?? 1, by.wide);
      taller(t);
      continue;
    }
    // Every kind it covers, each from its own size: one factor on the base alone wouldn't reach a kind with a size of its own.
    const roles = t.kind === "role" ? [t.role] : LETTER_ROLES.map((r) => r.id);
    const own = (s: object | undefined, patch: StylePatch) => Object.fromEntries(Object.entries(patch).filter(([name]) => (s as Record<string, unknown> | undefined)?.[name] !== undefined)) as StylePatch;
    for (const r of roles) {
      const target: LetterTarget = { kind: "role", role: r };
      const patch = shifted(styleOf(l, r), by, sizeOfTarget(items, target) ?? 2.5, 0);
      const follows = t.kind === "all" && FOLLOWING.has(r);
      set(target, follows ? own(l?.roles?.[r], patch) : patch);
      if (by.wide && !follows && t.kind === "role") stopped(target, "wide", styleOf(l, r).wide ?? 1, by.wide);
      if (!follows || l?.roles?.[r]?.scale !== undefined) taller(target);
    }
    for (const [k, s] of Object.entries(l?.items ?? {})) {
      const r = roleOfKey(k);
      if (!r || !roles.includes(r)) continue;
      const target: LetterTarget = { kind: "item", key: k };
      set(target, own(s, shifted(styleOf(l, r, k), by, sizeOfPiece(items, k) ?? 2.5, 0)));
      if (s.scale !== undefined) taller(target);
    }
  }
  next = toSizes(next, sizes, compose);
  return { document: next, changed: JSON.stringify(next.lettering ?? null) !== JSON.stringify(doc.lettering ?? null), left: [...new Set(left)] };
}

/** Takes the styles off: a piece's own, a kind's, or everything set on the plan (words added by hand stay). */
export function clearStyle(doc: SurveyDocument, targets: readonly LetterTarget[]): LetterChange {
  const l = copyOf(doc);
  for (const t of targets) {
    if (t.kind === "all") {
      delete l.base;
      delete l.roles;
      delete l.from;
      // What's left off the sheet stays off: that isn't how words look.
      l.items = Object.fromEntries(Object.entries(l.items ?? {}).flatMap(([k, s]) => (s.hidden ? [[k, { hidden: true as const }]] : [])));
    } else if (t.kind === "role") delete l.roles?.[t.role];
    else delete l.items?.[t.key];
  }
  return done(doc, l);
}

/** A style taken from words on the sheet, to give to others: how they look, and how tall they're printed. */
export interface TakenStyle {
  style: TextStyle;
  /** The words' size on the sheet, mm. */
  size: number;
  name: string;
}

/** How a piece looks now, every setting of it, so it looks the same given to another. */
export function takeStyle(doc: SurveyDocument, key: string, items: readonly SceneItem[]): TakenStyle | null {
  const size = sizeOfPiece(items, key);
  const drawn = items.find((i): i is SceneText => i.kind === "text" && offsetKeyOf(i) === key && i.size === size);
  if (!drawn || size === null) return null;
  const role = drawn.role && isLetterRole(drawn.role) ? drawn.role : roleOfKey(key);
  if (!role) return null;
  const style = omit(styleOf(doc.lettering, role, key), "turn", "hidden", "align", "scale");
  // What the sheet gives these words by itself is part of how they look: its slant, and bold headings.
  return { style: { face: "sheet", wide: 1, track: 0, weight: drawn.weight, slant: drawn.slant ?? 0, under: false, color: drawn.color === "faint" || drawn.color === "muted" || drawn.color === "red" ? drawn.color : "ink", ...style }, size, name: pieceName(key) };
}

/** Gives a taken style to pieces or kinds, at the same printed height. */
export function giveStyle(doc: SurveyDocument, targets: readonly LetterTarget[], taken: TakenStyle, compose: Compose): LetterChange {
  const to = targets.filter((t) => t.kind !== "all");
  const r = setStyle(doc, to, { ...taken.style, scale: null }, { through: true });
  const items = compose(r.document);
  const document = toSizes(r.document, to.flatMap((t) => {
    const now = sizeOfTarget(items, t);
    return now ? [{ t, size: taken.size, now }] : [];
  }), compose);
  return { document, changed: JSON.stringify(document.lettering ?? null) !== JSON.stringify(doc.lettering ?? null), left: r.left };
}

/**
 * A saved style put on the plan in place of the one it has. Pieces turned or left off stay so; pieces lettered by hand keep their own
 * look only when asked. Only some kinds can take it: "apply this to all descriptions".
 */
export function applyStyles(doc: SurveyDocument, styles: LetteringStyles, from: { id: string; name: string }, options: { keepOwn?: boolean; roles?: readonly LetterRole[] } = {}): LetterChange {
  const l = copyOf(doc);
  const faces = [...(styles.faces ?? []), ...(l.faces ?? []).filter((f) => !(styles.faces ?? []).some((g) => g.id === f.id))];
  if (options.roles) {
    // A kind takes the whole of what the style gives it, the style's base included.
    for (const r of options.roles) l.roles = { ...l.roles, [r]: over(over(styles.base, PART_OF[r] ? styles.roles?.[PART_OF[r]] : undefined), styles.roles?.[r]) };
  } else {
    l.base = structuredClone(styles.base ?? {});
    l.roles = structuredClone(styles.roles ?? {});
    l.from = { id: from.id.slice(0, 60), name: from.name.slice(0, 80) };
  }
  if (!options.keepOwn) {
    const covers = (k: string) => !options.roles || options.roles.includes(roleOfKey(k)!);
    l.items = Object.fromEntries(Object.entries(l.items ?? {}).map(([k, s]) => [k, covers(k) ? { ...(s.turn !== undefined ? { turn: s.turn } : {}), ...(s.hidden ? { hidden: s.hidden } : {}) } : s]));
  }
  return kept(doc, done(doc, { ...l, faces }));
}

/** A saved style given to single pieces: each takes what the style gives its kind, and keeps its angle and whether it prints. */
export function applyStylesTo(doc: SurveyDocument, styles: LetteringStyles, keys: readonly string[]): LetterChange {
  const l = copyOf(doc);
  l.faces = [...(styles.faces ?? []), ...(l.faces ?? []).filter((f) => !(styles.faces ?? []).some((g) => g.id === f.id))];
  for (const key of keys) {
    const [role, s] = [roleOfKey(key), l.items?.[key]];
    if (!role || !pieceThere(doc, key)) continue;
    l.items = { ...l.items, [key]: { ...styleOf({ base: styles.base, roles: styles.roles }, role), ...(s?.turn !== undefined ? { turn: s.turn } : {}), ...(s?.hidden ? { hidden: s.hidden } : {}) } };
  }
  return kept(doc, done(doc, l));
}

/** A change that would leave the plan with more fonts of its own than it may keep isn't made, and says so. */
function kept(doc: SurveyDocument, r: LetterChange): LetterChange {
  if ((r.document.lettering?.faces?.length ?? 0) <= FACES_MAX) return r;
  return { document: doc, changed: false, left: [`A plan keeps at most ${FACES_MAX} fonts of your own, since their letters are saved with it. Set some words in another lettering first, then add this one.`] };
}

/** A font the surveyor brought, put on the plan with the words it's for. One that nothing uses any more isn't kept. */
export function giveFace(doc: SurveyDocument, targets: readonly LetterTarget[], face: NonNullable<Lettering["faces"]>[number]): LetterChange {
  const l = copyOf(doc);
  const r = setStyle({ ...doc, lettering: { ...l, faces: [...(l.faces ?? []).filter((f) => f.id !== face.id), face] } }, targets, { face: face.id });
  return kept(doc, { ...r, changed: JSON.stringify(r.document.lettering ?? null) !== JSON.stringify(doc.lettering ?? null) });
}

/** The single pieces of the sheet that are the whole of their kind: their style is the kind's when a plan's style is saved. */
const WHOLE = /^sheet:/;

/** A plan's lettering as a style to save: its kinds, with the title block's pieces set by hand taken into them. No place, no angle, nothing of the land. */
export function stylesOf(doc: SurveyDocument): LetteringStyles {
  const l = doc.lettering;
  const roles: Record<string, TextStyle> = structuredClone(l?.roles ?? {});
  for (const [k, s] of Object.entries(l?.items ?? {})) {
    const role = WHOLE.test(k) ? roleOfKey(k) : null;
    if (!role) continue;
    roles[role] = over(roles[role], omit(s, "turn", "hidden"));
    if (role === "surveyor" && roles["surveyor-name"]) roles["surveyor-name"] = over(roles["surveyor-name"], omit(s, "turn", "hidden", "scale"));
  }
  const t = tidy({ ...(l?.base ? { base: l.base } : {}), roles, ...(l?.faces ? { faces: l.faces } : {}) } as Lettering);
  return { ...(t?.base ? { base: t.base } : {}), ...(t?.roles ? { roles: t.roles } : {}), ...(t?.faces ? { faces: t.faces } : {}) };
}

/** Whether a plan's kinds are lettered as a saved style has them: whether there's anything new to save. */
export const sameStyles = (a: LetteringStyles, b: LetteringStyles): boolean => {
  const flat = (s: LetteringStyles) => JSON.stringify([["", s.base] as const, ...Object.entries(s.roles ?? {})].flatMap(([r, t]) => STYLE_KEYS.flatMap((k) => (t?.[k] !== undefined ? [`${r}.${k}=${t[k]}`] : []))).sort());
  return flat(a) === flat(b);
};

// ---------------------------------------------------------------------------------------------- words put on the paper by hand

/** Adds words at a place on the sheet's frame, as shares of it. */
export function addWords(doc: SurveyDocument, id: string, text: string, at: { x: number; y: number }, style?: ItemStyle): LetterChange & { key: string | null } {
  const words = text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, 400);
  if (!words) return { document: doc, changed: false, left: ["Type some words first."], key: null };
  const l = copyOf(doc);
  if ((l.words?.length ?? 0) >= OWN_WORDS_MAX) return { document: doc, changed: false, left: [`A plan takes ${OWN_WORDS_MAX} pieces of added words at most.`], key: null };
  const word: OwnWords = { id, x: limit(at.x, [0, 1]), y: limit(at.y, [0, 1]), text: words };
  l.words = [...(l.words ?? []), word];
  if (style && Object.keys(style).length > 0) l.items = { ...l.items, [ownKey(id)]: style };
  return { ...done(doc, l), key: ownKey(id) };
}

/** Takes words added by hand off the plan, with their style and place. */
export function removeWords(doc: SurveyDocument, keys: readonly string[]): LetterChange {
  const l = copyOf(doc);
  const gone = new Set(keys.filter((k) => k.startsWith("own:")));
  l.words = (l.words ?? []).filter((w) => !gone.has(ownKey(w.id)));
  const r = done(doc, l);
  const labelOffsets = Object.fromEntries(Object.entries(r.document.labelOffsets).filter(([k]) => !gone.has(k)));
  return { ...r, document: { ...r.document, labelOffsets } };
}

/**
 * Another copy of words on the sheet, a little below, lettered alike. Only words: a distance, a bearing, an extent or a number is worked
 * out from the survey, and a copy of one would stay behind when the survey changes, so those are refused and the reason said.
 */
export function duplicateWords(doc: SurveyDocument, id: string, key: string, items: readonly SceneItem[], frame: { x: number; y: number; w: number; h: number }): LetterChange & { key: string | null } {
  const no = (why: string) => ({ document: doc, changed: false, left: [why], key: null });
  const texts = items.filter((i): i is SceneText => i.kind === "text" && offsetKeyOf(i) === key && i.text.trim() !== "");
  const first = texts[0];
  if (!first) return no("Those words aren't on the sheet.");
  const role = roleOfKey(key);
  if (!role || (EXACT_ROLES.has(role) && key !== "sheet:plan-number") || ["extent", "dates"].includes(role) || key.startsWith("road-width:")) return no(`${pieceName(key)} come from the survey, so a copy isn't made: it would stay as it is when the survey changes.`);
  const taken = takeStyle(doc, key, items);
  // Lines as they're printed: pieces of one line joined where they stand, the next line under them.
  const lines: { y: number; parts: SceneText[] }[] = [];
  for (const t of texts) {
    const line = lines.find((x) => Math.abs(x.y - t.y) < first.size * 0.7);
    if (line) line.parts.push(t);
    else lines.push({ y: t.y, parts: [t] });
  }
  // Pieces that touch are one word ("B" and its raised "1"); a gap between them is a space.
  const said = lines
    .sort((a, b) => a.y - b.y)
    .map(({ parts }) => {
      let [line, end] = ["", -Infinity];
      for (const p of parts.sort((a, b) => a.x + fontStart(a) - (b.x + fontStart(b)))) {
        const from = p.x + fontStart(p);
        line += (line && from - end > p.size * 0.12 ? " " : "") + p.text;
        end = from + advanceWidth(p.text, p.size, p.font, p.look);
      }
      return line;
    })
    .join("\n");
  const size = Math.max(...texts.map((t) => t.size));
  const x = (Math.min(...texts.map((t) => t.x)) - frame.x) / frame.w;
  const y = (Math.max(...texts.map((t) => t.y)) + size * 1.6 - frame.y) / frame.h;
  const own = (doc.lettering?.words ?? []).find((w) => ownKey(w.id) === key);
  const r = addWords(doc, id, own?.text ?? said, { x, y }, taken ? { ...taken.style, ...(first.rotate ? { turn: tidyNumber(upright(first.rotate)) } : {}) } : undefined);
  return r;
}

// ---------------------------------------------------------------------------------------------- where words stand

/** Moves words on the paper, in mm. Where they're drawn, and nothing that was measured. */
export function moveWords(doc: SurveyDocument, moves: readonly { key: string; dx: number; dy: number }[], items: readonly SceneItem[]): SurveyDocument {
  const labelOffsets = { ...doc.labelOffsets };
  for (const m of moves) {
    if (!m.dx && !m.dy) continue;
    const cur = labelOffsets[m.key];
    // The place a label is drawn at (ADR 0242): its offset is measured from it.
    const slot = cur?.slot ?? items.find((i): i is SceneText => i.kind === "text" && offsetKeyOf(i) === m.key)?.slot;
    labelOffsets[m.key] = { dx: limit((cur?.dx ?? 0) + m.dx, [-200, 200]), dy: limit((cur?.dy ?? 0) + m.dy, [-200, 200]), ...(slot !== undefined ? { slot } : {}) };
  }
  return { ...doc, labelOffsets };
}

/** Where a piece's words stand on the sheet: the middle of them and their angle. */
const standing = (items: readonly SceneItem[], key: string) => pieceFrame(items.filter((i): i is SceneText => i.kind === "text" && styleKeyOf(i) === key), 0);

/**
 * Pieces changed one at a time stay where they are. The sheet finds each label a place by its size, so one made taller could be put on the
 * other side of its line, or turned along it, under the surveyor's hand: here it keeps the place it had, with its middle where it was.
 * The sheet's own blocks are laid out round one another and aren't held.
 */
export function keepPlaces(before: readonly SceneItem[], after: SurveyDocument, keys: readonly string[], compose: Compose): SurveyDocument {
  const held = keys.filter((k) => !k.startsWith("sheet:"));
  if (held.length === 0) return after;
  const at = new Map(held.flatMap((k) => ((f) => (f ? [[k, f] as const] : []))(standing(before, k))));
  if (at.size === 0) return after;
  const apart = (k: string, now: readonly SceneItem[]) => {
    const [a, b] = [at.get(k)!, standing(now, k)];
    return b ? { dx: a.x - b.x, dy: a.y - b.y } : { dx: 0, dy: 0 };
  };
  let next = after;
  let items = compose(next);
  const slotOf = (from: readonly SceneItem[], k: string) => from.find((i): i is SceneText => i.kind === "text" && offsetKeyOf(i) === k)?.slot;
  // Given the place it had by its number, where the sheet had chosen it: what's left to put right is then a fraction of its size.
  const loose = [...at.keys()].filter((k) => !next.labelOffsets[k] && slotOf(before, k) !== undefined && slotOf(items, k) !== slotOf(before, k));
  if (loose.length > 0) {
    next = { ...next, labelOffsets: { ...next.labelOffsets, ...Object.fromEntries(loose.map((k) => [k, { dx: 0, dy: 0, slot: slotOf(before, k)! }])) } };
    items = compose(next);
  }
  const moves = [...at.keys()].flatMap((k) => ((d) => (Math.hypot(d.dx, d.dy) > 0.02 ? [{ key: k, dx: tidyNumber(d.dx), dy: tidyNumber(d.dy) }] : []))(apart(k, items)));
  return moves.length > 0 ? moveWords(next, moves, items) : next;
}

/** What the sheets draw, sheet by sheet: for what's beside a piece, which is on its own sheet. */
export interface LetterTools {
  pages: (doc: SurveyDocument) => readonly { items: readonly SceneItem[] }[];
}

/** The direction of the line nearest a piece's words on its own sheet, as words read along it, within `reach` mm; null when none is. */
export function lineBeside(items: readonly SceneItem[], key: string, reach = 40): number | null {
  const f = standing(items, key);
  const near = f ? nearestLine(f.x, f.y, lineSegments(items), reach) : null;
  return near ? alongLine(near.angle) : null;
}

/**
 * A change asked for in words, put on the plan as the Text tab would put it: what's picked one piece at a time keeps its place, and a
 * turn or leaving off asked of a whole kind is done to each piece of it, since a piece is what turns.
 */
export function letterAs(doc: SurveyDocument, targets: readonly LetterTarget[], what: LetterDo, tools: LetterTools): LetterChange {
  const before = tools.pages(doc);
  const items = before.flatMap((p) => p.items);
  const compose: Compose = (d) => tools.pages(d).flatMap((p) => p.items);
  const byPiece = what.along || what.set?.turn !== undefined || what.set?.hidden !== undefined || what.shift?.turn !== undefined;
  const pieces = (t: LetterTarget): LetterTarget[] => {
    if (t.kind === "item" || !byPiece) return [t];
    const keys = new Set(items.flatMap((i) => (i.kind === "text" && (t.kind === "all" || i.role === t.role) && roleOfKey(styleKeyOf(i) ?? "") ? [styleKeyOf(i)!] : [])));
    // Pieces left off aren't drawn, so they're found by their own style.
    if (what.set?.hidden === null) for (const [k, s] of Object.entries(doc.lettering?.items ?? {})) if (s.hidden && (t.kind === "all" || roleOfKey(k) === t.role)) keys.add(k);
    return [...keys].map((key) => ({ kind: "item", key }));
  };
  const all = targets.flatMap(pieces);
  if (all.length === 0) return { document: doc, changed: false, left: ["Those words aren't on the sheet."] };
  let r: LetterChange = { document: doc, changed: false, left: [] };
  const then = (next: LetterChange) => (r = { document: next.document, changed: r.changed || next.changed, left: [...new Set([...r.left, ...next.left])] });
  if (what.clear) then(clearStyle(r.document, all));
  if (what.set) then(setStyle(r.document, all, what.set));
  if (what.shift) then(shiftStyle(r.document, all, what.shift, compose));
  if (what.heightMm !== undefined) then(setHeight(r.document, all, what.heightMm, compose));
  if (what.byMm !== undefined)
    for (const t of all) {
      const now = sizeOfTarget(items, t);
      if (now === null) then({ document: r.document, changed: false, left: [t.kind === "all" ? "Every word at one height would lose the headings: choose a kind of words." : "Those words aren't on the sheet, so their height can't be measured."] });
      else then(setHeight(r.document, [t], Math.max(0.6, capHeight(now) + what.byMm), compose));
    }
  const noLine: string[] = [];
  if (what.along)
    for (const t of all) {
      if (t.kind !== "item") continue;
      const page = before.find((p) => p.items.some((i) => i.kind === "text" && styleKeyOf(i) === t.key));
      const angle = page ? lineBeside(page.items, t.key) : null;
      if (angle === null) noLine.push(pieceName(t.key).toLowerCase());
      else then(setStyle(r.document, [t], { turn: angle }));
    }
  if (noLine.length > 0) then({ document: r.document, changed: false, left: [noLine.length === 1 ? `There's no line beside the ${noLine[0]} to turn along.` : `${noLine.length} pieces have no line beside them to turn along.`] });
  const keys = all.flatMap((t) => (t.kind === "item" ? [t.key] : []));
  return keys.length > 0 && r.changed ? { ...r, document: keepPlaces(items, r.document, keys, compose) } : r;
}

/** The look of one piece given to others, or to a kind, at the same printed height. The piece itself is left as it is. */
export function letterLike(doc: SurveyDocument, from: string, targets: readonly LetterTarget[], tools: LetterTools): LetterChange {
  const items = tools.pages(doc).flatMap((p) => p.items);
  const compose: Compose = (d) => tools.pages(d).flatMap((p) => p.items);
  const taken = takeStyle(doc, from, items);
  if (!taken) return { document: doc, changed: false, left: ["The words to copy the look of aren't on the sheet."] };
  const r = giveStyle(doc, targets, taken, compose);
  const keys = targets.flatMap((t) => (t.kind === "item" ? [t.key] : []));
  return keys.length > 0 && r.changed ? { ...r, document: keepPlaces(items, r.document, keys, compose) } : r;
}

/** A line's direction as words read along it: never upside down. */
export const alongLine = (angle: number): number => {
  const a = upright(angle);
  return tidyNumber(a > 90 ? a - 180 : a <= -90 ? a + 180 : a);
};

/** The sheet's frame, inside which added words stand: the outermost rectangle drawn, else the paper. */
export function sheetFrame(page: { widthMm: number; heightMm: number; items: readonly SceneItem[] }): { x: number; y: number; w: number; h: number } {
  const frame = page.items.find((i) => i.kind === "path" && i.layer === "SHEET" && i.closed && i.points.length === 4);
  if (frame?.kind !== "path") return { x: 0, y: 0, w: page.widthMm, h: page.heightMm };
  const [xs, ys] = [frame.points.map((p) => p[0]), frame.points.map((p) => p[1])];
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

export type LineUp = "left" | "center" | "right" | "top" | "middle" | "bottom" | "across" | "down";
/** How far each piece moves to line up with the others: by an edge or the middle, or evenly spaced across or down. */
export function lineUpMoves(pieces: readonly { key: string; box: readonly [number, number, number, number] }[], how: LineUp): { key: string; dx: number; dy: number }[] {
  if (pieces.length < 2) return [];
  const [x0, y0, x1, y1] = [Math.min(...pieces.map((p) => p.box[0])), Math.min(...pieces.map((p) => p.box[1])), Math.max(...pieces.map((p) => p.box[2])), Math.max(...pieces.map((p) => p.box[3]))];
  if (how === "across" || how === "down") {
    const i = how === "across" ? 0 : 1;
    const mid = (p: (typeof pieces)[number]) => (p.box[i]! + p.box[i + 2]!) / 2;
    const sorted = [...pieces].sort((a, b) => mid(a) - mid(b));
    const [from, to] = [mid(sorted[0]!), mid(sorted[sorted.length - 1]!)];
    return sorted.map((p, n) => {
      const by = from + ((to - from) * n) / (sorted.length - 1) - mid(p);
      return { key: p.key, dx: i === 0 ? by : 0, dy: i === 1 ? by : 0 };
    });
  }
  return pieces.map((p) => {
    const [a, b, c, d] = p.box;
    const dx = how === "left" ? x0 - a : how === "right" ? x1 - c : how === "center" ? (x0 + x1) / 2 - (a + c) / 2 : 0;
    const dy = how === "top" ? y0 - b : how === "bottom" ? y1 - d : how === "middle" ? (y0 + y1) / 2 - (b + d) / 2 : 0;
    return { key: p.key, dx, dy };
  });
}

/** The height of a piece's capitals as printed, mm: what a surveyor calls the text's height. */
export const capHeight = (size: number): number => size * CAP;
