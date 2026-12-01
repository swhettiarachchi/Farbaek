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
import { landsBeside, type Clitch } from "./clitch";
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
  const ask = (legs: [string, string][], what: string, code: string, along?: [string, string]) => {
    const usable = legs.filter((l) => len(l) >= 0.05);
    if (usable.length === 0 || usable.some((l) => said.has(line(l))) || (along && said.has(line(along)))) return;
    const pair = usable.reduce((x, y) => (len(y) > len(x) ? y : x));
    const k = clitchKey(pair[0], pair[1]);
    if (!asked.has(k)) asked.set(k, { pair, what, code, ...(along ? { along } : {}) });
  };
  // The lots' sides, by their corners: a wall read in pieces along one side is one wall, asked once, as a surveyor marks it once.
  const sides = doc.lots.flatMap((l) => l.points.map((id, i) => [id, l.points[(i + 1) % l.points.length]!] as [string, string]));
  const sideOf = (q: { e: number; n: number }): [string, string] | null => {
    for (const [u0, v0] of sides) {
      const [u, v] = [byId.get(u0), byId.get(v0)];
      if (!u || !v) continue;
      const l = Math.hypot(v.e - u.e, v.n - u.n);
      if (l < 0.01) continue;
      const t = ((q.e - u.e) * (v.e - u.e) + (q.n - u.n) * (v.n - u.n)) / (l * l);
      if (t >= -0.01 && t <= 1.01 && Math.abs((v.e - u.e) * (q.n - u.n) - (v.n - u.n) * (q.e - u.e)) / l <= ON_SIDE_M) return [u0, v0];
    }
    return null;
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
    if (f.layer === "BUILDINGS") continue;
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
  for (const g of bySide.values()) ask(g.legs, "boundary", g.code, g.legs.length > 1 && g.side ? g.side : undefined);
  // A reservation strip's posts' line (stage 336), whether or not a wall or fence is drawn on it: named by that line's code when one is.
  for (const s of doc.strips ?? []) {
    const on = doc.features.find((f) => legsOf(f.points, f.closed).some(([a, b]) => (a === s.from && b === s.to) || (a === s.to && b === s.from)));
    ask([[s.from, s.to]], "strip", on?.code.trim() ?? "");
  }
  const kept = new Set(doc.kept);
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
