/**
 * Where the check looks closely (stage 340, ADR 0343). A sketch's smallest things decide the most: the code written turned along a line
 * (on plan 2936 every read took a sideways WF for MW, and an enlarged look showed W and F), a post's box under the lines at a corner, a
 * number written beside it. The check gets the whole photos and, after them, enlarged crops of the photo round each such place, as a
 * surveyor looks with a glass.
 *
 * The places, in the frame the reader saw each photo in (frame.ts): the writing along each wall, fence and drain the plan draws (where the sketch's reading of it is
 * written, else the middle of its longest leg), then each lot corner and each marked point, where the plan over the sketch puts them
 * (ADR 0342). Places close together share one crop. Only where to look: nothing on the plan comes from a crop.
 *
 * The writing along a line carries its line and how far to turn the photo for that line to run across (stage 349, ADR 0351): codes are
 * written along their lines, often on their side or upside down, and "MW" reads the same either way up where "WF" doesn't. The check gets
 * the writing turned along its line both ways up, and says which it read the right way up.
 */
import type { SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { planOnSketch } from "./overlay";

/** The most crops one check sends, and the most of them for writing along lines: a crop costs about as much as a fifth of a photo. */
export const CLOSE_UPS = { max: 16, words: 10, perLine: 2, samePlace: 60, wordNear: 90 } as const;

export interface CloseUpPlace {
  /** Which photo, counting from 0 in the order the photos are sent. */
  image: number;
  x: number;
  y: number;
  /** What the crop is of, in words: "the writing along the WF line through 1, 2", "point 4". */
  what: string;
  /** For the writing along a line (stage 349): the line's key on the plan ("feature:…"), and the degrees clockwise that turn its leg nearest the writing to run across, from -90 (exclusive) to 90. */
  key?: string;
  turn?: number;
  /** Whether a lot corner or a marked point shares the crop: then its square crop is cut too, for the marks. */
  mark?: true;
}

/** The degrees clockwise that turn a way across the photo (y down) to run across it, from -90 (exclusive) to 90. */
export function turnToRunAcross(a: readonly [number, number], b: readonly [number, number]): number {
  let t = -(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  while (t > 90) t -= 180;
  while (t <= -90) t += 180;
  return Math.round(t * 10) / 10 || 0;
}

type XY = readonly [number, number];
const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** How far a place is from a polyline on the photo. */
function offLine(q: XY, line: readonly XY[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i]!, line[i + 1]!];
    const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / l2));
    best = Math.min(best, dist(q, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]));
  }
  return best;
}

/** The places on each photo the check gets a close-up of, writing first, at most `CLOSE_UPS.max`. */
export function closeUpPlaces(doc: SurveyDocument, points: readonly SurveyPoint[], files: readonly string[]): CloseUpPlace[] {
  const sketch = doc.sketch;
  if (!sketch) return [];
  const words: CloseUpPlace[] = [];
  const marks: CloseUpPlace[] = [];
  const numbers = new Map(points.map((p) => [p.id, p.pointId]));
  const corners = new Set(doc.lots.flatMap((l) => l.points).map((id) => numbers.get(id)).filter((n): n is string => Boolean(n)));
  const marked = new Set((doc.symbols ?? []).map((s) => numbers.get(s.point)).filter((n): n is string => Boolean(n)));
  files.forEach((file, image) => {
    const o = planOnSketch(doc, points, file);
    if (!o) return;
    // Only places on this photo (review of stage 340): the fit puts every point somewhere, a point drawn on another photo off this one.
    const on = (q: XY) => !o.size || (q[0] >= 0 && q[1] >= 0 && q[0] <= o.size.width && q[1] <= o.size.height);
    // The writing read along lines on this photo, where it's written.
    const written = sketch.readings.filter((r) => r.file === file && r.photo && (r.kind === "feature" || r.kind === "road")).map((r) => ({ at: [r.photo!.x, r.photo!.y] as XY, text: r.text.trim().toLowerCase() }));
    // The walls, fences and drains on this photo: the lines a word along them says what they are (a lot's outline runs along them too).
    const wordLine = (x: (typeof o.lines)[number]) => {
      const f = x.key.startsWith("feature:") ? doc.features.find((y) => `feature:${y.id}` === x.key) : undefined;
      return f && (f.layer === "WALLS" || f.layer === "FENCES" || f.layer === "DRAINS") ? f : undefined;
    };
    const wordLines = o.lines.filter((x) => wordLine(x));
    for (const l of o.lines) {
      const f = wordLine(l);
      if (!f) continue;
      // Its own word first (two lines meeting at a corner each have theirs), else the nearest writing. A side written at two places (plan
      // 2936's south side: WF along its middle, MW near its end) gets both (stage 349): one writing can't speak for the other.
      const code = f.code.trim().toLowerCase();
      const nearby = written
        .filter((w) => offLine(w.at, l.at) <= CLOSE_UPS.wordNear)
        .sort((a, b) => Number(b.text === code) - Number(a.text === code) || offLine(a.at, l.at) - offLine(b.at, l.at))
        .map((w) => w.at);
      // A second place only where the writing is this line's own, nearer it than any other line: a word at a shared corner, as near both, isn't.
      const own = (at: XY) => wordLines.every((x) => x === l || offLine(at, x.at) > offLine(at, l.at));
      const writings = nearby.reduce<XY[]>((kept, at) => (kept.length === 0 || (kept.length < CLOSE_UPS.perLine && own(at) && kept.every((k) => dist(k, at) > CLOSE_UPS.samePlace)) ? [...kept, at] : kept), []);
      const legs = l.at.slice(0, -1).map((a, i) => [a, l.at[i + 1]!] as const);
      const longest = legs.reduce((x, y) => (dist(y[0], y[1]) > dist(x[0], x[1]) ? y : x), legs[0]!);
      const ats: XY[] = writings.length > 0 ? writings : [[Math.round((longest[0][0] + longest[1][0]) / 2), Math.round((longest[0][1] + longest[1][1]) / 2)]];
      // Turned for this line only where the writing is its own, or at its middle where none was read (review of stage 349): the nearest
      // writing may be a neighbour's, and is looked at square, as before.
      const mineAt = (at: XY) => writings.length === 0 || own(at);
      // Named by its numbers only, never by the plan's code: the crop is there to read that code afresh (review of stage 340).
      const through = f.points.map((id) => numbers.get(id) ?? "corner").join(", ");
      for (const at of ats) {
        if (!on(at)) continue;
        // Turned along its leg nearest the writing (stage 349): a line turning a corner is written along one of its legs.
        const leg = legs.filter((g) => dist(g[0], g[1]) > 0).reduce<(typeof legs)[number] | null>((x, y) => (!x || offLine(at, [y[0], y[1]]) < offLine(at, [x[0], x[1]]) ? y : x), null);
        words.push({ image, x: at[0], y: at[1], what: `the writing along the line through ${through}`, ...(mineAt(at) ? { key: l.key, ...(leg ? { turn: turnToRunAcross(leg[0], leg[1]) } : {}) } : {}) });
      }
    }
    for (const p of o.points) if ((corners.has(p.label) || marked.has(p.label)) && on(p.at)) marks.push({ image, x: p.at[0], y: p.at[1], what: `point ${p.label}`, mark: true });
  });
  // One crop for places close together on one photo: its words say each.
  const out: CloseUpPlace[] = [];
  const add = (c: CloseUpPlace) => {
    const same = out.find((x) => x.image === c.image && dist([x.x, x.y], [c.x, c.y]) <= CLOSE_UPS.samePlace);
    if (same) {
      same.what = `${same.what}; ${c.what}`.slice(0, 300);
      // The first line's writing keeps its turn; a corner or a mark sharing it keeps its square crop too.
      if (c.mark) same.mark = true;
    } else if (out.length < CLOSE_UPS.max) out.push({ ...c });
  };
  for (const w of words.slice(0, CLOSE_UPS.words)) add(w);
  for (const m of marks) add(m);
  // A line whose every writing place isn't sent turned (one cut by the limits, or merged into another line's place) gets none turned
  // (review of stage 349): the check's readings must speak for every place it's written, or one writing could speak for a side carrying
  // two words. Its places are looked at square, as before.
  const sent = new Map<string, number>();
  for (const p of out) if (p.key) sent.set(p.key, (sent.get(p.key) ?? 0) + 1);
  for (const [key, n] of sent) {
    const wanted = words.filter((w) => w.key === key).length;
    if (n >= wanted) continue;
    for (const p of out) {
      if (p.key !== key) continue;
      delete p.key;
      delete p.turn;
    }
  }
  return out;
}
