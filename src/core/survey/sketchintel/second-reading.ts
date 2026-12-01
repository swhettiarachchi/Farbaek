/**
 * What the independent second reading of a sketch corrects by itself (stage 302, ADR 0308). The first read of a hand sketch draws a line
 * now and then that isn't there: the right-hand wall run to 23 when it runs to 22, both drawn, and the lot taken round the wrong one. The
 * second reading (the check, ADR 0271) looks at each drawn item again and says whether the sketch draws it so.
 *
 * A line is left out of the drawing only when both say so: the first read drew it once and wasn't sure of it, and the second reading
 * doesn't find it drawn. A line read more than once, or read with certainty, is never left out; it's asked about, as before. Except one
 * the second reading finds drawn to the other shot of the same post (stage 319, ADR 0323): two surveyed points at one mark, the line
 * ending at one by the reads and at the other by the check. A sketch can't tell the reads which, and the check looked at that place. What the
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
import { linesToCarry, type Carried } from "./carry";
import { ONE_MARK_M, type LineProposal, type SketchInterpretation } from "./interpret";
import { inkConfirms } from "./verify";

type LeftOut = NonNullable<NonNullable<SurveyDocument["sketch"]>["leftOut"]>[number];

/** The sketch's lines to leave out: each drawn once with doubt, as a line on the plan the check doesn't find drawn so. */
export function linesToLeaveOut(doc: SurveyDocument, interpretation: SketchInterpretation | null, at: Date, points: readonly SurveyPoint[]): LeftOut[] {
  return leaveOut(doc, interpretation, at, points).list;
}

/** The lines to leave out, and which of them go only because the check finds them at the other shot of a post (stage 319). */
function leaveOut(doc: SurveyDocument, interpretation: SketchInterpretation | null, at: Date, points: readonly SurveyPoint[]): { list: LeftOut[]; otherShot: Set<string> } {
  const none = { list: [] as LeftOut[], otherShot: new Set<string>() };
  const sketch = doc.sketch;
  const check = sketch?.check;
  if (!sketch?.drawing || !check || !interpretation) return none;
  const already = new Set((sketch.leftOut ?? []).map((l) => l.line));
  const verdicts = new Map(check.items.filter((v) => v.key.startsWith("feature:")).map((v) => [v.key.slice("feature:".length), v]));
  // The check's verdict on a line as it was drawn when checked: the same numbers, in the same order either way.
  const verdictOn = (p: LineProposal) => {
    const v = verdicts.get(p.id);
    const now = p.points.map((x) => x.pointId);
    const same = v && (v.points.join("|") === now.join("|") || v.points.join("|") === [...now].reverse().join("|") || (p.closed && v.points.join("|") === now.slice(0, -1).join("|")));
    return same ? v : null;
  };
  const lines = interpretation.proposals.filter((p): p is LineProposal => p.kind === "line");
  /**
   * Another line the check finds drawn that's this one ending at the other shot of the same post (stage 319): of the same kind, drawn the
   * same way (a dashed roof line never stands for a wall), with the same points but one end, that end within ONE_MARK_M of this one's.
   * That line, or null.
   */
  const atOtherShot = (p: LineProposal): LineProposal | null => {
    if (p.closed) return null;
    const q = lines.find((q) => {
      if (q.id === p.id || q.closed || q.feature !== p.feature || q.dashed !== p.dashed || q.points.length !== p.points.length || verdictOn(q)?.verdict !== "drawn") return false;
      return [q.points, [...q.points].reverse()].some((qs) => {
        const differ = qs.flatMap((x, i) => (x.id === p.points[i]!.id ? [] : [i]));
        if (differ.length !== 1 || (differ[0] !== 0 && differ[0] !== qs.length - 1)) return false;
        const [a, b] = [p.points[differ[0]!]!, qs[differ[0]!]!];
        return Math.hypot(a.e - b.e, a.n - b.n) <= ONE_MARK_M;
      });
    });
    return q ?? null;
  };
  const out: LeftOut[] = [];
  const otherShot = new Set<string>();
  for (const p of lines) {
    const v = verdictOn(p);
    if (!v || v.verdict !== "not_drawn") continue;
    // Only a line still waiting for the surveyor: one they confirmed (kept through a new read) or drew themselves is theirs.
    const mark = doc.provenance[`feature:${p.id}`];
    if (!mark || mark.source !== "ai_photo" || mark.reviewed) continue;
    const shot = atOtherShot(p);
    // Pen ink along the whole of it on the photo, between numbers read where it ends and clear of every other point (stage 347, ADR
    // 0349): the check missed a line the photo shows, so it stays, and the check's doubt is asked with the measure beside it. Never when
    // the check finds it drawn to the other shot of the same post: ink can't tell the two shots apart.
    if (!shot && inkConfirms(doc, points, v)) continue;
    for (const id of p.from) {
      const line = sketch.drawing.lines.find((l) => l.id === id);
      if (!line || already.has(id) || out.some((o) => o.line === id)) continue;
      const once = !line.certain && (line.reads ?? 1) <= 1;
      if (!once && !shot) continue;
      if (!once) otherShot.add(id);
      // Left out for the other shot (stage 343, ADR 0345): the line the check finds drawn there is named, so the reads that drew this one
      // count for it. The reads agree on the stroke; they differ only on which shot of the post it ends at, and the check looked there.
      const instead = shot && !once ? shot.from.filter((x) => /^l\d{1,3}$/.test(x)).slice(0, 4) : [];
      out.push({ line: id, points: line.points.slice(0, 60), note: v.note.slice(0, 200), at: at.toISOString(), ...(instead.length > 0 ? { instead } : {}) });
    }
  }
  return { list: out.slice(0, Math.max(0, 30 - already.size)), otherShot };
}

/**
 * Whether every lot drawn after has the corners of a lot drawn before, two surveyed points at one mark (ADR 0322) counted as one: a line
 * left out for the other shot of a post may move a lot's corner to that post's other shot, and nothing else (stage 319).
 */
function sameLotsByMark(before: SketchInterpretation | null, after: SketchInterpretation | null): boolean {
  const lotsOf = (i: SketchInterpretation | null) => (i?.proposals ?? []).flatMap((p) => (p.kind === "lot" ? [p.corners] : []));
  const all = [...lotsOf(before), ...lotsOf(after)].flat();
  const mark = (p: SurveyPoint) => all.filter((q) => Math.hypot(q.e - p.e, q.n - p.n) <= ONE_MARK_M).map((q) => q.id).sort()[0]!;
  const sets = (i: SketchInterpretation | null) => lotsOf(i).map((cs) => [...new Set(cs.map(mark))].sort().join("|"));
  const was = sets(before);
  return sets(after).every((s) => was.includes(s));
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
  const { list: leave, otherShot } = leaveOut(doc, before, at, points);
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
  // A line left out for the other shot of a post (stage 319) may only move a lot's corner to that post's other shot. When the lots drawn
  // after are any other, those lines stay, and the rest go as before.
  if (chosen.some((l) => otherShot.has(l.line)) && !sameLotsByMark(before, after)) {
    chosen = chosen.filter((l) => !otherShot.has(l.line));
    if (chosen.length === 0) return unchanged;
    candidate = leaving(chosen);
    after = interpretDocument(candidate, points);
    if (lots(after) < lots(before)) return unchanged;
  }
  const redrawn = redrawFromCorrection(candidate, before, after, points);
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

export interface CarriedLines {
  document: SurveyDocument;
  /** The lines carried on now. */
  carried: Carried[];
  removed: string[];
  added: string[];
}

/**
 * The plan with each line the sketch draws running on carried to the surveyed point it reaches (stage 342, ADR 0344), and what it draws
 * redrawn: after the checks, so what they found drawn counts. A line is carried only when it's then drawn to that point, and only while
 * the plan keeps the lots it has; otherwise the plan is unchanged, and a check that found the line still asks for it.
 */
export function withCarriedLines(doc: SurveyDocument, points: readonly SurveyPoint[], at: Date): CarriedLines {
  const unchanged: CarriedLines = { document: doc, carried: [], removed: [], added: [] };
  const sketch = doc.sketch;
  if (!sketch) return unchanged;
  const before = interpretDocument(doc, points);
  const lotsOf = (i: SketchInterpretation | null) =>
    (i?.proposals ?? [])
      .flatMap((p) => (p.kind === "lot" ? [p.corners.map((c) => c.id).sort().join("|")] : []))
      .sort()
      .join(";");
  const carrying = (list: readonly Carried[]): SurveyDocument => ({ ...doc, sketch: { ...sketch, carried: [...(sketch.carried ?? []), ...list] } });
  // Drawn so: a line from the sketch's line through the number it was carried from and the point it was carried to.
  const drawnSo = (i: SketchInterpretation | null, c: Carried) => (i?.proposals ?? []).some((p) => p.kind === "line" && p.from.includes(c.line) && p.points.some((x) => x.pointId === c.from) && p.points.some((x) => x.pointId === c.to));
  let carry = linesToCarry(doc, before, points, at);
  // Those the engine can't draw to their point (the line would cross itself, say) are left as read, and the rest tried once more.
  for (let pass = 0; pass < 2 && carry.length > 0; pass++) {
    const candidate = carrying(carry);
    const after = interpretDocument(candidate, points);
    const drawable = carry.filter((c) => drawnSo(after, c));
    if (drawable.length < carry.length) {
      carry = drawable;
      continue;
    }
    if (lotsOf(after) !== lotsOf(before)) return unchanged;
    const redrawn = redrawFromCorrection(candidate, before, after, points);
    return { document: redrawn.document, carried: carry, removed: redrawn.removed, added: redrawn.added };
  }
  return unchanged;
}

/** The plan with one line put back as the first read drew it, and what it draws redrawn: the surveyor's press (stage 302). */
export function withLinePutBack(doc: SurveyDocument, points: readonly SurveyPoint[], line: string): SecondReading | null {
  const sketch = doc.sketch;
  if (!sketch?.leftOut?.some((l) => l.line === line)) return null;
  const before = interpretDocument(doc, points);
  const leftOut = sketch.leftOut.filter((l) => l.line !== line);
  const back: SurveyDocument = { ...doc, sketch: { ...sketch, ...(leftOut.length > 0 ? { leftOut } : { leftOut: [] }) }, kept: doc.kept.filter((k) => k !== `left:${line}`) };
  const after = interpretDocument(back, points);
  const redrawn = redrawFromCorrection(back, before, after, points);
  return { document: redrawn.document, leftOut: [], removed: redrawn.removed, added: redrawn.added };
}
