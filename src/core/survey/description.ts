/**
 * The title sentence under "PLAN", composed from the structured fields the
 * way Sri Lankan plans word it (docs/survey/REFERENCE_PLANS_ANALYSIS.md,
 * "Title sentence grammar"). The software never writes this freehand: every
 * word comes from a field the surveyor filled (or reviewed), a fixed phrase,
 * or a count of the lots drawn. A missing field leaves a dotted blank to fill,
 * never a guess.
 *
 * The result is a list of runs, so the sheet can set land names in capitals
 * and lot suffixes raised.
 */
import type { DrawingSettings, Lot, SheetFields } from "./document";
import { countPhrase, dotDate } from "./formats";

export interface Run {
  text: string;
  style: "plain" | "name" | "sup";
  /** The field these words show, by its provenance key, so the sheet can change it where it's printed (stage 351). */
  field?: string;
  /** The parts of the words that identify a lot or a plan, from and to: their letters stay as written however the title is lettered (stage 371). */
  exact?: [number, number][];
}

const BLANK = "..........";
const plain = (text: string, field?: string): Run => ({ text, style: "plain", ...(field ? { field } : {}) });
/** Words that identify something: a lot's letter, an earlier plan's number. */
const exactly = (run: Run): Run => ({ ...run, exact: [[0, run.text.length]] });
const name = (text: string, field?: string): Run => ({ text: text.trim() ? text.trim().toUpperCase() : BLANK, style: "name", ...(field ? { field } : {}) });
const orBlank = (s: string) => (s.trim() ? s.trim() : BLANK);

/** "B¹" as runs: the label, then its raised part. */
export function lotRuns(lot: Pick<Lot, "label" | "sup" | "note">, withNote = true): Run[] {
  const runs: Run[] = [exactly(plain(lot.label.trim() || BLANK))];
  if (lot.sup) runs.push(exactly({ text: lot.sup, style: "sup" }));
  if (withNote && lot.note.trim()) runs.push(plain(`(${lot.note.trim()})`));
  return runs;
}

/** "lots B¹, B² & B³" as runs. */
function lotListRuns(lots: readonly Lot[]): Run[] {
  const labels = lots.map((l) => lotRuns(l));
  const out: Run[] = [];
  labels.forEach((runs, i) => {
    if (i > 0) out.push(plain(i === labels.length - 1 ? " & " : ", "));
    out.push(...runs);
  });
  return out;
}

/** "of three (03) allotments of land marked lots …", or for one lot "of an allotment of land marked lot …". */
function opening(lots: readonly Lot[], extract: Lot | null): Run[] {
  const n = lots.length;
  if (extract && n > 1) {
    return [plain("of Lot "), ...lotRuns(extract, false), plain(` out of ${countPhrase(n)} allotments of land marked lots `), ...lotListRuns(lots)];
  }
  if (n <= 1) return [plain("of an allotment of land marked lot "), ...(lots[0] ? lotRuns(lots[0]) : [plain(BLANK)])];
  return [plain(`of ${countPhrase(n)} allotments of land marked lots `), ...lotListRuns(lots)];
}

/**
 * "in Plan No.12 dated 01.02.2003 made by …, Licensed Surveyor (Filed of record in …)", or "in my Plan No. …", as the printed plans the
 * sentence was checked against word it; "depicted in" when the surveyor writes it so (`depictedIn`, ADR 0355).
 */
function depicted(s: SheetFields, depictedIn: boolean): Run[] {
  const p = s.previousPlan;
  if (!p.number.trim()) return [];
  const out = [plain(` ${depictedIn ? "depicted in" : "in"} ${p.mine ? "my " : ""}Plan No.`), exactly(plain(p.number.trim(), "sheet.previousPlan.number"))];
  if (p.date.trim()) out.push(plain(" dated "), plain(dotDate(p.date), "sheet.previousPlan.date"));
  if (!p.mine) out.push(plain(" made by "), plain(orBlank(p.by), "sheet.previousPlan.by"), plain(", "), plain(p.byDesignation.trim() || "Licensed Surveyor", "sheet.previousPlan.byDesignation"));
  if (p.filing.trim()) out.push(plain(" (Filed of record in "), plain(p.filing.trim(), "sheet.previousPlan.filing"), plain(")"));
  return out;
}

/** The clause after "being": what the survey did. */
function operationClause(s: SheetFields, depictedIn: boolean): Run[] {
  if (s.operation === "custom") return [plain(orBlank(s.customClause), "sheet.customClause")];
  const parent = s.parentLots.trim();
  const lotWord = /[,&]|\band\b/.test(parent) ? "lots" : "lot";
  const where = depicted(s, depictedIn);
  if (s.operation === "subdivision") return [plain(`resurvey of the existing boundaries & sub division of ${lotWord} `), exactly(plain(orBlank(parent), "sheet.parentLots")), ...where];
  if (s.operation === "amalgamation") return [plain(`resurvey of the existing boundaries & amalgamation of ${lotWord} `), exactly(plain(orBlank(parent), "sheet.parentLots")), ...where];
  return [plain("resurvey of the existing boundaries"), ...(parent ? [plain(` of ${lotWord} `), exactly(plain(parent, "sheet.parentLots"))] : []), ...where];
}

/** "situated at <village> Village in <pattu> of <korale>", leaving out what isn't filled. */
function situated(s: SheetFields): Run[] {
  const village = s.village.trim();
  const out = [plain("situated at "), plain(village || BLANK, "sheet.village")];
  if (village && !/village$/i.test(village)) out.push(plain(" Village"));
  const parts = ([["sheet.pattu", s.pattu.trim()], ["sheet.korale", s.korale.trim()]] as const).filter(([, v]) => v);
  parts.forEach(([field, v], i) => out.push(plain(i === 0 ? " in " : " of "), plain(v, field)));
  return out;
}

/**
 * The whole sentence. `lots` are the plan's lots in order; `extract` is the
 * one lot an extract sheet shows, or null; `wording` the plan's settings, for
 * "depicted in" before the earlier plan when the surveyor writes it so.
 */
export function titleSentence(s: SheetFields, lots: readonly Lot[], extract: Lot | null = null, wording: Pick<DrawingSettings, "depictedIn"> = {}): Run[] {
  const runs: Run[] = [...opening(lots, extract), plain(" called "), name(s.landName, "sheet.landName")];
  if (s.alias.trim()) runs.push(plain(" alias "), ...s.alias.split(/\s+and\s+/i).flatMap((a, i) => (i ? [plain(" and "), name(a, "sheet.alias")] : [name(a, "sheet.alias")])));
  if (s.nowKnownAs.trim()) runs.push(plain(" (Now called & known as "), name(s.nowKnownAs, "sheet.nowKnownAs"), plain(")"));
  runs.push(plain(" being "), ...operationClause(s, wording.depictedIn === true), plain(" "), ...situated(s));
  return merge(runs);
}

/** "<DISTRICT> DISTRICT", "<PROVINCE> PROVINCE": as plans print them, without doubling the word. */
export function regionLine(value: string, word: "DISTRICT" | "PROVINCE"): string {
  const v = value.trim().toUpperCase();
  if (!v) return `${BLANK} ${word}`;
  return v.endsWith(word) ? v : `${v} ${word}`;
}

/** Adjacent runs of the same style and field joined, so the sheet wraps words, not fragments. */
function merge(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (last && last.style === r.style && r.style !== "sup" && last.field === r.field) {
      const at = last.text.length;
      if (r.exact) last.exact = [...(last.exact ?? []), ...r.exact.map(([from, to]): [number, number] => [from + at, to + at])];
      last.text += r.text;
    } else out.push({ ...r });
  }
  return out;
}

/** The sentence as plain text (lot suffixes inline), for the editor and tests. */
export const runsText = (runs: readonly Run[]) => runs.map((r) => r.text).join("");
