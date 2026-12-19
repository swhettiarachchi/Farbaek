/**
 * A general question, answered in the AI's own words (stage 366): what a bearing is, how a road is added, what the assistant can do.
 * Everything else the assistant says of the plan is worked out by code, so an explanation is kept apart from it: it is shown with who
 * wrote it, and each of its sentences is checked here. One that carries a figure, names something of this plan or says that something
 * was done is left out, since none of those can come from the AI. Nor can what a short form on this plan stands for: the plan's own list
 * says that (the answer "code"). The rest of the sentences stand.
 */
import { fold, hasPhrase } from "../ai-draft";
import { codeOf } from "../codes";
import { lotName, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { hasFigure } from "./figures";

/** The longest explanation shown, in characters, to the end of a sentence. Two questions asked at once may each have one. */
export const EXPLAIN_MAX = 600;
export const EXPLAINED_BY = "A general explanation by the AI, not read from your plan.";

/** Words that are figures elsewhere and ordinary here: the names of paper, a half clitch, "one side", "the two points". */
const ORDINARY = /\bA[0-4]\b|\bhalf(?=[\s-]+clitch)|\b(?:one|two)\b/giu;
const SAYS_DONE = /^(?:done\b|i(?:['’]ve|\s+have)\s+(?!to\b|no\b)|i\s+(?:just\s+)?(?:changed|added|moved|set|put|removed|deleted|fixed|updated|corrected|saved|approved)\b|your plan (?:has been|is now)\b)/iu;

/** The plan's own names, as one would be written in a sentence. Short ones are left out: they are ordinary words too. */
function namesOf(doc: SurveyDocument): string[] {
  const s = doc.sheet;
  return [s.landName, s.alias, s.nowKnownAs, s.village, s.parentLots, s.previousPlan.by, s.previousPlan.number, s.planNumber, ...Object.values(s.boundaries), ...doc.adjoining.map((a) => a.text), ...doc.roads.map((r) => r.name)]
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter((v) => fold(v).length >= 7 || (fold(v).length >= 5 && v.includes(" ")));
}

/** The end of a sentence: not the full stop of an initial ("S. Example") or a short form, which would cut a name in two and hide it. */
const SENTENCES = /(?<=[.!?])(?<!\b\p{Lu}\.)(?<!\b(?:No|Mr|Mrs|Ms|Dr|Rev|e\.g|i\.e)\.)\s+|\n+/u;

/** The explanation as it may be shown, or "" when nothing of it may. */
export function explained(text: string, doc: SurveyDocument, points: readonly SurveyPoint[] = []): string {
  const names = namesOf(doc);
  const codes = new Set([...doc.codes.map((c) => c.code), ...points.map((p) => codeOf(p.code))].filter((c) => /^\p{L}{2,}$/u.test(c)));
  // One written in capitals ("WF") can't be an ordinary word, so a sentence with it goes. One like "Well" or "Tr" only where it is explained.
  const defines = (s: string) =>
    [...s.matchAll(/(?<![\p{L}\p{N}])(\p{L}{2,})(["'”’]?\s*(?:(?:is|are|means?|stands?\s+for)(?![\p{L}\p{N}])|[=:(]))?/gu)].some((m) => codes.has(m[1]!) && (m[2] !== undefined || /\p{Lu}.*\p{Lu}/u.test(m[1]!)));
  const lots = doc.lots.map((l) => lotName(l).trim()).filter(Boolean).map((l) => new RegExp(`\\b[Ll]ot ${l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u"));
  const kept: string[] = [];
  let length = 0;
  for (const sentence of text.trim().split(SENTENCES)) {
    const said = sentence.trim();
    if (!said || hasFigure(said.replace(ORDINARY, " ")) || SAYS_DONE.test(said) || defines(said)) continue;
    if (names.some((n) => hasPhrase(said, n)) || lots.some((l) => l.test(said))) continue;
    if (length + said.length > EXPLAIN_MAX) break;
    kept.push(said);
    length += said.length + 1;
  }
  return kept.join(" ");
}
