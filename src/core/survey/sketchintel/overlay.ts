/**
 * The plan traced over the sketch (stage 339, ADR 0342). The surveyor checks a plan drawn from a sketch the way they'd check a junior's
 * tracing: by laying it over the sketch. Each point the plan uses is put on the photo where the fit of the numbers read clearly puts it
 * (ADR 0255, the same places the independent check looks at), and the plan's lines, lot, road edges, marks and clitches are drawn between
 * those places. Where the independent check doubted a line, or saw another number or nothing at a point's place, that's marked.
 *
 * Only a picture to compare with: nothing on the plan is placed by the photo, every position comes from the instrument, and no doubt is
 * settled here.
 */
import { withConstructed } from "../construct";
import { carriedOnPhoto } from "./carry";
import type { SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { correctedReadings, numberKey } from "./corrected";
import { placedNumbers } from "./findings";
import { photoPlaces } from "./placement";
import { checkPlaces } from "./places";
import { checkItems } from "./verify";
import { seenFrame } from "./frame";

type Place = [number, number];

/** A check's verdict on a point counts only when it looked this close to where it would be asked to look now, in the photo's pixels (stage 343). */
const LOOKED_HERE_PX = 40;

export interface OverlayPoint {
  label: string;
  at: Place;
  /** What a check saw at this place, as the findings doubt it: another number, or nothing drawn. */
  seen?: { what: "other_number" | "nothing"; written: string };
}

export interface OverlayLine {
  key: string;
  kind: "lot" | "line" | "outline" | "road";
  at: Place[];
  closed: boolean;
  label: string;
  /** The independent check doubted it: didn't find it drawn so, or couldn't tell. */
  doubted: boolean;
}

export interface OverlayMark {
  at: Place;
  /** A mark's code (CP, EP), or S for a clitch. */
  code: string;
}

export interface SketchOverlay {
  file: string;
  /** The photo's size in its pixels as it was read, when the read kept it: the drawing's frame. */
  size: { width: number; height: number } | null;
  points: OverlayPoint[];
  lines: OverlayLine[];
  marks: OverlayMark[];
}

/** The plan over one photo of the sketch, or null when too few numbers were read clearly on it to fit it. */
export function planOnSketch(doc: SurveyDocument, points: readonly SurveyPoint[], file: string): SketchOverlay | null {
  const sketch = doc.sketch;
  if (!sketch?.files.includes(file)) return null;
  const all = withConstructed(points, doc);
  const place = photoPlaces(placedNumbers(correctedReadings(sketch.readings, sketch.corrections ?? [])), all, file);
  if (!place) return null;
  const byId = new Map(all.map((p) => [p.id, p]));
  // The surveyed points, numbered as the sketch numbers them: a corner worked out from them has no number on the sketch.
  const surveyed = new Set(points.map((p) => p.id));
  // Where Farbaek settled a point on this photo by where it's drawn (a ? on a line, a mark with no number, a corner: ADR 0316, 0341):
  // the sketch's own place for it, nearer than the fit for a sketch that isn't drawn to scale.
  const settledAt = new Map<string, Place>();
  for (const v of sketch.settled ?? []) if (v.file === file && !settledAt.has(numberKey(v.to))) settledAt.set(numberKey(v.to), [Math.round(v.x), Math.round(v.y)]);
  const ownOrFit = (p: SurveyPoint): Place => {
    const own = surveyed.has(p.id) ? settledAt.get(numberKey(p.pointId)) : undefined;
    if (own) return own;
    const q = place(p);
    return [Math.round(q.x), Math.round(q.y)];
  };
  // A point a line was carried to (stage 342) has no number written at it, so the fit may put it well off the line: it's drawn where the
  // sketch's stroke carries on to (stage 343), as straight as the sketch draws it.
  const carried = carriedOnPhoto(doc, points, file, (p) => {
    const [x, y] = ownOrFit(p);
    return { x, y };
  });
  const at = (id: string): Place | null => {
    const p = byId.get(id);
    if (!p) return null;
    const own = surveyed.has(id) ? settledAt.get(numberKey(p.pointId)) : undefined;
    const c = carried.get(id);
    return own ?? (c ? [Math.round(c.x), Math.round(c.y)] : ownOrFit(p));
  };
  // A check's verdict on a point counts where the check would be asked to look at it now (`checkPlaces`), as the findings take it: a
  // verdict from elsewhere (a point placed again since, as one a line was carried to) says nothing about it. Compared with where the check
  // is asked, not where the point is drawn, so a point drawn at its settled place keeps the doubt the findings raise (review of stage 343).
  const asked = new Map(checkPlaces(doc, points, [file]).map((v) => [numberKey(v.point), [v.x, v.y] as const]));
  const lookedHere = (v: { point: string; x: number; y: number }) => {
    const q = asked.get(numberKey(v.point));
    return !q || Math.hypot(q[0] - v.x, q[1] - v.y) <= LOOKED_HERE_PX;
  };
  // Both checks' verdicts (ADR 0342), by item where its numbers haven't changed since, and by point as the findings take them: only another
  // number or nothing at a point's place, never where its own number shows on a photo, and none from a check whose places mostly missed
  // (review of stage 339: the picture said what the findings didn't).
  const checks = [sketch.check, sketch.crossCheck].flatMap((c) => (c ? [c] : []));
  const now = new Map(checkItems(doc, all).map((it) => [it.key, it.points.join(" ")]));
  const doubted = new Set(checks.flatMap((c) => c.items.filter((v) => v.verdict !== "drawn" && now.get(v.key) === v.points.join(" ")).map((v) => v.key)));
  const seenAt = new Map<string, { what: "other_number" | "nothing"; written: string }>();
  for (const c of checks) {
    const places = c.places ?? [];
    const shown = new Set(places.filter((v) => v.seen === "number").map((v) => numberKey(v.point)));
    const decisive = places.filter((v) => v.used !== false && (v.seen === "number" || v.seen === "other_number" || v.seen === "nothing"));
    const usable = new Set(decisive.map((v) => numberKey(v.point)));
    if (usable.size >= 3 && shown.size * 3 < usable.size) continue;
    for (const v of places)
      if (v.file === file && (v.seen === "other_number" || v.seen === "nothing") && !shown.has(numberKey(v.point)) && !seenAt.has(numberKey(v.point)) && lookedHere(v)) seenAt.set(numberKey(v.point), { what: v.seen, written: v.written });
  }

  const lines: OverlayLine[] = [];
  const add = (key: string, kind: OverlayLine["kind"], ids: readonly string[], closed: boolean, label: string) => {
    const pts = ids.map(at);
    if (pts.length < 2 || pts.some((q) => !q)) return;
    lines.push({ key, kind, at: pts as Place[], closed, label, doubted: doubted.has(key) });
  };
  for (const l of doc.lots) add(`lot:${l.id}`, "lot", l.points, true, "");
  for (const f of doc.features) add(`feature:${f.id}`, f.closed ? "outline" : "line", f.points, f.closed, f.code.trim());
  for (const r of doc.roads) {
    add(`road:${r.id}#a`, "road", r.edgeA, false, r.name.trim());
    add(`road:${r.id}#b`, "road", r.edgeB, false, r.name.trim());
  }

  const used = new Set([...doc.lots.flatMap((l) => l.points), ...doc.features.flatMap((f) => f.points), ...doc.roads.flatMap((r) => [...r.edgeA, ...r.edgeB]), ...(doc.symbols ?? []).map((s) => s.point)]);
  const overlayPoints: OverlayPoint[] = [];
  for (const id of used) {
    if (!surveyed.has(id)) continue;
    const p = byId.get(id);
    const q = at(id);
    if (!p || !q) continue;
    const v = seenAt.get(numberKey(p.pointId));
    overlayPoints.push({ label: p.pointId, at: q, ...(v ? { seen: v } : {}) });
  }

  const marks: OverlayMark[] = [];
  for (const s of doc.symbols ?? []) {
    const q = at(s.point);
    if (q) marks.push({ at: q, code: s.code });
  }
  for (const c of doc.clitches ?? []) {
    if (!("from" in c)) continue;
    const [a, b] = [at(c.from), at(c.to)];
    if (a && b) marks.push({ at: [Math.round(a[0] + (b[0] - a[0]) * c.at), Math.round(a[1] + (b[1] - a[1]) * c.at)], code: c.kind === "half" ? "S half" : "S" });
  }
  // In the frame the reader saw the photo in, as its places are (review of stage 340): a large photo is seen scaled down.
  const size = sketch.sizes?.find((s) => s.file === file);
  const seen = size ? seenFrame(size) : null;
  return { file, size: seen ? { width: seen.width, height: seen.height } : null, points: overlayPoints.sort((x, y) => x.label.localeCompare(y.label, "en", { numeric: true })), lines, marks };
}
