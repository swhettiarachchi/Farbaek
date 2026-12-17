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
import { HECTARE_M2, PERCH_M2 } from "../units";
import { EXTENT_AGREES_PCT, readBearing, readDistance, type FigureLeg, type FigureLot, type LotCheck } from "./figures";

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
  // Half of the last place each part is printed to: hectares by their decimals, perches by theirs.
  const half = (part: string, as: string): number => {
    const last = (part.match(/\d+(?:\.\d+)?/g) ?? []).pop() ?? "";
    const decimals = last.includes(".") ? last.length - last.indexOf(".") - 1 : 0;
    return 0.5 * 10 ** -decimals * (as === "ha" ? HECTARE_M2 : as === "arp" || as === "perch" ? PERCH_M2 : 1);
  };
  return { diffM2: Math.abs(read[0].m2 - read[1].m2), allowedM2: half(parts[0]!, read[0].as) + half(parts[1]!, read[1].as) };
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
    const kept = digitRuns(read.words).join(" ");
    if (read.words.trim() && digitRuns(v).some((d) => !kept.includes(d))) say("check", "A figure in it isn't among the words kept from the page.");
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

/** One side of a lot: its two figures, the two reads, and the lot it has to close with. */
export function legTrust(leg: FigureLeg, check: LotCheck, twoReads: boolean): Trust {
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
  if (!twoReads) say("check", "Only one read was made, so there is nothing to set it against.");
  else if (check.sides > 0 && why.length === 0 && check.closes === null) say("check", "The lot can't be closed yet, so its figures aren't proved by each other.");
  if (check.closes === "beyond_rounding") say("check", "The lot misses closing by more than the rounding of its figures explains.");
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
  const sides = lot.legs.map((g) => legTrust(g, check, twoReads));
  const hard = sides.filter((s) => s.level === "unclear").length;
  if (hard > 0) say("unclear", `${hard} ${hard === 1 ? "side is" : "sides are"} hard to read.`);
  if (check.differing > 0) say("check", `The two reads differ on ${check.differing} ${check.differing === 1 ? "figure" : "figures"}.`);
  if (lot.once) say("check", "Only one of the two reads found this lot.");
  if (lot.otherLegs !== undefined) say("check", `One read counts ${lot.legs.length} sides and the other ${lot.otherLegs}.`);
  if (!twoReads) say("check", "Only one read was made, so there is nothing to set its figures against.");
  if (!check.corners.ok) say("check", check.corners.why);
  if (check.needsUnit) say("check", "The old plan doesn't say what its distances are in: choose the unit.");
  if (check.closes === "beyond_rounding") say("check", "Its figures miss closing by more than their rounding explains: a figure is misread, or the old plan's own figures don't close.");
  if (check.areaDiffPct !== null && check.areaDiffPct > EXTENT_AGREES_PCT) say("check", "The area its figures enclose isn't the extent the plan prints for it.");
  if (lot.extent && !check.stated) say("check", "Its printed extent isn't in units Farbaek can read, so the area can't be set against it.");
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

/** "14 details read: 11 read clearly, 2 to check, 1 hard to read." Counts of real items, said only for the levels that have any. */
export function trustSentence(c: TrustCounts, one: string, many: string): string {
  const total = c.sure + c.check + c.unclear;
  if (total === 0) return "";
  const parts = [c.sure > 0 ? `${c.sure} read clearly` : "", c.check > 0 ? `${c.check} to check` : "", c.unclear > 0 ? `${c.unclear} hard to read` : ""].filter(Boolean);
  return `${total} ${total === 1 ? one : many} read: ${parts.join(", ")}.`;
}
