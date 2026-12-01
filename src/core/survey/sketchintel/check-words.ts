/**
 * Words settled by the check's reading the right way up (stage 349, ADR 0351). A code is written along its line, often on its side or
 * upside down, and "MW" reads the same either way up where an upside-down "WF" looks like it: on the owner's father's plan 2936 every read
 * of one run gave the west side MW, with a doubt, where the print has WF. The independent check now gets each writing along a line turned
 * along it, both ways up, and says which one stands the right way up and what it says there; those readings are kept as `uprights` on its
 * verdict, one for each place the line is written.
 *
 * A line takes the check's word only when every one of these holds:
 * - the check read every writing along it the right way up, each as the same one of the plan's line codes, and it isn't the plan's code
 *   (a side written at two places can carry two words: plan 2936's south side has WF along its middle and MW near its end);
 * - the line was drawn from the sketch, waits for the surveyor, and is a wall, fence or drain;
 * - the reads weren't sure of its word (`wordUnsure`): none of its own writings was read clearly as it;
 * - a second check, where one ran, read no other code along it the right way up;
 * - and the plan keeps the same lots, with the same corners: a word never moves a lot.
 * Then Farbaek's record says so, the line is drawn with the check's word, said on its card, and it waits for the surveyor as before.
 * Anything else stays a doubt, asked as before. Nothing is measured and no line moves.
 */
import { writtenWords } from "./verify";
import { lookupCode } from "../codes";
import { applySketch, sketchItemId } from "./apply";
import { interpretDocument } from "./findings";
import type { LineProposal, SketchInterpretation } from "./interpret";
import type { SketchCheck } from "./check-record";
import type { SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";

export type CheckedWord = NonNullable<NonNullable<SurveyDocument["sketch"]>["checkedWords"]>[number];

/** The layers a word along a line says what it is on: the check reads codes along walls, fences and drains (stage 339). */
const WORD_LAYERS: readonly string[] = ["WALLS", "FENCES", "DRAINS"];

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The verdict on a line as it's drawn now: the same numbers in the same order either way, a closed one without its repeated start. */
function verdictOn(check: SketchCheck | undefined, p: LineProposal): SketchCheck["items"][number] | null {
  const now = p.points.map((x) => x.pointId);
  const v = check?.items.find((x) => x.key === `feature:${p.id}`);
  return v && (same(v.points, now) || same(v.points, [...now].reverse()) || (p.closed && same(v.points, now.slice(0, -1)))) ? v : null;
}

/** The plan's codes of lines in a writing (never a building's: review of stage 349), as the list writes them, each once. */
function codesIn(doc: SurveyDocument, written: string): string[] {
  return [...new Set(writtenWords(written).flatMap((w) => { const e = lookupCode(doc.codes, w); return e && e.kind === "line" ? [e.code] : []; }))];
}

/**
 * The one code a check read the right way up at every place along a line, or null: a place it couldn't tell, a writing with no code or two,
 * or two places with different codes, and it's none.
 */
export function uprightCode(doc: SurveyDocument, v: SketchCheck["items"][number] | null): string | null {
  const ups = v?.uprights ?? [];
  if (ups.length === 0 || ups.some((u) => !u)) return null;
  const each = ups.map((u) => codesIn(doc, u));
  if (each.some((c) => c.length !== 1)) return null;
  const code = each[0]![0]!;
  return each.every((c) => c[0]!.toUpperCase() === code.toUpperCase()) ? code : null;
}

/** Whether a check read any code the right way up along a line other than `code`. */
function readOther(doc: SurveyDocument, v: SketchCheck["items"][number] | null, code: string): boolean {
  return (v?.uprights ?? []).some((u) => codesIn(doc, u).some((c) => c.toUpperCase() !== code.toUpperCase()));
}

/** The words to settle by the check, as Farbaek's record keeps them: none without a check, or for a line that doesn't pass every rule. */
export function wordsToSettle(doc: SurveyDocument, interpretation: SketchInterpretation | null, at: Date): CheckedWord[] {
  const check = doc.sketch?.check;
  if (!check || !interpretation) return [];
  const out: CheckedWord[] = [];
  for (const p of interpretation.proposals) {
    if (p.kind !== "line" || !p.wordUnsure || !WORD_LAYERS.includes(p.layer)) continue;
    const mark = doc.provenance[`feature:${p.id}`];
    if (!mark || mark.source !== "ai_photo" || mark.reviewed) continue;
    const word = uprightCode(doc, verdictOn(check, p));
    if (!word || word.toUpperCase() === p.code.toUpperCase()) continue;
    // A second check that read another code along it the right way up: two readings disagree, and it's asked.
    if (readOther(doc, verdictOn(doc.sketch?.crossCheck, p), word)) continue;
    const lines = p.from.filter((id) => /^l\d{1,3}$/.test(id)).slice(0, 20);
    if (lines.length === 0) continue;
    out.push({ lines, word, was: (p.readAs ?? p.code).slice(0, 32), at: at.toISOString() });
  }
  return out.slice(0, 40);
}

/**
 * What an interpretation draws, so two can be compared whatever order they come in: each lot by its corners, and every other item by its
 * id (review of stage 349: a word must change no line, house or road either, only the word on a line).
 */
function lotsOf(i: SketchInterpretation | null): string[] {
  return (i?.proposals ?? []).flatMap((p) => (p.kind === "lot" ? [`lot ${p.corners.map((c) => c.id).sort().join("|")}`] : p.kind === "symbol" ? [] : [`${p.kind} ${sketchItemId(p)}`])).sort();
}

export interface CheckedWords {
  document: SurveyDocument;
  words: CheckedWord[];
}

/**
 * The plan with the words the check settles: Farbaek's record of them on the sketch, and each line still waiting for the surveyor drawn
 * with its word (code and layer), as a read with that word would. Unchanged when there's nothing to settle, or when settling would change
 * a lot.
 */
export function withCheckedWords(doc: SurveyDocument, points: readonly SurveyPoint[], at: Date): CheckedWords {
  const unchanged: CheckedWords = { document: doc, words: [] };
  const sketch = doc.sketch;
  if (!sketch?.check) return unchanged;
  const before = interpretDocument(doc, points);
  const words = wordsToSettle(doc, before, at);
  if (words.length === 0) return unchanged;
  const candidate: SurveyDocument = { ...doc, sketch: { ...sketch, checkedWords: words } };
  const after = interpretDocument(candidate, points);
  if (!after || lotsOf(before).join(";") !== lotsOf(after).join(";")) return unchanged;
  // Only lines already on the plan whose word was settled: applying takes a waiting line's new word, matched by its points, and never
  // draws a line anew.
  const settled = new Set(words.flatMap((w) => w.lines));
  const onPlan = new Set(doc.features.map((f) => f.id));
  const theirs = after.proposals.filter((p) => p.kind === "line" && onPlan.has(sketchItemId(p)) && p.from.some((id) => settled.has(id)));
  if (theirs.length === 0) return unchanged;
  const applied = applySketch(candidate, { ...after, proposals: theirs }, { context: after, points });
  // Kept only where a line now carries the word: a decision nothing drew is no decision, and isn't recorded.
  const carries = (w: CheckedWord) => theirs.some((p) => p.kind === "line" && p.from.some((id) => w.lines.includes(id)) && applied.document.features.some((f) => f.id === sketchItemId(p) && f.code === w.word));
  const drawn = words.filter(carries);
  if (drawn.length === 0) return unchanged;
  const document: SurveyDocument = { ...applied.document, sketch: { ...applied.document.sketch!, checkedWords: drawn } };
  // With only those kept, the lots must still be the same.
  if (drawn.length < words.length && lotsOf(interpretDocument(document, points)).join(";") !== lotsOf(before).join(";")) return unchanged;
  return { document, words: drawn };
}
