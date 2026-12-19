/**
 * Questions about the whole plan, read however they were typed (stage 364, ADR 0372).
 *
 * The rules in reader.ts know a question by its sentence, so "did you upload previes plan details" fell through to the model, and to
 * nothing at all while the model was off. This reads the same few questions by their words instead: which words are there, not their
 * order, with a letter or two wrong.
 *
 * It only ever picks an answer, never a change, and it stays out of the way of one: every word has to be one this list knows. A
 * figure, a name, a field of the title block or any other word it doesn't know sends the whole thing to the model as before.
 */
import type { ANSWER_TOPICS } from "./ops";

export type LooseTopic = Extract<(typeof ANSWER_TOPICS)[number], "old_plan" | "points" | "print" | "total_area" | "checks" | "missing" | "changes">;

const list = (s: string) => s.split(" ");
/** Words that carry no meaning of their own here. */
const FILLER = new Set(list("a an the is are was were am be been being do does did done have has had can could will would should may i you we it its my our your me us this that these those there here of for to from in into on onto at and or with about by now please just still yet also already so then what which where when how why if whether any some all every each whole everything anything something nothing not no yes ok okay hi hello hey sir dear farbaek tell show see look know want need needs like give get got check find explain"));

/** Words that ask for a change, or name one part of the plan: never a question about the whole of it, and never a slip of another word. */
const NEVER = new Set(list("remove delete hide change replace rename clear divide split lock unlock swap edit owner owners name names number numbers date dates surveyor surveyors scale lot lots road roads bearing bearings label labels note notes"));
/** Words run together with "not". */
const NOT = /^(?:(do|does|did|is|are|was|were|has|have|had|should|would|could)n't|(can)'t)$/;

interface Rule {
  topic: LooseTopic;
  /** One word of each group must be there. */
  needs: string[][];
  /** Words that may be there besides. */
  may: string[];
}

const OLD = list("old older previous earlier original uploaded former past");
const PAPER = list("plan plans deed deeds survey drawing scan scans photo photos document documents sheet paper");
const SHEET = list("plan plans survey drawing sheet new");
const MOVED = list(
  "upload uploaded uploading add added adding put include included including transfer transferred transferring copy copied carry carried bring brought take taken took use used read import imported importing fill filled enter entered insert inserted apply applied place placed keep kept move moved",
);

/** Read in this order: the first whose words are all there. */
const RULES: Rule[] = [
  {
    topic: "old_plan",
    needs: [OLD, PAPER],
    may: [...MOVED, ...SHEET, ...list("details detail information info data writing words missing left out lost forgotten compare compared comparing match matches matching different difference differences same correct correctly right properly complete completed completely fully finished one")],
  },
  // What was changed by hand. "Change" alone asks for a change, so it isn't here: only what has been done.
  { topic: "changes", needs: [list("changes changed edits edited")], may: [...SHEET, ...list("made hand manual manually last latest recent since saved save version after line lines measurements measurement dimensions boundary boundaries point points related update updated updating problem problems error errors mistake mistakes wrong right correct correctly affect affected break broke else")] },
  { topic: "points", needs: [list("point points"), list("right correct correctly wrong incorrect accurate accurately ok okay good bad problem problems error errors mistake mistakes issue issues")], may: [...SHEET, ...list("placed plotted drawn survey surveyed position positions")] },
  { topic: "print", needs: [list("print printing printed printer printable")], may: [...SHEET, ...list("ready correctly right good paper stops stopping stop blocks blocking prevents finished complete")] },
  { topic: "total_area", needs: [list("area extent size perches hectares acres perch acre hectare")], may: [...SHEET, ...list("land total much many big large property calculate calculated measure entire full")] },
  { topic: "checks", needs: [list("problem problems error errors mistake mistakes issue issues warning warnings wrong incorrect")], may: [...SHEET, ...list("stops stop blocking approval approve boundary boundaries measurements measurement dimensions details anywhere")] },
  { topic: "missing", needs: [list("missing remaining left incomplete unfinished finish finished complete completed ready else more")], may: [...SHEET, ...list("details detail information info data approve approval approved add added fill filled next step steps done out")] },
];

/** How far apart two words are: letters added, dropped, changed, or two swapped. Stops counting past `most`. */
export function lettersApart(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2]! + 1);
      row.push(d);
    }
    if (Math.min(...row) > most) return most + 1;
    before = last;
    last = row;
  }
  return last[b.length]!;
}

/** Every word some rule knows, longest first, to put a misspelt one right. */
const KNOWN = [...new Set([...FILLER, ...RULES.flatMap((r) => [...r.needs.flat(), ...r.may])])];
const KNOWN_SET = new Set(KNOWN);

/** The known word a typed one stands for, or null. Words under six letters must be exact: "plans" and "plant" are a letter apart. */
function known(word: string): string | null {
  if (KNOWN_SET.has(word)) return word;
  if (word.length < 6) return null;
  const most = 2;
  let best: string | null = null;
  let at = most + 1;
  for (const k of KNOWN) {
    if (k.length < 5) continue;
    const d = lettersApart(word, k, at - 1);
    if (d < at) [best, at] = [k, d];
  }
  return best;
}

/** Longer than this is an explanation, not a question about the plan. */
const MOST_WORDS = 16;

/** The one thing a question asks of the whole plan, or null when any of it is beyond these words. */
export function looseQuestion(original: string): LooseTopic | null {
  const text = original.normalize("NFKC").replace(/[’‘]/g, "'").trim();
  // Latin letters and ordinary marks only. A figure is a value, and a value is the model's to place.
  if (!text || /[^\p{Script=Latin}\s.,!?'()-]/u.test(text)) return null;
  const typed = text.split(/[\s.,!?()-]+/).filter(Boolean);
  if (typed.length < 2 || typed.length > MOST_WORDS) return null;
  const words: string[] = [];
  for (const [i, w] of typed.entries()) {
    const lower = w.toLowerCase();
    const not = NOT.exec(lower);
    const plain = not?.[1] ?? not?.[2] ?? lower.replace(/'(?:s|re|ve|ll|d|m)?$/, "").replace(/'/g, "");
    if (!plain) continue;
    if (NEVER.has(plain)) return null;
    const k = known(plain);
    if (k) {
      // A capital inside a sentence is a name unless the word is spelt as one of these ("my Plan", "OLD PLAN").
      if (i > 0 && k !== plain && /^\p{Lu}\p{Ll}/u.test(w)) return null;
      words.push(k);
    } else return null;
  }
  const has = new Set(words);
  for (const r of RULES) {
    if (!r.needs.every((g) => g.some((w) => has.has(w)))) continue;
    const allowed = new Set([...FILLER, ...r.needs.flat(), ...r.may]);
    if (words.every((w) => allowed.has(w))) return r.topic;
  }
  return null;
}
