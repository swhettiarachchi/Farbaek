/**
 * What the checks say of points drawn by hand (stage 365, ADR 0373). A line may run anywhere the surveyor puts it, so one is said once and
 * stops nothing. A lot is different: its corners are a boundary, and its area is worked out from them. A lot with a corner nobody surveyed
 * waits for the surveyor's own word before the plan is approved, and asks again when such a corner is moved afterwards.
 *
 * And what an edit did, in words: each lot whose area changed, by how much.
 */
import { drawnByHand, recipeInputs, withConstructed, type DrawnPoint } from "./construct";
import { lotName, type SurveyDocument } from "./document";
import { computeLots } from "./lots";
import type { SurveyPoint } from "./parcel";
import type { Finding } from "./qc";
import { wordAnchors } from "./snap";

/** A short mark of some words: two 32-bit FNV-1a lanes. It tells a changed lot from the one that was confirmed; it isn't a signature. */
export function shortMark(s: string): string {
  const lane = (seed: number) => {
    let h = seed >>> 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  };
  return lane(0x811c9dc5) + lane(0x2b5ad5c3);
}

/** The key the surveyor's word on a lot's drawn corners is kept under: the lot, and where each such corner stands, to the millimetre. */
export function drawnCornersKey(lotId: string, corners: readonly DrawnPoint[]): string {
  return `drawn:${lotId}:${shortMark(corners.map((c) => `${c.id}|${c.e.toFixed(3)}|${c.n.toFixed(3)}`).join("/"))}`;
}

const HOW: Record<DrawnPoint["how"], string> = { placed: "put on the sheet by hand", typed: "its coordinates typed", leg: "from a distance and bearing typed" };
const metres = (v: number) => `${v < 1 ? v.toFixed(3) : v.toFixed(2)} m`;

/** A drawn point in words: its name, how far from the surveyed point it stands in for, or how it was placed. */
export function drawnWords(c: DrawnPoint, points: ReadonlyMap<string, SurveyPoint>): string {
  const of = c.of ? points.get(c.of) : undefined;
  return of ? `${c.name} (${metres(Math.hypot(c.e - of.e, c.n - of.n))} from surveyed point ${of.pointId})` : `${c.name} (${HOW[c.how]})`;
}

const listed = (items: readonly string[], max = 8) => (items.length > max ? `${items.slice(0, max).join(", ")} and ${items.length - max} more` : items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)!}` : (items[0] ?? ""));

export function drawnFindings(doc: SurveyDocument, points: readonly SurveyPoint[]): Finding[] {
  const made = new Map((doc.constructed ?? []).flatMap((c) => (c.kind === "drawn" ? [[c.id, c] as const] : [])));
  if (made.size === 0) return [];
  const surveyed = new Map(points.map((p) => [p.id, p]));
  const out: Finding[] = [];
  const kept = new Set(doc.kept);
  const onLots = new Set<string>();
  // A reservation strip's corner is worked out from the side beside it: a drawn point at that side's end moves the lot as much as one of its own.
  const strip = new Map((doc.constructed ?? []).flatMap((c) => (c.kind === "strip" ? [[c.id, recipeInputs(c)] as const] : [])));
  for (const lot of doc.lots) {
    const corners = [...new Set(lot.points.flatMap((id) => [id, ...(strip.get(id) ?? [])]))].flatMap((id) => made.get(id) ?? []);
    if (corners.length === 0) continue;
    for (const c of corners) onLots.add(c.id);
    const name = `Lot ${lotName(lot) || "without a label"}`;
    const key = drawnCornersKey(lot.id, corners);
    const which = listed(corners.map((c) => c.name));
    if (kept.has(key))
      out.push({ code: "LOT_CORNERS_DRAWN_KEPT", severity: "information", message: `${name}'s ${corners.length === 1 ? "corner" : "corners"} ${which} ${corners.length === 1 ? "isn't" : "aren't"} surveyed, and you said ${corners.length === 1 ? "it's" : "they're"} right as drawn.`, target: { kind: "lot", id: lot.id }, detail: `${listed(corners.map((c) => drawnWords(c, surveyed)), 12)}.`, action: "Nothing to do, unless you want to check again.", blocks: [], keep: { key, kept: true } });
    else
      out.push({
        code: "LOT_CORNERS_DRAWN",
        severity: "professional_review",
        message: `${name} has ${corners.length === 1 ? "a corner" : `${corners.length} corners`} drawn by hand, not surveyed: ${which}.`,
        target: { kind: "lot", id: lot.id },
        detail: `${listed(corners.map((c) => drawnWords(c, surveyed)), 12)}. The lot's bearings, distances and area are worked out from where ${corners.length === 1 ? "it is" : "they are"} drawn.`,
        action: "Check against the field book or the deed. Put the corner back on its surveyed point, correct the point on the Points step, or say it's right as drawn.",
        blocks: ["approval"],
        keep: { key, kept: false },
      });
  }
  const anchors = wordAnchors(doc);
  const rest = [...made.values()].filter((c) => !onLots.has(c.id) && !anchors.has(c.id));
  if (rest.length > 0) {
    const first = doc.features.find((f) => f.points.some((id) => id === rest[0]!.id));
    out.push({
      code: "POINTS_DRAWN_BY_HAND",
      severity: "warning",
      message: rest.length === 1 ? `A point on the plan was drawn by hand, not surveyed: ${rest[0]!.name}.` : `${rest.length} points on the plan were drawn by hand, not surveyed: ${listed(rest.map((c) => c.name))}.`,
      target: first ? { kind: "feature", id: first.id } : { kind: "point", id: rest[0]!.id },
      detail: `${listed(rest.map((c) => drawnWords(c, surveyed)), 12)}.`,
      action: "Check each is where you want it. Survey the point if the plan needs it as a mark.",
      blocks: [],
    });
  }
  return out;
}

/** How many points the plan has drawn by hand, not counting where words start. */
export function drawnCount(doc: SurveyDocument): number {
  const anchors = wordAnchors(doc);
  return drawnByHand(doc).filter((p) => !anchors.has(p.id)).length;
}

/** The smallest change of area said, m²: less is the millimetre a place is kept to. */
const AREA_SAID_M2 = 0.005;

/** Each lot whose area an edit changed, with what it is now: nothing when none did. */
export function areaChanges(before: SurveyDocument, after: SurveyDocument, points: readonly SurveyPoint[]): { id: string; name: string; was: number; now: number }[] {
  if (before.lots === after.lots && before.constructed === after.constructed) return [];
  const areas = (doc: SurveyDocument) => new Map(computeLots(withConstructed(points, doc), doc.lots).lots.map((r) => [r.lot.id, r.parcel?.areaM2 ?? 0]));
  const [was, now] = [areas(before), areas(after)];
  return after.lots.flatMap((l) => {
    const [x, y] = [was.get(l.id), now.get(l.id)];
    return x === undefined || y === undefined || Math.abs(y - x) < AREA_SAID_M2 ? [] : [{ id: l.id, name: lotName(l) || "without a label", was: x, now: y }];
  });
}

/** What an edit did to the areas, in a sentence: "Lot A is 410.00 m² now, 10.00 m² more." Empty when it did nothing to them. */
export function areaWords(before: SurveyDocument, after: SurveyDocument, points: readonly SurveyPoint[]): string {
  const changes = areaChanges(before, after, points);
  if (changes.length === 0) return "";
  const one = (c: (typeof changes)[number]) => `lot ${c.name} is ${c.now.toFixed(2)} m² now, ${Math.abs(c.now - c.was).toFixed(2)} m² ${c.now > c.was ? "more" : "less"}`;
  const said = changes.slice(0, 3).map(one);
  const s = `${said.join("; ")}${changes.length > 3 ? `; and ${changes.length - 3} more lots changed` : ""}.`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}
