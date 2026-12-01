/**
 * Two reads of the same sketch photos, merged into one (stage 252, ADR 0260). A model reading a hand-drawn sketch misses a different
 * line or number each time: on the owner's real job, one read had the north wall and another the west, so neither closed the lot. Read
 * twice and merged, what either read saw is kept, and what only one saw is said to be in doubt.
 *
 * - **Lines, by their segments.** The first read's lines stand as read. Every run of segments (between consecutive numbers) the second
 *   read drew and the first didn't is added as a line of its own, with the second read's label and style. A line the second read didn't
 *   draw in full is kept, read with doubt; so is every line only the second read drew.
 * - **Readings, symbols and areas** are kept once: a reading both reads gave (the same writing, kind and ends, near the same place on
 *   the photo) is one reading, certain only if both were sure of it. Where the two reads give the same place different writing of the
 *   same kind (a 6 and a 9), both are kept, each with doubt naming the other. A reading only one read gave stays as that read gave it:
 *   a read that leaves something out hasn't disagreed with it.
 * - Nothing is invented: every number, line and word comes from one of the two reads, as written there.
 */
import { numberKey } from "../sketchintel/corrected";
import type { DrawingAnswer } from "../sketchintel/drawing";
import { CLITCHES_PER_READ, DRAWING_LIMITS } from "../sketchintel/drawing";
import { sidesOf, withinsOf, type SketchOutputReading, type SketchReadOutput } from "./sketch";

type Line = DrawingAnswer["lines"][number];

/** How near two readings of the same writing are on the photo, in its pixels, to be the same one. */
const SAME_WRITING = 60;

const label = (s: string) => s.trim();

/** Two reads' places for one symbol drawn with no number are this close, photo pixels (the merge's measure for one writing). */
const SYMBOL_SAME_PLACE = 60;
/** A segment between two numbers, either way round, with the numbers as the engine matches them ("07" is 7); null when both ends are one number. */
const edgeKey = (image: number, p: string, q: string): string | null => {
  const [a, b] = [numberKey(p), numberKey(q)].sort();
  return a === b ? null : `${image}|${a}|${b}`;
};

/** A line's segments: each pair of consecutive numbers, and the closing one when it closes (none when its last number is its first). */
function edgesOf(l: Line): string[] {
  const pts = l.points.map(label);
  const out: string[] = [];
  for (let k = 0; k + 1 < pts.length; k++) {
    const e = edgeKey(l.image, pts[k]!, pts[k + 1]!);
    if (e) out.push(e);
  }
  if (l.closes && pts.length > 2) {
    const e = edgeKey(l.image, pts.at(-1)!, pts[0]!);
    if (e) out.push(e);
  }
  return out;
}

/** The word a read writes where a line turns a square corner with no number (stage 262, ADR 0270). */
const isCorner = (s: string) => /^corner$/i.test(s.trim());

/** The segments a read draws with a square corner between their numbers; a closed line's closing one too. */
function cornerEdges(l: Line): string[] {
  const pts = l.points.map(label);
  const out: string[] = [];
  let prev: string | null = null;
  let pending = false;
  for (const p of pts) {
    if (isCorner(p)) {
      pending = prev !== null;
      continue;
    }
    if (pending && prev !== null) {
      const e = edgeKey(l.image, prev, p);
      if (e) out.push(e);
    }
    prev = p;
    pending = false;
  }
  const first = pts.find((p) => !isCorner(p));
  if (l.closes && pending && prev !== null && first !== undefined) {
    const e = edgeKey(l.image, prev, first);
    if (e) out.push(e);
  }
  return out;
}

/** A line's numbers alone, its corners set aside to be counted on their own. */
const numbersOnly = (l: Line): Line => ({ ...l, points: l.points.filter((p) => !isCorner(p)) });

/** A line with "corner" put back between the numbers of each segment that enough reads drew with one. */
function withCorners(l: Line, keep: (key: string) => boolean): Line {
  const pts = l.points;
  const out: string[] = [];
  pts.forEach((p, k) => {
    const e = k > 0 ? edgeKey(l.image, pts[k - 1]!, p) : null;
    if (e && keep(e)) out.push("corner");
    out.push(p);
  });
  const closing = l.closes && pts.length > 2 ? edgeKey(l.image, pts.at(-1)!, pts[0]!) : null;
  if (closing && keep(closing)) out.push("corner");
  return { ...l, points: out };
}

/** The lines of two reads, merged by their segments. */
export function mergeLines(first: readonly Line[], second: readonly Line[]): Line[] {
  const seenFirst = new Set(first.flatMap(edgesOf));
  const seenSecond = new Set(second.flatMap(edgesOf));
  // The first read's lines, certain only where the second read drew every segment of them too.
  const out: Line[] = first.map((l) => ({ ...l, certain: l.certain && edgesOf(l).every((e) => seenSecond.has(e)) }));
  const added = new Set<string>();
  for (const l of second) {
    const pts = l.points.map(label);
    // The runs of consecutive numbers along this line whose segments the first read didn't draw. A run carries on past an end only
    // where the line did (stage 261): from its first number, or past its last.
    let run: string[] = [];
    let runStart = 0;
    const onStart = !l.closes && (l.runsOn === "start" || l.runsOn === "both");
    const onEnd = !l.closes && (l.runsOn === "end" || l.runsOn === "both");
    const flush = () => {
      if (run.length >= 2) {
        const [s, e] = [onStart && runStart === 0, onEnd && runStart + run.length === pts.length];
        const runsOn = s && e ? "both" : s ? "start" : e ? "end" : undefined;
        out.push({ image: l.image, points: run, label: l.label, style: l.style, closes: false, certain: false, ...(runsOn ? { runsOn } : {}) });
      }
      run = [];
    };
    for (let k = 0; k + 1 < pts.length; k++) {
      const key = edgeKey(l.image, pts[k]!, pts[k + 1]!);
      if (key === null || seenFirst.has(key) || added.has(key)) {
        flush();
        continue;
      }
      added.add(key);
      if (run.length === 0) {
        run.push(pts[k]!);
        runStart = k;
      }
      run.push(pts[k + 1]!);
    }
    flush();
    // A closed outline the first read didn't draw at all comes over closed, as drawn.
    if (l.closes && pts.length > 2) {
      const key = edgeKey(l.image, pts.at(-1)!, pts[0]!);
      if (key !== null && !seenFirst.has(key) && !added.has(key)) {
        added.add(key);
        out.push({ image: l.image, points: [pts.at(-1)!, pts[0]!], label: l.label, style: l.style, closes: false, certain: false });
      }
    }
  }
  return out.slice(0, DRAWING_LIMITS.lines);
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const near = (a: SketchOutputReading, b: SketchOutputReading) =>
  a.photoX === undefined || a.photoY === undefined || b.photoX === undefined || b.photoY === undefined || Math.hypot(a.photoX - b.photoX, a.photoY - b.photoY) <= SAME_WRITING;
const sameReading = (a: SketchOutputReading, b: SketchOutputReading) =>
  a.image === b.image && a.kind === b.kind && norm(a.text) === norm(b.text) && label(a.from) === label(b.from) && label(a.to) === label(b.to) && near(a, b);

/**
 * What a reading says when another read gave the same writing differently: how the writing is settled by its place later (stage 312)
 * knows two readings for one writing, and never two numbers written side by side.
 */
export const rivalDoubt = (text: string, other: string) => `read once as ${text} and once as ${other}`;

/** Two readings of the same kind written at the same place, as both reads placed them, that say different things: a 6 and a 9. */
const rival = (a: SketchOutputReading, b: SketchOutputReading) =>
  a.image === b.image && a.kind === b.kind && norm(a.text) !== norm(b.text) && a.photoX !== undefined && a.photoY !== undefined && b.photoX !== undefined && b.photoY !== undefined && Math.hypot(a.photoX - b.photoX, a.photoY - b.photoY) <= SAME_WRITING / 2;

/**
 * The readings of two reads, each kept once; one both reads gave is certain only if both were sure of it. Where the reads give one
 * place different writing of the same kind, both stay, each in doubt naming the other.
 */
export function mergeReadings(first: readonly SketchOutputReading[], second: readonly SketchOutputReading[]): SketchOutputReading[] {
  const out = first.map((r) => ({ ...r }));
  const fromFirst = out.length;
  for (const r of second) {
    const twin = out.find((x) => sameReading(x, r));
    if (!twin) {
      const added = { ...r };
      for (const x of out.slice(0, fromFirst)) {
        if (!rival(x, added)) continue;
        x.certain = false;
        x.doubt = rivalDoubt(x.text, added.text);
        added.certain = false;
        added.doubt = rivalDoubt(added.text, x.text);
      }
      out.push(added);
      continue;
    }
    // Each read's side for this writing is kept (stage 323): which side the number is on is settled by what most of them say.
    const sides = [...sidesOf(twin), ...sidesOf(r)];
    if (sides.length > 0) twin.sides = sides;
    const withins = [...withinsOf(twin), ...withinsOf(r)];
    if (withins.length > 0) twin.withins = withins;
    if (twin.certain !== false && r.certain === false) {
      twin.certain = false;
      if (!twin.doubt && r.doubt) twin.doubt = r.doubt;
    }
  }
  return out;
}

/**
 * Several reads of the same photos as one (stage 257, ADR 0265): merged two at a time as below, then each line split where the reads
 * stop agreeing, and marked with how many reads drew it (`reads`): the least, over its segments, of the reads that drew that segment.
 * So a segment only one of three reads drew is a line of its own, read once, which the lot isn't drawn from while the reads agree on
 * another outline. With one read only, that read as it is.
 */
export function mergeSketchReads(first: SketchReadOutput, ...rest: (SketchReadOutput | null)[]): SketchReadOutput {
  const others = rest.filter((r): r is SketchReadOutput => r !== null);
  if (others.length === 0) return first;
  // Square corners without numbers (stage 262, ADR 0270) are set aside and counted by segment, then put back where at least half the
  // reads drew one: one read's slip neither adds a corner nor loses one.
  const corners = new Map<string, number>();
  for (const r of [first, ...others]) for (const k of new Set((r.lines ?? []).flatMap(cornerEdges))) corners.set(k, (corners.get(k) ?? 0) + 1);
  const strip = (r: SketchReadOutput): SketchReadOutput => ({ ...r, lines: (r.lines ?? []).map(numbersOnly) });
  // Each read's clitches told apart by its number, at most CLITCHES_PER_READ from each (review of stage 333): how many reads saw a
  // clitch is counted by read, and no read crowds out another's.
  const reads = [first, ...others].map(strip).map((r, i) => (r.clitches ? { ...r, clitches: r.clitches.slice(0, CLITCHES_PER_READ).map((c) => ({ ...c, read: i + 1 })) } : r));
  const merged = reads.slice(1).reduce((acc, r) => mergeTwo(acc, r), reads[0]!);
  const votes = new Map<string, number>();
  for (const r of reads) for (const k of new Set((r.lines ?? []).flatMap(edgesOf))) votes.set(k, (votes.get(k) ?? 0) + 1);
  const need = Math.ceil(reads.length / 2);
  return { ...merged, lines: splitByAgreement(merged.lines ?? [], votes).map((l) => withCorners(l, (k) => (corners.get(k) ?? 0) >= need)).slice(0, DRAWING_LIMITS.lines) };
}

/**
 * Each line in runs whose segments the same number of reads drew, each marked with that number; a segment between one number (its
 * ends the same) keeps its neighbours' run.
 */
function splitByAgreement(lines: readonly Line[], votes: ReadonlyMap<string, number>): Line[] {
  const out: Line[] = [];
  for (const l of lines) {
    const pts = l.points.map(label);
    const segs = pts.slice(1).map((q, k) => edgeKey(l.image, pts[k]!, q));
    const closing = l.closes && pts.length > 2 ? edgeKey(l.image, pts.at(-1)!, pts[0]!) : null;
    const count = (k: string | null) => (k === null ? null : (votes.get(k) ?? 1));
    const all = [...segs, ...(closing !== null ? [closing] : [])].map(count).filter((x): x is number => x !== null);
    // One run: the line as it is, closed or not, with its least count.
    if (all.length === 0 || all.every((c) => c === all[0])) {
      out.push({ ...l, reads: all.length ? all[0]! : 1 });
      continue;
    }
    // Runs of consecutive segments with the same count; a closed line's closing segment is its own run. A piece carries on past an end
    // only where the line did: its first piece at the start, its last at the end.
    const onStart = !l.closes && (l.runsOn === "start" || l.runsOn === "both");
    const onEnd = !l.closes && (l.runsOn === "end" || l.runsOn === "both");
    const ends = (first: boolean, last: boolean) => (first && onStart && last && onEnd ? "both" : first && onStart ? "start" : last && onEnd ? "end" : undefined);
    let run: string[] = [pts[0]!];
    let runStart = 0;
    let runCount: number | null = null;
    const flush = () => {
      if (run.length < 2) return;
      const { runsOn: _drop, ...rest } = l;
      void _drop;
      const runsOn = ends(runStart === 0, runStart + run.length === pts.length);
      out.push({ ...rest, points: run, closes: false, certain: false, reads: runCount ?? 1, ...(runsOn ? { runsOn } : {}) });
    };
    segs.forEach((k, i) => {
      const c = count(k) ?? runCount ?? 1;
      if (runCount !== null && c !== runCount) {
        flush();
        run = [pts[i]!];
        runStart = i;
      }
      runCount = c;
      run.push(pts[i + 1]!);
    });
    flush();
    if (closing !== null) out.push({ ...l, points: [pts.at(-1)!, pts[0]!], closes: false, certain: false, reads: count(closing) ?? 1, runsOn: undefined });
  }
  return out;
}

/** Two reads of the same photos as one. */
function mergeTwo(first: SketchReadOutput, second: SketchReadOutput): SketchReadOutput {
  const symbols = [...(first.symbols ?? [])];
  for (const s of second.symbols ?? []) {
    // Two boxes with no number are one only where they're drawn at one place (stage 338): a post at one corner and a post at another
    // aren't one symbol for both having no number.
    const samePlace = (x: typeof s) => label(x.at) !== "" || !x.place || !s.place || Math.hypot(x.place.x - s.place.x, x.place.y - s.place.y) <= SYMBOL_SAME_PLACE;
    const k = symbols.findIndex((x) => x.image === s.image && x.kind === s.kind && label(x.at) === label(s.at) && samePlace(x));
    if (k < 0) symbols.push(s);
    // One symbol read with writing at it and once without (stage 331): the writing is kept, whichever read came first. A box with a dot
    // is a boundary stone only by its writing, so which read is first must never decide whether BS is read.
    else if (!symbols[k]!.label.trim() && s.label.trim()) symbols[k] = { ...s, ...(s.near ?? symbols[k]!.near ? { near: s.near ?? symbols[k]!.near } : {}) };
    // Where two shots of one mark are, as either read saw them (review of stage 338).
    else if (!symbols[k]!.near && s.near) symbols[k] = { ...symbols[k]!, near: s.near };
  }
  const areas = [...(first.areas ?? [])];
  // An area by its corners; one without numbered corners, by its name.
  const aroundKey = (a: { around: string[]; label: string }) => (a.around.length > 0 ? [...a.around.map(numberKey)].sort().join(",") : `name:${norm(a.label)}`);
  for (const a of second.areas ?? []) if (!areas.some((x) => x.image === a.image && aroundKey(x) === aroundKey(a))) areas.push(a);
  const unreadable = [...first.unreadable];
  for (const u of second.unreadable) if (!unreadable.some((x) => norm(x) === norm(u))) unreadable.push(u);
  return {
    readings: mergeReadings(first.readings, second.readings),
    unreadable,
    lines: mergeLines(first.lines ?? [], second.lines ?? []),
    symbols: symbols.slice(0, DRAWING_LIMITS.symbols),
    areas: areas.slice(0, DRAWING_LIMITS.areas),
    // Every read's clitches kept apart (stage 333): how many reads saw each kind and side is what the card says.
    ...(first.clitches || second.clitches ? { clitches: [...(first.clitches ?? []), ...(second.clitches ?? [])].slice(0, DRAWING_LIMITS.clitches) } : {}),
  };
}
