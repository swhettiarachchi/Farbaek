/**
 * Where a line's numbers are written (stage 312, ADR 0316). A sketch's numbers are often written turned along the lines, and a turned 6
 * and 9 read the same; a number in a post's box or at a busy corner may not be readable at all. A line that names its numbers only by
 * what they say then joins the wrong points, or can't reach the corner at all, and the lot closes the wrong way round.
 *
 * The reader now gives, for every number it lists along a line, where that number is written on the photo, and writes ? where a line ends
 * at or passes a number it can't read. Farbaek fits the places of the numbers it reads clearly to their surveyed points (the placement fit,
 * ADR 0255) and settles each line's numbers by their place, read by read, before the reads are merged:
 *
 * - **A number it can't read** (?) is the surveyed point the fit puts there, when one clearly is (within `near`, and at least `clearly`
 *   times nearer than any other) and its own number isn't written at another place.
 * - **A number written where another point belongs** is that point, when the line was read with doubt, the number is far from where its
 *   own point would be, and the other point is clearly the one there, three times nearer. A point reading so placed is settled the same.
 * - **Two numbers read at one place by different reads** (a 6 and a 9 written once) are the one whose point the fit puts there, once the
 *   reads are merged.
 *
 * A point whose number is written clearly at its own place somewhere else is never taken. What can't be settled is left as read: a ? left
 * over splits its line there, each piece running on at that end. Everything settled is kept in the sketch record, said on the plan, and
 * waits for the surveyor like everything read from a sketch. Nothing is placed by the photo: every position comes from the instrument.
 */
import { numbersBeside } from "../sketchintel/beside";
import { numberKey } from "../sketchintel/corrected";
import { indexPoints, matchPoint } from "../sketchintel/match";
import { photoPlaces, type PlacedNumber } from "../sketchintel/placement";
import type { SurveyPoint } from "../parcel";
import { rivalDoubt } from "./sketch-merge";
import { photoPlace, type SketchOutputReading, type SketchReadOutput } from "./sketch";

/** The limits, in the photo's pixels (a sent photo is about 1,000 across). */
export const SETTLE = {
  /** A number written within this of a point's place is at it. */
  near: 150,
  /** Two readings or a reading and a line's number this close are the same writing. */
  samePlace: 40,
  /** The point taken must be at least this many times nearer than any other. */
  clearly: 2,
  /** A number taken as another point's must be at least this many times farther from its own. */
  misplaced: 3,
  /** Between two readings of one writing, the one taken must be within this of its place. */
  rivalWithin: 300,
  /** Two reads' places for one writing are this close (the merge's own measure): a number settled there is said once. */
  sameWriting: 60,
} as const;

export type SettleHow = "unread" | "misread" | "rival";

/** One number Farbaek settled by its place: on which photo, where it's written, as it was read, the point it is, and why. */
export interface SettledNumber {
  image: number;
  x: number;
  y: number;
  read: string;
  to: string;
  how: SettleHow;
  /** For a number on a line: the numbers beside it on that line, so only a line drawn between them says it was settled. */
  along?: string[];
}

type Line = NonNullable<SketchReadOutput["lines"]>[number] & { places?: ({ x: number; y: number } | null)[] };

const UNREAD = /^\?+$/;
const isUnread = (s: string) => UNREAD.test(s.trim());
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** The fit of one photo, and what it says about a place: the points it puts nearest, and whether a point's number is written elsewhere. */
function photoFit(output: SketchReadOutput, image: number, file: string, points: readonly SurveyPoint[]) {
  const readings = output.readings.filter((r) => r.image === image && r.kind === "point");
  const placed: PlacedNumber[] = readings.flatMap((r) => {
    const at = photoPlace(r.photoX, r.photoY);
    return at ? [{ label: r.text, file, ...at }] : [];
  });
  const place = photoPlaces(placed, points, file);
  if (!place) return null;
  const index = indexPoints(points);
  const predicted = points.map((p) => ({ p, at: place(p) }));
  const pointOf = (label: string) => matchPoint(label, index).point;
  /** Point readings of a number written at its own place, as the fit has it: that point is written there, and nowhere else. */
  const ownPlaces = new Map<string, { x: number; y: number }[]>();
  for (const n of placed) {
    const p = pointOf(n.label);
    if (!p) continue;
    const own = predicted.find((x) => x.p.id === p.id)!.at;
    if (dist(own, n) <= SETTLE.near) ownPlaces.set(p.id, [...(ownPlaces.get(p.id) ?? []), { x: n.x, y: n.y }]);
  }
  /** The point the fit clearly puts at a place, leaving out any whose number is written at its own place somewhere else; or null. */
  const clearlyAt = (at: { x: number; y: number }, within: number = SETTLE.near) => {
    const free = predicted
      .filter((x) => !(ownPlaces.get(x.p.id) ?? []).some((w) => dist(w, at) > SETTLE.samePlace))
      .map((x) => ({ p: x.p, d: dist(x.at, at) }))
      .sort((a, b) => a.d - b.d);
    const [first, second] = free;
    if (!first || first.d > within) return null;
    // Two points at one mark (an electric post beside a corner) are never told apart by a sketch.
    if (second && second.d < SETTLE.clearly * Math.max(first.d, 1)) return null;
    return first;
  };
  /** How far a number is written from where its own point would be; Infinity when it isn't a surveyed point. */
  const offOwn = (label: string, at: { x: number; y: number }) => {
    const p = pointOf(label);
    return p ? dist(predicted.find((x) => x.p.id === p.id)!.at, at) : Infinity;
  };
  /** Where a number's own point is written at its own place on this photo, by the readings. */
  const writtenAtOwn = (label: string) => {
    const p = pointOf(label);
    return p ? (ownPlaces.get(p.id) ?? []) : [];
  };
  return { clearlyAt, offOwn, pointOf, predicted, writtenAtOwn };
}

/**
 * The number a reading or a line's number at a place is, when it was read as something else: the point clearly there, when the number read
 * is far from its own point and that one is three times nearer. Null when it stands as read.
 */
function misreadAt(fit: NonNullable<ReturnType<typeof photoFit>>, label: string, at: { x: number; y: number }): string | null {
  if (isUnread(label) || /^corner$/i.test(label.trim())) return null;
  const off = fit.offOwn(label, at);
  if (!Number.isFinite(off) || off <= SETTLE.near) return null;
  // The number is also written at its own place, near enough that this place may only be a rough one for that writing: it stands. A
  // number written twice, once far away (a turned 6 on another line), is the misread one (stage 308 review).
  if (fit.writtenAtOwn(label).some((w) => dist(w, at) <= SETTLE.rivalWithin)) return null;
  // A sketch is often drawn squeezed away from the land (a road's far side), so the point there may be up to twice `near` from where
  // the fit puts it; the number's own point must then be three times farther still.
  const there = fit.clearlyAt(at, SETTLE.rivalWithin);
  if (!there || numberKey(there.p.pointId) === numberKey(label) || off < SETTLE.misplaced * Math.max(there.d, 1)) return null;
  return there.p.pointId;
}

const isCornerWord = (s: string) => /^corner$/i.test(s.trim());


/**
 * A line's numbers, split where a ? is left: each piece of two or more numbers is kept, running on at a split end. A closed outline is
 * opened at its first ?, so the side that closed it stays in the piece that runs round from there.
 */
function splitAtUnread(l: Line): Line[] {
  const at = l.points.findIndex(isUnread);
  if (at < 0) return [l];
  const seq = l.closes ? [...l.points.slice(at + 1), ...l.points.slice(0, at + 1)] : l.points;
  const pieces: { pts: string[]; openStart: boolean; openEnd: boolean }[] = [];
  let run: string[] = [];
  let openStart = l.closes || l.runsOn === "start" || l.runsOn === "both";
  for (const p of seq) {
    if (!isUnread(p)) {
      run.push(p);
      continue;
    }
    pieces.push({ pts: run, openStart, openEnd: true });
    run = [];
    openStart = true;
  }
  pieces.push({ pts: run, openStart, openEnd: !l.closes && (l.runsOn === "end" || l.runsOn === "both") });
  const rest: Line = { ...l };
  delete rest.runsOn;
  const out: Line[] = [];
  for (const piece of pieces) {
    const pts = piece.pts.filter((p, k) => k === 0 || numberKey(p) !== numberKey(piece.pts[k - 1]!));
    // A corner word at a piece's end has nothing to turn between.
    while (pts.length > 0 && isCornerWord(pts[0]!)) pts.shift();
    while (pts.length > 0 && isCornerWord(pts.at(-1)!)) pts.pop();
    if (pts.length < 2) continue;
    const runsOn = piece.openStart && piece.openEnd ? "both" : piece.openStart ? "start" : piece.openEnd ? "end" : null;
    out.push({ ...rest, points: pts, closes: false, certain: false, ...(runsOn ? { runsOn } : {}) });
  }
  return out;
}

/**
 * One read settled by where its numbers are written: each line's ? and misread numbers, and each misread point reading, as above. The
 * places are dropped from the lines once used; a ? that can't be settled splits its line. Without enough numbers read clearly to fit a
 * photo, its lines are only split.
 */
export function settleRead(output: SketchReadOutput, points: readonly SurveyPoint[], files: readonly string[]): { output: SketchReadOutput; settled: SettledNumber[] } {
  const settled: SettledNumber[] = [];
  const fits = new Map<number, ReturnType<typeof photoFit>>();
  const fitOf = (image: number) => {
    if (!fits.has(image)) fits.set(image, files[image] !== undefined ? photoFit(output, image, files[image]!, points) : null);
    return fits.get(image)!;
  };
  // A ? is only a line's: as a point reading, a symbol's number or an area's corner it's nothing read.
  output = {
    ...output,
    readings: output.readings.filter((r) => !(r.kind === "point" && isUnread(r.text))),
    ...(output.symbols ? { symbols: output.symbols.map((s) => (isUnread(s.at) ? { ...s, at: "" } : s)) } : {}),
    ...(output.areas ? { areas: output.areas.map((a) => (a.around.some(isUnread) ? { ...a, around: [] } : a)) } : {}),
  };
  // Point readings first, against the fit of every reading on the photo.
  const readings: SketchOutputReading[] = output.readings.map((r) => {
    if (r.kind !== "point" || r.certain === true) return r;
    const at = photoPlace(r.photoX, r.photoY);
    const fit = at ? fitOf(r.image) : null;
    const to = fit && at ? misreadAt(fit, r.text, at) : null;
    if (!to || !at) return r;
    settled.push({ image: r.image, ...at, read: r.text.trim(), to, how: "misread" });
    return { ...r, text: to, certain: false, doubt: `read as ${r.text.trim()}, written where ${to} is` };
  });
  const lines: Line[] = [];
  for (const raw of (output.lines ?? []) as Line[]) {
    const places = Array.isArray(raw.places) && raw.places.length === raw.points.length ? raw.places : null;
    const fit = places ? fitOf(raw.image) : null;
    const here: { k: number; s: SettledNumber }[] = [];
    // Settled one by one, so a line never names one point twice: not as read, and not as settled.
    const pts = [...raw.points];
    const named = (to: string, k: number) => pts.some((p, j) => j !== k && numberKey(p) === numberKey(to));
    for (let k = 0; k < pts.length && fit && places; k++) {
      const label = pts[k]!;
      const at = photoPlace(places[k]?.x, places[k]?.y);
      if (!at) continue;
      if (isUnread(label)) {
        const there = fit.clearlyAt(at);
        if (!there || named(there.p.pointId, k)) continue;
        here.push({ k, s: { image: raw.image, ...at, read: "?", to: there.p.pointId, how: "unread" } });
        pts[k] = there.p.pointId;
        continue;
      }
      if (raw.certain) continue;
      const to = misreadAt(fit, label, at);
      if (!to || named(to, k)) continue;
      here.push({ k, s: { image: raw.image, ...at, read: label.trim(), to, how: "misread" } });
      pts[k] = to;
    }
    for (const { k, s } of here) settled.push({ ...s, along: numbersBeside(pts, k, raw.closes) });
    const line: Line = { ...raw, points: pts };
    delete line.places;
    lines.push(...splitAtUnread(line));
  }
  return { output: { ...output, readings, ...(output.lines ? { lines } : {}) }, settled };
}

/**
 * The merged reads with each number two reads gave differently at one place (a 6 and a 9) settled: the one whose point the fit puts there,
 * when it clearly is. The other reading goes; the one kept says both. What can't be settled stays as both, each in doubt.
 */
export function settleRivals(output: SketchReadOutput, points: readonly SurveyPoint[], files: readonly string[]): { output: SketchReadOutput; settled: SettledNumber[] } {
  const settled: SettledNumber[] = [];
  const drop = new Set<number>();
  const kept = new Map<number, SketchOutputReading>();
  const all = output.readings;
  for (let i = 0; i < all.length; i++) {
    const a = all[i]!;
    const at = a.kind === "point" ? photoPlace(a.photoX, a.photoY) : null;
    if (!at || drop.has(i)) continue;
    // Only the readings the merge found to be one writing read two ways: two numbers written side by side are both kept.
    const group = [
      i,
      ...all.flatMap((b, j) => {
        const there = j !== i && b.kind === "point" && b.image === a.image ? photoPlace(b.photoX, b.photoY) : null;
        return there && !drop.has(j) && dist(there, at) <= SETTLE.samePlace && a.doubt === rivalDoubt(a.text, b.text) && b.doubt === rivalDoubt(b.text, a.text) ? [j] : [];
      }),
    ];
    const labels = [...new Set(group.map((j) => numberKey(all[j]!.text)))];
    if (labels.length < 2 || labels.some((l) => !l)) continue;
    // The fit without the readings being decided between: with them, the first one's place would be its own writing, and order would decide.
    const fit = files[a.image] !== undefined ? photoFit({ ...output, readings: all.filter((_, j) => !group.includes(j)) }, a.image, files[a.image]!, points) : null;
    if (!fit) continue;
    const ranked = labels.map((l) => ({ l, d: fit.offOwn(l, at) })).sort((x, y) => x.d - y.d);
    const [best, next] = ranked;
    if (!best || !Number.isFinite(best.d) || best.d > SETTLE.rivalWithin || (next && next.d < SETTLE.clearly * Math.max(best.d, 1))) continue;
    const keep = group.find((j) => numberKey(all[j]!.text) === best.l)!;
    const others = [...new Set(group.filter((j) => numberKey(all[j]!.text) !== best.l).map((j) => all[j]!.text.trim()))];
    for (const j of group) if (j !== keep) drop.add(j);
    const k = all[keep]!;
    kept.set(keep, { ...k, certain: false, doubt: `read as ${[k.text.trim(), ...others].join(" and as ")}; written where ${k.text.trim()} is` });
    for (const o of others) settled.push({ image: a.image, ...at, read: o, to: k.text.trim(), how: "rival" });
  }
  if (drop.size === 0) return { output, settled };
  return { output: { ...output, readings: all.flatMap((r, i) => (drop.has(i) ? [] : [kept.get(i) ?? r])) }, settled };
}

/** Settled numbers from several reads as one list: the same number settled at one place by more than one read is said once. */
export function mergeSettled(lists: readonly (readonly SettledNumber[])[]): (SettledNumber & { reads: number })[] {
  const out: (SettledNumber & { reads: number })[] = [];
  for (const list of lists) {
    const counted = new Set<number>();
    for (const s of list) {
      let k = out.findIndex((x) => x.image === s.image && x.read === s.read && x.to === s.to && dist(x, s) <= SETTLE.sameWriting);
      if (k < 0) {
        out.push({ ...s, reads: 0 });
        k = out.length - 1;
      }
      if (!counted.has(k)) out[k]!.reads++;
      counted.add(k);
      if (s.along) out[k]!.along = [...new Set([...(out[k]!.along ?? []), ...s.along])].slice(0, 4);
    }
  }
  return out;
}
