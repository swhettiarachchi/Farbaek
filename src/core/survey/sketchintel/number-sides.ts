/**
 * Where the sketch writes each point's number (stage 323, ADR 0326). A surveyor writes a point's number beside its mark on the side
 * that reads clearly: inside a lot's corner, outside it, left of a road's line. The plan writes it on that side too, so the plan and the
 * sketch read alike. Only which side of its point a number is written on comes from the sketch: the point stays where it was surveyed,
 * and nothing is measured from a photo.
 *
 * The reader says, for each number, which way from its mark it's written, as seen on the photo as given: above, below right, and so on.
 * The photo's fit (ADR 0255) turns that into a way on the ground, since a sketch is drawn turned, slanted or squashed and the fit carries
 * all three. A number is taken only when it's written where its own point belongs by the fit (a misplaced one says nothing about its
 * point), and only when the reads that gave its side agree.
 */
import { WRITTEN_SIDES, isKeptSide, isKeptWithin, isWrittenSide, type SketchReading, type SketchRecord, type WrittenSide } from "../autosurvey/sketch";
import type { SurveyPoint } from "../parcel";
import { correctedReadings, numberKey } from "./corrected";
import { indexPoints, matchPoint } from "./match";
import { PLACEMENT, photoFrame } from "./placement";

const H = Math.SQRT1_2;
/** Each side as a way across the photo: x to the right, y down. */
const ACROSS: Record<WrittenSide, [number, number]> = {
  above: [0, -1],
  below: [0, 1],
  left: [-1, 0],
  right: [1, 0],
  "above left": [-H, -H],
  "above right": [H, -H],
  "below left": [-H, H],
  "below right": [H, H],
};

/**
 * How far apart two ways may be and still say the same side: 60°. Two reads that give a side and its neighbour (below, below right) agree;
 * two that give sides a quarter turn apart or more don't.
 */
export const SIDE_AGREE_DEG = 60;

export interface NumberSide {
  /** The surveyed point's id. */
  id: string;
  /** The number as the survey has it. */
  pointId: string;
  /** The way from the point to where its number is written, on the ground: a unit vector east and north. */
  e: number;
  n: number;
  /** How many of the reads' answers for it agree with this way, and how many there were (a read that couldn't tell is one). */
  agree: number;
  of: number;
  /** The side as the photo shows it, in the reader's words: the one given most among those that agree. */
  words: WrittenSide;
  /** The photo it's from (the first, when several photos write it). */
  file: string;
}

/** The point a written number names: the number a settle put there (ADR 0316), when one did, else the number as read. */
function nameOf(r: SketchReading, settled: NonNullable<SketchRecord["settled"]>): string {
  const s = settled.find((x) => x.file === r.file && r.photo && Math.hypot(x.x - r.photo.x, x.y - r.photo.y) <= PLACEMENT.sameWriting && (numberKey(x.read) === numberKey(r.text) || r.text.trim() === "?"));
  return s ? s.to : r.text;
}

/** The numbers a sketch writes: which surveyed points it writes a number beside, and of those, which way from the point, on the ground. */
export interface SketchNumbers {
  /** The points the sketch writes a number at, where the photo's fit puts the point, by id. */
  written: ReadonlySet<string>;
  /** Of those, the ones whose side the reads gave and agree on. */
  sides: ReadonlyMap<string, NumberSide>;
  /** Of those, how many answers the reads gave about the side, whether or not they settled it. */
  asked: ReadonlyMap<string, number>;
  /**
   * Of those, whether the number is written inside the land's outline or outside it, where more than half of the reads' answers agree (an
   * unsure counting against), with how many agree and how many there were (stage 324, ADR 0327).
   */
  within: ReadonlyMap<string, { is: "inside" | "outside"; agree: number; of: number }>;
  /** Whether the reader answered for any number where it's written (a side, on, inside, outside or unsure): a read since stage 323. */
  answered: boolean;
}

const NONE: SketchNumbers = { written: new Set(), sides: new Map(), asked: new Map(), within: new Map(), answered: false };
const made = new WeakMap<SketchRecord, WeakMap<readonly SurveyPoint[], SketchNumbers>>();

/**
 * Each surveyed point the sketch writes a number beside, and which way from the point it's written, on the ground. Points whose side
 * the reads don't agree on, or whose number is written away from its own point, aren't in it: the plan places those as it always has.
 */
export function numberSides(sketch: SketchRecord | null | undefined, points: readonly SurveyPoint[]): ReadonlyMap<string, NumberSide> {
  return sketchNumbers(sketch, points).sides;
}

/** The points a sketch writes numbers at, and which way from each the number is written where the reads agree. Worked out once. */
export function sketchNumbers(sketch: SketchRecord | null | undefined, points: readonly SurveyPoint[]): SketchNumbers {
  if (!sketch) return NONE;
  const byPoints = made.get(sketch) ?? new WeakMap<readonly SurveyPoint[], SketchNumbers>();
  made.set(sketch, byPoints);
  const kept = byPoints.get(points);
  if (kept) return kept;
  const written = new Set<string>();
  const withinSaid = new Map<string, string[]>();
  const readings = correctedReadings(sketch.readings, sketch.corrections ?? []);
  // Where each number is written, as the engine's fits take them (findings.ts `placedNumbers`, not imported: the sheet reads this).
  const placed = readings.filter((r) => r.kind === "point" && r.photo).map((r) => ({ label: r.text, file: r.file, x: r.photo!.x, y: r.photo!.y, id: r.id }));
  const index = indexPoints(points);
  const settled = sketch.settled ?? [];
  // Every side given for each point, as a way on the ground, and how many reads couldn't tell (on).
  const given = new Map<string, { p: SurveyPoint; ways: { e: number; n: number; words: WrittenSide; file: string }[]; unsure: number }>();
  for (const file of sketch.files) {
    const here = readings.filter((r) => r.file === file && r.kind === "point" && r.photo);
    if (here.length === 0) continue;
    const frame = photoFrame(placed, points, file);
    if (!frame) continue;
    for (const r of here) {
      const m = matchPoint(nameOf(r, settled), index);
      if (!m.point) continue;
      // Written where its own point belongs: a number the fit puts at another point may be another number misread, and says nothing here.
      const at = frame.place(m.point);
      if (Math.hypot(at.x - r.photo!.x, at.y - r.photo!.y) > PLACEMENT.agreeWithin) continue;
      written.add(m.point.id);
      const said = (r.within ?? []).filter(isKeptWithin);
      if (said.length > 0) withinSaid.set(m.point.id, [...(withinSaid.get(m.point.id) ?? []), ...said]);
      for (const w of (r.sides ?? []).filter(isKeptSide)) {
        const entry = given.get(m.point.id) ?? { p: m.point, ways: [], unsure: 0 };
        given.set(m.point.id, entry);
        if (!isWrittenSide(w)) {
          entry.unsure++;
          continue;
        }
        const [dx, dy] = ACROSS[w];
        const g = frame.ground(dx, dy);
        const len = Math.hypot(g.e, g.n);
        if (!(len > 0) || !Number.isFinite(len)) continue;
        entry.ways.push({ e: g.e / len, n: g.n / len, words: w, file });
      }
    }
  }
  const out = new Map<string, NumberSide>();
  const tried = new Map<string, number>();
  const cosAgree = Math.cos((SIDE_AGREE_DEG * Math.PI) / 180);
  // Two sides agree: on one photo, the same side or its neighbour (as the reader names them, before the fit stretches anything); on two
  // photos, ways on the ground within 60°.
  const cosNeighbour = Math.cos(Math.PI / 4) - 1e-9;
  const agree = (a: { e: number; n: number; words: WrittenSide; file: string }, b: typeof a) => {
    if (a.file === b.file) {
      const [ax, ay] = ACROSS[a.words];
      const [bx, by] = ACROSS[b.words];
      return ax * bx + ay * by >= cosNeighbour;
    }
    return a.e * b.e + a.n * b.n >= cosAgree - 1e-9;
  };
  for (const [id, { p, ways, unsure }] of [...given.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    // The way most of them agree with: each given way is tried as the centre, and the one the most others fall near is kept. On a tie, the
    // closer group, then the side named first, then the photo sent first: never the order the reads came in.
    const fileAt = (f: string) => sketch.files.indexOf(f);
    let best: { centre: (typeof ways)[number]; near: typeof ways; tight: number } | null = null;
    for (const c of ways) {
      const near = ways.filter((w) => agree(w, c));
      const tight = Math.hypot(near.reduce((s, w) => s + w.e, 0), near.reduce((s, w) => s + w.n, 0)) / near.length;
      const better =
        !best ||
        near.length > best.near.length ||
        (near.length === best.near.length &&
          (tight > best.tight + 1e-9 ||
            (Math.abs(tight - best.tight) <= 1e-9 && (WRITTEN_SIDES.indexOf(c.words) < WRITTEN_SIDES.indexOf(best.centre.words) || (c.words === best.centre.words && fileAt(c.file) < fileAt(best.centre.file))))));
      if (better) best = { centre: c, near, tight };
    }
    if (!best) continue;
    // More than half of the answers must agree: two reads saying left and right of one number say nothing, and nor does one side among
    // reads that couldn't tell.
    const answers = ways.length + unsure;
    tried.set(id, answers);
    if (best.near.length * 2 <= answers) continue;
    const se = best.near.reduce((s, w) => s + w.e, 0);
    const sn = best.near.reduce((s, w) => s + w.n, 0);
    const len = Math.hypot(se, sn);
    if (!(len > 1e-9)) continue;
    const count = new Map<WrittenSide, number>();
    for (const w of best.near) count.set(w.words, (count.get(w.words) ?? 0) + 1);
    const words = [...count.entries()].sort((a, b) => b[1] - a[1] || WRITTEN_SIDES.indexOf(a[0]) - WRITTEN_SIDES.indexOf(b[0]))[0]![0];
    const file = [...new Set(best.near.map((w) => w.file))].sort((a, b) => fileAt(a) - fileAt(b))[0]!;
    out.set(id, { id, pointId: p.pointId, e: se / len, n: sn / len, agree: best.near.length, of: answers, words, file });
  }
  // A point whose answers were all on: asked, and none settled.
  for (const [id, g] of given) if (!tried.has(id)) tried.set(id, g.ways.length + g.unsure);
  const within = new Map<string, { is: "inside" | "outside"; agree: number; of: number }>();
  for (const [id, said] of [...withinSaid.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    for (const is of ["inside", "outside"] as const) {
      const agree = said.filter((w) => w === is).length;
      if (agree * 2 > said.length) within.set(id, { is, agree, of: said.length });
    }
  }
  const answered = readings.some((r) => r.kind === "point" && ((r.sides ?? []).length > 0 || (r.within ?? []).length > 0));
  const got = { written, sides: out, asked: tried, within, answered };
  byPoints.set(points, got);
  return got;
}
