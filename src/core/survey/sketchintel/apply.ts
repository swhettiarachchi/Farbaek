/**
 * Proposals from the sketch, put on the plan as items the surveyor confirms one by one (stage 241, ADR 0249). Each is marked as read
 * from a photo (`ai_photo`, not reviewed), so the plan's checks hold approval until it's confirmed, corrected or removed, like
 * anything else the AI filled. Nothing already on the plan is replaced: a line the plan already draws through the same points isn't
 * added again, and the sketch's lot is added only to a plan without lots. Positions all come from the survey's points.
 */
import { insertCorner } from "../construct";
import { pruneConstructed, type SurveyDocument } from "../document";
import type { Proposal, SketchInterpretation } from "./interpret";

/**
 * The id of what a proposal puts on the plan: from what it is (its kind and surveyed points, `itemId`), never from where the reader
 * listed it, so a later read can't take an earlier item's id, and the plan's checks find its evidence again.
 */
export const sketchItemId = (p: Proposal) => p.id;

/** Whether the sheet can print a text: its fonts hold no Indic letters (Sinhala, Tamil, U+0900 to U+0DFF) yet. */
export const printable = (text: string) => ![...text].some((ch) => ch.codePointAt(0)! >= 0x900 && ch.codePointAt(0)! <= 0xdff);

/** A text cut to a length, never through the middle of a character written as two halves. */
const cut = (text: string, max: number) => {
  const c = text.slice(0, max);
  const last = c.charCodeAt(c.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? c.slice(0, -1) : c;
};

/** The plan's symbols at most, as its schema holds them. */
const MAX_SYMBOLS = 200;

export interface Applied {
  document: SurveyDocument;
  added: { key: string; kind: Proposal["kind"] }[];
  skipped: string[];
}

/** The same points in the same order, either way round: how a line already on the plan is recognised. */
export const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && (a.every((x, i) => x === b[i]) || a.every((x, i) => x === b[b.length - 1 - i]));

/** `lotReplaces`: the sketch's own lot was just taken off by a correction (ADR 0257), so its corrected lot goes on beside any other. */
export function applySketch(doc: SurveyDocument, interpretation: SketchInterpretation, opts: { lotReplaces?: boolean } = {}): Applied {
  const next: SurveyDocument = structuredClone(doc);
  const added: Applied["added"] = [];
  const skipped: string[] = [];
  const mark = (key: string, kind: Proposal["kind"]) => {
    next.provenance[key] = { source: "ai_photo", reviewed: false };
    added.push({ key, kind });
  };
  // Any item already on the plan under the same id is the same thing (the id comes from what it is): never added twice.
  const taken = new Set([...next.lots.map((l) => l.id), ...next.features.map((f) => f.id), ...(next.symbols ?? []).map((x) => x.id), ...next.roads.map((r) => r.id)]);
  for (const p of interpretation.proposals) {
    const id = sketchItemId(p);
    if (taken.has(id)) {
      // A line still waiting for the surveyor, read again with another word (stage 314): the plan takes the word its card gives.
      if (p.kind === "line") {
        const f = next.features.find((x) => x.id === id);
        const waiting = next.provenance[`feature:${id}`];
        if (f && waiting?.source === "ai_photo" && !waiting.reviewed && f.code !== p.code) Object.assign(f, { code: p.code, layer: p.layer });
      }
      skipped.push(p.kind === "symbol" ? `The ${p.meaning.toLowerCase()} at point ${p.point.pointId} is already on the plan.` : p.kind === "lot" ? "The sketch's lot is already on the plan." : p.kind === "road" ? "The sketch's road is already on the plan." : `The line through ${p.points.map((x) => x.pointId).join(", ")} is already on the plan.`);
      continue;
    }
    taken.add(id);
    if (p.kind === "lot") {
      if (next.lots.length > 0 && !opts.lotReplaces) {
        skipped.push("The sketch's lot wasn't added: the plan already has lots.");
        continue;
      }
      next.lots.push({ id, label: p.label, sup: "", points: p.corners.map((c) => c.id), note: "" });
      mark(`lot:${id}`, "lot");
    } else if (p.kind === "line" || p.kind === "building") {
      const pts = p.points.map((x) => x.id);
      // The same line drawn already, under its word or, for a word Farbaek settled, under the word as read (by the field codes, say).
      // A word Farbaek kept, though a writing along it was read another way too (stage 320): the same line drawn under that word.
      if (next.features.some((f) => f.id === id || (same(f.points, pts) && (f.code === p.code || (p.kind === "line" && ((p.readAs !== undefined && f.code === p.readAs) || (p.alsoReadAs !== undefined && f.code === p.alsoReadAs))))))) {
        skipped.push(`The line through ${p.points.map((x) => x.pointId).join(", ")} is already on the plan.`);
        continue;
      }
      if (next.features.length >= 200) {
        skipped.push("The plan holds 200 lines, its most.");
        continue;
      }
      next.features.push({
        id,
        layer: p.kind === "building" ? "BUILDINGS" : p.layer,
        code: p.code,
        closed: p.kind === "building" ? true : p.closed,
        points: pts,
        ...(p.kind === "line" && p.arcs.length > 0 ? { arcs: p.arcs } : {}),
        ...(p.kind === "line" && p.dashed ? { dashed: true } : {}),
        ...(p.kind === "line" && p.runsOn ? { runsOn: p.runsOn } : {}),
      });
      mark(`feature:${id}`, p.kind);
    } else if (p.kind === "road") {
      const sides = new Set([...p.edgeA, ...p.edgeB].map((x) => x.id));
      if (next.roads.some((r) => [...r.edgeA, ...r.edgeB].filter((x) => sides.has(x)).length >= 2)) {
        skipped.push("The sketch's road is already on the plan, along the same sides.");
        continue;
      }
      // A road between two surveyed sides (stage 243): its width is worked out from them and written in feet, as on most Sri Lankan plans.
      if (next.roads.length >= 20) {
        skipped.push("The plan holds 20 roads, its most.");
        continue;
      }
      next.roads.push({ id, name: printable(p.name) ? cut(p.name, 80) : "", edgeA: p.edgeA.map((x) => x.id), edgeB: p.edgeB.map((x) => x.id), width: "feet", start: "", end: "" });
      mark(`road:${id}`, "road");
    } else {
      const symbols = next.symbols ?? [];
      if (symbols.some((s) => s.point === p.point.id && s.code === p.code)) {
        skipped.push(`The ${p.meaning.toLowerCase()} at point ${p.point.pointId} is already on the plan.`);
        continue;
      }
      if (symbols.length >= MAX_SYMBOLS) {
        skipped.push(`The plan holds ${MAX_SYMBOLS} symbols, its most.`);
        continue;
      }
      next.symbols = [...symbols, { id, code: p.code, point: p.point.id }];
      mark(`symbol:${id}`, "symbol");
    }
  }
  // Square corners the sketch draws without a number (stage 262, ADR 0270): put between their two points in each line or outline this
  // reading added that runs from one to the other (never a curved one, whose curves are counted by point), kept as recipes.
  const fresh = new Set(added.filter((a) => a.key.startsWith("feature:")).map((a) => a.key.slice("feature:".length)));
  for (const c of interpretation.corners ?? []) {
    // A plan holds 200 corners at most: one that can't be kept never goes into a line, where it would name a point with no recipe.
    const kept = (next.constructed ?? []).some((x) => x.id === c.id);
    if (!kept && (next.constructed ?? []).length >= 200) {
      skipped.push(`The square corner between two points wasn't added: the plan holds 200 corners, its most.`);
      continue;
    }
    let used = false;
    next.features = next.features.map((f) => {
      if (!fresh.has(f.id) || f.arcs || f.points.includes(c.id) || f.points.length >= 500) return f;
      const pts = insertCorner(f.points, f.closed, c.between[0], c.between[1], c.id);
      if (pts.length === f.points.length) return f;
      used = true;
      return { ...f, points: pts };
    });
    if (used && !kept) next.constructed = [...(next.constructed ?? []), { id: c.id, kind: c.kind, from: c.from, to: c.to, ref: c.ref }];
  }
  return { document: pruneConstructed(next), added, skipped };
}

/**
 * The plan without what an earlier sketch read drew that nobody has confirmed or changed since (stage 256): what a new read replaces.
 * Anything the surveyor confirmed, edited or drew is theirs and stays; so do the lots, lines and symbols that never came from a sketch.
 * The labels moved by hand for what goes go with it.
 */
export function withoutWaitingSketchItems(doc: SurveyDocument): SurveyDocument {
  const next: SurveyDocument = structuredClone(doc);
  const waiting = (key: string) => next.provenance[key]?.source === "ai_photo" && next.provenance[key]?.reviewed === false;
  const gone: string[] = [];
  const keep = <T extends { id: string }>(xs: readonly T[], prefix: string, touched: (x: T) => boolean = () => false) =>
    xs.filter((x) => {
      const key = `${prefix}:${x.id}`;
      if (!waiting(key) || touched(x)) return true;
      gone.push(key);
      return false;
    });
  // A lot the surveyor has named, noted or given its neighbours is theirs, though they haven't yet pressed that it looks right.
  next.lots = keep(next.lots, "lot", (l) => Boolean(l.label.trim() || l.note.trim()) || next.adjoining.some((a) => a.lot === l.id));
  next.features = keep(next.features, "feature");
  next.roads = keep(next.roads, "road");
  if (next.symbols) {
    const symbols = keep(next.symbols, "symbol");
    if (symbols.length > 0) next.symbols = symbols;
    else delete next.symbols;
  }
  // The clitches an earlier read drew from the sketch and nobody confirmed (stage 333): the new read draws what it reads.
  if (next.clitches) {
    const clitches = keep(next.clitches, "clitch");
    if (clitches.length > 0) next.clitches = clitches;
    else delete next.clitches;
  }
  const lots = new Set(next.lots.map((l) => l.id));
  if (next.sheet.extractOf && !lots.has(next.sheet.extractOf)) next.sheet.extractOf = "";
  for (const key of gone) {
    delete next.provenance[key];
    const id = key.slice(key.indexOf(":") + 1);
    for (const label of Object.keys(next.labelOffsets)) if (label.endsWith(`:${id}`)) delete next.labelOffsets[label];
  }
  return next;
}

/**
 * The posts the surveyor's habit for a plain box now names (stage 330, ADR 0333), put on the plan as a fresh read with the habit would
 * draw them: each a symbol the sketch drew as a post with nothing written at it, at its point, waiting for the surveyor like anything a
 * read drew. Nothing else the reading proposes is added, and a point already given a symbol keeps it.
 */
export function withHabitPosts(doc: SurveyDocument, interpretation: SketchInterpretation, code: string): { document: SurveyDocument; added: number } {
  const plain = new Set((doc.sketch?.drawing?.symbols ?? []).filter((s) => (s.kind === "post" || s.kind === "stone") && !s.label.trim()).map((s) => s.id));
  const given = new Set((doc.symbols ?? []).map((s) => s.point));
  const posts = interpretation.proposals.filter((p) => p.kind === "symbol" && p.code === code && p.from.some((id) => plain.has(id)) && !given.has(p.point.id));
  if (posts.length === 0) return { document: doc, added: 0 };
  const r = applySketch(doc, { ...interpretation, proposals: posts, corners: [] });
  return { document: r.document, added: r.added.length };
}

/**
 * The posts the surveyor's habit for a plain box put on the plan that nobody has confirmed since (stage 330): taken off when the habit is
 * forgotten, or said as another code, so the plan never keeps a post the sketch no longer reads that way. A confirmed one is the surveyor's
 * and stays, and so does anything else.
 */
export function withoutHabitPosts(doc: SurveyDocument, interpretation: SketchInterpretation, code: string): { document: SurveyDocument; removed: number } {
  const plain = new Set((doc.sketch?.drawing?.symbols ?? []).filter((s) => (s.kind === "post" || s.kind === "stone") && !s.label.trim()).map((s) => s.id));
  const ids = new Set(interpretation.proposals.filter((p) => p.kind === "symbol" && p.code === code && p.from.some((id) => plain.has(id))).map((p) => p.id));
  const waiting = (id: string) => doc.provenance[`symbol:${id}`]?.source === "ai_photo" && !doc.provenance[`symbol:${id}`]?.reviewed;
  const gone = new Set((doc.symbols ?? []).filter((s) => ids.has(s.id) && s.code === code && waiting(s.id)).map((s) => s.id));
  if (gone.size === 0) return { document: doc, removed: 0 };
  const next = structuredClone(doc);
  next.symbols = (next.symbols ?? []).filter((s) => !gone.has(s.id));
  if (next.symbols.length === 0) delete next.symbols;
  for (const id of gone) delete next.provenance[`symbol:${id}`];
  return { document: next, removed: gone.size };
}
