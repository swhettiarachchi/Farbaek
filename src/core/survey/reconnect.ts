/**
 * Using another surveyed point in a place the plan uses one (stage 344, ADR 0346): a lot's corner, a line's point, a road's edge or a mark
 * drawn at a point. The editor's drag of a corner onto another point did this (stage 195); its rules are here so the Points tab can do
 * the same from a typed number or a tap, tested once.
 *
 * Nothing moves a surveyed point: a point drawn in the wrong place is a wrong point in the plan, or a wrong shot. The plan is reconnected
 * to the right shot; a wrong shot is imported again under a new number, and the plan reconnected to it. The original stays with its file.
 */
import { refreshCorners } from "./construct";
import type { SurveyDocument } from "./document";
import { remapRuns } from "./lotcurves";
import type { SurveyPoint } from "./parcel";

/** A place the plan uses a surveyed point. */
export type ReconnectTarget =
  | { owner: "lot"; id: string; index: number }
  | { owner: "feature"; id: string; index: number }
  | { owner: "road"; id: string; edge: "A" | "B"; index: number }
  | { owner: "symbol"; id: string };

/** The points of the place's lot, line or road edge, and whether they run round; null for a mark, or when it's gone. */
function listOf(doc: SurveyDocument, t: ReconnectTarget): { list: string[]; closed: boolean } | null {
  if (t.owner === "lot") {
    const l = doc.lots.find((x) => x.id === t.id);
    return l ? { list: l.points, closed: true } : null;
  }
  if (t.owner === "feature") {
    const f = doc.features.find((x) => x.id === t.id);
    return f ? { list: f.points, closed: f.closed } : null;
  }
  if (t.owner === "road") {
    const r = doc.roads.find((x) => x.id === t.id);
    return r ? { list: t.edge === "A" ? r.edgeA : r.edgeB, closed: false } : null;
  }
  return null;
}

/** The point the place uses now, or null when it's gone. */
export function pointAt(doc: SurveyDocument, t: ReconnectTarget): string | null {
  if (t.owner === "symbol") return (doc.symbols ?? []).find((s) => s.id === t.id)?.point ?? null;
  const l = listOf(doc, t);
  return l?.list[t.index] ?? null;
}

/** Whether the layer the place is drawn on is locked: a lot's boundary, a line's own layer, the roads, or the marks. */
function layerLocked(doc: SurveyDocument, t: ReconnectTarget): boolean {
  const layer = t.owner === "lot" ? "BOUNDARY" : t.owner === "road" ? "ROADS" : t.owner === "symbol" ? "BOUNDARY_MARKS" : doc.features.find((f) => f.id === t.id)?.layer;
  return layer !== undefined && doc.layers[layer]?.locked === true;
}

/** What the place is called: "Corner", "Point" or "Mark". */
const what = (t: ReconnectTarget) => (t.owner === "lot" ? "Corner" : t.owner === "symbol" ? "Mark" : "Point");

/**
 * Why `to` can't be used there, in words, or null. No point at all, or the same point, changes nothing; a point already beside it on its lot,
 * line or edge would join a point to itself (looking past worked-out corners, which stand between two surveyed points).
 */
export function checkReconnect(doc: SurveyDocument, t: ReconnectTarget, to: string | null, name: (id: string) => string): string | null {
  const from = pointAt(doc, t);
  if (!from) return "That part of the plan isn't there any more.";
  // A locked layer is the surveyor's word that it stays as it is (review of stage 344): the editor's handles and fields respect it, so does this.
  if (layerLocked(doc, t)) return "Its layer is locked: unlock it on the Layers tab first.";
  if (!to) return `${what(t)} ${name(from)} wasn't changed: choose a surveyed point.`;
  if (to === from) return `${what(t)} ${name(from)} is already that point.`;
  const l = listOf(doc, t);
  if (!l || t.owner === "symbol") return null;
  const corners = new Set((doc.constructed ?? []).map((c) => c.id));
  const n = l.list.length;
  const nearest = (step: 1 | -1) => {
    for (let k = 1; k < n; k++) {
      const j = t.index + step * k;
      if (!l.closed && (j < 0 || j >= n)) return undefined;
      const pid = l.list[((j % n) + n) % n]!;
      if (!corners.has(pid)) return pid;
    }
    return undefined;
  };
  if ([nearest(1), nearest(-1)].includes(to)) return `${name(to)} is already next to it: nothing was changed.`;
  return null;
}

/** The change itself, on a copy of the plan being edited: the point replaced, and what was drawn through the old one taken off. */
export function applyReconnect(d: SurveyDocument, t: ReconnectTarget, to: string): void {
  const from = pointAt(d, t);
  if (!from) return;
  if (t.owner === "lot") {
    const lot = d.lots.find((l) => l.id === t.id)!;
    // A curve through the old corner was drawn through it (ADR 0276): it's taken off, and drawn straight.
    const moved = [...lot.points];
    moved[t.index] = to;
    const curves = remapRuns(lot.points, moved, lot.arcs);
    if (curves.runs.length > 0) lot.arcs = curves.runs;
    else delete lot.arcs;
    lot.points[t.index] = to;
    // Words beside a side through the old corner stay beside the same side, now through the new one.
    for (const a of d.adjoining) if (a.lot === t.id) [a.from, a.to] = [a.from === from ? to : a.from, a.to === from ? to : a.to];
  } else if (t.owner === "feature") {
    const f = d.features.find((x) => x.id === t.id)!;
    f.points[t.index] = to;
    // Curves were drawn through the old points.
    delete f.arcs;
  } else if (t.owner === "road") {
    const r = d.roads.find((x) => x.id === t.id)!;
    (t.edge === "A" ? r.edgeA : r.edgeB)[t.index] = to;
  } else {
    const s = (d.symbols ?? []).find((x) => x.id === t.id)!;
    s.point = to;
  }
  // The surveyor chose it: it's theirs now, as a confirmed item is.
  const key = `${t.owner}:${t.id}`;
  if (d.provenance[key]) d.provenance[key] = { ...d.provenance[key]!, reviewed: true };
}

/**
 * The plan with another surveyed point used there, or why not: what was changed, said as the editor says it, with the square corner
 * beside it worked out again or taken out when nothing squares it now.
 */
export function reconnectPoint(
  doc: SurveyDocument,
  points: readonly SurveyPoint[],
  t: ReconnectTarget,
  to: string | null,
  /** The point chosen to replace, when it was chosen before: refused if the place holds another now (an undo since, say). */
  expected?: string,
): { ok: true; doc: SurveyDocument; words: string } | { ok: false; problem: string } {
  const byId = new Map(points.map((p) => [p.id, p]));
  const name = (id: string) => byId.get(id)?.pointId ?? "?";
  if (expected !== undefined && pointAt(doc, t) !== expected) return { ok: false, problem: `That place doesn't hold ${name(expected)} any more: choose it again.` };
  const problem = checkReconnect(doc, t, to, name);
  if (problem || !to) return { ok: false, problem: problem ?? "Choose a surveyed point." };
  if (!byId.has(to)) return { ok: false, problem: "That isn't one of this plan's surveyed points." };
  const from = pointAt(doc, t)!;
  const next = structuredClone(doc);
  applyReconnect(next, t, to);
  const refreshed = next.constructed ? refreshCorners(next, points) : { plan: next, removed: [] };
  const cornerNote = refreshed.removed.length > 0 ? " The square corner beside it was taken out: nothing squares it there now." : "";
  return { ok: true, doc: refreshed.plan, words: `${what(t)} ${name(from)} is now ${name(to)}${t.owner === "lot" ? ": the area, the legs and the checks are worked out again" : ""}.${cornerNote}` };
}

/** Why a point can't be taken off this line, or null: a line keeps two points, an outline three. */
export function checkTakeOff(doc: SurveyDocument, featureId: string, index: number): string | null {
  const f = doc.features.find((x) => x.id === featureId);
  if (!f || index < 0 || index >= f.points.length) return "That line isn't there any more.";
  if (doc.layers[f.layer]?.locked === true) return "Its layer is locked: unlock it on the Layers tab first.";
  if (f.points.length <= (f.closed ? 3 : 2)) return f.closed ? "An outline keeps three points at least: remove the outline instead." : "A line keeps two points at least: remove the line instead.";
  return null;
}

/** The point taken off the line, on a copy of the plan being edited: curves drawn through it go, and the line is the surveyor's now. */
export function applyTakeOff(d: SurveyDocument, featureId: string, index: number): void {
  const f = d.features.find((x) => x.id === featureId);
  if (!f || checkTakeOff(d, featureId, index)) return;
  f.points.splice(index, 1);
  delete f.arcs;
  const key = `feature:${featureId}`;
  if (d.provenance[key]) d.provenance[key] = { ...d.provenance[key]!, reviewed: true };
}
