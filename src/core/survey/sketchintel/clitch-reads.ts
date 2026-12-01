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
import { correctedDrawing, correctedReadings } from "./corrected";
import { photoPlaces } from "./placement";
import { indexPoints, matchPoint } from "./match";
import { withConstructed } from "../construct";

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

/** Two shots closer than this, metres, are one place (a post shot twice): a clitch read between them is put on its line by its place. */
export const ONE_PLACE_M = 0.5;
/** How far a mark may be from a drawn leg on the photo, in its pixels, to be on it (a few strokes' width, beside the writing's offset). */
export const ON_LINE_PX = 60;
/** How much nearer one leg must be than any other line for a mark to be put on it by its place: this many times, and this many pixels. */
export const PLAINLY_NEARER = 1.6;
export const PLAINLY_NEARER_PX = 12;
/** How far inside a leg's ends, as a share of it, a mark must be to be on it: one past an end has no surveyed leg (review of stage 334). */
export const ALONG_INSIDE = 0.05;

const isLot = (land: Land) => Boolean(land && "lot" in land);
const times = (n: number) => `${n} ${n === 1 ? "time" : "times"}`;

/** Why a read's numbers name no leg, said once each: an end that couldn't be read (both ends, said together), one not surveyed, one shared. */
function endsUnread(ms: readonly { label: string; point: SurveyPoint | null; how: string }[]): string[] {
  const unread = ms.filter((m) => !m.point && m.how !== "ambiguous" && m.label.trim() === "?").length;
  return [
    ...(unread === 2 ? ["the numbers at both its ends couldn't be read"] : unread === 1 ? ["a number at its end couldn't be read"] : []),
    ...ms.filter((m) => !m.point && (m.how === "ambiguous" || m.label.trim() !== "?")).map((m) => (m.how === "ambiguous" ? `${m.label} is the number of more than one surveyed point` : `${m.label} isn't a surveyed point`)),
  ];
}

/** The clitches the reads saw on the sketch, one card a line, without the lines the surveyor has already said a clitch for. */
export function readClitches(doc: SurveyDocument, points: readonly SurveyPoint[]): ClitchRead[] {
  const raw = doc.sketch?.drawing;
  if (!raw?.clitches || raw.clitches.length === 0) return [];
  // Read with the surveyor's corrections of point numbers applied (stage 249), as every other drawn thing is.
  const seen = correctedDrawing(raw, doc.sketch?.corrections ?? []).clitches ?? [];
  // With the corners worked out from surveyed points, as the plan draws and checks them (review of stage 334): a mark on a house's side
  // through one is put on that side, never the next.
  const all = withConstructed(points, doc);
  const index = indexPoints(all);
  const byId = new Map(all.map((p) => [p.id, p]));
  const out: ClitchRead[] = [];
  const unplaced = new Set<string>();
  type Seen = (typeof seen)[number];
  // Each read with the point its stretch starts at, where along it the mark is when its place on the photo put it there, and why.
  const groups = new Map<string, { a: SurveyPoint; b: SurveyPoint; reads: Seen[]; firsts: string[]; ts: (number | null)[]; notes: Set<string>; byPlace: boolean }>();
  // Where each surveyed point is on each photo, from the numbers written there (stage 254), with the surveyor's corrections: worked out
  // once a point and photo (review of stage 334: every leg and read worked it out again).
  const readings = correctedReadings(doc.sketch?.readings ?? [], doc.sketch?.corrections ?? []);
  const placed = readings.filter((r) => r.kind === "point" && r.photo).map((r) => ({ label: r.text, file: r.file, x: r.photo!.x, y: r.photo!.y, id: r.id }));
  const fits = new Map<string, ((p: SurveyPoint) => { x: number; y: number }) | null>();
  const fitFor = (file: string) => {
    if (!fits.has(file)) {
      const f = photoPlaces(placed, all, file);
      const memo = new Map<string, { x: number; y: number }>();
      fits.set(file, f ? (q) => memo.get(q.id) ?? memo.set(q.id, f(q)).get(q.id)! : null);
    }
    return fits.get(file) ?? null;
  };
  // Every leg the plan draws a line along, once, with the printed line it's on: a line's, a lot's side, a road's edge; none shorter than
  // two shots of one place.
  const legs: { u: SurveyPoint; v: SurveyPoint; line: string }[] = [];
  const seenLeg = new Set<string>();
  const addRun = (ids: readonly string[], closed: boolean) => {
    for (let k = 0; k + (closed ? 0 : 1) < ids.length; k++) {
      const [x, y] = [byId.get(ids[k]!), byId.get(ids[(k + 1) % ids.length]!)];
      if (!x || !y || x.id === y.id || Math.hypot(y.e - x.e, y.n - x.n) < ONE_PLACE_M) continue;
      const key = [x.id, y.id].sort().join("|");
      if (seenLeg.has(key)) continue;
      seenLeg.add(key);
      legs.push({ u: x, v: y, line: printedLine(doc, byId, x.id, y.id) });
    }
  };
  for (const f of doc.features) addRun(f.points, f.closed);
  for (const l of doc.lots) if (l.points.length >= 3) addRun(l.points, true);
  for (const r of doc.roads) for (const e of [r.edgeA, r.edgeB]) addRun(e, false);
  /**
   * The drawn leg a mark is on, by its place on the photo (stage 334): of every leg the plan draws, the one the fit of the photo's
   * numbers puts nearest it, when the mark lies along it (not past its ends), within ON_LINE_PX, through the end that was read when there
   * is one, and plainly nearer than every other printed line, each measured (review of stage 334).
   */
  const onLineAt = (c: Seen, known: readonly SurveyPoint[]): { a: SurveyPoint; b: SurveyPoint; t: number } | null => {
    const fit = c.place ? fitFor(c.file) : null;
    if (!fit || !c.place) return null;
    const { x, y } = c.place;
    const near = legs
      .map((l) => {
        const [pu, pv] = [fit(l.u), fit(l.v)];
        const [dx, dy] = [pv.x - pu.x, pv.y - pu.y];
        const len2 = dx * dx + dy * dy || 1;
        const along = ((x - pu.x) * dx + (y - pu.y) * dy) / len2;
        const t = Math.max(0, Math.min(1, along));
        return { ...l, along, t, d: Math.hypot(x - (pu.x + dx * t), y - (pu.y + dy * t)) };
      })
      .sort((m, n) => m.d - n.d);
    const best = near[0];
    if (!best || best.d > ON_LINE_PX || best.along < ALONG_INSIDE || best.along > 1 - ALONG_INSIDE) return null;
    if (known.length > 0 && !known.some((k) => k.id === best.u.id || k.id === best.v.id)) return null;
    const other = near.find((l) => l.line !== best.line);
    if (other && (other.d < best.d * PLAINLY_NEARER || other.d - best.d < PLAINLY_NEARER_PX)) return null;
    // Kept from the end that was read, so the mark's place along it is counted from there.
    const swap = known.length === 1 && known[0]!.id === best.v.id;
    return swap ? { a: best.v, b: best.u, t: 1 - best.t } : { a: best.u, b: best.v, t: best.t };
  };
  for (const c of seen) {
    const ma = matchPoint(c.from, index);
    const mb = matchPoint(c.to, index);
    let [a, b] = [ma.point, mb.point];
    let t: number | null = null;
    let note: string | null = null;
    // As read, when its two numbers are a leg the plan draws, longer than two shots of one place; else by where the mark is. Never
    // when a number is shared by two surveyed points: a sketch never chooses between surveyed points (match.ts).
    const shared = ma.how === "ambiguous" || mb.how === "ambiguous";
    const same = Boolean(a && b && a.id === b.id);
    const short = Boolean(a && b && !same && Math.hypot(b.e - a.e, b.n - a.n) < ONE_PLACE_M);
    const drawn = Boolean(a && b && !same && clitchLeg(doc, a.id, b.id));
    if (!shared && !(drawn && !short)) {
      const known = same ? [a!] : [a, b].filter((x): x is SurveyPoint => Boolean(x));
      const got = onLineAt(c, known);
      if (got) {
        // The reason it wasn't taken as read, as it is (review of stage 334).
        const why = [
          ...endsUnread([ma, mb]),
          ...(same ? [`${c.from} and ${c.to} are one point`] : short ? ["those are two shots of one place"] : a && b && !drawn ? [`the plan draws no line from ${a.pointId} to ${b.pointId}`] : []),
        ];
        note = `It was read on ${c.from} to ${c.to}, but ${why.join(" and ")}: where the mark is drawn puts it on the line from ${got.a.pointId} to ${got.b.pointId}.`;
        [a, b, t] = [got.a, got.b, got.t];
      }
    }
    if (!a || !b || a.id === b.id) {
      const what = `${c.file}|${[c.from, c.to].sort().join("|")}`;
      if (unplaced.has(what)) continue;
      unplaced.add(what);
      // A number two surveyed points share is said so, never as one that isn't surveyed (review of stage 333).
      const why = endsUnread([ma, mb]);
      const where = c.place ? " and where it's drawn doesn't put it plainly on one line the plan draws" : "";
      out.push({ key: "", file: c.file, pair: null, text: `The sketch draws a clitch on ${c.from} to ${c.to}, but ${why.length > 0 ? why.join(" and ") : "those are one point"}${where}, so it can't be put on the plan.`, evidence: [`Read from ${c.file}.`], offers: [], clear: false });
      continue;
    }
    // Kept in the order of the points' ids, so the reads of one line, whichever way round, are one card.
    const [p, q] = a.id < b.id ? [a, b] : [b, a];
    const key = clitchKey(p.id, q.id);
    const g = groups.get(key) ?? { a: p, b: q, reads: [], firsts: [], ts: [], notes: new Set<string>(), byPlace: false };
    g.reads.push(c);
    g.firsts.push(a.id);
    g.ts.push(t);
    if (note) g.notes.add(note);
    if (t !== null) g.byPlace = true;
    groups.set(key, g);
  }
  // The legs the sketch draws as two strokes (a wall), by their surveyed points (stage 335). Between two numbers the sketch line reads,
  // over any it couldn't (?, a corner, a shared number), every leg of the plan's line from the one to the other counts (review of stage
  // 335): a sketch that skips a point the plan's line has still draws that wall double.
  const doubleOnSketch = new Set<string>();
  const planPaths = doc.features.map((f) => ({ ids: f.points, closed: f.closed }));
  const legsBetween = (u: string, v: string): string[][] => {
    for (const p of planPaths) {
      const [i, j] = [p.ids.indexOf(u), p.ids.indexOf(v)];
      if (i < 0 || j < 0 || i === j) continue;
      const [lo, hi] = i < j ? [i, j] : [j, i];
      const run = p.ids.slice(lo, hi + 1);
      // A closed outline is walked the short way round.
      const other = p.closed ? [...p.ids.slice(hi), ...p.ids.slice(0, lo + 1)] : null;
      const path = other && other.length < run.length ? other : run;
      return path.slice(1).map((x, k) => [path[k]!, x]);
    }
    return [[u, v]];
  };
  for (const l of correctedDrawing(raw, doc.sketch?.corrections ?? []).lines) {
    if (l.style !== "double") continue;
    const ids = l.points.map((x) => matchPoint(x, index).point?.id ?? null).filter((x): x is string => Boolean(x));
    const n = ids.length;
    for (let k = 0; k + (l.closes ? 0 : 1) < n; k++) {
      const [u, v] = [ids[k]!, ids[(k + 1) % n]!];
      if (u === v) continue;
      for (const [x, y] of legsBetween(u, v)) doubleOnSketch.add([x!, y!].sort().join("|"));
    }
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
    // A wall the sketch draws as two strokes, with an S on one of them, is printed as one line with a half clitch on that stroke's side
    // (the surveyor's plan 2936 and the owner's word, 2026-12-01). An S across both strokes stays full (a shared wall); one whose stroke
    // wasn't said is asked, full or a half on either side. Never a building's side: a building takes a full clitch (review of stage 335).
    const wallDrawnDouble = leg.kind !== "building" && doubleOnSketch.has([a.id, b.id].sort().join("|"));
    let printedAsHalf = false;
    let strokeUnsaid = false;
    const votes = new Map<string, Set<number>>();
    const vote = (k: string, r: number) => votes.set(k, (votes.get(k) ?? new Set()).add(r));
    const ats: number[] = [];
    g.reads.forEach((c, k) => {
      // A read kept the other way round puts its place from the other end. A mark put on its line by its place on the photo is drawn
      // where it is along it; else where the read says, in words.
      const flipped = g.firsts[k] !== a.id;
      const along = g.ts[k] ?? (c.along === "near the first" ? 0.25 : c.along === "near the second" ? 0.75 : 0.5);
      ats.push(flipped ? 1 - along : along);
      const halfSides: ClitchSide[] = c.side === "inside" && inside ? [inside] : c.side === "outside" && inside ? [inside === "left" ? "right" : "left"] : ["left", "right"];
      if (wallDrawnDouble && (c.kind === "full" || c.kind === "unsure")) {
        const stroke = (c.side === "inside" || c.side === "outside") && inside;
        if (c.kind === "full" && c.side === "across") {
          vote("full", readOf(c));
          return;
        }
        if (stroke) {
          printedAsHalf = true;
          vote(`half:${halfSides[0]}`, readOf(c));
          if (c.kind === "unsure") vote("full", readOf(c));
          return;
        }
        strokeUnsaid = true;
        vote("full", readOf(c));
        for (const s of halfSides) vote(`half:${s}`, readOf(c));
        return;
      }
      if (c.kind === "full" || c.kind === "unsure") vote("full", readOf(c));
      if (c.kind === "half" || c.kind === "unsure") for (const s of halfSides) vote(`half:${s}`, readOf(c));
    });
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
    // Never when a read was put on its line by where it's drawn (review of stage 334): the reads agree on the place, but which line that is
    // was Farbaek's working out, from numbers written beside their corners, so the surveyor is asked.
    const clear = offers.length === 1 && readers >= 2 && unsure === 0 && !g.byPlace && !(leg.kind === "building" && offers[0]!.kind === "half");
    const evidence = [
      `${from}: ${readers === 1 ? "one read saw it" : `${readers} reads saw it`}, ${seenAs.join(", ")}.`,
      ...g.notes,
      ...(printedAsHalf ? ["The sketch draws this wall as two lines with an S on one of them: your plans print such a wall as one line with a half clitch on the side of the line the S is drawn on."] : []),
      ...(strokeUnsaid ? ["The sketch draws this wall as two lines, but the reads didn't say which of them the S is on, or whether it crosses both: full, or a half on either side, is offered."] : []),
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
