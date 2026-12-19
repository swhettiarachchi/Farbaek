/**
 * Taking an old plan's import back (stage 366, ADR 0374). The editor's own Undo steps back through everything done since; this takes
 * back the import alone, whenever that is asked: each thing it put on the plan goes back to what was there before, with the mark it
 * had then, and anything the surveyor has changed since is left as they have it, and named.
 *
 * Several imports can be taken back in any order, and the plan is then what it would be had each never been made: a later one is worked
 * out again without the one that went, so taking it back too never brings back what had already been taken off. The plan's record of what
 * the paper says goes with the last import that used that scan: while another one from the same scan is still on the plan, the plan is
 * still checked against the paper, and that is said.
 *
 * A plan that is saved never loses a line of an old plan's writing by itself (inventoryOnSave), so that nothing that holds its approval
 * can vanish unseen. Taking a scan back is the surveyor's own choice, so the plan then says which scan it was and when, and the save
 * lets that scan's lines go, and no others.
 */
import { canonicalize } from "../../trust/canonical-json";
import { FIELD_KEY, FIELD_LABELS, fold, type DraftField } from "../ai-draft";
import { provenanceLive, READ_SOURCES_MAX, type Provenance, type SurveyDocument } from "../document";
import type { Finding } from "../qc";
import type { FiguresRecord } from "./figures";
import { tokensOf } from "./inventory";

type Read = NonNullable<SurveyDocument["detailsRead"]>;
type Parts = Partial<Record<keyof SurveyDocument, unknown>>;

/** The parts of the plan an import changed, before and after it, and the scans it read. */
export interface ImportPatch {
  before: Parts;
  after: Parts;
  /** By the hash of their bytes, as the plan's list of scans names them. */
  scans: string[];
}

const same = (a: unknown, b: unknown): boolean => (a === undefined || b === undefined ? a === b : canonicalize(a) === canonicalize(b));
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function importPatch(before: SurveyDocument, after: SurveyDocument, scans: readonly { sha256: string }[]): ImportPatch {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])] as (keyof SurveyDocument)[];
  // The marks are kept whole: a mark the import left alone can be changed later, over a value the import put there.
  const changed = keys.filter((k) => k === "provenance" || !same(before[k], after[k]));
  const pick = (d: SurveyDocument): Parts => Object.fromEntries(changed.filter((k) => d[k] !== undefined).map((k) => [k, structuredClone(d[k])]));
  return { before: pick(before), after: pick(after), scans: scans.map((x) => x.sha256) };
}

/** What tells one thing in a list from another: its id, a code by its letters, and a note by its words. */
function nameOf(item: unknown): string {
  if (isObject(item)) return typeof item.id === "string" ? `id:${item.id}` : typeof item.code === "string" ? `code:${item.code.toLowerCase()}` : canonicalize(item);
  return canonicalize(item);
}

const LABEL_BY_KEY = new Map<string, string>([...(Object.entries(FIELD_KEY) as [DraftField, string][]).map(([f, k]) => [k, FIELD_LABELS[f]] as const), ["sheet.planDate", "Signed on"]]);
const ROAD_WORDS: Record<string, string> = { name: "the road's name", start: "the words at the road's start", end: "the words at the road's end" };

/** What a part that was changed since is called, in words. */
function called(path: readonly string[], now: unknown): string {
  if (path[0] === "sheet") return LABEL_BY_KEY.get(path.join(".")) ?? "the title";
  if (path[0] === "roads") return ROAD_WORDS[path[2] ?? ""] ?? "the road";
  if (path[0] === "settings") return "the scale";
  if (path[0] === "codes") return `the code ${isObject(now) && typeof now.code === "string" ? now.code : (path[1] ?? "").replace(/^code:/, "").toUpperCase()}`.trim();
  if (isObject(now) && typeof now.text === "string") return now.text;
  return typeof now === "string" ? now : "one item";
}

// ---- Marks -----------------------------------------------------------------------------------------------------------------------------------

/** The plan's lists, by the word a mark's key begins with. */
const LISTS: Record<string, keyof SurveyDocument> = { lot: "lots", road: "roads", adjoining: "adjoining", text: "texts", feature: "features" };
/** The mark that stands for a part of the plan, by where the part is. */
function markOf(path: readonly string[]): string | null {
  if (path[0] === "sheet") return path.join(".");
  if (path[0] === "notes" || path[0] === "codes") return path[0];
  const list = Object.keys(LISTS).find((k) => LISTS[k] === path[0]);
  return list && path[1]?.startsWith("id:") ? `${list}:${path[1].slice(3)}` : null;
}
const partOf = (key: string): keyof SurveyDocument | null => (key.startsWith("sheet.") ? "sheet" : key === "notes" || key === "codes" ? key : (LISTS[key.split(":")[0]!] ?? null));

/** What a mark says was read or checked: a field's value, a label's words, a road's three. */
function valueOf(doc: Parts, key: string): unknown {
  const part = partOf(key);
  if (!part) return undefined;
  if (part === "sheet") return key.split(".").reduce<unknown>((v, k) => (isObject(v) ? v[k] : undefined), doc);
  if (part === "notes" || part === "codes") return doc[part];
  const item = ((doc[part] as Record<string, unknown>[] | undefined) ?? []).find((x) => x.id === key.slice(key.indexOf(":") + 1));
  if (!item) return undefined;
  return part === "roads" ? [item.name, item.start, item.end] : part === "lots" ? [item.label, item.sup] : item.text;
}

/**
 * Each mark beside the value it now stands for. A value that is what it was before the import has the mark it had then: a guess nobody
 * had checked isn't checked because what stood over it was. One the surveyor changed since keeps the mark it has now.
 */
function marksBack(now: Provenance, patch: ImportPatch, next: SurveyDocument, left: ReadonlySet<string>): Provenance {
  const [before, after] = [(patch.before.provenance ?? {}) as Provenance, (patch.after.provenance ?? {}) as Provenance];
  const out: Provenance = { ...now };
  for (const key of new Set([...Object.keys(before), ...Object.keys(after), ...Object.keys(now)])) {
    const part = partOf(key);
    const changed = part !== null && (part in patch.before || part in patch.after);
    const was = changed ? valueOf(patch.before, key) : valueOf(next, key);
    if (same(before[key], after[key]) && (!changed || same(was, valueOf(patch.after, key)))) continue;
    if (!same(valueOf(next, key), was) && (left.has(key) || !same(now[key], after[key]))) continue;
    if (before[key]) out[key] = structuredClone(before[key]);
    else delete out[key];
  }
  return out;
}

// ---- What was put on -------------------------------------------------------------------------------------------------------------------------

interface Left {
  key: string | null;
  name: string;
  /** Where it is, to tell one left because the surveyor changed it from one a later import put there. */
  at: string;
}

/** How alike two pieces of writing are, 0 to 1, by the words they share. */
function likeness(a: string, b: string): number {
  const [x, y] = [tokensOf(a), tokensOf(b)];
  const rest = [...y];
  let shared = 0;
  for (const w of x) {
    const i = rest.indexOf(w);
    if (i < 0) continue;
    rest.splice(i, 1);
    shared += 1;
  }
  return x.length + y.length === 0 ? 0 : (2 * shared) / (x.length + y.length);
}

function back(now: unknown, before: unknown, after: unknown, path: string[], left: Left[]): unknown {
  if (same(after, before) || same(now, before)) return now;
  if (same(now, after)) return structuredClone(before);
  if (isObject(now) && isObject(after) && isObject(before)) {
    const next: Record<string, unknown> = { ...now };
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const v = back(now[k], before[k], after[k], [...path, k], left);
      if (v === undefined) delete next[k];
      else next[k] = v;
    }
    return next;
  }
  if (Array.isArray(now) && Array.isArray(after) && (Array.isArray(before) || before === undefined)) {
    const was = new Map(((before as unknown[] | undefined) ?? []).map((x) => [nameOf(x), x]));
    const put = new Map(after.map((x) => [nameOf(x), x]));
    // A note has no name but its words: one the surveyor reworded since is told by how much of it is still there, and is theirs now.
    const theirs = now.filter((x): x is string => typeof x === "string" && !put.has(nameOf(x)) && !was.has(nameOf(x)));
    for (const x of after) {
      if (typeof x !== "string" || was.has(nameOf(x)) || now.includes(x)) continue;
      const near = theirs.map((t) => ({ t, like: likeness(x, t) })).sort((a, b) => b.like - a.like)[0];
      if (!near || near.like < 0.5) continue;
      theirs.splice(theirs.indexOf(near.t), 1);
      left.push({ key: markOf(path), name: near.t, at: path.join("/") });
    }
    return now.flatMap((x) => {
      const name = nameOf(x);
      const mine = put.get(name);
      if (mine === undefined) return [x];
      const v = back(x, was.get(name), mine, [...path, name], left);
      return v === undefined ? [] : [v];
    });
  }
  // An item added by the import and gone since is gone already; anything else the surveyor has changed is theirs.
  if (now !== undefined) left.push({ key: markOf(path), name: called(path, now), at: path.join("/") });
  return now;
}

// ---- The record of the read -------------------------------------------------------------------------------------------------------------------

/** Another import made in this visit, and whether what it put on still stands and it came after the one that is taken back. */
export interface OtherImport {
  patch: ImportPatch;
  stands: boolean;
  later: boolean;
}
const above = (o: OtherImport) => o.stands && o.later;

const hashes = (r: Read | undefined) => (r?.sources ?? []).map((x) => x.sha256);

/** Figures with each lot said to be from where its scan is in the list now, or null when one's scan is in it no more. */
function refiled(r: FiguresRecord | undefined, place: (file: number) => number | null): FiguresRecord | null {
  if (!r || !r.lots.every((l) => place(l.file) !== null)) return null;
  return { ...r, lots: r.lots.map((l) => ({ ...l, file: place(l.file)! })) };
}

/**
 * The plan's record of what old plans say, without this import's part of it. `doc` is the plan with everything else already back, and
 * `left` the marks of what the surveyor had changed.
 */
function recordBack(cur: Read | undefined, patch: ImportPatch, others: readonly OtherImport[], doc: SurveyDocument, left: ReadonlySet<string>): { read: Read | undefined; said: string[] } {
  const [was, put] = [patch.before.detailsRead as Read | undefined, patch.after.detailsRead as Read | undefined];
  if (!cur || same(was, put)) return { read: cur, said: [] };
  const had = cur.sources ?? [];
  const earlier = new Set(hashes(was));
  // A scan is let go when this import brought it, and nothing that came from it stands any more: no later import of it, and no detail
  // read from it by another way since.
  const used = new Set(others.filter(above).flatMap((o) => o.patch.scans));
  const own = (k: string, t: unknown) => same(t, put?.trace?.[k]) && !same(t, was?.trace?.[k]);
  for (const [k, t] of Object.entries(cur.trace ?? {})) if (!own(k, t) && doc.provenance[k]?.source === "ai_photo" && provenanceLive(doc, k) && had[t.file - 1]) used.add(had[t.file - 1]!.sha256);
  const gone = new Set(hashes(put).filter((h) => !earlier.has(h) && !used.has(h)));
  // Nothing that stands came from these scans after this import, so what it said of them goes back to what was said before.
  const last = gone.size > 0 || patch.scans.every((h) => !used.has(h));
  const staying = had.filter((x) => patch.scans.includes(x.sha256) && !gone.has(x.sha256)).map((x) => x.name);
  const said = staying.length > 0 ? [`The list of what ${staying.join(" and ")} ${staying.length === 1 ? "says" : "say"} stays with your plan, as other details from ${staying.length === 1 ? "it" : "them"} are still on it.`] : [];
  // The last thing done to the record: it goes back whole.
  if (same(cur, put) && [...used].every((h) => earlier.has(h))) return { read: structuredClone(was), said };

  const sources = had.filter((x) => !gone.has(x.sha256));
  const placeIn = (list: readonly { sha256: string }[]) => (file: number): number | null => {
    const at = sources.findIndex((x) => x.sha256 === list[file - 1]?.sha256);
    return at < 0 ? null : at + 1;
  };
  const [here, before] = [placeIn(had), placeIn(was?.sources ?? [])];
  const next: Read = { ...cur };
  const set = <K extends keyof Read>(k: K, v: Read[K] | undefined) => {
    if (v === undefined) delete next[k];
    else next[k] = v;
  };

  set("sources", sources.length > 0 ? sources : undefined);
  const lineOf = (r: Read | undefined) => new Map((r?.inventory ?? []).map((l) => [l.id, l.for ?? []]));
  const [linksBefore, linksPut] = [lineOf(was), lineOf(put)];
  const holds = (k: string) => provenanceLive(doc, k) && (!k.startsWith("sheet.") || Boolean(valueOf(doc, k)));
  const lines = (cur.inventory ?? []).flatMap((l) => {
    // A line the reader gave no scan for can't be told from another scan's, so it stays while any does.
    const file = l.file === undefined ? undefined : here(l.file);
    if (file === null || (file === undefined && sources.length === 0)) return [];
    const added = new Set((linksPut.get(l.id) ?? []).filter((k) => !(linksBefore.get(l.id) ?? []).includes(k)));
    const keys = (l.for ?? []).filter((k) => !added.has(k) || holds(k));
    const line = { ...l, ...(file === undefined ? {} : { file }) };
    delete line.for;
    return [keys.length > 0 ? { ...line, for: keys } : line];
  });
  set("inventory", lines.length > 0 ? lines : undefined);
  const ids = new Set(lines.map((l) => l.id));
  const words = Object.entries(cur.settled ?? {}).filter(([id, w]) => ids.has(id) && !(put?.settled?.[id] === w && was?.settled?.[id] === undefined));
  set("settled", words.length > 0 ? Object.fromEntries(words) : undefined);
  const stood = Object.entries(cur.stood ?? {}).filter(([id]) => words.some(([w]) => w === id));
  set("stood", stood.length > 0 ? Object.fromEntries(stood) : undefined);

  const trace: NonNullable<Read["trace"]> = {};
  for (const [k, t] of Object.entries(cur.trace ?? {})) {
    const at = here(t.file);
    if ((!own(k, t) || left.has(k)) && at !== null) trace[k] = { ...t, file: at };
  }
  for (const [k, t] of Object.entries(was?.trace ?? {})) {
    const at = before(t.file);
    if (!trace[k] && !same(t, put?.trace?.[k]) && !left.has(k) && at !== null) trace[k] = { ...t, file: at };
  }
  set("trace", Object.keys(trace).length > 0 ? trace : undefined);

  const thing = (t: Read["toPlace"][number]) => `${t.kind}|${fold(t.text)}`;
  const waited = new Set((was?.toPlace ?? []).map(thing));
  const added = new Set((put?.toPlace ?? []).map(thing).filter((t) => !waited.has(t)));
  next.toPlace = cur.toPlace.filter((t) => !added.has(thing(t)));
  // With no scan left, only what was there without one can be: whatever else the record says came from a scan that has gone.
  const bare = gone.size > 0 && sources.length === 0;
  const first = bare && hashes(was).length > 0 ? undefined : was;
  if (bare || (last && same(cur.legend, put?.legend))) next.legend = first?.legend ?? [];

  // The figures: the ones this import brought go with it. Sides checked since are work on that scan, so they go only with the scan.
  if (cur.figures) {
    const worked = !same(cur.figures, put?.figures);
    // A table of coordinates alone names no scan: it goes with this import's, and stays while any scan does once it was worked on.
    const loose = cur.figures.lots.length === 0;
    const stay = loose && sources.length === 0 ? null : refiled(cur.figures, here);
    const taken = !worked && !same(put?.figures, was?.figures) && (stay === null || was?.figures !== undefined || (loose && gone.size > 0));
    if (taken || stay === null) {
      set("figures", refiled(was?.figures, before) ?? undefined);
      if (worked) said.push("What you checked or put right on its bearings and distances went with it. Undo brings it all back.");
    } else next.figures = stay;
  }
  if (bare || (last && same(cur.own, put?.own))) set("own", first?.own);
  if (bare || (same(cur.as, put?.as) && (last || was?.as !== undefined))) set("as", first?.as);
  // That the paper has more than the list holds, and the scans never listed: said of the scans that are still here.
  if (gone.size > 0 && cur.cut && was?.cut !== true && sources.every((x) => earlier.has(x.sha256))) set("cut", undefined);
  const unlisted = (cur.unlisted ?? []).filter((h) => !gone.has(h));
  set("unlisted", unlisted.length > 0 ? unlisted : undefined);
  if (was?.byHand && !put?.byHand && same(hashes(next), hashes(was))) next.byHand = true;

  const says = (r: Read) => r.toPlace.length > 0 || r.legend.length > 0 || (["sources", "trace", "figures", "inventory", "own", "unlisted", "byHand", "cut", "takenBack"] as const).some((k) => r[k] !== undefined);
  return { read: says(next) ? next : was && !says(was) ? structuredClone(was) : undefined, said };
}

export interface TakenBack {
  document: SurveyDocument;
  /** What the surveyor changed since, left as it is, by name. */
  left: string[];
  /** Anything else that came of it, in sentences. */
  said: string[];
  /** The other imports, in their order, each as it stands without this one. They take the place of the ones given. */
  others: ImportPatch[];
}

function take(now: SurveyDocument, patch: ImportPatch, others: readonly OtherImport[]): { document: SurveyDocument; left: Left[]; said: string[] } {
  const next: Record<string, unknown> = { ...now };
  const left: Left[] = [];
  for (const k of new Set([...Object.keys(patch.before), ...Object.keys(patch.after)]) as Set<keyof SurveyDocument>) {
    if (k === "detailsRead" || k === "provenance") continue;
    const v = back(now[k], patch.before[k], patch.after[k], [k], left);
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  const theirs = new Set(left.flatMap((l) => l.key ?? []));
  next.provenance = marksBack(now.provenance, patch, next as unknown as SurveyDocument, theirs);
  const record = recordBack(now.detailsRead, patch, others, next as unknown as SurveyDocument, theirs);
  if (record.read) next.detailsRead = record.read;
  else delete next.detailsRead;
  return { document: next as unknown as SurveyDocument, left, said: record.said };
}

/** The plan as it was on one side of an import: its changed parts as they were then, and everything else as now. */
function planAt(now: SurveyDocument, patch: ImportPatch, side: "before" | "after"): SurveyDocument {
  const next: Record<string, unknown> = { ...now, ...structuredClone(patch[side]) };
  for (const k of [...Object.keys(patch.before), ...Object.keys(patch.after)]) if (!(k in patch[side])) delete next[k];
  return next as unknown as SurveyDocument;
}

/**
 * The plan with an import taken back, and what was left because it was changed since. `others` are the visit's other imports, in the order
 * they were made.
 */
export function takeBackImport(now: SurveyDocument, patch: ImportPatch, others: readonly OtherImport[] = []): TakenBack {
  const r = take(now, patch, others);
  // A later import that put something else in the same place is no change of the surveyor's, and is worked out again without this one.
  const byImport = new Set<string>();
  const said = (l: Left) => `${l.at}|${l.name}`;
  const rest = others.map((o) => o.patch);
  // From the last one back, so each is looked at on the plan as it stood then and not as the ones after it left it.
  let stood = now;
  for (let i = others.length - 1; i >= 0; i--) {
    const o = others[i]!;
    if (!above(o)) continue;
    const [was, put] = [planAt(stood, o.patch, "before"), planAt(stood, o.patch, "after")];
    stood = was;
    const [before, after] = [take(was, patch, others.slice(0, i)), take(put, patch, others.slice(0, i + 1))];
    const had = new Set(before.left.map(said));
    for (const l of after.left) if (!had.has(said(l))) byImport.add(said(l));
    rest[i] = importPatch(before.document, after.document, o.patch.scans.map((sha256) => ({ sha256 })));
  }
  const names = (list: readonly Left[]) => [...new Set(list.map((l) => l.name))];
  const replaced = names(r.left.filter((l) => byImport.has(said(l))));
  return {
    document: r.document,
    left: names(r.left.filter((l) => !byImport.has(said(l)))),
    said: [...(replaced.length > 0 ? [`Left as a later import put ${replaced.length === 1 ? "it" : "them"}: ${replaced.join("; ")}.`] : []), ...r.said],
    others: rest,
  };
}

// ---- What the save is told ---------------------------------------------------------------------------------------------------------------

/**
 * The plan to save, saying which scans were taken back since it was last saved: those the saved plan lists and this one doesn't. A scan
 * read again is back, so it is no longer said.
 */
export function saysTakenBack(saved: SurveyDocument | null, next: SurveyDocument, at: string): SurveyDocument {
  const here = new Set((next.detailsRead?.sources ?? []).map((s) => s.sha256));
  const gone = (saved?.detailsRead?.sources ?? []).filter((s) => !here.has(s.sha256));
  if (gone.length === 0) return next;
  const read: Read = next.detailsRead ?? { at: saved!.detailsRead!.at, toPlace: [], legend: [] };
  const said = [...(read.takenBack ?? []).filter((t) => !gone.some((g) => g.sha256 === t.sha256)), ...gone.map((g) => ({ sha256: g.sha256, name: g.name, at }))];
  return { ...next, detailsRead: { ...read, takenBack: said.slice(-READ_SOURCES_MAX) } };
}

/** A scan taken back stays said on the plan's checks, so what was read and then undone is never a puzzle later. */
export function takenBackFindings(doc: SurveyDocument): Finding[] {
  const here = new Set((doc.detailsRead?.sources ?? []).map((s) => s.sha256));
  return (doc.detailsRead?.takenBack ?? [])
    .filter((t) => !here.has(t.sha256))
    .map((t) => ({
      code: "OLD_PLAN_TAKEN_BACK",
      severity: "information" as const,
      message: `What was read from ${t.name} was taken back off this plan on ${t.at.slice(0, 10)}, so the plan isn't checked against it.`,
      target: { kind: "project" as const },
      action: "Nothing to do, unless the plan should carry it: then read it again.",
      blocks: [],
    }));
}

/** What the saved version says of the old plan in the plan's history, or undefined when the save changed nothing of it. */
export function importNote(saved: SurveyDocument | null, next: SurveyDocument): string | undefined {
  const names = (list: readonly { name: string }[]) => `${list[0]!.name.slice(0, 80)}${list.length > 1 ? ` and ${list.length - 1} more` : ""}`;
  const had = saved?.detailsRead?.sources ?? [];
  const has = next.detailsRead?.sources ?? [];
  const came = has.filter((s) => !had.some((h) => h.sha256 === s.sha256));
  const gone = had.filter((s) => !has.some((h) => h.sha256 === s.sha256));
  const said = [came.length > 0 ? `Read into the plan: ${names(came)}` : "", gone.length > 0 ? `Taken back: what was read from ${names(gone)}` : ""].filter(Boolean).join(". ");
  return said ? said.slice(0, 200) : undefined;
}
