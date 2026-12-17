/**
 * How far to trust what was read from an old plan or deed (stage 360, ADR 0366). A level is worked out here by tested rules from things
 * that can be checked, and always comes with its reasons. It is never a percentage: a model's own estimate of how sure it is would be
 * an invented number, and nothing here asks for one.
 *
 * Three levels, and what each rests on:
 * - `sure`: nothing checked speaks against it. For a figure that means both reads give it, and the lot it belongs to closes within the
 *   rounding of its printed figures. For a detail it means the reader saw every character plainly and the value passes the checks
 *   that apply to it.
 * - `check`: something specific needs the surveyor's eye, and the reason says what.
 * - `unclear`: the reader couldn't see it properly, or Farbaek can't read it as what it should be.
 *
 * The reader's own word on clarity can only lower a level. Nothing here confirms anything: every item still waits for the surveyor,
 * whatever its level. The level only says where to look first.
 */
import { getPath, isoDateOf, itemWords } from "../ai-draft";
import type { ReadTrace, SurveyDocument } from "../document";
import { readStatedExtent } from "../extent";
import { ACRE_M2, HECTARE_M2, PERCH_M2, ROOD_M2 } from "../units";
import { CROSSES_WHY, EXTENT_AGREES_PCT, readBearing, readDistance, type FigureLeg, type FigureLot, type LotCheck } from "./figures";

export const TRUST_LEVELS = ["sure", "check", "unclear"] as const;
export type TrustLevel = (typeof TRUST_LEVELS)[number];

export interface Trust {
  level: TrustLevel;
  /** Why, in plain sentences: what was checked and what it found. Never empty. */
  why: string[];
}

/** What each level is called beside a detail and beside a figure. */
export const TRUST_WORDS: Record<TrustLevel, { detail: string; figure: string }> = {
  sure: { detail: "Read clearly", figure: "Reads agree" },
  check: { detail: "Check this", figure: "Check this" },
  unclear: { detail: "Hard to read", figure: "Hard to read" },
};

const lower = (a: TrustLevel, b: TrustLevel): TrustLevel => (TRUST_LEVELS.indexOf(a) >= TRUST_LEVELS.indexOf(b) ? a : b);

/**
 * Sri Lanka's nine provinces and their twenty-five districts, as English plans spell them. Used for one thing only: to ask the surveyor
 * to look again at a district or province that isn't spelled as one of these, or a district read under another province. It never
 * changes or fills a value. Status: verified_secondary (the country's administrative divisions as published; no official list is
 * recorded in docs/survey/STANDARDS_RESEARCH.md yet).
 */
export const PROVINCE_DISTRICTS: Record<string, readonly string[]> = {
  western: ["colombo", "gampaha", "kalutara"],
  central: ["kandy", "matale", "nuwara eliya"],
  southern: ["galle", "matara", "hambantota"],
  northern: ["jaffna", "kilinochchi", "mannar", "mullaitivu", "vavuniya"],
  eastern: ["batticaloa", "ampara", "trincomalee"],
  "north western": ["kurunegala", "puttalam"],
  "north central": ["anuradhapura", "polonnaruwa"],
  uva: ["badulla", "monaragala"],
  sabaragamuwa: ["ratnapura", "kegalle"],
};

const placeName = (s: string, word: RegExp) => s.toLowerCase().replace(word, " ").replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
const districtOf = (s: string) => placeName(s, /\bdistrict\b/g);
const provinceOf = (s: string) => placeName(s, /\bprovince\b/g).replace(/^north(?: |-)?western$/, "north western").replace(/^north(?: |-)?central$/, "north central").replace(/^wayamba$/, "north western");
const provinceFor = (district: string): string | null => Object.keys(PROVINCE_DISTRICTS).find((p) => PROVINCE_DISTRICTS[p]!.includes(district)) ?? null;

/**
 * Whether an extent written both ways says the same land: "0.21398 Hectares ( 0 A. 0 R. 05.00 P. )". Null when it isn't written in
 * two parts Farbaek can read; otherwise how far apart the parts are, beside the most their printed places allow.
 */
export function extentParts(text: string): { diffM2: number; allowedM2: number } | null {
  const parts = text
    .split(/[()]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length !== 2) return null;
  const read = parts.map((p) => readStatedExtent(p));
  if (!read[0] || !read[1]) return null;
  // Half of the last place each part is printed to, in the unit of its last figure: hectares, acres, roods, perches or square metres.
  const half = (part: string): number => {
    const m = /(\d+(?:\.\d+)?)\s*([a-z]*)[^0-9]*$/i.exec(part);
    if (!m) return 0;
    const decimals = m[1]!.includes(".") ? m[1]!.length - m[1]!.indexOf(".") - 1 : 0;
    const word = m[2]!.toLowerCase();
    const unit = word.startsWith("h") ? HECTARE_M2 : word.startsWith("a") ? ACRE_M2 : word.startsWith("r") ? ROOD_M2 : word.startsWith("p") ? PERCH_M2 : 1;
    return 0.5 * 10 ** -decimals * unit;
  };
  return { diffM2: Math.abs(read[0].m2 - read[1].m2), allowedM2: half(parts[0]!) + half(parts[1]!) };
}

const digitRuns = (s: string) => s.match(/\d+/g) ?? [];

/**
 * One detail a photo read filled: its value now, and where and how clearly it was read. `now` bounds a date. Null when nothing is
 * known of how it was read (a read from before stage 360), so nothing is claimed about it.
 */
export function detailTrust(key: string, value: string, read: Pick<ReadTrace, "clear" | "words"> | undefined, now: Date = new Date()): Trust | null {
  if (!read) return null;
  let level: TrustLevel = "sure";
  const why: string[] = [];
  const say = (to: TrustLevel, reason: string) => {
    level = lower(level, to);
    why.push(reason);
  };
  if (read.clear === "unclear") say("unclear", "The reader couldn't be sure of every character.");
  else if (read.clear === "partly") say("check", "A character was faint, smudged or could be another.");
  if (!read.words.trim()) say("check", "No words from the page were kept for it.");
  const v = value.trim();
  if (/[?\u2026]|\[[^\]]*\]|\billegible\b|\bunreadable\b/i.test(v)) say("check", "It holds a mark for a character that couldn't be read.");
  if (key === "sheet.previousPlan.date") {
    const iso = isoDateOf(v);
    if (!iso) say("unclear", "It isn't a whole date Farbaek can read.");
    else {
      const year = Number(iso.slice(0, 4));
      if (iso > now.toISOString().slice(0, 10)) say("check", "The date is in the future.");
      else if (year < 1800) say("check", "The year is before 1800.");
      // The year as printed should be among the words kept from the page, in full or as its last two figures.
      else if (read.words.trim() && !digitRuns(read.words).some((d) => d === String(year) || (d.length === 2 && d === String(year).slice(2)))) say("check", "Its year isn't among the words kept from the page.");
    }
  }
  if (key === "sheet.statedExtent") {
    if (!readStatedExtent(v)) say("check", "It isn't written in units Farbaek can read, so it can't be compared with the land.");
    const parts = extentParts(v);
    if (parts && parts.diffM2 > parts.allowedM2) say("check", "Its two ways of writing the extent don't agree with each other: one of them may be misread.");
  }
  if (key === "sheet.previousPlan.number" || key === "sheet.statedExtent" || key === "sheet.parentLots") {
    if (key === "sheet.previousPlan.number" && digitRuns(v).length === 0) say("check", "A plan number usually holds a figure, and this has none.");
    // Each figure whole, as printed: "293" isn't among the words of "Plan No. 2933".
    const bare = (d: string) => d.replace(/^0+(?=\d)/, "");
    const kept = new Set(digitRuns(read.words).map(bare));
    if (read.words.trim() && digitRuns(v).some((d) => !kept.has(bare(d)))) say("check", "A figure in it isn't among the words kept from the page.");
  }
  if (key === "sheet.district" && v && !provinceFor(districtOf(v))) say("check", "It isn't spelled as one of the twenty-five districts: check the spelling.");
  if (key === "sheet.province" && v && !PROVINCE_DISTRICTS[provinceOf(v)]) say("check", "It isn't spelled as one of the nine provinces: check the spelling.");
  if (why.length === 0) why.push("The reader saw every character plainly, and nothing checked speaks against it.");
  return { level, why };
}

/** Every traced detail of a plan, by its key, with the checks that need two details at once (a district under another province). */
export function detailsTrust(doc: SurveyDocument, now: Date = new Date()): Map<string, Trust> {
  const out = new Map<string, Trust>();
  for (const [key, read] of Object.entries(doc.detailsRead?.trace ?? {})) {
    const raw = key.startsWith("sheet.") ? getPath(doc, key) : itemWords(doc, key);
    const t = detailTrust(key, typeof raw === "string" ? raw : raw === true ? "yes" : "", read, now);
    if (t) out.set(key, t);
  }
  const district = districtOf(doc.sheet.district);
  const province = provinceOf(doc.sheet.province);
  const belongs = provinceFor(district);
  if (district && province && belongs && PROVINCE_DISTRICTS[province] && belongs !== province) {
    for (const key of ["sheet.district", "sheet.province"]) {
      const t = out.get(key);
      if (t) out.set(key, { level: lower(t.level, "check"), why: [...t.why.filter((w) => !w.startsWith("The reader saw every character plainly")), `${doc.sheet.district.trim()} isn't a district of the ${doc.sheet.province.trim().replace(/\s*province$/i, "")} Province: one of the two may be misread.`] });
    }
  }
  return out;
}

/** Whether a lot's sides were set against a second read one by one: two reads, both found the lot, and both count the same sides. */
export const sidesCompared = (twoReads: boolean, lot: Pick<FigureLot, "once" | "otherLegs">): boolean => twoReads && !lot.once && lot.otherLegs === undefined;

/** One side of a lot: its two figures, whether a second read was set against it (`compared`), and the lot it has to close with. */
export function legTrust(leg: FigureLeg, check: LotCheck, compared: boolean): Trust {
  // The surveyor's own tick or typing settles the side: it is theirs now, whatever was read.
  if (leg.checked) return { level: "sure", why: ["You checked this side against the paper."] };
  let level: TrustLevel = "sure";
  const why: string[] = [];
  const say = (to: TrustLevel, reason: string) => {
    level = lower(level, to);
    why.push(reason);
  };
  if (leg.bearing && !readBearing(leg.bearing)) say("unclear", `The bearing "${leg.bearing}" isn't one Farbaek can read for certain.`);
  if (!leg.bearing) say("check", "No bearing is printed for this side, so the lot's shape can't be worked out from it.");
  if (!leg.distance) say("check", "No distance was read for this side.");
  else if (!readDistance(leg.distance)) say("unclear", `The distance "${leg.distance}" isn't one Farbaek can read for certain.`);
  if (leg.clear === "unclear") say("unclear", "The reader couldn't be sure of every figure.");
  else if (leg.clear === "partly") say("check", "A figure was faint, smudged or could be another.");
  if (leg.other?.bearing !== undefined) say("check", `The two reads differ on the bearing: ${leg.bearing || "none"} and ${leg.other.bearing || "none"}.`);
  if (leg.other?.distance !== undefined) say("check", `The two reads differ on the distance: ${leg.distance || "none"} and ${leg.other.distance || "none"}.`);
  if (leg.other?.from !== undefined || leg.other?.to !== undefined) say("check", `The two reads name this side's corners differently: ${leg.from || "none"} to ${leg.to || "none"}, and ${(leg.other.from ?? leg.from) || "none"} to ${(leg.other.to ?? leg.to) || "none"}.`);
  if (!compared) say("check", "It wasn't set against a second read side by side, so there is nothing to prove it by.");
  else if (check.sides > 0 && why.length === 0 && check.closes === null) say("check", "The lot can't be closed yet, so its figures aren't proved by each other.");
  if (check.crosses) say("check", "The lot's sides cross each other or enclose nothing as the figures stand.");
  else if (check.closes === "beyond_rounding") say("check", "The lot misses closing by more than the rounding of its figures explains.");
  if (why.length === 0) why.push("Both reads give the same figures, and the lot closes within the rounding of its printed figures.");
  return { level, why };
}

/** A whole lot: its sides together, how its figures close, and its area beside the extent the plan prints. */
export function lotTrust(lot: FigureLot, check: LotCheck, twoReads: boolean): Trust {
  let level: TrustLevel = "sure";
  const why: string[] = [];
  const say = (to: TrustLevel, reason: string) => {
    level = lower(level, to);
    why.push(reason);
  };
  const sides = lot.legs.map((g) => legTrust(g, check, sidesCompared(twoReads, lot)));
  const hard = sides.filter((s) => s.level === "unclear").length;
  if (hard > 0) say("unclear", `${hard} ${hard === 1 ? "side is" : "sides are"} hard to read.`);
  const faint = lot.legs.filter((g) => !g.checked && g.clear === "partly").length;
  if (faint > 0) say("check", `${faint} ${faint === 1 ? "side has" : "sides have"} a figure that was faint, smudged or could be another.`);
  if (check.differing > 0) say("check", `The two reads differ on ${check.differing} ${check.differing === 1 ? "figure" : "figures"}.`);
  if (lot.once) say("check", "Only one of the two reads found this lot.");
  if (lot.otherLegs !== undefined) say("check", `One read counts ${lot.legs.length} sides and the other ${lot.otherLegs}.`);
  if (!twoReads) say("check", "Only one read was made, so there is nothing to set its figures against.");
  if (!check.corners.ok) say("check", check.corners.why);
  if (check.needsUnit) say("check", "The unit of its distances isn't known: choose it from the paper.");
  if (check.unread > 0) say("check", `${check.unread} ${check.unread === 1 ? "side has" : "sides have"} no bearing or distance Farbaek can read for certain, so its closure can't be worked out.`);
  if (check.crosses) say("check", CROSSES_WHY);
  if (check.closes === "beyond_rounding") say("check", "Its figures miss closing by more than their rounding explains: a figure is misread, or the old plan's own figures don't close.");
  if (check.areaDiffPct !== null && check.areaDiffPct > EXTENT_AGREES_PCT) say("check", "The area its figures enclose isn't the extent the plan prints for it.");
  if (lot.extent && !check.stated) say("check", "Its printed extent isn't in units Farbaek can read, so the area can't be set against it.");
  // Nothing is said about closing where it couldn't be worked out.
  if (why.length === 0 && check.closes === null) say("check", check.sides === 0 ? "No sides were read for it, so there is nothing to work its closure out from." : "Its closure can't be worked out yet.");
  if (why.length === 0) {
    why.push(check.closes === "exactly" ? "Both reads agree on every figure, and the figures close exactly." : "Both reads agree on every figure, and the figures close within their own rounding.");
    if (check.areaDiffPct !== null) why.push(`The area they enclose is within ${EXTENT_AGREES_PCT}% of the extent the plan prints.`);
  }
  return { level, why };
}

export interface TrustCounts {
  sure: number;
  check: number;
  unclear: number;
}

export function trustCounts(list: Iterable<Trust>): TrustCounts {
  const c: TrustCounts = { sure: 0, check: 0, unclear: 0 };
  for (const t of list) c[t.level] += 1;
  return c;
}

/** "11 read clearly, 2 to check, 1 hard to read": counts of real items, said only for the levels that have any. */
export function trustParts(c: TrustCounts): string {
  return [c.sure > 0 ? `${c.sure} read clearly` : "", c.check > 0 ? `${c.check} to check` : "", c.unclear > 0 ? `${c.unclear} hard to read` : ""].filter(Boolean).join(", ");
}

/** "14 details read: 11 read clearly, 2 to check, 1 hard to read." */
export function trustSentence(c: TrustCounts, one: string, many: string): string {
  const total = c.sure + c.check + c.unclear;
  if (total === 0) return "";
  return `${total} ${total === 1 ? one : many} read: ${trustParts(c)}.`;
}

/** "3 details wait for you: 1 read clearly, 1 to check, 1 hard to read." For what is still to confirm. */
export function waitingSentence(c: TrustCounts): string {
  const total = c.sure + c.check + c.unclear;
  if (total === 0) return "";
  return `${total} ${total === 1 ? "detail waits" : "details wait"} for you: ${trustParts(c)}.`;
}
