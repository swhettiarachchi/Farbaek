/**
 * An old plan read into the plan the surveyor already has open (stage 366, ADR 0374). The read is first put, by the same steps as
 * ever (read.ts), on a bare copy of the open plan: its land, its points and its roads, with every word and every earlier read taken off,
 * so a second old plan is never given the first one's date or surveyor. What comes out is the old plan as this plan would carry it. Set
 * beside the plan as it is, every piece of it is then one of five things: new here, here already, different here, not clear, or not this
 * plan's to carry. Tested code decides which; no model does.
 *
 * Nothing on the plan is written over by itself. What is new and was read clearly is ticked for the surveyor to put on in one press;
 * where the two differ the surveyor chooses, item by item, and until they do the plan keeps what it has and its checks say so. The
 * change is made in one piece from the plan as it is at that moment, so it can be undone in one step, and it never touches a point, a
 * lot's corners or a measurement: the figures the old plan prints are set beside the survey's (against-plan.ts) and no more.
 */
import { canonicalize } from "../../trust/canonical-json";
import { DATE_FIELDS, DRAFT_FIELDS, FIELD_KEY, FIELD_LABELS, FIELD_LIMITS, TO_PLACE_MAX, fold, getPath, isoDateOf, lotWordOff, placeSources, setPath, type DraftField } from "../ai-draft";
import { labelSides, sameName, sideWords } from "../autosurvey/details-placement";
import { LIBRARY_LIMITS } from "../codelib";
import { COMMON_CODES, DSR_CODES, lookupCode } from "../codes";
import { withConstructed } from "../construct";
import { emptySheetFields, lotName, provenanceLive, pruneProvenance, type Adjoining, type ReadSource, type SurveyDocument } from "../document";
import { shortMark } from "../drawn";
import { readStatedExtent } from "../extent";
import type { SurveyPoint } from "../parcel";
import { fmt } from "../units";
import { againstPlan, shiftSentence, sideSentence, turnSentence, type AgainstPlan } from "./against-plan";
import type { FiguresRecord, PagePart } from "./figures";
import { anotherPlan, canChooseAs, hasRun, lineName, planAs, planIsAs, tokensOf } from "./inventory";
import { LINE_KEYS_MAX, type OwnFacts, type PlanAs, type ReadLine } from "./lines";
import { joinRead, type RawRead } from "./read";
import { NOTES_MAX, atPrintedScale, datesIn, printedScale, stoodFor } from "./transfer";
import { detailTrust, detailsTrust, type Trust } from "./trust";

export const MERGE_CATEGORIES = ["differs", "new", "unclear", "same", "not_applicable"] as const;
export type MergeCategory = (typeof MERGE_CATEGORIES)[number];
export const CATEGORY_WORDS: Record<MergeCategory, string> = {
  differs: "Different on the two plans",
  new: "Not on your plan yet",
  unclear: "Needs a look",
  same: "On your plan already",
  not_applicable: "Not for this plan",
};

export const MERGE_GROUPS = ["title", "dates", "bounded", "drawing", "codes", "notes", "place", "measures", "points", "read"] as const;
export type MergeGroup = (typeof MERGE_GROUPS)[number];
export const GROUP_WORDS: Record<MergeGroup, string> = {
  title: "Title",
  dates: "Dates",
  bounded: "Bounded as follows",
  drawing: "Beside the drawing",
  codes: "Reference and short forms",
  notes: "Notes",
  place: "Things to place",
  measures: "Measurements",
  points: "Points",
  read: "About the read",
};

export interface MergeItem {
  /** The item's own name in this list: the same for the same piece of the old plan whenever the list is made. */
  key: string;
  group: MergeGroup;
  category: MergeCategory;
  label: string;
  /** What the old plan says, as this plan would hold it, and what this plan has now ("" for nothing). */
  old: string;
  now: string;
  /** Why it is where it is, in a sentence. */
  why: string;
  /** Its words as the paper prints them, when they were kept. */
  words: string;
  /** Where on which scan it was read, counted into `MergePlan.sources`. */
  at: { file: number; page: number; part: PagePart } | null;
  trust: Trust | null;
  /** What taking it does: put it on the plan, put it in place of what the plan has, or keep it in the list of things to place. Null when there is nothing to put on. */
  take: "add" | "replace" | "list" | null;
  /** New, and read clearly: put on unless the surveyor says otherwise. */
  ticked: boolean;
  /** Whether its words can be changed before it is put on. */
  edit: "words" | "date" | null;
  /** The plan's own item it stands beside, by its key. */
  planKey: string | null;
}

export interface MergePlan {
  as: PlanAs;
  /** The old plan's own number was read, so the surveyor can say what the new plan is beside it. */
  canChoose: boolean;
  /** What the plan is beside the old one would change by a press, whatever else is ticked. */
  asChanged: boolean;
  items: MergeItem[];
  counts: Record<MergeCategory, number>;
  against: AgainstPlan | null;
  /** Every scan the plan would list, this read's among them. */
  sources: ReadSource[];
  /** Scans of this read that the plan was read from before. */
  again: ReadSource[];
  /** Lines of writing listed on the paper, in all. */
  lines: number;
}

/** The surveyor's answers. An item in neither `taken` nor `mine` is left as it is on the plan. */
export interface MergeChoice {
  as?: PlanAs;
  /**
   * What is put on, each with what the plan had there when the surveyor chose it. The plan can be changed while a scan is read or the
   * list is looked at: an item whose place holds something else by then is left alone, so nobody's words are written over unseen.
   */
  taken: ReadonlyMap<string, string>;
  /** Differing items where the plan's own stands. */
  mine: ReadonlySet<string>;
  /** Items the surveyor compared with the paper. */
  confirmed: ReadonlySet<string>;
  edits: Readonly<Record<string, string>>;
  /** Items the surveyor took the tick off, so asking for everything again doesn't tick them behind their back. */
  off?: ReadonlySet<string>;
}

export interface MergeInput {
  document: SurveyDocument;
  points: readonly SurveyPoint[];
  raw: RawRead;
  as?: PlanAs;
  now?: Date;
}

type Fresh = (prefix: string, name: string) => string;
/** Puts one item on a copy of the plan and says the plan's key for it, the key it took a value off, or why it can't be done. */
type Put = (d: SurveyDocument, value: string, fresh: Fresh) => string | { off: string } | { no: string };
interface Built {
  plan: MergePlan;
  puts: Map<string, Put>;
  /** The old plan as this one would carry it, read by itself. */
  old: SurveyDocument;
  /** The old plan's own facts, and whether they are another plan's than the one this plan was read from before. */
  own: OwnFacts | undefined;
  another: boolean;
  /** The figures a press leaves this plan's record with, unless the surveyor takes this read's in their place. */
  figures: { mine: FiguresRecord | undefined; fresh: FiguresRecord | undefined };
  /** For each of the old plan's items, by its key there, the item of this list that stands for it. */
  links: Map<string, string[]>;
}

/** The reasons a list's own heading says already: kept with each item, and not worth a line beside it on a screen. */
const WHY = { none: "Your plan has nothing here.", other: "Your plan says something else here.", label: "No label beside this side says it.", same: "Both plans say the same." } as const;
export const PLAIN_WHY: ReadonlySet<string> = new Set(Object.values(WHY));

const DATE_KEYS: ReadonlySet<string> = new Set([...[...DATE_FIELDS].map((f) => FIELD_KEY[f]), "sheet.planDate"]);
const OPERATION_SAID: Record<SurveyDocument["sheet"]["operation"], string> = { resurvey: "A resurvey", subdivision: "A resurvey and sub division", amalgamation: "A resurvey and amalgamation", custom: "The surveyor's own wording" };
const clean = (s: string) => s.replace(/\p{Cc}+/gu, " ").replace(/\s+/g, " ").trim();

/** The open plan with its words taken off: what an old plan is put on to see it as this plan would carry it. */
const bareOf = (doc: SurveyDocument): SurveyDocument => ({ ...doc, sheet: emptySheetFields(), adjoining: [], roads: doc.roads.map((r) => ({ ...r, name: "", start: "", end: "" })), texts: [], provenance: {} });

/**
 * The same with what earlier old plans said taken off too, so that this read is seen by itself. Two things stay: the list of the plan's
 * scans, since a detail's scan is told by its place in it, and the figures a plan was drawn from, which no read replaces.
 */
function aloneOn(doc: SurveyDocument): SurveyDocument {
  const bare = bareOf(doc);
  const had = doc.detailsRead;
  if (!had) return bare;
  return { ...bare, detailsRead: { at: had.at, toPlace: [], legend: [], ...(had.sources ? { sources: had.sources } : {}), ...(had.figures?.drawn ? { figures: had.figures } : {}) } };
}

/** Two copies of an old plan's figures that say the same, whatever was ticked or asked about them. */
function sameFigures(a: FiguresRecord, b: FiguresRecord): boolean {
  const said = (r: FiguresRecord) => canonicalize({ unit: r.unit, lots: r.lots.map((l) => ({ label: l.label, sup: l.sup, extent: l.extent, legs: l.legs.map((g) => [g.from, g.to, g.bearing, g.distance]) })), points: r.coordinates.map((c) => [c.point, c.northing, c.easting]) });
  return said(a) === said(b);
}
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const figuresSize = (r: FiguresRecord) => [r.lots.length > 0 ? `${many(r.lots.length, "lot", "lots")} of ${many(r.lots.reduce((n, l) => n + l.legs.length, 0), "side", "sides")}` : "", r.coordinates.length > 0 ? many(r.coordinates.length, "point with coordinates", "points with coordinates") : ""].filter(Boolean).join(", ");

const textAt = (doc: SurveyDocument, key: string): string => {
  const v = getPath(doc, key);
  return typeof v === "string" ? v.trim() : v === true ? "yes" : "";
};

/** Who the plan's own value is from, said after it. */
function whose(doc: SurveyDocument, key: string): string {
  const p = doc.provenance[key];
  if (!p || p.reviewed) return "";
  if (p.source === "auto") return " Farbaek filled in the plan's, and you haven't checked it.";
  return p.source === "ai_photo" ? " The plan's was read from a scan, and you haven't checked it." : " The plan's hasn't been checked.";
}

/** Two values of one field that say the same: a date as a date, an extent as its size, anything else as its words. */
function sameField(key: string, a: string, b: string): boolean {
  if (DATE_KEYS.has(key)) return (isoDateOf(a) ?? fold(a)) === (isoDateOf(b) ?? fold(b));
  if (key === "sheet.statedExtent") {
    const [x, y] = [readStatedExtent(a), readStatedExtent(b)];
    if (x && y) return Math.abs(x.m2 - y.m2) < 1e-6;
  }
  if (key === "sheet.parentLots") return fold(lotWordOff(a)) === fold(lotWordOff(b));
  return fold(a) === fold(b);
}

const alike = (a: string, b: string) => (a === b ? WHY.same : "Both plans say the same, written a little differently.");

function build(input: MergeInput): Built {
  const { points, raw, document: base } = input;
  const had = base.detailsRead;
  const joined = joinRead(raw, aloneOn(base), points);
  const own = joined.document.detailsRead?.own;
  const another = anotherPlan(had?.own, own);
  // What the plan is beside an old plan is said of one old plan: another one is cited, until the surveyor says otherwise.
  const as = input.as ?? (another ? "resurvey" : planIsAs(base));
  const old = structuredClone(own ? planAs(joined.document, as).document : joined.document);
  const unsaid = as === "same" ? ownDates(raw, old) : [];
  const read = old.detailsRead;
  const lines = read?.inventory ?? [];
  // Saying the plan is something else beside the old one moves what an earlier read put on it. Each such change is an item of the list,
  // ticked and said, so the plan's title never changes without a word.
  const moved = had?.own && !another && as !== planIsAs(base) ? planAs(base, as).document : null;
  const trusted = detailsTrust(old, input.now);
  const items: MergeItem[] = [];
  const puts = new Map<string, Put>();
  const links = new Map<string, string[]>();

  // ---- Where each piece was read, and how far to trust it -----------------------------------------------------------------------------

  /** The paper's line that holds these words, so a value moved between fields still says where it was read. */
  const lineFor = (value: string, kinds?: readonly ReadLine["kind"][]): ReadLine | null => {
    const want = tokensOf(value);
    if (want.length === 0) return null;
    const iso = isoDateOf(value);
    const hit = (l: ReadLine) => hasRun(tokensOf(l.words), want) || (iso !== null && datesIn(l.words).some((d) => d.iso === iso));
    return lines.find((l) => (!kinds || kinds.includes(l.kind)) && hit(l)) ?? null;
  };
  const placeOf = (l: ReadLine | null): MergeItem["at"] => (l?.file ? { file: l.file, page: l.page ?? 1, part: l.part ?? "whole" } : null);
  /** Writing done by hand on the paper is for the surveyor's eye, however plain it looked. */
  const byHand = (t: Trust | null, words: string): Trust | null => {
    const want = tokensOf(words);
    if (!t || want.length === 0) return t;
    const wrote = lines.filter((l) => l.hand === "handwritten").map((l) => tokensOf(l.words));
    // A printed line that says just these words is the one that was read, whatever handwritten note mentions them too.
    const printed = lines.some((l) => l.hand !== "handwritten" && tokensOf(l.words).join(" ") === want.join(" "));
    const hand = wrote.some((w) => hasRun(want, w) || (!printed && hasRun(w, want)));
    return hand ? { level: t.level === "unclear" ? "unclear" : "check", why: [...(t.level === "sure" ? [] : t.why), "It is written by hand on the paper."] } : t;
  };
  const seenAs = (key: string, value: string, kinds?: readonly ReadLine["kind"][]): Pick<MergeItem, "at" | "trust" | "words"> => {
    const trace = read?.trace?.[key];
    if (trace) return { at: { file: trace.file, page: trace.page, part: trace.part }, words: trace.words, trust: byHand(trusted.get(key) ?? null, trace.words) };
    const line = lineFor(value, kinds);
    return { at: placeOf(line), words: line?.words ?? "", trust: line ? byHand(detailTrust(key, value, { clear: line.clear, words: line.words }, input.now), line.words) : null };
  };
  /** Every piece gets a row of its own: two that would share a name are told apart, so none goes unsaid. */
  const add = (item: Omit<MergeItem, "ticked" | "planKey"> & { planKey?: string | null; ticked?: boolean }, put?: Put, oldKey?: string) => {
    let key = item.key;
    for (let k = 2; items.some((x) => x.key === key); k++) key = `${item.key}#${k}`;
    // What the reader couldn't make out is never among the new things, which can be ticked together: it is one to look at by itself.
    // Nor is what its place on the plan can't hold: ticked, it would keep every other thing from being saved.
    const most = wordsMax(item.key);
    const long = item.take !== null && item.edit === "words" && item.old.length > most;
    const category: MergeCategory = item.category === "new" && (long || item.trust?.level === "unclear") ? "unclear" : item.category;
    const why = long ? `It has ${item.old.length} characters, and its place on the plan holds ${most}. Change its words to what fits, or leave it off.` : item.why;
    items.push({ ...item, key, category, why, planKey: item.planKey ?? null, ticked: item.take !== null && !long && (item.ticked ?? (item.category === "new" && item.trust?.level === "sure")) });
    if (put && item.take) puts.set(key, !long ? put : (d, value, fresh) => (value.length > most ? { no: `It is longer than the ${most} characters its place on the plan holds.` } : put(d, value, fresh)));
    if (oldKey) links.set(oldKey, [...(links.get(oldKey) ?? []), key]);
  };

  // ---- The title, its dates and the boundaries ----------------------------------------------------------------------------------------

  const start = emptySheetFields();
  const fields: { key: string; label: string; plain: boolean }[] = [...DRAFT_FIELDS.map((f) => ({ key: FIELD_KEY[f], label: FIELD_LABELS[f], plain: f !== "operation" && f !== "previousPlanMine" })), { key: "sheet.planDate", label: "Signed on", plain: true }];
  for (const { key, label, plain } of fields) {
    const was = old.provenance[key] ? textAt(old, key) : "";
    const now = textAt(base, key);
    const to = moved ? textAt(moved, key) : now;
    const group: MergeGroup = DATE_KEYS.has(key) ? "dates" : key.startsWith("sheet.boundaries.") ? "bounded" : "title";
    if (!was) {
      // Nothing of the old plan's stands here for what the plan is now, and what an earlier read put here goes.
      if (to === now) continue;
      const why = as === "same" ? "Your plan cites the old plan here, as a new survey does. The same plan made again doesn't cite itself, so this comes off." : "It is the old plan's own. A new survey has its own, so this comes off.";
      add({ key, group, label, old: to, now, why, category: "differs", take: "replace", ticked: true, edit: null, planKey: key, words: "", at: null, trust: null }, (d) => {
        setPath(d, key, to);
        return { off: key };
      });
      continue;
    }
    const said = (v: string) => (key === "sheet.operation" ? OPERATION_SAID[v as SurveyDocument["sheet"]["operation"]] : v);
    const common = { key, group, label, old: said(was), now: said(now), ...seenAs(key, was) };
    if (now && sameField(key, was, now)) {
      add({ ...common, category: "same", why: alike(was, now), take: null, edit: null, planKey: key }, undefined, key);
      continue;
    }
    if (key === "sheet.operation" && as === "resurvey") {
      add({ ...common, category: "not_applicable", why: "What kind of survey the old plan was. This plan's own is yours to choose on the Plan step.", take: null, edit: null }, undefined, key);
      continue;
    }
    const put: Put = (d, value) => {
      setPath(d, key, key === "sheet.previousPlan.mine" ? true : value);
      return key;
    };
    const edit: MergeItem["edit"] = DATE_KEYS.has(key) ? "date" : plain ? "words" : null;
    // A standard the plan starts with isn't the surveyor's word: the earlier surveyor's title before anyone is named.
    const unset = !now || (key === "sheet.previousPlan.byDesignation" && !base.provenance[key] && now === start.previousPlan.byDesignation && !textAt(base, "sheet.previousPlan.by"));
    if (unset) add({ ...common, now: "", category: "new", why: WHY.none, take: "add", edit, planKey: key }, put, key);
    else {
      const usual = !base.provenance[key] && now === textAt({ ...base, sheet: start }, key);
      if (to !== now && sameField(key, was, to)) {
        const why = as === "same" ? "Your plan cites the old plan here, as a new survey does. The same plan made again cites the plan the old one was made from." : "Your plan cites what the old plan cites. A new survey cites the old plan itself.";
        add({ ...common, category: "differs", why, take: "replace", ticked: true, edit, planKey: key }, put, key);
      } else add({ ...common, category: "differs", why: `${WHY.other}${usual ? " It is the usual wording a plan starts with." : whose(base, key)}`, take: "replace", edit, planKey: key }, put, key);
    }
  }
  // The plan's one lot takes the old plan's letter when it is the same plan made again.
  const letter = lotWordOff(own?.lot ?? "");
  if (as === "same" && base.lots.length === 1 && /^([a-z]{1,3}|\d{1,4})$/i.test(letter)) {
    const lot = base.lots[0]!;
    const k = `lot:${lot.id}`;
    const now = lotName(lot);
    const common = { key: "own:lot", group: "title" as const, label: "The lot's letter", old: letter, now, ...seenAs(k, letter, ["lot", "title"]), edit: null, planKey: k };
    if (fold(now) === fold(letter)) add({ ...common, category: "same", why: alike(letter, now), take: null });
    else
      add({ ...common, category: now ? "differs" : "new", why: now ? `Your plan letters it ${now}.` : "Your plan's lot has no letter yet.", take: now ? "replace" : "add" }, (d) => {
        const l = d.lots.find((x) => x.id === lot.id);
        if (!l) return { no: "The lot is no longer on the plan." };
        l.label = letter;
        l.sup = "";
        return k;
      });
  }
  // A letter the plan's lot took from the old plan while it was the same plan made again goes back with the rest.
  const only = moved && as === "resurvey" && !had?.figures?.drawn && base.lots.length === 1 ? base.lots[0]! : null;
  const marked = only ? base.provenance[`lot:${only.id}`] : undefined;
  if (only && letter && fold(lotName(only)) === fold(letter) && marked?.source === "ai_photo" && !marked.reviewed)
    add({ key: "own:lot", group: "title", category: "differs", label: "The lot's letter", old: "", now: lotName(only), why: "It is the old plan's letter for it. A new survey letters its own lots, so this comes off.", words: "", at: null, trust: null, take: "replace", ticked: true, edit: null, planKey: `lot:${only.id}` }, (d) => {
      const l = d.lots.find((x) => x.id === only.id);
      if (!l) return { no: "The lot is no longer on the plan." };
      l.label = "";
      l.sup = "";
      return { off: `lot:${only.id}` };
    });
  for (const u of unsaid) add({ key: `own:${u.field}`, group: u.field === "planNumber" ? "title" : "dates", category: "unclear", label: FIELD_LABELS[u.field], old: u.value, now: textAt(base, FIELD_KEY[u.field]), why: u.why, ...seenAs("own", u.value), take: null, edit: null });
  // What belongs to the old survey alone: shown, so nothing read goes unsaid.
  if (as === "resurvey") {
    const why = "A new survey has its own dates. The old plan's stay in the record of the read.";
    const none = { category: "not_applicable" as const, why, take: null, edit: null, group: "dates" as const };
    if (own?.surveyedOn) add({ ...none, key: "own:surveyedOn", label: "The old plan was surveyed on", old: own.surveyedOn, now: textAt(base, "sheet.surveyDate"), ...seenAs("own", own.surveyedOn, ["date"]) });
    for (const f of raw.details.fields) if ((f.field === "surveyDate" || f.field === "partitionDate") && f.value.trim() && !(f.field === "surveyDate" && own?.surveyedOn)) add({ ...none, key: `own:${f.field}`, label: `The old plan: ${FIELD_LABELS[f.field].toLowerCase()}`, old: clean(f.value), now: textAt(base, FIELD_KEY[f.field]), ...seenAs("own", f.value, ["date"]) });
    for (const f of raw.details.fields) if (f.field === "planNumber" && f.value.trim() && ![own?.planNumber ?? "", textAt(old, FIELD_KEY.previousPlanNumber)].some((n) => fold(n) === fold(f.value))) add({ ...none, group: "title", key: "own:planNumber", label: "The old plan's own number", old: clean(f.value), now: textAt(base, FIELD_KEY.planNumber), why: "A new survey takes its own number.", ...seenAs("own", f.value, ["plan_number"]) });
  }
  const scale = printedScale(old);
  if (scale !== null) {
    const now = base.settings.scale;
    const common = { key: "own:scale", group: "title" as const, label: "Scale", old: `1:${scale}`, now: now === null ? "chosen for the paper" : `1:${now}`, ...seenAs("own", own?.scale ?? "", ["scale"]), edit: null };
    if (now === scale) add({ ...common, category: "same", why: alike("", ""), take: null });
    else
      add({ ...common, category: as === "same" ? "differs" : "not_applicable", why: as === "same" ? "Taking it draws your plan at the old plan's scale." : "A new plan's scale is chosen for its paper and its land. Tick it to draw yours at the old plan's.", take: "replace" }, (d) => {
        const next = atPrintedScale({ ...d, detailsRead: old.detailsRead });
        if (!next) return { no: "The plan can't be drawn at that scale." };
        d.settings = next.settings;
        return "settings.scale";
      });
  }

  // ---- Beside the drawing -------------------------------------------------------------------------------------------------------------

  const pointName = new Map(withConstructed(points, base).map((p) => [p.id, p.pointId]));
  const between = (from: string, to: string) => `${pointName.get(from) ?? "?"} to ${pointName.get(to) ?? "?"}`;
  const [oldSide, nowSide] = [labelSides(old, points), labelSides(base, points)];
  const sameLeg = (a: Adjoining, b: Adjoining) => a.lot === b.lot && ((a.from === b.from && a.to === b.to) || (a.from === b.to && a.to === b.from));
  // Each of the plan's labels stands beside one of the old plan's: the same words first, then the same name, then the same side.
  const beside = new Map<string, Adjoining>();
  const spoken = new Set<string>();
  const pair = (fits: (a: Adjoining, b: Adjoining) => boolean) => {
    for (const a of old.adjoining) {
      if (beside.has(a.id)) continue;
      const b = base.adjoining.find((x) => !spoken.has(x.id) && fits(a, x));
      if (!b) continue;
      beside.set(a.id, b);
      spoken.add(b.id);
    }
  };
  const oneSide = (a: Adjoining, b: Adjoining) => sameLeg(a, b) || (oldSide.get(a.id) !== undefined && oldSide.get(a.id) === nowSide.get(b.id));
  pair((a, b) => oneSide(a, b) && fold(a.text) === fold(b.text));
  pair((a, b) => oneSide(a, b) && sameName(a.text, b.text));
  pair(sameLeg);
  for (const a of old.adjoining) {
    const side = oldSide.get(a.id);
    const k = `adjoining:${a.id}`;
    const common = { key: `adjoining:${a.from}:${a.to}:${fold(a.text).slice(0, 40)}`, group: "drawing" as const, label: `${side ? `Adjoining land on ${sideWords(side)}` : "Adjoining land"}, beside ${between(a.from, a.to)}`, old: a.text, ...seenAs(k, a.text, ["neighbour", "boundary"]) };
    const like = beside.get(a.id);
    if (like && fold(like.text) === fold(a.text)) {
      add({ ...common, category: "same", now: like.text, why: alike(like.text, a.text), take: null, edit: null, planKey: `adjoining:${like.id}` }, undefined, k);
      continue;
    }
    if (like) {
      add({ ...common, category: "differs", now: like.text, why: sameName(like.text, a.text) ? "The same neighbour in other words." : `Your plan names someone else beside this side.${whose(base, `adjoining:${like.id}`)}`, take: "replace", edit: "words", planKey: `adjoining:${like.id}` }, (d, value) => {
        const b = d.adjoining.find((x) => x.id === like.id);
        if (!b) return { no: "That label is no longer on the plan." };
        b.text = value;
        return `adjoining:${b.id}`;
      }, k);
      continue;
    }
    const elsewhere = base.adjoining.find((b) => !spoken.has(b.id) && sameName(b.text, a.text));
    const there = elsewhere ? nowSide.get(elsewhere.id) : undefined;
    add({ ...common, category: elsewhere ? "unclear" : "new", now: "", why: elsewhere ? `Your plan has this neighbour ${there ? `on ${sideWords(there)}` : "beside another side"}. Taking it writes it here as well.` : WHY.label, take: "add", edit: "words" }, (d, value, fresh) => {
      if (d.adjoining.length >= 80) return { no: "A plan holds 80 labels for adjoining land, and this one is full." };
      if (!d.lots.some((l) => l.id === a.lot)) return { no: "The lot it stands beside is no longer on the plan." };
      const id = fresh("adj", value);
      d.adjoining.push({ ...a, id, text: value });
      return `adjoining:${id}`;
    }, k);
  }
  const roadParts: { part: "name" | "start" | "end"; label: string; max: number }[] = [
    { part: "name", label: "The road's name", max: 80 },
    { part: "start", label: "The words at the road's start", max: 60 },
    { part: "end", label: "The words at the road's end", max: 60 },
  ];
  for (const r of old.roads) {
    const mine = base.roads.find((x) => x.id === r.id);
    const k = `road:${r.id}`;
    if (!mine || !old.provenance[k]) continue;
    for (const { part, label, max } of roadParts) {
      const was = r[part].trim();
      if (!was) continue;
      const now = mine[part].trim();
      // One mark stands for the road's name and both its ends, so each part is first looked for on a line of its own.
      const line = lineFor(was, ["road"]);
      const seen = line ? { at: placeOf(line), words: line.words, trust: byHand(detailTrust(k, was, { clear: line.clear, words: line.words }, input.now), line.words) } : seenAs(k, was, ["road"]);
      const common = { key: `${k}:${part}`, group: "drawing" as const, label, old: was, now, ...seen, planKey: k };
      if (now && fold(now) === fold(was)) {
        add({ ...common, category: "same", why: alike(now, was), take: null, edit: null }, undefined, k);
        continue;
      }
      const other = part === "name" ? "" : mine[part === "start" ? "end" : "start"].trim();
      add({ ...common, category: now ? "differs" : "new", why: now ? (other && fold(other) === fold(was) ? "Your plan has these words at the road's other end." : `Your plan says something else here.${whose(base, k)}`) : "Your plan's road has nothing here.", take: now ? "replace" : "add", edit: "words" }, (d, value) => {
        const road = d.roads.find((x) => x.id === r.id);
        if (!road) return { no: "The road is no longer on the plan." };
        road[part] = value.slice(0, max);
        return k;
      }, k);
    }
  }
  for (const t of old.texts ?? []) {
    const k = `text:${t.id}`;
    const mine = (base.texts ?? []).find((x) => fold(x.text) === fold(t.text));
    const common = { key: `text:${fold(t.text).slice(0, 60)}`, group: "drawing" as const, label: `Words along ${t.along ? between(t.at, t.along) : `point ${pointName.get(t.at) ?? "?"}`}`, old: t.text, ...seenAs(k, t.text, ["road", "feature", "other"]) };
    if (mine) add({ ...common, category: "same", now: mine.text, why: alike(mine.text, t.text), take: null, edit: null, planKey: `text:${mine.id}` }, undefined, k);
    else
      add({ ...common, category: "new", now: "", why: "Your plan doesn't write these words.", take: "add", edit: "words" }, (d, value, fresh) => {
        if ((d.texts ?? []).length >= 100) return { no: "A plan holds 100 pieces of writing, and this one is full." };
        const id = fresh("txt", value);
        d.texts = [...(d.texts ?? []), { ...t, id, text: value.slice(0, 80) }];
        return `text:${id}`;
      }, k);
  }

  // ---- The Reference: the old plan's codes and short forms, exactly as it prints them --------------------------------------------------

  const told = new Set<string>();
  for (const l of raw.details.legend ?? []) {
    const [code, meaning] = [clean(l.code), clean(l.meaning)];
    if (!code || told.has(`${code}|${meaning}`)) continue;
    told.add(`${code}|${meaning}`);
    const key = `code:${fold(code) || code}`;
    const mine = lookupCode(base.codes, code);
    const common = { key, group: "codes" as const, label: code, old: meaning || "no meaning printed", now: mine?.meaning ?? "", ...seenAs(key, `${code} ${meaning}`, ["reference"]) };
    if (mine && (!meaning || tokensOf(mine.meaning).join(" ") === tokensOf(meaning).join(" "))) {
      add({ ...common, category: "same", why: meaning ? alike(`${mine.code} ${mine.meaning}`, `${code} ${meaning}`) : "Your plan's code list has it.", take: null, edit: null });
      continue;
    }
    if (!meaning || code.length > LIBRARY_LIMITS.codeLength || meaning.length > 60) {
      add({ ...common, category: "unclear", why: meaning ? "It is too long for the code list. Add it yourself in fewer words." : "The old plan's Reference gives it no meaning that could be read.", take: null, edit: null });
      continue;
    }
    if (mine)
      add({ ...common, category: "differs", why: `Your plan's code list gives ${mine.code} another meaning. A code has one meaning on a plan.`, take: "replace", edit: "words" }, (d, value) => {
        const c = lookupCode(d.codes, code);
        if (!c) return { no: "That code is no longer in the plan's code list." };
        c.meaning = value.slice(0, 60);
        return "codes";
      });
    else {
      const known = lookupCode(DSR_CODES, code) ?? lookupCode(COMMON_CODES, code);
      add({ ...common, category: "new", why: `Your plan's code list doesn't have it.${known ? "" : " It is added as a mark beside a point: change how it is drawn on the Codes tab."}`, take: "add", edit: "words" }, (d, value) => {
        if (d.codes.length >= LIBRARY_LIMITS.codes) return { no: `The plan's code list holds ${LIBRARY_LIMITS.codes} codes, and it is full.` };
        if (lookupCode(d.codes, code)) return { no: "The plan's code list has that code now, with another meaning." };
        d.codes.push({ code, meaning: value.slice(0, 60), kind: known?.kind ?? "mark", line: known?.line ?? "solid", legend: true });
        return "codes";
      });
    }
  }

  // ---- Notes and what stands on the land ------------------------------------------------------------------------------------------------

  // A line the surveyor gave their word on before, by its words: this read counts its own lines afresh.
  const settled = new Set((had?.inventory ?? []).filter((l) => had?.settled?.[l.id] !== undefined).map(lineName));
  const carried = [base.sheet.remarks, base.sheet.statement, old.sheet.remarks, old.sheet.statement].map(tokensOf);
  for (const l of lines) {
    if (l.kind !== "note" || settled.has(lineName(l))) continue;
    const run = tokensOf(l.words);
    if (run.length === 0 || carried.some((c) => hasRun(c, run)) || (l.for ?? []).length > 0) continue;
    const common = { key: `note:${shortMark(run.join(" "))}`, group: "notes" as const, label: "Note", old: l.words, now: "", words: l.words, at: placeOf(l), trust: byHand(detailTrust("note", l.words, { clear: l.clear, words: l.words }, input.now), l.words) };
    const mine = base.notes.find((n) => hasRun(tokensOf(n), run));
    const long = l.words.length > 300;
    if (mine) add({ ...common, category: "same", now: mine, why: alike(mine, l.words), take: null, edit: null, planKey: "notes" });
    else
      add({ ...common, category: "new", why: long ? "It is too long for one note: add what matters of it yourself." : as === "same" ? "Your plan doesn't have this note." : "The old plan's own note. Tick it if it holds for this survey too.", take: long ? null : "add", edit: long ? null : "words", ...(as === "same" ? {} : { ticked: false }) }, (d, value) => {
        if (d.notes.some((n) => fold(n) === fold(value))) return { no: "The plan has that note already." };
        if (d.notes.length >= NOTES_MAX) return { no: `A plan holds ${NOTES_MAX} notes, and this one is full.` };
        d.notes.push(value.slice(0, 300));
        return "notes";
      });
  }
  for (const t of read?.toPlace ?? []) {
    const waits = (had?.toPlace ?? []).some((b) => b.kind === t.kind && fold(b.text) === fold(t.text));
    const key = `place:${t.kind}:${fold(t.text).slice(0, 60)}`;
    const common = { key, group: "place" as const, label: t.side === "inside" ? "Inside the land" : t.side === "unsure" ? "On the old plan" : `On ${sideWords(t.side)}`, old: t.text, now: "", ...seenAs(key, t.text, ["feature", "note", "other"]), edit: null };
    if (waits) {
      if (!items.some((x) => x.key === key)) add({ ...common, category: "same", now: t.text, why: "It is in your plan's list of things to place already.", take: null });
      continue;
    }
    add({ ...common, category: "unclear", why: "Where it stands isn't measured, so Farbaek can't draw it. It is kept in your plan's list of things to place, and the checks remind you.", take: "list", ticked: true }, (d) => {
      const r = d.detailsRead ?? { at: raw.at, toPlace: [], legend: [] };
      if (r.toPlace.length >= TO_PLACE_MAX) return { no: `The plan's list of things to place holds ${TO_PLACE_MAX}, and it is full.` };
      d.detailsRead = { ...r, toPlace: [...r.toPlace, t] };
      return "detailsRead.toPlace";
    });
  }

  // ---- The figures, compared and no more -------------------------------------------------------------------------------------------------

  // The figures an earlier read copied, with the sides the surveyor has checked and put right since, are never taken away by another
  // read: the same read's are those very ones, and another's go in their place only when the surveyor says so.
  const [mine, fresh] = [had?.figures, read?.figures];
  const keep = mine !== undefined && (fresh === undefined || Boolean(mine.drawn) || mine.at === fresh.at || sameFigures(mine, fresh));
  const figured = fresh === undefined ? undefined : keep ? mine : fresh;
  if (mine && fresh && !keep) {
    const checked = mine.lots.reduce((n, l) => n + l.legs.filter((g) => g.checked === true).length, 0);
    const lot = fresh.lots[0];
    add({ key: "figures", group: "measures", category: "unclear", label: "The bearings and distances your plan keeps of an old plan", old: figuresSize(fresh), now: figuresSize(mine), why: `It keeps the ones an earlier read copied${checked > 0 ? `, with ${many(checked, "side", "sides")} you checked or put right` : ""}. Tick this to keep this read's in their place.`, words: "", at: lot ? { file: lot.file, page: lot.page, part: lot.part } : null, trust: null, take: "replace", ticked: false, edit: null }, (d) => {
      d.detailsRead = { ...(d.detailsRead ?? { at: raw.at, toPlace: [], legend: [] }), figures: fresh };
      return "detailsRead.figures";
    });
  }
  const against = figured ? againstPlan(base, points, figured) : null;
  for (const l of against?.lots ?? []) {
    const lot = figured?.lots[l.index];
    const at = lot ? { file: lot.file, page: lot.page, part: lot.part } : null;
    const none = { group: "measures" as const, words: "", at, trust: null, take: null, edit: null };
    if (l.sides.length === 0) add({ ...none, key: `lot:${l.index}`, category: "unclear", label: `Lot ${l.old}`, old: lot ? `${lot.legs.length} ${lot.legs.length === 1 ? "side" : "sides"}` : "", now: l.plan ? (l.plan.id ? `lot ${l.plan.name}` : l.plan.name) : "", why: l.why });
    const turn = turnSentence(l);
    if (turn) add({ ...none, key: `turn:${l.index}`, category: "unclear", label: `Lot ${l.old}, its bearings`, old: figured?.north || "its north isn't said", now: "this survey's grid north", why: turn });
    for (const s of l.sides) add({ ...none, key: `side:${l.index}:${s.leg}`, category: s.state === "agrees" ? "same" : s.state === "differs" ? "differs" : "unclear", label: `Lot ${l.old}, side ${s.from} to ${s.to}`, old: [s.old.bearing, s.old.distance].filter(Boolean).join(", ") || "not read", now: `${s.now.bearing}, ${fmt(s.now.metres, 2)} m`, why: `${sideSentence(s)}${s.state === "differs" ? " Your survey's figures stay." : ""}`, words: s.oldFrom && s.oldTo ? `${s.oldFrom} to ${s.oldTo}` : "" });
    if (l.extent) {
      const worked = l.extent.text === "worked out from its figures";
      add({ ...none, key: `extent:${l.index}`, category: l.extent.differs ? "differs" : "same", label: `Lot ${l.old}, its extent`, old: worked ? `${fmt(l.extent.oldM2, 1)} m², worked out from its figures` : l.extent.text, now: `${fmt(l.extent.nowM2, 1)} m²`, why: l.extent.differs ? `They are ${fmt(l.extent.pct, 1)}% apart. Your survey's extent stays.` : `They agree within ${fmt(Math.max(l.extent.pct, 0.1), 1)}%.` });
    }
  }
  const bare = { group: "points" as const, words: "", at: null, trust: null, take: null, edit: null };
  if (against?.shift) add({ ...bare, key: "shift", category: "unclear", label: "The old plan's coordinates", old: "its own origin", now: "this survey's", why: shiftSentence(against.shift) });
  for (const p of against?.points ?? []) {
    const common = { ...bare, key: `point:${fold(p.name) || p.name}`, label: `Point ${p.name}`, old: p.old ? `N ${p.old.northing}, E ${p.old.easting}` : "named on the old plan" };
    if (p.differs) add({ ...common, category: "differs", now: p.on === "drawn" ? "on your plan" : "in your points", why: `Its coordinates are ${fmt(p.restM ?? 0, 2)} m apart on the two${against?.shift ? ", with the shift common to all of them allowed for" : ""}. Your survey's stay.` });
    else if (p.on === "absent") add({ ...common, category: "unclear", now: "", why: "No point of this survey has that number. It may carry another number now, or may not have been found." });
    else if (p.on === "surveyed") add({ ...common, category: "unclear", now: "in your points", why: "This survey has a point of that number, and the drawing doesn't use it." });
    else add({ ...common, category: "same", now: "on your plan", why: p.restM !== null ? `Their coordinates are ${fmt(p.restM, 2)} m apart.` : "Your plan has a point of the same number. The number alone doesn't say it is the same mark." });
  }

  // ---- What the read itself says ---------------------------------------------------------------------------------------------------------

  const say = (n: string, category: MergeCategory, label: string, why: string) => add({ key: `read:${n}`, group: "read", category, label, old: "", now: "", why, words: "", at: null, trust: null, take: null, edit: null });
  if (joined.inventory.missed) say("list", "unclear", "The list of its writing", joined.inventory.missed);
  else if (joined.inventory.cut) say("cut", "unclear", "The list of its writing", "The paper has more writing than the list holds: look it over yourself for the rest.");
  if (joined.figures?.missed) say("figures", "unclear", "Its bearings and distances", joined.figures.missed);
  for (const [i, d] of (joined.figures?.dropped ?? []).entries()) say(`figures:${i}`, "unclear", "Its bearings and distances", d);
  for (const [i, d] of joined.dropped.entries()) {
    // The old plan's own number and dates are said above, in rows of their own, with where they were read.
    if (/belongs to the new survey/.test(d.why)) continue;
    say(`left:${i}`, /aren't this survey's|come from you/.test(d.why) ? "not_applicable" : "unclear", d.what, d.why);
  }
  for (const [i, q] of [...new Set([...joined.questions, ...(joined.figures?.questions ?? [])])].entries()) say(`question:${i}`, "unclear", "To settle", q);

  const order = (x: MergeItem) => MERGE_GROUPS.indexOf(x.group) * 10 + MERGE_CATEGORIES.indexOf(x.category);
  const sorted = items.map((x, i) => ({ x, i })).sort((a, b) => order(a.x) - order(b.x) || a.i - b.i).map((r) => r.x);
  const counts = Object.fromEntries(MERGE_CATEGORIES.map((c) => [c, sorted.filter((x) => x.category === c).length])) as Record<MergeCategory, number>;
  const before = new Set((had?.sources ?? []).map((s) => s.sha256));
  return {
    plan: { as, canChoose: canChooseAs(old), asChanged: own !== undefined && !another && as !== planIsAs(base), items: sorted, counts, against, sources: read?.sources ?? [], again: raw.sources.filter((s) => before.has(s.sha256)), lines: lines.length },
    puts,
    old,
    own,
    another,
    figures: { mine, fresh },
    links,
  };
}

/**
 * The old plan's own number and dates where only its details gave them, put on the old plan as the same plan made again carries them: its
 * list of writing may not have come back, or may hold no such fact. Returns what can't be: a date that isn't whole, or one given two ways.
 */
function ownDates(raw: RawRead, old: SurveyDocument): { field: DraftField; value: string; why: string }[] {
  const out: { field: DraftField; value: string; why: string }[] = [];
  const { place } = placeSources((old.detailsRead?.sources ?? []).slice(), raw.sources);
  for (const f of raw.details.fields) {
    if (f.field !== "planNumber" && f.field !== "surveyDate" && f.field !== "partitionDate") continue;
    const said = clean(f.value);
    if (!said) continue;
    const key = FIELD_KEY[f.field];
    const value = f.field === "planNumber" ? said : (isoDateOf(said) ?? datesIn(said)[0]?.iso ?? "");
    const has = textAt(old, key);
    if (!value || value.length > (FIELD_LIMITS[f.field] ?? 80)) out.push({ field: f.field, value: said, why: f.field === "planNumber" ? "It is too long for its place on the plan." : "The old plan gives no whole date here, so nothing is put on. If you can read it, type it on the Plan step." });
    else if (has && !sameField(key, has, value)) out.push({ field: f.field, value: said, why: "The read gives this two ways: the other is in a row of its own. Look at the paper." });
    else if (!has) {
      setPath(old, key, value);
      old.provenance[key] = { source: "ai_photo", reviewed: false };
      const file = Number.parseInt(f.file ?? "", 10);
      const at = Number.isInteger(file) ? (place[file - 1] ?? -1) : -1;
      if (at < 0) continue;
      const page = Number.parseInt(f.page ?? "", 10);
      const trace = { file: at + 1, page: page >= 1 && page <= (raw.sources[file - 1]?.pages ?? 1) ? page : 1, part: f.part ?? ("whole" as const), clear: f.clear ?? ("partly" as const), words: (f.evidence || said).slice(0, 300) };
      old.detailsRead = { ...(old.detailsRead ?? { at: raw.at, toPlace: [], legend: [] }), trace: { ...(old.detailsRead?.trace ?? {}), [key]: trace } };
    }
  }
  return out;
}

/** The old plan set beside the open one, piece by piece. */
export const mergePlan = (input: MergeInput): MergePlan => build(input).plan;

/** How long an item's words may be on the plan. */
function wordsMax(key: string): number {
  const field = DRAFT_FIELDS.find((f) => FIELD_KEY[f] === key);
  if (field) return FIELD_LIMITS[field] ?? 80;
  if (key.startsWith("adjoining:")) return 200;
  if (key.startsWith("note:")) return 300;
  return key.startsWith("code:") || /^road:.*:(start|end)$/.test(key) ? 60 : 80;
}

/** A value typed over an item before it is put on, as its field holds it; null when it can't be one (a date that isn't whole). */
export function editedValue(item: Pick<MergeItem, "edit" | "key">, typed: string): string | null {
  const v = clean(typed);
  if (!item.edit || !v) return null;
  if (item.edit === "date") return isoDateOf(v) ?? datesIn(v)[0]?.iso ?? null;
  return v.length <= wordsMax(item.key) ? v : null;
}

/** What the surveyor is shown first: everything new that was read clearly is ticked, in the parts they asked about. */
export function startChoice(plan: MergePlan, groups: readonly MergeGroup[] | null = null): MergeChoice {
  return { as: plan.as, taken: new Map(plan.items.filter((i) => i.ticked && (!groups || groups.includes(i.group))).map((i) => [i.key, i.now])), mine: new Set(), confirmed: new Set(), edits: {} };
}

export interface MergedItem {
  /** The item's name in the list, and the plan's own key for what was put on. */
  item: string;
  key: string;
  label: string;
  was: string;
  now: string;
  /** The surveyor compared it, changed it, or chose a plainly read one over what the plan had. */
  confirmed: boolean;
}

export interface Merged {
  document: SurveyDocument;
  put: MergedItem[];
  /** Taken and not put on, with why (a list that is full, a date that isn't whole). */
  undone: { label: string; why: string }[];
  /** Differing items nobody has settled: the plan keeps its own, and its checks say so. */
  undecided: number;
}

/**
 * One mark stands for several pieces: a road's name and the words at its two ends, or all the notes. A piece checked now settles the mark
 * only when the others were checked too, so a word nobody has looked at is never marked as checked by its neighbour.
 */
function othersChecked(d: SurveyDocument, key: string, item: string): boolean {
  const mark = d.provenance[key];
  if (!mark || mark.reviewed) return true;
  if (key === "notes") return false;
  const road = key.startsWith("road:") ? d.roads.find((r) => `road:${r.id}` === key) : undefined;
  return !road || (["name", "start", "end"] as const).every((p) => item === `${key}:${p}` || road[p].trim() === "");
}

/**
 * The plan with the surveyor's choices made, worked out from the plan as it is now. What was taken is marked as read from a scan, with
 * where, and waits for their check unless they compared it or chose it over the plan's own. The paper's list of writing is joined to
 * what the plan then holds, so the comparison line by line counts this plan as it is.
 */
export function mergeInto(input: Omit<MergeInput, "as">, choice: MergeChoice): Merged {
  const { plan, puts, old, own, another, figures, links } = build({ ...input, ...(choice.as ? { as: choice.as } : {}) });
  const base = input.document;
  const next = structuredClone(base);
  const ids = new Set([...next.lots, ...next.roads, ...next.adjoining, ...(next.texts ?? []), ...next.features].map((x) => x.id));
  const fresh: Fresh = (prefix, name) => {
    const stem = `${prefix}-${name.replace(/[^A-Za-z0-9]+/g, "").slice(0, 16) || "x"}`;
    let id = stem;
    for (let k = 2; ids.has(id); k++) id = `${stem}-${k}`;
    ids.add(id);
    return id;
  };
  const put: MergedItem[] = [];
  const undone: Merged["undone"] = [];
  const landed = new Map<string, string>();
  const trace = { ...(base.detailsRead?.trace ?? {}) };
  for (const key of choice.taken.keys()) {
    // On the plan already by now, or no longer among the old plan's items as this plan would carry them: said, not passed over.
    const item = plan.items.find((i) => i.key === key);
    if (!puts.has(key)) undone.push({ label: item?.label ?? "One item", why: item?.category === "same" ? "Your plan says it already." : "Your plan has changed since, and it has no place there now." });
  }
  for (const item of plan.items) {
    const go = puts.get(item.key);
    const then = choice.taken.get(item.key);
    if (!go || then === undefined) continue;
    if (then !== item.now) {
      undone.push({ label: item.label, why: item.now ? `Your plan has changed here since: it says ${item.now} now.` : "Your plan has changed here since: it has nothing here now." });
      continue;
    }
    const typed = clean(choice.edits[item.key] ?? "");
    const edited = typed !== "" && typed !== item.old ? editedValue(item, typed) : undefined;
    if (edited === null) {
      undone.push({ label: item.label, why: item.edit === "date" ? "What you typed isn't a whole date: give the day, the month and the year." : "What you typed is too long for it." });
      continue;
    }
    // The kind of survey is shown in words and kept by its name.
    const value = edited ?? (item.key === "sheet.operation" ? textAt(old, item.key) : item.old);
    const did = go(next, value, fresh);
    if (typeof did !== "string" && "no" in did) {
      undone.push({ label: item.label, why: did.no });
      continue;
    }
    const key = typeof did === "string" ? did : did.off;
    const confirmed = choice.confirmed.has(item.key) || edited !== undefined || (item.category === "differs" && item.trust?.level === "sure");
    landed.set(item.key, key);
    if (typeof did !== "string") {
      // Taken off: the field has nothing of the old plan's any more, and no mark to check.
      put.push({ item: item.key, key, label: item.label, was: item.now, now: "", confirmed: true });
      // The earlier surveyor's title goes back to the usual one with the name, and has nothing to check either.
      const title = FIELD_KEY.previousPlanByDesignation;
      for (const k of key === FIELD_KEY.previousPlanBy && next.sheet.previousPlan.byDesignation === emptySheetFields().previousPlan.byDesignation ? [key, title] : [key]) {
        delete next.provenance[k];
        delete trace[k];
      }
      continue;
    }
    put.push({ item: item.key, key, label: item.label, was: item.now, now: item.key === "sheet.operation" ? item.old : value, confirmed });
    if (key === "codes") {
      // A code read off a scan is the surveyor's to check, whoever's list it was added to: their word that they checked the list is
      // undone, and a list nobody has checked doesn't pass for one because a code was added to it.
      next.provenance.codes = { source: "engine", reviewed: false };
      continue;
    }
    if (key === "settings.scale" || key.startsWith("detailsRead.")) continue;
    next.provenance[key] = { source: "ai_photo", reviewed: confirmed && othersChecked(next, key, item.key) };
    // The plan's one lot keeps no place for its letter, as when its kind is chosen on the Draft step (planAs).
    if (item.at && item.key !== "own:lot") trace[key] = { ...item.at, clear: item.trust?.level === "sure" ? "clear" : item.trust?.level === "unclear" ? "unclear" : "partly", words: item.words.slice(0, 300) };
    else delete trace[key];
  }

  // The record of the read: the scans, the facts and every line of writing beside what earlier reads left, each line this read lists
  // joined to what the plan now holds of it.
  const had = base.detailsRead;
  const read = joinRead(input.raw, { ...bareOf(base), ...(had ? { detailsRead: had } : {}) }, input.points).document.detailsRead;
  if (read) {
    const byKey = new Map(plan.items.map((i) => [i.key, i]));
    /** The plan's item an item of the old plan stands for now: what was put on, or what the plan has in its place. */
    const planKeyOf = (k: string): string | null => {
      const family = links.get(k);
      // The old plan's own names for its labels mean nothing on this plan, even where the two happen to be alike.
      if (!family) return !/^(?:adjoining|text):/.test(k) && provenanceLive(next, k) && next.provenance[k] !== undefined ? k : null;
      for (const key of family) {
        if (landed.has(key)) return landed.get(key)!;
        const item = byKey.get(key)!;
        if (item.category === "same" || item.category === "differs") return item.planKey;
      }
      return null;
    };
    const earlier = new Map((had?.inventory ?? []).map((l) => [l.id, l.for ?? []]));
    const listed = new Map((old.detailsRead?.inventory ?? []).map((l) => [lineName(l), l.for ?? []]));
    const inventory = (read.inventory ?? []).map((l): ReadLine => {
      const was = earlier.get(l.id) ?? [];
      const now = (listed.get(lineName(l)) ?? []).flatMap((k) => planKeyOf(k) ?? []);
      const line = { ...l };
      delete line.for;
      const all = [...new Set([...was, ...now])].slice(0, LINE_KEYS_MAX);
      return all.length > 0 ? { ...line, for: all } : line;
    });
    const record = { ...read, toPlace: next.detailsRead?.toPlace ?? [] };
    delete record.trace;
    delete record.inventory;
    delete record.as;
    delete record.own;
    delete record.figures;
    if (inventory.length > 0) record.inventory = inventory;
    if (Object.keys(trace).length > 0) record.trace = trace;
    const kept = landed.has("figures") ? figures.fresh : (figures.mine ?? figures.fresh);
    if (kept) record.figures = kept;
    // The facts and the kind are said of one old plan: of another only once this plan carries that one's number, as its own or as the
    // plan it cites. A plan that is the first one made again stays so, whatever it then cites.
    const turns = !another || (plan.as === "same" ? landed.has(FIELD_KEY.planNumber) : had?.as !== "same" && landed.has(FIELD_KEY.previousPlanNumber));
    const facts = another ? (turns ? own : had?.own) : read.own;
    if (facts) record.own = facts;
    const kind = turns && own ? plan.as : had?.as;
    if (kind) record.as = kind;
    next.detailsRead = record;
    // Where the surveyor kept the plan's own, a line that only says the other has their word that the plan is right as it stands.
    const stateOf = (k: string): "mine" | "decided" | "open" => {
      const here = plan.items.filter((i) => i.planKey === k);
      if (here.some((i) => i.category === "differs" && !landed.has(i.key) && !choice.mine.has(i.key))) return "open";
      if (here.some((i) => i.category === "differs" && choice.mine.has(i.key) && !landed.has(i.key))) return "mine";
      return here.length > 0 || [...landed.values()].includes(k) ? "decided" : "open";
    };
    for (const l of inventory) {
      const states = (l.for ?? []).map(stateOf);
      if (!listed.has(lineName(l)) || record.settled?.[l.id] !== undefined || !states.includes("mine") || states.includes("open")) continue;
      record.settled = { ...(record.settled ?? {}), [l.id]: "right" };
      record.stood = { ...(record.stood ?? {}), [l.id]: stoodFor(next, l) };
    }
  }
  const undecided = plan.items.filter((i) => i.category === "differs" && i.take !== null && !landed.has(i.key) && !choice.mine.has(i.key)).length;
  return { document: pruneProvenance(next), put, undone, undecided };
}
