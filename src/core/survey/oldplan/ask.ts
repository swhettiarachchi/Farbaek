/**
 * What a surveyor asks of an old plan in their own words (stage 366, ADR 0374): bring it over, compare the two, put on what was
 * confirmed, or look it all over again, and which part of it they mean. Read by tested rules with no model, so it works with the AI off
 * and never turns a sentence into a value: the words choose what is done and what is shown first, and nothing else.
 *
 * A request that says not to do something is never done the other way round: "everything except the dates" leaves the dates out, and any
 * other "not" or "don't" opens the list with nothing ticked by it and nothing put on.
 *
 * With a scan attached every sentence is about that scan, and all of it is read whatever was asked, so nothing on it goes unsaid.
 * Without one, only a sentence that is plainly about the old plan is taken; a figure, a name or a word this doesn't know leaves the
 * whole of it to the assistant, as before.
 */
import { lettersApart } from "../assistant/questions";
import { MERGE_GROUPS, type MergeGroup } from "./merge";

export type OldPlanDo = "bring" | "compare" | "apply" | "check";
export interface OldPlanAsk {
  do: OldPlanDo;
  /** The parts asked about, or null for all of it. */
  groups: MergeGroup[] | null;
  /** A question about the old plan itself ("did you read the old plan?"): one with none read yet is told so. */
  asked?: true;
  /** They said not to do something this can't tell the bounds of, so the list is shown and nothing is put on. */
  refused?: true;
}

/** Said with the list when the request was one not to do something. */
export const REFUSED_SAID = "Nothing was put on your plan. Tick what you want on it and leave the rest unticked, then press the button.";

const list = (s: string) => s.split(" ");
const PARTS: { words: string[]; groups: MergeGroup[] }[] = [
  { words: list("title titles heading headings village district province pattu korale"), groups: ["title"] },
  { words: list("date dates"), groups: ["dates"] },
  { words: list("point points corner corners monument monuments coordinate coordinates"), groups: ["points"] },
  { words: list("abbreviation abbreviations short forms symbol symbols legend reference references code codes notation notations"), groups: ["codes"] },
  { words: list("description descriptions"), groups: ["notes", "bounded", "drawing", "codes"] },
  { words: list("note notes remark remarks annotation annotations"), groups: ["notes"] },
  { words: list("measurement measurements distance distances bearing bearings dimension dimensions area areas extent extents figures length lengths geometry"), groups: ["measures"] },
  { words: list("boundary boundaries bounded neighbour neighbours neighbor neighbors adjoining side sides"), groups: ["bounded", "drawing", "measures"] },
  { words: list("label labels road roads"), groups: ["drawing"] },
];
const BRING = list("import transfer add put bring copy carry include incorporate insert fill merge integrate update correct place use take extract move apply read scan");
const COMPARE = list("compare check verify match matches matching same different difference differences differ review included include transferred");
const OLD = list("old older previous earlier original uploaded former attached scanned imported");
const PAPER = list("plan plans deed deeds scan scans photo photos document documents drawing pdf paper sheet survey image picture");
const FILLER = list(
  "a an the is are was were be been do does did have has had can could will would should i we you it its my our your mine me us this that these those there here of for to from in into on onto at and or with about by now please just all any every each whole everything anything entire full complete completely accurately accurate carefully correctly exactly properly relevant necessary important available anything information info details detail data contents content words writing which what whether where how not yet missing left out still also so then current existing new generated farbaek made already show tell see find look want need number numbers name names land against between both two using only rest others other no confirmed confirm approved again before printing print after final everything's i've have got get using ones one added brought carried copied taken done",
);
const REFUSE = list("dont don't never nothing stop cancel without except excluding but leave skip ignore");
const KNOWN = new Set([...PARTS.flatMap((p) => p.words), ...BRING, ...COMPARE, ...OLD, ...PAPER, ...FILLER, ...REFUSE]);
const LONG = [...KNOWN].filter((w) => w.length >= 5);

/** The known word a typed one stands for, with a letter or two wrong in a long one, or null. */
function known(word: string): string | null {
  if (KNOWN.has(word)) return word;
  if (word.length < 6) return null;
  let best: string | null = null;
  let at = 3;
  for (const k of LONG) {
    // People get a long word's middle wrong, seldom its first letter: "previes" is previous, not review.
    if (k[0] !== word[0]) continue;
    const d = lettersApart(word, k, at - 1);
    if (d < at) [best, at] = [k, d];
  }
  return best;
}

const wordsOf = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .split(/[^\p{L}\p{N}']+/u)
    .map((w) => w.replace(/'(?:s|re|ve|ll|d|m)?$/, "").replace(/'/g, ""))
    .filter(Boolean);

/** The parts of an old plan a sentence names, or null when it names none, or all of it. */
export function partsNamed(words: readonly string[]): MergeGroup[] | null {
  const has = new Set(words);
  // "All the information from the old survey plan": a word that only describes the paper names no part of it.
  const groups = PARTS.filter((p) => p.words.some((w) => has.has(w))).flatMap((p) => p.groups);
  return groups.length > 0 ? [...new Set(groups)] : null;
}

/** What "not" is followed by when it says how things are ("has not been transferred"), not what to do. */
const STATUS = new Set(list("been yet transferred included imported there on in copied carried brought added taken read same matching shown here missing"));
const LEAVING = new Set(list("except excluding without but"));

/**
 * What a sentence says not to do: the parts it leaves out ("everything except the dates", "without the notes", "leave out the labels"),
 * or that it refuses something in a way this can't tell the bounds of ("don't import the old plan", "do not add the dates").
 */
function leftOut(typed: readonly string[]): { out: MergeGroup[]; refused: boolean } {
  const out: MergeGroup[] = [];
  const words = [...typed];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    const leaves = LEAVING.has(w) || ((w === "skip" || w === "ignore") && i > 0) || (w === "leave" && words.slice(i + 1).includes("out")) || (w === "not" && i > 0 && words[i - 1] === "but");
    if (!leaves) continue;
    // Every part named from here on is left out, and nothing more is asked for after it.
    const groups = partsNamed(words.slice(i + 1));
    if (!groups) continue;
    out.push(...groups);
    words.length = i;
  }
  const refused = words.some((w, i) => w === "dont" || w === "never" || w === "nothing" || w === "stop" || w === "cancel" || w === "leave" || w === "skip" || w === "ignore" || (w === "no" && i === 0) || (w === "not" && !STATUS.has(words[i + 1] ?? "")) || (LEAVING.has(w) && w !== "but"));
  return { out: [...new Set(out)], refused };
}

export interface AskWhere {
  /** A scan is attached to this message. */
  attached: boolean;
  /** An old plan has been read into this plan, or its list is open beside it. */
  read: boolean;
  /** Its list is open, waiting to be put on. */
  open: boolean;
}

export function oldPlanAsk(original: string, where: AskWhere): OldPlanAsk | null {
  const ask = whatIsAsked(original, where);
  if (!ask || (ask.do !== "bring" && ask.do !== "apply")) return ask;
  const loose = wordsOf(original).map((w) => known(w) ?? w);
  const { out, refused } = leftOut(loose);
  if (refused) return { do: "compare", groups: ask.groups, refused: true };
  if (out.length === 0) return ask;
  // The parts asked for are those named before what is left out, or all of them.
  const at = loose.findIndex((w) => LEAVING.has(w) || w === "leave" || w === "skip" || w === "ignore");
  const wanted = partsNamed(loose.slice(0, at)) ?? [...MERGE_GROUPS];
  return { do: ask.do, groups: wanted.filter((g) => !out.includes(g)) };
}

function whatIsAsked(original: string, where: AskWhere): OldPlanAsk | null {
  const typed = wordsOf(original);
  const loose = typed.map((w) => known(w) ?? w);
  const has = (group: readonly string[]) => loose.some((w) => group.includes(w));
  if (where.attached) {
    const groups = partsNamed(loose);
    const compare = !has(list("import transfer add put bring copy carry incorporate insert fill merge integrate update extract")) && has(list("compare check verify match matches matching same different difference differences differ review"));
    return { do: compare ? "compare" : "bring", groups };
  }
  // A figure is a value, and a long story isn't a request about the whole of a paper: both stay with the assistant.
  if (typed.length < 2 || typed.length > 30 || /\d/.test(original)) return null;
  if (typed.some((w) => known(w) === null)) return null;
  const names = has(OLD) && has(PAPER);
  const both = loose.includes("both") && has(list("plan plans drawings drawing"));
  const again = loose.includes("again") || loose.includes("final") || loose.includes("everything");
  // "Check everything again before printing": the last look, with or without an old plan.
  if (has(list("check verify review")) && again && partsNamed(loose) === null && !names && !both) return { do: "check", groups: null };
  if ((where.open || where.read) && has(list("confirmed approved")) && has(list("update apply use put add"))) return { do: "apply", groups: partsNamed(loose) };
  const oldSaid = names || both || has(list("original uploaded imported old"));
  if (!oldSaid && !where.read) return null;
  const groups = partsNamed(loose);
  // "Show me which information has not been transferred": the last look begins with what is missing.
  if (groups === null && has(list("transferred included imported missing")) && has(list("not missing which what show")) && !has(list("import transfer add put bring copy incorporate merge integrate"))) return { do: "check", groups: null };
  // Without the old plan being named, only a part of it is taken as about it: "add the missing dates", never "add a label".
  if (!oldSaid && (groups === null || !has(list("missing transferred included transfer import")))) return null;
  if (has(list("compare check verify match matches matching same different difference differences differ review whether included transferred")) && !has(list("import transfer incorporate merge integrate"))) return { do: "compare", groups };
  // "Did you upload the old plan's details?", "Is everything from the old plan here?": a question, answered before anything is offered.
  if (groups === null && names && /^(?:did|have|has|had|is|are|was|were|do (?:you|we|i) have)$/.test(typed[0] === "do" ? typed.slice(0, 3).join(" ") : typed[0]!)) return { do: "check", groups: null, asked: true };
  if (has(BRING)) return { do: "bring", groups };
  return null;
}
