/**
 * Reservation strips along a lot's side (stage 336, ADR 0339), as a practising surveyor draws one beside a road ("Res. for Drain"): his
 * answers of 2026-12-01 through the owner.
 * - The strip's width comes from the old plan or the deed, not the field data, so the surveyor gives it, with where it's from.
 * - The lot runs to the strip's outer edge, at the stakes, so its extent includes the strip.
 * - The fence posts are surveyed on the strip's inner edge, and that line is drawn too: a road side reads as two lines.
 *
 * The lot's two corners on that side become corners worked out from the surveyed ones (construct.ts, kind strip): where the side, carried
 * out by the width, meets the lot's next side. The posts stay surveyed points, and the strip remembers them, so taking the strip off puts
 * the lot back on its posts exactly.
 */
import { stripCornerSchema, withConstructed, type StripCorner } from "./construct";
import { legIndex, lotName, type SurveyDocument } from "./document";
import type { SurveyPoint } from "./parcel";
import type { Finding } from "./qc";

export type Strip = NonNullable<SurveyDocument["strips"]>[number];

/** The most strips a plan holds. */
export const STRIPS_MAX = 40;

/** The words a strip is lettered with when the surveyor gives none, as on his plans. */
export const STRIP_WORDS = "Res. for Drain";

const signedArea = (ring: readonly { e: number; n: number }[]) => ring.reduce((s, p, i) => {
  const q = ring[(i + 1) % ring.length]!;
  return s + (p.e - ring[0]!.e) * (q.n - ring[0]!.n) - (q.e - ring[0]!.e) * (p.n - ring[0]!.n);
}, 0);

/**
 * A free name for a worked-out corner: the post's number with a prime (1'), two when that's taken, and so on. A post numbered in a way a
 * name can't hold (a point or a space in it, or too long) gives what it can of its number, and S1, S2 and on when nothing is left.
 */
export function freeName(doc: SurveyDocument, points: readonly SurveyPoint[], post: string): string {
  const taken = new Set([...points.map((p) => p.pointId.toLowerCase()), ...(doc.constructed ?? []).flatMap((c) => (c.kind === "square" ? [] : [c.name.toLowerCase()]))]);
  const ok = (name: string) => /^[A-Za-z0-9][A-Za-z0-9'/-]*$/.test(name) && name.length <= 12 && !taken.has(name.toLowerCase());
  const base = post.replace(/[^A-Za-z0-9'/-]/g, "").replace(/^[^A-Za-z0-9]+/, "").slice(0, 10);
  if (base) for (let primes = 1; primes <= 12 - base.length; primes++) if (ok(base + "'".repeat(primes))) return base + "'".repeat(primes);
  for (let k = 1; ; k++) if (ok(`S${k}`)) return `S${k}`;
}

/**
 * The plan with a reservation strip along a lot's side between two surveyed posts, or why not. The side must be one lot's, between two of
 * its surveyed corners, and neither of the corners next to it may be worked out already (two strips meeting at one corner aren't drawn).
 */
export function addStrip(doc: SurveyDocument, points: readonly SurveyPoint[], input: { from: string; to: string; m: number; label?: string; source: string }): { document: SurveyDocument; id: string } | { problem: string } {
  if (!(input.m >= 0.01 && input.m <= 20)) return { problem: "Give the strip's width, from 0.01 to 20 metres." };
  if (!input.source.trim()) return { problem: "Say where the width is from: the old plan or the deed." };
  if ((doc.strips ?? []).length >= STRIPS_MAX) return { problem: `The plan holds ${STRIPS_MAX} strips, its most.` };
  const lots = doc.lots.filter((l) => legIndex(l, input.from, input.to) >= 0);
  // A post a strip already ends at is no longer its lot's corner: its strip's corner is. Another lot's strip may end at the same post.
  if (lots.length === 0 && (doc.strips ?? []).some((s) => [s.from, s.to].includes(input.from) || [s.from, s.to].includes(input.to))) return { problem: "A strip already ends at one of those corners: two strips meeting at one corner aren't drawn." };
  if (lots.length === 0) return { problem: "Those two points aren't next to each other on a lot's side." };
  if (lots.length > 1) return { problem: "That side is between two lots: a strip is along a lot's side facing a road." };
  const lot = lots[0]!;
  const made = new Map((doc.constructed ?? []).map((c) => [c.id, c]));
  if (made.has(input.from) || made.has(input.to)) return { problem: "A strip is along a side between two surveyed corners." };
  const byId = new Map(withConstructed(points, doc).map((p) => [p.id, p]));
  const ring = lot.points.map((id) => byId.get(id));
  if (ring.some((p) => !p) || ring.length < 3) return { problem: "The lot is missing a point, so its side can't be carried out." };
  const n = lot.points.length;
  const i = lot.points.indexOf(input.from);
  const j = lot.points.indexOf(input.to);
  // The ring runs from `from` to `to` when `to` is next after it; the lot's inside is to the left of each leg when its area is positive.
  const forward = lot.points[(i + 1) % n] === input.to;
  const insideLeft = signedArea(ring as SurveyPoint[]) > 0;
  // Outward from the lot: to the right of from→to when the inside is to its left, said for each corner looking along to the other.
  const outFrom = (forward === insideLeft ? -1 : 1) * input.m;
  // The lot's next side at each corner, by its surveyed points: a corner of this lot's strip on the far side stands on that side's line,
  // so its post does too (a strip along each of two opposite sides).
  const postOf = new Map((doc.strips ?? []).filter((s) => s.lot === lot.id).flatMap((s) => [[s.corners[0], s.from] as const, [s.corners[1], s.to] as const]));
  const nextOf = (k: number, other: number) => {
    const at = lot.points[(k - 1 + n) % n] === lot.points[other] ? lot.points[(k + 1) % n]! : lot.points[(k - 1 + n) % n]!;
    return postOf.get(at) ?? at;
  };
  const [nextFrom, nextTo] = [nextOf(i, j), nextOf(j, i)];
  if (made.has(nextFrom) || made.has(nextTo)) return { problem: "A corner next to this side is worked out, so the strip's edge can't be carried to it: give the lot its surveyed corners there." };
  const corner = (c: string, along: string, next: string, out: number, name: string): StripCorner => ({ id: crypto.randomUUID(), kind: "strip", name, corner: c, along, next, out });
  const a = corner(input.from, input.to, nextFrom, outFrom, freeName(doc, points, byId.get(input.from)!.pointId));
  const b = corner(input.to, input.from, nextTo, -outFrom, freeName({ ...doc, constructed: [...(doc.constructed ?? []), a] }, points, byId.get(input.to)!.pointId));
  if (!stripCornerSchema.safeParse(a).success || !stripCornerSchema.safeParse(b).success) return { problem: "The strip's corners can't be named from those posts' numbers." };
  const id = `strip-${crypto.randomUUID().slice(0, 8)}`;
  const swap = (p: string) => (p === input.from ? a.id : p === input.to ? b.id : p);
  const next: SurveyDocument = {
    ...doc,
    constructed: [...(doc.constructed ?? []), a, b],
    lots: doc.lots.map((l) => (l.id === lot.id ? { ...l, points: l.points.map(swap) } : l)),
    // A label for the land beside that side stays beside it, now at the strip's edge.
    adjoining: doc.adjoining.map((x) => (x.lot === lot.id ? { ...x, from: swap(x.from), to: swap(x.to) } : x)),
    strips: [...(doc.strips ?? []), { id, lot: lot.id, from: input.from, to: input.to, corners: [a.id, b.id], m: input.m, label: (input.label ?? STRIP_WORDS).trim().slice(0, 40), source: input.source.trim().slice(0, 120) }],
  };
  const all = withConstructed(points, next);
  if (!all.some((p) => p.id === a.id) || !all.some((p) => p.id === b.id)) return { problem: "The strip's edge doesn't meet the lot's next sides: check the lot's corners." };
  return { document: next, id };
}

/**
 * Whether a line the plan draws already runs between a strip's posts (a fence or wall on them): then the strip's inner edge isn't drawn
 * again over it. `shown` says which layers count (the sheet's shown ones; every one in the DXF).
 */
export function postsCovered(doc: Pick<SurveyDocument, "features">, strip: Pick<Strip, "from" | "to">, shown: (layer: SurveyDocument["features"][number]["layer"]) => boolean = () => true): boolean {
  return doc.features.some((f) => {
    if (!shown(f.layer)) return false;
    const n = f.points.length;
    return f.points.some((p, i) => {
      const q = i + 1 < n ? f.points[i + 1] : f.closed && n > 2 ? f.points[0] : undefined;
      return (p === strip.from && q === strip.to) || (p === strip.to && q === strip.from);
    });
  });
}

/** The plan without a strip: the lot back on its surveyed posts, the worked-out corners gone. */
export function removeStrip(doc: SurveyDocument, id: string): SurveyDocument {
  const s = (doc.strips ?? []).find((x) => x.id === id);
  if (!s) return doc;
  const back = new Map([[s.corners[0], s.from], [s.corners[1], s.to]]);
  const rest = (doc.strips ?? []).filter((x) => x.id !== id);
  const constructed = (doc.constructed ?? []).filter((c) => !s.corners.includes(c.id));
  const next: SurveyDocument = {
    ...doc,
    lots: doc.lots.map((l) => (l.id === s.lot ? { ...l, points: l.points.map((p) => back.get(p) ?? p) } : l)),
    adjoining: doc.adjoining.map((x) => (x.lot === s.lot ? { ...x, from: back.get(x.from) ?? x.from, to: back.get(x.to) ?? x.to } : x)),
    strips: rest,
    constructed,
  };
  if (rest.length === 0) delete next.strips;
  if (constructed.length === 0) delete next.constructed;
  return next;
}

/** The plan without the strips of lots that are gone: a strip is along its lot's side, so it goes with the lot. */
export function withoutOrphanStrips(doc: SurveyDocument): SurveyDocument {
  const lots = new Set(doc.lots.map((l) => l.id));
  return (doc.strips ?? []).filter((s) => !lots.has(s.lot)).reduce((d, s) => removeStrip(d, s.id), doc);
}

/** The plan with a strip's width changed: its two worked-out corners carried out by the new width, the same way. */
export function withStripWidth(doc: SurveyDocument, id: string, m: number): SurveyDocument {
  const s = (doc.strips ?? []).find((x) => x.id === id);
  if (!s || !(m >= 0.01 && m <= 20)) return doc;
  return {
    ...doc,
    strips: (doc.strips ?? []).map((x) => (x.id === id ? { ...x, m } : x)),
    constructed: (doc.constructed ?? []).map((c) => (c.kind === "strip" && s.corners.includes(c.id) ? { ...c, out: Math.sign(c.out) * m } : c)),
  };
}

/**
 * The checks on strips: each said (its lot's corners there were worked out from the old plan's or the deed's width, never surveyed), one
 * that can't be drawn stops the plan, and a lot corner worked out any other way stops it too (a lot's corners are surveyed).
 */
export function stripFindings(doc: SurveyDocument, points: readonly SurveyPoint[]): Finding[] {
  const out: Finding[] = [];
  const byId = new Map(points.map((p) => [p.id, p]));
  const num = (id: string) => byId.get(id)?.pointId ?? "?";
  const recipes = new Map((doc.constructed ?? []).map((c) => [c.id, c]));
  const inStrip = new Set((doc.strips ?? []).flatMap((s) => s.corners));
  for (const s of doc.strips ?? []) {
    const lot = doc.lots.find((l) => l.id === s.lot);
    const drawn = lot && s.corners.every((c) => lot.points.includes(c) && byId.has(c)) && legIndex(lot, s.corners[0], s.corners[1]) >= 0;
    if (!drawn) {
      out.push({ code: "STRIP_NOT_DRAWN", severity: "error", message: `A reservation strip along ${num(s.from)} to ${num(s.to)} can't be drawn: its lot, its side or a corner worked out from it is gone.`, target: { kind: "project" }, action: "Remove the strip on the Selected tab and add it again along the lot's side.", blocks: ["export", "approval"] });
      continue;
    }
    if (!s.source.trim()) {
      out.push({ code: "STRIP_NO_SOURCE", severity: "error", message: `The reservation strip along ${num(s.from)} to ${num(s.to)} doesn't say where its width is from.`, target: { kind: "lot", id: lot.id }, detail: "A strip's width is from the old plan or the deed, never the field data.", action: "Select the strip on the plan and say where the width is from.", blocks: ["export", "approval"] });
      continue;
    }
    out.push({
      code: "STRIP_CORNERS",
      severity: "information",
      message: `Lot ${lotName(lot) || "without a label"} runs to the outer edge of its strip along ${num(s.from)} to ${num(s.to)} (${s.label || "a reservation"}), ${s.m.toFixed(2)} m outside the posts, from ${s.source}: its corners ${num(s.corners[0])} and ${num(s.corners[1])} there are worked out from that width, not surveyed.`,
      target: { kind: "lot", id: lot.id },
      detail: "Its extent includes the strip, as your plans give it.",
      action: "Check the width against the old plan or the deed.",
      blocks: [],
    });
  }
  // One drawn by hand (stage 365) is the surveyor's own edit, said with the lot's drawn corners (drawn.ts).
  for (const l of doc.lots)
    for (const id of l.points)
      if (recipes.has(id) && recipes.get(id)!.kind !== "drawn" && !inStrip.has(id))
        out.push({ code: "LOT_CORNER_NOT_SURVEYED", severity: "error", message: `Lot ${lotName(l) || "without a label"} has a corner that wasn't surveyed (${num(id)}).`, target: { kind: "lot", id: l.id }, detail: "A lot's corners are surveyed points, or a reservation strip's edge worked out from them.", action: "Give the lot its surveyed corners on the Lots step.", blocks: ["export", "approval"] });
  return out;
}
