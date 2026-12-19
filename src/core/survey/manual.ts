/**
 * Editing the plan by hand (stage 365, ADR 0373): a line moved, bent, drawn or taken off; a corner put somewhere else; a point added, named
 * or given its coordinates; words put anywhere. Every edit is worked out here, by tested code, and returned as the whole plan after it with
 * what changed in words, or as why it can't be done. Nothing here asks a model anything.
 *
 * What never changes:
 * - **The survey.** A surveyed point is the record of what was measured. Moving a line off one draws the line somewhere else; the point stays
 *   where it was shot, with its number, and the plan keeps which one the drawn point stands in for.
 * - **What wasn't chosen.** Only the line that was picked moves, and, when the surveyor has joined lines follow, the lines that meet it at the
 *   same point. A line on a locked layer never does.
 * - **What is said.** A drawn point is named as one everywhere, and a lot with one waits for the surveyor's word before approval (drawn.ts).
 */
import { deltasFromBearing } from "./angles";
import { ARCS_PER_LINE, circleThrough, type ArcRun } from "./arcs";
import { clitchLeg, onWell } from "./clitch";
import { CONSTRUCTED_MAX, constructAt, cornerFits, cornerId, drawnPointSchema, neighbours, refreshCorners, withConstructed, type DrawnPoint, type SquareCorner } from "./construct";
import { lotName, pruneConstructed, type DrawingFeature, type SurveyDocument } from "./document";
import type { Point } from "./geometry";
import { removeWords } from "./lettering/edit";
import { omit, tidy } from "./lettering/style";
import { remapRuns } from "./lotcurves";
import type { SurveyPoint } from "./parcel";
import { withoutOrphanStrips } from "./strips";
import { withoutPlaced } from "./symbols/placed";

/** One line of the plan: a lot's boundary, a drawn line or outline, or one edge of a road. */
export type LineRef = { owner: "lot"; id: string } | { owner: "feature"; id: string } | { owner: "road"; id: string; edge: "A" | "B" };

/** Where a point of a line goes: at a point the plan has, or at a place given by hand. */
export type Place = { id: string } | { e: number; n: number; how: DrawnPoint["how"] };

export interface Hand {
  /** The surveyed points, with their corrections: never changed here. */
  points: readonly SurveyPoint[];
  /** A new id for a drawn point, a line, a lot or words. */
  mint: () => string;
  /** Whether the lines that meet at the same point move with it. */
  follow: boolean;
}

export type Edited = { ok: true; doc: SurveyDocument; words: string; /** What to select after it. */ entity?: string } | { ok: false; problem: string };

/** How little counts as no move at all, metres: half the millimetre a place is kept to. */
const NO_MOVE_M = 0.0005;
/** The longest leg that can be typed, metres. */
export const LEG_MAX_M = 10_000;
export const LINES_MAX = 300;
export const LOTS_MAX = 60;
export const LINE_POINTS_MAX = 500;
const ROAD_POINTS_MAX = 200;

const mm = (v: number) => Math.round(v * 1000) / 1000;
const no = (problem: string): Edited => ({ ok: false, problem });
const dist = (a: Point, b: Point) => Math.hypot(b.e - a.e, b.n - a.n);
/** A distance as the surveyor reads it: millimetres below a metre are shown. */
const metres = (v: number) => `${v < 1 ? v.toFixed(3) : v.toFixed(2)} m`;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const andList = (items: readonly string[]) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)!}`);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---- Lines ------------------------------------------------------------------------------------------------------------------------------

interface Line {
  list: string[];
  closed: boolean;
  locked: boolean;
}

/** The line's own list of points (the plan's, not a copy), whether it runs round, and whether its layer is locked; null when it's gone. */
export function lineOf(doc: SurveyDocument, ref: LineRef): Line | null {
  if (ref.owner === "lot") {
    const l = doc.lots.find((x) => x.id === ref.id);
    return l ? { list: l.points, closed: true, locked: doc.layers.BOUNDARY.locked } : null;
  }
  if (ref.owner === "feature") {
    const f = doc.features.find((x) => x.id === ref.id);
    return f ? { list: f.points, closed: f.closed, locked: doc.layers[f.layer].locked } : null;
  }
  const r = doc.roads.find((x) => x.id === ref.id);
  return r ? { list: ref.edge === "A" ? r.edgeA : r.edgeB, closed: false, locked: doc.layers.ROADS.locked } : null;
}

/** Every line of the plan. */
export function allLines(doc: SurveyDocument): LineRef[] {
  return [
    ...doc.lots.map((l): LineRef => ({ owner: "lot", id: l.id })),
    ...doc.features.map((f): LineRef => ({ owner: "feature", id: f.id })),
    ...doc.roads.flatMap((r): LineRef[] => [{ owner: "road", id: r.id, edge: "A" }, ...(r.edgeB.length > 0 ? [{ owner: "road", id: r.id, edge: "B" } as const] : [])]),
  ];
}

const sameLine = (a: LineRef, b: LineRef) => a.owner === b.owner && a.id === b.id && (a.owner !== "road" || b.owner !== "road" || a.edge === b.edge);

const LAYER_WORDS: Record<DrawingFeature["layer"], [line: string, outline: string]> = {
  BUILDINGS: ["building line", "building"],
  WALLS: ["wall", "wall"],
  FENCES: ["fence", "fence"],
  DRAINS: ["drain", "drain"],
  ROADS: ["road line", "road outline"],
  UTILITIES: ["utility line", "utility outline"],
};

/** What a line is called in a sentence: "lot A", "the MW line", "the building", "an edge of Temple Road". */
export function lineWords(doc: SurveyDocument, ref: LineRef): string {
  if (ref.owner === "lot") {
    const l = doc.lots.find((x) => x.id === ref.id);
    return l && lotName(l) ? `lot ${lotName(l)}` : "the lot without a label";
  }
  if (ref.owner === "road") {
    const r = doc.roads.find((x) => x.id === ref.id);
    return `an edge of ${r?.name.trim() || "the road"}`;
  }
  const f = doc.features.find((x) => x.id === ref.id);
  if (!f) return "the line";
  return f.code.trim() ? `the ${f.code.trim()} ${f.closed ? "outline" : "line"}` : `the ${LAYER_WORDS[f.layer][f.closed ? 1 : 0]}`;
}

/** The lines that use a point. */
export function linesAt(doc: SurveyDocument, id: string): LineRef[] {
  return allLines(doc).filter((l) => lineOf(doc, l)!.list.includes(id));
}

const LOCKED = "Its layer is locked: unlock it on the Layers tab first.";
const GONE = "That isn't on the plan any more.";

/** The plan's made points by id, those worked out and those drawn by hand. */
const madeOf = (doc: SurveyDocument) => new Map((doc.constructed ?? []).map((c) => [c.id, c]));

const isDrawn = (doc: SurveyDocument, id: string): DrawnPoint | null => {
  const c = (doc.constructed ?? []).find((x) => x.id === id);
  return c?.kind === "drawn" ? c : null;
};

// ---- Drawn points ----------------------------------------------------------------------------------------------------------------------

/** The next free name for a point drawn by hand: D1, D2 and so on (T1, T2 for where words start), never a surveyed number. */
export function freeName(doc: SurveyDocument, points: readonly SurveyPoint[], letter: "D" | "T" = "D"): string {
  const taken = new Set([...points.map((p) => p.pointId.toLowerCase()), ...(doc.constructed ?? []).flatMap((c) => (c.kind === "square" ? [] : [c.name.toLowerCase()]))]);
  for (let k = 1; ; k++) if (!taken.has(`${letter.toLowerCase()}${k}`)) return `${letter}${k}`;
}

/** Why a drawn point can't be called this, or null. */
export function nameProblem(doc: SurveyDocument, points: readonly SurveyPoint[], name: string, except?: string): string | null {
  const t = name.trim();
  if (!drawnPointSchema.shape.name.safeParse(t).success) return "Give the point a short name: letters and digits, such as D1 or 3a, up to 12 characters.";
  const lower = t.toLowerCase();
  if (lower === "corner") return "The word corner is kept for square corners: give the point another name.";
  if (points.some((p) => p.pointId.toLowerCase() === lower)) return `${t} is a surveyed point's number: give the point another name.`;
  if ((doc.constructed ?? []).some((c) => c.kind !== "square" && c.id !== except && c.name.toLowerCase() === lower)) return `Another point is already called ${t}.`;
  return null;
}

/** A drawn point added to a plan being edited. Null when the plan holds no more. */
function addDrawn(d: SurveyDocument, hand: Hand, at: { e: number; n: number; how: DrawnPoint["how"] }, more: Partial<Pick<DrawnPoint, "of" | "own" | "name">> = {}, letter: "D" | "T" = "D"): DrawnPoint | null {
  if ((d.constructed ?? []).length >= CONSTRUCTED_MAX) return null;
  const point: DrawnPoint = { id: hand.mint(), kind: "drawn", name: more.name ?? freeName(d, hand.points, letter), e: mm(at.e), n: mm(at.n), how: at.how, ...(more.of ? { of: more.of } : {}), ...(more.own ? { own: true } : {}) };
  if (!drawnPointSchema.safeParse(point).success) return null;
  d.constructed = [...(d.constructed ?? []), point];
  return point;
}

const FULL = `The plan holds ${CONSTRUCTED_MAX} points that weren't surveyed, its most. Take some off first.`;
const TOO_FAR = "Those coordinates are too large for a survey's grid. Check the figures: a decimal point may be missing.";
/** Whether a drawn point can be kept there: what its schema takes, so no edit is made that a save would then refuse. */
const onGrid = (at: Point) => drawnPointSchema.shape.e.safeParse(mm(at.e)).success && drawnPointSchema.shape.n.safeParse(mm(at.n)).success;

/** The fewest points a line keeps: a lot or an outline three, a line two. */
const fewest = (ref: LineRef, closed: boolean) => (ref.owner === "lot" || closed ? 3 : 2);

/**
 * A reservation strip's corner is worked out from the lot's side beside it (strips.ts): after the lot's corners change, from the side that
 * is beside it now, never from one the lot no longer has.
 */
function restripped(d: SurveyDocument) {
  for (const s of d.strips ?? []) {
    const list = d.lots.find((l) => l.id === s.lot)?.points;
    if (!list) continue;
    const post = new Map((d.strips ?? []).filter((x) => x.lot === s.lot).flatMap((x) => [[x.corners[0], x.from] as const, [x.corners[1], x.to] as const]));
    for (const [corner, other] of [s.corners, [s.corners[1], s.corners[0]]] as [string, string][]) {
      const around = list.includes(corner) ? neighbours(list, true, list.indexOf(corner)) : null;
      if (!around || !around.includes(other)) continue;
      const beside = around[0] === other ? around[1] : around[0];
      const next = post.get(beside) ?? beside;
      d.constructed = d.constructed?.map((c) => (c.id === corner && c.kind === "strip" && c.next !== next ? { ...c, next } : c));
    }
  }
  if (!d.constructed) delete d.constructed;
}

/** A clitch that stood on a point of a line that has another there now, unless another line still uses the first. */
function clitchesOnto(d: SurveyDocument, was: string, now: string) {
  if (linesAt(d, was).length > 0) return;
  for (const c of d.clitches ?? []) if (!onWell(c)) [c.from, c.to] = [c.from === was ? now : c.from, c.to === was ? now : c.to];
}

/**
 * Square corners that no longer stand between the two points they're worked out from, or can't be worked out any more: each stays exactly
 * where it stood, as a point drawn by hand. Squared again to whatever is nearest, a corner nobody touched would move. Returns their names,
 * or null when the plan holds no more points.
 */
function holdCorners(was: SurveyDocument, d: SurveyDocument, hand: Hand): string[] | null {
  const square = new Map((d.constructed ?? []).flatMap((c) => (c.kind === "square" ? [[c.id, c] as const] : [])));
  if (square.size === 0) return [];
  const [before, now] = [placesOf(was, hand.points), placesOf(d, hand.points)];
  const held: string[] = [];
  for (const f of d.features)
    for (let k = 0; k < f.points.length; k++) {
      const id = f.points[k]!;
      const c = square.get(id);
      if (!c || (cornerFits(c, neighbours(f.points, f.closed, k)) && now.has(id))) continue;
      const at = before.get(id) ?? now.get(id);
      if (!at) continue;
      const p = addDrawn(d, hand, { e: at.e, n: at.n, how: "placed" });
      if (!p) return null;
      f.points[k] = p.id;
      clitchesOnto(d, id, p.id);
      held.push(p.name);
    }
  return held;
}

/**
 * The plan after an edit: strips' corners worked out from the sides beside them now, square corners beside it kept in their place, and drawn
 * points nothing uses taken away. An edit that would leave a line with too few points, or a point that can't be worked out, isn't made:
 * the plan would not save.
 */
function settled(was: SurveyDocument, d: SurveyDocument, hand: Hand): { ok: true; doc: SurveyDocument; cornerNote: string } | { ok: false; problem: string } {
  restripped(d);
  const held = holdCorners(was, d, hand);
  if (!held) return { ok: false, problem: FULL };
  const doc = pruneConstructed(d.constructed ? refreshCorners(d, hand.points).plan : d);
  const thin = allLines(doc).find((l) => {
    const line = lineOf(doc, l)!;
    return line.list.length < fewest(l, line.closed) && (lineOf(was, l)?.list.length ?? Infinity) >= fewest(l, line.closed);
  });
  if (thin) return { ok: false, problem: `That would leave ${lineWords(was, thin)} with too few points: remove it instead.` };
  if ((doc.constructed ?? []).some((c) => c.kind !== "drawn")) {
    const [before, now] = [placesOf(was, hand.points), placesOf(doc, hand.points)];
    const known = new Set((was.constructed ?? []).map((c) => c.id));
    const lost = (doc.constructed ?? []).find((c) => !now.has(c.id) && (before.has(c.id) || !known.has(c.id)));
    if (lost) return { ok: false, problem: `${before.get(lost.id) ? capital(before.get(lost.id)!.pointId) : "A corner"} is worked out from that side, and couldn't be worked out any more. Nothing was changed.` };
  }
  return { ok: true, doc, cornerNote: held.length > 0 ? ` The square ${held.length === 1 ? "corner" : "corners"} beside it ${held.length === 1 ? "stays" : "stay"} where ${held.length === 1 ? "it was" : "they were"}, drawn by hand now as ${andList(held)}.` : "" };
}

/** The line is the surveyor's own now, as one they confirmed is. */
function touched(d: SurveyDocument, ref: LineRef) {
  const key = `${ref.owner}:${ref.id}`;
  if (d.provenance[key]) d.provenance[key] = { ...d.provenance[key]!, reviewed: true };
}

// ---- Moving points of lines ---------------------------------------------------------------------------------------------------------------

/** What one point of a line becomes. */
type Change = { id: string; place: Place };

interface Moved {
  doc: SurveyDocument;
  /** The points as they are after: the old id to the new one, and whether every line that used it moved. */
  swaps: Map<string, { to: string; all: boolean }>;
  /** Other lines that moved with it, and those left where they were, and those left because they're locked. */
  with: LineRef[];
  left: LineRef[];
  lockedOut: LineRef[];
  /** New drawn points standing in for surveyed ones. */
  made: DrawnPoint[];
}

const STRIP_CORNER = "That corner is worked out from the reservation strip's width, so it can't be moved by hand. Select the strip's side and change the width, or take the strip off first.";

/**
 * Points of one line put somewhere else, on a copy of the plan. With `only`, just those places on the line itself change (a line that comes
 * back to a point keeps its other end). What hangs on the points goes with them where nothing else needs it to stay: neighbours' words
 * beside a lot's side, dimension lines, clitches and words along the line. Marks and symbols stay: they show what was surveyed there.
 */
function change(doc: SurveyDocument, hand: Hand, ref: LineRef, changes: readonly Change[], opts: { follow: boolean; only?: ReadonlySet<number> }): { ok: true; moved: Moved } | { ok: false; problem: string } {
  const d = structuredClone(doc);
  const line = lineOf(d, ref);
  if (!line) return { ok: false, problem: GONE };
  if (line.locked) return { ok: false, problem: LOCKED };
  const onLine = new Set(line.list);
  const surveyed = new Set(hand.points.map((p) => p.id));
  const out: Moved = { doc: d, swaps: new Map(), with: [], left: [], lockedOut: [], made: [] };
  const note = (list: LineRef[], l: LineRef) => void (list.some((x) => sameLine(x, l)) || list.push(l));
  for (const c of changes) {
    const was = madeOf(d).get(c.id);
    if (was?.kind === "strip") return { ok: false, problem: STRIP_CORNER };
    const others = linesAt(d, c.id).filter((l) => !sameLine(l, ref));
    const locked = others.filter((l) => lineOf(d, l)!.locked);
    // A line that already runs through the new point beside this one would have a side with no length: it stays as it is.
    const doubles = (l: LineRef) => {
      if (!("id" in c.place)) return false;
      const { list, closed } = lineOf(d, l)!;
      const to = c.place.id;
      return list.some((id, k) => id === c.id && (list[k + 1] === to || list[k - 1] === to || (closed && ((k === 0 && list[list.length - 1] === to) || (k === list.length - 1 && list[0] === to)))));
    };
    const movers = opts.follow ? others.filter((l) => !lineOf(d, l)!.locked && !doubles(l)) : [];
    const stayers = others.filter((l) => !movers.some((m) => sameLine(m, l)));
    for (const l of movers) note(out.with, l);
    for (const l of stayers) note(locked.some((x) => sameLine(x, l)) && opts.follow ? out.lockedOut : out.left, l);
    // A line that passes the same point twice and only moves one of the two keeps the point.
    const whole = !opts.only || line.list.every((id, k) => id !== c.id || opts.only!.has(k));
    const all = stayers.length === 0 && whole;
    if (!("id" in c.place) && was?.kind === "drawn" && all) {
      if (!onGrid(c.place)) return { ok: false, problem: TOO_FAR };
      // A drawn point only these lines use: it moves, and everything on it follows.
      d.constructed = d.constructed!.map((x) => (x.id === c.id && x.kind === "drawn" && !("id" in c.place) ? { ...x, e: mm(c.place.e), n: mm(c.place.n), how: c.place.how } : x));
      continue;
    }
    let to: string;
    if ("id" in c.place) to = c.place.id;
    else {
      if (!onGrid(c.place)) return { ok: false, problem: TOO_FAR };
      const of = surveyed.has(c.id) ? c.id : was?.kind === "drawn" ? was.of : undefined;
      const p = addDrawn(d, hand, c.place, of ? { of } : {});
      if (!p) return { ok: false, problem: FULL };
      out.made.push(p);
      to = p.id;
    }
    out.swaps.set(c.id, { to, all });
    const before = d.features.map((f) => [...f.points]);
    for (const l of [ref, ...movers]) {
      const target = lineOf(d, l)!;
      for (let k = 0; k < target.list.length; k++) if (target.list[k] === c.id && (!sameLine(l, ref) || !opts.only || opts.only.has(k))) target.list[k] = to;
      if (l.owner === "lot") {
        for (const a of d.adjoining) if (a.lot === l.id) [a.from, a.to] = [a.from === c.id ? to : a.from, a.to === c.id ? to : a.to];
        // A reservation strip's corner there is worked out from this side of the lot: it follows.
        const corners = new Set((d.strips ?? []).filter((s) => s.lot === l.id).flatMap((s) => s.corners));
        d.constructed = d.constructed?.map((x) => (x.kind === "strip" && corners.has(x.id) && x.next === c.id ? { ...x, next: to } : x));
        if (!d.constructed) delete d.constructed;
      }
    }
    squaresFollow(d, hand, c.id, to, before, out.swaps);
  }
  // What is drawn between two points, or beside one, follows when no line runs there any more.
  const ends = (a: string, b: string): [string, string] | null => {
    const [sa, sb] = [out.swaps.get(a), out.swaps.get(b)];
    if (!sa && !sb) return null;
    if (clitchLeg(d, a, b)) return null;
    const free = [sa, sb].every((s) => !s || s.all);
    if (!free && !(onLine.has(a) && onLine.has(b))) return null;
    const [x, y] = [sa?.to ?? a, sb?.to ?? b];
    return x === y ? null : [x, y];
  };
  for (const x of d.dimensions ?? []) [x.from, x.to] = ends(x.from, x.to) ?? [x.from, x.to];
  for (const c of d.clitches ?? []) if (!onWell(c)) [c.from, c.to] = ends(c.from, c.to) ?? [c.from, c.to];
  for (const t of d.texts ?? []) {
    if (t.along) [t.at, t.along] = ends(t.at, t.along) ?? [t.at, t.along];
    else if (out.swaps.get(t.at)?.all) t.at = out.swaps.get(t.at)!.to;
  }
  touched(d, ref);
  return { ok: true, moved: out };
}

/**
 * Square corners beside a point that went from `was` to `to` on some lines: each is worked out the same way from where the point is now,
 * squared to the same side as before. `before` is the drawn lines' points before the point changed.
 */
function squaresFollow(d: SurveyDocument, hand: Hand, was: string, to: string, before: readonly string[][], swaps: Moved["swaps"]) {
  const side = (lists: readonly { points: readonly string[]; closed: boolean }[], a: string, b: string) => lists.some(({ points, closed }) => points.some((p, k) => p === a && [points[k + 1], points[k - 1], ...(closed && (k === 0 || k === points.length - 1) ? [points[0], points.at(-1)] : [])].includes(b)));
  for (const [i, f] of d.features.entries()) {
    if (f.points.length === before[i]!.length && f.points.every((p, k) => p === before[i]![k])) continue;
    for (let k = 0; k < f.points.length; k++) {
      const id = f.points[k]!;
      const c = (d.constructed ?? []).find((x): x is SquareCorner => x.id === id && x.kind === "square");
      const between = neighbours(f.points, f.closed, k);
      if (!c || !between || cornerFits(c, between)) continue;
      const on = (x: string) => (x === was ? to : x);
      // The side it's squared to may have moved with the point; where it's a line that stayed, so does the direction.
      const lines = [...d.features, ...d.lots.map((l) => ({ points: l.points, closed: true }))];
      const moved: SquareCorner["ref"] = [on(c.ref[0]), on(c.ref[1])];
      const ref = c.ref.includes(was) && !side(lines, c.ref[0], c.ref[1]) && side(lines, moved[0], moved[1]) ? moved : c.ref;
      const next: SquareCorner = { ...c, from: on(c.from), to: on(c.to), ref };
      if (!cornerFits(next, between) || !constructAt(next, placesOf(d, hand.points))) continue;
      const same = (d.constructed ?? []).find((x) => x.kind === "square" && cornerFits(x, between));
      const own = cornerId(next.from, next.to);
      next.id = same?.id ?? ((d.constructed ?? []).some((x) => x.id === own) ? hand.mint() : own);
      if (!same) d.constructed = [...(d.constructed ?? []), next];
      f.points[k] = next.id;
      swaps.set(id, { to: next.id, all: linesAt(d, id).length === 0 });
    }
  }
}

/** What moved with it and what stayed, in a sentence or two, or nothing. */
function joinedWords(doc: SurveyDocument, m: Moved, it: "it" | "them"): string {
  const list = (ls: LineRef[]) => (ls.length > 4 ? count(ls.length, "other line", "other lines") : andList([...new Set(ls.map((l) => lineWords(doc, l)))]));
  const parts: string[] = [];
  if (m.with.length > 0) parts.push(`${capital(list(m.with))} moved with ${it}.`);
  if (m.left.length > 0) parts.push(`${capital(list(m.left))} ${m.left.length === 1 ? "stays" : "stay"} where ${m.left.length === 1 ? "it was" : "they were"}.`);
  if (m.lockedOut.length > 0) parts.push(`${capital(list(m.lockedOut))} ${m.lockedOut.length === 1 ? "is on a locked layer, so it stays" : "are on locked layers, so they stay"}.`);
  return parts.length > 0 ? ` ${parts.join(" ")}` : "";
}

const numberOf = (all: ReadonlyMap<string, SurveyPoint>, id: string) => all.get(id)?.pointId ?? "?";

/** Every place a point of the plan can be, by id: surveyed, worked out and drawn. */
export const placesOf = (doc: SurveyDocument, points: readonly SurveyPoint[]): Map<string, SurveyPoint> => new Map(withConstructed(points, doc).map((p) => [p.id, p]));

/**
 * A whole line moved by so many metres east and north. Only that line moves: a line it was joined to stays, whatever is set for joined
 * lines, so moving a wall never moves the boundary it stood on. Its shape and its curves are kept exactly.
 */
export function moveLine(doc: SurveyDocument, hand: Hand, ref: LineRef, dE: number, dN: number): Edited {
  const line = lineOf(doc, ref);
  if (!line) return no(GONE);
  if (line.locked) return no(LOCKED);
  if (!Number.isFinite(dE) || !Number.isFinite(dN) || Math.hypot(dE, dN) < NO_MOVE_M) return no("That's where it already is.");
  const all = placesOf(doc, hand.points);
  const ids = [...new Set(line.list)];
  if (ids.some((id) => !all.has(id))) return no("One of its points is gone from the survey: choose its points again first.");
  if (ref.owner === "lot" && (doc.strips ?? []).some((s) => s.lot === ref.id)) return no("This lot runs to a reservation strip worked out from its posts, so it can't be moved whole. Take the strip off first.");
  const r = change(doc, hand, ref, ids.map((id) => ({ id, place: { e: all.get(id)!.e + dE, n: all.get(id)!.n + dN, how: "placed" } })), { follow: false });
  if (!r.ok) return r;
  const s = settled(doc, r.moved.doc, hand);
  if (!s.ok) return s;
  const { doc: next, cornerNote } = s;
  const surveyed = r.moved.made.filter((p) => p.of).length;
  return {
    ok: true,
    doc: next,
    words: `${capital(lineWords(doc, ref))} is moved ${metres(Math.hypot(dE, dN))}.${surveyed > 0 ? ` ${surveyed === 1 ? "One of its points is" : `${surveyed} of its points are`} drawn by hand now: the surveyed ${surveyed === 1 ? "point stays" : "points stay"} where ${surveyed === 1 ? "it was" : "they were"} measured.` : ""}${joinedWords(doc, r.moved, "it")}${cornerNote}`,
  };
}

/** The two ends of a line's side, by place in its list; null when it has no such side. */
export function legEnds(line: Pick<Line, "list" | "closed">, leg: number): [number, number] | null {
  const n = line.list.length;
  if (leg < 0 || n < 2 || (line.closed && n > 2 ? leg >= n : leg >= n - 1)) return null;
  return [leg, (leg + 1) % n];
}

/** How many sides a line has. */
export const legCount = (line: Pick<Line, "list" | "closed">): number => (line.list.length < 2 ? 0 : line.closed && line.list.length > 2 ? line.list.length : line.list.length - 1);

/** One side of a line moved by so many metres east and north: its two ends go with it, and so the sides beside it turn to meet them. */
export function moveSide(doc: SurveyDocument, hand: Hand, ref: LineRef, leg: number, dE: number, dN: number): Edited {
  const line = lineOf(doc, ref);
  if (!line) return no(GONE);
  const ends = legEnds(line, leg);
  if (!ends) return no(GONE);
  if (line.locked) return no(LOCKED);
  if (!Number.isFinite(dE) || !Number.isFinite(dN) || Math.hypot(dE, dN) < NO_MOVE_M) return no("That's where it already is.");
  const all = placesOf(doc, hand.points);
  const ids = [...new Set(ends.map((k) => line.list[k]!))];
  if (ids.length < 2 || ids.some((id) => !all.has(id))) return no("One of its points is gone from the survey: choose its points again first.");
  const r = change(doc, hand, ref, ids.map((id) => ({ id, place: { e: all.get(id)!.e + dE, n: all.get(id)!.n + dN, how: "placed" } })), { follow: hand.follow });
  if (!r.ok) return r;
  const s = settled(doc, r.moved.doc, hand);
  if (!s.ok) return s;
  const { doc: next, cornerNote } = s;
  const surveyed = r.moved.made.filter((p) => p.of).length;
  return {
    ok: true,
    doc: next,
    words: `The side ${numberOf(all, ids[0]!)} to ${numberOf(all, ids[1]!)} of ${lineWords(doc, ref)} is moved ${metres(Math.hypot(dE, dN))}.${surveyed > 0 ? ` ${surveyed === 1 ? "One end is" : "Its ends are"} drawn by hand now: the surveyed ${surveyed === 1 ? "point stays" : "points stay"} where ${surveyed === 1 ? "it was" : "they were"} measured.` : ""}${joinedWords(doc, r.moved, "it")}${cornerNote}`,
  };
}

/** One side moved square to itself, to its left looking along it (negative: its right), by a typed distance. */
export function moveSideOff(doc: SurveyDocument, hand: Hand, ref: LineRef, leg: number, out: number): Edited {
  const line = lineOf(doc, ref);
  const ends = line ? legEnds(line, leg) : null;
  if (!line || !ends) return no(GONE);
  const all = placesOf(doc, hand.points);
  const [a, b] = ends.map((k) => all.get(line.list[k]!));
  if (!a || !b) return no("One of its points is gone from the survey: choose its points again first.");
  const len = dist(a, b);
  if (len < NO_MOVE_M) return no("That side has no length, so it has no direction to be moved square to.");
  if (!Number.isFinite(out) || Math.abs(out) > LEG_MAX_M) return no("Give the distance in metres.");
  return moveSide(doc, hand, ref, leg, (-(b.n - a.n) / len) * out, ((b.e - a.e) / len) * out);
}

/**
 * One point of a line put somewhere else: onto a point the plan has, or at a place given by hand. With joined lines following, every line
 * that meets there goes to the same place, so a corner two lots share stays shared.
 */
export function placeVertex(doc: SurveyDocument, hand: Hand, ref: LineRef, index: number, place: Place): Edited {
  const line = lineOf(doc, ref);
  const id = line?.list[index];
  if (!line || !id) return no(GONE);
  if (line.locked) return no(LOCKED);
  const all = placesOf(doc, hand.points);
  const from = all.get(id);
  const what = ref.owner === "lot" ? "Corner" : "Point";
  const name = numberOf(all, id);
  if ("id" in place) {
    const to = all.get(place.id);
    if (!to) return no("That point isn't on this plan.");
    if (place.id === id) return no(`${what} ${name} is already that point.`);
    const n = line.list.length;
    const beside = [line.list[index - 1] ?? (line.closed ? line.list[n - 1] : undefined), line.list[index + 1] ?? (line.closed ? line.list[0] : undefined)];
    if (beside.includes(place.id)) return no(`${to.pointId} is already next to it: nothing was changed. To take the corner off, use Remove.`);
    if (madeOf(doc).get(place.id)?.kind === "strip") return no("That's a reservation strip's corner, worked out from its width: choose a surveyed point.");
    // Only a drawn line may stand on a point worked out from others. Where anything else goes there too (a lot's corner that moves with it, a
    // dimension line, words), all of it goes to a drawn point at the same place.
    const hangs = (hand.follow && linesAt(doc, id).some((l) => l.owner !== "feature")) || (doc.dimensions ?? []).some((x) => x.from === id || x.to === id) || (doc.texts ?? []).some((t) => t.at === id || t.along === id);
    if (ref.owner !== "feature" || hangs ? needsOwn(doc, place.id) : isSquare(doc, place.id)) return placeVertex(doc, hand, ref, index, { e: to.e, n: to.n, how: "placed" });
  } else {
    if (!Number.isFinite(place.e) || !Number.isFinite(place.n)) return no("Give both coordinates in metres.");
    if (from && dist(from, place) < NO_MOVE_M) return no("That's where it already is.");
  }
  const r = change(doc, hand, ref, [{ id, place }], { follow: hand.follow, ...(hand.follow ? {} : { only: new Set([index]) }) });
  if (!r.ok) return r;
  const s = settled(doc, r.moved.doc, hand);
  if (!s.ok) return s;
  const { doc: next, cornerNote } = s;
  const joined = joinedWords(doc, r.moved, "it");
  if ("id" in place) {
    const to = all.get(place.id)!;
    return { ok: true, doc: next, words: `${what} ${name} is now ${to.pointId}${ref.owner === "lot" ? ": the area, the legs and the checks are worked out again" : ""}.${joined}${cornerNote}` };
  }
  const far = from ? dist(from, place) : 0;
  const made = r.moved.made[0];
  if (made?.of) return { ok: true, doc: next, words: `${what} ${name} is drawn at ${made.name} now, ${metres(far)} from where it was surveyed. Point ${name} stays as it was measured.${joined}${cornerNote}` };
  return { ok: true, doc: next, words: `${made ? `${what} ${name} is drawn at ${made.name} now` : `${what} ${name} is moved`}${far > 0 ? `, ${metres(far)} from where it was` : ""}.${joined}${cornerNote}` };
}

/** Whether a point is a square corner: it must stand between its own two points, so no other line can run through it. */
const isSquare = (doc: SurveyDocument, id: string): boolean => madeOf(doc).get(id)?.kind === "square";

/** Whether a point is worked out from others (a square corner, a meeting, an offset): only a drawn line may stand on one. */
const needsOwn = (doc: SurveyDocument, id: string): boolean => {
  const k = madeOf(doc).get(id)?.kind;
  return k !== undefined && k !== "drawn";
};

/**
 * A side given its length or its bearing, as typed: the end named moves and the other stays. Distances and bearings on the plan are always
 * worked out from the points, so this moves the point; it never writes a figure over the drawing.
 */
export function setLeg(doc: SurveyDocument, hand: Hand, ref: LineRef, leg: number, to: { distance?: number; bearing?: number }, move: "to" | "from" = "to"): Edited {
  const line = lineOf(doc, ref);
  const ends = line ? legEnds(line, leg) : null;
  if (!line || !ends) return no(GONE);
  const all = placesOf(doc, hand.points);
  const [a, b] = ends.map((k) => all.get(line.list[k]!));
  if (!a || !b) return no("One of its points is gone from the survey: choose its points again first.");
  const now = dist(a, b);
  const length = to.distance ?? now;
  if (!(length >= 0.001 && length <= LEG_MAX_M)) return no(`Give a distance between 0.001 and ${LEG_MAX_M.toLocaleString("en-US")} metres.`);
  if (to.bearing === undefined && now < NO_MOVE_M) return no("That side has no length, so it has no direction yet: give its bearing too.");
  const bearing = to.bearing ?? (Math.atan2(b.e - a.e, b.n - a.n) * 180) / Math.PI;
  if (!Number.isFinite(bearing)) return no("Give the bearing in degrees, minutes and seconds, such as 123 45 10.");
  const { dE, dN } = deltasFromBearing(bearing, length);
  const place: Place = move === "to" ? { e: a.e + dE, n: a.n + dN, how: "leg" } : { e: b.e - dE, n: b.n - dN, how: "leg" };
  return placeVertex(doc, hand, ref, move === "to" ? ends[1] : ends[0], place);
}

// ---- Points on and off a line ---------------------------------------------------------------------------------------------------------------

/** A line's curves after a point went in after `leg`, by index; one the point broke is drawn straight. */
function runsAfterInsert(runs: readonly ArcRun[] | undefined, leg: number): { runs: ArcRun[]; broken: number } {
  const out: ArcRun[] = [];
  let broken = 0;
  for (const r of runs ?? []) {
    if (r.to <= leg) out.push(r);
    else if (r.from > leg) out.push({ from: r.from + 1, to: r.to + 1 });
    else broken++;
  }
  return { runs: out, broken };
}

/** A line's curves after the point at `index` came off: a curve keeps its ends and needs a point between them. */
function runsAfterRemove(runs: readonly ArcRun[] | undefined, index: number): { runs: ArcRun[]; broken: number } {
  const out: ArcRun[] = [];
  let broken = 0;
  for (const r of runs ?? []) {
    if (r.to < index) out.push(r);
    else if (r.from > index) out.push({ from: r.from - 1, to: r.to - 1 });
    else if (r.from < index && index < r.to && r.to - r.from > 2) out.push({ from: r.from, to: r.to - 1 });
    else broken++;
  }
  return { runs: out, broken };
}

function setRuns(x: { arcs?: { from: number; to: number }[] }, runs: ArcRun[]) {
  if (runs.length > 0) x.arcs = runs;
  else delete x.arcs;
}

/** The id a place has on the plan being edited: its own, or a new drawn point's. A point worked out from others is drawn again where only a line may stand on one. */
function idFor(d: SurveyDocument, hand: Hand, all: ReadonlyMap<string, SurveyPoint>, place: Place, line: boolean, letter: "D" | "T" = "D"): { id: string } | { problem: string } {
  if ("id" in place) {
    const p = all.get(place.id);
    if (!p) return { problem: "That point isn't on this plan." };
    if (line ? !["strip", "square"].includes(madeOf(d).get(place.id)?.kind ?? "") : !needsOwn(d, place.id)) return { id: place.id };
    const copy = addDrawn(d, hand, { e: p.e, n: p.n, how: "placed" }, {}, letter);
    return copy ? { id: copy.id } : { problem: FULL };
  }
  if (!Number.isFinite(place.e) || !Number.isFinite(place.n)) return { problem: "Give both coordinates in metres." };
  if (!onGrid(place)) return { problem: TOO_FAR };
  const p = addDrawn(d, hand, place, {}, letter);
  return p ? { id: p.id } : { problem: FULL };
}

/**
 * Where a lot's bearings and distances were put by hand is kept by the side's number, and the numbers shift when a corner goes in or comes
 * off: each stays with its own side. A side that was split, or made of two, has its figures put where Farbaek finds room.
 */
function sideLabelsStay(d: SurveyDocument, lot: string, before: readonly string[], after: readonly string[]) {
  const key = (k: number) => `leg:${lot}:${k}`;
  const stay = <T>(of: Readonly<Record<string, T>>): Record<string, T> | null => {
    const kept = before.map((a, k) => ({ a, b: before[(k + 1) % before.length]!, put: of[key(k)] }));
    if (kept.every((s) => !s.put)) return null;
    const out = Object.fromEntries(Object.entries(of).filter(([k]) => !k.startsWith(`leg:${lot}:`)));
    for (const { a, b, put } of kept) {
      const k = after.findIndex((x, i) => x === a && after[(i + 1) % after.length] === b);
      if (put && k >= 0) out[key(k)] = put;
    }
    return out;
  };
  const offsets = stay(d.labelOffsets);
  if (offsets) d.labelOffsets = offsets;
  // The lettering of a single side stays with it too (stage 371).
  const items = stay(d.lettering?.items ?? {});
  if (items && d.lettering) d.lettering = { ...d.lettering, items };
}

/** A point put into a side of a line, between its two ends. */
export function insertVertex(doc: SurveyDocument, hand: Hand, ref: LineRef, leg: number, place: Place): Edited {
  const at = lineOf(doc, ref);
  const ends = at ? legEnds(at, leg) : null;
  if (!at || !ends) return no(GONE);
  if (at.locked) return no(LOCKED);
  if (at.list.length >= (ref.owner === "road" ? ROAD_POINTS_MAX : LINE_POINTS_MAX)) return no("That line holds no more points.");
  const [a, b] = ends.map((k) => at.list[k]!) as [string, string];
  const all = placesOf(doc, hand.points);
  if ("id" in place && (place.id === a || place.id === b)) return no(`${numberOf(all, place.id)} is already an end of that side.`);
  if (ref.owner === "lot" && (doc.strips ?? []).some((s) => s.lot === ref.id && s.corners.includes(a) && s.corners.includes(b))) return no("That side is a reservation strip's outer edge, worked out from its width, so it takes no corner of its own. Take the strip off first.");
  const d = structuredClone(doc);
  const got = idFor(d, hand, all, place, ref.owner === "feature");
  if ("problem" in got) return no(got.problem);
  const list = lineOf(d, ref)!.list;
  const before = [...list];
  list.splice(leg + 1, 0, got.id);
  let broken = 0;
  if (ref.owner === "lot") {
    const lot = d.lots.find((l) => l.id === ref.id)!;
    const r = remapRuns(before, list, lot.arcs);
    setRuns(lot, r.runs);
    broken = r.dropped;
    sideLabelsStay(d, lot.id, before, list);
  } else if (ref.owner === "feature") {
    const f = d.features.find((x) => x.id === ref.id)!;
    const r = runsAfterInsert(f.arcs, leg);
    setRuns(f, r.runs);
    broken = r.broken;
  }
  const places = placesOf(d, hand.points);
  splitSide(d, ref, a, b, got.id, places);
  touched(d, ref);
  const s = settled(doc, d, hand);
  if (!s.ok) return s;
  const { doc: next, cornerNote } = s;
  return { ok: true, doc: next, words: `${places.get(got.id)!.pointId} is added between ${numberOf(all, a)} and ${numberOf(all, b)} on ${lineWords(doc, ref)}.${broken > 0 ? " The curve there is drawn straight now: give it its points again if it's still a curve." : ""}${cornerNote}` };
}

/** What stood on the side a to b, put on the half of it where it was, now that `mid` is between them. */
function splitSide(d: SurveyDocument, ref: LineRef, a: string, b: string, mid: string, places: ReadonlyMap<string, SurveyPoint>) {
  const [pa, pb, pm] = [places.get(a), places.get(b), places.get(mid)];
  if (!pa || !pb || !pm) return;
  const [l1, l2] = [dist(pa, pm), dist(pm, pb)];
  const t = l1 + l2 > 0 ? l1 / (l1 + l2) : 0.5;
  if (ref.owner === "lot")
    for (const x of d.adjoining) {
      if (x.lot !== ref.id) continue;
      if ((x.from === a && x.to === b) || (x.from === b && x.to === a)) [x.from, x.to] = l1 >= l2 ? [a, mid] : [mid, b];
    }
  if (clitchLeg(d, a, b)) return;
  for (const c of d.clitches ?? []) {
    if (onWell(c) || !((c.from === a && c.to === b) || (c.from === b && c.to === a))) continue;
    // Where along it stood, measured from a, and which way it looks, kept as they were.
    const forward = c.from === a;
    const s = forward ? c.at : 1 - c.at;
    const first = s <= t;
    const along = first ? (t > 0 ? s / t : 0.5) : (s - t) / (1 - t);
    const [x, y] = first ? [a, mid] : [mid, b];
    [c.from, c.to] = forward ? [x, y] : [y, x];
    c.at = Math.min(1, Math.max(0, forward ? along : 1 - along));
  }
}

/** A point taken off a line: the line runs straight past where it was. */
export function removeVertex(doc: SurveyDocument, hand: Hand, ref: LineRef, index: number): Edited {
  const at = lineOf(doc, ref);
  const id = at?.list[index];
  if (!at || !id) return no(GONE);
  if (at.locked) return no(LOCKED);
  if (madeOf(doc).get(id)?.kind === "strip") return no(STRIP_CORNER);
  if (at.list.length <= fewest(ref, at.closed)) return no(ref.owner === "lot" ? "A lot keeps three corners at least: remove the lot instead." : at.closed ? "An outline keeps three points at least: remove the outline instead." : "A line keeps two points at least: remove the line instead.");
  const all = placesOf(doc, hand.points);
  const n = at.list.length;
  const prev = index > 0 ? at.list[index - 1]! : at.closed ? at.list[n - 1]! : null;
  const after = index + 1 < n ? at.list[index + 1]! : at.closed ? at.list[0]! : null;
  const d = structuredClone(doc);
  const list = lineOf(d, ref)!.list;
  const before = [...list];
  list.splice(index, 1);
  let broken = 0;
  if (ref.owner === "lot") {
    const lot = d.lots.find((l) => l.id === ref.id)!;
    const r = remapRuns(before, list, lot.arcs);
    setRuns(lot, r.runs);
    broken = r.dropped;
    sideLabelsStay(d, lot.id, before, list);
    if (prev && after) for (const x of d.adjoining) if (x.lot === ref.id && [x.from, x.to].includes(id) && [x.from, x.to].some((v) => v === prev || v === after)) [x.from, x.to] = [prev, after];
  } else if (ref.owner === "feature") {
    const f = d.features.find((x) => x.id === ref.id)!;
    const r = runsAfterRemove(f.arcs, index);
    setRuns(f, r.runs);
    broken = r.broken;
  }
  // A clitch on either side of the point stands on the one side they make now, where it was along it.
  if (prev && after && prev !== after) {
    const [p, x, q] = [all.get(prev), all.get(id), all.get(after)];
    if (p && x && q) {
      const [l1, l2] = [dist(p, x), dist(x, q)];
      const t = l1 + l2 > 0 ? l1 / (l1 + l2) : 0.5;
      for (const c of d.clitches ?? []) {
        if (onWell(c) || clitchLeg(d, c.from, c.to)) continue;
        const pair = (u: string, v: string) => (c.from === u && c.to === v) || (c.from === v && c.to === u);
        const first = pair(prev, id);
        if (!first && !pair(id, after)) continue;
        const forward = first ? c.from === prev : c.from === id;
        const s = forward ? c.at : 1 - c.at;
        const along = first ? s * t : t + s * (1 - t);
        [c.from, c.to] = forward ? [prev, after] : [after, prev];
        c.at = forward ? along : 1 - along;
      }
    }
  }
  const lost = dropLoose(d, [id]);
  touched(d, ref);
  const s = settled(doc, d, hand);
  if (!s.ok) return s;
  const { doc: next, cornerNote } = s;
  return { ok: true, doc: next, words: `${numberOf(all, id)} is taken off ${lineWords(doc, ref)}.${hand.points.some((p) => p.id === id) ? " The survey keeps the point." : ""}${broken > 0 ? " The curve through it is drawn straight now." : ""}${lost}${cornerNote}` };
}

/**
 * One side taken off a drawn line: at its end the line is shorter, in its middle it becomes two lines, and an outline opens there. A lot's
 * boundary has to close, so it never loses a side.
 */
export function removeSide(doc: SurveyDocument, hand: Hand, ref: LineRef, leg: number): Edited {
  const at = lineOf(doc, ref);
  const ends = at ? legEnds(at, leg) : null;
  if (!at || !ends) return no(GONE);
  if (ref.owner === "lot") return no("A lot's boundary has to close, so a side can't be taken off: move the side, or take off one of its corners.");
  if (ref.owner === "road") return no("A road's edge stays in one piece: take off a point at its end instead.");
  if (at.locked) return no(LOCKED);
  if (legCount(at) === 1) return removeEntity(doc, hand, `feature:${ref.id}`);
  const d = structuredClone(doc);
  const i = d.features.findIndex((x) => x.id === ref.id);
  const f = d.features[i]!;
  const n = f.points.length;
  const [a, b] = [f.points[ends[0]]!, f.points[ends[1]]!];
  const name = lineWords(d, ref);
  const runs = (f.arcs ?? []).filter((r) => leg < r.from || leg >= r.to);
  const bent = runs.length < (f.arcs ?? []).length;
  /** Its curves that lie within places `from` to `to` of the points as they were, counted from `from`. */
  const within = (from: number, to: number) => runs.filter((r) => r.from >= from && r.to <= to).map((r) => ({ from: r.from - from, to: r.to - from }));
  let words = "";
  if (f.closed && n > 2) {
    // It opens where the side was: the line starts after it and runs round to before it.
    const turn = (k: number) => (k - leg - 1 + n) % n;
    f.points = f.points.map((_, k) => f.points[(k + leg + 1) % n]!);
    f.closed = false;
    setRuns(f, runs.map((r) => ({ from: turn(r.from), to: turn(r.to) })).sort((x, y) => x.from - y.from));
    words = " The outline is open there now.";
  } else if (leg === 0 || leg === n - 2) {
    const [from, to] = leg === 0 ? [1, n - 1] : [0, n - 2];
    f.points = f.points.slice(from, to + 1);
    setRuns(f, within(from, to));
  } else {
    if (d.features.length >= LINES_MAX) return no(`The plan holds ${LINES_MAX} lines, its most. Remove some first.`);
    const rest: DrawingFeature = { ...structuredClone(f), id: hand.mint(), points: f.points.slice(leg + 1) };
    setRuns(rest, within(leg + 1, n - 1));
    f.points = f.points.slice(0, leg + 1);
    setRuns(f, within(0, leg));
    // Drawn on past its ends: each piece keeps the end that was its own.
    const past = f.runsOn;
    if (past === "end" || past === "both") rest.runsOn = "end";
    else delete rest.runsOn;
    if (past === "start" || past === "both") f.runsOn = "start";
    else delete f.runsOn;
    d.features.splice(i + 1, 0, rest);
    const mark = d.provenance[`feature:${ref.id}`];
    if (mark) d.provenance[`feature:${rest.id}`] = { ...mark, reviewed: true };
    words = " It's two lines now.";
  }
  const all = placesOf(doc, hand.points);
  const lost = dropLoose(d, [a, b]);
  touched(d, ref);
  const s = settled(doc, d, hand);
  if (!s.ok) return s;
  const { doc: next, cornerNote } = s;
  return { ok: true, doc: next, words: `The side ${numberOf(all, a)} to ${numberOf(all, b)} is taken off ${name}.${words}${bent ? " The curve it was part of is drawn straight now." : ""}${lost}${cornerNote}` };
}

/** Dimension lines to a drawn point no line uses any more, and clitches whose line is gone, taken off, and said. */
function dropLoose(d: SurveyDocument, ids: readonly string[]): string {
  const gone = new Set(ids.filter((id) => isDrawn(d, id) && linesAt(d, id).length === 0 && !isDrawn(d, id)!.own));
  const dims = (d.dimensions ?? []).filter((x) => gone.has(x.from) || gone.has(x.to)).length;
  if (dims > 0) {
    d.dimensions = d.dimensions!.filter((x) => !gone.has(x.from) && !gone.has(x.to));
    if (d.dimensions.length === 0) delete d.dimensions;
  }
  const among = new Set(ids);
  const clitches = (d.clitches ?? []).filter((c) => !onWell(c) && (among.has(c.from) || among.has(c.to)) && !clitchLeg(d, c.from, c.to));
  if (clitches.length > 0) {
    const off = new Set(clitches.map((c) => c.id));
    for (const c of clitches) delete d.provenance[`clitch:${c.id}`];
    d.clitches = d.clitches!.filter((c) => !off.has(c.id));
    if (d.clitches.length === 0) delete d.clitches;
  }
  const parts = [...(dims > 0 ? [count(dims, "dimension line", "dimension lines")] : []), ...(clitches.length > 0 ? [count(clitches.length, "clitch", "clitches")] : [])];
  return parts.length > 0 ? ` ${capital(andList(parts))} on it went with it.` : "";
}

// ---- Adding -----------------------------------------------------------------------------------------------------------------------------------

/** What a new line is. */
export interface NewLine {
  layer: DrawingFeature["layer"];
  code: string;
  closed: boolean;
  /** Three points, in order, joined as one circular curve. */
  curve?: boolean;
}

/** The places as ids on the plan being edited, in order, one after another never the same; or why not. */
function idsFor(d: SurveyDocument, hand: Hand, places: readonly Place[], line: boolean): { ids: string[] } | { problem: string } {
  const ids: string[] = [];
  for (const p of places) {
    const got = idFor(d, hand, placesOf(d, hand.points), p, line);
    if ("problem" in got) return got;
    if (ids[ids.length - 1] !== got.id) ids.push(got.id);
  }
  return { ids };
}

/** A line or an outline drawn through places, as they were given. */
export function addLine(doc: SurveyDocument, hand: Hand, places: readonly Place[], line: NewLine): Edited {
  if (doc.layers[line.layer].locked) return no(LOCKED);
  if (doc.features.length >= LINES_MAX) return no(`The plan holds ${LINES_MAX} lines, its most. Remove some first.`);
  if (places.length > LINE_POINTS_MAX) return no(`A line holds ${LINE_POINTS_MAX} points at most.`);
  const d = structuredClone(doc);
  const got = idsFor(d, hand, places, true);
  if ("problem" in got) return no(got.problem);
  const ids = line.closed && got.ids.length > 1 && got.ids[0] === got.ids[got.ids.length - 1] ? got.ids.slice(0, -1) : got.ids;
  if (ids.length < (line.closed || line.curve ? 3 : 2)) return no(line.curve ? "A curve needs three different places: where it starts, a place on it, and where it ends." : line.closed ? "An outline needs three points at least." : "A line needs two points at least.");
  const all = placesOf(d, hand.points);
  if (line.curve) {
    const [a, b, c] = ids.map((id) => all.get(id)!);
    if (!circleThrough(a!, b!, c!)) return no("Those three places are on one straight line, so there's no curve through them.");
  }
  const id = `f-${hand.mint().replace(/-/g, "").slice(0, 12)}`;
  const feature: DrawingFeature = { id, layer: line.layer, code: line.code.trim().slice(0, 12), closed: line.closed, points: ids, ...(line.curve ? { arcs: [{ from: 0, to: 2 }] } : {}) };
  d.features = [...d.features, feature];
  const s = settled(doc, d, hand);
  if (!s.ok) return s;
  const next = s.doc;
  const byHand = ids.filter((x) => isDrawn(next, x)).length;
  const hands = byHand === 0 ? "" : byHand === ids.length ? ", all of them placed by hand" : `, ${byHand} of them placed by hand`;
  return { ok: true, doc: next, entity: `feature:${id}`, words: `${capital(lineWords(next, { owner: "feature", id }))} is drawn${line.curve ? " as a curve" : ""} through ${count(ids.length, "point", "points")}${hands}.` };
}

/** The four corners of a rectangle on the side a to b, as deep as `through` lies from it; null when either has no length. */
export function rectangleOn(a: Point, b: Point, through: Point): [Point, Point, Point, Point] | null {
  const len = dist(a, b);
  if (len < 0.01) return null;
  const [lx, ly] = [-(b.n - a.n) / len, (b.e - a.e) / len];
  const deep = (through.e - a.e) * lx + (through.n - a.n) * ly;
  if (Math.abs(deep) < 0.01) return null;
  return [a, b, { e: b.e + lx * deep, n: b.n + ly * deep }, { e: a.e + lx * deep, n: a.n + ly * deep }];
}

/** A lot drawn by its corners. It has no label until the surveyor gives one, and the checks ask for it. */
export function addLot(doc: SurveyDocument, hand: Hand, places: readonly Place[], label = ""): Edited {
  if (doc.layers.BOUNDARY.locked) return no(LOCKED);
  if (doc.lots.length >= LOTS_MAX) return no(`The plan holds ${LOTS_MAX} lots, its most.`);
  const d = structuredClone(doc);
  const got = idsFor(d, hand, places, false);
  if ("problem" in got) return no(got.problem);
  const ids = got.ids.length > 1 && got.ids[0] === got.ids[got.ids.length - 1] ? got.ids.slice(0, -1) : got.ids;
  if (ids.length < 3) return no("A lot needs three corners at least.");
  if (new Set(ids).size < ids.length) return no("A lot's corners are each a different point: one is there twice.");
  const id = `lot-${hand.mint().replace(/-/g, "").slice(0, 12)}`;
  d.lots = [...d.lots, { id, label: label.trim().slice(0, 40), sup: "", points: ids, note: "" }];
  const s = settled(doc, d, hand);
  if (!s.ok) return s;
  const next = s.doc;
  const byHand = ids.filter((x) => isDrawn(next, x)).length;
  return { ok: true, doc: next, entity: `lot:${id}`, words: `A lot is drawn with ${ids.length} corners${byHand > 0 ? `, ${byHand === ids.length ? "all" : byHand} of them placed by hand` : ""}.${label.trim() ? "" : ' Give it its label: a print is marked "Not finished" without one.'}` };
}

/** A point added by itself, at a place given by hand. */
export function addPoint(doc: SurveyDocument, hand: Hand, at: { e: number; n: number; how: DrawnPoint["how"] }, name?: string): Edited {
  if (!Number.isFinite(at.e) || !Number.isFinite(at.n)) return no("Give both coordinates in metres.");
  if (name?.trim()) {
    const bad = nameProblem(doc, hand.points, name);
    if (bad) return no(bad);
  }
  if (!onGrid(at)) return no(TOO_FAR);
  const d = structuredClone(doc);
  const p = addDrawn(d, hand, at, { own: true, ...(name?.trim() ? { name: name.trim() } : {}) });
  if (!p) return no(FULL);
  return { ok: true, doc: d, entity: `pt:${p.id}`, words: `Point ${p.name} is added at E ${p.e.toFixed(3)}, N ${p.n.toFixed(3)}. It's drawn by hand, not surveyed.` };
}

/**
 * Words written anywhere on the plan. They start at the place they were put, and keep to that ground when the scale changes: the place is a
 * point of its own (T1, T2), which is never drawn and never counted as one of the plan's points.
 */
export function addWords(doc: SurveyDocument, hand: Hand, at: Place, words: string, max = 100): Edited {
  const text = words.trim();
  if (!text) return no("Type the words first.");
  if (text.length > 80) return no("Words on the plan hold up to 80 characters.");
  if (doc.layers.TEXT.locked) return no(LOCKED);
  if ((doc.texts ?? []).length >= max) return no(`The plan holds ${max} pieces of writing, its most.`);
  const d = structuredClone(doc);
  const got = idFor(d, hand, placesOf(d, hand.points), at, false, "T");
  if ("problem" in got) return no(got.problem);
  const id = `t-${hand.mint().replace(/-/g, "").slice(0, 12)}`;
  d.texts = [...(d.texts ?? []), { id, text, at: got.id }];
  // Put by hand, they start where they were put; beside a point, Farbaek finds them a clear place round it.
  if (!("id" in at)) d.labelOffsets = { ...d.labelOffsets, [`text:${id}`]: { dx: -1.5, dy: 0, slot: 0 } };
  return { ok: true, doc: d, entity: `text:${id}`, words: `"${text}" is on the plan.` };
}

/** A dimension line between two points of the plan: its distance is always worked out from them. */
export function addDimension(doc: SurveyDocument, hand: Hand, from: string, to: string, offset: number, max = 100): Edited {
  if (doc.layers.DIMENSIONS.locked) return no(LOCKED);
  if ((doc.dimensions ?? []).length >= max) return no(`The plan holds ${max} dimension lines, its most.`);
  if (from === to) return no("A dimension line runs between two different points.");
  const d = structuredClone(doc);
  const got = idsFor(d, hand, [{ id: from }, { id: to }], false);
  if ("problem" in got) return no(got.problem);
  const all = placesOf(d, hand.points);
  const [a, b] = got.ids.map((x) => all.get(x)!);
  if (!a || !b || dist(a, b) < 0.005) return no("Those two points are in the same place, so there's no distance between them.");
  if ((d.dimensions ?? []).some((x) => (x.from === a.id && x.to === b.id) || (x.from === b.id && x.to === a.id))) return no(`${a.pointId} to ${b.pointId} already has a dimension line.`);
  const id = `dim-${hand.mint().replace(/-/g, "").slice(0, 8)}`;
  d.dimensions = [...(d.dimensions ?? []), { id, from: a.id, to: b.id, offset: Math.max(-40, Math.min(40, offset)) }];
  return { ok: true, doc: d, entity: `dim:${id}`, words: `${a.pointId} to ${b.pointId} is dimensioned: ${metres(dist(a, b))}, worked out from the two points.` };
}

// ---- Drawn points by themselves ---------------------------------------------------------------------------------------------------------------

/** A drawn point given another name. */
export function renameDrawn(doc: SurveyDocument, hand: Hand, id: string, name: string): Edited {
  const p = isDrawn(doc, id);
  if (!p) return no("Only a point drawn by hand can be renamed: a surveyed point keeps its number.");
  const bad = nameProblem(doc, hand.points, name, id);
  if (bad) return no(bad);
  const to = name.trim();
  if (to === p.name) return no("That's its name already.");
  return { ok: true, doc: { ...doc, constructed: doc.constructed!.map((c) => (c.id === id && c.kind === "drawn" ? { ...c, name: to } : c)) }, words: `${p.name} is called ${to} now.` };
}

/** A drawn point given its coordinates. Everything drawn to it follows, since it is one point. */
export function setDrawnAt(doc: SurveyDocument, id: string, at: { e: number; n: number }, how: DrawnPoint["how"] = "typed"): Edited {
  const p = isDrawn(doc, id);
  if (!p) return no("A surveyed point isn't moved here: correct it on the Points step, where the reason is kept.");
  if (linesAt(doc, id).some((l) => lineOf(doc, l)!.locked)) return no("A line through it is on a locked layer: unlock it on the Layers tab first.");
  const to = { e: mm(at.e), n: mm(at.n) };
  if (!Number.isFinite(to.e) || !Number.isFinite(to.n)) return no("Give both coordinates in metres.");
  if (!onGrid(to)) return no(TOO_FAR);
  const far = dist(p, to);
  if (far < NO_MOVE_M) return no("That's where it already is.");
  const users = linesAt(doc, id);
  return {
    ok: true,
    doc: { ...doc, constructed: doc.constructed!.map((c) => (c.id === id && c.kind === "drawn" ? { ...c, ...to, how } : c)) },
    words: `${p.name} is moved ${metres(far)}, to E ${to.e.toFixed(3)}, N ${to.n.toFixed(3)}.${users.length > 0 ? ` ${capital(users.length > 4 ? `${users.length} lines` : andList([...new Set(users.map((l) => lineWords(doc, l)))]))} ${users.length === 1 ? "follows" : "follow"} it.` : ""}`,
  };
}

/** A drawn point that stands in for a surveyed one given back: every line through it runs through the surveyed point again. */
export function putBack(doc: SurveyDocument, hand: Hand, id: string): Edited {
  const p = isDrawn(doc, id);
  const of = p?.of ? hand.points.find((x) => x.id === p.of) : undefined;
  if (!p || !of) return no("That point doesn't stand in for a surveyed one.");
  const d = structuredClone(doc);
  const users = linesAt(d, id);
  if (users.some((l) => lineOf(d, l)!.locked)) return no("A line through it is on a locked layer: unlock it on the Layers tab first.");
  for (const l of users) {
    const line = lineOf(d, l)!;
    const n = line.list.length;
    if (line.list.some((x, k) => x === id && (line.list[k + 1] === of.id || line.list[k - 1] === of.id || (line.closed && ((k === 0 && line.list[n - 1] === of.id) || (k === n - 1 && line.list[0] === of.id)))))) return no(`${capital(lineWords(doc, l))} already runs through ${of.pointId} beside it: take ${p.name} off the line instead.`);
  }
  const before = d.features.map((f) => [...f.points]);
  for (const l of users) {
    const line = lineOf(d, l)!;
    for (let k = 0; k < line.list.length; k++) if (line.list[k] === id) line.list[k] = of.id;
    touched(d, l);
  }
  const squares: Moved["swaps"] = new Map();
  squaresFollow(d, hand, id, of.id, before, squares);
  const swap = (x: string) => (x === id ? of.id : squares.get(x)?.all ? squares.get(x)!.to : x);
  for (const a of d.adjoining) [a.from, a.to] = [swap(a.from), swap(a.to)];
  for (const x of d.dimensions ?? []) [x.from, x.to] = [swap(x.from), swap(x.to)];
  if (d.dimensions) d.dimensions = d.dimensions.filter((x) => x.from !== x.to);
  if (d.dimensions?.length === 0) delete d.dimensions;
  for (const c of d.clitches ?? []) if (!onWell(c)) [c.from, c.to] = [swap(c.from), swap(c.to)];
  for (const t of d.texts ?? []) [t.at, t.along] = [swap(t.at), t.along ? swap(t.along) : undefined];
  for (const t of d.texts ?? []) if (t.along === undefined || t.along === t.at) delete t.along;
  d.constructed = (d.constructed ?? []).map((c) => (c.kind === "strip" && c.next === id ? { ...c, next: of.id } : c.kind === "drawn" && c.id === id ? (({ own: _, ...rest }) => (void _, rest))(c) : c));
  const s = settled(doc, d, hand);
  if (!s.ok) return s;
  const { doc: next, cornerNote } = s;
  return { ok: true, doc: next, words: `Point ${of.pointId} is used again, where it was surveyed.${cornerNote}` };
}

// ---- Taking off -------------------------------------------------------------------------------------------------------------------------------

/** A finished edit, or why it couldn't be settled. */
const gives = (s: ReturnType<typeof settled>, words: string): Edited => (s.ok ? { ok: true, doc: s.doc, words: `${words}${s.cornerNote}` } : s);

/** Said when a line that ran through surveyed points goes: the points don't. */
const keeps = (hand: Hand, ids: readonly string[]): string => (hand.points.some((p) => ids.includes(p.id)) ? " The survey keeps its points." : "");

/**
 * What is selected taken off the plan, whatever it is, with what can't stand without it. A surveyed point is taken off the lines it's on; the
 * survey keeps it. Two or more things are taken off one by one by the caller, as one edit.
 */
export function removeEntity(doc: SurveyDocument, hand: Hand, entity: string): Edited {
  const at = entity.indexOf(":");
  const kind = at < 0 ? entity : entity.slice(0, at);
  const id = at < 0 ? "" : entity.slice(at + 1).split(":")[0]!;
  const d = structuredClone(doc);
  const locked = (layer: keyof SurveyDocument["layers"]) => d.layers[layer].locked;
  const gone = (key: string) => {
    delete d.labelOffsets[key];
    delete d.provenance[key];
    // How it was lettered goes with it (stage 371).
    if (d.lettering?.items?.[key]) {
      const l = tidy({ ...d.lettering, items: omit(d.lettering.items, key) });
      if (l) d.lettering = l;
      else delete d.lettering;
    }
  };
  if (kind === "feature") {
    const f = d.features.find((x) => x.id === id);
    if (!f) return no(GONE);
    if (locked(f.layer)) return no(LOCKED);
    const name = lineWords(d, { owner: "feature", id });
    d.features = d.features.filter((x) => x.id !== id);
    gone(entity);
    const lost = dropLoose(d, f.points);
    return gives(settled(doc, d, hand), `${capital(name)} is removed.${lost}${keeps(hand, f.points)}`);
  }
  if (kind === "lot" || kind === "lot-extent" || kind === "leg") {
    const l = d.lots.find((x) => x.id === id);
    if (!l) return no(GONE);
    if (locked("BOUNDARY")) return no(LOCKED);
    const name = lineWords(d, { owner: "lot", id });
    d.lots = d.lots.filter((x) => x.id !== id);
    d.adjoining = d.adjoining.filter((a) => a.lot !== id);
    if (d.sheet.extractOf === id) d.sheet.extractOf = "";
    gone(`lot:${id}`);
    delete d.labelOffsets[`lot-extent:${id}`];
    const without = withoutOrphanStrips(d);
    const lost = dropLoose(without, l.points);
    return gives(settled(doc, without, hand), `${capital(name)} is removed, with the words beside its sides.${lost}${keeps(hand, l.points)}`);
  }
  if (kind === "road") {
    const r = d.roads.find((x) => x.id === id);
    if (!r) return no(GONE);
    if (locked("ROADS")) return no(LOCKED);
    d.roads = d.roads.filter((x) => x.id !== id);
    gone(`road:${id}`);
    const lost = dropLoose(d, [...r.edgeA, ...r.edgeB]);
    return gives(settled(doc, d, hand), `${r.name.trim() || "The road"} is removed.${lost}`);
  }
  if (kind === "text") {
    const t = (d.texts ?? []).find((x) => x.id === id);
    if (!t) return no(GONE);
    if (locked("TEXT")) return no(LOCKED);
    d.texts = d.texts!.filter((x) => x.id !== id);
    if (d.texts.length === 0) delete d.texts;
    gone(entity);
    return { ok: true, doc: pruneConstructed(d), words: `"${t.text}" is removed.` };
  }
  if (kind === "dim") {
    const x = (d.dimensions ?? []).find((y) => y.id === id);
    if (!x) return no(GONE);
    if (locked("DIMENSIONS")) return no(LOCKED);
    d.dimensions = d.dimensions!.filter((y) => y.id !== id);
    if (d.dimensions.length === 0) delete d.dimensions;
    gone(entity);
    return { ok: true, doc: pruneConstructed(d), words: "The dimension line is removed." };
  }
  if (kind === "adjoining") {
    const a = d.adjoining.find((x) => x.id === id);
    if (!a) return no(GONE);
    if (locked("ADJOINING")) return no(LOCKED);
    d.adjoining = d.adjoining.filter((x) => x.id !== id);
    gone(entity);
    return { ok: true, doc: pruneConstructed(d), words: `"${a.text}" is removed.` };
  }
  if (kind === "clitch") {
    const c = (d.clitches ?? []).find((x) => x.id === id);
    if (!c) return no(GONE);
    const under = onWell(c) ? null : clitchLeg(d, c.from, c.to);
    if (under && locked(under.layer)) return no(LOCKED);
    d.clitches = d.clitches!.filter((x) => x.id !== id);
    if (d.clitches.length === 0) delete d.clitches;
    gone(entity);
    return { ok: true, doc: pruneConstructed(d), words: "The clitch is removed: the plan doesn't say whose that boundary is there now." };
  }
  if (kind === "sym") {
    const s = d.placedSymbols?.items.find((x) => x.id === id);
    if (!s || !d.placedSymbols) return no(GONE);
    return { ok: true, doc: pruneConstructed(withoutPlaced(d, id)), words: "The symbol is removed." };
  }
  if (kind === "own") {
    const w = (d.lettering?.words ?? []).find((x) => x.id === id);
    if (!w) return no(GONE);
    return { ok: true, doc: removeWords(doc, [entity]).document, words: `"${w.text.replace(/\s+/g, " ")}" is removed.` };
  }
  if (kind === "pt" || kind === "mark" || kind === "corner") return removePoint(doc, hand, id);
  return no("That's part of the sheet, so it isn't deleted: change it on the Sheet tab, or leave it off the print on the Text tab.");
}

/** A point taken off every line it's on, and a drawn one off the plan altogether. Nothing changes when one of its lines can't do without it. */
function removePoint(doc: SurveyDocument, hand: Hand, id: string): Edited {
  const all = placesOf(doc, hand.points);
  const p = all.get(id);
  if (!p) return no(GONE);
  const byHand = isDrawn(doc, id);
  const users = linesAt(doc, id);
  if (users.length === 0 && !byHand) return no(`Point ${p.pointId} isn't on a line. It's the survey's record, so it isn't deleted: to hide its mark, use the Points tab.`);
  let next = doc;
  const quiet = { ...hand, follow: false };
  for (const l of users) {
    for (;;) {
      const k = lineOf(next, l)?.list.indexOf(id) ?? -1;
      if (k < 0) break;
      const r = removeVertex(next, quiet, l, k);
      if (!r.ok) return no(r.problem === LOCKED ? `${capital(lineWords(doc, l))} is on a locked layer: unlock it on the Layers tab first.` : `${capital(lineWords(doc, l))} can't do without it: ${r.problem.charAt(0).toLowerCase()}${r.problem.slice(1)}`);
      next = r.doc;
    }
  }
  if (byHand) {
    const d = structuredClone(next);
    // Words and dimension lines that start at it go with it; nothing else can stand on a point that isn't there.
    if (d.texts) d.texts = d.texts.filter((t) => t.at !== id && t.along !== id);
    if (d.texts?.length === 0) delete d.texts;
    if (d.dimensions) d.dimensions = d.dimensions.filter((x) => x.from !== id && x.to !== id);
    if (d.dimensions?.length === 0) delete d.dimensions;
    if (d.symbols) d.symbols = d.symbols.filter((s) => s.point !== id);
    if (d.symbols?.length === 0) delete d.symbols;
    if (d.placedSymbols) d.placedSymbols = { ...d.placedSymbols, items: d.placedSymbols.items.map((s) => ("point" in s.at && s.at.point === id ? { ...s, at: { e: p.e, n: p.n } } : s)) };
    restripped(d);
    if (d.constructed) d.constructed = d.constructed.filter((c) => c.id !== id);
    delete d.labelOffsets[`pt:${id}`];
    // Strips' corners first, so none is worked out from the point that goes.
    const s = settled(doc, d, hand);
    if (!s.ok) return s;
    next = s.doc;
  }
  const from = users.length > 0 ? ` off ${users.length > 4 ? `${users.length} lines` : andList([...new Set(users.map((l) => lineWords(doc, l)))])}` : " off the plan";
  return { ok: true, doc: next, words: `${byHand ? p.pointId : `Point ${p.pointId}`} is taken${from}.${byHand ? "" : " The survey keeps the point."}` };
}

/** Several things taken off as one edit, with how many. Stops at the first that can't be, and then changes nothing. */
export function removeEntities(doc: SurveyDocument, hand: Hand, entities: readonly string[]): Edited {
  if (entities.length === 1) return removeEntity(doc, hand, entities[0]!);
  let next = doc;
  let n = 0;
  for (const e of entities) {
    const r = removeEntity(next, hand, e);
    // Taken off already with something before it (a lot's neighbours' words, a line's dimension).
    if (!r.ok && r.problem === GONE) continue;
    if (!r.ok) return no(r.problem);
    next = r.doc;
    n++;
  }
  return n > 0 ? { ok: true, doc: next, words: `${count(n, "thing is", "things are")} removed.` } : no(GONE);
}

/** Whether a line can take one more curve. */
export const roomForCurve = (f: Pick<DrawingFeature, "arcs">): boolean => (f.arcs ?? []).length < ARCS_PER_LINE;
