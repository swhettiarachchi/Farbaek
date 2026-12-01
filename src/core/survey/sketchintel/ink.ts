/**
 * Ink evidence (stage 347, ADR 0349): whether a pen line runs between two points on a photographed field sketch, measured from the
 * photo's pixels by plain arithmetic, no model. An independent third opinion beside the model reads and checks, which can share a
 * misreading; this can't, since it only looks at where the paper is darker than round it.
 *
 * What it can and can't say:
 * - "ink": pen ink runs along most of the way between the two places, each end free to move a little (a sketch isn't drawn to scale,
 *   and the fit puts a point whose number wasn't read off its mark).
 * - "no_ink": even with that freedom, most of the way is bare paper, and both ends are where their own numbers are read written. A line
 *   isn't drawn there. Where only the fit places an end it may be further off its mark than an end can move (measured on a real job: a
 *   road edge's points the reads didn't number sat below the road as drawn), so bare paper there is "unclear", never "no_ink".
 * - "unclear": in between, too short, or off the photo.
 * - And whether the ends are "alone": no other surveyed point within reach of either. Two points drawn almost on top of each other (two
 *   shots of one post) can't be told apart by ink, so "ink" with an end not alone confirms a stroke there, not which point it ends at.
 *
 * Measured on two real jobs' sketches before it was built: every drawn line whose ends it could tell scored 80% or more, undrawn lines
 * with ends clear of other points well under. Nothing is measured from a photo: this only says what's drawn.
 */

import { INK_LIMITS } from "./check-record";

/** The method's name and version, kept with each record: a later method's numbers aren't compared with these. */
export const INK_METHOD = "ink/1";
/** How much darker than the paper round it a pixel must be to count as pen, of 255: above a notebook's ruled lines. */
export const INK_CONTRAST = 40;
/** How far across the line ink may lie and still count, px: a hand stroke wobbles. */
export const INK_BAND = 3;
/** The share of the photo's shorter side left at each end, where numbers and marks are written, and how far an end may move. */
export const INK_SKIP_SHARE = 0.02;
export const INK_REACH_SHARE = 0.055;
/** The share of the way with ink for "ink", and at or below which it's "no_ink". */
export const INK_YES = 0.8;
export const INK_NO = 0.35;
/** The share the whole line moved must reach before each end is searched on its own: below it, bare paper isn't searched twice. */
export const INK_REFINE_FROM = 0.2;
/** At most this many segments measured in one read: the rest are "unclear". */
export const INK_MAX_SEGMENTS = 60;
/** The paper's own brightness is a blur this share of the photo's shorter side wide (at least 4 px): wider than a pen line, narrower than a shadow. */
export const inkPaperBlur = (img: { width: number; height: number }) => Math.max(4, Math.min(img.width, img.height) * 0.019);

export interface InkImage {
  width: number;
  height: number;
  /** Greyscale, row by row, 0 black to 255 white. */
  gray: Uint8Array;
  /** The paper's own brightness round each pixel (a wide blur of the same), so shadow and the page's curl don't count as ink. */
  paper: Uint8Array;
}

export interface Place {
  x: number;
  y: number;
}

export type InkVerdict = "ink" | "no_ink" | "unclear";

/** How much darker than the paper a pixel is, 0 off the photo. */
function darker(img: InkImage, x: number, y: number): number {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= img.width || yi >= img.height) return 0;
  const i = yi * img.width + xi;
  return img.paper[i]! - img.gray[i]!;
}

/** The ends' room at a photo's size: what's left at each end, and how far an end may move. */
export function inkRoom(img: Pick<InkImage, "width" | "height">): { skip: number; reach: number } {
  const short = Math.min(img.width, img.height);
  return { skip: Math.max(8, short * INK_SKIP_SHARE), reach: Math.max(24, short * INK_REACH_SHARE) };
}

/** The share of the way from a to b (less `skip` at each end) with ink within the band across it, and the longest stretch without. */
export function coverBetween(img: InkImage, a: Place, b: Place, skip: number): { cover: number; gap: number } {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len <= 2 * skip) return { cover: 0, gap: 1 };
  const [ux, uy] = [(b.x - a.x) / len, (b.y - a.y) / len];
  const [nx, ny] = [-uy, ux];
  const steps = Math.max(4, Math.floor((len - 2 * skip) / 2));
  let hit = 0;
  let run = 0;
  let longest = 0;
  for (let k = 0; k <= steps; k++) {
    const t = skip + ((len - 2 * skip) * k) / steps;
    const [px, py] = [a.x + ux * t, a.y + uy * t];
    let found = false;
    for (let o = -INK_BAND; o <= INK_BAND && !found; o++) if (darker(img, px + nx * o, py + ny * o) >= INK_CONTRAST) found = true;
    if (found) {
      hit++;
      run = 0;
    } else longest = Math.max(longest, ++run);
  }
  return { cover: hit / (steps + 1), gap: longest / (steps + 1) };
}

/**
 * The best share of the way with ink, each end free within `reach`: first the whole line moved, then each end on its own round the best
 * move with the other held, twice over, in coarse steps. About 900 tries a segment at most, so one segment never holds the server for
 * long (review of stage 347: searching both ends at once took 15,000 tries and most of a second). Stops early once it's plainly ink.
 */
export function inkAlong(img: InkImage, a: Place, b: Place): { cover: number; gap: number; a: Place; b: Place } {
  const { skip, reach } = inkRoom(img);
  const step = Math.max(3, Math.round(reach / 10));
  let best = { ...coverBetween(img, a, b, skip), a, b };
  const take = (pa: Place, pb: Place) => {
    const c = coverBetween(img, pa, pb, skip);
    if (c.cover > best.cover) best = { ...c, a: pa, b: pb };
  };
  for (let dy = -reach; dy <= reach && best.cover < INK_YES; dy += step)
    for (let dx = -reach; dx <= reach && best.cover < INK_YES; dx += step) take({ x: a.x + dx, y: a.y + dy }, { x: b.x + dx, y: b.y + dy });
  if (best.cover >= INK_YES || best.cover < INK_REFINE_FROM) return best;
  const half = reach / 2;
  const fine = Math.max(3, Math.round(half / 5));
  const within = (p: Place, o: Place) => Math.hypot(p.x - o.x, p.y - o.y) <= reach * 1.42;
  for (let round = 0; round < 2 && best.cover < INK_YES; round++)
    for (const end of ["a", "b"] as const) {
      const [ba, bb] = [best.a, best.b];
      const [from, origin] = end === "a" ? [ba, a] : [bb, b];
      for (let dy = -half; dy <= half && best.cover < INK_YES; dy += fine)
        for (let dx = -half; dx <= half && best.cover < INK_YES; dx += fine) {
          const p = { x: from.x + dx, y: from.y + dy };
          if (within(p, origin)) take(end === "a" ? p : ba, end === "a" ? bb : p);
        }
    }
  return best;
}

/**
 * One segment of a line, measured: between the places of two points, with the places of every other point on the same photo, and whether
 * both ends are where their own numbers are read written (`read`): without it, bare paper is "unclear". "Alone" is no other point near
 * either end, or beside the way between them: a line from 4 to 5 misread for one drawn 4 to 3 to 5 straight on has ink all along.
 */
export function segmentInk(img: InkImage, a: Place, b: Place, others: readonly Place[], read: boolean): { verdict: InkVerdict; cover: number; alone: boolean } {
  const { skip, reach } = inkRoom(img);
  const inside = (p: Place) => p.x >= 0 && p.y >= 0 && p.x <= img.width && p.y <= img.height;
  // Clear of every other point by as far as an end may move (both passes together), so a line ending there can't be the one found.
  const clear = reach * 1.5;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const beside = (o: Place) => {
    if (len === 0) return false;
    const t = ((o.x - a.x) * (b.x - a.x) + (o.y - a.y) * (b.y - a.y)) / (len * len);
    return t > 0 && t < 1 && Math.abs((o.x - a.x) * (b.y - a.y) - (o.y - a.y) * (b.x - a.x)) / len <= reach;
  };
  const alone = !others.some((o) => Math.hypot(o.x - a.x, o.y - a.y) <= clear || Math.hypot(o.x - b.x, o.y - b.y) <= clear || beside(o));
  if (!inside(a) || !inside(b) || len <= 2 * skip + reach) return { verdict: "unclear", cover: 0, alone };
  const { cover } = inkAlong(img, a, b);
  return { verdict: cover >= INK_YES ? "ink" : cover <= INK_NO && read ? "no_ink" : "unclear", cover: Math.round(cover * 1000) / 1000, alone };
}

/** An ink record, as the sketch record keeps it (`sketchInkSchema`). */
export interface InkRecord {
  method: string;
  at: string;
  items: { key: string; points: string[]; segments: { from: string; to: string; verdict: InkVerdict; cover: number; alone: boolean; read: boolean }[] }[];
}

/** What the plan drew, as the check is asked about it: a key and its point numbers in order ("corner" where a square corner was made). */
export interface InkItem {
  key: string;
  kind: "line" | "outline" | "lot";
  points: readonly string[];
}

/** A surveyed point's place on one photo, in that photo's own pixels, and whether it's where its own number is read written. */
export interface InkPlace {
  point: string;
  image: number;
  x: number;
  y: number;
  read: boolean;
}

/**
 * One segment's verdicts on each photo that places both its ends, as one (review of stage 347): a retaken page, or an overview beside a
 * detail, may show the stroke on one and not the other. Ink on any photo is ink, the one whose ends are clearest first; bare paper only
 * when every photo says so; else unclear, at the most ink any photo found.
 */
function together(found: readonly { verdict: InkVerdict; cover: number; alone: boolean; read: boolean }[]): { verdict: InkVerdict; cover: number; alone: boolean; read: boolean } {
  const rank = (x: (typeof found)[number]) => Number(x.alone && x.read) * 2 + x.cover;
  const best = (xs: readonly (typeof found)[number][]) => xs.reduce((m, x) => (rank(x) > rank(m) ? x : m));
  const inked = found.filter((x) => x.verdict === "ink");
  if (inked.length > 0) return best(inked);
  if (found.every((x) => x.verdict === "no_ink")) return best(found);
  const most = found.reduce((m, x) => (x.cover > m.cover ? x : m));
  return { ...most, verdict: "unclear" };
}

/**
 * The ink record for the lines the plan drew from the sketch: each segment between consecutive points, measured on every photo with both
 * ends' places; closed outlines and lots round to their first point. Every segment is kept, so a line's record covers all of it: one
 * through a made corner, with an end the photos don't place, or past `INK_MAX_SEGMENTS` or the time given is "unclear", unmeasured. A
 * line with nothing measured, more segments than a record keeps, or a name longer than it keeps, isn't kept.
 */
export async function inkRecord(
  images: readonly (InkImage | null)[],
  items: readonly InkItem[],
  places: readonly InkPlace[],
  at: Date,
  /** Let the server breathe between segments, and stop measuring once its time is up: the rest are "unclear". */
  opts: { pause?: () => Promise<void>; timeUp?: () => boolean } = {},
): Promise<InkRecord> {
  const byImage = new Map<number, Map<string, Place & { read: boolean }>>();
  for (const p of places) {
    const m = byImage.get(p.image) ?? new Map<string, Place & { read: boolean }>();
    if (!m.has(p.point)) m.set(p.point, { x: p.x, y: p.y, read: p.read });
    byImage.set(p.image, m);
  }
  const order = [...byImage.keys()].sort((a, b) => a - b);
  let measured = 0;
  const out: InkRecord["items"] = [];
  for (const it of items) {
    if (out.length >= INK_LIMITS.items) break;
    if (it.key.length > 80 || it.points.length < 2 || it.points.length > 500 || it.points.some((p) => p.length > 32)) continue;
    const ring = it.kind === "line" ? it.points : [...it.points, it.points[0]!];
    // A line longer than a record keeps isn't kept at all: a record of part of it could vouch for the whole (review of stage 347).
    const pairs = ring.slice(1).flatMap((to, i) => (ring[i] === to ? [] : [[ring[i]!, to] as const]));
    if (pairs.length > INK_LIMITS.segments) continue;
    const segments: InkRecord["items"][number]["segments"] = [];
    let any = false;
    for (const [from, to] of pairs) {
      const unmeasured = { from, to, verdict: "unclear" as const, cover: 0, alone: false, read: false };
      const on = from === "corner" || to === "corner" ? [] : order.filter((k) => byImage.get(k)!.has(from) && byImage.get(k)!.has(to) && images[k]);
      if (on.length === 0 || measured >= INK_MAX_SEGMENTS || opts.timeUp?.()) {
        segments.push(unmeasured);
        continue;
      }
      measured++;
      any = true;
      const found = [];
      for (const image of on) {
        if (found.length > 0 && opts.timeUp?.()) break;
        if (opts.pause) await opts.pause();
        const m = byImage.get(image)!;
        const others = [...m].filter(([n]) => n !== from && n !== to).map(([, p]) => p);
        const [pa, pb] = [m.get(from)!, m.get(to)!];
        const read = pa.read && pb.read;
        found.push({ ...segmentInk(images[image]!, pa, pb, others, read), read });
      }
      segments.push({ from, to, ...together(found) });
    }
    if (any) out.push({ key: it.key, points: [...it.points], segments });
  }
  return { method: INK_METHOD, at: at.toISOString(), items: out };
}

/**
 * The lines an ink record measured, by what it found: a pen line the whole way, bare paper on a segment where both numbers are read, or
 * neither. For the checks and sources report, given the lines still on the plan as they were measured.
 */
export function inkCounts(record: Pick<InkRecord, "items">): { ink: number; bare: number; unclear: number } {
  const out = { ink: 0, bare: 0, unclear: 0 };
  for (const it of record.items) {
    if (it.segments.some((x) => x.verdict === "no_ink")) out.bare++;
    else if (it.segments.length > 0 && it.segments.every((x) => x.verdict === "ink")) out.ink++;
    else out.unclear++;
  }
  return out;
}
