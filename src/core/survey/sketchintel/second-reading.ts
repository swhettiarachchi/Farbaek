/**
 * What the independent second reading of a sketch corrects by itself (stage 302, ADR 0308). The first read of a hand sketch draws a line
 * now and then that isn't there: the right-hand wall run to 23 when it runs to 22, both drawn, and the lot taken round the wrong one. The
 * second reading (the check, ADR 0271) looks at each drawn item again and says whether the sketch draws it so.
 *
 * A line is left out of the drawing only when both say so: the first read drew it once and wasn't sure of it, and the second reading
 * doesn't find it drawn. A line read more than once, or read with certainty, is never left out; it's asked about, as before. What the
 * plan drew from the line and nobody has confirmed is redrawn without it; anything the surveyor confirmed is never changed. Each line
 * left out is said on the plan, with what the check said, and put back in one press. Kept only when the plan keeps at least as many lots:
 * when leaving them all out would lose one, each is left out alone, so the plan keeps its lot and loses what the check doesn't find
 * (stage 309).
 */
import type { SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { redrawFromCorrection } from "./correct";
import { correctedReadings } from "./corrected";
import { interpretDocument, placedNumbers } from "./findings";
import { misplacedNumbers } from "./placement";
import type { SketchInterpretation } from "./interpret";

type LeftOut = NonNullable<NonNullable<SurveyDocument["sketch"]>["leftOut"]>[number];

/** The sketch's lines to leave out: each drawn once with doubt, as a line on the plan the check doesn't find drawn so. */
export function linesToLeaveOut(doc: SurveyDocument, interpretation: SketchInterpretation | null, at: Date): LeftOut[] {
  const sketch = doc.sketch;
  const check = sketch?.check;
  if (!sketch?.drawing || !check || !interpretation) return [];
  const already = new Set((sketch.leftOut ?? []).map((l) => l.line));
  const verdicts = new Map(check.items.filter((v) => v.key.startsWith("feature:")).map((v) => [v.key.slice("feature:".length), v]));
  const out: LeftOut[] = [];
  for (const p of interpretation.proposals) {
    if (p.kind !== "line") continue;
    const v = verdicts.get(p.id);
    // The check's verdict is about the line as it was drawn when checked: the same numbers, in the same order either way.
    const now = p.points.map((x) => x.pointId);
    const same = v && (v.points.join("|") === now.join("|") || v.points.join("|") === [...now].reverse().join("|") || (p.closed && v.points.join("|") === now.slice(0, -1).join("|")));
    if (!v || v.verdict !== "not_drawn" || !same) continue;
    // Only a line still waiting for the surveyor: one they confirmed (kept through a new read) or drew themselves is theirs.
    const mark = doc.provenance[`feature:${p.id}`];
    if (!mark || mark.source !== "ai_photo" || mark.reviewed) continue;
    for (const id of p.from) {
      const line = sketch.drawing.lines.find((l) => l.id === id);
      if (!line || line.certain || (line.reads ?? 1) > 1 || already.has(id) || out.some((o) => o.line === id)) continue;
      out.push({ line: id, points: line.points.slice(0, 60), note: v.note.slice(0, 200), at: at.toISOString() });
    }
  }
  return out.slice(0, Math.max(0, 30 - already.size));
}

export interface SecondReading {
  document: SurveyDocument;
  /** The lines left out now. */
  leftOut: LeftOut[];
  /** Items taken off the plan and put on, by their provenance keys. */
  removed: string[];
  added: string[];
}

/**
 * The plan with the lines the second reading doesn't find left out, and what they drew redrawn. Unchanged when there's nothing to leave
 * out, or when leaving it out would lose a lot the plan has.
 */
export function withSecondReading(doc: SurveyDocument, points: readonly SurveyPoint[], at: Date): SecondReading {
  const unchanged: SecondReading = { document: doc, leftOut: [], removed: [], added: [] };
  const before = interpretDocument(doc, points);
  const leave = linesToLeaveOut(doc, before, at);
  const sketch = doc.sketch;
  if (leave.length === 0 || !sketch) return unchanged;
  const lots = (i: SketchInterpretation | null) => i?.proposals.filter((p) => p.kind === "lot").length ?? 0;
  const leaving = (set: readonly LeftOut[]): SurveyDocument => ({ ...doc, sketch: { ...sketch, leftOut: [...(sketch.leftOut ?? []), ...set] } });
  // The lines to leave out, by the drawn line they make: the sketch's lines one proposal was drawn from go out together or not at all
  // (stage 309 review), so a line left out is never still drawn by its other reading.
  const units = unitsOf(leave, before!, sketch, points);
  const resolved = oneReadingEach(units);
  if (resolved.length === 0) return unchanged;
  let chosen = resolved.flatMap((u) => u.lines);
  let candidate = leaving(chosen);
  let after = interpretDocument(candidate, points);
  if (lots(after) < lots(before)) {
    // Leaving every one out loses the lot (stage 309, ADR 0314): each is left out alone, those through a number written where another
    // point would be first, and kept left out only while the plan still has its lots.
    chosen = [];
    for (const u of resolved) {
      const next = interpretDocument(leaving([...chosen, ...u.lines]), points);
      if (lots(next) >= lots(before)) chosen = [...chosen, ...u.lines];
    }
    if (chosen.length === 0) return unchanged;
    candidate = leaving(chosen);
    after = interpretDocument(candidate, points);
  }
  const redrawn = redrawFromCorrection(candidate, before, after);
  return { document: redrawn.document, leftOut: chosen, removed: redrawn.removed, added: redrawn.added };
}

/** The sketch's lines to leave out of one drawn line, with its ends and whether it runs through a number written out of place. */
interface Unit {
  lines: LeftOut[];
  ends: string;
  doubted: boolean;
  /** The numbers between its ends, as matched points. */
  middle: string[];
  /** The points whose place a number between its ends is written at, by the placement fit: what that number may really be. */
  writtenAt: string[];
}

/**
 * The lines to leave out, grouped by the drawn line (proposal) they make, each with its two end points and whether a number between them
 * is one the placement fit says is written where another surveyed point would be. Compared as matched points, so a corrected number or
 * "18." and "18" are one (stage 309 review). Those through such a number come first.
 */
function unitsOf(leave: readonly LeftOut[], interpretation: SketchInterpretation, sketch: NonNullable<SurveyDocument["sketch"]>, points: readonly SurveyPoint[]): Unit[] {
  const placed = placedNumbers(correctedReadings(sketch.readings, sketch.corrections ?? []));
  const misplaced = misplacedNumbers(placed, points);
  const doubted = new Set(misplaced.flatMap((m) => (m.pointId ? [`${m.file}|${m.pointId}`] : [])));
  const units = new Map<string, Unit>();
  for (const l of leave) {
    const p = interpretation.proposals.find((x) => x.kind === "line" && x.from.includes(l.line));
    if (!p || p.kind !== "line") continue;
    const unit = units.get(p.id);
    if (unit) {
      unit.lines.push(l);
      continue;
    }
    const middle = p.points.slice(1, -1);
    units.set(p.id, {
      lines: [l],
      ends: `${p.file}|${[p.points[0]!.id, p.points.at(-1)!.id].sort().join("|")}`,
      doubted: middle.some((x) => doubted.has(`${p.file}|${x.pointId}`)),
      middle: middle.map((x) => x.pointId),
      writtenAt: misplaced.filter((m) => m.file === p.file && m.pointId && middle.some((x) => x.pointId === m.pointId)).map((m) => m.likely),
    });
  }
  const all = [...units.values()];
  return [...all.filter((u) => u.doubted), ...all.filter((u) => !u.doubted)];
}

/**
 * Two drawn lines between the same two points are two readings of one stroke (21-19-18 and 21-20-18, stage 309): the check doubts the
 * number between, not the stroke, so at most one is left out. It's the one whose number is written where the other's number would be
 * (the "19" written at 20's place): exactly one, or neither is left out and the crossing or the check is asked about as before.
 */
function oneReadingEach(units: readonly Unit[]): Unit[] {
  return units.filter((u) => {
    const siblings = units.filter((o) => o.ends === u.ends);
    if (siblings.length === 1) return true;
    const misread = siblings.filter((o) => siblings.some((other) => other !== o && o.writtenAt.some((at) => other.middle.includes(at))));
    return misread.length === 1 && misread[0] === u;
  });
}

/** The plan with one line put back as the first read drew it, and what it draws redrawn: the surveyor's press (stage 302). */
export function withLinePutBack(doc: SurveyDocument, points: readonly SurveyPoint[], line: string): SecondReading | null {
  const sketch = doc.sketch;
  if (!sketch?.leftOut?.some((l) => l.line === line)) return null;
  const before = interpretDocument(doc, points);
  const leftOut = sketch.leftOut.filter((l) => l.line !== line);
  const back: SurveyDocument = { ...doc, sketch: { ...sketch, ...(leftOut.length > 0 ? { leftOut } : { leftOut: [] }) }, kept: doc.kept.filter((k) => k !== `left:${line}`) };
  const after = interpretDocument(back, points);
  const redrawn = redrawFromCorrection(back, before, after);
  return { document: redrawn.document, leftOut: [], removed: redrawn.removed, added: redrawn.added };
}
