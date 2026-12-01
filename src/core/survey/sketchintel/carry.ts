/**
 * A line carried on to the surveyed point it reaches (stage 342, ADR 0344). A sketch often ends a line at a mark with no number written at
 * it: on plan 2936 the road's far side is drawn from 10 past 9 to a post's box, with nothing written at the box. Three reads stopped the
 * line at 9 and said it runs on; the surveyor's print draws 10, 9 and 7, and the second check found the line from 9 to 7 drawn.
 *
 * A line that runs on past an end is carried on to the next surveyed point only when three things say so together:
 *
 * - **the reads** drew the line running on past that end, and the plan still draws it running on there (a line along our side that the
 *   neighbour rule cut back at our corner doesn't: what's past it is the neighbour's, ADR 0339);
 * - **the instrument**: that point is the nearest surveyed point straight on, within the engine's own measure for a point on a side of
 *   the line's last stroke carried on, which is long enough to give a direction; and nothing else is drawn at it; and
 * - **the sketch**, seen once more: a check of the sketch found the line from the end to that point drawn, of the line's own kind, or a
 *   post or stone is drawn at that point on the sketch.
 *
 * The carried line is said on the plan with all three and waits for the surveyor, as everything from a sketch does. Nothing is placed by
 * the photo, and no line is carried to a point the plan or the sketch already draws anything at but a post or stone, or past a point a
 * nearer one stands on the way to.
 */
import { modelName } from "../../billing/model-names";
import { clitchPoints, type SurveyDocument } from "../document";
import { distance } from "../geometry";
import type { SurveyPoint } from "../parcel";
import type { SketchCheck } from "./check-record";
import { classifyLine } from "./classify";
import { correctedDrawing, numberKey } from "./corrected";
import type { SketchDrawing, SketchSymbol } from "./drawing";
import { ONE_MARK_M, type SketchInterpretation } from "./interpret";
import { indexPoints, matchPoint } from "./match";

/** What carrying a line on rests on, in metres. */
export const CARRY = {
  /**
   * The point lies within this of the line's last stroke carried straight on: the engine's own measure for a point lying on a side
   * rather than turning a corner (`onLineM`).
   */
  onLineM: 0.25,
  /** The last stroke is at least this long to give a direction: two shots of one mark (`ONE_MARK_M`) never do. */
  strokeM: 1,
} as const;

export type Carried = NonNullable<NonNullable<SurveyDocument["sketch"]>["carried"]>[number];
export type CarrySeen = Carried["seen"][number];

/** How far a point lies off the straight line through `before` and `end`, carried on, and how far along it from `end`, metres. */
export function offCarriedOn(before: SurveyPoint, end: SurveyPoint, r: SurveyPoint): { off: number; along: number } {
  const length = distance(before, end) || 1;
  const [ue, un] = [(end.e - before.e) / length, (end.n - before.n) / length];
  const [re, rn] = [r.e - end.e, r.n - end.n];
  return { off: Math.abs(ue * rn - un * re), along: ue * re + un * rn };
}

/**
 * The next surveyed point straight on past `end` from `before`: the nearest one ahead within `CARRY.onLineM` of the last stroke carried
 * on, farther from `end` than another shot of its mark would be. Null when there is none, or the last stroke is too short to say.
 */
export function straightOn(before: SurveyPoint, end: SurveyPoint, points: readonly SurveyPoint[]): { point: SurveyPoint; off: number } | null {
  if (distance(before, end) < CARRY.strokeM) return null;
  const found = points
    .filter((r) => r.id !== before.id && r.id !== end.id)
    .flatMap((r) => {
      const { off, along } = offCarriedOn(before, end, r);
      return along > ONE_MARK_M && off <= CARRY.onLineM ? [{ point: r, off, d: distance(r, end) }] : [];
    })
    .sort((a, b) => a.d - b.d);
  const first = found[0];
  return first ? { point: first.point, off: first.off } : null;
}

/**
 * Whether a check found a line drawn on this photo with a leg straight between these two points, of the carried line's kind: written
 * with nothing, or with a word read as the same kind. A corner with no number between them breaks the leg (a line through one runs round
 * it, stage 321).
 */
function checkFinds(check: SketchCheck | undefined, file: string, a: SurveyPoint, b: SurveyPoint, pointOf: (label: string) => SurveyPoint | null, sameKind: (label: string) => boolean): boolean {
  return (check?.missing ?? []).some((m) => {
    if (m.file !== file || (m.label.trim() && !sameKind(m.label))) return false;
    const ids = m.points.map((p) => (p.trim().toLowerCase() === "corner" ? null : (pointOf(p)?.id ?? null)));
    return ids.slice(1).some((id, k) => id !== null && ids[k] !== null && id !== ids[k] && [a.id, b.id].includes(id) && [a.id, b.id].includes(ids[k]!));
  });
}

/** A symbol that marks a line's end: a post or a stone. A tree, a well, a gate or anything else drawn at a point doesn't. */
const marksAnEnd = (s: Pick<SketchSymbol, "kind">) => s.kind === "post" || s.kind === "stone";

/**
 * The lines to carry on, from the plan as the sketch drew it and the checks of it: each line still waiting for the surveyor, drawn and
 * still drawn running on past an end, whose next surveyed point straight on is drawn by nothing else, and which a check found drawn to
 * that point or the sketch marks there. Never one already carried at that end, a closed, curved or dashed line, one drawn from two of the
 * sketch's lines, one turning a corner with no number just before its end, or one left out.
 */
export function linesToCarry(doc: SurveyDocument, interpretation: SketchInterpretation | null, points: readonly SurveyPoint[], at: Date): Carried[] {
  const sketch = doc.sketch;
  if (!sketch?.drawing || !interpretation) return [];
  const index = indexPoints(points);
  const pointOf = (label: string) => matchPoint(label, index).point ?? null;
  const already = new Set((sketch.carried ?? []).map((c) => `${c.line}|${c.end}`));
  const leftOut = new Set((sketch.leftOut ?? []).map((l) => l.line));
  // The sketch's lines as read and as corrected, and its symbols other than a post or a stone.
  const drawn = [sketch.drawing, correctedDrawing(sketch.drawing, sketch.corrections ?? [])];
  // Points the plan draws anything at but a mark, and points any line or other symbol on the sketch reaches (a neighbour's line left off
  // included).
  const busy = new Set([
    ...doc.lots.flatMap((l) => l.points),
    ...(doc.strips ?? []).flatMap((s) => [s.from, s.to, ...s.corners]),
    ...doc.roads.flatMap((r) => [...r.edgeA, ...r.edgeB]),
    ...doc.features.flatMap((f) => f.points),
    ...(doc.clitches ?? []).flatMap(clitchPoints),
    ...drawn.flatMap((d) => d.lines.flatMap((l) => l.points.flatMap((p) => pointOf(p)?.id ?? []))),
    ...drawn.flatMap((d) => d.symbols.filter((s) => !marksAnEnd(s) && s.at.trim()).flatMap((s) => pointOf(s.at)?.id ?? [])),
    ...interpretation.proposals.flatMap((p) => (p.kind === "line" ? p.points.map((x) => x.id) : p.kind === "lot" ? p.corners.map((x) => x.id) : [])),
  ]);
  const marks = drawn.flatMap((d) => d.symbols.filter((s) => marksAnEnd(s) && s.at.trim()));
  const out: Carried[] = [];
  for (const p of interpretation.proposals) {
    if (p.kind !== "line" || p.closed || !p.runsOn || p.arcs.length > 0 || p.dashed || p.from.length !== 1 || p.points.length < 2) continue;
    // Only a line still waiting for the surveyor: one they confirmed or drew themselves is theirs.
    const mark = doc.provenance[`feature:${p.id}`];
    const feature = doc.features.find((f) => f.id === p.id);
    if (!mark || mark.source !== "ai_photo" || mark.reviewed || !feature) continue;
    const line = sketch.drawing.lines.find((l) => l.id === p.from[0]);
    if (!line || line.closes || leftOut.has(line.id)) continue;
    const sameKind = (label: string) => classifyLine(label, line.style, doc.codes, doc.sketchHabits ?? []).kind === p.feature;
    for (const end of ["start", "end"] as const) {
      if ((p.runsOn !== end && p.runsOn !== "both") || already.has(`${line.id}|${end}`)) continue;
      const [label, labelBefore] = end === "end" ? [line.points.at(-1), line.points.at(-2)] : [line.points[0], line.points[1]];
      const [last, before] = end === "end" ? [p.points.at(-1)!, p.points.at(-2)!] : [p.points[0]!, p.points[1]!];
      // The line's own end and the number before it as written: a corner drawn without a number, or a number matched elsewhere, isn't a
      // stroke to carry on.
      if (!label || !labelBefore || pointOf(label)?.id !== last.id || pointOf(labelBefore)?.id !== before.id) continue;
      // The plan still draws it ending there and running on: the neighbour rule hasn't cut it back at our corner.
      const [onPlan, onPlanBefore] = end === "end" ? [feature.points.at(-1), feature.points.at(-2)] : [feature.points[0], feature.points[1]];
      if (onPlan !== last.id || onPlanBefore !== before.id || (feature.runsOn !== end && feature.runsOn !== "both")) continue;
      const next = straightOn(before, last, points);
      if (!next || busy.has(next.point.id)) continue;
      const seen: CarrySeen[] = [];
      const by: string[] = [];
      if (sketch.check && checkFinds(sketch.check, line.file, last, next.point, pointOf, sameKind)) {
        seen.push("check");
        by.push(sketch.check.model);
      }
      if (sketch.crossCheck && checkFinds(sketch.crossCheck, line.file, last, next.point, pointOf, sameKind)) {
        seen.push("crossCheck");
        by.push(sketch.crossCheck.model);
      }
      if (marks.some((s) => s.file === line.file && pointOf(s.at)?.id === next.point.id)) seen.push("mark");
      if (seen.length === 0) continue;
      out.push({ line: line.id, end, from: last.pointId, to: next.point.pointId, seen, ...(by.length > 0 ? { by } : {}), at: at.toISOString() });
      if (out.length + already.size >= 30) return out;
    }
  }
  return out;
}

/**
 * The sketch's drawing with its carried lines carried on: the point put on at its end, which no longer runs on. Only where the line still
 * ends at the number it was carried from, as corrected, and no other line (`also`: the strokes the surveyor joined) reaches the point it
 * was carried to; otherwise it's drawn as read. With the carried lines that were drawn so.
 */
export function carriedDrawing(drawing: SketchDrawing, carried: readonly Carried[], also: readonly { points: readonly string[] }[] = []): { drawing: SketchDrawing; applied: Carried[] } {
  if (carried.length === 0) return { drawing, applied: [] };
  const applied: Carried[] = [];
  const reaches = (l: { points: readonly string[] }, to: string) => l.points.some((p) => numberKey(p) === numberKey(to));
  const lines = drawing.lines.map((l) => {
    let line = l;
    for (const c of carried) {
      if (c.line !== l.id || line.closes) continue;
      const end = c.end === "end" ? line.points.at(-1) : line.points[0];
      const runs = line.runsOn === c.end || line.runsOn === "both";
      const elsewhere = [...drawing.lines.filter((o) => o.id !== l.id), ...also].some((o) => reaches(o, c.to));
      if (!end || !runs || numberKey(end) !== numberKey(c.from) || reaches(line, c.to) || elsewhere) continue;
      const left = line.runsOn === "both" ? (c.end === "end" ? "start" : "end") : null;
      const { runsOn: _drop, ...rest } = line;
      void _drop;
      line = { ...rest, points: c.end === "end" ? [...line.points, c.to] : [c.to, ...line.points], ...(left ? { runsOn: left } : {}) };
      applied.push(c);
    }
    return line;
  });
  return { drawing: applied.length > 0 ? { ...drawing, lines } : drawing, applied };
}

/**
 * Where each point a line was carried to is on a photo (stage 343): straight on along the line's last stroke as the sketch draws it, as far
 * past its end as the ground's distances say, from where the stroke's two numbers are placed (`placeOf`). The point has no number written
 * at it, so the fit of the other numbers may put it well off the stroke: on the sketch it's where the stroke carries on to. A picture's
 * place only: nothing on the plan comes from it. By point id.
 */
export function carriedOnPhoto(doc: SurveyDocument, points: readonly SurveyPoint[], file: string, placeOf: (p: SurveyPoint) => { x: number; y: number } | null): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  const sketch = doc.sketch;
  if (!sketch?.drawing || !sketch.carried?.length) return out;
  // The drawing as the plan reads it: without the lines left out, corrected, with the strokes the surveyor joined.
  const left = new Set((sketch.leftOut ?? []).map((l) => l.line));
  const kept = { ...sketch.drawing, lines: sketch.drawing.lines.filter((l) => !left.has(l.id)) };
  const joins = (sketch.joins ?? []).map((j) => ({ points: [j.from, j.to] }));
  const { drawing, applied } = carriedDrawing(correctedDrawing(kept, sketch.corrections ?? []), sketch.carried, joins);
  const index = indexPoints(points);
  const pointOf = (label: string | undefined) => (label ? (matchPoint(label, index).point ?? null) : null);
  for (const c of applied) {
    const line = drawing.lines.find((l) => l.id === c.line);
    if (!line || line.file !== file) continue;
    const ordered = c.end === "end" ? line.points : [...line.points].reverse();
    const [before, from, to] = [pointOf(ordered.at(-3)), pointOf(ordered.at(-2)), pointOf(ordered.at(-1))];
    if (!before || !from || !to || to.id === from.id) continue;
    const stroke = distance(before, from);
    const [b, f] = [placeOf(before), placeOf(from)];
    if (stroke < CARRY.strokeM || !b || !f) continue;
    const k = distance(from, to) / stroke;
    out.set(to.id, { x: f.x + (f.x - b.x) * k, y: f.y + (f.y - b.y) * k });
  }
  return out;
}

/** What saw a carried line drawn to its point when it was carried, in words: the checks by the models that made them, then a mark. */
export function carrySeenWords(c: Pick<Carried, "from" | "to" | "seen" | "by">): string {
  const named = (k: number, fallback: string) => (c.by?.[k] ? modelName(c.by[k]) : fallback);
  const checks = c.seen.filter((s) => s !== "mark");
  const who = checks.map((s, k) => (s === "check" ? `an independent check of the sketch by ${named(k, "Claude")}` : `a second check by ${named(k, "another company's model")}`));
  const parts = [
    ...(who.length > 0 ? [`${who.join(" and ")} found the line from ${c.from} to ${c.to} drawn`] : []),
    ...(c.seen.includes("mark") ? [`a post or stone is drawn at ${c.to}`] : []),
  ];
  return parts.join(", and ");
}
