/**
 * Changing the words where they're printed (stage 351, ADR 0353). Every word the sheet prints from a field of the plan carries that
 * field as its source; double-tapping it opens the field over it. This file says which field a printed word belongs to, what it holds,
 * and the plan with it changed. Only words a person types are edited here: a distance, a bearing, an extent or a width is worked out
 * from the survey and never has a source.
 */
import type { SurveyDocument } from "../document";
import type { SceneItem } from "./scene";

/** A field changed in place: its name for the editor, what it holds now, its limit, and whether it's a date. */
export interface WordsInPlace {
  source: string;
  label: string;
  value: string;
  max: number;
  date: boolean;
  /** Whether it may be left empty (a title field shows dots to fill) or needs words (a label drawn on the plan). */
  needsWords: boolean;
  /** Whether it may run over several lines: words put on the paper by hand (stage 371). */
  lines?: boolean;
}

type SheetPath = readonly [label: string, max: number, get: (d: SurveyDocument) => string, set: (d: SurveyDocument, v: string) => void, date?: true];

/** The title block's fields, by the provenance key each already has, with the document schema's own limits. */
const SHEET: Record<string, SheetPath> = {
  "sheet.planNumber": ["Plan number", 40, (d) => d.sheet.planNumber, (d, v) => void (d.sheet.planNumber = v)],
  "sheet.landName": ["Land name", 120, (d) => d.sheet.landName, (d, v) => void (d.sheet.landName = v)],
  "sheet.alias": ["Also called", 160, (d) => d.sheet.alias, (d, v) => void (d.sheet.alias = v)],
  "sheet.nowKnownAs": ["Now called", 120, (d) => d.sheet.nowKnownAs, (d, v) => void (d.sheet.nowKnownAs = v)],
  "sheet.parentLots": ["The lots it was", 60, (d) => d.sheet.parentLots, (d, v) => void (d.sheet.parentLots = v)],
  "sheet.customClause": ["What the survey did", 800, (d) => d.sheet.customClause, (d, v) => void (d.sheet.customClause = v)],
  "sheet.previousPlan.number": ["Earlier plan number", 40, (d) => d.sheet.previousPlan.number, (d, v) => void (d.sheet.previousPlan.number = v)],
  "sheet.previousPlan.date": ["Earlier plan's date", 20, (d) => d.sheet.previousPlan.date, (d, v) => void (d.sheet.previousPlan.date = v), true],
  "sheet.previousPlan.by": ["Earlier plan made by", 80, (d) => d.sheet.previousPlan.by, (d, v) => void (d.sheet.previousPlan.by = v)],
  "sheet.previousPlan.byDesignation": ["Its surveyor's title", 60, (d) => d.sheet.previousPlan.byDesignation, (d, v) => void (d.sheet.previousPlan.byDesignation = v)],
  "sheet.previousPlan.filing": ["Filed of record in", 160, (d) => d.sheet.previousPlan.filing, (d, v) => void (d.sheet.previousPlan.filing = v)],
  "sheet.village": ["Village", 60, (d) => d.sheet.village, (d, v) => void (d.sheet.village = v)],
  "sheet.pattu": ["Pattu", 60, (d) => d.sheet.pattu, (d, v) => void (d.sheet.pattu = v)],
  "sheet.korale": ["Korale", 60, (d) => d.sheet.korale, (d, v) => void (d.sheet.korale = v)],
  "sheet.district": ["District", 60, (d) => d.sheet.district, (d, v) => void (d.sheet.district = v)],
  "sheet.province": ["Province", 60, (d) => d.sheet.province, (d, v) => void (d.sheet.province = v)],
  "sheet.boundaries.north": ["North by", 200, (d) => d.sheet.boundaries.north, (d, v) => void (d.sheet.boundaries.north = v)],
  "sheet.boundaries.east": ["East by", 200, (d) => d.sheet.boundaries.east, (d, v) => void (d.sheet.boundaries.east = v)],
  "sheet.boundaries.south": ["South by", 200, (d) => d.sheet.boundaries.south, (d, v) => void (d.sheet.boundaries.south = v)],
  "sheet.boundaries.west": ["West by", 200, (d) => d.sheet.boundaries.west, (d, v) => void (d.sheet.boundaries.west = v)],
  "sheet.statement": ["Statement", 200, (d) => d.sheet.statement, (d, v) => void (d.sheet.statement = v)],
  "sheet.surveyDate": ["Surveyed on", 20, (d) => d.sheet.surveyDate, (d, v) => void (d.sheet.surveyDate = v), true],
  "sheet.partitionDate": ["Partitioned on", 20, (d) => d.sheet.partitionDate, (d, v) => void (d.sheet.partitionDate = v), true],
  "sheet.planDate": ["Signed on", 20, (d) => d.sheet.planDate, (d, v) => void (d.sheet.planDate = v), true],
};

/** A date as the plan keeps it: a day of the calendar, written year-month-day, or nothing. */
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The field a printed item's words come from, or null: the sheet's own source when it set one (the title block), else what a drawn
 * label is by its entity: an adjoining land's words, words on the plan, a road's name or the direction at one of its ends. A road's
 * width, a lot's extent or a leg's dimensions have none: they're worked out.
 */
export function sourceOf(item: SceneItem): string | null {
  if (item.kind !== "text") return null;
  if (item.source) return item.source;
  const e = item.entity ?? "";
  const m = /^(adjoining|text|road|road-dir-0|road-dir-1):(.+)$/.exec(e);
  if (!m) return null;
  const [, kind, id] = m;
  return kind === "road-dir-0" ? `road-start:${id}` : kind === "road-dir-1" ? `road-end:${id}` : `${kind}:${id}`;
}

/** What a source holds now, with its name and limits, or null when it names nothing on the plan. */
export function wordsFor(doc: SurveyDocument, source: string): WordsInPlace | null {
  const sheet = SHEET[source];
  if (sheet) return { source, label: sheet[0], value: sheet[2](doc), max: sheet[1], date: sheet[4] === true, needsWords: false };
  const note = /^note:(\d{1,2})$/.exec(source);
  if (note) {
    const i = Number(note[1]);
    return i < doc.notes.length ? { source, label: "Note", value: doc.notes[i]!, max: 300, date: false, needsWords: false } : null;
  }
  const [kind, id] = [source.slice(0, source.indexOf(":")), source.slice(source.indexOf(":") + 1)];
  if (kind === "adjoining") {
    const a = doc.adjoining.find((x) => x.id === id);
    return a ? { source, label: "Land beside", value: a.text, max: 200, date: false, needsWords: true } : null;
  }
  if (kind === "own") {
    const w = (doc.lettering?.words ?? []).find((x) => x.id === id);
    return w ? { source, label: "Words you added", value: w.text, max: 400, date: false, needsWords: true, lines: true } : null;
  }
  if (kind === "text") {
    const t = (doc.texts ?? []).find((x) => x.id === id);
    return t ? { source, label: "Words on the plan", value: t.text, max: 80, date: false, needsWords: true } : null;
  }
  const road = doc.roads.find((r) => r.id === id);
  if (!road) return null;
  if (kind === "road") return { source, label: "Road name", value: road.name, max: 80, date: false, needsWords: false };
  if (kind === "road-start") return { source, label: "Where the road leads, at its start", value: road.start, max: 60, date: false, needsWords: false };
  if (kind === "road-end") return { source, label: "Where the road leads, at its end", value: road.end, max: 60, date: false, needsWords: false };
  return null;
}

/**
 * The provenance key a source's words are checked under: changing them is checking them, as it is in the panels. A road's words aren't
 * the road: its edges may still wait for a check, so naming it checks nothing, as a lot's name typed alone doesn't.
 */
function provenanceKey(source: string): string | null {
  if (source.startsWith("note:")) return "notes";
  if (/^road(-start|-end)?:/.test(source)) return null;
  return source;
}

/**
 * The plan with a source's words changed, or why it can't be: too long, a date that isn't one, or a label that would be left with no
 * words (removed on the Selected tab instead). A note left empty is taken off the plan's notes. Words are kept as typed, trimmed at
 * the ends; the same words again change nothing.
 */
export function withWords(doc: SurveyDocument, source: string, typed: string): { document: SurveyDocument; changed: boolean } | { problem: string } {
  const now = wordsFor(doc, source);
  if (!now) return { problem: "Those words aren't on the plan any more." };
  const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
  // Words of several lines keep their lines, each trimmed, with no empty ones at either end.
  const tidyWords = now.lines ? (s: string) => s.split(/\r\n?|\n/).map(oneLine).join("\n").trim() : oneLine;
  const value = tidyWords(typed);
  // The same words again change nothing, even a date kept as an old plan wrote it (stage 351 review).
  if (value === tidyWords(now.value)) return { document: doc, changed: false };
  if (value.length > now.max) return { problem: `${now.label} takes ${now.max} letters at most.` };
  if (now.date && value && !DATE.test(value)) return { problem: `${now.label} needs a date.` };
  if (!value && now.needsWords) return { problem: `${now.label} needs words: to take it off the plan, remove it on the Selected tab.` };
  const next = structuredClone(doc);
  const sheet = SHEET[source];
  if (sheet) sheet[3](next, value);
  else if (source.startsWith("note:")) {
    const i = Number(source.slice(5));
    if (value) next.notes[i] = value;
    else next.notes.splice(i, 1);
  } else {
    const id = source.slice(source.indexOf(":") + 1);
    if (source.startsWith("own:")) next.lettering!.words!.find((x) => x.id === id)!.text = value;
    else if (source.startsWith("adjoining:")) next.adjoining.find((x) => x.id === id)!.text = value;
    else if (source.startsWith("text:")) (next.texts ?? []).find((x) => x.id === id)!.text = value;
    else {
      const road = next.roads.find((r) => r.id === id)!;
      if (source.startsWith("road-start:")) road.start = value;
      else if (source.startsWith("road-end:")) road.end = value;
      else road.name = value;
    }
  }
  const key = provenanceKey(source);
  const p = key ? next.provenance[key] : undefined;
  if (key && p) next.provenance[key] = { ...p, reviewed: true };
  return { document: next, changed: true };
}
