/**
 * The field points, checked against the plan (stage 344, ADR 0346). A surveyor checks a plan drawn from field data the way CAD offices
 * do: every surveyed point on the drawing with an X and its number, beside the linework, until each point is accounted for; then the
 * point layers are switched off for the final plot, and the points stay in the file.
 *
 * Here, for each surveyed point: every use the plan makes of it (a lot's corner, a line through it, a mark, words beside it), whether it's
 * on the plan at all, the points within one mark of it (two shots of one post), and the findings that name it, in plain words. And the
 * plan's field points setting, changed only by these functions, each touching only `fieldPoints`. Nothing here changes a point: field
 * data is never edited, and a point hidden on the drawing is still every bit of the field data.
 */
import { codeOf, entryFor } from "./codes";
import { recipeInputs } from "./construct";
import { clitchPoints, FIELD_HIDDEN_MAX, lotName, newFieldPoints, type FieldPointLabel, type SurveyDocument } from "./document";
import type { SurveyPoint } from "./parcel";
import type { Finding } from "./qc";
import type { ReconnectTarget } from "./reconnect";
import { drawnAsMark } from "./sheet/draw";
import { librarySymbol } from "./symbols/library";

/** Two surveyed points this close are one mark shot twice (a corner and the post beside it), metres: as the sketch reader's ONE_MARK_M. */
export const FIELD_ONE_MARK_M = 0.15;
/** More points than this to mark: none are drawn, and the Points tab says why (the drawing stays quick). */
export const FIELD_MARKS_MAX = 5000;
/** More points than this marked: their numbers are left off, and read on the Points tab. */
export const FIELD_LABELS_MAX = 2000;

export type PointUseKind = "corner" | "line" | "road" | "strip" | "symbol" | "mark" | "text" | "dimension" | "clitch" | "worked";

/** One use the plan makes of a surveyed point. */
export interface PointUse {
  kind: PointUseKind;
  /** What to select on the drawing for it: lot:, feature:, road:, strip:, pt:, text:, dim:, clitch: or corner: and its id. */
  entity: string;
  /** "Corner of lot B1", "On the WF line 10, 9 and 7", "Mark CP", "Words "Gate" beside it". */
  words: string;
  /** Where "Use another point here" applies. */
  reconnect?: ReconnectTarget;
  /** Where "Take it off this line" applies. */
  takeOff?: { feature: string; index: number };
}

export type FieldPointStatus = "on_plan" | "mark" | "not_on_plan";

export interface FieldPointFact {
  point: SurveyPoint;
  uses: PointUse[];
  status: FieldPointStatus;
  /** Hidden on the drawing one by one. */
  hidden: boolean;
  /** Other surveyed points within one mark of it, nearest first, metres. */
  near: { point: SurveyPoint; m: number }[];
  /** Its code is a line's code, but no line goes through it: a shot the linework may have missed. */
  codedUnused: string | null;
  /** The findings that name it. */
  findings: Finding[];
  /** Something to look at: a finding, a line's code with no line, or one shot of a mark used and the other not. */
  needsLook: boolean;
}

export interface FieldPointsSummary {
  total: number;
  onPlan: number;
  marks: number;
  notOnPlan: number;
  hidden: number;
  needLook: number;
}

const list = (xs: readonly string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const metres = (m: number) => `${m.toFixed(2)} m`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Whether the plan draws its field points (absent, on a plan made before them: no). */
export const printsFieldPoints = (doc: SurveyDocument): boolean => doc.fieldPoints?.shown === true;

const planParts = new WeakMap<SurveyDocument, SurveyDocument>();
/** The plan without its field points setting: what the plan itself draws and checks, whichever way the field points are set. */
export function planPartOf(doc: SurveyDocument): SurveyDocument {
  if (!doc.fieldPoints) return doc;
  const cached = planParts.get(doc);
  if (cached) return cached;
  const { fieldPoints: _drop, ...rest } = doc;
  void _drop;
  planParts.set(doc, rest);
  return rest;
}

/** Point numbers in the order a surveyor reads them: 2 before 10, 10A before 10B. A plain comparison, so every browser agrees. */
export function naturalCompare(a: string, b: string): number {
  const parts = (s: string) => s.match(/\d+|\D+/g) ?? [];
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const [p, q] = [x[i]!, y[i]!];
    const digits = /^\d/.test(p) && /^\d/.test(q);
    if (digits) {
      const d = Number(p) - Number(q);
      if (d !== 0) return d;
      if (p.length !== q.length) return p.length - q.length;
    } else if (p !== q) return p < q ? -1 : 1;
  }
  return x.length - y.length;
}

/** Every use the plan makes of each point, by point id. Derived from the plan every time; never stored. */
export function pointUses(doc: SurveyDocument, points: readonly SurveyPoint[]): Map<string, PointUse[]> {
  const out = new Map<string, PointUse[]>();
  const byId = new Map(points.map((p) => [p.id, p]));
  const add = (id: string, use: PointUse) => out.set(id, [...(out.get(id) ?? []), use]);
  const numbers = (ids: readonly string[]) => ids.map((id) => byId.get(id)?.pointId ?? "a worked-out corner");
  for (const l of doc.lots) {
    const name = lotName(l).trim();
    const words = name ? `Corner of lot ${name}` : doc.lots.length === 1 ? "Corner of the lot" : "Corner of a lot";
    l.points.forEach((id, index) => add(id, { kind: "corner", entity: `lot:${l.id}`, words, reconnect: { owner: "lot", id: l.id, index } }));
  }
  for (const f of doc.features) {
    const code = f.code.trim();
    const through = list(numbers(f.points));
    const words = f.closed ? (code ? `On the ${code} outline through ${through}` : `On an outline through ${through}`) : code ? `On the ${code} line ${through}` : `On a line through ${through}`;
    // A line keeps two points, an outline three: one fewer can't be drawn.
    const spare = f.points.length > (f.closed ? 3 : 2);
    f.points.forEach((id, index) => add(id, { kind: "line", entity: `feature:${f.id}`, words, reconnect: { owner: "feature", id: f.id, index }, ...(spare ? { takeOff: { feature: f.id, index } } : {}) }));
  }
  for (const r of doc.roads) {
    const words = r.name.trim() ? `On the edge of ${r.name.trim()}` : "On a road's edge";
    r.edgeA.forEach((id, index) => add(id, { kind: "road", entity: `road:${r.id}`, words, reconnect: { owner: "road", id: r.id, edge: "A", index } }));
    r.edgeB.forEach((id, index) => add(id, { kind: "road", entity: `road:${r.id}`, words, reconnect: { owner: "road", id: r.id, edge: "B", index } }));
  }
  for (const s of doc.strips ?? []) for (const id of [s.from, s.to]) add(id, { kind: "strip", entity: `strip:${s.id}`, words: `A post of the strip "${s.label.trim() || "Reservation"}"` });
  const given = new Set<string>();
  for (const s of doc.symbols ?? []) {
    given.add(s.point);
    add(s.point, { kind: "symbol", entity: `pt:${s.point}`, words: `Drawn as ${s.code}`, reconnect: { owner: "symbol", id: s.id } });
  }
  for (const p of points) {
    if (given.has(p.id) || !drawnAsMark(doc, p)) continue;
    const e = entryFor(doc.codes, codeOf(p.code));
    add(p.id, { kind: "mark", entity: `pt:${p.id}`, words: `Mark ${e?.code ?? codeOf(p.code)}, by its code` });
  }
  // Symbols placed at the point from the library (stage 346), drawn as marks are.
  // One hidden, or all switched off, isn't drawn, so it isn't a use: the point then shows as not on the plan, and its X is drawn.
  for (const s of doc.placedSymbols?.shown ? doc.placedSymbols.items : []) if ("point" in s.at && !s.hidden) add(s.at.point, { kind: "symbol", entity: `sym:${s.id}`, words: `${librarySymbol(s.symbol)?.name ?? "A symbol"} placed here` });
  for (const t of doc.texts ?? []) for (const id of t.along ? [t.at, t.along] : [t.at]) add(id, { kind: "text", entity: `text:${t.id}`, words: `Words "${t.text.trim()}" beside it` });
  for (const d of doc.dimensions ?? []) for (const id of [d.from, d.to]) add(id, { kind: "dimension", entity: `dim:${d.id}`, words: "An end of a dimension line" });
  for (const c of doc.clitches ?? []) for (const id of new Set(clitchPoints(c))) add(id, { kind: "clitch", entity: `clitch:${c.id}`, words: "Under a clitch" });
  for (const c of doc.constructed ?? []) {
    for (const id of new Set(recipeInputs(c))) add(id, { kind: "worked", entity: `corner:${c.id}`, words: c.kind === "square" ? "Used to work out a square corner" : `Used to work out ${c.name}` });
  }
  return out;
}

/** The surveyed points the plan uses or draws as marks: one rule for "only those not on the plan" and the Points tab's filter. */
export function onPlanIds(doc: SurveyDocument, points: readonly SurveyPoint[]): Set<string> {
  return new Set([...pointUses(doc, points).keys()]);
}

/** Points within `FIELD_ONE_MARK_M` of each other, by a grid of that size: each point's neighbours, nearest first. */
function nearPairs(points: readonly SurveyPoint[]): Map<string, { point: SurveyPoint; m: number }[]> {
  const out = new Map<string, { point: SurveyPoint; m: number }[]>();
  const cell = FIELD_ONE_MARK_M;
  const grid = new Map<string, SurveyPoint[]>();
  const key = (i: number, j: number) => `${i}|${j}`;
  // Lists grown in place, never copied: many points at one spot stay quick (review of stage 344).
  for (const p of points) {
    const k = key(Math.floor(p.e / cell), Math.floor(p.n / cell));
    const cellPoints = grid.get(k);
    if (cellPoints) cellPoints.push(p);
    else grid.set(k, [p]);
  }
  for (const p of points) {
    const [i, j] = [Math.floor(p.e / cell), Math.floor(p.n / cell)];
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        for (const q of grid.get(key(i + di, j + dj)) ?? []) {
          if (q.id === p.id) continue;
          const m = Math.hypot(q.e - p.e, q.n - p.n);
          if (m > FIELD_ONE_MARK_M) continue;
          const mine = out.get(p.id);
          if (mine) mine.push({ point: q, m });
          else out.set(p.id, [{ point: q, m }]);
        }
  }
  for (const v of out.values()) v.sort((a, b) => a.m - b.m);
  return out;
}

/** What the plan does with each surveyed point, and what to look at, with a summary. `findings` are the plan's own. */
export function fieldPointFacts(doc: SurveyDocument, points: readonly SurveyPoint[], findings: readonly Finding[]): { rows: FieldPointFact[]; summary: FieldPointsSummary } {
  const uses = pointUses(doc, points);
  const near = nearPairs(points);
  const hidden = new Set(doc.fieldPoints?.hidden ?? []);
  const rows = points.map((point): FieldPointFact => {
    const mine = uses.get(point.id) ?? [];
    const status: FieldPointStatus = mine.length === 0 ? "not_on_plan" : mine.every((u) => u.kind === "mark" || u.kind === "symbol") ? "mark" : "on_plan";
    const e = entryFor(doc.codes, codeOf(point.code));
    const lineCode = e && (e.kind === "line" || e.kind === "outline") && !mine.some((u) => u.kind === "line");
    const codedUnused = lineCode ? `Coded ${e.code}, ${e.meaning ? `the code list's ${e.meaning.toLowerCase()}` : "a line's code"}, but no line on the plan goes through it.` : null;
    const named = findings.filter((f) => f.target.kind === "point" && f.target.id === point.id);
    const others = near.get(point.id) ?? [];
    // One shot of a mark on the plan and the other not: which one the plan should use is worth a look.
    const oneUsed = others.some((o) => (uses.get(o.point.id)?.length ?? 0) > 0 !== mine.length > 0);
    return { point, uses: mine, status, hidden: hidden.has(point.id), near: others, codedUnused, findings: named, needsLook: named.some((f) => f.code !== "POINT_CORRECTED") || codedUnused !== null || oneUsed };
  });
  rows.sort((a, b) => naturalCompare(a.point.pointId, b.point.pointId));
  const summary: FieldPointsSummary = {
    total: rows.length,
    onPlan: rows.filter((r) => r.status === "on_plan").length,
    marks: rows.filter((r) => r.status === "mark").length,
    notOnPlan: rows.filter((r) => r.status === "not_on_plan").length,
    hidden: rows.filter((r) => r.hidden).length,
    needLook: rows.filter((r) => r.needsLook).length,
  };
  return { rows, summary };
}

/** The summary in one or two sentences, with real counts. */
export function summaryWords(s: FieldPointsSummary): string {
  if (s.total === 0) return "No surveyed points yet: import the field data first.";
  const on = s.onPlan + s.marks;
  const head = on === s.total ? `${plural(s.total, "surveyed point", "surveyed points")}, ${s.total === 1 ? "on the plan" : "all on the plan"}.` : `${plural(s.total, "surveyed point", "surveyed points")}: ${on} on the plan, ${s.notOnPlan} not on it.`;
  const look = s.needLook > 0 ? ` ${s.needLook} ${s.needLook === 1 ? "needs" : "need"} a look.` : "";
  const hid = s.hidden > 0 ? ` ${s.hidden} ${s.hidden === 1 ? "is" : "are"} hidden on the drawing.` : "";
  return `${head}${look}${hid}`;
}

/** What the plan does with a point, in a few words, for a row of a list. */
export function pointWords(f: Pick<FieldPointFact, "uses">): string {
  if (f.uses.length === 0) return "Not on the plan";
  const first = f.uses[0]!.words;
  return f.uses.length > 1 ? `${first}, and ${f.uses.length - 1} more` : first;
}

/** What's known about one point, in sentences. */
export function factLines(f: FieldPointFact): string[] {
  const out: string[] = [];
  if (f.uses.length === 0) out.push("Not on the plan: nothing the plan draws uses it. If the plan needs this shot, draw a line from it, or use it in place of another point.");
  for (const n of f.near) out.push(`${f.point.pointId} is ${metres(n.m)} from ${n.point.pointId}: two shots of one mark, as a corner and the post beside it are.`);
  if (f.codedUnused) out.push(f.codedUnused);
  for (const x of f.findings.slice(0, 3)) out.push(x.message);
  return out;
}

type FieldPoints = NonNullable<SurveyDocument["fieldPoints"]>;
const fieldOf = (doc: SurveyDocument): FieldPoints => doc.fieldPoints ?? { ...newFieldPoints(), shown: false };

/** The plan with its field points shown or hidden: one press, only the setting changes. */
export function setFieldPointsShown(doc: SurveyDocument, shown: boolean): SurveyDocument {
  return { ...doc, fieldPoints: { ...fieldOf(doc), shown } };
}

/** The plan with these points hidden on the drawing, or shown again; at most `FIELD_HIDDEN_MAX` hidden one by one. */
export function setFieldPointsHidden(doc: SurveyDocument, ids: readonly string[], hide: boolean): { ok: true; doc: SurveyDocument } | { ok: false; problem: string } {
  const now = fieldOf(doc);
  const set = new Set(now.hidden);
  for (const id of ids) {
    if (hide) set.add(id);
    else set.delete(id);
  }
  if (set.size > FIELD_HIDDEN_MAX) return { ok: false, problem: `A plan hides at most ${FIELD_HIDDEN_MAX.toLocaleString("en")} points one by one. Hide the field points altogether, or mark only those not on the plan.` };
  return { ok: true, doc: { ...doc, fieldPoints: { ...now, hidden: [...set] } } };
}

/** Only the points the plan doesn't use marked, or every point again. */
export function setFieldPointsOnly(doc: SurveyDocument, only: "unused" | null): SurveyDocument {
  const { only: _drop, ...rest } = fieldOf(doc);
  void _drop;
  return { ...doc, fieldPoints: only ? { ...rest, only } : rest };
}

/** What's written beside each field point. */
export function setFieldPointsLabel(doc: SurveyDocument, label: FieldPointLabel): SurveyDocument {
  return { ...doc, fieldPoints: { ...fieldOf(doc), label } };
}

/** Everything hidden shown again, and every point marked: the field data as it is. */
export function showAllFieldPoints(doc: SurveyDocument): SurveyDocument {
  const { only: _drop, ...rest } = fieldOf(doc);
  void _drop;
  return { ...doc, fieldPoints: { ...rest, shown: true, hidden: [] } };
}

/** Hidden points that aren't this project's: a plan names only its own. */
export function unknownFieldPoints(doc: SurveyDocument, known: ReadonlySet<string>): string[] {
  return (doc.fieldPoints?.hidden ?? []).filter((id) => !known.has(id));
}

/**
 * While the field points are drawn, the plan says so on the Check and Export steps (stage 344): what's shown prints, and a final plan
 * leaves them off. Never in the way: a check copy can be printed and approved as it is, by the surveyor's choice.
 */
export function fieldPointsFinding(doc: SurveyDocument, drawn: number, tooMany = false): Finding | null {
  if (printsFieldPoints(doc) && tooMany)
    return {
      code: "FIELD_POINTS_TOO_MANY",
      severity: "information",
      message: `More than ${FIELD_MARKS_MAX.toLocaleString("en")} points would be marked, so the field points aren't drawn: the drawing stays quick.`,
      target: { kind: "sheet" },
      action: "Mark only the points not on the plan, or hide some, on the Points tab beside the drawing. The field data keeps every point.",
      blocks: [],
    };
  if (!printsFieldPoints(doc) || drawn === 0) return null;
  return {
    code: "FIELD_POINTS_SHOWN",
    severity: "warning",
    message: `The field points are on the drawing: ${plural(drawn, "surveyed point prints", "surveyed points print")} with an X${doc.fieldPoints!.label === "none" ? "" : " and the words beside it"}.`,
    target: { kind: "sheet" },
    detail: "They're there to check the plan against the field data. Nothing else on the plan changes when they're hidden, and they can be shown again.",
    action: "When every point is checked, hide them on the Points tab beside the drawing for the final plan.",
    blocks: [],
  };
}
