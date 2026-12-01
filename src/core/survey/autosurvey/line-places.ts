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
import { photoPlace, sidesOf, withinsOf, type SketchOutputReading, type SketchReadOutput } from "./sketch";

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
  /** Two readings that say different things are one writing read two ways only this close (the merge's own measure for rivals). */
  rivalPlace: 30,
  /**
   * A corner a line turns with no number written at it is a surveyed point the fit puts this close to where the corner is drawn (stage
   * 318): the reader saw no number, so the point must be right at the turn, not merely near it.
   */
  cornerAt: 40,
  /** And the point's angle between the line's numbers either side of the corner is within this of square, degrees. */
  squareWithin: 10,
  /** Points this close on the ground are one mark (a corner and the post beside it), metres: one of them at a corner is that corner. */
  oneMark: 0.25,
} as const;

export type SettleHow = "unread" | "misread" | "rival" | "corner" | "mark";

/** The angle at c between the legs to a and to b, degrees. */
const angleAt = (a: { e: number; n: number }, c: { e: number; n: number }, b: { e: number; n: number }) => {
  const [ux, uy, vx, vy] = [a.e - c.e, a.n - c.n, b.e - c.e, b.n - c.n];
  const cos = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
};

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

/**
 * The fit of one photo, and what it says about a place: the points it puts nearest, and whether a point's number is written elsewhere. Made
 * from the point readings given: every read's of the photo when there are several (stage 317), so a number one read got wrong and another
 * got right is placed by where it's really written. `ownRead` are the readings of the read being settled.
 */
function photoFit(readingsOfAll: readonly SketchOutputReading[], image: number, file: string, points: readonly SurveyPoint[], ownRead: readonly SketchOutputReading[] = readingsOfAll) {
  const readings = readingsOfAll.filter((r) => r.image === image && r.kind === "point");
  const key = (r: { text: string; x: number; y: number }) => `${r.text.trim()}|${r.x}|${r.y}`;
  const mine = new Set(ownRead.flatMap((r) => {
    const at = r.image === image && r.kind === "point" ? photoPlace(r.photoX, r.photoY) : null;
    return at ? [key({ text: r.text, ...at })] : [];
  }));
  const placed: (PlacedNumber & { mine: boolean })[] = readings.flatMap((r) => {
    const at = photoPlace(r.photoX, r.photoY);
    return at ? [{ label: r.text, file, ...at, mine: mine.has(key({ text: r.text, ...at })) }] : [];
  });
  const place = photoPlaces(placed, points, file);
  if (!place) return null;
  const index = indexPoints(points);
  const predicted = points.map((p) => ({ p, at: place(p) }));
  const pointOf = (label: string) => matchPoint(label, index).point;
  /** Point readings of a number written at its own place, as the fit has it: that point is written there, and nowhere else. */
  const ownPlaces = new Map<string, { x: number; y: number; mine: boolean }[]>();
  for (const n of placed) {
    const p = pointOf(n.label);
    if (!p) continue;
    const own = predicted.find((x) => x.p.id === p.id)!.at;
    if (dist(own, n) <= SETTLE.near) ownPlaces.set(p.id, [...(ownPlaces.get(p.id) ?? []), { x: n.x, y: n.y, mine: n.mine }]);
  }
  /**
   * The point the fit clearly puts at a place, leaving out any whose number is written at its own place somewhere else; or null. Two
   * places one read gives are two writings beyond `samePlace`; another read may place the same writing up to `sameWriting` away (the
   * merge's measure), so only farther is somewhere else (stage 317).
   */
  const notElsewhere = (x: { p: SurveyPoint }, at: { x: number; y: number }) => !(ownPlaces.get(x.p.id) ?? []).some((w) => dist(w, at) > (w.mine ? SETTLE.samePlace : SETTLE.sameWriting));
  /**
   * The surveyed point a corner drawn without a number is (stage 318): of the points the fit puts within `cornerAt` of where it's drawn,
   * not its neighbours on the line and not written somewhere else, those square between its neighbours. One is the corner; several at
   * one mark on the ground (a corner and the post beside it), the one drawn nearest; several apart, none.
   */
  const cornerAt = (at: { x: number; y: number }, before: SurveyPoint, after: SurveyPoint) => {
    const near = predicted
      .filter((x) => x.p.id !== before.id && x.p.id !== after.id && notElsewhere(x, at) && dist(x.at, at) <= SETTLE.cornerAt)
      .filter((x) => Math.abs(angleAt(before, x.p, after) - 90) <= SETTLE.squareWithin)
      .sort((a, b) => dist(a.at, at) - dist(b.at, at));
    const [first] = near;
    if (!first || near.some((x) => Math.hypot(x.p.e - first.p.e, x.p.n - first.p.n) > SETTLE.oneMark)) return null;
    return first.p;
  };
  const clearlyAt = (at: { x: number; y: number }, within: number = SETTLE.near) => {
    const free = predicted
      .filter((x) => notElsewhere(x, at))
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
  /**
   * The shots of one mark the fit puts at a place (stage 338): two or more points within `oneMark` of each other on the ground, nearest
   * there, with every other point clearly farther. A symbol drawn there with no number may be at any of them. Null otherwise.
   */
  const oneMarkAt = (at: { x: number; y: number }) => {
    const free = predicted
      .filter((x) => notElsewhere(x, at))
      .map((x) => ({ p: x.p, d: dist(x.at, at) }))
      .sort((a, b) => a.d - b.d);
    const first = free[0];
    if (!first || first.d > SETTLE.near) return null;
    const group = free.filter((x) => Math.hypot(x.p.e - first.p.e, x.p.n - first.p.n) <= SETTLE.oneMark);
    const rest = free.find((x) => !group.includes(x));
    if (group.length < 2 || (rest && rest.d < SETTLE.clearly * Math.max(...group.map((x) => x.d), 1))) return null;
    return group.map((x) => x.p);
  };
  /**
   * The surveyed point a mark with no number is drawn at (stage 338): as `clearlyAt`, except that a number written beside the mark is the
   * mark's own (review of stage 338: a box with 8 read 45 px beside it was put at another point), so only a number written farther than
   * `near` away rules its point out.
   */
  const markAt = (at: { x: number; y: number }) => {
    // One point's number written right beside the mark, and no other's: that number is the mark's, read apart from it.
    const beside = predicted.filter((x) => (ownPlaces.get(x.p.id) ?? []).some((w) => dist(w, at) <= SETTLE.sameWriting));
    if (beside.length === 1 && dist(beside[0]!.at, at) <= SETTLE.near) return { p: beside[0]!.p, d: dist(beside[0]!.at, at) };
    const free = predicted
      .filter((x) => !(ownPlaces.get(x.p.id) ?? []).some((w) => dist(w, at) > SETTLE.near))
      .map((x) => ({ p: x.p, d: dist(x.at, at) }))
      .sort((a, b) => a.d - b.d);
    const [first, second] = free;
    if (!first || first.d > SETTLE.near) return null;
    if (second && second.d < SETTLE.clearly * Math.max(first.d, 1)) return null;
    return first;
  };
  return { clearlyAt, cornerAt, markAt, offOwn, oneMarkAt, pointOf, predicted, writtenAtOwn };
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
 *
 * `allReads` are the point readings of every read of the same photos (stage 317, ADR 0321): the photo is fitted once from all of them, so
 * one read's misreads are settled by where the others read each number. Without them, the read is fitted from its own readings.
 */
export function settleRead(
  output: SketchReadOutput,
  points: readonly SurveyPoint[],
  files: readonly string[],
  allReads: readonly SketchOutputReading[] = output.readings,
): { output: SketchReadOutput; settled: SettledNumber[] } {
  const settled: SettledNumber[] = [];
  const fits = new Map<number, ReturnType<typeof photoFit>>();
  const fitOf = (image: number) => {
    if (!fits.has(image)) fits.set(image, files[image] !== undefined ? photoFit(allReads, image, files[image]!, points, output.readings) : null);
    return fits.get(image)!;
  };
  // A ? is only a line's: as a point reading, a symbol's number or an area's corner it's nothing read.
  output = {
    ...output,
    readings: output.readings.filter((r) => !(r.kind === "point" && isUnread(r.text))),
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
  // A post's box, a peg or a stone drawn with no number at it, or one that can't be read (stage 338): the surveyed point the fit clearly puts
  // where it's drawn, as a line's ? is, unless a symbol of its kind is already drawn at that point. Where the fit puts two shots of one mark
  // there (a corner and the post beside it), they're kept as the points it may be at, and asked. Otherwise it stays without a number, and
  // is asked.
  // Only a mark drawn at a point (a post, a peg, a stone): a tree, a well or a gate drawn with no number may stand anywhere (review of
  // stage 338). A box at a point where a read drew the same kind of mark with its number is that mark read twice, and goes.
  const symbols = output.symbols?.flatMap((s) => {
    if (s.at.trim() && !isUnread(s.at)) return [s];
    const blank = { ...s, at: "" };
    const at = photoPlace(s.place?.x, s.place?.y);
    const fit = at && (s.kind === "post" || s.kind === "stone") ? fitOf(s.image) : null;
    if (!fit || !at) return [blank];
    const there = fit.markAt(at);
    const drawn = there && (output.symbols ?? []).some((o) => o !== s && o.kind === s.kind && numberKey(o.at) === numberKey(there.p.pointId));
    if (drawn) return [];
    if (there) {
      settled.push({ image: s.image, ...at, read: "?", to: there.p.pointId, how: "mark" });
      return [{ ...s, at: there.p.pointId }];
    }
    const near = fit.oneMarkAt(at);
    return [near ? { ...blank, near: near.map((p) => p.pointId) } : blank];
  });
  if (symbols) output = { ...output, symbols };
  // Each line's numbers first; then its corners, which rest on what the read's other lines draw once their numbers are settled.
  const work = ((output.lines ?? []) as Line[]).map((raw) => {
    const places = Array.isArray(raw.places) && raw.places.length === raw.points.length ? raw.places : null;
    return { raw, places, fit: places ? fitOf(raw.image) : null, here: [] as { k: number; s: SettledNumber }[], pts: [...raw.points] };
  });
  for (const { raw, places, fit, here, pts } of work) {
    // Settled one by one, so a line never names one point twice: not as read, and not as settled.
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
  }
  // The legs the read's lines draw between numbers, by line, once their numbers are settled; never across a corner or a ?.
  const index = indexPoints(points);
  const legKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const legs = new Map<string, Set<number>>();
  work.forEach(({ pts }, w) => {
    const ids = pts.map((p) => (isCornerWord(p) || isUnread(p) ? null : (matchPoint(p, index).point?.id ?? null)));
    ids.forEach((id, k) => {
      const prev = k > 0 ? ids[k - 1] : null;
      if (id && prev && id !== prev) legs.set(legKey(prev, id), (legs.get(legKey(prev, id)) ?? new Set<number>()).add(w));
    });
  });
  const drawnBy = (a: string, b: string, not: number) => [...(legs.get(legKey(a, b)) ?? [])].some((w) => w !== not);
  work.forEach(({ raw, places, fit, here, pts }, w) => {
    const named = (to: string, k: number) => pts.some((p, j) => j !== k && numberKey(p) === numberKey(to));
    // A corner the line turns with no number written at it (stage 318, ADR 0322): the surveyed point the fit puts right where the corner
    // is drawn, square there between the numbers either side and not one of them, when the read's other lines already draw it to both:
    // a double wall's second stroke turning off a fence's end beside the wall's corner. A house's corner near a boundary peg has no lines
    // drawn to the peg from its own corners, and stays a corner (stage 262).
    for (let k = 1; k + 1 < pts.length && fit && places; k++) {
      if (!isCornerWord(pts[k]!)) continue;
      const at = photoPlace(places[k]?.x, places[k]?.y);
      const [before, after] = [fit.pointOf(pts[k - 1]!), fit.pointOf(pts[k + 1]!)];
      if (!at || !before || !after || before.id === after.id) continue;
      const there = fit.cornerAt(at, before, after);
      if (!there || named(there.pointId, k) || !drawnBy(before.id, there.id, w) || !drawnBy(there.id, after.id, w)) continue;
      here.push({ k, s: { image: raw.image, ...at, read: "corner", to: there.pointId, how: "corner" } });
      pts[k] = there.pointId;
    }
  });
  const lines: Line[] = [];
  for (const { raw, here, pts } of work) {
    for (const { k, s } of here) settled.push({ ...s, along: numbersBeside(pts, k, raw.closes) });
    const line: Line = { ...raw, points: pts };
    delete line.places;
    lines.push(...splitAtUnread(line));
  }
  return { output: { ...output, readings, ...(output.lines ? { lines } : {}) }, settled };
}

/**
 * The merged reads with each number the reads gave differently at one place (a 6 and a 9, or a 9, a 6 and a 5 from three reads) settled:
 * the one whose point the fit puts there, when it clearly is. The other readings go; the one kept says them all. What can't be settled
 * stays as read, each in doubt.
 */
export function settleRivals(output: SketchReadOutput, points: readonly SurveyPoint[], files: readonly string[]): { output: SketchReadOutput; settled: SettledNumber[] } {
  const settled: SettledNumber[] = [];
  const drop = new Set<number>();
  const kept = new Map<number, SketchOutputReading>();
  const all = output.readings;
  // Two readings the merge found to be one writing read two ways: either one's doubt names the other. The merge names only the last
  // pair it met, so three reads that gave three numbers leave a chain (9 with 6, 6 with 5, 5 with 6), followed here to its end (stage 317).
  const rivals = (x: SketchOutputReading, y: SketchOutputReading) => x.doubt === rivalDoubt(x.text, y.text) || y.doubt === rivalDoubt(y.text, x.text);
  for (let i = 0; i < all.length; i++) {
    const a = all[i]!;
    const at = a.kind === "point" ? photoPlace(a.photoX, a.photoY) : null;
    if (!at || drop.has(i)) continue;
    // Only the readings the merge found to be one writing read differently: two numbers written side by side are both kept.
    const near = all.flatMap((b, j) => {
      const there = j !== i && b.kind === "point" && b.image === a.image ? photoPlace(b.photoX, b.photoY) : null;
      return there && !drop.has(j) && dist(there, at) <= SETTLE.samePlace ? [j] : [];
    });
    // Each one joined is within the merge's measure of every reading already in it: a misread between two numbers written side by side
    // is a rival of each, but never makes the two of them one writing.
    const place = (k: number) => photoPlace(all[k]!.photoX, all[k]!.photoY)!;
    const group = [i];
    for (let grew = true; grew; ) {
      grew = false;
      for (const j of near) {
        if (group.includes(j) || !group.some((g) => rivals(all[g]!, all[j]!)) || group.some((g) => dist(place(g), place(j)) > SETTLE.rivalPlace)) continue;
        group.push(j);
        grew = true;
      }
    }
    const labels = [...new Set(group.map((j) => numberKey(all[j]!.text)))];
    if (labels.length < 2 || labels.some((l) => !l)) continue;
    // The fit without the readings being decided between, or any already settled away: with them, the first one's place would be its own
    // writing, and order would decide.
    const fit = files[a.image] !== undefined ? photoFit(all.filter((_, j) => !group.includes(j) && !drop.has(j)), a.image, files[a.image]!, points) : null;
    if (!fit) continue;
    const ranked = labels.map((l) => ({ l, d: fit.offOwn(l, at) })).sort((x, y) => x.d - y.d);
    const [best, next] = ranked;
    if (!best || !Number.isFinite(best.d) || best.d > SETTLE.rivalWithin || (next && next.d < SETTLE.clearly * Math.max(best.d, 1))) continue;
    const keep = group.find((j) => numberKey(all[j]!.text) === best.l)!;
    const others = [...new Set(group.filter((j) => numberKey(all[j]!.text) !== best.l).map((j) => all[j]!.text.trim()))];
    for (const j of group) if (j !== keep) drop.add(j);
    const k = all[keep]!;
    // One writing read two ways: every read's side for it stays with the reading kept (stage 323), so reads that disagree on it still do.
    const sides = group.flatMap((j) => sidesOf(all[j]!));
    const withins = group.flatMap((j) => withinsOf(all[j]!));
    kept.set(keep, { ...k, certain: false, doubt: `read as ${[k.text.trim(), ...others].join(" and as ")}; written where ${k.text.trim()} is`, ...(sides.length > 0 ? { sides } : {}), ...(withins.length > 0 ? { withins } : {}) });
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
