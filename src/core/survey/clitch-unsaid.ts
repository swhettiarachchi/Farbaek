/**
 * Every boundary line's clitch said (stage 337, ADR 0340). A practising surveyor marks whose each boundary wall or fence is on his plan,
 * and his field sketch doesn't always show it: on plan 2936 the sketch draws one S, on the north wall, and his print has four (a half on
 * the north and south walls, a full one across each side of the road). The owner's word: "my father forgot to include this symbol" on the
 * sketch, and "nothing should be overlooked, assumed, or omitted".
 *
 * So each line the plan draws along the land's boundary, and each reservation strip and each line drawn double, that has no clitch yet is
 * asked about: full, a half on either side (named by the land there), or no clitch. Never guessed and never drawn by itself: whose a
 * boundary is, is the surveyor's to say. A line the sketch's reads put a clitch on is asked by that read's card instead.
 */
import { clitchLeg, landsBeside, type Clitch } from "./clitch";
import { lookupCode } from "./codes";
import { isGateWord } from "./sketchintel/classify";
import { printedLine } from "./clitch-checks";
import { withConstructed } from "./construct";
import type { SurveyDocument } from "./document";
import type { SurveyPoint } from "./parcel";
import type { Finding } from "./qc";
import { clitchKey, readClitches, type ClitchOffer } from "./sketchintel/clitch-reads";
import { ON_SIDE_M, landRings, placeOnLand } from "./sketchintel/neighbours";

/** A boundary line with no clitch said: the question, its offers, and the key "no clitch here" is kept under. */
export interface UnsaidClitch {
  key: string;
  /** The leg the clitch would go on: the line's longest along the boundary. */
  pair: [string, string];
  text: string;
  evidence: string[];
  offers: ClitchOffer[];
}

const legsOf = (ids: readonly string[], closed: boolean): [string, string][] =>
  ids.flatMap((id, i) => {
    const next = i + 1 < ids.length ? ids[i + 1] : closed && ids.length > 2 ? ids[0] : undefined;
    return next === undefined || next === id ? [] : [[id, next] as [string, string]];
  });

/** The boundary lines the plan draws with no clitch on them, nor a read of one, each with what can be said of it. */
export function unsaidClitches(doc: SurveyDocument, points: readonly SurveyPoint[]): UnsaidClitch[] {
  const all = withConstructed(points, doc);
  const byId = new Map(all.map((p) => [p.id, p]));
  const rings = landRings(doc, points);
  if (rings.length === 0) return [];
  const num = (id: string) => byId.get(id)?.pointId ?? "?";
  const len = ([a, b]: [string, string]) => {
    const [p, q] = [byId.get(a), byId.get(b)];
    return p && q ? Math.hypot(q.e - p.e, q.n - p.n) : 0;
  };
  // What's said already: a clitch on the printed line, or a read of one on it (its own card asks).
  const line = ([a, b]: [string, string]) => printedLine(doc, byId, a, b);
  const said = new Set((doc.clitches ?? []).flatMap((c: Clitch) => ("from" in c ? [line([c.from, c.to])] : [])));
  for (const r of readClitches(doc, all)) if (r.pair) said.add(line(r.pair));
  const asked = new Map<string, { pair: [string, string]; what: string; code: string; along?: [string, string] }>();
  /**
   * One question for a boundary line, unless a clitch is said on any of its legs or on the lot's side it runs along (`side`). A curved
   * leg takes no clitch yet (CLITCH_ON_CURVE), so it's never offered (review of stage 337). `along` names a wall read in pieces by its side.
   */
  const ask = (legs: [string, string][], what: string, code: string, side?: [string, string] | null, along?: [string, string]) => {
    if (legs.some((l) => said.has(line(l))) || (side && said.has(line(side)))) return;
    const usable = legs.filter((l) => len(l) >= 0.05 && !clitchLeg(doc, l[0], l[1])?.curved);
    if (usable.length === 0) return;
    const pair = usable.reduce((x, y) => (len(y) > len(x) ? y : x));
    const k = clitchKey(pair[0], pair[1]);
    if (!asked.has(k)) asked.set(k, { pair, what, code, ...(along ? { along } : {}) });
  };
  // A boundary wall or fence, as the surveyor marks with a clitch: never a building's side, a gate (an opening), a drain, a road's edge
  // or a utility line (review of stage 337).
  const marked = (f: SurveyDocument["features"][number]) => (f.layer === "WALLS" || f.layer === "FENCES") && !isGateWord(f.code) && !/gate/i.test(lookupCode(doc.codes, f.code)?.meaning ?? "");
  // The lots' sides, by their corners: a wall read in pieces along one side is one wall, asked once, as a surveyor marks it once.
  const sides = doc.lots.flatMap((l) => l.points.map((id, i) => [id, l.points[(i + 1) % l.points.length]!] as [string, string]));
  // The shortest side a place is on: where one lot's side runs along two others', the piece is theirs, whichever lot comes first.
  const sideOf = (q: { e: number; n: number }): [string, string] | null => {
    let best: { side: [string, string]; l: number } | null = null;
    for (const [u0, v0] of sides) {
      const [u, v] = [byId.get(u0), byId.get(v0)];
      if (!u || !v) continue;
      const l = Math.hypot(v.e - u.e, v.n - u.n);
      if (l < 0.01) continue;
      const t = ((q.e - u.e) * (v.e - u.e) + (q.n - u.n) * (v.n - u.n)) / (l * l);
      if (t >= -0.01 && t <= 1.01 && Math.abs((v.e - u.e) * (q.n - u.n) - (v.n - u.n) * (q.e - u.e)) / l <= ON_SIDE_M && (!best || l < best.l)) best = { side: [u0, v0], l };
    }
    return best?.side ?? null;
  };
  const bySide = new Map<string, { legs: [string, string][]; code: string; side: [string, string] | null }>();
  // A line along the land's boundary: a leg whose ends and middle are at the lots' corners or on their sides. Not a building's side.
  const onBoundary = ([a, b]: [string, string]) => {
    const [p, q] = [byId.get(a), byId.get(b)];
    if (!p || !q) return false;
    const mid = { e: (p.e + q.e) / 2, n: (p.n + q.n) / 2 };
    return [p, q, mid].every((x) => placeOnLand(x, rings) !== "inside" && placeOnLand(x, rings) !== "outside");
  };
  // A strip's posts' line is asked as the strip's, below.
  const posts = new Set((doc.strips ?? []).map((s) => [s.from, s.to].sort().join("|")));
  for (const f of doc.features) {
    if (!marked(f)) continue;
    const legs = legsOf(f.points, f.closed);
    const along = legs.filter((l) => onBoundary(l) && !posts.has([...l].sort().join("|")));
    for (const l of along) {
      const [p, q] = [byId.get(l[0])!, byId.get(l[1])!];
      const side = sideOf({ e: (p.e + q.e) / 2, n: (p.n + q.n) / 2 });
      const k = `${side ? [...side].sort().join("|") : [...l].sort().join("|")}#${f.code.trim().toLowerCase()}`;
      const g = bySide.get(k) ?? { legs: [], code: f.code.trim(), side };
      g.legs.push(l);
      bySide.set(k, g);
    }
    // A line drawn double (a reservation strip on the road's far side, stage 335): as the surveyor's plans mark each side of a road.
    if (along.length === 0 && f.double) ask(legs, "double", f.code.trim());
  }
  for (const g of bySide.values()) ask(g.legs, "boundary", g.code, g.side, g.legs.length > 1 && g.side ? g.side : undefined);
  // A reservation strip's posts' line (stage 336), whether or not a wall or fence is drawn on it: named by that line's code when one is.
  // A clitch on any piece of a fence along the posts' line answers it (review of stage 337); one added goes on the posts' line, where it
  // spans the strip.
  const onPosts = (s: NonNullable<SurveyDocument["strips"]>[number], [a, b]: [string, string]) => {
    const [u, v, p, q] = [byId.get(s.from), byId.get(s.to), byId.get(a), byId.get(b)];
    if (!u || !v || !p || !q) return false;
    const l = Math.hypot(v.e - u.e, v.n - u.n);
    const near = (x: { e: number; n: number }) => {
      const t = ((x.e - u.e) * (v.e - u.e) + (x.n - u.n) * (v.n - u.n)) / (l * l);
      return l >= 0.01 && t >= -0.01 && t <= 1.01 && Math.abs((v.e - u.e) * (x.n - u.n) - (v.n - u.n) * (x.e - u.e)) / l <= ON_SIDE_M;
    };
    return near(p) && near(q);
  };
  for (const s of doc.strips ?? []) {
    const pieces = doc.features.filter(marked).flatMap((f) => legsOf(f.points, f.closed).filter((l) => onPosts(s, l)).map((l) => ({ l, code: f.code.trim() })));
    if (pieces.some(({ l }) => said.has(line(l)))) continue;
    ask([[s.from, s.to]], "strip", pieces[0]?.code ?? "");
  }
  const kept = new Set(doc.kept);
  // What the independent check saw on each line the plan draws (stage 339): S marks it sees there are said beside the question.
  // Only a line of one leg, unchanged since the check (review of stage 339): a check's S marks are the whole line's, and a wall round three
  // sides would put one side's S beside every side's question.
  const numberOf = new Map(all.map((p) => [p.id, p.pointId]));
  const seenOn = (a: string, b: string) => {
    const f = doc.features.find((x) => x.points.length === 2 && !x.closed && legsOf(x.points, x.closed).some(([u, v]) => (u === a && v === b) || (u === b && v === a)));
    if (!f) return [];
    const now = f.points.map((id) => numberOf.get(id) ?? "?").join(" ");
    return [doc.sketch?.check, doc.sketch?.crossCheck].flatMap((c) => c?.items.find((x) => x.key === `feature:${f.id}` && x.points.join(" ") === now)?.clitches ?? []);
  };
  const sSaid = (c: { kind: string; side: string }) => (c.kind === "full" ? `a whole S${c.side === "inside" || c.side === "outside" ? ` on the stroke ${c.side === "inside" ? "nearer" : "farther from"} the land` : c.side === "across" ? " across both strokes" : ""}` : c.kind === "half" ? `half an S${c.side === "inside" ? " on the land's side" : c.side === "outside" ? " outside the land" : ", its side unclear"}` : "an S it can't tell is whole or half");
  return [...asked.entries()].map(([key, { pair, what, code, along }]) => {
    const [a, b] = pair;
    const names = landsBeside(doc, byId, { from: a, to: b, at: 0.5 }, num(a), num(b));
    const offers: ClitchOffer[] = [
      { kind: "full", from: a, to: b, at: 0.5, reads: 0, words: "full, both lands'" },
      { kind: "half", from: a, to: b, side: "left", at: 0.5, reads: 0, words: `half, on the side of ${names.left}` },
      { kind: "half", from: a, to: b, side: "right", at: 0.5, reads: 0, words: `half, on the side of ${names.right}` },
    ];
    // A wall read in pieces is named by the side it runs along; its clitch goes on its longest piece.
    const name = along ? `${code ? `the ${code}` : "the line"} along ${num(along[0])} to ${num(along[1])}` : `${code ? `the ${code} ` : "the line "}from ${num(a)} to ${num(b)}`;
    const where = what === "strip" ? "It's the posts' line of the reservation strip beside the road" : what === "double" ? "It's drawn double beside the road" : "It runs along the land's boundary";
    return {
      key,
      pair,
      text: kept.has(key) ? `No clitch on ${name}, as you said. ${where}.` : `No clitch says whose ${name} is yet. ${where}.`,
      evidence: [
        "Your plans mark whose each boundary wall or fence is with a clitch, and a sketch doesn't always show it.",
        ...(what === "strip" || what === "double" ? ["A full clitch here is drawn across both of the road side's lines."] : []),
        ...(seenOn(a, b).length > 0 ? [`An independent check of the sketch sees ${seenOn(a, b).map(sSaid).join(" and ")} drawn on it.`] : []),
      ],
      offers,
    };
  });
}

/**
 * The questions: each holds the approval until the surveyor adds the clitch their plan shows or says there's none, since a boundary left
 * without its ownership mark says less than the survey found. "None" is kept, and said.
 */
export function unsaidClitchFindings(doc: SurveyDocument, points: readonly SurveyPoint[]): Finding[] {
  const kept = new Set(doc.kept);
  return unsaidClitches(doc, points).map((u): Finding => {
    if (kept.has(u.key)) return { code: "CLITCH_NONE_KEPT", severity: "information", message: u.text, target: { kind: "project" }, action: "Add a clitch on the Selected tab if it has one after all.", blocks: [], keep: { key: u.key, kept: true } };
    return { code: "CLITCH_UNSAID", severity: "professional_review", message: u.text, target: { kind: "project" }, detail: u.evidence.join(" "), action: "Add the clitch your plan shows, or say there's none.", blocks: ["approval"], keep: { key: u.key, kept: false }, clitch: { offers: u.offers } };
  });
}
