/**
 * Clitches read from the surveyor's field sketch (stage 333, ADR 0336), offered for the surveyor's press and never drawn by themselves:
 * whose a boundary is is the surveyor's to say, and a read of a photo is not the surveyor. Each line the reads saw a clitch on gets one
 * card, which says what each read saw and offers exactly that, in the plan's own words ("half, on lot 6A's side"). Reads that disagree,
 * a half whose side wasn't clear, or a mark that wasn't clearly half or full offer every reading that fits, with nothing chosen. Once
 * the surveyor puts any clitch on that line, or says to leave it off, the card is answered.
 */
import { clitchLeg, landOnSide, landsBeside, type ClitchSide, type Land } from "../clitch";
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
  /** The offer said: "half, on lot 6A's side", "full, both lands'". */
  words: string;
}

export interface ClitchRead {
  /** The keep key the surveyor's "leave it off" is saved under: the line's two points, in order. */
  key: string;
  file: string;
  /** The line's two surveyed points, in order (their ids), or null when a number isn't in the survey. */
  pair: [string, string] | null;
  text: string;
  evidence: string[];
  offers: ClitchOffer[];
}

export const clitchKey = (a: string, b: string) => `clitch:${[a, b].sort().join("|")}`;

const isLot = (land: Land) => Boolean(land && "lot" in land);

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
  const groups = new Map<string, { a: SurveyPoint; b: SurveyPoint; file: string; reads: typeof seen }>();
  for (const c of seen) {
    const a = matchPoint(c.from, index).point;
    const b = matchPoint(c.to, index).point;
    if (!a || !b || a.id === b.id) {
      const what = `${c.file}|${[c.from, c.to].sort().join("|")}`;
      if (unplaced.has(what)) continue;
      unplaced.add(what);
      const missing = [!a ? c.from : null, !b ? c.to : null].filter(Boolean);
      out.push({ key: "", file: c.file, pair: null, text: `The sketch draws a clitch on ${c.from} to ${c.to}, but ${missing.length > 0 ? `${missing.join(" and ")} ${missing.length === 1 ? "isn't" : "aren't"} a surveyed point` : "those are one point"}, so it can't be put on the plan.`, evidence: [`Read from ${c.file}.`], offers: [] });
      continue;
    }
    // Kept in the order of the points' ids, so the reads of one line, whichever way round, are one card.
    const [p, q] = a.id < b.id ? [a, b] : [b, a];
    const key = clitchKey(p.id, q.id);
    const g = groups.get(key) ?? { a: p, b: q, file: c.file, reads: [] };
    g.reads.push(c);
    groups.set(key, g);
  }
  const said = new Set((doc.clitches ?? []).flatMap((c) => ("from" in c ? [clitchKey(c.from, c.to)] : [])));
  for (const [key, g] of groups) {
    // The surveyor has put a clitch on this line: their word stands, whatever the reads saw.
    if (said.has(key)) continue;
    const { a, b } = g;
    const leg = clitchLeg(doc, a.id, b.id);
    const name = `${a.pointId} to ${b.pointId}`;
    const lineWords = leg?.code ? ` (${leg.code})` : "";
    if (!leg || leg.curved) {
      const why = !leg ? `the plan draws no line from ${a.pointId} to ${b.pointId}, so it can't go on yet` : `the plan draws ${a.pointId} to ${b.pointId} as a curve, and a clitch isn't drawn on a curve yet`;
      out.push({ key, file: g.file, pair: [a.id, b.id], text: `The sketch draws a clitch on ${name}, but ${why}.`, evidence: [`Read from ${g.file}.`], offers: [] });
      continue;
    }
    // Inside the land being surveyed: the side a lot of the plan is on, when only one side is a lot. Else a half's side can't be told
    // from what was read, and both are offered.
    const lands = { left: landOnSide(doc, byId, { from: a.id, to: b.id, at: 0.5 }, "left"), right: landOnSide(doc, byId, { from: a.id, to: b.id, at: 0.5 }, "right") };
    const inside: ClitchSide | null = isLot(lands.left) && !isLot(lands.right) ? "left" : isLot(lands.right) && !isLot(lands.left) ? "right" : null;
    const count = new Map<string, number>();
    const vote = (k: string) => count.set(k, (count.get(k) ?? 0) + 1);
    const ats: number[] = [];
    for (const c of g.reads) {
      // A read kept the other way round puts its place from the other end.
      const flipped = matchPoint(c.from, index).point?.id !== a.id;
      const along = c.along === "near the first" ? 0.25 : c.along === "near the second" ? 0.75 : 0.5;
      ats.push(flipped ? 1 - along : along);
      const halfSides: ClitchSide[] = c.side === "inside" && inside ? [inside] : c.side === "outside" && inside ? [inside === "left" ? "right" : "left"] : ["left", "right"];
      if (c.kind === "full" || c.kind === "unsure") vote("full");
      if (c.kind === "half" || c.kind === "unsure") for (const s of halfSides) vote(`half:${s}`);
    }
    ats.sort((x, y) => x - y);
    const at = Math.min(0.95, Math.max(0.05, ats[Math.floor(ats.length / 2)] ?? 0.5));
    const names = landsBeside(doc, byId, { from: a.id, to: b.id, at: 0.5 }, a.pointId, b.pointId);
    const sideName = (s: ClitchSide) => names[s];
    const offers: ClitchOffer[] = [...count]
      .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
      .map(([k, reads]) => {
        if (k === "full") return { kind: "full", from: a.id, to: b.id, at, reads, words: "full, both lands'" };
        const side = k.slice(5) as ClitchSide;
        return { kind: "half", from: a.id, to: b.id, side, at, reads, words: `half, on the side of ${sideName(side)}` };
      });
    const n = g.reads.length;
    const unsure = g.reads.filter((c) => !c.certain).length;
    const kinds = (k: string) => g.reads.filter((c) => c.kind === k).length;
    const seenAs = [
      kinds("half") > 0 ? `half ${kinds("half")} ${kinds("half") === 1 ? "time" : "times"}` : null,
      kinds("full") > 0 ? `full ${kinds("full")} ${kinds("full") === 1 ? "time" : "times"}` : null,
      kinds("unsure") > 0 ? `not clearly half or full ${kinds("unsure")} ${kinds("unsure") === 1 ? "time" : "times"}` : null,
    ].filter(Boolean);
    const evidence = [
      `Read from ${g.file}: ${n === 1 ? "one read saw it" : `${n} reads saw it`}, ${seenAs.join(", ")}.`,
      ...(g.reads.some((c) => c.kind === "half" && (c.side === "unsure" || !inside)) ? ["Which side a half is on couldn't be told from what was read, so both sides are offered."] : []),
      ...(unsure > 0 ? [`${unsure === n ? (n === 1 ? "The read wasn't" : "No read was") : `${unsure} of the reads weren't`} sure of it.`] : []),
      ...(leg.kind === "building" ? ["It's on a building's side: a building in a lot takes a full clitch, as you draw them."] : []),
    ];
    out.push({ key, file: g.file, pair: [a.id, b.id], text: `The sketch draws a clitch on ${name}${lineWords}. Whose it is is yours to say: add it as the sketch draws it, or leave it off.`, evidence, offers });
  }
  return out;
}

/**
 * The cards for the clitches the sketch draws (stage 333): each holds the approval until the surveyor adds it or leaves it off, since a
 * plan that leaves out an ownership mark its sketch draws says less than the survey found. One that can't be placed is a note.
 */
export function sketchClitchFindings(doc: SurveyDocument, points: readonly SurveyPoint[]): Finding[] {
  const kept = new Set(doc.kept);
  return readClitches(doc, points).map((r): Finding => {
    if (r.offers.length === 0) return { code: "SKETCH_CLITCH_UNPLACED", severity: "information", message: r.text, target: { kind: "project" }, detail: r.evidence.join(" "), action: "Draw the line, or add the clitch yourself on the Selected tab once it's there.", blocks: [] };
    if (kept.has(r.key)) return { code: "SKETCH_CLITCH_KEPT", severity: "information", message: `Left off, as you said: ${r.text}`, target: { kind: "project" }, detail: r.evidence.join(" "), action: "Add it on the Selected tab if it belongs on the plan after all.", blocks: [], keep: { key: r.key, kept: true } };
    return { code: "SKETCH_CLITCH", severity: "professional_review", message: r.text, target: { kind: "project" }, detail: r.evidence.join(" "), action: "Add it as the sketch draws it, or leave it off.", blocks: ["approval"], keep: { key: r.key, kept: false }, clitch: { offers: r.offers } };
  });
}
