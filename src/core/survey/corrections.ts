/**
 * Corrections to surveyed points (stage 345, ADR 0347). A surveyed point's own record never changes: it keeps the values its file
 * gave it. A correction (a mistyped coordinate, a wrong target height, a wrong code) is kept beside it, with the values it had just
 * before, why, who and when, and the point has the latest correction's values from then on. "Back to the field values" is a
 * correction too, so nothing is ever taken out of the record.
 *
 * Everything downstream (the plan, the checks, the exports and the approval's hash) reads the points as they are now, through
 * `withCorrections`, in one place. The field values are the first correction's "was": the database sets it from the point's own row.
 */
import { withConstructed } from "./construct";
import { lotName, type SurveyDocument } from "./document";
import { computeLots } from "./lots";
import type { SurveyPoint } from "./parcel";
import type { Finding } from "./qc";

export interface PointValues {
  e: number;
  n: number;
  z: number | null;
  code: string | null;
}

export interface PointCorrection extends PointValues {
  id: string;
  /** The surveyed point's id (its row), as `SurveyPoint.id`. */
  point: string;
  /** Its values just before this correction: the field values, or the previous correction's. */
  was: PointValues;
  /** Back to the field values, as imported. */
  restores: boolean;
  reason: string;
  /** Who made it (a user id), or null once they've left. */
  by: string | null;
  /** When (ISO). */
  at: string;
}

/** The database keeps at most this many corrections in a project. */
export const CORRECTIONS_MAX = 500;
export const REASON_MIN = 3;
export const REASON_MAX = 300;
/** The same limits as a surveyed point's own values (v93). */
export const COORD_LIMIT = 100_000_000;
export const HEIGHT_LIMIT = 100_000;
export const CODE_MAX = 64;

/** Each point's corrections, oldest first. Corrections at one time keep the order they were given in (the reader's). */
export function correctionsByPoint(corrections: readonly PointCorrection[]): Map<string, PointCorrection[]> {
  const out = new Map<string, PointCorrection[]>();
  const ordered = corrections.map((c, i) => ({ c, i })).sort((a, b) => (a.c.at < b.c.at ? -1 : a.c.at > b.c.at ? 1 : a.i - b.i));
  for (const { c } of ordered) out.set(c.point, [...(out.get(c.point) ?? []), c]);
  return out;
}

/** The points as they are now: each corrected one with its latest correction's values, the rest the same objects as given. */
export function withCorrections(points: readonly SurveyPoint[], corrections: readonly PointCorrection[]): SurveyPoint[] {
  if (corrections.length === 0) return [...points];
  const by = correctionsByPoint(corrections);
  return points.map((p) => {
    const last = by.get(p.id)?.at(-1);
    return last ? { ...p, e: last.e, n: last.n, z: last.z, code: last.code } : p;
  });
}

/** A point's field values, as its file gave them: its first correction's "was", or the values it has when it has none. */
export function fieldValueOf(point: PointValues, mine: readonly PointCorrection[]): PointValues {
  const first = mine[0];
  return first ? { ...first.was } : { e: point.e, n: point.n, z: point.z, code: point.code };
}

export const sameValues = (a: PointValues, b: PointValues) => a.e === b.e && a.n === b.n && a.z === b.z && (a.code ?? null) === (b.code ?? null);

/** Whether a point's values now differ from its field values. */
export function isCorrected(point: PointValues, mine: readonly PointCorrection[]): boolean {
  return mine.length > 0 && !sameValues(point, fieldValueOf(point, mine));
}

/** How far a point moves from one set of values to another: east and north (m), in all, and its height. */
export function moveOf(from: PointValues, to: PointValues): { dE: number; dN: number; distanceM: number; dZ: number | null } {
  const dE = to.e - from.e;
  const dN = to.n - from.n;
  return { dE, dN, distanceM: Math.hypot(dE, dN), dZ: from.z !== null && to.z !== null ? to.z - from.z : null };
}

/** Metres to the millimetre, as a surveyor reads them. */
export const metres = (v: number) => (Math.abs(v) < 0.0005 ? "0.000" : v.toFixed(3));
const signed = (v: number) => (Math.abs(v) < 0.0005 ? "0.000" : `${v > 0 ? "+" : "-"}${Math.abs(v).toFixed(3)}`);
const heightText = (z: number | null) => (z === null ? "none" : z.toFixed(3));
const codeText = (c: string | null) => (c === null || c === "" ? "none" : c);

/** What changes between two sets of a point's values, in words, or [] when nothing does. */
export function changeParts(from: PointValues, to: PointValues): string[] {
  const parts: string[] = [];
  if (from.e !== to.e || from.n !== to.n) {
    const m = moveOf(from, to);
    parts.push(`moved ${metres(m.distanceM)} m (${signed(m.dE)} m east, ${signed(m.dN)} m north)`);
  }
  if (from.z !== to.z) parts.push(`height ${heightText(from.z)} to ${heightText(to.z)}`);
  if ((from.code ?? null) !== (to.code ?? null)) parts.push(`code ${codeText(from.code)} to ${codeText(to.code)}`);
  return parts;
}

const listed = (parts: readonly string[]) => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

/** One correction in a sentence, for the point's history and the report. `who` is already a name or "you". */
export function correctionWords(c: PointCorrection, who: string): string {
  const when = c.at.slice(0, 10);
  if (c.restores) return `Put back to its field values by ${who} on ${when}: ${listed(changeParts(c.was, c))}. Reason: ${c.reason}`;
  return `Corrected by ${who} on ${when}: ${listed(changeParts(c.was, c))}. Reason: ${c.reason}`;
}

/** A point's values in one line: E, N, height and code. */
export const valuesText = (v: PointValues) => `E ${v.e.toFixed(3)}, N ${v.n.toFixed(3)}, height ${heightText(v.z)}, code ${codeText(v.code)}`;

/**
 * A check's finding for each point whose values now differ from its field values: it's information (the surveyor made it, and the
 * approval covers the values it uses now), said on the Check step and in the report so a corrected point is never a surprise.
 */
export function correctionFindings(points: readonly SurveyPoint[], corrections: readonly PointCorrection[]): Finding[] {
  if (corrections.length === 0) return [];
  const by = correctionsByPoint(corrections);
  const out: Finding[] = [];
  for (const p of points) {
    const mine = by.get(p.id);
    if (!mine || !isCorrected(p, mine)) continue;
    const field = fieldValueOf(p, mine);
    const last = mine.at(-1)!;
    out.push({
      code: "POINT_CORRECTED",
      severity: "information",
      message: `Point ${p.pointId} was corrected by hand: ${listed(changeParts(field, p))} from its field values.`,
      target: { kind: "point", id: p.id },
      detail: `Field values ${valuesText(field)}. Now ${valuesText(p)}. Reason given: ${last.reason}`,
      action: "Nothing to do if it's right. The field values are kept, and the point's card on the Points tab puts them back in one press.",
      blocks: [],
    });
  }
  return out;
}

/** The report's lines for the corrections, newest first: each point's number, what changed and the reason. */
export function correctionReportLines(points: readonly SurveyPoint[], corrections: readonly PointCorrection[], nameOf: (userId: string | null) => string): { line: string; values: string }[] {
  const byId = new Map(points.map((p) => [p.id, p]));
  return [...correctionsByPoint(corrections).values()]
    .flat()
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .map((c) => {
      const number = byId.get(c.point)?.pointId ?? "a point no longer in the project";
      return { line: `Point ${number}. ${correctionWords(c, nameOf(c.by))}`, values: `From ${valuesText(c.was)}. To ${valuesText(c)}.` };
    });
}

export interface LotChange {
  lot: string;
  /** Its area now and with the point's new values, m², or null when it doesn't close. */
  beforeM2: number | null;
  afterM2: number | null;
}

/** Areas closer than this are the same, m². */
const SAME_AREA_M2 = 0.00005;

/**
 * What new values for a point do to the plan's lots: every lot it's a corner of, and any other whose area changes (a worked-out
 * corner can hang on it), with the areas before and after, by the same tested code as the plan.
 */
export function lotsAfter(doc: SurveyDocument, points: readonly SurveyPoint[], pointId: string, next: PointValues): LotChange[] {
  if (doc.lots.length === 0) return [];
  const moved = points.map((p) => (p.id === pointId ? { ...p, e: next.e, n: next.n, z: next.z, code: next.code } : p));
  const before = computeLots(withConstructed(points, doc), doc.lots).lots;
  const after = computeLots(withConstructed(moved, doc), doc.lots).lots;
  const out: LotChange[] = [];
  doc.lots.forEach((l, i) => {
    const b = before[i]?.parcel?.areaM2 ?? null;
    const a = after[i]?.parcel?.areaM2 ?? null;
    const changed = (b === null) !== (a === null) || (b !== null && a !== null && Math.abs(a - b) > SAME_AREA_M2);
    if (l.points.includes(pointId) || changed) out.push({ lot: lotName(l) || "without a label", beforeM2: b, afterM2: a });
  });
  return out;
}

const squareMetres = (m2: number) => m2.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** One lot's change in a sentence. */
export function lotChangeWords(c: LotChange): string {
  if (c.beforeM2 === null && c.afterM2 === null) return `Lot ${c.lot} doesn't close, before or after.`;
  if (c.afterM2 === null) return `Lot ${c.lot}: ${squareMetres(c.beforeM2!)} m² now, and it wouldn't close after.`;
  if (c.beforeM2 === null) return `Lot ${c.lot} doesn't close now, and would be ${squareMetres(c.afterM2)} m² after.`;
  const d = c.afterM2 - c.beforeM2;
  if (Math.abs(d) <= SAME_AREA_M2) return `Lot ${c.lot}: ${squareMetres(c.beforeM2)} m², the same after.`;
  return `Lot ${c.lot}: ${squareMetres(c.beforeM2)} m² now, ${squareMetres(c.afterM2)} m² after (${squareMetres(Math.abs(d))} m² ${d > 0 ? "more" : "less"}).`;
}

export type CorrectionCheck ={ ok: true; values: PointValues } | { ok: false; message: string };

/** A correction form's easting, northing, height and code read as values, as the database will check them, or what's wrong. */
export function readValues(input: { e: string; n: string; z: string; code: string }): CorrectionCheck {
  // A comma is never read: "12,5" might be twelve and a half or a hundred and twenty-five, so it's asked for again.
  const num = (s: string) => {
    const t = s.trim();
    return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : Number.NaN;
  };
  const e = num(input.e);
  const n = num(input.n);
  if (!Number.isFinite(e) || !Number.isFinite(n)) return { ok: false, message: "Give the easting and northing as numbers in metres, with a full stop for the decimals and no commas." };
  if (Math.abs(e) >= COORD_LIMIT || Math.abs(n) >= COORD_LIMIT) return { ok: false, message: "That easting or northing is too large for a coordinate." };
  const zt = input.z.trim();
  const z = zt === "" ? null : num(zt);
  if (z !== null && (!Number.isFinite(z) || Math.abs(z) >= HEIGHT_LIMIT)) return { ok: false, message: "Give the height as a number in metres, or leave it empty for none." };
  const code = input.code.trim() === "" ? null : input.code.trim();
  if (code !== null && (code.length > CODE_MAX || hasControl(code))) return { ok: false, message: `A code is at most ${CODE_MAX} characters, on one line.` };
  return { ok: true, values: { e, n, z, code } };
}

/** The values a correction form holds, with its reason, checked as the database will check them; the server checks them again. */
export function checkCorrection(input: { e: string; n: string; z: string; code: string; reason: string }, now: PointValues): CorrectionCheck {
  const read = readValues(input);
  if (!read.ok) return read;
  const why = reasonProblem(input.reason);
  if (why) return { ok: false, message: why };
  if (sameValues(read.values, now)) return { ok: false, message: "These are the values it has now: change one to correct it." };
  return read;
}

/** What's wrong with a correction's reason, or null: a few words on one line, kept with the correction. */
export function reasonProblem(reason: string): string | null {
  const t = reason.trim();
  if (t.length < REASON_MIN) return "Say why, in a few words: it's kept with the correction.";
  if (t.length > REASON_MAX || hasControl(reason)) return `A reason is at most ${REASON_MAX} characters, on one line.`;
  return null;
}

export const hasControl = (s: string) => {
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 32 || (c >= 127 && c < 160)) return true;
  }
  return false;
};
