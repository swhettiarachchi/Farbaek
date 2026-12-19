/**
 * The details an old plan or deed shows, put where they belong on the new plan (stage 350, ADR 0352). The reader says what each detail is
 * and where it is on the old plan, by its north arrow; this decides where it goes on the new one, from the new survey's own points. Nothing
 * here is measured from the old drawing.
 *
 * - **A neighbour** ("Land claimed by Jayasena") becomes a label beside the land's sides that face that way: one on the side's longest leg,
 *   several in order along the side, each over its share of the legs, or together on the longest when there are more of them than legs.
 *   "Road" isn't labelled where the plan draws a road, and a label the plan already has beside that side isn't added again.
 * - **The road's name and its "From …" and "To …"** go on the plan's one road, only where they're empty: its ends are told apart by the
 *   side of the land each is on.
 * - **Words along a side** ("Proposed Drain") are written beside what the old plan writes them with: words a road carries (a drain, a
 *   footpath) along the leg nearest the road on that side, other words beside the neighbour nearest their place along the side, else along
 *   the side's longest leg. The surveyor drags them where they want.
 * - **A gate, a well, a building or a note** where it stands isn't measured, so it's kept for the surveyor to place.
 *
 * Only the land's outer sides take a neighbour: a leg two lots share is inside the land. Everything placed is marked as read from a photo
 * and waits for the surveyor's confirmation; anything that can't be placed is asked, never guessed.
 */
import { withConstructed } from "../construct";
import { legIndex, type Adjoining, type DetailSide, type SurveyDocument } from "../document";
import { signedArea } from "../geometry";
import type { SurveyPoint } from "../parcel";
import { SIDES, sideOf, type Side } from "./boundaries";

export const PLACED_KINDS = ["neighbour", "road", "road_from", "road_to", "words", "gate", "well", "building", "note"] as const;
export type PlacedKind = (typeof PLACED_KINDS)[number];

/** One detail as the reader gives it, checked: what it is, its words, where it is round the land, and its place along that side. */
export interface PlacedDetail {
  kind: PlacedKind;
  text: string;
  side: DetailSide;
  /** Its place along its side going clockwise round the land, 1 first; 0 when the old plan doesn't show it. */
  order: number;
  evidence: string;
}

export interface Placement {
  document: SurveyDocument;
  /** What was put on the plan, by provenance key, with words for the review list and what was read for it. */
  accepted: { key: string; label: string; evidence?: string }[];
  /** Roads whose name or direction texts were filled: taking one out of the review puts the road's words back, never the road. */
  roadEdits: string[];
  /** What waits for the surveyor to place, kept with the plan. */
  toPlace: { kind: "gate" | "well" | "building" | "note"; text: string; side: DetailSide }[];
  questions: string[];
}

const SIDE_WORDS: Record<DetailSide, string> = {
  north: "the north",
  north_east: "the north-east",
  east: "the east",
  south_east: "the south-east",
  south: "the south",
  south_west: "the south-west",
  west: "the west",
  north_west: "the north-west",
  inside: "inside the land",
  unsure: "somewhere on the old plan",
};
export const sideWords = (s: DetailSide) => SIDE_WORDS[s];
/** Where a detail is, said after its name: "on the north", "inside the land", "on the old plan". */
const whereSaid = (s: DetailSide) => (s === "inside" ? "inside the land" : s === "unsure" ? "on the old plan" : `on ${SIDE_WORDS[s]}`);
/** Two names for one neighbour ("Jayasena" and "Land claimed by Jayasena"): one is the other's words, or the same. */
export const sameName = (a: string, b: string) => {
  const [x, y] = [fold(a), fold(b)];
  return x === y || (x.length >= 4 && ` ${y} `.includes(` ${x} `)) || (y.length >= 4 && ` ${x} `.includes(` ${y} `));
};
/** Names joined with " & " whole, as many as fit in `max` characters: never half a name. */
function joinWhole(names: readonly string[], max: number): string {
  let text = "";
  for (const n of names) {
    const next = text ? `${text} & ${n}` : n;
    if (next.length > max) break;
    text = next;
  }
  return text || names[0]!.slice(0, max);
}

const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** "Road", "The road", "Main Road": a road, not a person's land. */
const isRoadWord = (s: string) => /^(the )?road$/i.test(s.trim()) || (/\broad\b/i.test(s) && fold(s).split(" ").length <= 2);

interface Leg {
  lot: string;
  a: SurveyPoint;
  b: SurveyPoint;
  side: Side;
  length: number;
  /** Both ends surveyed points, not corners Farbaek made: words on the plan stand only at a surveyed point. */
  surveyed: boolean;
  /** Where its middle is along its side, going clockwise round the land. */
  along: number;
}

/** How far along a side, clockwise round the land, a place is: west to east on the north, north to south on the east, and so on. */
function alongSide(side: Side, p: { e: number; n: number }): number {
  return side === "north" ? p.e : side === "east" ? -p.n : side === "south" ? -p.e : p.n;
}

/** The land's outer legs: each lot's legs that no other lot shares, with the way each faces outward. */
function outerLegs(doc: SurveyDocument, points: readonly SurveyPoint[]): Leg[] {
  const all = withConstructed(points, doc);
  const byId = new Map(all.map((p) => [p.id, p]));
  const surveyedIds = new Set(points.map((p) => p.id));
  const shared = new Map<string, number>();
  const key = (x: string, y: string) => [x, y].sort().join("|");
  for (const lot of doc.lots) for (let i = 0; i < lot.points.length; i++) shared.set(key(lot.points[i]!, lot.points[(i + 1) % lot.points.length]!), (shared.get(key(lot.points[i]!, lot.points[(i + 1) % lot.points.length]!)) ?? 0) + 1);
  const out: Leg[] = [];
  for (const lot of doc.lots) {
    const ring = lot.points.map((id) => byId.get(id));
    if (ring.length < 3 || ring.some((p) => !p)) continue;
    const pts = ring as SurveyPoint[];
    const anticlockwise = signedArea(pts) > 0;
    for (let i = 0; i < pts.length; i++) {
      const [a, b] = [pts[i]!, pts[(i + 1) % pts.length]!];
      const length = Math.hypot(b.e - a.e, b.n - a.n);
      if (length < 1e-6 || (shared.get(key(a.id, b.id)) ?? 0) > 1) continue;
      const side = sideOf(a, b, anticlockwise);
      out.push({ lot: lot.id, a, b, side, length, surveyed: surveyedIds.has(a.id) && surveyedIds.has(b.id), along: alongSide(side, { e: (a.e + b.e) / 2, n: (a.n + b.n) / 2 }) });
    }
  }
  return out;
}

/** The side of the land each label for adjoining land is on, by the label's id: none for one whose leg isn't on the land's outside. */
export function labelSides(doc: SurveyDocument, points: readonly SurveyPoint[]): Map<string, Side> {
  const legs = outerLegs(doc, points);
  return new Map(doc.adjoining.flatMap((a) => {
    const leg = legs.find((l) => l.lot === a.lot && ((l.a.id === a.from && l.b.id === a.to) || (l.a.id === a.to && l.b.id === a.from)));
    return leg ? [[a.id, leg.side] as const] : [];
  }));
}

/** The legs of one side in order along it, split into `n` runs one after another: one for each neighbour in turn. */
function runs(legs: readonly Leg[], n: number): Leg[][] {
  const ordered = [...legs].sort((x, y) => x.along - y.along);
  return Array.from({ length: n }, (_, k) => ordered.slice(Math.floor((k * ordered.length) / n), Math.floor(((k + 1) * ordered.length) / n)));
}
const longest = (legs: readonly Leg[]) => legs.reduce((best, l) => (l.length > best.length ? l : best));
/** Each run's longest leg. */
const spread = (legs: readonly Leg[], n: number): Leg[] => runs(legs, n).map(longest);

/** Words a road carries, written along its edge on a plan: a drain, a footpath, a pavement, a reservation. */
const ROAD_WORDS = /\b(drains?|foot ?paths?|pavements?|kerbs?|curbs?|culverts?|road ?side|reservation)\b/i;

/**
 * The plan with the old plan's details put in place. Called with a plan already holding the read's title fields; it adds labels, a
 * road's words and words along sides, and lists what waits for the surveyor. `freshId` keeps new ids apart from everything on the plan.
 */
export function placeDetails(doc: SurveyDocument, points: readonly SurveyPoint[], details: readonly PlacedDetail[], freshId: (prefix: string, name: string) => string): Placement {
  const next: SurveyDocument = structuredClone(doc);
  const accepted: Placement["accepted"] = [];
  const toPlace: Placement["toPlace"] = [];
  const questions: string[] = [];
  const roadEdits: string[] = [];
  const mark = (key: string, label: string, evidence: readonly string[] = []) => {
    next.provenance[key] = { source: "ai_photo", reviewed: false };
    const read = [...new Set(evidence.map((e) => e.trim()).filter(Boolean))].join("; ").slice(0, 300);
    accepted.push({ key, label, ...(read ? { evidence: read } : {}) });
  };
  const legs = outerLegs(next, points);
  const legSide = (a: Adjoining): Side | null => legs.find((l) => l.lot === a.lot && ((l.a.id === a.from && l.b.id === a.to) || (l.a.id === a.to && l.b.id === a.from)))?.side ?? null;
  const name = (l: Leg) => `${l.a.pointId} and ${l.b.pointId}`;
  const cardinal = (s: DetailSide): s is Side => (SIDES as readonly string[]).includes(s);

  // Which side of the land each drawn road lies on, by where its edges are from the land's middle (stage 350 review): "Road" on a side
  // with no drawn road there is still labelled.
  const allPts = withConstructed(points, next);
  const ringPts = next.lots.flatMap((l) => l.points).map((pid) => allPts.find((p) => p.id === pid)).filter((p): p is SurveyPoint => Boolean(p));
  const middle = ringPts.length > 0 ? { e: ringPts.reduce((s, p) => s + p.e, 0) / ringPts.length, n: ringPts.reduce((s, p) => s + p.n, 0) / ringPts.length } : null;
  const directionOf = (p: { e: number; n: number }): Side => {
    const [dx, dy] = [p.e - middle!.e, p.n - middle!.n];
    return Math.abs(dy) >= Math.abs(dx) ? (dy > 0 ? "north" : "south") : dx > 0 ? "east" : "west";
  };
  // Each drawn road's edge points, by the side of the land the road is on.
  const roadPoints = new Map<Side, SurveyPoint[]>();
  if (middle)
    for (const r of next.roads) {
      const edge = [...r.edgeA, ...r.edgeB].map((pid) => allPts.find((p) => p.id === pid)).filter((p): p is SurveyPoint => Boolean(p));
      if (edge.length === 0) continue;
      const side = directionOf({ e: edge.reduce((s, p) => s + p.e, 0) / edge.length, n: edge.reduce((s, p) => s + p.n, 0) / edge.length });
      roadPoints.set(side, [...(roadPoints.get(side) ?? []), ...edge]);
    }
  const roadSides = new Set<Side>(roadPoints.keys());

  // Neighbours, side by side, in order along each side; the same neighbour read twice (a deed and a plan) once.
  const neighbours = details.filter((d, i) => d.kind === "neighbour" && d.text.trim() && !details.slice(0, i).some((e) => e.kind === "neighbour" && e.side === d.side && sameName(e.text, d.text)));
  for (const side of SIDES) {
    const here = neighbours
      .filter((d) => d.side === side)
      .sort((x, y) => (x.order || 99) - (y.order || 99))
      .filter((d) => !(isRoadWord(d.text) && roadSides.has(side)))
      .filter((d) => !next.adjoining.some((a) => legSide(a) === side && sameName(a.text, d.text)));
    if (here.length === 0) continue;
    const sideLegs = legs.filter((l) => l.side === side);
    if (sideLegs.length === 0) {
      questions.push(`The old plan has ${here.map((d) => d.text).join(" and ")} on ${SIDE_WORDS[side]}, but no side of the land here faces ${side}: add the label on the Lots step where it belongs.`);
      continue;
    }
    const at = here.length <= sideLegs.length ? spread(sideLegs, here.length) : [];
    const groups: { leg: Leg; text: string; evidence: string[] }[] =
      at.length === here.length
        ? here.map((d, k) => ({ leg: at[k]!, text: d.text.trim(), evidence: [d.evidence] }))
        : [{ leg: sideLegs.reduce((b, l) => (l.length > b.length ? l : b)), text: joinWhole(here.map((d) => d.text.trim()), 200), evidence: here.map((d) => d.evidence) }];
    for (const g of groups) {
      const text = g.text.slice(0, 200);
      const lot = next.lots.find((l) => l.id === g.leg.lot)!;
      if (legIndex(lot, g.leg.a.id, g.leg.b.id) < 0) continue;
      if (next.adjoining.length >= 80) {
        questions.push(`The plan holds 80 adjoining labels, its most: add ${text} yourself on the Lots step if it belongs.`);
        continue;
      }
      const id = freshId("adj", text);
      next.adjoining.push({ id, text, lot: lot.id, from: g.leg.a.id, to: g.leg.b.id });
      mark(`adjoining:${id}`, `${text}, beside ${SIDE_WORDS[side]} side between ${name(g.leg)}`, g.evidence);
    }
  }
  for (const d of neighbours.filter((x) => !cardinal(x.side))) questions.push(`The old plan has ${d.text.trim()} ${whereSaid(d.side)}: add it beside the side it belongs to on the Lots step.`);

  // The road's name and its two direction texts, on the plan's one road, only where they're empty.
  const roadName = details.find((d) => d.kind === "road" && d.text.trim());
  const from = details.find((d) => d.kind === "road_from" && d.text.trim());
  const to = details.find((d) => d.kind === "road_to" && d.text.trim());
  if (roadName || from || to) {
    if (next.roads.length !== 1) {
      const what = [roadName?.text, from?.text, to?.text].filter(Boolean).join("; ");
      questions.push(next.roads.length === 0 ? `The old plan names a road (${what}), but this plan draws none: draw it from its surveyed edges, then name it.` : `The old plan names a road (${what}): which of this plan's roads is it? Name it on the Lots step.`);
    } else {
      const road = next.roads[0]!;
      const said: string[] = [];
      if (roadName && !road.name.trim()) {
        road.name = roadName.text.trim().slice(0, 80);
        said.push(`named ${road.name}`);
      }
      // Which end is which: the side of the land each end of the road's first edge is on.
      const all = withConstructed(points, next);
      const edge = road.edgeA.map((id) => all.find((p) => p.id === id)).filter((p): p is SurveyPoint => Boolean(p));
      const ring = next.lots.flatMap((l) => l.points).map((id) => all.find((p) => p.id === id)).filter((p): p is SurveyPoint => Boolean(p));
      const centre = ring.length > 0 ? { e: ring.reduce((s, p) => s + p.e, 0) / ring.length, n: ring.reduce((s, p) => s + p.n, 0) / ring.length } : null;
      const sideAt = (p: SurveyPoint | undefined): Side | null => {
        if (!p || !centre) return null;
        const [dx, dy] = [p.e - centre.e, p.n - centre.n];
        return Math.abs(dy) >= Math.abs(dx) ? (dy > 0 ? "north" : "south") : dx > 0 ? "east" : "west";
      };
      const [startSide, endSide] = [sideAt(edge[0]), sideAt(edge.at(-1))];
      const endOf = (d: PlacedDetail | undefined): "start" | "end" | null => (!d || !cardinal(d.side) || startSide === endSide ? null : d.side === startSide ? "start" : d.side === endSide ? "end" : null);
      const [fromEnd, toEnd] = [endOf(from), endOf(to)];
      // Both ends told apart, or one told and the other the other end.
      const fe = fromEnd ?? (toEnd ? (toEnd === "start" ? "end" : "start") : null);
      const te = toEnd ?? (fe ? (fe === "start" ? "end" : "start") : null);
      if ((from || to) && (!fe || !te || fe === te)) questions.push(`The old plan writes ${[from?.text, to?.text].filter(Boolean).join(" and ")} at the road's ends: put each at its end on the Lots step.`);
      else {
        if (from && fe && !road[fe].trim()) {
          road[fe] = from.text.trim().slice(0, 60);
          said.push(`"${road[fe]}" at one end`);
        }
        if (to && te && !road[te].trim()) {
          road[te] = to.text.trim().slice(0, 60);
          said.push(`"${road[te]}" at the other`);
        }
      }
      if (said.length > 0) {
        roadEdits.push(road.id);
        mark(`road:${road.id}`, `The road: ${said.join(", ")}`, [roadName?.evidence ?? "", from?.evidence ?? "", to?.evidence ?? ""]);
      }
    }
  }

  // Words along a side (stage 350 production check: "Proposed Drain" went along the longest leg, away from the road it runs beside):
  // words a road carries along the leg nearest the road on that side, drawn or read; other words beside the neighbour nearest their place
  // along the side; else along the side's longest leg.
  const sideRuns = (side: Side) => {
    const readHere = neighbours.filter((d) => d.side === side).sort((x, y) => (x.order || 99) - (y.order || 99));
    const sideLegs = legs.filter((l) => l.side === side);
    if (readHere.length === 0 || readHere.length > sideLegs.length) return [];
    return runs(sideLegs, readHere.length).map((r, k) => ({ order: readHere[k]!.order || k + 1, road: isRoadWord(readHere[k]!.text), legs: r }));
  };
  const nearestRoad = (l: Leg, road: readonly SurveyPoint[]) => {
    const mid = { e: (l.a.e + l.b.e) / 2, n: (l.a.n + l.b.n) / 2 };
    return Math.min(...road.map((p) => Math.hypot(p.e - mid.e, p.n - mid.n)));
  };
  for (const d of details.filter((x) => x.kind === "words" && x.text.trim())) {
    const text = d.text.trim().slice(0, 80);
    // Only along a leg between two surveyed points (stage 350 review): words stand at a point the project has.
    const sideLegs = cardinal(d.side) ? legs.filter((l) => l.side === d.side && l.surveyed) : [];
    if (sideLegs.length === 0 || (next.texts ?? []).length >= 100) {
      questions.push(`The old plan writes "${text}" ${whereSaid(d.side)}: add the words where they belong from a point on the Plan step.`);
      continue;
    }
    if ((next.texts ?? []).some((t) => fold(t.text) === fold(text))) continue;
    const side = d.side as Side;
    const road = roadPoints.get(side);
    let leg: Leg;
    if (ROAD_WORDS.test(text) && road) leg = sideLegs.reduce((b, l) => (nearestRoad(l, road) < nearestRoad(b, road) ? l : b));
    else {
      const here = sideRuns(side);
      // Beside "Road" when the words are a road's; else beside the neighbour nearest their place, the later one when two are as near.
      const run = (ROAD_WORDS.test(text) ? here.find((r) => r.road) : undefined) ?? (d.order > 0 && here.length > 0 ? here.reduce((b, r) => (Math.abs(r.order - d.order) <= Math.abs(b.order - d.order) ? r : b)) : undefined);
      const pool = run ? run.legs.filter((l) => l.surveyed) : [];
      leg = longest(pool.length > 0 ? pool : sideLegs);
    }
    const id = freshId("txt", text);
    next.texts = [...(next.texts ?? []), { id, text, at: leg.a.id, along: leg.b.id }];
    mark(`text:${id}`, `"${text}", along ${SIDE_WORDS[d.side]} side between ${name(leg)}`, [d.evidence]);
  }

  // What stands on the land, and notes: kept for the surveyor to place, each once.
  for (const d of details) {
    if (!(d.kind === "gate" || d.kind === "well" || d.kind === "building" || d.kind === "note") || !d.text.trim()) continue;
    const text = d.text.trim().slice(0, 120);
    if (toPlace.some((t) => t.kind === d.kind && fold(t.text) === fold(text))) continue;
    if (toPlace.length >= 20) {
      questions.push(`The old plan shows more than 20 things to place: ${text} and any after it are left for you to add.`);
      break;
    }
    toPlace.push({ kind: d.kind, text, side: d.side });
  }
  return { document: next, accepted, roadEdits, toPlace, questions };
}
