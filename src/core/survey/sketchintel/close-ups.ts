/**
 * Where the check looks closely (stage 340, ADR 0343). A sketch's smallest things decide the most: the code written turned along a line
 * (on plan 2936 every read took a sideways WF for MW, and an enlarged look showed W and F), a post's box under the lines at a corner, a
 * number written beside it. The check gets the whole photos and, after them, enlarged crops of the photo round each such place, as a
 * surveyor looks with a glass.
 *
 * The places, in the frame the reader saw each photo in (frame.ts): the writing along each wall, fence and drain the plan draws (where the sketch's reading of it is
 * written, else the middle of its longest leg), then each lot corner and each marked point, where the plan over the sketch puts them
 * (ADR 0342). Places close together share one crop. Only where to look: nothing on the plan comes from a crop.
 */
import type { SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { planOnSketch } from "./overlay";

/** The most crops one check sends, and the most of them for writing along lines: a crop costs about as much as a fifth of a photo. */
export const CLOSE_UPS = { max: 16, words: 8, samePlace: 60, wordNear: 90 } as const;

export interface CloseUpPlace {
  /** Which photo, counting from 0 in the order the photos are sent. */
  image: number;
  x: number;
  y: number;
  /** What the crop is of, in words: "the writing along the WF line through 1, 2", "point 4". */
  what: string;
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
    for (const l of o.lines) {
      const f = l.key.startsWith("feature:") ? doc.features.find((x) => `feature:${x.id}` === l.key) : undefined;
      if (!f || (f.layer !== "WALLS" && f.layer !== "FENCES" && f.layer !== "DRAINS")) continue;
      // Its own word first (two lines meeting at a corner each have theirs), else the nearest writing.
      const code = f.code.trim().toLowerCase();
      const near = written
        .filter((w) => offLine(w.at, l.at) <= CLOSE_UPS.wordNear)
        .sort((a, b) => Number(b.text === code) - Number(a.text === code) || offLine(a.at, l.at) - offLine(b.at, l.at))[0]?.at;
      const legs = l.at.slice(0, -1).map((a, i) => [a, l.at[i + 1]!] as const);
      const longest = legs.reduce((x, y) => (dist(y[0], y[1]) > dist(x[0], x[1]) ? y : x), legs[0]!);
      const at: XY = near ?? [Math.round((longest[0][0] + longest[1][0]) / 2), Math.round((longest[0][1] + longest[1][1]) / 2)];
      if (!on(at)) continue;
      // Named by its numbers only, never by the plan's code: the crop is there to read that code afresh (review of stage 340).
      const through = f.points.map((id) => numbers.get(id) ?? "corner").join(", ");
      words.push({ image, x: at[0], y: at[1], what: `the writing along the line through ${through}` });
    }
    for (const p of o.points) if ((corners.has(p.label) || marked.has(p.label)) && on(p.at)) marks.push({ image, x: p.at[0], y: p.at[1], what: `point ${p.label}` });
  });
  // One crop for places close together on one photo: its words say each.
  const out: CloseUpPlace[] = [];
  const add = (c: CloseUpPlace) => {
    const same = out.find((x) => x.image === c.image && dist([x.x, x.y], [c.x, c.y]) <= CLOSE_UPS.samePlace);
    if (same) same.what = `${same.what}; ${c.what}`.slice(0, 300);
    else if (out.length < CLOSE_UPS.max) out.push({ ...c });
  };
  for (const w of words.slice(0, CLOSE_UPS.words)) add(w);
  for (const m of marks) add(m);
  return out;
}
