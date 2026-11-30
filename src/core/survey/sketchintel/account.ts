/**
 * Everything read on the sketch, accounted for (stage 315, ADR 0319): each number, measurement, word and note the reads found, and what it
 * became on the plan or what it was checked against, so nothing written on the sketch is dropped without the surveyor seeing it. What
 * nothing used is listed by what it says. Worked out from the plan as it is now, by tested rules: it changes nothing.
 */
import { sketchDatesOf } from "../autosurvey/plan-details";
import { checkSketch } from "../autosurvey/sketch";
import type { CrsRecord } from "../crs";
import { drawnPointIds, type SurveyDocument } from "../document";
import { pointSegmentDistance } from "../geometry";
import { sinhalaEntry } from "../sinhala-codes";
import type { SurveyPoint } from "../parcel";
import type { Finding } from "../qc";
import { auditLots, coordinatesOnSketch } from "./audit";
import { correctedReadings, numberKey } from "./corrected";
import { MARK_BESIDE } from "./interpret";
import { placedNumbers } from "./findings";
import { photoPlaces } from "./placement";

/** A word written within this of a plan line's path on the photo, by the fit, is that line's word (photo units). */
const ALONG = 60;
/** How far past a line's end, where it's drawn on, its word is still along it (photo units). */
const RUN_ON = 200;
/** The most things not used that the card names. */
const NAMED = 12;

export interface Accounted {
  id: string;
  text: string;
  kind: string;
  file: string;
  /** What it became or was checked against, in a few words; null when nothing on the plan uses it. */
  as: string | null;
}

/** What each reading on the sketch became. */
export function accountForSketch(doc: SurveyDocument, points: readonly SurveyPoint[], crs: CrsRecord | null): Accounted[] {
  const sketch = doc.sketch;
  if (!sketch) return [];
  const readings = correctedReadings(sketch.readings, sketch.corrections ?? []);
  const byNumber = new Map(points.map((p) => [p.pointId, p] as const));
  const byId = new Map(points.map((p) => [p.id, p] as const));
  const onPlan = new Set([...drawnPointIds(doc)].map((id) => byId.get(id)?.pointId).filter((x): x is string => Boolean(x)));
  const checks = crs ? checkSketch(sketch, points, crs) : [];
  // Each date written, and whether it's the one the plan takes as its survey date.
  const dates = new Map(sketchDatesOf(doc).flatMap((d) => d.written.split(" or ").map((x) => [x.trim(), d.iso === doc.sheet.surveyDate] as const)));
  const coordinates = coordinatesOnSketch(doc, points);
  const areas = new Map(auditLots(doc, points).flatMap((a) => (a.written ? [[a.written.text, a] as const] : [])));
  const words = (s: string) => s.trim().normalize("NFC").toLowerCase();
  /** A code as the plan writes it: a Survey Department's Sinhala code (කවැ) is the plan's code of its meaning (WF), stage 329. */
  const asCode = (s: string) => sinhalaEntry(s, doc.codes)?.entry?.code ?? s;
  const named = new Set([...doc.roads.map((r) => words(r.name)), ...doc.adjoining.map((a) => words(a.text)), ...Object.values(doc.sheet.boundaries).map(words)].filter(Boolean));
  // Each plan line's path on each photo, by the fit.
  const placed = placedNumbers(readings);
  const fits = new Map<string, ReturnType<typeof photoPlaces>>();
  const placeOn = (file: string) => {
    if (!fits.has(file)) fits.set(file, photoPlaces(placed, points, file));
    return fits.get(file) ?? null;
  };
  const lineAt = (file: string, at: { x: number; y: number }, word: string) => {
    const place = placeOn(file);
    if (!place) return null;
    let best: { d: number; name: string } | null = null;
    for (const f of doc.features) {
      if (words(f.code) !== words(asCode(word))) continue;
      const fp = f.points.map((id) => byId.get(id)).filter((p): p is SurveyPoint => Boolean(p));
      if (fp.length < 2) continue;
      const path = fp.map(place);
      // A line drawn on past its end carries its word there too.
      const carry = (to: { x: number; y: number }, from: { x: number; y: number }) => {
        const d = Math.hypot(to.x - from.x, to.y - from.y) || 1;
        return { x: to.x + ((to.x - from.x) / d) * RUN_ON, y: to.y + ((to.y - from.y) / d) * RUN_ON };
      };
      if (f.runsOn === "start" || f.runsOn === "both") path.unshift(carry(path[0]!, path[1]!));
      if (f.runsOn === "end" || f.runsOn === "both") path.push(carry(path.at(-1)!, path.at(-2)!));
      for (let k = 0; k + 1 < path.length; k++) {
        const d = pointSegmentDistance({ e: at.x, n: at.y }, { e: path[k]!.x, n: path[k]!.y }, { e: path[k + 1]!.x, n: path[k + 1]!.y });
        if (d <= ALONG && (!best || d < best.d)) best = { d, name: fp.map((p) => p.pointId).join("-") };
      }
    }
    return best?.name ?? null;
  };
  const first = readings.map((r, i): Accounted => {
    const base = { id: r.id, text: r.text.trim(), kind: r.kind, file: r.file };
    const text = r.text.trim();
    // A surveyed point the plan doesn't draw is named with what nothing uses: a mark the plan may have left out.
    if (r.kind === "point") return { ...base, as: byNumber.has(text) && onPlan.has(text) ? `point ${text} on the plan` : null };
    const status = checks[i]?.status;
    const measured = (r.kind === "distance" || r.kind === "bearing" || r.kind === "dimension") && r.from && r.to;
    if (measured && (status === "agrees" || status === "close" || status === "differs")) return { ...base, as: `the ${r.kind} from ${r.from} to ${r.to}, checked against the coordinates (${status === "differs" ? "it differs" : status === "close" ? "within the usual difference" : "it agrees"})` };
    if (measured && !crs && byNumber.has(r.from) && byNumber.has(r.to)) return { ...base, as: `the ${r.kind} from ${r.from} to ${r.to}, compared once the coordinate system is confirmed` };
    if (dates.has(text)) return { ...base, as: dates.get(text) ? "the survey date" : "a date written on the sketch, not the survey date" };
    const coord = coordinates.find((c) => c.written.includes(text));
    if (coord) return { ...base, as: `point ${coord.pointId}'s coordinates, which the survey has` };
    const area = areas.get(text);
    if (area) return { ...base, as: `the field area, against ${area.name.toLowerCase()}'s ${area.areaM2.toFixed(2)} m²` };
    if (named.has(words(text))) return { ...base, as: r.kind === "road" ? "the road's name on the plan" : "a name on the plan" };
    if (r.photo && (r.kind === "feature" || r.kind === "note")) {
      const line = lineAt(r.file, r.photo, text);
      if (line) return { ...base, as: `the word along ${line}` };
    }
    // A code written at a point the plan marks with it (EP at 3).
    if (r.near && (doc.symbols ?? []).some((s) => words(s.code) === words(asCode(text)) && byId.get(s.point)?.pointId === r.near)) return { ...base, as: `the ${asCode(text)} at point ${r.near}` };
    // A mark's code written beside a number the plan marks with it (stage 325): "EP", or "EP3", beside 3.
    // A Sinhala mark (වික) counts as the plan's code of its meaning, with no number of its own (stage 329).
    const sinhala = asCode(text) !== text ? asCode(text) : null;
    const mark = sinhala ? ([text, sinhala, undefined] as const) : /^([A-Za-z]{1,4})\s*(\d+[A-Za-z]?)?$/.exec(text);
    if (mark && r.photo) {
      const nearest = readings
        .filter((p) => p.kind === "point" && p.photo && p.file === r.file)
        .map((p) => ({ label: p.text.trim(), d: Math.hypot(p.photo!.x - r.photo!.x, p.photo!.y - r.photo!.y) }))
        .sort((a, b) => a.d - b.d || a.label.localeCompare(b.label))[0];
      const at = nearest && nearest.d <= MARK_BESIDE && (!mark[2] || numberKey(mark[2]) === numberKey(nearest.label)) ? nearest.label : null;
      if (at && (doc.symbols ?? []).some((s) => words(s.code) === words(mark[1]!) && numberKey(byId.get(s.point)?.pointId ?? "") === numberKey(at))) return { ...base, as: `the ${mark[1]} at point ${at}` };
    }
    return { ...base, as: null };
  });
  // One writing read two ways: the reading the plan doesn't take is accounted for by the one it does, written at the same place.
  return first.map((a, i) => {
    if (a.as !== null) return a;
    const r = readings[i]!;
    const m = /^read once as (.+) and once as (.+)$/.exec(r.doubt ?? "");
    if (!m || !r.photo) return a;
    const twin = first.find((b, j) => b.as !== null && words(b.text) === words(m[2]!) && readings[j]!.photo && Math.hypot(readings[j]!.photo!.x - r.photo!.x, readings[j]!.photo!.y - r.photo!.y) <= 30);
    return twin ? { ...a, as: `read two ways at one place: the plan takes "${twin.text}", ${twin.as}` } : a;
  });
}

/** The account as a note on the plan: how much is used or checked, and what isn't, named. */
export function accountFinding(doc: SurveyDocument, points: readonly SurveyPoint[], crs: CrsRecord | null): Finding[] {
  const all = accountForSketch(doc, points, crs);
  if (all.length === 0) return [];
  const unused = all.filter((a) => a.as === null);
  const unreadable = doc.sketch?.unreadable.length ?? 0;
  const listed = unused.slice(0, NAMED).map((a) => `"${a.text}"`);
  return [
    {
      code: "SKETCH_ACCOUNTED",
      severity: "information",
      message: `Everything read on the sketch, accounted for: ${all.length - unused.length} of ${all.length} things written on it are on the plan or checked against the survey.`,
      target: { kind: "project" },
      detail: [
        unused.length > 0 ? `Not used: ${listed.join(", ")}${unused.length > NAMED ? ` and ${unused.length - NAMED} more` : ""}.` : "",
        unreadable > 0 ? `${unreadable} more ${unreadable === 1 ? "thing" : "things"} on the photos couldn't be read at all.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      action: unused.length > 0 ? "Look at what isn't used: if any of it belongs on the plan, add it on the Plan step." : "Nothing to do.",
      blocks: [],
    },
  ];
}
