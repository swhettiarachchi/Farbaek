/**
 * Clitches, the ownership marks a Sri Lankan surveyor draws across a boundary (stage 332, ADR 0335), as a practising licensed surveyor
 * drafts them (his rules, given through the owner on 2026-11-30):
 *
 * - **A half clitch** is half of the S, on one side of the line: the boundary belongs to the land on that side.
 * - **A full clitch** is the whole S across the line: the boundary belongs to the lands on both sides together.
 * - **A building in a lot, and a well (lida),** take a full clitch.
 *
 * Only the surveyor says one. Farbaek never guesses whose a boundary is, never turns a half into a full or a full into a half, and never
 * moves a half to the other side: each is the surveyor's press. A clitch is tied to the two surveyed points of the line it crosses, and its
 * side is left or right looking from the first to the second, so reversing, splitting or redrawing that line never turns it round.
 * Presentation only: nothing is measured from it.
 */
import { z } from "zod";
import { codeOf, lookupCode } from "./codes";
import type { LayerId, SurveyDocument } from "./document";
import type { SurveyPoint } from "./parcel";

const pointRef = z.string().uuid();
const entityId = z.string().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/);

export const CLITCH_SIDES = ["left", "right"] as const;
export type ClitchSide = (typeof CLITCH_SIDES)[number];

/** The most clitches a plan holds. */
export const CLITCHES_MAX = 200;

/** A line shorter than this, metres, has no direction to draw a clitch across (two shots of one post): the checks say so. */
export const CLITCH_SHORTEST_M = 0.005;

/** What the surveyor sets about how any clitch is drawn: its hooks turned the other way along the line, and its size, times the usual. */
const look = { mirror: z.literal(true).optional(), size: z.number().min(0.5).max(3).optional() };
/** On a line: the two surveyed points next to each other on it, and where along from the first to the second, 0 to 1. */
const onLine = { from: pointRef, to: pointRef, at: z.number().min(0).max(1) };

/**
 * A clitch as the plan keeps it. A half always carries its side, and a full never does; a well's is always full, set where on the well's
 * rim it crosses by the bearing from the well's centre (degrees clockwise from the drawing's north), so it turns with the drawing.
 */
export const clitchSchema = z.union([
  z.strictObject({ id: entityId, kind: z.literal("half"), ...onLine, side: z.enum(CLITCH_SIDES), ...look }),
  z.strictObject({ id: entityId, kind: z.literal("full"), ...onLine, ...look }),
  z.strictObject({ id: entityId, kind: z.literal("full"), point: pointRef, bearing: z.number().min(0).max(360), ...look }),
]);
export type Clitch = z.infer<typeof clitchSchema>;
export type LineClitch = Extract<Clitch, { from: string }>;
export type WellClitch = Extract<Clitch, { point: string }>;

export const onWell = (c: Clitch): c is WellClitch => "point" in c;

/** What a clitch's line is: a building's side, another line (a wall, a fence, a drain), a lot's side or a road's edge. */
export type ClitchLegKind = "building" | "line" | "lot" | "road";
export interface ClitchLeg {
  kind: ClitchLegKind;
  /** The layer it's drawn on: its line's, so hiding or locking that layer hides or locks it. */
  layer: LayerId;
  /** The line's id, when it's a line or a building. */
  featureId?: string;
  /** The line's code, such as MW, or empty. */
  code: string;
  /** Whether this leg is drawn as a curve (ADR 0247, ADR 0276): a clitch isn't drawn on one yet, and the checks say so (review of stage 332). */
  curved: boolean;
  /** Which leg of its line or lot it is, by index (leg i runs from point i to point i + 1). */
  leg: number;
}

/** Which leg of a list of points runs between two ids, either way round, round its closing leg when it's closed; -1 when none does. */
function legOf(ids: readonly string[], closed: boolean, a: string, b: string): number {
  const n = ids.length;
  for (let k = 0; k < n; k++) {
    const next = closed ? ids[(k + 1) % n] : ids[k + 1];
    if (next === undefined || (closed && n < 3 && k === n - 1)) continue;
    if ((ids[k] === a && next === b) || (ids[k] === b && next === a)) return k;
  }
  return -1;
}

/** Whether leg k is in one of a line's or lot's curved runs (by index; a lot's run may count on past its last corner). */
function inRun(runs: readonly { from: number; to: number }[] | undefined, k: number, n: number): boolean {
  return (runs ?? []).some((r) => (r.from <= k && k < r.to) || (r.from <= k + n && k + n < r.to));
}

/**
 * The line a clitch on the points `from` and `to` is drawn across, or null when they aren't next to each other on any line the plan
 * draws. A building's side comes first (it takes a full clitch), then any other line, then a lot's side, then a road's edge.
 */
export function clitchLeg(doc: Pick<SurveyDocument, "features" | "lots" | "roads"> & { strips?: SurveyDocument["strips"] }, from: string, to: string): ClitchLeg | null {
  if (from === to) return null;
  const buildings = doc.features.filter((f) => f.layer === "BUILDINGS");
  const others = doc.features.filter((f) => f.layer !== "BUILDINGS");
  for (const [kind, list] of [["building", buildings], ["line", others]] as const)
    for (const f of list) {
      const k = legOf(f.points, f.closed, from, to);
      if (k >= 0) return { kind, layer: f.layer, featureId: f.id, code: f.code.trim(), leg: k, curved: inRun(f.arcs, k, f.points.length) };
    }
  for (const l of doc.lots) {
    const k = legOf(l.points, true, from, to);
    if (k >= 0) return { kind: "lot", layer: "BOUNDARY", code: "", leg: k, curved: inRun(l.arcs, k, l.points.length) };
  }
  for (const r of doc.roads)
    for (const edge of [r.edgeA, r.edgeB]) {
      const k = legOf(edge, false, from, to);
      if (k >= 0) return { kind: "road", layer: "ROADS", code: "", leg: k, curved: false };
    }
  // A reservation strip's posts' line (stage 336), drawn with the lots' boundary.
  if ((doc.strips ?? []).some((s) => (s.from === from && s.to === to) || (s.from === to && s.to === from))) return { kind: "lot", layer: "BOUNDARY", code: "", leg: 0, curved: false };
  return null;
}

/** Whether a surveyed point is drawn as a well: its own code, or the symbol the plan gives it, means a well. */
export function isWell(doc: Pick<SurveyDocument, "codes" | "symbols">, p: Pick<SurveyPoint, "id" | "code">): boolean {
  const given = (doc.symbols ?? []).find((s) => s.point === p.id)?.code;
  const entry = lookupCode(doc.codes, given ?? codeOf(p.code));
  return Boolean(entry && entry.kind === "symbol" && /\bwell\b/i.test(entry.meaning));
}

type Ground = { e: number; n: number };

function inside(p: Ground, ring: readonly Ground[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.n > p.n !== b.n > p.n && p.e < ((b.e - a.e) * (p.n - a.n)) / (b.n - a.n) + a.e) hit = !hit;
  }
  return hit;
}

/** Whose land lies on one side of a line clitch: the lot there, else the adjoining land labelled beside that leg, else nothing known. */
export type Land = { lot: string } | { label: string } | null;

/**
 * The land on a side of a clitch's line, found on the ground a little off the line where the clitch is: a lot of the plan whose outline
 * holds that place, else the adjoining land whose label stands beside this leg, outside its lot. Null when the plan says neither.
 */
export function landOnSide(doc: Pick<SurveyDocument, "lots" | "adjoining">, byId: ReadonlyMap<string, Pick<SurveyPoint, "e" | "n">>, c: Pick<LineClitch, "from" | "to" | "at">, side: ClitchSide): Land {
  const a = byId.get(c.from);
  const b = byId.get(c.to);
  if (!a || !b) return null;
  const len = Math.hypot(b.e - a.e, b.n - a.n);
  if (len < 0.005) return null;
  // Left of the line looking from the first point to the second, on the ground (north up, east right).
  const [lx, ly] = [-(b.n - a.n) / len, (b.e - a.e) / len];
  const s = side === "left" ? 1 : -1;
  // A few centimetres off, and never more than a quarter of the leg: far enough to leave the line, near enough to stay in its land.
  const off = Math.min(0.3, len * 0.25);
  const at = Math.min(0.95, Math.max(0.05, c.at));
  const probe = { e: a.e + (b.e - a.e) * at + lx * s * off, n: a.n + (b.n - a.n) * at + ly * s * off };
  for (const l of doc.lots) {
    const ring = l.points.map((id) => byId.get(id)).filter((p): p is Pick<SurveyPoint, "e" | "n"> => Boolean(p));
    if (ring.length >= 3 && ring.length === l.points.length && inside(probe, ring)) return { lot: l.id };
  }
  // An adjoining land's label stands outside its lot, beside the leg: it names the land on the side away from that lot.
  for (const x of doc.adjoining) {
    if (!((x.from === c.from && x.to === c.to) || (x.from === c.to && x.to === c.from))) continue;
    const lot = doc.lots.find((l) => l.id === x.lot);
    const ring = lot?.points.map((id) => byId.get(id)).filter((p): p is Pick<SurveyPoint, "e" | "n"> => Boolean(p)) ?? [];
    if (ring.length < 3) continue;
    const away = { e: a.e + (b.e - a.e) * at - lx * s * off, n: a.n + (b.n - a.n) * at - ly * s * off };
    if (inside(away, ring)) return { label: x.text };
  }
  return null;
}

/** A land said in words: "lot 6A", the adjoining land's label, or the side of the line when the plan names neither. */
export function landWords(doc: Pick<SurveyDocument, "lots">, land: Land, side: ClitchSide, fromNumber: string, toNumber: string): string {
  if (land && "lot" in land) {
    const lot = doc.lots.find((l) => l.id === land.lot);
    const name = lot ? `${lot.label}${lot.sup}`.trim() : "";
    return name ? `lot ${name}` : "the lot without a label";
  }
  if (land) return `the land labelled "${land.label.slice(0, 60)}"`;
  return `the land on the ${side} looking from ${fromNumber} to ${toNumber}`;
}

/**
 * The lands either side of a line clitch, in words. When both sides name the same land (a wall a little way inside a lot), each is said
 * as its side of the line instead, so the two never read alike (review of stage 332).
 */
export function landsBeside(doc: Pick<SurveyDocument, "lots" | "adjoining">, byId: ReadonlyMap<string, Pick<SurveyPoint, "e" | "n">>, c: Pick<LineClitch, "from" | "to" | "at">, fromNumber: string, toNumber: string): Record<ClitchSide, string> {
  const [left, right] = [landWords(doc, landOnSide(doc, byId, c, "left"), "left", fromNumber, toNumber), landWords(doc, landOnSide(doc, byId, c, "right"), "right", fromNumber, toNumber)];
  if (left !== right) return { left, right };
  return { left: landWords(doc, null, "left", fromNumber, toNumber), right: landWords(doc, null, "right", fromNumber, toNumber) };
}

/** What a clitch says, in a sentence: whose the boundary (or the building, or the well) is. */
export function clitchSays(doc: Pick<SurveyDocument, "lots" | "adjoining" | "features" | "roads">, points: readonly Pick<SurveyPoint, "id" | "pointId" | "e" | "n">[], c: Clitch): string {
  const byId = new Map(points.map((p) => [p.id, p]));
  const num = (id: string) => byId.get(id)?.pointId ?? "a missing point";
  if (onWell(c)) return `A full clitch on the well at ${num(c.point)}, as a well is drawn.`;
  const leg = clitchLeg(doc, c.from, c.to);
  const what = leg?.kind === "building" ? `the building's side from ${num(c.from)} to ${num(c.to)}` : `the line from ${num(c.from)} to ${num(c.to)}${leg?.code ? ` (${leg.code})` : ""}`;
  const lands = landsBeside(doc, byId, c, num(c.from), num(c.to));
  const words = (side: ClitchSide) => lands[side];
  if (c.kind === "half") return `A half clitch on ${what}, on the side of ${words(c.side)}: it belongs to ${words(c.side)}.`;
  if (leg?.kind === "building") return `A full clitch on ${what}, as a building in a lot is drawn.`;
  return `A full clitch on ${what}: it belongs to ${words("left")} and ${words("right")} together.`;
}

/**
 * The stroke of a clitch, in any frame where `u` runs along the line and `n` is square off it (both unit length): an S across the line
 * centred at `c`, from `h` on one side to `h` on the other, its hooks bending along the line, as the surveyor's plans draw it (stage 261's
 * measured tick). A half is the S's half on the side `n` points to, starting on the line. `mirror` bends the hooks the other way.
 */
export function clitchStroke(kind: "half" | "full", c: readonly [number, number], u: readonly [number, number], n: readonly [number, number], h: number, mirror = false): [number, number][] {
  const w = h * 0.36 * (mirror ? -1 : 1);
  const steps = kind === "full" ? 12 : 6;
  return Array.from({ length: steps + 1 }, (_, k) => {
    const s = kind === "full" ? k / steps - 0.5 : (k / steps) * 0.5;
    const across = s * 2 * h;
    const along = Math.sin(s * 2 * Math.PI) * w;
    return [c[0] + n[0] * across + u[0] * along, c[1] + n[1] * across + u[1] * along] as [number, number];
  });
}

/**
 * A clitch's half height, mm of paper, at the usual size: measured on the surveyor's print of plan 2936 (photo of 2026-11-30), a half
 * reaches about as far from its line as the wall's code is tall, and the whole S stands about twice that.
 */
export const CLITCH_HALF_OF_SMALL = 0.85;
export const clitchHalfHeight = (smallMm: number, c: Pick<Clitch, "size">) => smallMm * CLITCH_HALF_OF_SMALL * (c.size ?? 1);

/**
 * The second line of the line a clitch is on, when that line is drawn double (stage 335): its distance, and whether it lies to the left
 * looking from the clitch's first point to its second (the line's own left, turned round when the clitch is kept the other way).
 */
export function clitchTwin(f: { points: readonly string[]; double?: { side: "left" | "right"; m: number } } | undefined, leg: number, from: string): { m: number; onLeft: boolean } | null {
  if (!f?.double) return null;
  const forward = f.points[leg] === from;
  return { m: f.double.m, onLeft: (f.double.side === "left") === forward };
}

/**
 * The strip's outer edge beside a reservation strip's posts' line (stage 336, ADR 0339): the road side is drawn as two lines there, so a
 * clitch on the posts' line spans the strip as it spans a line drawn double. Its width, and whether the edge lies to the left looking
 * from the clitch's first point to its second.
 */
export function stripTwin(doc: { strips?: SurveyDocument["strips"] }, byId: ReadonlyMap<string, Pick<SurveyPoint, "e" | "n">>, from: string, to: string): { m: number; onLeft: boolean } | null {
  const s = (doc.strips ?? []).find((x) => (x.from === from && x.to === to) || (x.from === to && x.to === from));
  if (!s) return null;
  const [a, b, edge] = [byId.get(from), byId.get(to), byId.get(from === s.from ? s.corners[0] : s.corners[1])];
  if (!a || !b || !edge) return null;
  return { m: s.m, onLeft: (b.e - a.e) * (edge.n - a.n) - (b.n - a.n) * (edge.e - a.e) > 0 };
}

/** A clitch named in a list: "Half on 2 to 4", "Full on the well at 7". */
export function clitchName(c: Clitch, num: (id: string) => string | undefined): string {
  if (onWell(c)) return `Full on the well at ${num(c.point) ?? "a missing point"}`;
  const [a, b] = [num(c.from), num(c.to)];
  return `${c.kind === "half" ? "Half" : "Full"} on ${a && b ? `${a} to ${b}` : "a missing point"}`;
}
