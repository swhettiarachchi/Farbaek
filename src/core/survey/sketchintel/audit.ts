/**
 * Farbaek's own audit of a lot it drew from a sketch (stage 313, ADR 0317). On the owner's second real job, two production reads drew a
 * wrong lot each (176.48 m² and 156.14 m², against the surveyor's 249.16 m²) and showed it as only waiting for confirmation, though the
 * evidence against each was already in hand. This puts that evidence together, by tested rules, and says plainly when a lot can't be
 * right, so a wrong plan is never shown as a sound one and the surveyor knows where to look before anything else.
 *
 * A lot Farbaek drew and the surveyor hasn't confirmed is doubted when:
 * - **the independent check doesn't find it drawn** (ADR 0271), or it was drawn after a check that rejected the lot before it, and so
 *   was never checked;
 * - **a line on the plan runs through it,** crossing one of its sides away from any corner: land isn't drawn with its own fence through
 *   the middle;
 * - **it rests on a line the check doesn't find drawn;**
 * - **the area written inside it on the sketch differs** from its area by more than `AREA_DIFFERS` (a surveyor writes the field area in
 *   the middle of the land, as a plain figure such as 249.397).
 *
 * Numbers at its corners written far from where their points would be are said too, but never doubt a lot alone: a sketch isn't drawn to
 * scale. An area written inside the lot that agrees within `AREA_AGREES` is said as support. A doubted lot is a must-fix: it holds export
 * and approval until the surveyor corrects the lot, or confirms it as right.
 */
import { withConstructed } from "../construct";
import type { SurveyDocument } from "../document";
import { lotName } from "../document";
import { pointSegmentDistance } from "../geometry";
import { computeParcel, type SurveyPoint } from "../parcel";
import { classifyLine } from "./classify";
import type { Finding } from "../qc";
import { correctedReadings } from "./corrected";
import { within } from "./faces";
import { placedNumbers } from "./findings";
import { misplacedNumbers, photoPlaces, PLACEMENT } from "./placement";
import { checkItems } from "./verify";

/** An area written on the sketch this close to the lot's (as a share of it) agrees with it. */
export const AREA_AGREES = 0.01;
/** One this far off says the lot isn't the land the surveyor measured. */
export const AREA_DIFFERS = 0.05;
/**
 * A line runs through the land only when it reaches this far inside it and this far outside it, metres: a wall built on the boundary
 * jogs a few centimetres either side of the lot's straight side, and a house built up to it touches it, and neither is through the land.
 */
export const THROUGH_M = 1;
/** A figure within this of a coordinate of the survey is a coordinate written on the sketch, not an area, metres. */
const NEAR_COORDINATE = 50;
/** A figure within this of a surveyed point's level is a level written on the sketch, not an area, metres. */
const NEAR_LEVEL = 5;

export interface LotAudit {
  lotId: string;
  name: string;
  areaM2: number;
  /** Why the lot can't be taken as drawn; empty when nothing stands against it. */
  doubts: string[];
  /** Said beside the doubts, never a doubt alone. */
  notes: string[];
  /** An area written inside the lot on the sketch, and whether it agrees. */
  written: { text: string; m2: number; agrees: boolean } | null;
}

type P = { e: number; n: number };
const m2 = (v: number) => `${v.toFixed(2)} m²`;

/** Whether a place is inside a ring (even-odd). */
function inside(p: P, ring: readonly P[]): boolean {
  let inner = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if (a.n > p.n !== b.n > p.n && p.e < ((b.e - a.e) * (p.n - a.n)) / (b.n - a.n) + a.e) inner = !inner;
  }
  return inner;
}

/** How far a place is from a ring's sides, metres. */
function fromSides(p: P, ring: readonly P[]): number {
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) d = Math.min(d, pointSegmentDistance(p, ring[i]!, ring[(i + 1) % ring.length]!));
  return d;
}

/** How far a line reaches inside a ring and outside it, metres, sampled along each of its segments every 10 cm or so. */
function reach(line: readonly P[], ring: readonly P[]): { inner: number; outer: number } {
  let inner = 0;
  let outer = 0;
  for (let k = 0; k + 1 < line.length; k++) {
    const a = line[k]!, b = line[k + 1]!;
    const steps = Math.min(400, Math.max(1, Math.ceil(Math.hypot(b.e - a.e, b.n - a.n) / 0.1)));
    for (let s = 0; s <= steps; s++) {
      const p = { e: a.e + ((b.e - a.e) * s) / steps, n: a.n + ((b.n - a.n) * s) / steps };
      const d = fromSides(p, ring);
      if (inside(p, ring)) inner = Math.max(inner, d);
      else outer = Math.max(outer, d);
    }
  }
  return { inner, outer };
}

/** A figure written as an area: a plain number with a decimal point, at least 10, that isn't one of the survey's coordinates or levels. */
function writtenArea(text: string, points: readonly SurveyPoint[]): number | null {
  const t = text.trim().replace(/\s*(m2|m²|sq\.?\s*m)$/i, "");
  if (!/^\d{2,6}\.\d{1,4}$/.test(t)) return null;
  const v = Number(t);
  if (!(v >= 10) || points.some((p) => Math.abs(p.e - v) < NEAR_COORDINATE || Math.abs(p.n - v) < NEAR_COORDINATE || (p.z !== null && Math.abs(p.z - v) < NEAR_LEVEL))) return null;
  return v;
}

/** Whether a line could be a boundary: a wall or a fence, or a line of a kind Farbaek doesn't know. A drain or a bank may cross land. */
const mayBound = (code: string, codes: SurveyDocument["codes"]) => ["wall", "fence", "line"].includes(classifyLine(code, "single", codes).kind);

/**
 * The audit of each lot Farbaek drew from a sketch that the surveyor hasn't confirmed. Only those: such a lot has its own card to confirm
 * it on, so a doubt always has a way out.
 */
export function auditLots(doc: SurveyDocument, points: readonly SurveyPoint[]): LotAudit[] {
  const sketch = doc.sketch;
  if (!sketch) return [];
  const all = withConstructed(points, doc);
  const byId = new Map(all.map((p) => [p.id, p] as const));
  const readings = correctedReadings(sketch.readings, sketch.corrections ?? []);
  const placed = placedNumbers(readings);
  const check = sketch.check;
  // Only the check's verdicts on items still drawn as they were checked, and not kept as drawn by the surveyor (as the check's cards).
  const kept = new Set(doc.kept);
  const now = new Map((check ? checkItems(doc, points) : []).map((i) => [i.key, i.points]));
  const same = (a: readonly string[], b: readonly string[] | undefined) => b !== undefined && a.length === b.length && a.every((x, i) => x === b[i]);
  const live = (check?.items ?? []).filter((v, i) => !kept.has(`check:i${i}`) && same(v.points, now.get(v.key)));
  const out: LotAudit[] = [];
  for (const lot of doc.lots) {
    const mark = doc.provenance[`lot:${lot.id}`];
    if (!mark || mark.reviewed || mark.source !== "ai_photo") continue;
    const ring = lot.points.map((id) => byId.get(id));
    if (ring.length < 3 || ring.some((p) => !p)) continue;
    const pts = ring as SurveyPoint[];
    const name = lotName(lot) ? `Lot ${lotName(lot)}` : "The lot";
    // The plan's own area, curved sides included.
    const parcel = computeParcel(all, lot.points, lot.arcs);
    if (!parcel.ok) continue;
    const areaM2 = parcel.parcel.areaM2;
    const doubts: string[] = [];
    const notes: string[] = [];
    const ids = (xs: readonly SurveyPoint[]) => xs.map((p) => p.pointId).join("-");

    // The independent check (ADR 0271).
    const verdict = live.find((i) => i.key === `lot:${lot.id}`);
    if (verdict?.verdict === "not_drawn") doubts.push(`An independent reading of the sketch doesn't find it drawn so${verdict.note ? `: "${verdict.note.slice(0, 160)}"` : ""}.`);
    // A lot the second reading redrew is often the right one: said, never a doubt alone.
    else if (!check?.items.some((i) => i.key === `lot:${lot.id}`) && check?.items.some((i) => i.key.startsWith("lot:") && i.verdict === "not_drawn")) notes.push("It was drawn after the independent check rejected the lot before it, so it hasn't been checked against the sketch itself.");
    // Sides resting on lines the check doesn't find drawn, and that are still on the plan as they were checked.
    const sides = pts.map((a, i) => [a.pointId, pts[(i + 1) % pts.length]!.pointId] as const);
    const rejected = live.filter((i) => !i.key.startsWith("lot:") && i.verdict === "not_drawn");
    const onRejected = sides.filter(([a, b]) => rejected.some((i) => i.points.some((p, k) => k > 0 && ((i.points[k - 1] === a && p === b) || (i.points[k - 1] === b && p === a)))));
    if (onRejected.length > 0) notes.push(`Its ${onRejected.length === 1 ? "side" : "sides"} ${onRejected.map(([a, b]) => `${a}-${b}`).join(", ")} ${onRejected.length === 1 ? "comes" : "come"} from a line the independent check doesn't find drawn.`);

    // A line on the plan through the land: deep inside it and well outside it.
    const through = new Set<string>();
    const box = { e0: Math.min(...pts.map((p) => p.e)), e1: Math.max(...pts.map((p) => p.e)), n0: Math.min(...pts.map((p) => p.n)), n1: Math.max(...pts.map((p) => p.n)) };
    for (const f of doc.features) {
      if (f.closed || !mayBound(f.code, doc.codes)) continue;
      const fp = f.points.map((id) => byId.get(id)).filter((p): p is SurveyPoint => Boolean(p));
      if (fp.length < 2) continue;
      // Nowhere inside the lot's box by more than the depth: it can't reach that far into the lot.
      if (fp.every((p) => p.e < box.e0 + THROUGH_M) || fp.every((p) => p.e > box.e1 - THROUGH_M) || fp.every((p) => p.n < box.n0 + THROUGH_M) || fp.every((p) => p.n > box.n1 - THROUGH_M)) continue;
      const r = reach(fp, pts);
      if (r.inner > THROUGH_M && r.outer > THROUGH_M) through.add(`${ids(fp)}${f.code ? ` (${f.code})` : ""}`);
    }
    if (through.size > 0) doubts.push(`The ${through.size === 1 ? "wall or fence" : "walls or fences"} ${[...through].join(" and ")} ${through.size === 1 ? "runs" : "run"} through it, more than a metre inside and outside: land isn't bounded with its own fence across it.`);

    // An area written inside it on the sketch.
    let written: LotAudit["written"] = null;
    let figures = 0;
    const files = [...new Set(readings.filter((r) => r.photo).map((r) => r.file))];
    for (const file of files) {
      const place = photoPlaces(placed, all, file);
      if (!place) continue;
      const photoRing = pts.map(place);
      for (const r of readings) {
        if (r.file !== file || !r.photo || r.kind === "point" || r.from || r.to) continue;
        const v = writtenArea(r.text, points);
        if (v === null || !within(r.photo, photoRing)) continue;
        const off = Math.abs(v - areaM2) / v;
        figures++;
        // The one nearest the lot's area, when more than one is written inside.
        if (written && Math.abs(written.m2 - areaM2) <= Math.abs(v - areaM2)) continue;
        written = { text: r.text.trim(), m2: v, agrees: off <= AREA_AGREES };
      }
    }
    // A figure far from any area this land could have (half to twice the lot's) is something else written there.
    // Several figures inside it: which is the area isn't settled, so none of them doubts it.
    if (written && figures === 1 && Math.abs(written.m2 - areaM2) / written.m2 > AREA_DIFFERS && written.m2 >= areaM2 / 2 && written.m2 <= areaM2 * 2) {
      const pct = Math.round((Math.abs(written.m2 - areaM2) / written.m2) * 100);
      doubts.push(`"${written.text}" is written inside it on the sketch, as a surveyor writes the field area, and it measures ${m2(areaM2)}: ${pct}% ${areaM2 < written.m2 ? "less" : "more"}.`);
    }
    // The field area written outside the plan's only lot (stage 318, ADR 0322): a lot drawn smaller than the land leaves the figure out.
    // Only one figure, written within the drawing (among the places of the points the plan's lines and lot use: a traverse station far
    // off never widens it), no larger than all the plan's lines cover, and only when the lot is smaller than it: a figure outside a lot
    // drawn larger is the neighbour's, or something else.
    const drawn = [...new Set([...doc.features.flatMap((f) => f.points), ...doc.lots.flatMap((l) => l.points)])].map((id) => byId.get(id)).filter((p): p is SurveyPoint => Boolean(p));
    if (!written && doc.lots.length === 1 && drawn.length >= 3) {
      const outside = new Map<string, number>();
      for (const file of files) {
        const place = photoPlaces(placed, all, file);
        if (!place) continue;
        const photoRing = pts.map(place);
        const at = drawn.map(place);
        const [x0, x1, y0, y1] = [Math.min(...at.map((p) => p.x)), Math.max(...at.map((p) => p.x)), Math.min(...at.map((p) => p.y)), Math.max(...at.map((p) => p.y))];
        for (const r of readings) {
          if (r.file !== file || !r.photo || r.kind === "point" || r.from || r.to) continue;
          const v = writtenArea(r.text, points);
          if (v === null || within(r.photo, photoRing) || r.photo.x < x0 || r.photo.x > x1 || r.photo.y < y0 || r.photo.y > y1) continue;
          outside.set(r.text.trim(), v);
        }
      }
      const covers = (Math.max(...drawn.map((p) => p.e)) - Math.min(...drawn.map((p) => p.e))) * (Math.max(...drawn.map((p) => p.n)) - Math.min(...drawn.map((p) => p.n)));
      const [only] = outside.size === 1 ? [...outside] : [];
      if (only && only[1] <= covers && areaM2 < only[1] * (1 - AREA_DIFFERS)) {
        const pct = Math.round(((only[1] - areaM2) / only[1]) * 100);
        doubts.push(`"${only[0]}" is written on the sketch where a surveyor writes the field area, outside the lot as drawn, and the lot measures ${m2(areaM2)}: ${pct}% less. It may leave out part of the land.`);
      }
    }

    // Corners whose numbers are written far from their points: said beside the doubts.
    const corners = new Set(pts.map((p) => p.pointId));
    const off = misplacedNumbers(placed, all).filter((m) => m.off > PLACEMENT.outOfPlace && corners.has(m.label.trim()) && !m.alsoAtOwn);
    if (off.length > 0) notes.push(`${off.length === 1 ? "Its corner" : "Its corners"} ${[...new Set(off.map((m) => m.label.trim()))].join(", ")} ${off.length === 1 ? "is" : "are"} written on the sketch far from where ${off.length === 1 ? "that point" : "those points"} would be, going by where the other numbers are written: ${off.length === 1 ? "it" : "they"} may be misread.`);

    out.push({ lotId: lot.id, name, areaM2, doubts, notes, written });
  }
  return out;
}

/** Two figures written as one coordinate pair agree with a surveyed point within this, metres: a surveyor copies them by hand. */
export const COORDINATES_AGREE_M = 0.005;

/**
 * Surveyed points whose coordinates are written on the sketch (a surveyor writes a station's or backsight's beside it, one figure over
 * the other): proof the sketch and the survey files are one job. A pair matching no point says nothing: it may be another station's.
 */
export function coordinatesOnSketch(doc: SurveyDocument, points: readonly SurveyPoint[]): { id: string; pointId: string; written: [string, string]; offM: number }[] {
  const readings = doc.sketch ? correctedReadings(doc.sketch.readings, doc.sketch.corrections ?? []) : [];
  const figures = readings.filter((r) => r.photo && r.kind !== "point" && /^\d{3,7}\.\d{2,4}$/.test(r.text.trim()));
  const out: { id: string; pointId: string; written: [string, string]; offM: number }[] = [];
  for (const a of figures)
    for (const b of figures) {
      if (a === b || a.file !== b.file || Math.hypot(a.photo!.x - b.photo!.x, a.photo!.y - b.photo!.y) > 60) continue;
      const [x, y] = [Number(a.text), Number(b.text)];
      for (const p of points) {
        // A station set up on round figures (1000.000, 5000.000) is every job's: its coordinates prove nothing.
        if (Number.isInteger(p.n) && Number.isInteger(p.e)) continue;
        const off = Math.max(Math.abs(p.n - x), Math.abs(p.e - y));
        if (off > COORDINATES_AGREE_M || out.some((o) => o.pointId === p.pointId || (o.written[0] === b.text.trim() && o.written[1] === a.text.trim()) || (o.written[0] === a.text.trim() && o.written[1] === b.text.trim()))) continue;
        out.push({ id: p.id, pointId: p.pointId, written: [a.text.trim(), b.text.trim()], offM: off });
      }
    }
  return out;
}

/** The audit's findings: a must-fix for each doubted lot, and notes where the sketch's own figures agree with the survey. */
export function auditFindings(doc: SurveyDocument, points: readonly SurveyPoint[]): Finding[] {
  const agree = coordinatesOnSketch(doc, points).map(
    (c): Finding => ({
      code: "SKETCH_COORDINATES_AGREE",
      severity: "information",
      message: `The sketch writes ${c.pointId}'s coordinates as ${c.written[0]} and ${c.written[1]}, and the survey files have them within ${Math.max(1, Math.round(c.offM * 1000))} mm: a sign the sketch was drawn for this survey.`,
      target: { kind: "point", id: c.id },
      action: "Nothing to do.",
      blocks: [],
    }),
  );
  return [...agree, ...auditLots(doc, points).flatMap((a): Finding[] => {
    if (a.doubts.length > 0)
      return [
        {
          code: "LOT_DOUBTED",
          severity: "error",
          message: `Farbaek's own check doubts ${a.name.toLowerCase() === "the lot" ? "the lot" : a.name} as drawn (${m2(a.areaM2)}): look at it before anything else.`,
          target: { kind: "lot", id: a.lotId },
          detail: [...a.doubts, ...a.notes].join(" "),
          action: "Compare the lot with the sketch, then correct it on the Lots step. If it's right after all, confirm the lot on its card.",
          blocks: ["export", "approval"],
        },
      ];
    if (a.written?.agrees)
      return [{ code: "LOT_AREA_AGREES", severity: "information", message: `${a.name}'s ${m2(a.areaM2)} agrees with "${a.written.text}" written inside it on the sketch.`, target: { kind: "lot", id: a.lotId }, action: "Nothing to do.", blocks: [] }];
    return [];
  })];
}
