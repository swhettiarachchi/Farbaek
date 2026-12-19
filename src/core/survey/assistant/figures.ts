/** Whether words a model wrote carry a figure (ADR 0210). Moved from check.ts in stage 366, as an explanation is held to it too. */
import { saysNumber } from "./spoken";

/** Number words the digit readers don't read: fractions, ordinals and Sinhala numbers, as whole words. */
const FIGURE_WORDS = new Set([
  // "first", "second", "once" and the Sinhala "එක" or "එකක්" ("the", "a") are left out: they're ordinary words in a question or a reply.
  "half", "halves", "quarter", "quarters", "third", "thirds", "dozen", "dozens", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
  "බින්දුව", "එකයි", "දෙක", "දෙකයි", "දෙකක්", "තුන", "තුනයි", "තුනක්", "හතර", "හතරයි", "හතරක්", "පහ", "පහයි", "පහක්", "හය", "හයයි", "හයක්", "හත", "හතයි", "හතක්", "අට", "අටයි", "අටක්", "නවය", "නමය", "නවයයි", "දහය", "දහයයි", "දහයක්", "විස්ස", "තිහ", "හතළිහ", "පනහ", "සියය", "සියයක්", "දහස", "දහසක්", "ලක්ෂය", "දශම", "භාගය", "බාගය", "පළමු", "දෙවන", "තුන්වන",
]);

/** Whether model text carries a figure: a digit in any script, a number word, a fraction or ordinal, or a Sinhala number word. */
export function hasFigure(text: string): boolean {
  if (/\p{N}/u.test(text) || saysNumber(text)) return true;
  return text
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{M}]+/u)
    .some((w) => FIGURE_WORDS.has(w));
}
