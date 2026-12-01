/**
 * Neighbours' details left off the plan (stage 336, ADR 0339), as a practising surveyor's answer of 2026-12-01 says: "we only need to
 * indicate the boundary line separating our land from the neighbouring properties". A neighbour's wall or fence carrying on from one of
 * our lots' corners isn't drawn; the part of a line that runs along our boundary is.
 *
 * One rule for everything that judges it: what a sketch adds to the plan (apply.ts), a line an independent check says the plan doesn't
 * draw (verify.ts), and what the plan says it left off (`neighbourFindings`).
 */
import { withConstructed } from "../construct";
import { densifyRing } from "../lotcurves";
import { computeLots } from "../lots";
import type { SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import type { Finding } from "../qc";

type XY = { e: number; n: number };

/** How near a lot's corner a line's point must be to be at it, metres: two shots of one post count as the corner. */
export const AT_CORNER_M = 0.5;

/** Within this of a lot's side, between its corners, a point is on our boundary: a wall's thickness, metres. */
export const ON_SIDE_M = 0.25;

/**
 * Our land, as rings of coordinates: each lot's corners, a reservation strip's worked-out ones included, and a curved side traced along its
 * arc (ADR 0276), so a fence's shots along a curve are on our boundary, never outside it (review of stage 338). Lots missing a point are
 * left out.
 */
export function landRings(doc: Pick<SurveyDocument, "lots" | "constructed">, points: readonly SurveyPoint[]): XY[][] {
  const all = withConstructed(points, doc);
  const byId = new Map(all.map((p) => [p.id, p]));
  return doc.lots.flatMap((l) => {
    const ring = l.points.map((id) => byId.get(id));
    if (ring.length < 3 || !ring.every(Boolean)) return [];
    if (!l.arcs?.length) return [ring as SurveyPoint[]];
    const parcel = computeLots(all, [l]).lots[0]?.parcel;
    return [parcel && parcel.curves.length > 0 ? densifyRing(parcel.vertices, parcel.curves, CURVE_TRACE_M) : (ring as SurveyPoint[])];
  });
}

/** How far a curved side traced as straight pieces may stray from its arc, metres. */
const CURVE_TRACE_M = 0.02;

const dist = (x: XY, y: XY) => Math.hypot(y.e - x.e, y.n - x.n);

/** Where a point lies against our land: at a corner, on a side, inside, or outside it. */
export function placeOnLand(q: XY, rings: readonly XY[][]): "corner" | "side" | "inside" | "outside" {
  if (rings.some((r) => r.some((c) => dist(c, q) <= AT_CORNER_M))) return "corner";
  const onSide = rings.some((r) =>
    r.some((u, i) => {
      const v = r[(i + 1) % r.length]!;
      const len = dist(u, v);
      if (len < 0.01) return false;
      const t = ((q.e - u.e) * (v.e - u.e) + (q.n - u.n) * (v.n - u.n)) / (len * len);
      return t >= -0.01 && t <= 1.01 && Math.abs((v.e - u.e) * (q.n - u.n) - (v.n - u.n) * (q.e - u.e)) / len <= ON_SIDE_M;
    }),
  );
  if (onSide) return "side";
  const inside = rings.some((r) => {
    let hit = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i]!.n > q.n !== r[j]!.n > q.n && q.e < ((r[j]!.e - r[i]!.e) * (q.n - r[i]!.n)) / (r[j]!.n - r[i]!.n) + r[i]!.e) hit = !hit;
    return hit;
  });
  return inside ? "inside" : "outside";
}

/**
 * What of an open line is a neighbour's, by its points' coordinates: null when none of it is; `drop` when all of it is (it starts at our
 * corner and every other point, and every leg's middle, is outside our land); else the points to keep, `[from, to]` inclusive, when it
 * runs along our boundary and carries on past a corner of ours at either end.
 * - A leg is ours when its middle is inside our land or on its side, a neighbour's when its middle is outside.
 * - Only the neighbour's legs at either end are cut off, back to the corner of ours they leave from, and only when every point beyond
 *   that corner is outside. A stretch out and back in the middle of a line that runs along ours is kept, and so is a line that never
 *   touches a corner of ours (the far side of a road).
 */
export function neighbourCut(pts: readonly XY[], rings: readonly XY[][]): { drop: true } | { drop: false; keep: [number, number] } | null {
  if (rings.length === 0 || pts.length < 2) return null;
  const place = pts.map((q) => placeOnLand(q, rings));
  const theirs = pts.slice(0, -1).map((q, i) => placeOnLand({ e: (q.e + pts[i + 1]!.e) / 2, n: (q.n + pts[i + 1]!.n) / 2 }, rings) === "outside");
  // From the start: the neighbour's legs up to the first corner of ours, every point before it outside.
  let from = 0;
  for (let i = 0; i < theirs.length && theirs[i] && place[i] === "outside"; i++) if (place[i + 1] === "corner") from = i + 1;
  let to = pts.length - 1;
  for (let i = theirs.length - 1; i >= 0 && theirs[i] && place[i + 1] === "outside"; i--) if (place[i] === "corner") to = i;
  if (from === 0 && to === pts.length - 1) {
    // A line wholly the neighbour's: from a corner of ours at an end, every leg outside and every other point outside.
    const ends = place[0] === "corner" || place.at(-1) === "corner";
    const away = place.filter((p) => p !== "corner");
    return ends && away.length > 0 && theirs.every(Boolean) && away.every((p) => p === "outside") ? { drop: true } : null;
  }
  if (to - from < 1) return { drop: true };
  return { drop: false, keep: [from, to] };
}

/** A line left off as a neighbour's, as the reading keeps it: its point numbers in order and its words. */
export type NeighbourLine = NonNullable<NonNullable<SurveyDocument["sketch"]>["neighbours"]>[number];

/**
 * The plan says what it left off as a neighbour's (stage 336): information only, since a plan shows only the boundary. Once the plan
 * draws such a line after all (the surveyor drew it), it isn't said.
 */
export function neighbourFindings(doc: SurveyDocument, points: readonly SurveyPoint[]): Finding[] {
  const left = doc.sketch?.neighbours ?? [];
  if (left.length === 0) return [];
  const num = new Map(withConstructed(points, doc).map((p) => [p.id, p.pointId]));
  const legs = new Set(
    [...doc.features.map((f) => ({ ids: f.points, closed: f.closed })), ...doc.lots.map((l) => ({ ids: l.points, closed: true }))].flatMap(({ ids, closed }) =>
      ids.flatMap((id, i) => {
        const next = i + 1 < ids.length ? ids[i + 1] : closed ? ids[0] : undefined;
        return next === undefined ? [] : [[num.get(id), num.get(next)].sort().join("|")];
      }),
    ),
  );
  // A mark left off (one point) is drawn once a symbol of its code is at that point.
  const marks = new Set((doc.symbols ?? []).map((s) => `${num.get(s.point)}|${s.code.trim().toLowerCase()}`));
  const drawn = (l: NeighbourLine) => (l.points.length === 1 ? marks.has(`${l.points[0]}|${l.label.trim().toLowerCase()}`) : l.points.slice(0, -1).every((p, i) => legs.has([p, l.points[i + 1]].sort().join("|"))));
  const shown = left.filter((l) => !drawn(l));
  if (shown.length === 0) return [];
  const each = shown.map((l) => (l.points.length === 1 ? `the ${l.label || "mark"} at ${l.points[0]}` : `${l.points.join(" to ")}${l.label ? ` (${l.label})` : ""}`));
  return [
    {
      code: "SKETCH_NEIGHBOURS_LEFT_OFF",
      severity: "information",
      message: `${shown.length === 1 ? (shown[0]!.points.length === 1 ? "A neighbour's mark wasn't drawn" : "A neighbour's line wasn't drawn") : `${shown.length} of the neighbours' lines and marks weren't drawn`}: ${each.join("; ")}. The plan shows only the boundary between this land and theirs.`,
      target: { kind: "project" },
      detail: "Each carries on from a corner of the land, outside it, as the sketch draws it.",
      action: "Nothing to do. If one is part of this land's boundary after all, draw it on the Plan step.",
      blocks: [],
    },
  ];
}
