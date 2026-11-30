/**
 * Clitches read from the surveyor's field sketch (stage 333, ADR 0336). The plan is drawn as the sketch draws it (the owner, 2026-11-30:
 * "make the plan the same as the sketch"): a clitch every read saw alike, sure of it, on a line the plan draws, is put on the plan as the
 * sketch draws it, waiting for the surveyor's confirmation like every other thing drawn from a sketch. Anything less clear is never
 * settled by Farbaek: it's a card saying what each read saw and offering exactly that, in the plan's own words ("half, on the side of lot
 * 6A"), with nothing chosen. Once the surveyor puts any clitch on that printed line, or says to leave it off, the card is answered.
 */
import { CLITCH_SHORTEST_M, clitchLeg, landOnSide, landsBeside, type ClitchSide, type Land, type LineClitch } from "../clitch";
import { printedLine } from "../clitch-checks";
import type { SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import type { Finding } from "../qc";
import { correctedDrawing } from "./corrected";
import { indexPoints, matchPoint } from "./match";

/** One thing the surveyor can press: a clitch exactly as some reads saw it, on the plan's two points. */
export interface ClitchOffer {
  kind: "half" | "full";
  from: string;
  to: string;
  /** A half's side, left or right looking from `from` to `to`. */
  side?: ClitchSide;
  /** Where along from `from` to `to`, as the reads put it. */
  at: number;
  /** How many reads saw it so (a read that wasn't sure which side counts for both). */
  reads: number;
  /** The offer said: "half, on the side of lot 6A", "full, both lands'". */
  words: string;
}

export interface ClitchRead {
  /** The keep key the surveyor's "leave it off" is saved under: the line's two points, in order. */
  key: string;
  file: string;
  /** The line's two surveyed points, in order (their ids), or null when a number doesn't name one. */
  pair: [string, string] | null;
  text: string;
  evidence: string[];
  offers: ClitchOffer[];
  /** Every read that saw it saw it alike and sure, at least two of them: drawn as the sketch draws it, for the surveyor to confirm. */
  clear: boolean;
}

export const clitchKey = (a: string, b: string) => `clitch:${[a, b].sort().join("|")}`;

const isLot = (land: Land) => Boolean(land && "lot" in land);
const times = (n: number) => `${n} ${n === 1 ? "time" : "times"}`;

/** The clitches the reads saw on the sketch, one card a line, without the lines the surveyor has already said a clitch for. */
export function readClitches(doc: SurveyDocument, points: readonly SurveyPoint[]): ClitchRead[] {
  const raw = doc.sketch?.drawing;
  if (!raw?.clitches || raw.clitches.length === 0) return [];
  // Read with the surveyor's corrections of point numbers applied (stage 249), as every other drawn thing is.
  const seen = correctedDrawing(raw, doc.sketch?.corrections ?? []).clitches ?? [];
  const index = indexPoints(points);
  const byId = new Map(points.map((p) => [p.id, p]));
  const out: ClitchRead[] = [];
  const unplaced = new Set<string>();
  const groups = new Map<string, { a: SurveyPoint; b: SurveyPoint; reads: typeof seen }>();
  for (const c of seen) {
    const ma = matchPoint(c.from, index);
    const mb = matchPoint(c.to, index);
    const [a, b] = [ma.point, mb.point];
    if (!a || !b || a.id === b.id) {
      const what = `${c.file}|${[c.from, c.to].sort().join("|")}`;
      if (unplaced.has(what)) continue;
      unplaced.add(what);
      // A number two surveyed points share is said so, never as one that isn't surveyed (review of stage 333).
      const why = [ma, mb]
        .filter((m) => !m.point)
        .map((m) => (m.how === "ambiguous" ? `${m.label} is the number of more than one surveyed point` : `${m.label} isn't a surveyed point`));
      out.push({ key: "", file: c.file, pair: null, text: `The sketch draws a clitch on ${c.from} to ${c.to}, but ${why.length > 0 ? why.join(" and ") : "those are one point"}, so it can't be put on the plan.`, evidence: [`Read from ${c.file}.`], offers: [], clear: false });
      continue;
    }
    // Kept in the order of the points' ids, so the reads of one line, whichever way round, are one card.
    const [p, q] = a.id < b.id ? [a, b] : [b, a];
    const key = clitchKey(p.id, q.id);
    const g = groups.get(key) ?? { a: p, b: q, reads: [] };
    g.reads.push(c);
    groups.set(key, g);
  }
  // The surveyor's own clitches, by the line they're printed on: a wall drawn as the lot's side is that side (review of stage 333).
  const said = new Set((doc.clitches ?? []).flatMap((c) => ("from" in c ? [printedLine(doc, byId, c.from, c.to)] : [])));
  for (const [key, g] of groups) {
    const { a, b } = g;
    if (said.has(printedLine(doc, byId, a.id, b.id))) continue;
    const leg = clitchLeg(doc, a.id, b.id);
    const name = `${a.pointId} to ${b.pointId}`;
    const files = [...new Set(g.reads.map((c) => c.file))];
    const from = `Read from ${files.join(" and ")}`;
    const short = Math.hypot(b.e - a.e, b.n - a.n) < CLITCH_SHORTEST_M;
    if (!leg || leg.curved || short) {
      const why = !leg ? `the plan draws no line from ${a.pointId} to ${b.pointId}, so it can't go on yet` : leg.curved ? `the plan draws ${a.pointId} to ${b.pointId} as a curve, and a clitch isn't drawn on a curve yet` : `${a.pointId} and ${b.pointId} are in one place, so there's no line for it to cross`;
      out.push({ key, file: files[0]!, pair: [a.id, b.id], text: `The sketch draws a clitch on ${name}, but ${why}.`, evidence: [`${from}.`], offers: [], clear: false });
      continue;
    }
    // Inside the land being surveyed: the side a lot of the plan is on, when only one side is a lot. Else a half's side can't be told
    // from what was read, and both are offered.
    const lands = { left: landOnSide(doc, byId, { from: a.id, to: b.id, at: 0.5 }, "left"), right: landOnSide(doc, byId, { from: a.id, to: b.id, at: 0.5 }, "right") };
    const inside: ClitchSide | null = isLot(lands.left) && !isLot(lands.right) ? "left" : isLot(lands.right) && !isLot(lands.left) ? "right" : null;
    // Each read once (review of stage 333): a read that gave one mark twice is still one read. Reads from before reads were told apart
    // count as one.
    const readOf = (c: (typeof g.reads)[number]) => c.read ?? 1;
    const votes = new Map<string, Set<number>>();
    const vote = (k: string, r: number) => votes.set(k, (votes.get(k) ?? new Set()).add(r));
    const ats: number[] = [];
    for (const c of g.reads) {
      // A read kept the other way round puts its place from the other end.
      const flipped = matchPoint(c.from, index).point?.id !== a.id;
      const along = c.along === "near the first" ? 0.25 : c.along === "near the second" ? 0.75 : 0.5;
      ats.push(flipped ? 1 - along : along);
      const halfSides: ClitchSide[] = c.side === "inside" && inside ? [inside] : c.side === "outside" && inside ? [inside === "left" ? "right" : "left"] : ["left", "right"];
      if (c.kind === "full" || c.kind === "unsure") vote("full", readOf(c));
      if (c.kind === "half" || c.kind === "unsure") for (const s of halfSides) vote(`half:${s}`, readOf(c));
    }
    ats.sort((x, y) => x - y);
    const at = Math.min(0.95, Math.max(0.05, ats[Math.floor(ats.length / 2)] ?? 0.5));
    const names = landsBeside(doc, byId, { from: a.id, to: b.id, at: 0.5 }, a.pointId, b.pointId);
    const offers: ClitchOffer[] = [...votes]
      .map(([k, rs]) => [k, rs.size] as const)
      .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
      .map(([k, reads]) => {
        if (k === "full") return { kind: "full", from: a.id, to: b.id, at, reads, words: "full, both lands'" };
        const side = k.slice(5) as ClitchSide;
        return { kind: "half", from: a.id, to: b.id, side, at, reads, words: `half, on the side of ${names[side]}` };
      });
    const readers = new Set(g.reads.map(readOf)).size;
    const unsure = g.reads.filter((c) => !c.certain).length;
    const kinds = (k: string) => g.reads.filter((c) => c.kind === k).length;
    const seenAs = [kinds("half") > 0 ? `half ${times(kinds("half"))}` : null, kinds("full") > 0 ? `full ${times(kinds("full"))}` : null, kinds("unsure") > 0 ? `not clearly half or full ${times(kinds("unsure"))}` : null].filter(Boolean);
    // Drawn as the sketch draws it only when it's plain: one reading, given by at least two reads, none unsure, and not a half on a
    // building's side (a building takes a full clitch, so the surveyor is asked).
    const clear = offers.length === 1 && readers >= 2 && unsure === 0 && !(leg.kind === "building" && offers[0]!.kind === "half");
    const evidence = [
      `${from}: ${readers === 1 ? "one read saw it" : `${readers} reads saw it`}, ${seenAs.join(", ")}.`,
      ...(g.reads.some((c) => c.kind !== "full" && (c.side === "unsure" || !inside)) ? ["Which side a half is on couldn't be told from what was read, so both sides are offered."] : []),
      ...(unsure > 0 ? [`${unsure === g.reads.length ? (g.reads.length === 1 ? "The read wasn't" : "No read was") : `${unsure} of the reads weren't`} sure of it.`] : []),
      ...(leg.kind === "building" ? ["It's on a building's side: a building in a lot takes a full clitch, as you draw them."] : []),
    ];
    const lineWords = leg.code ? ` (${leg.code})` : "";
    out.push({ key, file: files[0]!, pair: [a.id, b.id], text: `The sketch draws a clitch on ${name}${lineWords}. Whose it is is yours to say: add it as the sketch draws it, or leave it off.`, evidence, offers, clear });
  }
  return out;
}

/** The id a clitch drawn from the sketch takes: "sk-", as every item drawn from a sketch (ADR 0249). */
const sketchId = (n: number) => `sk-cl-${n}`;

/**
 * The plan with the sketch's clear clitches drawn as the sketch draws them (stage 333, the owner's "make the plan the same as the
 * sketch"): each waiting for the surveyor's confirmation, marked as read from the sketch, so the approval covers it only once they've
 * looked. What an earlier read drew and nobody confirmed goes first, as for every sketch item, so a new read draws what it reads. A line
 * the surveyor already put a clitch on, or said to leave off, is left as they said.
 */
export function withSketchClitches(doc: SurveyDocument, points: readonly SurveyPoint[]): { document: SurveyDocument; added: string[] } {
  const waiting = (id: string) => doc.provenance[`clitch:${id}`]?.source === "ai_photo" && doc.provenance[`clitch:${id}`]?.reviewed === false;
  const kept = (doc.clitches ?? []).filter((c) => !(c.id.startsWith("sk-") && waiting(c.id)));
  const provenance = Object.fromEntries(Object.entries(doc.provenance).filter(([k]) => !(k.startsWith("clitch:sk-") && waiting(k.slice("clitch:".length)))));
  const base: SurveyDocument = { ...doc, provenance, ...(kept.length > 0 ? { clitches: kept } : {}) };
  if (kept.length === 0) delete base.clitches;
  const left = new Set(doc.kept);
  const taken = new Set(kept.map((c) => c.id));
  let n = 0;
  const next = () => {
    do n++;
    while (taken.has(sketchId(n)));
    return sketchId(n);
  };
  const added: LineClitch[] = [];
  for (const r of readClitches(base, points)) {
    if (!r.clear || left.has(r.key)) continue;
    const o = r.offers[0]!;
    const id = next();
    added.push(o.kind === "half" ? { id, kind: "half", from: o.from, to: o.to, at: o.at, side: o.side! } : { id, kind: "full", from: o.from, to: o.to, at: o.at });
  }
  if (added.length === 0) return { document: base, added: [] };
  return {
    document: { ...base, clitches: [...(base.clitches ?? []), ...added], provenance: { ...base.provenance, ...Object.fromEntries(added.map((c) => [`clitch:${c.id}`, { source: "ai_photo" as const, reviewed: false }])) } },
    added: added.map((c) => `clitch:${c.id}`),
  };
}

/**
 * The cards for the clitches the sketch draws that aren't clear enough to draw (stage 333): each holds the approval until the surveyor
 * adds it or leaves it off, since a plan that leaves out an ownership mark its sketch draws says less than the survey found. One that can't
 * be placed is a note. A clear one not yet drawn (a sketch read before this stage) is asked the same way.
 */
export function sketchClitchFindings(doc: SurveyDocument, points: readonly SurveyPoint[]): Finding[] {
  const kept = new Set(doc.kept);
  return readClitches(doc, points).map((r): Finding => {
    if (r.offers.length === 0) return { code: "SKETCH_CLITCH_UNPLACED", severity: "information", message: r.text, target: { kind: "project" }, detail: r.evidence.join(" "), action: "Draw the line, or add the clitch yourself on the Selected tab once it's there.", blocks: [] };
    if (kept.has(r.key)) return { code: "SKETCH_CLITCH_KEPT", severity: "information", message: `Left off, as you said: ${r.text}`, target: { kind: "project" }, detail: r.evidence.join(" "), action: "Add it on the Selected tab if it belongs on the plan after all.", blocks: [], keep: { key: r.key, kept: true } };
    return { code: "SKETCH_CLITCH", severity: "professional_review", message: r.text, target: { kind: "project" }, detail: r.evidence.join(" "), action: "Add it as the sketch draws it, or leave it off.", blocks: ["approval"], keep: { key: r.key, kept: false }, clitch: { offers: r.offers } };
  });
}
