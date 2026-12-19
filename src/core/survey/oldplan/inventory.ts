/**
 * The reader's list of an old plan's writing, kept with the plan (stage 361, ADR 0368), and the choice of what the new plan is
 * beside the old one (ADR 0369). Pure and tested: it keeps the words as they came, joins each line to the details the same read
 * put on the plan, and never fills, corrects or completes a line.
 */
import { fold, getPath, isoDateOf, lotWordOff, placeSources, type AcceptedItem } from "../ai-draft";
import { emptySheetFields, READ_SOURCES_MAX, type ReadSource, type SurveyDocument } from "../document";
import { numberSaid } from "./figures";
import { LINES_MAX, LINE_KEYS_MAX, LINE_WORDS_MAX, OWN_FACTS, TIMES_MAX, type InventoryOutput, type LineKind, type OwnFacts, type PlanAs, type ReadLine } from "./lines";

/**
 * A piece of writing as the words it is made of, without case, spacing or punctuation: what two writings are compared by. A figure
 * written with a comma between its thousands is the same figure without ("1:1,000" and "1:1000").
 */
export const tokensOf = (s: string): string[] => {
  const f = fold(s.replace(/(\d),(?=\d{3}(?!\d))/g, "$1"));
  return f ? f.split(" ") : [];
};

/** Whether `run` is in `hay` as words one after another. */
export function hasRun(hay: readonly string[], run: readonly string[]): boolean {
  if (run.length === 0 || run.length > hay.length) return false;
  for (let i = 0; i + run.length <= hay.length; i++) {
    let j = 0;
    while (j < run.length && hay[i + j] === run[j]) j++;
    if (j === run.length) return true;
  }
  return false;
}

/** What one line of an old plan's writing is told from another by: its kind and its words. */
export const lineName = (l: { words: string; kind: LineKind }): string => `${l.kind}|${fold(l.words)}`;

/** Whether two old plans' own facts name two different plans: both print a number, and not the same one. */
export const anotherPlan = (a: OwnFacts | undefined, b: OwnFacts | undefined): boolean => {
  const [x, y] = [fold(a?.planNumber ?? ""), fold(b?.planNumber ?? "")];
  return x !== "" && y !== "" && x !== y;
};

/** A word long enough to be a name rather than a letter or a code: one of those alone joins nothing. */
const DISTINCT = 4;

/**
 * Whether a line of the old plan's writing is what a detail on the new plan was read from: one holds the other's words whole and in
 * order. A single short word (a lot's letter, a code) is in too many places to join by itself, so it joins only what is the same
 * word, or a lot's letter to the lot it names.
 */
export function linksTo(line: { words: string; kind: LineKind }, evidence: string, key: string): boolean {
  const l = tokensOf(line.words);
  const e = tokensOf(evidence);
  if (l.length === 0 || e.length === 0) return false;
  if (l.length === 1 && e.length === 1) return l[0] === e[0];
  if (l.length === 1) return line.kind === "lot" && (key === "sheet.parentLots" || key.startsWith("lot:")) && e.includes(l[0]!);
  if (e.length === 1) return e[0]!.length >= DISTINCT && l.includes(e[0]!);
  return hasRun(l, e) || hasRun(e, l);
}

const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();

/** A line too long to keep whole, as pieces cut between words: nothing of it is dropped. */
export function inPieces(words: string, max = LINE_WORDS_MAX): string[] {
  const out: string[] = [];
  let rest = words;
  while (rest.length > max) {
    const cut = rest.lastIndexOf(" ", max);
    const at = cut > max / 2 ? cut : max;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** What a read says of the list: counts, never the words. */
export interface InventorySaid {
  /** Lines this read added. */
  lines: number;
  /** Lines the plan keeps now, over every read. */
  total: number;
  /** The paper has more writing than the list holds. */
  cut: boolean;
  missed?: string;
}

export const INVENTORY_MISSED = "The full list of the old plan's writing wasn't made this time, so the new plan can't be checked against it line by line. Read the old plan again to make it.";

const OWN_LIMITS: Record<keyof OwnFacts, number> = { planNumber: 40, planDate: 40, surveyedOn: 40, by: 80, byDesignation: 60, lot: 40, scale: 40, citedNumber: 40, citedDate: 40, citedBy: 80, citedByDesignation: 60, citedLots: 80 };

/**
 * A read joined to the reader's list of everything on the paper. Each line is kept once (the same words of the same kind read again
 * add nothing), with where it was seen and the details of the new plan it was put into. The old plan's own facts are kept as printed;
 * a later read that prints none (a deed after the plan) leaves the earlier ones. The facts are one plan's: those of another old plan,
 * by its number, take their place whole and are never mixed with them, unless this plan is the first one made again, whose they stay.
 *
 * A scan whose list didn't come back, or came back with no line while the paper was plainly read, is marked as never listed, beside
 * whatever other papers were: one paper's lines say nothing of another's. The mark goes when that scan is read again and listed.
 */
export function withInventory(result: { document: SurveyDocument; accepted: readonly AcceptedItem[] }, output: InventoryOutput | null, sent: readonly ReadSource[], at: string): { document: SurveyDocument; inventory: InventorySaid } {
  const before = result.document.detailsRead;
  const had = before?.inventory ?? [];
  const listed = placeSources(before?.sources ?? [], sent);
  const marked = before?.unlisted ?? [];
  // The scans of this read that no line the plan keeps was listed from: one listed by an earlier read keeps its lines.
  const bare = sent.filter((_, i) => !had.some((l) => l.file !== undefined && l.file === listed.place[i]! + 1)).map((s) => s.sha256);
  const withBare = [...new Set([...marked, ...bare])].slice(0, READ_SOURCES_MAX);
  if (!output) {
    const missed: InventorySaid = { lines: 0, total: had.length, cut: before?.cut === true, missed: INVENTORY_MISSED };
    if (withBare.length === marked.length) return { document: result.document, inventory: missed };
    // The plan says so, and its checks hold approval until it is listed or compared by hand. What the surveyor compared by hand
    // before was the papers read until then.
    const rest = { ...(before ?? { at, toPlace: [], legend: [] }) };
    delete rest.byHand;
    return { document: { ...result.document, detailsRead: { ...rest, unlisted: withBare } }, inventory: missed };
  }
  const evidences = result.accepted.flatMap((a) => [a.evidence ?? "", ...(a.evidence ?? "").split("; ")].map((e) => ({ key: a.key, words: e.trim() }))).filter((e) => e.words !== "");
  const keysFor = (line: { words: string; kind: LineKind }): string[] => [...new Set(evidences.filter((e) => linksTo(line, e.words, e.key)).map((e) => e.key))].slice(0, LINE_KEYS_MAX);
  const lines: ReadLine[] = had.map((l) => ({ ...l }));
  const byName = new Map(lines.map((l) => [lineName(l), l] as const));
  let next = lines.reduce((m, l) => Math.max(m, Number(l.id.slice(1))), 0) + 1;
  let added = 0;
  let over = 0;
  let more = false;
  // How often this read lists each line: the reader gives one line for each place the paper writes it.
  const seen = new Map<string, number>();
  for (const raw of output.lines) {
    for (const words of inPieces(clean(raw.words))) {
      if (tokensOf(words).length === 0) continue;
      const keys = keysFor({ words, kind: raw.kind });
      const name = lineName({ words, kind: raw.kind });
      const n = (seen.get(name) ?? 0) + 1;
      seen.set(name, n);
      const known = byName.get(name);
      if (known) {
        // Read again: the line stays as it was, and joins what this read put on the plan too.
        const all = [...new Set([...(known.for ?? []), ...keys])].slice(0, LINE_KEYS_MAX);
        if (all.length > 0) known.for = all;
        // Listed twice by one read: the paper writes it in two places (two wells, one neighbour's land on two sides).
        if (n > 1 && n > (known.times ?? 1)) {
          known.times = Math.min(n, TIMES_MAX);
          more = true;
        }
        continue;
      }
      if (lines.length >= LINES_MAX) {
        over += 1;
        continue;
      }
      const file = numberSaid(raw.file);
      const placed = Number.isInteger(file) && file >= 1 && file <= sent.length ? (listed.place[file - 1] ?? -1) : -1;
      const page = numberSaid(raw.page);
      const pages = placed >= 0 ? sent[file - 1]!.pages : 1;
      const line: ReadLine = {
        id: `t${next++}`,
        words,
        kind: raw.kind,
        ...(raw.hand !== "printed" ? { hand: raw.hand } : {}),
        clear: raw.clear,
        ...(placed >= 0 ? { file: placed + 1, page: Number.isInteger(page) && page >= 1 && page <= pages ? page : 1, part: raw.part } : {}),
        ...(keys.length > 0 ? { for: keys } : {}),
      };
      lines.push(line);
      byName.set(lineName(line), line);
      added += 1;
    }
  }

  const printed: OwnFacts = {};
  for (const k of OWN_FACTS) {
    const v = clean(output.own[k]);
    if (v && v.length <= OWN_LIMITS[k]) printed[k] = v;
  }
  const own: OwnFacts = !anotherPlan(before?.own, printed) ? { ...(before?.own ?? {}), ...printed } : before?.as === "same" ? { ...before.own } : printed;
  // An answer with no line of writing, from a paper this read took details or facts from, is no list of it. A blank page is one.
  const none = seen.size === 0 && (result.accepted.length > 0 || output.cut === "yes" || OWN_FACTS.some((k) => clean(output.own[k]) !== ""));
  const here = new Set(sent.map((s) => s.sha256));
  const unlisted = none ? withBare : seen.size === 0 ? marked : marked.filter((h) => !here.has(h));
  const cut = before?.cut === true || (output.cut === "yes" && !none) || over > 0;
  const said: InventorySaid = { lines: added, total: lines.length, cut, ...(none ? { missed: INVENTORY_MISSED } : {}) };
  if (lines.length === 0 && Object.keys(own).length === 0 && !none) return { document: result.document, inventory: said };
  const rest: Omit<NonNullable<SurveyDocument["detailsRead"]>, "at"> = { ...(before ?? { toPlace: [], legend: [] }) };
  delete rest.unlisted;
  // More was listed, or more was found cut off or not listed: what the surveyor compared by hand before doesn't cover it.
  if (added > 0 || more || (cut && before?.cut !== true) || unlisted.some((h) => !marked.includes(h))) delete rest.byHand;
  return {
    document: {
      ...result.document,
      detailsRead: {
        ...rest,
        at,
        ...(listed.sources.length > 0 ? { sources: listed.sources } : {}),
        ...(lines.length > 0 ? { inventory: lines } : {}),
        ...(Object.keys(own).length > 0 ? { own } : {}),
        ...(cut ? { cut: true as const } : {}),
        ...(unlisted.length > 0 ? { unlisted } : {}),
      },
    },
    inventory: said,
  };
}

/** What the read of the list came to, in a sentence. */
export function inventorySentence(said: InventorySaid | undefined): string {
  if (!said) return "";
  if (said.missed) return said.missed;
  if (said.total === 0) return "No writing was listed from it.";
  return `Every piece of writing on it was listed, ${said.total} ${said.total === 1 ? "line" : "lines"}, so the new plan can be checked against it.${said.cut ? " The paper has more writing than the list holds: look it over yourself for the rest." : ""}`;
}

const PLAN_KEYS = { number: "sheet.planNumber", planDate: "sheet.planDate", surveyDate: "sheet.surveyDate", parent: "sheet.parentLots", prevNumber: "sheet.previousPlan.number", prevDate: "sheet.previousPlan.date", prevBy: "sheet.previousPlan.by", prevTitle: "sheet.previousPlan.byDesignation" } as const;
type PlanKey = (typeof PLAN_KEYS)[keyof typeof PLAN_KEYS];
const PLAN_KEY_WORDS: Record<PlanKey, string> = {
  "sheet.planNumber": "Plan number",
  "sheet.planDate": "Date of the plan",
  "sheet.surveyDate": "Surveyed on",
  "sheet.parentLots": "The lot it describes",
  "sheet.previousPlan.number": "Earlier plan No.",
  "sheet.previousPlan.date": "Earlier plan's date",
  "sheet.previousPlan.by": "Earlier plan's surveyor",
  "sheet.previousPlan.byDesignation": "That surveyor's title",
};
const DATE_KEYS: ReadonlySet<PlanKey> = new Set<PlanKey>(["sheet.planDate", "sheet.surveyDate", "sheet.previousPlan.date"]);

/** A fact as one of these fields keeps it: a date as a date, a lot without the word lot. Empty where the paper prints no whole one. */
const valueFor = (key: PlanKey, printed: string | undefined): string => {
  const v = (printed ?? "").trim();
  if (!v) return "";
  return DATE_KEYS.has(key) ? (isoDateOf(v) ?? "") : key === "sheet.parentLots" ? lotWordOff(v) : v;
};
const sameValue = (key: PlanKey, a: string, b: string) => (DATE_KEYS.has(key) ? a === b : fold(a) === fold(b));

/** What the plan is beside the old one, as it stands: a new survey that cites it unless it was made the same plan again. */
export const planIsAs = (doc: SurveyDocument): PlanAs => doc.detailsRead?.as ?? "resurvey";

/** Whether the old plan's own facts are known, so the choice can be offered: without them there is nothing to carry either way. */
export const canChooseAs = (doc: SurveyDocument): boolean => Boolean(doc.detailsRead?.own?.planNumber?.trim());

/**
 * The plan made the same plan again, or a new survey of the land (ADR 0369). The same plan again carries the old plan's own number,
 * its date and its surveyed-on date, and cites the earlier plan the old one cites. A new survey has its own number and dates, which
 * only the surveyor can give, and cites the old plan itself. Either way only into fields the surveyor hasn't typed or confirmed: one
 * of theirs is left as it is and named in `held`. Dates only where the paper prints a whole one. Nothing is worked out.
 */
export function planAs(doc: SurveyDocument, as: PlanAs): { document: SurveyDocument; took: string[]; held: string[] } {
  const read = doc.detailsRead;
  const own = read?.own;
  if (!read || !own) return { document: doc, took: [], held: [] };
  const next = structuredClone(doc);
  const fresh = emptySheetFields();
  const took: string[] = [];
  const held: string[] = [];
  const current = (key: PlanKey): string => {
    const v = getPath(next, key);
    return typeof v === "string" ? v.trim() : "";
  };
  /** Free to take a value: empty, Farbaek's own default, or something Farbaek filled that nobody has checked. */
  const free = (key: PlanKey): boolean => {
    const p = next.provenance[key];
    if (p?.reviewed) return false;
    const cur = current(key);
    if (!cur || (key === "sheet.previousPlan.byDesignation" && cur === fresh.previousPlan.byDesignation)) return true;
    return p !== undefined && (p.source === "ai_photo" || p.source === "ai_brief" || p.source === "auto");
  };
  const write = (key: PlanKey, value: string) => {
    const s = next.sheet;
    if (key === "sheet.planNumber") s.planNumber = value;
    else if (key === "sheet.planDate") s.planDate = value;
    else if (key === "sheet.surveyDate") s.surveyDate = value;
    else if (key === "sheet.parentLots") s.parentLots = value;
    else if (key === "sheet.previousPlan.number") s.previousPlan.number = value;
    else if (key === "sheet.previousPlan.date") s.previousPlan.date = value;
    else if (key === "sheet.previousPlan.by") s.previousPlan.by = value;
    else s.previousPlan.byDesignation = value;
  };
  const put = (key: PlanKey, printed: string | undefined) => {
    const value = valueFor(key, printed);
    if (!value || sameValue(key, current(key), value)) return;
    if (!free(key)) {
      held.push(PLAN_KEY_WORDS[key]);
      return;
    }
    write(key, value);
    next.provenance[key] = { source: "ai_photo", reviewed: false };
    if (next.detailsRead?.trace) delete next.detailsRead.trace[key];
    took.push(PLAN_KEY_WORDS[key]);
  };
  /** Take back what Farbaek put there from the old plan's own fact, where it still stands unchecked. */
  const unput = (key: PlanKey, printed: string | undefined) => {
    const value = valueFor(key, printed);
    const p = next.provenance[key];
    if (!value || !sameValue(key, current(key), value) || !p || p.reviewed || p.source !== "ai_photo") return;
    write(key, key === "sheet.previousPlan.byDesignation" ? fresh.previousPlan.byDesignation : "");
    delete next.provenance[key];
    if (next.detailsRead?.trace) delete next.detailsRead.trace[key];
    took.push(PLAN_KEY_WORDS[key]);
  };

  if (as === "same") {
    put(PLAN_KEYS.number, own.planNumber);
    put(PLAN_KEYS.planDate, own.planDate);
    put(PLAN_KEYS.surveyDate, own.surveyedOn);
    if (own.citedNumber?.trim()) {
      put(PLAN_KEYS.prevNumber, own.citedNumber);
      put(PLAN_KEYS.prevDate, own.citedDate);
      put(PLAN_KEYS.prevBy, own.citedBy);
      put(PLAN_KEYS.prevTitle, own.citedByDesignation);
      put(PLAN_KEYS.parent, own.citedLots);
    } else {
      // The old plan cites no earlier plan: what the read filled from the old plan itself isn't an earlier plan of the same plan.
      unput(PLAN_KEYS.prevNumber, own.planNumber);
      unput(PLAN_KEYS.prevDate, own.planDate);
      unput(PLAN_KEYS.prevBy, own.by);
      unput(PLAN_KEYS.prevTitle, own.byDesignation);
      unput(PLAN_KEYS.parent, own.lot);
    }
    // The plan's one lot takes the old plan's letter or number when it has none: a plain one, as X or 12.
    const letter = lotWordOff(own.lot ?? "");
    const only = next.lots.length === 1 ? next.lots[0]! : null;
    if (only && !only.label.trim() && /^([a-z]{1,3}|\d{1,4})$/i.test(letter)) {
      only.label = letter;
      const k = `lot:${only.id}`;
      if (!next.provenance[k]?.reviewed) next.provenance[k] = { source: "ai_photo", reviewed: false };
      took.push("The lot's letter");
    }
  } else {
    unput(PLAN_KEYS.number, own.planNumber);
    unput(PLAN_KEYS.planDate, own.planDate);
    unput(PLAN_KEYS.surveyDate, own.surveyedOn);
    put(PLAN_KEYS.prevNumber, own.planNumber);
    put(PLAN_KEYS.prevDate, own.planDate);
    put(PLAN_KEYS.prevBy, own.by);
    put(PLAN_KEYS.prevTitle, own.byDesignation);
    put(PLAN_KEYS.parent, own.lot);
    // The letter the plan's one lot took from the old plan when it was made the same plan again goes back with the rest.
    const letter = lotWordOff(own.lot ?? "");
    const only = next.lots.length === 1 ? next.lots[0]! : null;
    const p = only ? next.provenance[`lot:${only.id}`] : undefined;
    // A lot drawn from the old plan's own figures, or read as a lot with its letter, had it before this choice was made.
    const before = Boolean(read.figures?.drawn) || (only !== null && read.trace?.[`lot:${only.id}`] !== undefined);
    if (read.as === "same" && !before && only && letter && fold(only.label) === fold(letter) && p?.source === "ai_photo" && !p.reviewed) {
      only.label = "";
      took.push("The lot's letter");
    }
  }
  next.detailsRead = { ...next.detailsRead!, as };
  return { document: next, took, held };
}

/**
 * Whether one of the fields the plan's kind fills holds what that kind gives it (planAs): the old plan's own number on the same plan
 * made again, the earlier plan the old one cites, the old plan itself on a new survey; or nothing, where that kind gives the field
 * nothing. False when it holds something else, which only a person or a later read put there. Undefined for any other detail, and
 * for a plan that keeps no facts of an old plan's own.
 */
export function givenByKind(doc: SurveyDocument, key: string): boolean | undefined {
  const own = doc.detailsRead?.own;
  if (!own || !(Object.values(PLAN_KEYS) as string[]).includes(key)) return undefined;
  const k = key as PlanKey;
  const cited = Boolean(own.citedNumber?.trim());
  const printed: Record<PlanKey, string | undefined> =
    planIsAs(doc) === "same"
      ? {
          "sheet.planNumber": own.planNumber,
          "sheet.planDate": own.planDate,
          "sheet.surveyDate": own.surveyedOn,
          "sheet.parentLots": cited ? own.citedLots : "",
          "sheet.previousPlan.number": cited ? own.citedNumber : "",
          "sheet.previousPlan.date": cited ? own.citedDate : "",
          "sheet.previousPlan.by": cited ? own.citedBy : "",
          "sheet.previousPlan.byDesignation": cited ? own.citedByDesignation : "",
        }
      : {
          "sheet.planNumber": "",
          "sheet.planDate": "",
          "sheet.surveyDate": "",
          "sheet.parentLots": own.lot,
          "sheet.previousPlan.number": own.planNumber,
          "sheet.previousPlan.date": own.planDate,
          "sheet.previousPlan.by": own.by,
          "sheet.previousPlan.byDesignation": own.byDesignation,
        };
  const v = getPath(doc, k);
  const current = typeof v === "string" ? v.trim() : "";
  const value = valueFor(k, printed[k]);
  if (value === "") return current === "" || (k === "sheet.previousPlan.byDesignation" && current === emptySheetFields().previousPlan.byDesignation);
  return sameValue(k, current, value);
}

/** What choosing came to, in a sentence the screen says after the save. */
export function planAsSentence(as: PlanAs, took: readonly string[], held: readonly string[]): string {
  const what = as === "same" ? "The new plan is the same plan made again: it keeps the old plan's own number and dates." : "The new plan is a new survey of the land: it cites the old plan, and its own number and dates are yours to give.";
  const left = held.length > 0 ? ` Left as you had ${held.length === 1 ? "it" : "them"}: ${held.join(", ")}.` : "";
  return `${what}${took.length > 0 ? ` Changed: ${took.join(", ")}.` : ""}${left}`;
}

type Read = NonNullable<SurveyDocument["detailsRead"]>;

/**
 * Where each of the stored plan's scans is in the list of the plan being saved, counted from 1, when that plan took others back since
 * (take-back.ts): each scan it no longer lists must be one it names as taken back. Null when none was, and then every stored line stays.
 */
export function scansStanding(stored: Read, sent: Read | undefined): Map<number, number> | null {
  const named = new Set((sent?.takenBack ?? []).map((t) => t.sha256));
  const place = new Map<number, number>();
  let gone = 0;
  for (const [i, s] of (stored.sources ?? []).entries()) {
    const at = (sent?.sources ?? []).findIndex((n) => n.sha256 === s.sha256);
    if (at >= 0) place.set(i + 1, at + 1);
    else if (named.has(s.sha256)) gone += 1;
    else return null;
  }
  return gone > 0 ? place : null;
}

/**
 * The old plan's list as a save from the browser may leave it, given what is stored. The list is the paper's own writing, made only
 * by reading it. A save may add to it (a read's list reaches the plan through the browser's save), may say more of where a line
 * went and may count another place for it; it never takes a stored line away or rewords one, and never clears that the paper has
 * more than the list holds. That a scan was never listed goes only with a read made since. Otherwise a line that holds approval could be made to vanish with the plan
 * that is saved. The surveyor's own words (a line settled, the plan's kind, the rest compared by hand) are theirs to send.
 */
export function inventoryOnSave(stored: Read | undefined, sent: Read | undefined): Read | undefined {
  const next = linesOnSave(stored, sent);
  // A scan once taken back stays said, whichever save said it, until it is read again.
  const here = new Set((next?.sources ?? []).map((s) => s.sha256));
  const said = new Map([...(stored?.takenBack ?? []), ...(sent?.takenBack ?? [])].map((t) => [t.sha256, t]));
  const back = [...said.values()].filter((t) => !here.has(t.sha256)).slice(-READ_SOURCES_MAX);
  if (!next) return back.length > 0 ? { at: back[0]!.at, toPlace: [], legend: [], takenBack: back } : undefined;
  if (back.length === 0 && !next.takenBack) return next;
  const rest = { ...next };
  delete rest.takenBack;
  return back.length > 0 ? { ...rest, takenBack: back } : rest;
}

function linesOnSave(stored: Read | undefined, sent: Read | undefined): Read | undefined {
  const had = stored?.inventory ?? [];
  if (!stored || (had.length === 0 && stored.cut !== true && !stored.unlisted?.length)) return sent;
  const base: Read = sent ?? { at: stored.at, toPlace: [], legend: [] };
  // Scans the surveyor took back, named by the plan that is saved (stage 366): their lines go with them, and only theirs. What an
  // earlier scan's line was linked to by the import that was taken back goes with it too.
  const stand = scansStanding(stored, sent);
  // A line says which scan it is from by its place in the list, so it follows its scan when the list was made anew. A scan a stored line
  // is from stays in the list while the line stays.
  const { sources, place } = stand === null ? placeSources(base.sources ?? [], stored.sources ?? []) : { sources: base.sources ?? [], place: [] };
  const fileNow = (file: number): number => (stand === null ? (place[file - 1] ?? file - 1) + 1 : stand.get(file)!);
  const theirs = new Map((base.inventory ?? []).map((l) => [l.id, l]));
  const still = (stand === null ? had : had.filter((l) => (l.file === undefined ? stand.size > 0 : stand.has(l.file)))).map((l) => (l.file === undefined || fileNow(l.file) < 1 ? l : { ...l, file: fileNow(l.file) }));
  const kept = still.map((line): ReadLine => {
    const now = theirs.get(line.id);
    if (!now) return line;
    if (stand !== null) {
      const alone = { ...line };
      delete alone.for;
      return { ...alone, ...(now.for ? { for: now.for } : {}) };
    }
    const links = [...new Set([...(line.for ?? []), ...(now.for ?? [])])].slice(0, LINE_KEYS_MAX);
    const times = Math.min(TIMES_MAX, Math.max(line.times ?? 1, now.times ?? 1));
    return { ...line, ...(links.length > 0 ? { for: links } : {}), ...(times > 1 ? { times } : {}) };
  });
  const ids = new Set(still.map((l) => l.id));
  const added = (base.inventory ?? []).filter((l) => !ids.has(l.id));
  const all = [...kept, ...added];
  const next: Read = { ...base, ...(sources.length > 0 ? { sources } : {}) };
  delete next.inventory;
  delete next.unlisted;
  if (all.length > 0) next.inventory = all.slice(0, LINES_MAX);
  if ((stored.cut === true && stand === null) || all.length > LINES_MAX) next.cut = true;
  // Every read stamps the record with its own time, so one sent with the stored time holds no new read.
  const readSince = added.length > 0 || base.at > stored.at;
  const unlisted = [...new Set([...(base.unlisted ?? []), ...(readSince ? [] : (stored.unlisted ?? []).filter((h) => stand === null || sources.some((s) => s.sha256 === h)))])].slice(0, READ_SOURCES_MAX);
  if (unlisted.length > 0) next.unlisted = unlisted;
  if (!next.own && stored.own && stand === null) next.own = stored.own;
  return next;
}
