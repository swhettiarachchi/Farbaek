/**
 * What the assistant says of changes made by hand, and of the point or line picked on the sheet (stage 365, ADR 0373). Tested rules over
 * the plan as it stands: what changed since it was last saved, which checks came up with it, what is typed on the sheet and so didn't
 * follow the change, and, for one point, what looks wrong with it and why.
 *
 * Nothing here changes the plan. Every figure is worked out from the points' coordinates, as the sheet's own are. A doubt is said with its
 * reason, and what to do about it is the surveyor's.
 */
import { compareDocuments, type Change } from "../compare";
import type { SurveyDocument } from "../document";
import { distance, pointSegmentDistance, selfIntersections, type Point } from "../geometry";
import { refKey, refsOf, sidesOf, sideWords, usesOf } from "../hand-tools";
import { computeLots } from "../lots";
import { allLines, lineOf, linesAt, lineWords, placesOf, type LineRef } from "../manual";
import type { SurveyPoint } from "../parcel";
import type { Finding } from "../qc";
import { wordAnchors } from "../snap";
import type { Answer, AnswerInput } from "./answer";
import { cardinalWords } from "./spoken";

const metres = (v: number) => `${v.toFixed(3)} m`;
const listed = (items: readonly string[], max = 6) => (items.length > max ? `${items.slice(0, max).join(", ")} and ${items.length - max} more` : items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)!}` : (items[0] ?? ""));
const spokenCount = (n: number) => cardinalWords(Math.min(n, 999));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---- What changed ---------------------------------------------------------------------------------------------------------------------

/** The plan as it was last saved (or opened, where nothing is saved), with what its checks said then. */
export interface Before {
  doc: SurveyDocument;
  findings: readonly Finding[];
}

const keyOf = (f: Finding) => `${f.code}|${f.target.kind}|${f.target.id ?? ""}`;

/** The checks that came up since, and the ones that are gone, whatever they stop. */
export function checksSince(before: readonly Finding[], now: readonly Finding[]): { raised: Finding[]; cleared: Finding[] } {
  const [was, is] = [new Set(before.map(keyOf)), new Set(now.map(keyOf))];
  return { raised: now.filter((f) => f.severity !== "information" && !was.has(keyOf(f))), cleared: before.filter((f) => f.severity !== "information" && !is.has(keyOf(f))) };
}

/** Words with a measure typed in them: "12.50 m", "20 ft wide", "45°30'". A name with a number in it ("Plan No. 12", "B3") isn't one. */
const MEASURE = /\d[\d.,]*\s*(?:m|mm|cm|km|ft|feet|foot|metres?|meters?|links?|perches|perch|sq|m²|ha)\b|\d+\s*°|\d+(?:\.\d+)?\s*['"′″](?:\s|$)/i;

/** How near a changed line a typed word has to stand for its figure to be about that line, in millimetres of paper. */
const BESIDE_MM = 15;

/** Every line of the plan as its sides on the ground, by which line it is. */
function sidesByLine(doc: SurveyDocument, points: readonly SurveyPoint[]): Map<string, [Point, Point][]> {
  const places = placesOf(doc, points);
  const out = new Map<string, [Point, Point][]>();
  for (const ref of allLines(doc)) {
    const line = lineOf(doc, ref);
    if (!line) continue;
    const at = line.list.map((id) => places.get(id));
    const sides: [Point, Point][] = [];
    for (let k = 0; k + 1 < at.length; k++) if (at[k] && at[k + 1]) sides.push([at[k]!, at[k + 1]!]);
    if (line.closed && at.length > 2 && at[0] && at.at(-1)) sides.push([at.at(-1)!, at[0]!]);
    out.set(refKey(ref), sides);
  }
  return out;
}

const sideKey = ([a, b]: [Point, Point]) => {
  const ends = [`${a.e.toFixed(3)},${a.n.toFixed(3)}`, `${b.e.toFixed(3)},${b.n.toFixed(3)}`].sort();
  return ends.join("|");
};

/**
 * Typed words with a measure in them beside a side that isn't where it was: the sheet's own figures follow their points, and words don't.
 * Only words that stood there before the change are said; ones typed since were typed for the line as it is.
 */
export function typedMeasuresBeside(before: SurveyDocument, now: SurveyDocument, points: readonly SurveyPoint[], scale: number | null): string[] {
  const words = (now.texts ?? []).filter((t) => MEASURE.test(t.text) && (before.texts ?? []).some((x) => x.id === t.id && x.text === t.text));
  if (words.length === 0) return [];
  const [was, is] = [sidesByLine(before, points), sidesByLine(now, points)];
  const moved: [Point, Point][] = [];
  for (const [key, sides] of was) {
    const kept = new Set((is.get(key) ?? []).map(sideKey));
    moved.push(...sides.filter((s) => !kept.has(sideKey(s))));
  }
  if (moved.length === 0) return [];
  const reach = (BESIDE_MM * (scale ?? 500)) / 1000;
  const places = placesOf(before, points);
  return words
    .filter((t) => {
      const a = places.get(t.at);
      if (!a) return false;
      const b = t.along ? places.get(t.along) : undefined;
      const at = b ? { e: (a.e + b.e) / 2, n: (a.n + b.n) / 2 } : a;
      return moved.some(([x, y]) => pointSegmentDistance(at, x, y) <= reach);
    })
    .map((t) => t.text.trim());
}

/** What changed by hand since the plan was saved, what the checks say of it, and what didn't follow. */
export function changesAnswer(input: AnswerInput): Answer {
  const title = "What you changed";
  const before = input.before ?? null;
  if (!before) return { title, rows: [], note: "There's no earlier state of this plan to set it beside.", speak: "There's nothing to compare the plan with." };
  const changes: Change[] = compareDocuments(before.doc, input.doc, input.points);
  if (changes.length === 0)
    return {
      title,
      rows: [],
      note: "Nothing has changed since the plan was last saved. Each saved version can be set beside the one before it on the History step.",
      speak: "Nothing has changed since the plan was last saved.",
      go: { step: "history", label: "Open the versions" },
    };
  const { raised, cleared } = checksSince(before.findings, input.findings);
  const typed = typedMeasuresBeside(before.doc, input.doc, input.points, input.scale);
  const rows: [string, string][] = changes.slice(0, 10).map((c): [string, string] => [c.area, c.text]);
  if (changes.length > 10) rows.push(["And", `${changes.length - 10} more changes`]);
  for (const f of raised.slice(0, 6)) rows.push([f.blocks.includes("export") ? "Now marks the print" : f.blocks.includes("approval") ? "Now holds approval" : "To look at", f.message]);
  if (raised.length > 6) rows.push(["And", `${raised.length - 6} more on the Check step`]);
  if (typed.length > 0) rows.push(["Didn't follow", `${listed(typed.map((t) => `"${t}"`))} ${typed.length === 1 ? "is words" : "are words"} typed beside a line that changed. Check ${typed.length === 1 ? "its figure" : "their figures"}.`]);
  const bad = raised.length + (typed.length > 0 ? 1 : 0);
  const settled = cleared.length > 0 ? ` ${cleared.length === 1 ? "One check is" : `${capital(spokenCount(cleared.length))} checks are`} settled by it.` : "";
  return {
    title,
    rows,
    note: `${changes.length === 1 ? "One change" : `${changes.length} changes`} since the plan was last saved.${settled} Every bearing, distance and area on the sheet is worked out again from where the points are now, so ${bad === 0 ? "nothing needs updating by hand, and no check came up." : "only what is listed above needs you."} The survey's own points haven't moved.`,
    speak: bad === 0 ? `${changes.length === 1 ? "One change" : `${capital(spokenCount(changes.length))} changes`}, and nothing came up.` : `${bad === 1 ? "One thing came up" : `${capital(spokenCount(bad))} things came up`} with your changes; ${bad === 1 ? "it's" : "they're"} on the screen.`,
    ...(raised.length > 0 ? { go: { step: "check" as const, label: "Open the checks" } } : {}),
  };
}

// ---- The point or line picked ---------------------------------------------------------------------------------------------------------

/** A corner sharper than this turns back on itself: far likelier a wrong point, or the right points in the wrong order. */
const TURNS_BACK_DEG = 12;
/** Nearer than this, two points are probably one mark observed twice. */
const SAME_MARK_M = 0.1;
/** A point this many times farther from its neighbour than points usually are, and at least this far, stands apart. */
const APART_TIMES = 8;
const APART_MIN_M = 30;

const angleAt = (a: Point, v: Point, b: Point): number | null => {
  const [x, y] = [distance(v, a), distance(v, b)];
  if (x < 0.02 || y < 0.02) return null;
  const cos = ((a.e - v.e) * (b.e - v.e) + (a.n - v.n) * (b.n - v.n)) / (x * y);
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
};

const crosses = (ring: readonly Point[]): boolean => selfIntersections(ring).length > 0;

export interface Doubt {
  /** What looks wrong, as a sentence. */
  text: string;
  /** What would settle it, as a sentence. */
  do: string;
}

/**
 * What looks wrong with one point, by rules a surveyor could check with a pencil: two marks in one place, one far from all the others, a
 * line that turns back on itself there, a boundary that stops crossing itself once the point changes places with its neighbour or leaves,
 * and the checks that name it. Empty when nothing does, which isn't a proof that its coordinates are right.
 */
export function pointDoubts(doc: SurveyDocument, points: readonly SurveyPoint[], id: string, findings: readonly Finding[]): Doubt[] {
  const places = placesOf(doc, points);
  const p = places.get(id);
  if (!p) return [];
  const out: Doubt[] = [];
  const anchors = wordAnchors(doc);
  const others = [...places.values()].filter((x) => x.id !== id && !anchors.has(x.id));
  const near = others.map((x) => ({ x, d: distance(p, x) })).sort((a, b) => a.d - b.d)[0];
  const drawn = (doc.constructed ?? []).some((c) => c.id === id && c.kind === "drawn");
  if (near && near.d < SAME_MARK_M) out.push({ text: `It stands ${(near.d * 1000).toFixed(0)} mm from point ${near.x.pointId}: the two are probably one mark.`, do: "Use one of them in every line that meets there." });
  if (near && !anchors.has(id) && others.length >= 5) {
    const apart = others
      .map((x) => Math.min(...others.filter((y) => y !== x).map((y) => distance(x, y))))
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    const usual = apart[Math.floor(apart.length / 2)] ?? 0;
    if (near.d > Math.max(APART_MIN_M, APART_TIMES * usual)) out.push({ text: `It stands ${near.d.toFixed(1)} m from the nearest other point, where points here are usually about ${usual.toFixed(1)} m apart.`, do: drawn ? "Check its coordinates." : "Check its coordinates against the field book: a digit may be wrong." });
  }
  for (const ref of linesAt(doc, id)) {
    const line = lineOf(doc, ref);
    if (!line) continue;
    const n = line.list.length;
    const name = lineWords(doc, ref);
    for (let k = 0; k < n; k++) {
      if (line.list[k] !== id) continue;
      const [a, b] = line.closed ? [line.list[(k + n - 1) % n]!, line.list[(k + 1) % n]!] : [line.list[k - 1], line.list[k + 1]];
      const [pa, pb] = [a ? places.get(a) : undefined, b ? places.get(b) : undefined];
      if (!pa || !pb || pa.id === pb.id) continue;
      const angle = angleAt(pa, p, pb);
      if (angle !== null && angle < TURNS_BACK_DEG) out.push({ text: `${capital(name)} turns back on itself here: from ${pa.pointId} to ${p.pointId} and back to ${pb.pointId}, ${angle.toFixed(1)}° between them.`, do: "Check whether this point belongs in the line, and at this place in it." });
    }
    if (!line.closed || n < 4) continue;
    const ring = line.list.flatMap((x) => places.get(x) ?? []);
    if (ring.length !== n || !crosses(ring)) continue;
    const k = line.list.indexOf(id);
    const swapped = (j: number) => {
      const r = [...ring];
      [r[k], r[j]] = [r[j]!, r[k]!];
      return r;
    };
    const [next, prev] = [(k + 1) % n, (k + n - 1) % n];
    const swap = !crosses(swapped(next)) ? next : !crosses(swapped(prev)) ? prev : null;
    if (swap !== null) out.push({ text: `${capital(name)} crosses itself. With ${p.pointId} and ${ring[swap]!.pointId} the other way round it doesn't.`, do: "Check the order of the two against the field book." });
    else if (!crosses(ring.filter((_, j) => j !== k))) out.push({ text: `${capital(name)} crosses itself. Without ${p.pointId} it doesn't.`, do: "Check whether this point belongs in it." });
  }
  // The plan's own checks that name this point, said once.
  for (const f of findings) if (f.target.kind === "point" && f.target.id === id && f.severity !== "information" && f.code !== "POINTS_DRAWN_BY_HAND" && !(near && near.d < SAME_MARK_M && f.code.startsWith("POINTS_NEAR"))) out.push({ text: f.message, do: f.action });
  return out;
}

function pointAnswer(input: AnswerInput, id: string): Answer {
  const { doc, points } = input;
  const places = placesOf(doc, points);
  const p = places.get(id);
  if (!p) return nothingPicked("That point isn't on the plan any more.");
  const made = (doc.constructed ?? []).find((c) => c.id === id);
  const drawn = made?.kind === "drawn" ? made : null;
  const of = drawn?.of ? points.find((x) => x.id === drawn.of) : undefined;
  const doubts = pointDoubts(doc, points, id, input.findings);
  const uses = usesOf(doc, id);
  const rows: [string, string][] = [
    ["What it is", made ? (drawn ? (of ? `Drawn by hand, in place of surveyed point ${of.pointId}, ${metres(distance(p, of))} from it` : "Drawn by hand, not surveyed") : "Worked out from other points, not surveyed") : `A surveyed point${p.code ? `, coded ${p.code}` : ""}`],
    ["Northing", p.n.toFixed(3)],
    ["Easting", p.e.toFixed(3)],
    ["Used by", uses.length > 0 ? listed(uses.map((u) => u.words)) : "Nothing on the plan"],
  ];
  for (const d of doubts.slice(0, 6)) rows.push(["Look at", `${d.text} ${d.do}`]);
  const fix = made
    ? "Drag it on the sheet, or type its coordinates on the Selected tab."
    : "A surveyed point is the survey's record, so it is corrected on the Points step, with the reason kept beside the surveyed value. To move a corner on this plan only, drag it: a point drawn by hand takes its place, and the surveyed one stays.";
  return {
    title: `Point ${p.pointId}`,
    rows,
    note: `${doubts.length === 0 ? "Nothing here looks wrong with it: no other mark in the same place, no line turning back at it, and no check that names it. Whether its coordinates are right is for your field book." : `${doubts.length === 1 ? "One thing looks" : `${doubts.length} things look`} wrong with it.`} ${fix}`,
    speak: doubts.length === 0 ? "Nothing looks wrong with that point." : `${doubts.length === 1 ? "One thing looks" : `${capital(spokenCount(doubts.length))} things look`} wrong with that point; ${doubts.length === 1 ? "it's" : "they're"} on the screen.`,
    ...(made ? {} : { go: { step: "points" as const, label: "Open the Points step" } }),
  };
}

function lineAnswer(input: AnswerInput, ref: LineRef, leg: number | null): Answer {
  const { doc, points } = input;
  const sides = sidesOf(doc, points, ref);
  const name = capital(lineWords(doc, ref));
  if (sides.length === 0) return { title: name, rows: [], note: "It has no sides yet: its points aren't in the survey.", speak: "It has no sides yet." };
  const chosen = leg === null ? sides : sides.filter((s) => s.leg === leg);
  const shown = chosen.length > 0 ? chosen : sides;
  const places = placesOf(doc, points);
  const rows = shown.slice(0, 14).map((s): [string, string] => [`${s.from.name} to ${s.to.name}`, `${sideWords(places.get(s.from.id)!, places.get(s.to.id)!)}${s.curved ? ", the chord of a curve" : ""}`]);
  if (shown.length > 14) rows.push(["And", `${shown.length - 14} more sides`]);
  if (shown.length > 1) rows.push([ref.owner === "lot" || lineOf(doc, ref)?.closed ? "Around it" : "In all", metres(shown.reduce((s, x) => s + x.distance, 0))]);
  if (ref.owner === "lot" && shown === sides) {
    const r = computeLots([...places.values()], doc.lots).lots.find((x) => x.lot.id === ref.id);
    if (r?.parcel && r.parcel.crossings.length === 0) rows.push(["Area", `${r.parcel.areaM2.toFixed(2)} m²`]);
  }
  const ends = [...new Map(shown.flatMap((s) => [[s.from.id, s.from.name] as const, [s.to.id, s.to.name] as const]))];
  const kinds = new Map((doc.constructed ?? []).map((c) => [c.id, c.kind]));
  const byHand = ends.filter(([id]) => kinds.get(id) === "drawn").map(([, n]) => n);
  const worked = ends.filter(([id]) => kinds.has(id) && kinds.get(id) !== "drawn").map(([, n]) => n);
  const from = byHand.length === 0 && worked.length === 0 ? "Worked out from surveyed points only." : [byHand.length > 0 ? `${listed(byHand)} ${byHand.length === 1 ? "is" : "are"} drawn by hand, not surveyed` : "", worked.length > 0 ? `${listed(worked)} ${worked.length === 1 ? "is" : "are"} worked out from other points` : ""].filter(Boolean).join(", and ").replace(/^./, (c) => c.toUpperCase()).concat(". The other ends are surveyed.");
  return {
    title: leg !== null && shown.length === 1 ? `A side of ${lineWords(doc, ref)}` : name,
    rows,
    note: `${ends.length === byHand.length + worked.length ? from.replace(" The other ends are surveyed.", " None of its ends is surveyed.") : from} Lengths are grid distances, and bearings are from grid north.`,
    speak: "Its lengths and bearings are on the screen.",
  };
}

const nothingPicked = (note: string): Answer => ({ title: "What's picked", rows: [], note, speak: note });

/** The point or line the surveyor picked on the sheet, or named: what it is, its figures, and what looks wrong with it. */
export function pickedAnswer(input: AnswerInput, entity: string | null): Answer {
  if (!entity) return nothingPicked("Nothing is picked. Tap a point or a line on the sheet, then ask again.");
  const [kind, id = "", leg] = entity.split(":");
  if (kind === "pt" || kind === "mark") return pointAnswer(input, id);
  const ref = refsOf(input.doc, entity)[0];
  if (ref) return lineAnswer(input, ref, kind === "leg" && leg !== undefined ? Number(leg) : null);
  if (kind === "dim") {
    const d = (input.doc.dimensions ?? []).find((x) => x.id === id);
    const places = placesOf(input.doc, input.points);
    const [a, b] = [d ? places.get(d.from) : undefined, d ? places.get(d.to) : undefined];
    if (a && b) return { title: "The dimension line", rows: [[`${a.pointId} to ${b.pointId}`, sideWords(a, b)]], note: "It measures between its two points, so it follows them.", speak: "Its length is on the screen." };
  }
  return nothingPicked("What's picked has no measurements of its own. Tap a point or a line on the sheet, then ask again.");
}
