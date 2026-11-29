/**
 * What adjoins each side of the land, from the drawing (stage 311, ADR 0315): "North by", "East by", "South by" and "West by" filled in
 * from what the plan itself shows along the lot's sides, so the surveyor doesn't type what's already drawn.
 *
 * - **What counts:** a road whose surveyed edge runs along a side (its name, or "Road"); a neighbour's name the plan already places beside a
 *   side (the Lots step's adjoining lands, typed or drafted); and a neighbour's name written on the sketch outside a side, read with no
 *   doubt, placed by where the numbers are written on its photo. A name beside a side that runs along a road is across the road, and is
 *   left out.
 * - **Which way a side faces** is its outward normal, to the nearest of north, east, south and west (grid north is up): tested geometry,
 *   never a model. What adjoins one direction is joined with " & ", in order round the land from its first corner.
 * - **Only Farbaek's own fill changes.** An empty field is filled, marked as drawn for the surveyor, who confirms it. While it waits it's
 *   worked out again each time the plan is drawn or updated, so it never outlives what it rests on. A field the surveyor typed, cleared
 *   or confirmed is never touched; a deed read later replaces it (`acceptDraft`). Only for a plan of one lot, whose land the lot is: a
 *   subdivision's whole land isn't one lot's outline.
 *
 * Nothing is made up: every word is a road's name or "Road", or a name the plan or the sketch already has.
 */
import { withConstructed } from "../construct";
import type { SurveyDocument } from "../document";
import { legIndex } from "../document";
import { pointSegmentDistance, signedArea } from "../geometry";
import type { SurveyPoint } from "../parcel";
import { correctedReadings } from "../sketchintel/corrected";
import { within } from "../sketchintel/faces";
import { placedNumbers } from "../sketchintel/findings";
import { photoPlaces } from "../sketchintel/placement";

export const SIDES = ["north", "east", "south", "west"] as const;
export type Side = (typeof SIDES)[number];

/** A road's edge within this of both ends of a side runs along it, metres: a wall's thickness and a little over. */
export const ALONG_ROAD_M = 0.5;
/** A name written on a sketch photo at most this far from a side, in the photo's 0 to 1000 units, is beside it. */
export const BESIDE_SIDE = 150;
/** The longest a boundary description may be, as the sheet's field allows. */
export const BOUNDARY_MAX = 200;

export interface DrawnPart {
  text: string;
  /** What it rests on, in words, for its card. */
  why: string;
}

const LABEL: Record<Side, string> = { north: "North by", east: "East by", south: "South by", west: "West by" };

/** Which way a leg from a to b faces, for a ring going anticlockwise or not: its outward normal to the nearest of the four. */
export function sideOf(a: SurveyPoint, b: SurveyPoint, anticlockwise: boolean): Side {
  const [ex, ey] = [b.e - a.e, b.n - a.n];
  const [nx, ny] = anticlockwise ? [ey, -ex] : [-ey, ex];
  return Math.abs(ny) >= Math.abs(nx) ? (ny > 0 ? "north" : "south") : nx > 0 ? "east" : "west";
}

/** What the drawing shows adjoining each side of the plan's one lot, in order round it; empty sides left out. Null without one lot. */
export function drawnBoundaries(doc: SurveyDocument, points: readonly SurveyPoint[]): Partial<Record<Side, DrawnPart[]>> | null {
  if (doc.lots.length !== 1) return null;
  const lot = doc.lots[0]!;
  const all = withConstructed(points, doc);
  const ring = lot.points.map((id) => all.find((p) => p.id === id));
  if (ring.length < 3 || ring.some((p) => !p)) return null;
  const pts = ring as SurveyPoint[];
  const anticlockwise = signedArea(pts) > 0;
  // A corner repeated in a row makes a leg of no length, which faces nowhere.
  const legs = pts.map((a, i) => ({ a, b: pts[(i + 1) % pts.length]!, i })).filter((l) => Math.hypot(l.b.e - l.a.e, l.b.n - l.a.n) > 1e-6);
  const found: { side: Side; leg: number; part: DrawnPart }[] = [];
  const add = (side: Side, leg: number, part: DrawnPart) => {
    if (!found.some((x) => x.side === side && x.part.text.toLowerCase() === part.text.toLowerCase())) found.push({ side, leg, part });
  };
  const ids = (l: { a: SurveyPoint; b: SurveyPoint }) => `${l.a.pointId} to ${l.b.pointId}`;
  const alongRoad = new Set<number>();

  for (const leg of legs) {
    const side = sideOf(leg.a, leg.b, anticlockwise);
    // A road whose surveyed edge runs along this side.
    for (const road of doc.roads) {
      const along = [road.edgeA, road.edgeB].some((edge) => {
        const line = edge.map((id) => all.find((p) => p.id === id)).filter((p): p is SurveyPoint => Boolean(p));
        const near = (p: SurveyPoint) => line.slice(1).some((q, k) => pointSegmentDistance(p, line[k]!, q) <= ALONG_ROAD_M);
        return line.length >= 2 && near(leg.a) && near(leg.b);
      });
      if (!along) continue;
      alongRoad.add(leg.i);
      add(side, leg.i, { text: road.name.trim() || "Road", why: `the road${road.name.trim() ? ` (${road.name.trim()})` : ""} runs along ${ids(leg)}` });
    }
    // A neighbour the plan places beside this side.
    for (const adj of doc.adjoining) if (adj.lot === lot.id && legIndex(lot, adj.from, adj.to) === leg.i && adj.text.trim()) add(side, leg.i, { text: adj.text.trim(), why: `"${adj.text.trim()}" is beside ${ids(leg)} on the plan` });
  }

  // A neighbour's name written on the sketch, outside the lot, beside the nearest side; placed once per photo by where its numbers are.
  const sketch = doc.sketch;
  const readings = sketch ? correctedReadings(sketch.readings, sketch.corrections ?? []) : [];
  const placed = placedNumbers(readings);
  const places = new Map<string, ReturnType<typeof photoPlaces>>();
  const placeOn = (file: string) => {
    if (!places.has(file)) places.set(file, photoPlaces(placed, all, file));
    return places.get(file)!;
  };
  for (const r of readings) {
    if (r.kind !== "adjoining" || r.certain === false || !r.photo || !r.text.trim()) continue;
    const place = placeOn(r.file);
    if (!place) continue;
    const photoRing = pts.map(place);
    const at = { x: r.photo.x, y: r.photo.y };
    if (within(at, photoRing)) continue;
    const dist = (u: { x: number; y: number }, v: { x: number; y: number }) => pointSegmentDistance({ e: at.x, n: at.y }, { e: u.x, n: u.y }, { e: v.x, n: v.y });
    const near = legs.map((l) => ({ l, d: dist(photoRing[l.i]!, photoRing[(l.i + 1) % pts.length]!) })).sort((x, y) => x.d - y.d)[0];
    // Beside a side the road runs along, the name is across the road: the side's neighbour is the road.
    if (!near || near.d > BESIDE_SIDE || alongRoad.has(near.l.i)) continue;
    const text = r.text.trim().slice(0, 120);
    add(sideOf(near.l.a, near.l.b, anticlockwise), near.l.i, { text, why: `"${text}" is written on ${r.file} beside ${ids(near.l)}` });
  }

  const out: Partial<Record<Side, DrawnPart[]>> = {};
  // In order round the land; a sort keeps the order found for one leg.
  for (const x of [...found].sort((p, q) => p.leg - q.leg)) (out[x.side] ??= []).push(x.part);
  return out;
}

/** The parts joined as the field holds them: whole names only, as many as fit. */
function joined(parts: readonly DrawnPart[]): string {
  let text = "";
  for (const p of parts) {
    const next = text ? `${text} & ${p.text}` : p.text;
    if (next.length > BOUNDARY_MAX) break;
    text = next;
  }
  return text;
}

/**
 * The plan with its boundary descriptions filled from the drawing. An empty field is filled, and one Farbaek filled that still waits for
 * the surveyor is worked out again (or cleared, when the drawing no longer shows anything there); anything else is left as it is. The same
 * plan comes back when nothing changes.
 */
export function withDrawnBoundaries(doc: SurveyDocument, points: readonly SurveyPoint[]): SurveyDocument {
  const drawn = drawnBoundaries(doc, points) ?? {};
  const boundaries = { ...doc.sheet.boundaries };
  const provenance = { ...doc.provenance };
  let changed = false;
  for (const side of SIDES) {
    const key = `sheet.boundaries.${side}`;
    const mark = provenance[key];
    const ours = mark?.source === "auto" && !mark.reviewed;
    // The surveyor's own, a deed's, or one the surveyor cleared or confirmed.
    if (!ours && (mark || boundaries[side].trim())) continue;
    const text = joined(drawn[side] ?? []);
    if (text === boundaries[side] && (text ? ours : !mark)) continue;
    boundaries[side] = text;
    if (text) provenance[key] = { source: "auto", reviewed: false };
    else delete provenance[key];
    changed = true;
  }
  return changed ? { ...doc, sheet: { ...doc.sheet, boundaries }, provenance } : doc;
}

/** Why a boundary description Farbaek filled from the drawing waits for the surveyor, with what it rests on. */
export function boundaryDoubt(doc: SurveyDocument, points: readonly SurveyPoint[], side: Side): string {
  const parts = drawnBoundaries(doc, points)?.[side] ?? [];
  const now = doc.sheet.boundaries[side];
  if (parts.length === 0 || joined(parts) !== now) return `"${LABEL[side]}" was filled from the drawing as "${now}", which the drawing no longer shows that way: check it, or change it.`;
  return `"${LABEL[side]}" is filled from the drawing as "${now}" (${parts.map((p) => p.why).join("; ")}): check it, and add any other land that adjoins that side.`;
}
