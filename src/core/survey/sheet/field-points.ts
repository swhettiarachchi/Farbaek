/**
 * The field points drawn over the composed plan (stage 344, ADR 0346): every surveyed point as a small X, CAD fashion, with its number (and
 * its code and height when asked) beside it, upright and in the sheet's muted ink, so a surveyor can check every shot against the linework.
 *
 * Drawn once, after the plan is composed, into each front page's drawing area and before its title block and panels, which paint over
 * them. The plan's own items, labels, scale, paper and checks are worked out without them, so they are the same whether the field points
 * are shown or hidden: hiding them never moves or changes anything else. Labels keep clear of everything on the page and of each other,
 * by a placer of their own; a label that finds no free place is drawn at its first place inside the drawing, as CAD draws them; one with
 * no place inside is left off. A point whose number the plan already prints gets no second number.
 */
import { codeOf } from "../codes";
import type { SurveyDocument } from "../document";
import { FIELD_LABELS_MAX, FIELD_MARKS_MAX, naturalCompare } from "../field-points";
import type { SurveyPoint } from "../parcel";
import { dress } from "../lettering/dress";
import { textQuad } from "./draw";
import { Placer, type Quad } from "./labels";
import { toPage, type SceneItem, type ScenePath, type SceneText, type SheetPage } from "./scene";
import type { ComposedSheet } from "./compose";

/** Half an X's arm on paper, mm: the X is 1.2 mm across, just past a corner's 0.55 mm circle. */
export const FIELD_X_MM = 0.6;

/** An X at a place on the page, as one path through its centre (index 2). */
export const fieldCross = (x: number, y: number, s = FIELD_X_MM): [number, number][] => [
  [x - s, y - s],
  [x + s, y + s],
  [x, y],
  [x - s, y + s],
  [x + s, y - s],
];

/** Where an X is centred. */
export const crossCentre = (item: ScenePath): [number, number] => item.points[2]!;

/**
 * Which front page a surveyed point is on, and where (stage 344): where its X is drawn, else the page whose drawing its coordinates fall
 * in. Never merely a page's paper: each sheet of several maps the whole ground, so a point drawn on sheet 3 also falls in sheet 1's margin.
 */
export function placeOnSheets(fronts: readonly SheetPage[], p: Pick<SurveyPoint, "id" | "e" | "n">): { sheet: number; x: number; y: number } | null {
  for (let k = 0; k < fronts.length; k++) {
    const x = fronts[k]!.items.find((it): it is ScenePath => it.kind === "path" && it.layer === "FIELD_POINTS" && it.entity === `pt:${p.id}`);
    if (x) {
      const [cx, cy] = crossCentre(x);
      return { sheet: k, x: cx, y: cy };
    }
  }
  for (let k = 0; k < fronts.length; k++) {
    const d = fronts[k]!.drawing;
    if (!d) continue;
    const [x, y] = toPage(d.viewport, p.e, p.n);
    const [x0, y0, x1, y1] = d.area;
    if (x >= x0 && y >= y0 && x <= x1 && y <= y1) return { sheet: k, x, y };
  }
  return null;
}

/** The shape something on the page covers, for keeping labels clear of it. */
function shapeOf(item: SceneItem): Quad {
  if (item.kind === "text") return textQuad(item);
  if (item.kind === "circle") return [[item.cx - item.r, item.cy - item.r], [item.cx + item.r, item.cy - item.r], [item.cx + item.r, item.cy + item.r], [item.cx - item.r, item.cy + item.r]];
  return item.points;
}

/** What's written beside a point, line by line, as the setting asks; nothing beyond its number is invented. */
function labelLines(p: SurveyPoint, label: NonNullable<SurveyDocument["fieldPoints"]>["label"], codeShown: boolean): string[] {
  if (label === "none") return [];
  const out = [p.pointId];
  if (label === "number-height-code" && p.z !== null) out.push(p.z.toFixed(2));
  const code = codeOf(p.code);
  if ((label === "number-code" || label === "number-height-code") && code && !codeShown) out.push(code);
  return out;
}

/**
 * The composed sheet with the field points drawn over it, and what was drawn: how many marked, how many labelled, and the points that fell
 * outside every drawing area. Unchanged when the field points aren't shown. `onPlan` are the points the plan uses, for "only those not on it".
 */
export function withFieldPoints(sheet: ComposedSheet, doc: SurveyDocument, points: readonly SurveyPoint[], onPlan: ReadonlySet<string>): { sheet: ComposedSheet; drawn: number; labelled: number; outside: string[]; tooMany: boolean; labelsLeftOff: boolean } {
  const fp = doc.fieldPoints;
  if (!fp?.shown) return { sheet, drawn: 0, labelled: 0, outside: [], tooMany: false, labelsLeftOff: false };
  const hidden = new Set(fp.hidden);
  const wanted = points.filter((p) => !hidden.has(p.id) && !(fp.only === "unused" && onPlan.has(p.id)));
  if (wanted.length > FIELD_MARKS_MAX) return { sheet, drawn: 0, labelled: 0, outside: [], tooMany: true, labelsLeftOff: false };
  // Labels for the points not on the plan first: those are the ones to find.
  const order = [...wanted].sort((a, b) => Number(onPlan.has(a.id)) - Number(onPlan.has(b.id)) || naturalCompare(a.pointId, b.pointId));
  const seen = new Set<string>();
  let drawn = 0;
  const labelledIds = new Set<string>();
  let labelsLeftOff = false;
  const pages = sheet.pages.map((page): SheetPage => {
    const d = page.drawing;
    if (page.role !== "front" || !d) return page;
    const [x0, y0, x1, y1] = d.area;
    const inside = (x: number, y: number, pad: number) => x >= x0 + pad && x <= x1 - pad && y >= y0 + pad && y <= y1 - pad;
    // Everything already on the page, and the numbers and codes it already writes. A line is kept clear of stroke by stroke: as one shape,
    // the frame round the drawing (or any long line) would cover the whole drawing, and no label would find a free place (review of stage 344).
    const placer = new Placer(null, d.area);
    for (const item of page.items) {
      if (item.kind !== "path") {
        placer.add(shapeOf(item));
        continue;
      }
      const pts = item.closed ? [...item.points, item.points[0]!] : item.points;
      for (let k = 1; k < pts.length; k++) placer.segment(pts[k - 1]!, pts[k]!);
    }
    const numbered = new Set(page.items.flatMap((i) => (i.kind === "text" && i.layer === "POINT_NUMBERS" && i.entity?.startsWith("pt:") ? [i.entity.slice(3)] : [])));
    const coded = new Set(page.items.flatMap((i) => (i.kind === "text" && i.entity?.startsWith("mark:") ? [i.entity.slice(5)] : [])));
    const field: SceneItem[] = [];
    const at = new Map<string, [number, number]>();
    for (const p of order) {
      const [x, y] = toPage(d.viewport, p.e, p.n);
      if (!inside(x, y, FIELD_X_MM)) continue;
      at.set(p.id, [x, y]);
      field.push({ kind: "path", points: fieldCross(x, y), closed: false, width: d.thin, color: "muted", layer: "FIELD_POINTS", entity: `pt:${p.id}` });
      placer.add([[x - FIELD_X_MM, y - FIELD_X_MM], [x + FIELD_X_MM, y - FIELD_X_MM], [x + FIELD_X_MM, y + FIELD_X_MM], [x - FIELD_X_MM, y + FIELD_X_MM]]);
      if (!seen.has(p.id)) {
        seen.add(p.id);
        drawn++;
      }
    }
    const labels = fp.label !== "none" && at.size <= FIELD_LABELS_MAX;
    if (fp.label !== "none" && at.size > FIELD_LABELS_MAX) labelsLeftOff = true;
    for (const p of labels ? order : []) {
      const where = at.get(p.id);
      if (!where || numbered.has(p.id)) continue;
      const lines = labelLines(p, fp.label, coded.has(p.id));
      if (lines.length === 0) continue;
      const [x, y] = where;
      const worn = dress(doc.lettering, "points", `fp:${p.id}`);
      if (worn.hidden) continue;
      const size = d.small * worn.k;
      const gap = FIELD_X_MM + 0.25;
      const h = size * 1.15 * lines.length;
      // CAD's places for a point's label: up and right first, then the other corners, then beside, above and below.
      const tries: { x: number; y: number; anchor: SceneText["anchor"] }[] = [
        { x: x + gap, y: y - gap - h + size, anchor: "start" },
        { x: x + gap, y: y + gap + size * 0.8, anchor: "start" },
        { x: x - gap, y: y - gap - h + size, anchor: "end" },
        { x: x - gap, y: y + gap + size * 0.8, anchor: "end" },
        { x: x + gap + 0.2, y: y + size * 0.35 - (h - size * 1.15) / 2, anchor: "start" },
        { x: x - gap - 0.2, y: y + size * 0.35 - (h - size * 1.15) / 2, anchor: "end" },
        { x, y: y - gap - h + size * 0.9, anchor: "middle" },
        { x, y: y + gap + size, anchor: "middle" },
      ];
      const texts = (t: (typeof tries)[number]): SceneText[] =>
        lines.map((text, k) => ({ kind: "text", x: t.x, y: t.y + k * size * 1.15, text, size, weight: "regular", anchor: t.anchor, font: "sans", rotate: 0, color: "muted", layer: "FIELD_LABELS", entity: `fp:${p.id}`, role: "points", ...worn.put }));
      const fits = (ts: SceneText[]) => ts.every((t) => textQuad(t).every(([qx, qy]) => inside(qx, qy, 0)));
      const options = tries.map(texts).filter(fits);
      if (options.length === 0) continue;
      const chosen = options.find((ts) => ts.every((t) => placer.free(textQuad(t)))) ?? options[0]!;
      for (const t of chosen) {
        field.push(t);
        placer.add(textQuad(t));
      }
      labelledIds.add(p.id);
    }
    if (field.length === 0) return page;
    return { ...page, items: [...page.items.slice(0, d.end), ...field, ...page.items.slice(d.end)] };
  });
  const outside = wanted.filter((p) => !seen.has(p.id)).map((p) => p.id);
  return { sheet: { ...sheet, pages }, drawn, labelled: labelledIds.size, outside, tooMany: false, labelsLeftOff };
}
