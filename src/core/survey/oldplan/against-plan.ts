/**
 * An old plan's printed figures set beside the plan as surveyed now (stage 366, ADR 0374): its points by their numbers, its lots side
 * by side with the plan's, each bearing, distance and extent beside the survey's own. Tested code only, from the figures the old plan
 * prints (figures.ts) and the points of this survey.
 *
 * It only compares. No point, corner, line or figure of the plan is changed here or offered to be: the survey's own measurements stand,
 * and where the two differ the surveyor is told by how much and looks at both. The levels past which a difference is pointed out are
 * Farbaek's own, for where to look first, and are no legal or departmental tolerance.
 *
 * Two surveys of one land rarely share an origin, a north or their point numbers. So nothing is taken for granted: one lot is set
 * beside another only where their names, their letters or their shapes allow it and their sides then fit; a turn common to every
 * bearing is found first and said, and so is a shift common to every coordinate; and a point with the same number is said to have the
 * same number, never to be the same mark.
 */
import { bearingFromDeltas, formatDms, toDms } from "../angles";
import { withConstructed } from "../construct";
import { drawnPointIds, lotName as planLotName, type SurveyDocument } from "../document";
import { shortMark } from "../drawn";
import { readStatedExtent } from "../extent";
import { area, centroid, distance, ringUsable } from "../geometry";
import { computeLots } from "../lots";
import type { SurveyPoint } from "../parcel";
import type { Finding } from "../qc";
import { fmt } from "../units";
import { EXTENT_AGREES_PCT, UNIT_METRES, bearingHalfUnit, checkFigures, lotName as oldLotName, readBearing, readDistance, type Clarity, type FigureLeg, type FigureLot, type FiguresRecord } from "./figures";

/**
 * When a difference is pointed out: a distance by more than 10 cm or one part in 500 of the side, whichever is more; a bearing by more
 * than ten minutes of arc, or what 10 cm makes at the side's length; a turn common to every bearing, or a shift common to every
 * coordinate, from five minutes and one metre. Farbaek's own levels.
 */
export const LOOK = { distanceM: 0.1, distanceShare: 1 / 500, bearingDeg: 10 / 60, turnDeg: 5 / 60, shiftM: 1, shiftSpreadM: 0.5 } as const;

const squash = (s: string) => s.toLowerCase().replace(/[\s.]+/g, "");
const half = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;
const rad = (deg: number) => (deg * Math.PI) / 180;

export interface PointBeside {
  /** The number or letter as the old plan prints it. */
  name: string;
  /** drawn: a point of this survey has the number and the plan uses it; surveyed: one has it and the plan doesn't; absent: none has it. */
  on: "drawn" | "surveyed" | "absent";
  /** Its coordinates as the old plan prints them, when it prints any. */
  old: { northing: string; easting: string } | null;
  /** How far apart the two are by their coordinates, m, and the same once a shift common to all of them is allowed for. Null without both. */
  apartM: number | null;
  restM: number | null;
  differs: boolean;
  clear: Clarity;
}

export interface SideBeside {
  /** The side of the old lot, counted from 0. */
  leg: number;
  /** Its corners as the old plan names them, empty where it names none, and the plan's points it was set beside. */
  oldFrom: string;
  oldTo: string;
  from: string;
  to: string;
  old: { bearing: string; distance: string; metres: number | null };
  now: { bearing: string; metres: number };
  /** This survey's distance less the old plan's, m. */
  apartM: number | null;
  /** This survey's bearing less the old plan's, degrees, once the turn common to all of them is taken off. */
  turnDeg: number | null;
  state: "agrees" | "differs" | "unread";
  clear: Clarity;
  checked: boolean;
}

export interface LotBeside {
  /** The lot's place in the record, and its name there. */
  index: number;
  old: string;
  /** The plan's lot it was set beside: its id ("" for the whole land) and its name. Null when none could be. */
  plan: { id: string; name: string } | null;
  how: "names" | "letter" | "only" | "whole" | "shape" | null;
  /** How it was matched, or why it couldn't be, in a sentence. */
  why: string;
  sides: SideBeside[];
  /** The turn common to its bearings, degrees (this survey less the old plan), or null when it couldn't be told. */
  turnDeg: number | null;
  extent: { text: string; oldM2: number; nowM2: number; pct: number; differs: boolean } | null;
  /** The two outlines on one set of axes, m from the plan lot's middle, for a picture. Null where the old one can't be drawn. */
  overlay: { old: { e: number; n: number }[]; now: { e: number; n: number }[] } | null;
}

export interface AgainstPlan {
  points: PointBeside[];
  /** A shift common to the old plan's coordinates, m (this survey less the old plan), when there is one. */
  shift: { dE: number; dN: number; points: number } | null;
  lots: LotBeside[];
  /** How many of the old plan's figures differ from the survey's: sides, extents and points. */
  differing: { sides: number; extents: number; points: number };
  /** A short mark of every difference, so the surveyor's word on them stands only while they are the same. */
  mark: string;
}

const median = (list: readonly number[]): number => {
  const s = [...list].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** A printed coordinate as a number: plain figures, spaces or commas only between its thousands. Null for anything else. */
export function readCoordinate(text: string): number | null {
  const t = text.trim().replace(/\s*(?:m|mN|mE|N|E)$/i, "");
  const plain = /^-?\d+(?:\.\d+)?$/.test(t) ? t : /^-?\d{1,3}(?:[ ,]\d{3})+(?:\.\d+)?$/.test(t) ? t.replace(/[ ,]/g, "") : null;
  if (plain === null) return null;
  const n = Number(plain);
  return Number.isFinite(n) ? n : null;
}

/** The middle of the turns, each weighted by the length of its side: one misread bearing doesn't move it. */
function commonTurn(list: readonly { turn: number; weight: number }[]): number | null {
  if (list.length === 0) return null;
  const longest = list.reduce((a, b) => (b.weight > a.weight ? b : a));
  const round = list.map((x) => ({ at: half(x.turn - longest.turn), weight: x.weight })).sort((a, b) => a.at - b.at);
  const total = round.reduce((s, x) => s + x.weight, 0);
  let sum = 0;
  for (const x of round) {
    sum += x.weight;
    if (sum >= total / 2) return half(x.at + longest.turn);
  }
  return longest.turn;
}

interface OldSide {
  leg: FigureLeg;
  metres: number | null;
  /** Half the last place its distance is printed to, m. */
  roundM: number;
  bearing: number | null;
}

function oldSides(lot: FigureLot, unit: FiguresRecord["unit"]): OldSide[] {
  return lot.legs.map((leg) => {
    const d = readDistance(leg.distance);
    const u = d ? (d.unit ?? unit) : null;
    return { leg, metres: d && u ? d.value * UNIT_METRES[u] : null, roundM: d && u ? 0.5 * 10 ** -d.decimals * UNIT_METRES[u] : 0, bearing: readBearing(leg.bearing)?.degrees ?? null };
  });
}

/** One way of laying the old lot's sides along the plan's: each side's two points, in the old lot's order. */
type Laid = [SurveyPoint, SurveyPoint][];

/** Every way round: from each corner, the same way and the other. */
function everyWay(ring: readonly SurveyPoint[]): Laid[] {
  const n = ring.length;
  const out: Laid[] = [];
  for (const dir of [1, -1])
    for (let r = 0; r < n; r++) out.push(ring.map((_, i) => [ring[(((r + dir * i) % n) + n) % n]!, ring[(((r + dir * (i + 1)) % n) + n) % n]!] as [SurveyPoint, SurveyPoint]));
  return out;
}

interface Fit {
  laid: Laid;
  /** The distances' differences added up, m. */
  cost: number;
  turn: number | null;
  /** Sides with a readable distance, and those of them within a tenth of it. */
  read: number;
  near: number;
}

function fitOf(sides: readonly OldSide[], laid: Laid): Fit {
  let cost = 0;
  let read = 0;
  let near = 0;
  const turns: { turn: number; weight: number }[] = [];
  for (const [i, s] of sides.entries()) {
    const [a, b] = laid[i]!;
    const now = distance(a, b);
    if (s.metres !== null) {
      read += 1;
      const off = Math.abs(now - s.metres);
      cost += off;
      if (off <= Math.max(0.1 * s.metres, 0.5)) near += 1;
    }
    const bearing = bearingFromDeltas(b.e - a.e, b.n - a.n);
    if (s.bearing !== null && bearing !== null) turns.push({ turn: half(bearing - s.bearing), weight: now });
  }
  return { laid, cost, turn: commonTurn(turns), read, near };
}

/** The way that fits best by its distances; among ways as good (a square lot), the one that turns the land least. Null when none fits. */
function bestWay(sides: readonly OldSide[], ring: readonly SurveyPoint[]): Fit | null {
  if (sides.length !== ring.length || sides.length < 3) return null;
  const fits = everyWay(ring).map((l) => fitOf(sides, l));
  if (fits[0]!.read * 2 < sides.length) return null;
  const least = Math.min(...fits.map((f) => f.cost));
  const round = sides.reduce((s, x) => s + (x.metres ?? 0), 0);
  const asGood = fits.filter((f) => f.cost <= least + Math.max(0.2, round / 500));
  const best = asGood.reduce((a, b) => ((b.turn === null ? 999 : Math.abs(b.turn)) < (a.turn === null ? 999 : Math.abs(a.turn)) ? b : a));
  return best.near * 2 >= best.read ? best : null;
}

/** The lot's sides laid by its corners' own numbers, when every one of them is a corner of the plan's lot and they run in its order. */
function byNames(lot: FigureLot, ring: readonly SurveyPoint[]): Laid | null {
  if (lot.legs.length !== ring.length || lot.legs.some((g) => !g.from || !g.to)) return null;
  const at = new Map(ring.map((p, i) => [squash(p.pointId), i]));
  const n = ring.length;
  const ends = lot.legs.map((g) => [at.get(squash(g.from)), at.get(squash(g.to))] as const);
  if (ends.some(([a, b]) => a === undefined || b === undefined)) return null;
  const step = (((ends[0]![1]! - ends[0]![0]!) % n) + n) % n;
  if (step !== 1 && step !== n - 1) return null;
  if (!ends.every(([a, b], i) => (((b! - a!) % n) + n) % n === step && (i === 0 || a === ends[i - 1]![1]))) return null;
  return ends.map(([a, b]) => [ring[a!]!, ring[b!]!]);
}

const turned = (p: { e: number; n: number }, deg: number) => {
  const [s, c] = [Math.sin(rad(deg)), Math.cos(rad(deg))];
  return { e: p.e * c + p.n * s, n: -p.e * s + p.n * c };
};

/** The two outlines on one set of axes: the old one turned as its bearings are and set on the plan's by the middle of their corners. */
function overlayOf(shape: readonly { e: number; n: number }[] | null, laid: Laid | null, ring: readonly SurveyPoint[], turn: number | null): LotBeside["overlay"] {
  if (!shape || shape.length < 3) return null;
  const middle = centroid(ring);
  const now = ring.map((p) => ({ e: p.e - middle.e, n: p.n - middle.n }));
  const old = shape.map((p) => turned(p, turn ?? 0));
  const mean = (l: readonly { e: number; n: number }[]) => ({ e: l.reduce((s, p) => s + p.e, 0) / l.length, n: l.reduce((s, p) => s + p.n, 0) / l.length });
  const onto = laid ? mean(laid.map(([a]) => ({ e: a.e - middle.e, n: a.n - middle.n }))) : { e: 0, n: 0 };
  const from = laid || !ringUsable(old) ? mean(old) : centroid(old);
  return { now, old: old.map((p) => ({ e: p.e - from.e + onto.e, n: p.n - from.n + onto.n })) };
}

function sidesOf(sides: readonly OldSide[], fit: Fit): SideBeside[] {
  return sides.map((s, i) => {
    const [a, b] = fit.laid[i]!;
    const metres = distance(a, b);
    const bearing = bearingFromDeltas(b.e - a.e, b.n - a.n);
    const apartM = s.metres === null ? null : metres - s.metres;
    const turnDeg = s.bearing === null || bearing === null || fit.turn === null ? null : half(bearing - s.bearing - fit.turn);
    const far = apartM !== null && Math.abs(apartM) > Math.max(LOOK.distanceM, metres * LOOK.distanceShare) + s.roundM;
    const off = turnDeg !== null && Math.abs(turnDeg) > Math.max(LOOK.bearingDeg, (Math.atan2(LOOK.distanceM, Math.max(metres, 0.01)) * 180) / Math.PI) + (bearingHalfUnit(s.leg.bearing) * 180) / Math.PI;
    return {
      leg: i,
      oldFrom: s.leg.from,
      oldTo: s.leg.to,
      from: a.pointId,
      to: b.pointId,
      old: { bearing: s.leg.bearing, distance: s.leg.distance, metres: s.metres },
      now: { bearing: bearing === null ? "" : formatDms(toDms(bearing)), metres },
      apartM,
      turnDeg,
      state: far || off ? "differs" : apartM === null && turnDeg === null ? "unread" : "agrees",
      clear: s.leg.clear,
      checked: s.leg.checked === true,
    };
  });
}

/**
 * How near two extents are for a letter alone to tie two lots: a tenth. A land divided since has a lot with the old one's letter that is
 * another piece of it, and its every side would be shown as different.
 */
const LETTER_EXTENT_PCT = 10;

/** The old plan's figures beside the plan. Null when the plan keeps none, or when its points came from them: there is nothing to set apart. */
export function againstPlan(doc: SurveyDocument, points: readonly SurveyPoint[], record: FiguresRecord | undefined = doc.detailsRead?.figures): AgainstPlan | null {
  if (!record || record.drawn) return null;
  const all = withConstructed(points, doc);
  const { lots, outline } = computeLots(all, doc.lots);
  const rings = lots.flatMap((r) => (r.parcel && r.parcel.vertices.length >= 3 ? [{ id: r.lot.id, name: planLotName(r.lot) || "without a letter", ring: r.parcel.vertices, areaM2: r.parcel.areaM2 }] : []));
  const checks = checkFigures(record);

  const oldName = (lot: FigureLot) => squash(`${lot.label}${lot.sup}`);
  // A lot of this plan that another lot of the old one has both the letter and the sides of is that one's, whatever else it looks like.
  const spokenFor = (index: number, r: (typeof rings)[number]) => record.lots.some((l, j) => j !== index && oldName(l) !== "" && oldName(l) === squash(r.name) && bestWay(oldSides(l, record.unit), r.ring) !== null);
  const used = new Set<string>();
  const beside: LotBeside[] = record.lots.map((lot, index) => {
    const check = checks[index]!;
    const sides = oldSides(lot, record.unit);
    const title = oldLotName(record, index);
    const free = rings.filter((r) => !used.has(r.id));
    const named = oldName(lot);
    const stated = lot.extent ? readStatedExtent(lot.extent) : null;
    // An area worked out from figures that don't close is no extent to compare with.
    const oldM2 = stated?.m2 ?? (check.closes === "beyond_rounding" ? null : check.areaM2);
    const near = (m2: number) => oldM2 !== null && oldM2 > 0 && (Math.abs(m2 - oldM2) / oldM2) * 100 <= LETTER_EXTENT_PCT;
    // By its corners' numbers or its letter, where the sides then fit; the only lot beside the only lot; the whole land or the one lot
    // whose sides fit; then, with no sides to go by, its letter where the extent is near, and the whole land where no lot has its letter.
    let found: { id: string; name: string; ring: readonly SurveyPoint[]; areaM2: number } | null = null;
    let how: LotBeside["how"] = null;
    let fit: Fit | null = null;
    for (const r of free) {
      const laid = byNames(lot, r.ring);
      const f = laid ? fitOf(sides, laid) : null;
      if (f && (f.read === 0 || f.near * 2 >= f.read)) {
        [found, how, fit] = [r, "names", f];
        break;
      }
    }
    const lettered = named ? (free.find((x) => squash(x.name) === named) ?? null) : null;
    const letterFit = lettered ? bestWay(sides, lettered.ring) : null;
    if (!found && lettered && letterFit) [found, how, fit] = [lettered, "letter", letterFit];
    if (!found && record.lots.length === 1 && rings.length === 1) [found, how] = [rings[0]!, lettered ? "letter" : "only"];
    const whole = record.lots.length === 1 && rings.length > 1 && outline ? { id: "", name: "the whole land", ring: outline, areaM2: area(outline) } : null;
    const wholeFit = whole ? bestWay(sides, whole.ring) : null;
    if (!found && whole && wholeFit) [found, how, fit] = [whole, "whole", wholeFit];
    if (!found && sides.length >= 3) {
      // No name ties them: the one lot whose sides fit, and only where no other fits too.
      const fits = free.flatMap((r) => {
        const f = spokenFor(index, r) ? null : bestWay(sides, r.ring);
        return f && f.near === f.read ? [{ r, f }] : [];
      });
      if (fits.length === 1) [found, how, fit] = [fits[0]!.r, "shape", fits[0]!.f];
    }
    if (!found && lettered) {
      const readable = sides.filter((s) => s.metres !== null).length * 2 >= sides.length;
      const unlike = sides.length >= 3 && sides.length === lettered.ring.length && readable;
      if (oldM2 === null ? !unlike : near(lettered.areaM2)) [found, how] = [lettered, "letter"];
    }
    if (!found && whole && (!lettered || near(whole.areaM2))) [found, how] = [whole, "whole"];
    if (!found) {
      const why =
        rings.length === 0
          ? "This plan has no lot yet to set it beside."
          : lettered
            ? `Lot ${lettered.name} on this plan has its letter, but ${sides.length >= 3 ? (oldM2 === null ? "not its sides" : "neither its sides nor its extent") : "not its extent"}, so its figures aren't compared.`
            : "No lot on this plan has its letter, its corner numbers or its shape, so its figures aren't compared.";
      return { index, old: title, plan: null, how: null, why, sides: [], turnDeg: null, extent: null, overlay: null };
    }
    if (found.id) used.add(found.id);
    fit ??= bestWay(sides, found.ring);
    const pct = oldM2 !== null && oldM2 > 0 ? (Math.abs(found.areaM2 - oldM2) / oldM2) * 100 : null;
    const extent = oldM2 !== null && pct !== null ? { text: stated ? lot.extent : "worked out from its figures", oldM2, nowM2: found.areaM2, pct, differs: pct > EXTENT_AGREES_PCT } : null;
    const who = found.id ? `lot ${found.name} on this plan` : "the whole land on this plan";
    const matched = `Set beside ${who}${how === "names" ? " by its corner numbers" : how === "only" ? ", the only one" : how === "letter" ? " by its letter" : how === "shape" ? " by its shape" : ""}.`;
    const unfit =
      sides.length === 0
        ? "No side of it was read, so only its extent is compared."
        : sides.length !== found.ring.length
          ? `The old plan gives it ${sides.length} ${sides.length === 1 ? "side" : "sides"} and this plan ${found.ring.length}, so they can't be set side by side.`
          : sides.filter((s) => s.metres !== null).length * 2 < sides.length
            ? "Too few of its distances could be read to set its sides beside the plan's."
            : "Its sides are too unlike the plan's to be set beside them.";
    return {
      index,
      old: title,
      plan: { id: found.id, name: found.name },
      how,
      why: fit ? matched : `${matched} ${unfit}`,
      sides: fit ? sidesOf(sides, fit) : [],
      turnDeg: fit?.turn ?? null,
      extent,
      overlay: overlayOf(check.shape, fit?.laid ?? null, found.ring, fit?.turn ?? null),
    };
  });

  // The old plan's points by their numbers: its lots' named corners, and the points its table of coordinates lists.
  const drawn = drawnPointIds(doc);
  const byNumber = new Map<string, SurveyPoint>();
  for (const p of points) if (!byNumber.has(squash(p.pointId))) byNumber.set(squash(p.pointId), p);
  const listed = new Map<string, { name: string; clear: Clarity; at: FiguresRecord["coordinates"][number] | null }>();
  for (const c of record.coordinates) if (!listed.has(squash(c.point))) listed.set(squash(c.point), { name: c.point, clear: c.clear, at: c });
  for (const lot of record.lots) for (const g of lot.legs) for (const name of [g.from, g.to]) if (name && !listed.has(squash(name))) listed.set(squash(name), { name, clear: g.clear, at: null });
  const offsets = new Map<string, { dE: number; dN: number }>();
  for (const [k, l] of listed) {
    const p = byNumber.get(k);
    const [n, e] = l.at ? [readCoordinate(l.at.northing), readCoordinate(l.at.easting)] : [null, null];
    if (p && n !== null && e !== null) offsets.set(k, { dE: p.e - e, dN: p.n - n });
  }
  let shift: AgainstPlan["shift"] = null;
  if (offsets.size >= 3) {
    const [dE, dN] = [median([...offsets.values()].map((o) => o.dE)), median([...offsets.values()].map((o) => o.dN))];
    const close = [...offsets.values()].filter((o) => Math.hypot(o.dE - dE, o.dN - dN) <= LOOK.shiftSpreadM).length;
    if (Math.hypot(dE, dN) >= LOOK.shiftM && close * 2 > offsets.size) shift = { dE, dN, points: close };
  }
  const beyond = (k: string): Pick<PointBeside, "apartM" | "restM" | "differs"> => {
    const o = offsets.get(k);
    if (!o) return { apartM: null, restM: null, differs: false };
    const apartM = Math.hypot(o.dE, o.dN);
    const restM = shift ? Math.hypot(o.dE - shift.dE, o.dN - shift.dN) : apartM;
    return { apartM, restM, differs: restM > LOOK.distanceM };
  };
  const pts: PointBeside[] = [...listed].map(([k, l]) => {
    const p = byNumber.get(k);
    return { name: l.name, on: !p ? "absent" : drawn.has(p.id) ? "drawn" : "surveyed", old: l.at ? { northing: l.at.northing, easting: l.at.easting } : null, ...beyond(k), clear: l.clear };
  });

  const differing = {
    sides: beside.reduce((n, l) => n + l.sides.filter((s) => s.state === "differs").length, 0),
    extents: beside.filter((l) => l.extent?.differs).length,
    points: pts.filter((p) => p.differs).length,
  };
  const said = [
    ...beside.flatMap((l) => l.sides.filter((s) => s.state === "differs").map((s) => `${l.old}/${s.leg}:${s.old.bearing}|${s.old.distance}|${s.now.bearing}|${s.now.metres.toFixed(3)}`)),
    ...beside.filter((l) => l.extent?.differs).map((l) => `${l.old}=${l.extent!.oldM2.toFixed(2)}|${l.extent!.nowM2.toFixed(2)}`),
    ...pts.filter((p) => p.differs).map((p) => `${p.name}@${p.old!.northing}|${p.old!.easting}|${p.apartM!.toFixed(3)}`),
  ];
  return { points: pts, shift, lots: beside, differing, mark: said.length > 0 ? shortMark(said.join("/")) : "" };
}

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const join = (parts: readonly string[]) => (parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)!}`);

/** An angle in the words a surveyor says it: "1\u00b032\u2032", "14\u2032", "40\u2033". */
export function angleWords(deg: number): string {
  const total = Math.round(Math.abs(deg) * 3600);
  const [d, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
  if (d > 0) return `${d}\u00b0${String(m).padStart(2, "0")}\u2032`;
  return m > 0 ? `${m}\u2032${s > 0 ? `${String(s).padStart(2, "0")}\u2033` : ""}` : `${s}\u2033`;
}

/** What the sides' bearings have in common with the old plan's, in a sentence; empty when the two norths agree. */
export function turnSentence(lot: Pick<LotBeside, "turnDeg">): string {
  if (lot.turnDeg === null || Math.abs(lot.turnDeg) < LOOK.turnDeg) return "";
  return `Every bearing of this survey is about ${angleWords(lot.turnDeg)} ${lot.turnDeg > 0 ? "more" : "less"} than the old plan's, so the two were taken from different norths. The sides are compared with that allowed for.`;
}

export function shiftSentence(shift: AgainstPlan["shift"]): string {
  if (!shift) return "";
  return `The old plan's coordinates are ${fmt(Math.hypot(shift.dE, shift.dN), 2)} m from this survey's for ${many(shift.points, "point", "points")} alike, so the two start from different origins. Nothing was moved.`;
}

/** One side's difference, in a sentence. */
export function sideSentence(s: SideBeside): string {
  if (s.state === "unread") return "The old plan's figures for this side couldn't be read for certain.";
  const parts: string[] = [];
  if (s.apartM !== null) parts.push(Math.abs(s.apartM) < 0.005 ? "the same distance" : `${fmt(Math.abs(s.apartM), 2)} m ${s.apartM > 0 ? "longer" : "shorter"} now`);
  if (s.turnDeg !== null && Math.abs(s.turnDeg) * 3600 >= 1) parts.push(`turned ${angleWords(s.turnDeg)}`);
  return s.state === "agrees" ? `Agrees: ${join(parts) || "the same figures"}.` : `Differs: ${join(parts)}.`;
}

/** The whole comparison in two or three sentences, from its counts. */
export function againstSentence(a: AgainstPlan): string {
  const sides = a.lots.flatMap((l) => l.sides);
  const out: string[] = [];
  if (sides.length > 0) {
    const agree = sides.filter((s) => s.state === "agrees").length;
    const unread = sides.filter((s) => s.state === "unread").length;
    out.push(`${agree} of the ${many(sides.length, "side", "sides")} set beside this plan's ${agree === 1 ? "agrees" : "agree"} with the old plan's figures${a.differing.sides > 0 ? `, and ${a.differing.sides} ${a.differing.sides === 1 ? "differs" : "differ"}` : ""}${unread > 0 ? `; ${unread} couldn't be read` : ""}.`);
  }
  const extents = a.lots.filter((l) => l.extent);
  if (extents.length > 0) out.push(a.differing.extents > 0 ? `${a.differing.extents === 1 ? "One extent differs" : `${a.differing.extents} extents differ`} by more than ${EXTENT_AGREES_PCT}%.` : `${extents.length === 1 ? "The extent agrees" : "The extents agree"} within ${EXTENT_AGREES_PCT}%.`);
  if (a.points.length > 0) {
    const absent = a.points.filter((p) => p.on === "absent").length;
    out.push(`${a.points.length - absent} of the old plan's ${many(a.points.length, "point number is", "point numbers are")} in this survey${absent > 0 ? `, and ${absent} ${absent === 1 ? "isn't" : "aren't"}` : ""}.`);
  }
  return out.join(" ");
}

/** The key the surveyor's word on the differences is kept under. It stands only while the differences are the ones they saw. */
export const againstKey = (a: Pick<AgainstPlan, "mark">) => `oldfig:${a.mark}`;

/**
 * What the plan's checks say of it: figures that differ hold approval until the surveyor says the survey's stand, or until one is put
 * right. The plan is never changed to agree with the paper.
 */
export function againstFindings(a: AgainstPlan | null, kept: readonly string[]): Finding[] {
  if (!a || a.mark === "") return [];
  const parts = [
    ...(a.differing.sides > 0 ? [many(a.differing.sides, "side", "sides")] : []),
    ...(a.differing.extents > 0 ? [many(a.differing.extents, "extent", "extents")] : []),
    ...(a.differing.points > 0 ? [`${many(a.differing.points, "point's", "points'")} coordinates`] : []),
  ];
  const key = againstKey(a);
  const worst = a.lots
    .flatMap((l) => l.sides.filter((s) => s.state === "differs").map((s) => `${s.from} to ${s.to}: ${s.old.bearing || "no bearing"}, ${s.old.distance || "no distance"} on the old plan, ${s.now.bearing}, ${fmt(s.now.metres, 2)} m now`))
    .concat(a.lots.flatMap((l) => (l.extent?.differs ? [`lot ${l.old}: ${l.extent.text} on the old plan, ${fmt(l.extent.nowM2, 1)} m\u00b2 now`] : [])));
  const base = { code: "OLD_PLAN_FIGURES_DIFFER", target: { kind: "project" as const }, keep: { key, kept: kept.includes(key) } };
  if (kept.includes(key))
    return [{ ...base, severity: "information", message: `The old plan's figures differ from this survey's on ${join(parts)}. You said this survey's figures stand.`, action: "Nothing to do, unless you want to look again.", blocks: [] }];
  return [
    {
      ...base,
      severity: "professional_review",
      message: `The old plan's figures differ from this survey's on ${join(parts)}.`,
      ...(worst.length > 0 ? { detail: `${worst.slice(0, 3).join("; ")}${worst.length > 3 ? `; and ${worst.length - 3} more` : ""}.` } : {}),
      action: "Compare each one with the paper and with the field work. Farbaek changes neither: correct a point if it is wrong, or say that this survey's figures stand.",
      blocks: ["approval"],
    },
  ];
}
