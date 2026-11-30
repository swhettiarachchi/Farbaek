/**
 * Where a point's number goes beside it on the sheet, when the sketch shows which side it's written on (stage 323, ADR 0326). The lines
 * drawn from the point split the space round it, as a lot's corner splits inside from outside and a road's line splits one side from the
 * other. The number is written in the part the sketch writes it in, and within a quarter turn of the sketch's way: nearest the sketch's
 * way first, never within 10° of a line, then the plan's own places there, nearest first, and only then elsewhere, when nothing there is
 * clear.
 *
 * Every place keeps its number whatever the lines or the photo's fit do, since a label dragged from a place is saved by that number: the
 * plan's own places first, then 24 fixed ways round the point at 15° steps (0° to the right, going round as the page's y runs down).
 *
 * Angles are on the page, in radians, with y down, as the sheet draws.
 */
const TURN = 2 * Math.PI;
const wrap = (a: number) => ((a % TURN) + TURN) % TURN;
/** How far apart two ways are, either way round: 0 to π. */
export const apart = (a: number, b: number) => {
  const d = wrap(a - b);
  return Math.min(d, TURN - d);
};

/** The fixed ways round a point a number can go, after the plan's own places: 24 at 15° steps. */
export const FIXED_WAYS = Array.from({ length: 24 }, (_, j) => (j * Math.PI) / 12);
/** How far from the sketch's way a place is still near it: 45°, the next side word either way. */
const NEAR_SKETCH = Math.PI / 4;
/** How far from the sketch's way a number may be and still be on its side: under a quarter turn. */
const ON_SIDE = Math.PI / 2;
/** How near a line a number's way may come: 10°, or a quarter of a narrow part, so it reads as on its side, not on the line. */
const CLEAR_OF_LINE = (10 * Math.PI) / 180;

export interface NumberPlaces {
  /** Every place's way: the plan's own, then the fixed ones, then, only for a part too narrow for any fixed way, its middle. */
  angles: number[];
  /** Places in the order they're preferred, by number. */
  order: number[];
  /** Which places may be taken: the plan's own, the fixed ones near the sketch's way in its part, the narrow part's middle. */
  admissible: boolean[];
  /** Whether a way is on the sketch's side: in its part between the lines, and within a quarter turn of its way. */
  inPart: (a: number) => boolean;
}

/**
 * The places for a number the sketch writes `want` from its point, given the ways the lines leave the point and the plan's own places
 * (`own`), which keep their numbers.
 */
export function numberPlaces(want: number, lines: readonly number[], own: readonly number[]): NumberPlaces {
  const ways = [...new Set(lines.map(wrap).map((a) => Math.round(a * 1e9) / 1e9))].sort((a, b) => a - b);
  let between: (a: number) => boolean = () => true;
  let middle: number | null = null;
  if (ways.length > 0) {
    const w = wrap(want);
    // The line just before the sketch's way (going round with the angle) and the one after it: the part between them.
    const lo = [...ways].reverse().find((a) => a <= w) ?? ways[ways.length - 1]!;
    const width = ways.length === 1 ? TURN : wrap((ways.find((a) => a > w) ?? ways[0]!) - lo) || TURN;
    const margin = Math.min(CLEAR_OF_LINE, width / 4);
    between = (a) => {
      const d = wrap(a - lo);
      return d > margin - 1e-9 && d < width - margin + 1e-9;
    };
    middle = lo + width / 2;
  }
  const inPart = (a: number) => between(a) && apart(a, want) < ON_SIDE - 1e-9;
  const near = FIXED_WAYS.map((a, j) => ({ j, a, off: apart(a, want) }))
    .filter((x) => x.off <= NEAR_SKETCH + 1e-9 && inPart(x.a))
    .sort((x, y) => x.off - y.off || x.j - y.j);
  const angles = [...own, ...FIXED_WAYS];
  const admissible = [...own.map(() => true), ...FIXED_WAYS.map((_, j) => near.some((x) => x.j === j))];
  const order = near.map((x) => own.length + x.j);
  // A part too narrow for any fixed way: its middle, the one place that moves with the lines.
  if (near.length === 0 && middle !== null && inPart(middle)) {
    order.push(angles.length);
    angles.push(middle);
    admissible.push(true);
  }
  const ownOrder = own
    .map((a, i) => ({ i, inside: inPart(a), off: apart(a, want) }))
    .sort((a, b) => Number(b.inside) - Number(a.inside) || a.off - b.off || a.i - b.i)
    .map((x) => x.i);
  return { angles, order: [...order, ...ownOrder], admissible, inPart };
}

/** The part round a point between two of its lines: from `lo`, going round with the angle, for `width`. */
export interface Sector {
  lo: number;
  width: number;
}

/** Whether a place lies inside a closed outline (any frame: the page's or the ground's). */
function insideRing(x: number, y: number, ring: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * The inside of a lot's corner (stage 324, ADR 0327): the part between its two sides that the lot lies in, at the ring's `k`th corner. In any
 * frame, since it's tested against the ring itself.
 */
export function interiorAt(ring: readonly (readonly [number, number])[], k: number): Sector {
  const n = ring.length;
  const [px, py] = ring[k]!;
  // The nearest corner either way round that isn't at the same spot: a ring closed by repeating its first point, or a side of no length,
  // has a neighbour there.
  const other = (step: number) => {
    for (let j = 1; j < n; j++) {
      const q = ring[(((k + step * j) % n) + n) % n]!;
      if (Math.hypot(q[0] - px, q[1] - py) > 1e-12) return q;
    }
    return ring[k]!;
  };
  const [ax, ay] = other(-1);
  const [bx, by] = other(1);
  const ta = Math.atan2(ay - py, ax - px);
  const tb = Math.atan2(by - py, bx - px);
  const width = wrap(ta - tb);
  const mid = tb + width / 2;
  const step = 1e-4 * Math.max(1e-9, Math.min(Math.hypot(ax - px, ay - py), Math.hypot(bx - px, by - py)));
  return insideRing(px + Math.cos(mid) * step, py + Math.sin(mid) * step, ring) ? { lo: tb, width } : { lo: ta, width: TURN - width };
}

/**
 * The way to write a lot corner's number when the reads say it's written inside the land or outside it (stage 324, ADR 0327). The sketch's
 * way stands when it's already on that side of the corner's sides, clear of them; else the nearest way that is, 10° in from a side (or a
 * quarter of a narrow corner). With no way from the sketch: the middle of the corner's inside, or nothing for outside, where the plan's own
 * places already start, away from its lots. A corner of several lots is inside any of them.
 */
export function keepWithin(want: number | null, interiors: readonly Sector[], within: "inside" | "outside"): number | null {
  if (interiors.length === 0) return want;
  const margin = (s: Sector) => Math.min(CLEAR_OF_LINE, s.width / 4);
  const clearlyIn = (s: Sector, a: number) => {
    const d = wrap(a - s.lo);
    return d >= margin(s) - 1e-9 && d <= s.width - margin(s) + 1e-9;
  };
  const near = (options: number[]) => (want === null ? options[0]! : options.reduce((best, a) => (apart(a, want) < apart(best, want) - 1e-12 ? a : best)));
  if (within === "inside") {
    if (want !== null && interiors.some((s) => clearlyIn(s, want))) return want;
    if (want === null) return interiors[0]!.lo + interiors[0]!.width / 2;
    return near(interiors.flatMap((s) => [s.lo + margin(s), s.lo + s.width - margin(s)]));
  }
  if (want === null) return widestOutside(interiors);
  // Outside: clear of every lot's corner by 10°.
  const out = (a: number) =>
    interiors.every((s) => {
      // Round from 10° before the corner's first side: out when past 10° beyond its second, or right at the 10° before the first.
      const d = wrap(a - (s.lo - CLEAR_OF_LINE));
      return d <= 1e-9 || d >= s.width + 2 * CLEAR_OF_LINE - 1e-9;
    });
  if (out(want)) return want;
  const options = interiors.flatMap((s) => [s.lo - CLEAR_OF_LINE, s.lo + s.width + CLEAR_OF_LINE]).filter(out);
  return options.length > 0 ? near(options) : want;
}

/**
 * The middle of the widest part round a point outside every lot it's on, clear of their sides by 10° (stage 324): where a number the reads
 * say is outside goes when they agree on no side. Null when there's no such part. Worked out on a fixed half-degree round, so the answer is
 * the same every time.
 */
function widestOutside(interiors: readonly Sector[]): number | null {
  const N = 720;
  const free = Array.from({ length: N }, (_, j) => {
    const a = (j * TURN) / N;
    return interiors.every((s) => {
      const d = wrap(a - (s.lo - CLEAR_OF_LINE));
      return d >= s.width + 2 * CLEAR_OF_LINE - 1e-9;
    });
  });
  if (free.every(Boolean)) return null;
  // The longest run of free places, going round; on a tie, the first from 0°.
  let best: { start: number; length: number } | null = null;
  const start = free.findIndex((f) => !f);
  for (let i = 0; i < N; ) {
    const j = (start + i) % N;
    if (!free[j]) {
      i++;
      continue;
    }
    let length = 0;
    while (i + length < N && free[(start + i + length) % N]) length++;
    if (!best || length > best.length) best = { start: j, length };
    i += length;
  }
  return best ? ((best.start + (best.length - 1) / 2) * TURN) / N : null;
}

/** A point of a lot's outline, on the ground: its id, east and north. */
export interface OutlinePoint {
  id: string;
  e: number;
  n: number;
}

/**
 * The lots a point is on (stage 324, ADR 0327), on the ground: for a lot whose corner it is, that corner's inside; for a lot whose side it
 * lies on (a lot's corner on its neighbour's side), that side's half of the turn the lot is on. With the ways the lots' lines leave it.
 */
export function landAt(p: OutlinePoint, rings: readonly (readonly OutlinePoint[])[], touch: number): { sectors: Sector[]; lines: number[] } {
  const sectors: Sector[] = [];
  const lines: number[] = [];
  for (const ring of rings) {
    // A ring without a repeat of its first point at its end, or of a point at the same spot as the one before it.
    const pts = ring.filter((q, i) => {
      const prev = ring[(i - 1 + ring.length) % ring.length]!;
      return ring.length < 2 || Math.hypot(q.e - prev.e, q.n - prev.n) > 1e-9;
    });
    if (pts.length < 3) continue;
    const xy = pts.map((q) => [q.e, q.n] as const);
    const k = pts.findIndex((q) => q.id === p.id);
    if (k >= 0) {
      sectors.push(interiorAt(xy, k));
      for (const q of [pts[(k - 1 + pts.length) % pts.length]!, pts[(k + 1) % pts.length]!]) lines.push(Math.atan2(q.n - p.n, q.e - p.e));
      continue;
    }
    for (let i = 0; i < pts.length; i++) {
      const [a, b] = [pts[i]!, pts[(i + 1) % pts.length]!];
      const dx = b.e - a.e;
      const dy = b.n - a.n;
      const l2 = dx * dx + dy * dy;
      if (l2 === 0) continue;
      const t = ((p.e - a.e) * dx + (p.n - a.n) * dy) / l2;
      if (t <= 0 || t >= 1 || Math.hypot(p.e - a.e - t * dx, p.n - a.n - t * dy) > touch) continue;
      const along = Math.atan2(dy, dx);
      const left = insideRing(p.e + Math.cos(along + Math.PI / 2) * Math.sqrt(l2) * 1e-4, p.n + Math.sin(along + Math.PI / 2) * Math.sqrt(l2) * 1e-4, xy);
      sectors.push(left ? { lo: along, width: Math.PI } : { lo: along + Math.PI, width: Math.PI });
      lines.push(along, along + Math.PI);
      break;
    }
  }
  return { sectors, lines };
}

/**
 * A way turned clear of the lines leaving a point by `least` (or to the middle of a part narrower than twice that), staying in the part
 * between them it's in. For the DXF, which has no label placer to keep a number off a line (stage 324).
 */
export function clearOfLines(a: number, lines: readonly number[], least: number): number {
  const ways = [...new Set(lines.map(wrap).map((x) => Math.round(x * 1e9) / 1e9))].sort((x, y) => x - y);
  if (ways.length === 0) return a;
  const w = wrap(a);
  const lo = [...ways].reverse().find((x) => x <= w) ?? ways[ways.length - 1]!;
  const width = ways.length === 1 ? TURN : wrap((ways.find((x) => x > w) ?? ways[0]!) - lo) || TURN;
  if (width <= 2 * least) return lo + width / 2;
  const d = wrap(w - lo);
  return lo + Math.min(Math.max(d, least), width - least);
}
