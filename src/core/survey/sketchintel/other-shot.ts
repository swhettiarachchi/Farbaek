/**
 * A line left out for the other shot of a post, and the line the check finds drawn there instead (stage 343, ADR 0345). The record names
 * the twin when the line is left out; whether it still is its twin is worked out again each time, from the lines as corrected now: a
 * surveyor's correction of a number can make it another line altogether (review of stage 343).
 *
 * - **Its twin:** the named line, still drawn, through the same surveyed points but one end, the two ends within `ONE_MARK_M` of each
 *   other: the same stroke, ending at the other shot of one post.
 * - **Its reads count for its twin** only while both were read by count and the left-out line was drawn by more reads: otherwise counting
 *   changes nothing and isn't said.
 */
import type { SurveyDocument } from "../document";
import { distance } from "../geometry";
import type { SurveyPoint } from "../parcel";
import { correctedDrawing } from "./corrected";
import { ONE_MARK_M } from "./interpret";
import { indexPoints, matchPoint } from "./match";

export interface OtherShotTwin {
  /** The twin's id in the sketch's drawing, and its numbers as corrected. */
  twin: string;
  twinPoints: string[];
  /** The left-out line's numbers as corrected, and how many reads drew it, when read by count. */
  leftOut: string[];
  reads: number | null;
  /** Whether its reads count for the twin: both read by count, and the left-out line by more reads. */
  counts: boolean;
}

/** Each line left out for the other shot whose named twin is still its twin, by the left-out line's id. */
export function otherShotTwins(sketch: SurveyDocument["sketch"], points: readonly SurveyPoint[]): Map<string, OtherShotTwin> {
  const out = new Map<string, OtherShotTwin>();
  const leftOut = sketch?.leftOut ?? [];
  if (!sketch?.drawing || !leftOut.some((l) => l.instead?.length)) return out;
  const gone = new Set(leftOut.map((l) => l.line));
  const lines = correctedDrawing(sketch.drawing, sketch.corrections ?? []).lines;
  const index = indexPoints(points);
  const ids = (labels: readonly string[]) => labels.map((p) => matchPoint(p, index).point ?? null);
  for (const l of leftOut) {
    const left = lines.find((x) => x.id === l.line);
    if (!left || left.closes) continue;
    const mine = ids(left.points);
    for (const id of l.instead ?? []) {
      const twin = lines.find((x) => x.id === id);
      if (!twin || twin.closes || gone.has(id) || twin.points.length !== left.points.length || mine.some((p) => !p)) continue;
      const theirs = ids(twin.points);
      if (theirs.some((p) => !p)) continue;
      const same = [theirs, [...theirs].reverse()].some((qs) => {
        const differ = qs.flatMap((q, i) => (q!.id === mine[i]!.id ? [] : [i]));
        if (differ.length !== 1 || (differ[0] !== 0 && differ[0] !== qs.length - 1)) return false;
        return distance(qs[differ[0]!]!, mine[differ[0]!]!) <= ONE_MARK_M;
      });
      if (!same) continue;
      const counts = left.reads !== undefined && twin.reads !== undefined && left.reads > twin.reads;
      out.set(l.line, { twin: id, twinPoints: twin.points, leftOut: left.points, reads: left.reads ?? null, counts });
      break;
    }
  }
  return out;
}
