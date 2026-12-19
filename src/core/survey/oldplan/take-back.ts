/**
 * Taking an old plan's import back (stage 366, ADR 0374). The editor's own Undo steps back through everything done since; this takes
 * back the import alone, whenever that is asked: each thing it put on the plan goes back to what was there before, and anything the
 * surveyor has changed since is left as they have it, and named.
 *
 * A plan that is saved never loses a line of an old plan's writing by itself (inventoryOnSave), so that nothing that holds its approval
 * can vanish unseen. Taking a scan back is the surveyor's own choice, so the plan then says which scan it was and when, and the save
 * lets that scan's lines go, and no others.
 */
import { canonicalize } from "../../trust/canonical-json";
import { FIELD_KEY, FIELD_LABELS, type DraftField } from "../ai-draft";
import { READ_SOURCES_MAX, type SurveyDocument } from "../document";
import type { Finding } from "../qc";

type Read = NonNullable<SurveyDocument["detailsRead"]>;
type Parts = Partial<Record<keyof SurveyDocument, unknown>>;

/** The parts of the plan an import changed, before and after it. */
export interface ImportPatch {
  before: Parts;
  after: Parts;
}

const same = (a: unknown, b: unknown): boolean => (a === undefined || b === undefined ? a === b : canonicalize(a) === canonicalize(b));
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function importPatch(before: SurveyDocument, after: SurveyDocument): ImportPatch {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])] as (keyof SurveyDocument)[];
  const changed = keys.filter((k) => !same(before[k], after[k]));
  const pick = (d: SurveyDocument): Parts => Object.fromEntries(changed.filter((k) => d[k] !== undefined).map((k) => [k, structuredClone(d[k])]));
  return { before: pick(before), after: pick(after) };
}

/** What tells one thing in a list from another: its id, a code by its letters, and a note by its words. */
function nameOf(item: unknown): string {
  if (isObject(item)) return typeof item.id === "string" ? `id:${item.id}` : typeof item.code === "string" ? `code:${item.code.toLowerCase()}` : canonicalize(item);
  return canonicalize(item);
}

const LABEL_BY_KEY = new Map<string, string>([...(Object.entries(FIELD_KEY) as [DraftField, string][]).map(([f, k]) => [k, FIELD_LABELS[f]] as const), ["sheet.planDate", "Signed on"]]);
const ROAD_WORDS: Record<string, string> = { name: "the road's name", start: "the words at the road's start", end: "the words at the road's end" };

/** What a part that was changed since is called, in words; null for a mark nobody sees. */
function called(path: readonly string[], now: unknown): string | null {
  if (path[0] === "provenance") return null;
  if (path[0] === "sheet") return LABEL_BY_KEY.get(path.join(".")) ?? "the title";
  if (path[0] === "roads") return ROAD_WORDS[path[2] ?? ""] ?? "the road";
  if (path[0] === "settings") return "the scale";
  if (path[0] === "codes") return `the code ${isObject(now) && typeof now.code === "string" ? now.code : ""}`.trim();
  if (isObject(now) && typeof now.text === "string") return now.text;
  return typeof now === "string" ? now : "one item";
}

function back(now: unknown, before: unknown, after: unknown, path: string[], left: string[]): unknown {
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
    return now.flatMap((x) => {
      const name = nameOf(x);
      const mine = put.get(name);
      if (mine === undefined) return [x];
      const v = back(x, was.get(name), mine, [...path, name], left);
      return v === undefined ? [] : [v];
    });
  }
  // An item added by the import and gone since is gone already; anything else the surveyor has changed is theirs.
  if (now !== undefined) {
    const name = called(path, now);
    if (name) left.push(name);
  }
  return now;
}

export interface TakenBack {
  document: SurveyDocument;
  /** What the surveyor changed since, left as it is, by name. */
  left: string[];
}

/** The plan with an import taken back, and what was left because it was changed since. */
export function takeBackImport(now: SurveyDocument, patch: ImportPatch): TakenBack {
  const next: Record<string, unknown> = { ...now };
  const left: string[] = [];
  for (const k of new Set([...Object.keys(patch.before), ...Object.keys(patch.after)]) as Set<keyof SurveyDocument>) {
    if (k === "detailsRead") {
      const [cur, after] = [now.detailsRead, patch.after.detailsRead as Read | undefined];
      // The record of the read goes back whole while it is the last read. One made since counts its scans after these, so it stays.
      if (same(cur, after) || same(cur?.sources ?? [], after?.sources ?? [])) {
        if (patch.before.detailsRead === undefined) delete next.detailsRead;
        else next.detailsRead = structuredClone(patch.before.detailsRead);
      } else left.push("the list of the old plan's writing, as another scan was read since");
      continue;
    }
    const v = back(now[k], patch.before[k], patch.after[k], [k], left);
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  return { document: next as unknown as SurveyDocument, left: [...new Set(left)] };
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

/**
 * How many of the stored plan's scans stand, when the plan being saved says it took the others back: they must be the last ones read,
 * each named, and the scans before them as they were, since a line says which scan it is from by its place in the list. Null when nothing
 * was taken back that way, and then every stored line stays.
 */
export function standing(stored: Read, sent: Read | undefined): number | null {
  const had = stored.sources ?? [];
  const now = sent?.sources ?? [];
  const named = new Set((sent?.takenBack ?? []).map((t) => t.sha256));
  const first = had.findIndex((s) => named.has(s.sha256) && !now.some((n) => n.sha256 === s.sha256));
  if (first < 0) return null;
  const rest = had.slice(first);
  if (!rest.every((s) => named.has(s.sha256) && !now.some((n) => n.sha256 === s.sha256))) return null;
  return had.slice(0, first).every((s, i) => now[i]?.sha256 === s.sha256) ? first : null;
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
