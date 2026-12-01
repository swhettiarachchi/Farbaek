/**
 * An independent check of the plan against the sketch (stage 263, ADR 0271). After the sketch is read and its drawing put on the plan,
 * the photos go to a model once more with a different task: not to read the sketch, but to say, for each line, outline and lot the plan
 * now draws (by its point numbers), whether the sketch draws it so, and which lines the sketch draws that the plan doesn't. Asking about
 * a given line is a narrower question than reading a whole sketch, and catches what the reads agreed on wrongly.
 *
 * The check never changes the plan. Its verdicts are kept with the sketch's record (written only by reading, never from the browser),
 * against the numbers that were checked: a line changed since then has no verdict. A doubt is a warning beside the item, which the
 * surveyor answers by confirming or correcting the item, as for anything the sketch drew; a line the check found missing is a warning
 * until the plan draws it. Point numbers are text, matched as the sketch's are; the check has no place for a position or a length.
 */
import { z } from "zod";
import type { SurveyDocument } from "../document";
import { drawnPointIds, lotName } from "../document";
import { codeOf, entryFor, lookupCode } from "../codes";
import { modelName } from "../../billing/model-names";
import { numberKey } from "./corrected";
import type { SurveyPoint } from "../parcel";
import type { Finding } from "../qc";
import { CHECK_CLITCH_KINDS, CHECK_CLITCH_SIDES, CHECK_LIMITS, CHECK_MARKS, type SketchCheck } from "./check-record";
import { landRings, neighbourCut } from "./neighbours";
import { otherShotTwins } from "./other-shot";
import type { InkItem } from "./ink";
import { interpretDocument } from "./findings";
import { ONE_MARK_M } from "./interpret";
import type { SketchInk } from "./check-record";

export { CHECK_LIMITS, sketchCheckSchema, type SketchCheck } from "./check-record";

/** One thing the plan draws, as the check is asked about it. */
export interface CheckItem {
  /** What it is on the plan: feature:…, lot:…, or road:…#a and road:…#b for a road's two edges. */
  key: string;
  kind: "line" | "outline" | "lot";
  /** Point numbers in order; "corner" where a line turns a square corner that wasn't surveyed (ADR 0270). */
  points: string[];
  label: string;
}

/** What the plan draws, by point numbers, for the check: its lots, then its lines and outlines. Items missing a point are left out. */
export function checkItems(doc: SurveyDocument, points: readonly SurveyPoint[]): CheckItem[] {
  const num = new Map(points.map((p) => [p.id, p.pointId]));
  // A square corner as the sketch's word for it; a meeting or an offset by the name the surveyor gave it.
  const made = new Map((doc.constructed ?? []).map((c) => [c.id, c.kind === "square" ? "corner" : c.name]));
  // A lot's corner at a reservation strip's edge (stage 336) as the post the sketch numbers there: the sketch draws the posts.
  for (const s of doc.strips ?? []) {
    const [a, b] = [num.get(s.from), num.get(s.to)];
    if (a !== undefined) made.set(s.corners[0], a);
    if (b !== undefined) made.set(s.corners[1], b);
  }
  const numbers = (ids: readonly string[]) => {
    const out = ids.map((id) => made.get(id) ?? num.get(id));
    return out.every((x): x is string => typeof x === "string") ? out : null;
  };
  const items: CheckItem[] = [];
  for (const l of doc.lots) {
    const ns = numbers(l.points);
    if (ns && ns.length >= 3) items.push({ key: `lot:${l.id}`, kind: "lot", points: ns, label: lotName(l) ? `Lot ${lotName(l)}` : "" });
  }
  for (const f of doc.features) {
    const ns = numbers(f.points);
    if (ns && ns.length >= 2) items.push({ key: `feature:${f.id}`, kind: f.closed ? "outline" : "line", points: ns, label: f.code.trim() });
  }
  // A road's two edges: lines the sketch draws, which would otherwise come back as missing.
  for (const r of doc.roads)
    for (const [side, edge] of [["a", r.edgeA], ["b", r.edgeB]] as const) {
      const ns = numbers(edge);
      if (ns && ns.length >= 2) items.push({ key: `road:${r.id}#${side}`, kind: "line", points: ns, label: r.name.trim() });
    }
  return items.slice(0, CHECK_LIMITS.items);
}

/** The check's answer, as the model gives it. */
export const SketchCheckOutput = z.object({
  items: z
    .array(
      z.object({
        item: z.number().describe("The item's number in the plan's list"),
        verdict: z.enum(["drawn", "not_drawn", "unsure"]).describe("drawn: the sketch draws this line through these numbers, every leg; not_drawn: it doesn't join them so; unsure: the photo can't tell"),
        note: z.string().describe("For not_drawn or unsure: which leg, by point numbers, and what the sketch draws instead. Empty for drawn."),
        written: z
          .string()
          .optional()
          .describe("The writing along this line on the sketch, read letter by letter by its strokes, exactly as written (MW, WF), or empty when nothing is written along it"),
        clitches: z
          .array(z.object({ kind: z.enum(CHECK_CLITCH_KINDS), side: z.enum(CHECK_CLITCH_SIDES) }))
          .optional()
          .describe("Every S-shaped mark drawn on this line: full (the whole S across it) or half (half an S on one side); for a half, the side of the land being surveyed it's on (inside or outside); for a whole S on a wall drawn as two strokes, outside, inside or across for the stroke it's on. Empty when there are none"),
      }),
    )
    .describe("A verdict for every item in the plan's list"),
  missing: z
    .array(
      z.object({
        image: z.number().describe("Which photo, counting from 0"),
        points: z.array(z.string()).describe("The point numbers written along the line, in order, as written"),
        label: z.string().describe("Writing along it, as written, or empty"),
      }),
    )
    .describe("Lines the sketch clearly draws between numbered points that no item in the plan's list covers"),
  places: z
    .array(
      z.object({
        place: z.number().describe("The place's number in the list of places"),
        seen: z
          .enum(["number", "other_number", "mark", "nothing", "unsure"])
          .describe("number: that point's own number is written at a mark there; other_number: a different number is written there; mark: a corner, post or mark is drawn there but its number can't be read; nothing: nothing is drawn there; unsure: the photo can't tell"),
        written: z.string().describe("For other_number: the number written there, exactly as written. Empty otherwise."),
        note: z.string().describe("For other_number, mark, nothing or unsure: what is there, in a few words. Empty for number."),
        mark: z
          .enum(CHECK_MARKS)
          .optional()
          .describe("What is drawn at the point itself: box (a small square, a post), box_dot (a small square with a dot inside), circle, other, none, or unsure"),
        markWriting: z.string().optional().describe("Writing beside that mark (EP, BS, CP), exactly as written, or empty"),
      }),
    )
    .describe("For every place in the list: what the sketch has there"),
  writings: z
    .array(
      z.object({
        closeUp: z.string().describe("The close-up of the pair where the writing stands the right way up (C3)"),
        written: z.string().describe("The writing there, read letter by letter by its strokes, exactly as written (MW, WF), or empty when it can't be read"),
      }),
    )
    .optional()
    .describe("For each pair of close-ups of writing along a line: the one where the writing stands the right way up, and what it says. Leave a pair out when you can't tell which way up it is"),
});
export type SketchCheckAnswer = z.infer<typeof SketchCheckOutput>;
/** A check's answer as Farbaek takes it: one from before the places (stage 315) has none. */
export type SketchCheckReply = Omit<SketchCheckAnswer, "places"> & { places?: SketchCheckAnswer["places"] };

/**
 * The model's answer made safe to keep: a verdict for an item that wasn't asked about, or a second one for the same item, is dropped; a
 * missing line on a photo that wasn't sent, with fewer than two numbers, or with invisible characters, is dropped. Notes and labels are
 * trimmed and cut to their limits. Nothing else is taken from it.
 */
export function acceptCheck(
  answer: SketchCheckReply,
  items: readonly CheckItem[],
  files: readonly string[],
  model: string,
  at: Date,
  clean: (s: string, max: number) => string,
  invisible: (s: string) => boolean,
  places: readonly { point: string; image: number; x: number; y: number; used?: boolean }[] = [],
  /**
   * The close-ups as sent, in order (C1 first): writing read the right way up counts only in a strip turned along that item's own line,
   * and each pair (one writing place) once (stage 349).
   */
  closeUps: readonly { key?: string; turned?: string; of?: number; x?: number; y?: number }[] = [],
): SketchCheck {
  // Each item's writing places, in the order sent, and what the check read the right way up at each: the first answer for a pair stands.
  const placesOf = new Map<string, string[]>();
  for (const c of closeUps) {
    if (!c.key || !c.turned) continue;
    const list = placesOf.get(c.key) ?? [];
    const at = `${c.of}|${c.x}|${c.y}`;
    if (!list.includes(at)) list.push(at);
    placesOf.set(c.key, list);
  }
  const readAt = new Map<string, string>();
  for (const w of answer.writings ?? []) {
    const named = /^C([1-9]\d{0,2})$/.exec(w.closeUp.trim());
    const strip = named ? closeUps[Number(named[1]) - 1] : undefined;
    if (!strip?.key || !strip.turned) continue;
    const slot = `${strip.key}#${strip.of}|${strip.x}|${strip.y}`;
    const read = invisible(clean(w.written, 120)) ? "" : clean(w.written, 120);
    // A pair answered two ways (one strip read one way, the other another) says neither (review of stage 349).
    readAt.set(slot, readAt.has(slot) && readAt.get(slot) !== read ? "" : read);
  }
  const uprightsOf = (key: string): string[] | null => {
    const list = (placesOf.get(key) ?? []).slice(0, 4).map((at) => readAt.get(`${key}#${at}`) ?? "");
    return list.some(Boolean) ? list : null;
  };
  const seen = new Set<number>();
  const verdicts: SketchCheck["items"] = [];
  for (const v of answer.items) {
    if (!Number.isInteger(v.item) || v.item < 0 || v.item >= items.length || seen.has(v.item)) continue;
    seen.add(v.item);
    const it = items[v.item]!;
    const folded = clean(v.note, CHECK_LIMITS.note);
    const note = v.verdict === "drawn" || invisible(folded) ? "" : folded;
    const written = clean(v.written ?? "", 120);
    const clitches = (v.clitches ?? []).filter((c) => (CHECK_CLITCH_KINDS as readonly string[]).includes(c.kind) && (CHECK_CLITCH_SIDES as readonly string[]).includes(c.side)).slice(0, 6);
    const uprights = uprightsOf(it.key);
    verdicts.push({ key: it.key, points: it.points, verdict: v.verdict, note, ...(v.written !== undefined && !invisible(written) ? { written } : {}), ...(uprights ? { uprights } : {}), ...(v.clitches !== undefined ? { clitches } : {}) });
  }
  const missing: SketchCheck["missing"] = [];
  for (const m of answer.missing) {
    if (missing.length >= CHECK_LIMITS.missing || !Number.isInteger(m.image) || m.image < 0 || m.image >= files.length) continue;
    const ps = m.points.map((p) => clean(p, 32)).filter(Boolean);
    const label = clean(m.label, 120);
    if (ps.some(invisible) || invisible(label)) continue;
    if (ps.length < 2 || ps.length > 60) continue;
    missing.push({ file: files[m.image]!, points: ps, label });
  }
  // What the sketch has at each place asked about (stage 315): one answer a place, on a photo that was sent.
  const seenAt = new Set<number>();
  const placeVerdicts: NonNullable<SketchCheck["places"]> = [];
  for (const v of answer.places ?? []) {
    if (!Number.isInteger(v.place) || v.place < 0 || v.place >= places.length || seenAt.has(v.place) || placeVerdicts.length >= CHECK_LIMITS.places) continue;
    const p = places[v.place]!;
    if (!Number.isInteger(p.image) || p.image < 0 || p.image >= files.length) continue;
    seenAt.add(v.place);
    const other = v.seen === "other_number" ? clean(v.written, 32) : "";
    const seen = v.seen !== "other_number" ? v.seen : !other ? "mark" : numberKey(other) === numberKey(p.point) ? "number" : "other_number";
    const written = seen === "other_number" ? other : "";
    const note = seen === "number" ? "" : clean(v.note, CHECK_LIMITS.note);
    if (invisible(written) || invisible(note)) continue;
    const mark = v.mark && (CHECK_MARKS as readonly string[]).includes(v.mark) ? { mark: v.mark } : {};
    const markWriting = clean(v.markWriting ?? "", 32);
    placeVerdicts.push({ point: p.point, file: files[p.image]!, x: p.x, y: p.y, seen, written, note, ...(p.used !== undefined ? { used: p.used } : {}), ...mark, ...(markWriting && !invisible(markWriting) ? { markWriting } : {}) });
  }
  return { model: clean(model, 80), at: at.toISOString(), items: verdicts, missing, ...(places.length > 0 ? { places: placeVerdicts } : {}) };
}

/** Whether a line through these numbers, in order, is on the plan: as one of its items' runs of consecutive numbers, either way round. */
/**
 * Whether a line by point numbers is a neighbour's, all of it or beyond the part the plan draws (stage 336, ADR 0339): its legs the plan
 * draws or the reading left off as a neighbour's, or the rule in neighbours.ts says so from where its points are.
 */
function neighbourLine(doc: SurveyDocument, points: readonly SurveyPoint[], items: readonly CheckItem[]): (numbers: readonly string[]) => boolean {
  const leg = (a: string, b: string) => [a, b].sort().join("|");
  const left = new Set((doc.sketch?.neighbours ?? []).flatMap((l) => l.points.slice(0, -1).map((p, i) => leg(p, l.points[i + 1]!))));
  const rings = landRings(doc, points);
  const byNumber = new Map<string, SurveyPoint | null>();
  for (const p of points) byNumber.set(p.pointId, byNumber.has(p.pointId) ? null : p);
  return (numbers) => {
    const real = numbers.filter((n) => n !== "corner");
    if (real.length < 2) return false;
    const legs = real.slice(0, -1).map((p, i) => leg(p, real[i + 1]!));
    if (left.size > 0 && legs.every((l, i) => left.has(l) || onPlan([real[i]!, real[i + 1]!], items))) return true;
    const pts = real.map((n) => byNumber.get(n));
    if (!pts.every((q): q is SurveyPoint => Boolean(q))) return false;
    const cut = neighbourCut(pts, rings);
    return cut !== null && (cut.drop || onPlan(real.slice(cut.keep[0], cut.keep[1] + 1), items));
  };
}

function onPlan(numbers: readonly string[], items: readonly CheckItem[]): boolean {
  const legs = (ps: readonly string[], closed: boolean) => {
    const out = new Set<string>();
    const real = ps.filter((p) => p !== "corner");
    for (let i = 0; i + 1 < real.length; i++) out.add([real[i], real[i + 1]].sort().join("|"));
    if (closed && real.length > 2) out.add([real.at(-1), real[0]].sort().join("|"));
    return out;
  };
  const have = new Set(items.flatMap((it) => [...legs(it.points, it.kind !== "line")]));
  return [...legs(numbers, false)].every((k) => have.has(k));
}

/**
 * The check's findings, from what the plan draws now: a doubt beside each item it doubted whose numbers haven't changed since and that
 * the surveyor hasn't confirmed; each line it found missing that the plan still doesn't draw; and one line saying the check was made.
 * None holds anything back: a doubted item drawn from the sketch already waits for the surveyor's confirmation.
 */
export function sketchCheckFindings(doc: SurveyDocument, points: readonly SurveyPoint[]): Finding[] {
  const sketch = doc.sketch as { check?: SketchCheck; crossCheck?: SketchCheck } | null;
  if (!sketch?.check && !sketch?.crossCheck) return [];
  // The second check, by another company's model (stage 339, ADR 0342), says only what the first didn't: one card a doubt.
  const said = new Set<string>();
  return [
    ...(sketch.check ? checkFindings(doc, points, sketch.check, { prefix: "check", by: "an independent check of the sketch", short: "an independent check", said, primary: true }) : []),
    ...(sketch.crossCheck ? checkFindings(doc, points, sketch.crossCheck, { prefix: "xcheck", by: `a second check of the sketch by ${modelName(sketch.crossCheck.model)}`, short: `a second check by ${modelName(sketch.crossCheck.model)}`, said, primary: false }) : []),
  ];
}

/** The plan's lines drawn from the sketch photos that wait for the surveyor, as the check is asked about them. */
function waitingLines(doc: SurveyDocument, points: readonly SurveyPoint[]): CheckItem[] {
  return checkItems(doc, points).filter((it) => {
    const mark = doc.provenance[it.key];
    return it.key.startsWith("feature:") && mark?.source === "ai_photo" && !mark.reviewed;
  });
}

/** The sketch's line styles drawn as one straight stroke between its points, or two (a wall), with or without marks along it. */
const STRAIGHT_STROKES: readonly string[] = ["single", "double", "hatched", "crossed"];

/**
 * The lines the ink check measures (stage 347, ADR 0349): the plan's lines drawn from the sketch photos that wait for the surveyor. Lots,
 * roads and anything the surveyor drew or confirmed aren't: the surveyor has looked at those. Nor a line drawn dashed, curved or in a way
 * the reader couldn't name, nor one with a curve on the plan: their ink doesn't run straight and unbroken between the points, so bare
 * paper along the straight way says nothing.
 */
export function inkItems(doc: SurveyDocument, points: readonly SurveyPoint[]): InkItem[] {
  const interpretation = interpretDocument(doc, points);
  const drawing = doc.sketch?.drawing;
  if (!interpretation || !drawing) return [];
  return waitingLines(doc, points).flatMap((it) => {
    const id = it.key.slice("feature:".length);
    const feature = doc.features.find((f) => f.id === id);
    const from = interpretation.proposals.find((p) => p.kind === "line" && p.id === id)?.from ?? [];
    const styles = from.map((l) => drawing.lines.find((x) => x.id === l)?.style);
    const straight = from.length > 0 && styles.every((s) => s !== undefined && STRAIGHT_STROKES.includes(s));
    return feature && !feature.dashed && !feature.arcs?.length && straight ? [{ key: it.key, kind: it.kind, points: it.points }] : [];
  });
}

/** The ink record's measure of an item, when it was measured through the same numbers in the same order. */
function inkOf(ink: SketchInk | undefined, key: string, pts: readonly string[]): SketchInk["items"][number] | null {
  const it = ink?.items.find((x) => x.key === key);
  return it && it.points.length === pts.length && it.points.every((x, i) => x === pts[i]) ? it : null;
}

/**
 * Whether the ink check finds a pen line along the whole of an item (stage 347): every segment ink, with both ends where their numbers are
 * read written and clear of every other point on the photo. Then a check that doesn't find it drawn has missed what the photo shows. Never
 * when another surveyed point is within one mark of an end on the ground (two shots of one post, ADR 0322): ink can't say which the line
 * ends at, however far apart their numbers are written (review of stage 347).
 */
export function inkConfirms(doc: SurveyDocument, points: readonly SurveyPoint[], item: { key: string; points: readonly string[] }): boolean {
  const it = inkOf(doc.sketch?.ink, item.key, item.points);
  if (!it || it.segments.length === 0 || !it.segments.every((x) => x.verdict === "ink" && x.alone && x.read)) return false;
  const shared = (n: string) =>
    points.filter((p) => p.pointId === n).some((p) => points.some((q) => q.id !== p.id && q.pointId !== n && Math.hypot(q.e - p.e, q.n - p.n) <= ONE_MARK_M));
  return !it.points.some(shared);
}

/** The ink record's lines still on the plan through the same numbers in the same order: what the report counts. */
export function liveInk(doc: SurveyDocument, points: readonly SurveyPoint[]): SketchInk["items"] {
  const ink = doc.sketch?.ink;
  if (!ink) return [];
  const now = checkItems(doc, points);
  return ink.items.filter((it) => now.some((x) => inkOf(ink, x.key, x.points) === it));
}

/** The segments of an item the ink check finds bare paper along, with both ends' numbers read. */
function inkMissing(doc: SurveyDocument, item: { key: string; points: readonly string[] }): SketchInk["items"][number]["segments"] {
  return inkOf(doc.sketch?.ink, item.key, item.points)?.segments.filter((x) => x.verdict === "no_ink") ?? [];
}

/** What the ink check says of an item a model check doubts, as one sentence for its card's detail, or "". */
function inkSays(doc: SurveyDocument, points: readonly SurveyPoint[], v: { key: string; points: readonly string[] }): string {
  const bare = inkMissing(doc, v);
  if (bare.length > 0) return `Farbaek measured the pen ink along it on the photo and finds none between ${bare.map((x) => `${x.from} and ${x.to}`).join(", ")}.`;
  return inkConfirms(doc, points, v) ? "Farbaek measured the pen ink along it on the photo: a pen line runs the whole way, between numbers read where it ends." : "";
}

/**
 * The ink check's questions (stage 347, ADR 0349): a line drawn from the sketch, waiting for the surveyor, with bare paper on the photo
 * between two of its points whose numbers are read written there. Said once: a line a model check already doubts carries the measure on
 * its own card instead. It holds nothing back, as a measure of pixels it can be wrong; the surveyor keeps the line as drawn or corrects it.
 */
export function sketchInkFindings(doc: SurveyDocument, points: readonly SurveyPoint[]): Finding[] {
  const ink = doc.sketch?.ink;
  if (!ink) return [];
  const checks = [doc.sketch?.check, doc.sketch?.crossCheck].filter((c): c is SketchCheck => Boolean(c));
  const kept = new Set(doc.kept);
  const out: Finding[] = [];
  const now = new Map(waitingLines(doc, points).map((it) => [it.key, it]));
  ink.items.forEach((it, i) => {
    const item = now.get(it.key);
    if (!item) return;
    const bare = inkMissing(doc, item);
    if (bare.length === 0) return;
    const doubted = checks.some((c) => c.items.some((v) => v.key === it.key && v.verdict !== "drawn" && v.points.length === item.points.length && v.points.every((x, k) => x === item.points[k])));
    if (doubted) return;
    const key = `ink:i${i}`;
    const between = bare.map((x) => `${x.from} and ${x.to}`).join(", ");
    const said = `The photo shows no pen line between ${between}, which the line through ${item.points.join(", ")} was read to run.`;
    const target: Finding["target"] = { kind: "feature", id: it.key.slice("feature:".length) };
    if (kept.has(key)) out.push({ code: "SKETCH_INK_KEPT", severity: "information", message: `Kept as drawn: ${said}`, target, action: "Nothing to do, unless you want to look again.", blocks: [], keep: { key, kept: true } });
    else
      out.push({
        code: "SKETCH_INK_MISSING",
        severity: "professional_review",
        message: said,
        target,
        detail: `Farbaek measured the pen ink along the line on the photo: ${bare.map((x) => `${Math.round(x.cover * 100)}% of the way between ${x.from} and ${x.to}`).join(", ")}, with both ends where their numbers are written.`,
        action: "Look at the sketch beside the plan. If it draws the line, keep it as drawn; if not, correct the line or take it off.",
        blocks: [],
        keep: { key, kept: false },
      });
  });
  return out;
}

/** The words in a check's reading of the writing along a line: letters, digits and any other script, split at everything else. */
export function writtenWords(w: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (const ch of w.normalize("NFC")) {
    if ((ch >= "A" && ch <= "Z") || (ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9") || ch > "~") cur += ch;
    else if (cur) {
      out.push(cur);
      cur = "";
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** A word as one of the plan's line or outline codes, as the list writes it, or null (review of stage 339: a distance or a name isn't one). */
export function lineCodeOf(codes: SurveyDocument["codes"], word: string): string | null {
  const e = lookupCode(codes, word);
  return e && (e.kind === "line" || e.kind === "outline") ? e.code : null;
}

/** One check's findings, under its own keys; `said` holds what an earlier check already doubted, so it isn't asked twice. */
function checkFindings(doc: SurveyDocument, points: readonly SurveyPoint[], check: SketchCheck, o: { prefix: "check" | "xcheck"; by: string; short: string; said: Set<string>; primary: boolean }): Finding[] {
  const By = o.by.charAt(0).toUpperCase() + o.by.slice(1);
  const fresh = (topic: string) => (o.said.has(topic) ? false : (o.said.add(topic), true));
  const items = checkItems(doc, points);
  const now = new Map(items.map((i) => [i.key, i]));
  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  const out: Finding[] = [];
  const live = check.items.filter((v) => {
    const it = now.get(v.key);
    return it !== undefined && same(it.points, v.points);
  });
  const named = (v: SketchCheck["items"][number]) => {
    const it = now.get(v.key)!;
    const what = it.key.startsWith("road:") ? (it.label ? `The road ${it.label}'s edge` : "A road's edge") : it.kind === "lot" ? it.label || "The lot" : it.label ? `The ${it.label} ${it.kind}` : `The ${it.kind}`;
    return `${what} through ${v.points.join(", ")}`;
  };
  const target = (key: string): Finding["target"] => (key.startsWith("lot:") ? { kind: "lot", id: key.slice(4) } : key.startsWith("road:") ? { kind: "road", id: key.slice(5).replace(/#[ab]$/, "") } : { kind: "feature", id: key.slice(8) });
  // Each doubt is answered by looking: keeping the plan as drawn, or correcting the item (which takes the doubt with it, its numbers
  // having changed). Whoever drew the item, a doubt about it holds approval until then, as a sketch's differing measurement does.
  // Its key is its place in the check, which a new check replaces with its own answers.
  const kept = new Set(doc.kept);
  check.items.forEach((v, i) => {
    if (v.verdict === "drawn" || !live.includes(v) || !fresh(`item:${v.key}`)) return;
    const key = `${o.prefix}:i${i}`;
    const said = `${named(v)}: ${o.by} ${v.verdict === "not_drawn" ? "doesn't find it drawn so" : "couldn't tell from the photo"}.`;
    if (kept.has(key)) out.push({ code: "SKETCH_CHECK_KEPT", severity: "information", message: `Kept as drawn: ${said}`, target: target(v.key), action: "Nothing to do, unless you want to look again.", blocks: [], keep: { key, kept: true } });
    else
      out.push({
        code: "SKETCH_CHECK_DOUBT",
        severity: "professional_review",
        message: said,
        target: target(v.key),
        ...(v.note || inkSays(doc, points, v) ? { detail: [v.note ? `The check says: ${v.note}` : "", inkSays(doc, points, v)].filter(Boolean).join(" ") } : {}),
        action: "Look at the sketch beside the plan. If the plan is right, keep it as drawn; if not, correct the item.",
        blocks: ["approval"],
        keep: { key, kept: false },
      });
  });
  // A line the check found that the plan doesn't draw, between surveyed points only (a number that isn't surveyed can't be drawn).
  const surveyed = new Set(points.map((p) => p.pointId));
  const neighbours = neighbourLine(doc, points, items);
  check.missing.forEach((m, i) => {
    if (onPlan(m.points, items) || !m.points.every((p) => p === "corner" || surveyed.has(p))) return;
    // A neighbour's line, left off because a plan shows only the boundary (stage 336): said on its own, never asked for back.
    if (neighbours(m.points) || !fresh(`missing:${[...m.points].sort().join(" ")}`)) return;
    const key = `${o.prefix}:m${i}`;
    const said = `${By} found a line the plan doesn't draw: ${m.points.join(" to ")}${m.label ? ` (${m.label})` : ""}.`;
    if (kept.has(key)) out.push({ code: "SKETCH_CHECK_KEPT", severity: "information", message: `Kept as drawn: ${said}`, target: { kind: "project" }, action: "Nothing to do, unless you want to look again.", blocks: [], keep: { key, kept: true } });
    else
      out.push({
        code: "SKETCH_CHECK_MISSING",
        severity: "professional_review",
        message: said,
        target: { kind: "project" },
        detail: `On ${m.file}.`,
        action: "Draw it on the Plan step if the sketch shows it, from its surveyed points; if it isn't a line of the plan, keep the plan as drawn.",
        blocks: ["approval"],
        keep: { key, kept: false },
      });
  });
  // A line Farbaek left out (stage 302, ADR 0308): said, with what the check said, until the surveyor agrees to leave it out or puts it
  // back. It holds approval as a doubt does: the lot may be drawn round a different line because of it.
  const twins = otherShotTwins(doc.sketch, points);
  for (const l of !o.primary ? [] : (doc.sketch?.leftOut ?? [])) {
    const key = `left:${l.line}`;
    // Left out for the other shot of the same post (stage 343): the line the check finds instead is named by its numbers as corrected,
    // and its reads are said to count only where they do (review of stage 343). One whose twin is no longer its twin is said plainly.
    const twin = twins.get(l.line);
    const through = (twin?.leftOut ?? l.points).join(", ");
    const said = twin
      ? `Farbaek left out the line through ${through}: an independent check of the sketch finds the line through ${twin.twinPoints.join(", ")} drawn instead, ending at the other shot of the same post, and doesn't find this one.${twin.counts ? " The reads that drew it count for that line." : ""}`
      : l.instead?.length
        ? `Farbaek left out the line through ${through}: an independent check of the sketch doesn't find it drawn.`
        : `Farbaek left out the line through ${through}: the sketch was read with it once, with doubt, and an independent check of the sketch doesn't find it drawn.`;
    if (kept.has(key)) out.push({ code: "SKETCH_LEFT_OUT_KEPT", severity: "information", message: `Left out, as you agreed: ${said}`, target: { kind: "project" }, action: "Nothing to do, unless the sketch shows it after all: then put it back.", blocks: [], keep: { key, kept: true } });
    else
      out.push({
        code: "SKETCH_LEFT_OUT",
        severity: "professional_review",
        message: said,
        target: { kind: "project" },
        ...(l.note ? { detail: `The check says: ${l.note}` } : {}),
        action: "Look at the sketch. If the line isn't drawn there, leave it out; if it is, put it back, and what it draws is drawn again.",
        blocks: ["approval"],
        keep: { key, kept: false },
      });
  }
  // Where Farbaek puts each point on the photo, what the check saw there (stage 315): a point the plan draws with another number or
  // nothing at its place holds approval until the surveyor looks; a mark at a point the plan leaves out is said.
  const drawn = drawnPointIds(doc);
  const usedNow = new Set([...items.flatMap((it) => it.points), ...points.filter((p) => drawn.has(p.id)).map((p) => p.pointId)]);
  const places = check.places ?? [];
  // A point whose own number any photo shows where it falls is where the sketch has it: one photo's blank margin doesn't doubt it.
  const shown = new Set(places.filter((v) => v.seen === "number").map((v) => v.point));
  // When the check finds its own number at fewer than a third of the plan's points it looked at, the places it was given can't be where
  // the numbers are (a fit gone wrong, or a photo read in another frame): none of them doubts the plan, and that's said (stage 316).
  const decisive = new Set(["number", "other_number", "nothing"]);
  const usedPoints = [...new Set(places.filter((v) => usedNow.has(v.point) && v.used !== false && decisive.has(v.seen)).map((v) => v.point))];
  const found = usedPoints.filter((p) => shown.has(p)).length;
  const placesWrong = usedPoints.length >= 3 && found * 3 < usedPoints.length;
  if (placesWrong)
    out.push({
      code: "SKETCH_PLACES_UNUSABLE",
      severity: "information",
      message: `The check didn't find most of the plan's points' numbers where Farbaek placed them on the sketch (${found} of ${usedPoints.length}), so what it saw at each place isn't used.`,
      target: { kind: "project" },
      action: "Compare the plan's points with the sketch yourself; the lines and the lot were still checked.",
      blocks: [],
    });
  const spoken = new Set<string>();
  places.forEach((v, i) => {
    const key = `${o.prefix}:p${i}`;
    if (placesWrong || shown.has(v.point) || spoken.has(v.point)) return;
    // Only a point the plan drew when it was checked, and draws now: a check never doubts what it wasn't asked about.
    if (usedNow.has(v.point) && v.used !== false && (v.seen === "other_number" || v.seen === "nothing") && fresh(`place:${v.point}`)) {
      spoken.add(v.point);
      const said = v.seen === "other_number" ? `Where point ${v.point} falls on the sketch, ${o.short} sees "${v.written}" written, not ${v.point}.` : `Where point ${v.point} falls on the sketch, ${o.short} sees nothing drawn.`;
      if (kept.has(key)) out.push({ code: "SKETCH_CHECK_KEPT", severity: "information", message: `Kept as drawn: ${said}`, target: { kind: "project" }, action: "Nothing to do, unless you want to look again.", blocks: [], keep: { key, kept: true } });
      else
        out.push({
          code: "SKETCH_PLACE_DOUBT",
          severity: "professional_review",
          message: said,
          target: { kind: "project" },
          detail: [`On ${v.file}, where the other numbers place it.`, v.note ? `The check says: ${v.note}` : ""].filter(Boolean).join(" "),
          action: "Look at the sketch there. If the plan uses the right point, keep it as drawn; if not, correct the lines through it.",
          blocks: ["approval"],
          keep: { key, kept: false },
        });
    } else if (!usedNow.has(v.point) && v.seen === "mark" && spoken.add(v.point))
      out.push({
        code: "SKETCH_PLACE_UNUSED",
        severity: "information",
        message: `Where point ${v.point} falls on the sketch, ${o.short} sees a mark whose number can't be read, and the plan doesn't use ${v.point}.`,
        target: { kind: "project" },
        ...(v.note ? { detail: `The check says: ${v.note}` } : {}),
        action: "If the sketch draws a line or a post there, add it on the Plan step.",
        blocks: [],
      });
  });
  // What the check reads along each line, letter by letter (stage 339, ADR 0342): a word other than the plan's is a doubt, said with what
  // the check reads, until the surveyor keeps the plan's word or corrects the line. A lot and a road's edge carry no code to compare.
  // Only the words that are codes of the plan's list count (review of stage 339): a distance, a bearing or an owner's name written along a
  // line is never a doubt about its code, and nor is a word the list doesn't know. Only walls, fences and drains: a building's outline
  // carries its own words.
  const lineCode = (t: string) => lineCodeOf(doc.codes, t);
  check.items.forEach((v, i) => {
    if (v.written === undefined || !live.includes(v) || !v.key.startsWith("feature:")) return;
    const f = doc.features.find((x) => `feature:${x.id}` === v.key);
    if (!f || (f.layer !== "WALLS" && f.layer !== "FENCES" && f.layer !== "DRAINS")) return;
    const it = now.get(v.key)!;
    const read = writtenWords(v.written).flatMap((t) => lineCode(t) ?? []);
    const mine = lineCode(it.label) ?? it.label.trim();
    // A word other than the plan's is a doubt, and so is a second word beside the plan's (stage 341): a wall's word and a fence's along one
    // side are drawn as the wall and asked (ADR 0328), and on plan 2936 the check read "WF, MW" along the south side drawn as WF.
    const codes = [...new Set(read.map((c) => c.toUpperCase()))];
    if (codes.length === 0 || codes.every((c) => c === mine.toUpperCase()) || !fresh(`word:${v.key}`)) return;
    const key = `${o.prefix}:w${i}`;
    const readSaid = codes.length === 1 ? `"${read[0]}"` : `${codes.slice(0, -1).map((c) => `"${c}"`).join(", ")} and "${codes.at(-1)}"`;
    // "The right way up" only when what it read so is what's quoted (review of stage 349).
    const ups = [...new Set((v.uprights ?? []).flatMap((u) => writtenWords(u).flatMap((t) => lineCode(t) ?? [])).map((c) => c.toUpperCase()))];
    const way = ups.length > 0 && ups.length === codes.length && ups.every((c) => codes.includes(c)) ? " the right way up, on a close-up turned along the line" : "";
    const said = `${named(v)}: ${o.short} reads ${readSaid} written along it on the sketch${way}${it.label ? `, where the plan has ${it.label}` : ", where the plan has no word"}.`;
    if (kept.has(key)) out.push({ code: "SKETCH_CHECK_KEPT", severity: "information", message: `Kept as drawn: ${said}`, target: target(v.key), action: "Nothing to do, unless you want to look again.", blocks: [], keep: { key, kept: true } });
    else
      out.push({
        code: "SKETCH_CHECK_WORD",
        severity: "professional_review",
        message: said,
        target: target(v.key),
        detail: "Writing is often turned along the lines, where MW and WF are easily taken one for the other: the check reads each letter by its strokes.",
        action: "Look at the writing on the sketch closely. If the check is right, change the line's code on the Selected tab; if the plan is, keep it as drawn.",
        blocks: ["approval"],
        keep: { key, kept: false },
      });
  });
  // What mark the check sees at each point (stage 339): a post's box, a stone or a circle at a point the plan uses and marks with nothing is
  // a doubt until the surveyor adds the mark or keeps the plan as drawn; none where the plan draws one is said.
  const markWords: Record<string, string> = { box: "a post's box", box_dot: "a small box with a dot inside", circle: "a circle" };
  const numberOf = new Map(points.map((p) => [p.id, p.pointId]));
  const markedAt = new Set((doc.symbols ?? []).map((s) => numberOf.get(s.point) ?? ""));
  // A point coded as a mark in the survey file is marked on the plan, a numbered one too (St1 is a stake), as the sheet letters it.
  const ownMark = new Set(points.filter((p) => { const e = codeOf(p.code) ? entryFor(doc.codes, p.code) : null; return e && (e.kind === "mark" || e.kind === "symbol"); }).map((p) => p.pointId));
  const markSaid = new Set<string>();
  places.forEach((v, i) => {
    if (placesWrong || !v.mark || !usedNow.has(v.point) || v.used === false || markSaid.has(v.point)) return;
    // Only where the check saw the point's own number there: a box beside another number is that point's (review of stage 339).
    if (markWords[v.mark] && v.seen === "number" && !markedAt.has(v.point) && !ownMark.has(v.point) && fresh(`mark:${v.point}`)) {
      markSaid.add(v.point);
      const key = `${o.prefix}:k${i}`;
      const said = `Where point ${v.point} falls on the sketch, ${o.short} sees ${markWords[v.mark]} drawn${v.markWriting ? `, with "${v.markWriting}" beside it` : ""}, and the plan draws no mark at ${v.point}.`;
      if (kept.has(key)) out.push({ code: "SKETCH_CHECK_KEPT", severity: "information", message: `Kept as drawn: ${said}`, target: { kind: "project" }, action: "Nothing to do, unless you want to look again.", blocks: [], keep: { key, kept: true } });
      else
        out.push({
          code: "SKETCH_CHECK_MARK",
          severity: "professional_review",
          message: said,
          target: { kind: "project" },
          detail: `On ${v.file}, where the other numbers place it.${v.note ? ` The check says: ${v.note}` : ""}`,
          action: "Look at the sketch there. If a mark is drawn at the point, add it on the Selected tab; if not, keep the plan as drawn.",
          blocks: ["approval"],
          keep: { key, kept: false },
        });
    } else if (v.mark === "none" && markedAt.has(v.point) && v.seen === "number" && markSaid.add(v.point))
      out.push({ code: "SKETCH_CHECK_NO_MARK", severity: "information", message: `Where point ${v.point} falls on the sketch, ${o.short} sees no mark drawn at it, and the plan draws one there.`, target: { kind: "project" }, action: "Look at the sketch there; remove the mark on the Selected tab if it isn't drawn.", blocks: [] });
  });
  const confirmed = live.filter((v) => v.verdict === "drawn").length;
  const agreeing = places.filter((v) => v.seen === "number").length;
  out.push({
    code: "SKETCH_CHECKED",
    severity: "information",
    message: `${o.primary ? "The plan was checked against the sketch" : `The plan was checked against the sketch again, by ${modelName(check.model)}`}: ${confirmed} of ${live.length} ${live.length === 1 ? "item" : "items"} the check was asked about ${confirmed === 1 ? "is" : "are"} drawn so there${places.length > 0 ? `, and ${agreeing} of the ${places.length} places it looked at show the point's own number` : ""}.`,
    target: { kind: "project" },
    detail: `Checked with ${modelName(check.model)} at ${check.at}. Items changed since aren't counted.`,
    action: "Nothing to do for the items it found.",
    blocks: [],
  });
  return out;
}
