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
