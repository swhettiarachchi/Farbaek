/**
 * Instructions about how words look, read by fixed rules (stage 371, ADR 0380): "make all point numbers smaller", "increase the title size",
 * "rotate the text to follow the boundary line", "apply my father's lettering style". At once, free, and with the AI off.
 *
 * An instruction is read only when every word of it is known here: which words, what change, how much. Anything else goes to the model,
 * whose answer is the same operations, held to the surveyor's words by the same checks (check.ts).
 */
import { faceNamed, wordsNamed, type HowMuch, type LetterWord } from "../lettering/words";
import type { AssistOp } from "./ops";

type Said = (piece: string) => string;
interface How {
  change: LetterWord;
  amount: HowMuch;
  font: string;
}

const SLIGHT = /\b(?:slightly|a little(?: bit)?|a bit|a touch|somewhat|just a little)\b/;
const FAR = /\b(?:much|a lot|far|way|considerably|a great deal)\b/;
/** A figure with its unit, or "twice" and "half"; the figure itself is read from the surveyor's own words, with its decimal point. */
const NUM = "(?:\\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)";
const FIGURE = new RegExp(`(?:^| )(?:(?:to|by|at|of) )?(?:(?:about|around|exactly) )?${NUM}(?:(?: point)? ${NUM}){0,4} ?(?:mm|millimet(?:re|er)s?|cm|centimet(?:re|er)s?|%|percent|per cent|degrees?|°|times)(?= |$)`);
const TWICE = /\b(?:by )?(?:twice|double|half)(?: (?:as|the size|the height|the width))?\b/;

const HOWS: readonly [RegExp, LetterWord][] = [
  [/^(?:bigger|larger|taller|higher|big|large|up)$/, "bigger"],
  [/^(?:smaller|shorter|small|lower|down|less)$/, "smaller"],
  [/^(?:wider|broader|wide)$/, "wider"],
  [/^(?:narrower|less wide|condensed|compressed|more narrow|slimmer|narrow)$/, "narrower"],
  [/^(?:more spaced(?: out)?|spaced out|more spread(?: out)?|spread out|looser)$/, "spread"],
  [/^(?:tighter|closer together|closer|less spaced)$/, "tighten"],
  [/^(?:thicker|heavier|bolder|darker)$/, "thicker"],
  [/^(?:thinner|lighter|finer)$/, "thinner"],
  [/^bold$/, "bold"],
  [/^(?:not bold|unbold|regular)$/, "not_bold"],
  [/^(?:italics?|slanted|slanting|leaning|sloped|sloping|lean)$/, "lean"],
  [/^(?:upright|not italic|not slanted|not leaning|vertical)$/, "upright"],
  [/^(?:all )?(?:capitals?|caps|upper ?case|capital letters|block letters|block capitals)$/, "capitals"],
  [/^(?:title case|each word with a capital)$/, "first_capitals"],
  [/^(?:as typed|lower ?case|normal case|small letters|not capitals)$/, "as_typed"],
  [/^underlined$/, "underline"],
  [/^(?:not underlined|without (?:an |the )?underline)$/, "no_underline"],
  [/^black$/, "black"],
  [/^(?:dark )?gr[ea]y$/, "dark_grey"],
  [/^light gr[ea]y$/, "light_grey"],
  [/^red$/, "red"],
  [/^(?:centred|centered|central|in the (?:middle|cent(?:re|er)))$/, "line_centre"],
  [/^(?:left aligned|aligned (?:to the |on the )?left)$/, "line_left"],
  [/^(?:right aligned|aligned (?:to the |on the )?right)$/, "line_right"],
  [/^(?:level|straight|horizontal|flat)$/, "level"],
  [/^(?:to )?(?:run |go |be )?(?:along|follow(?:ing)?|parallel to|parallel with|match(?:ing)?|in line with|aligned (?:to|with)) (?:the |its |this )?(?:(?:nearest|closest|boundary|side|fence|wall|road|lot) )*(?:line|boundary|side|edge|road|wall|fence|lines|sides)(?: (?:beside|next to|near) (?:it|them))?$/, "along_line"],
];
/** The settings with a name of their own: "the size of the title", "the title's width". Each grows and shrinks. */
const SETTINGS: readonly [RegExp, LetterWord, LetterWord][] = [
  [/(?:(?:text|font|letter|lettering) )?(?:size|height)/, "bigger", "smaller"],
  [/(?:(?:text|letter|lettering) )?width/, "wider", "narrower"],
  [/(?:line|stroke|pen|text|letter)? ?(?:thickness|weight)/, "thicker", "thinner"],
  [/(?:letter|character) spacing/, "spread", "tighten"],
  [/(?:line|row) spacing/, "lines_apart", "lines_together"],
];

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const amountOf = (s: string): HowMuch => (SLIGHT.test(s) ? "slight" : FAR.test(s) ? "far" : "some");
const without = (s: string, ...res: RegExp[]) => tidy(res.reduce((t, re) => t.replace(re, " "), s));

/** What's to change, from the words that say so, or null when any of them isn't known. */
function howSaid(words: string, said: Said): How | null {
  const amount = amountOf(words);
  const figure = FIGURE.exec(words)?.[0] ?? "";
  const bare = without(words, SLIGHT, FAR, FIGURE, TWICE).replace(/^(?:to |in |into |as |be |with )+(?!run|go)/, "").replace(/ (?:in size|in height|in width|size|text|letters)$/, "").trim();
  if (figure && /(?:mm|met(?:re|er)s?)$/.test(figure) && /^(?:high|tall|in height|height|)$/.test(bare) && !/^ ?by /.test(figure)) return { change: "height", amount, font: "" };
  for (const s of [bare, tidy(words)]) for (const [re, change] of HOWS) if (re.test(s)) return { change, amount, font: "" };
  const face = bare && !figure ? faceNamed(bare, undefined) : null;
  return face && face.id !== "mono" ? { change: "font", amount, font: said(bare) } : null;
}

/** Which words a phrase names, as an operation's target. */
function targetOf(phrase: string): string | null {
  const w = wordsNamed(phrase);
  return w === null ? null : w.kind === "roles" ? w.id : w.kind === "picked" ? "selection" : w.kind;
}
/** The same, where the plan itself may be meant: "apply it to my current plan". */
const targetOrPlan = (phrase: string): string | null => (/^(?:(?:the|this|my|our) )?(?:(?:current|whole|entire|new) )*(?:plan|sheet|drawing)$/.test(phrase) ? "all" : targetOf(phrase));

/** A setting named with the words it's of: "size of the title", "title size", "title". */
function settingOf(phrase: string): { what: string; up: LetterWord; down: LetterWord } | null {
  for (const [re, up, down] of SETTINGS) {
    const m = new RegExp(`^(?:the )?${re.source} (?:of|on|for|in) (.+)$`).exec(phrase) ?? new RegExp(`^(.+?)(?:'?s)? ${re.source}$`).exec(phrase);
    const what = m ? targetOf(m[1]!) : null;
    if (what) return { what, up, down };
  }
  return null;
}

const STYLE = /(?:\b(?:lettering|text|writing|font|typography|formatting|drafting)(?: styles?)?|\bstyles?)(?: (?:of|from|as|like|in|used in|on) .+)?$/;
const THIS_LOOK = /^(?:this|that|the same|the selected|the picked|the current|its|this text's|the selected text's)(?: (?:text|lettering|font|piece's))? ?(?:formatting|format|styles?|look|lettering|font|typography|appearance)(?: as (?:this|these|it|the selected (?:one|text|words)))?$/;
const PLANS = /\b(?:plans?|drawings?|scans?|photos?)\b/;

/** Asked when the words picked are to change and nothing says how. */
export const HOW_PICKED = "How should the words you picked look?";

/** An instruction about how words look, as operations; null when it isn't one, or holds a word these rules don't know. */
export function readLettering(t: string, original: string, said: Said): AssistOp[] | null {
  const one = readOne(t, original, said);
  if (one) return one;
  // "Make the notes bold and lean 10 degrees": each change with its own words, so a figure is only ever read for the change it was said with.
  const both = /^((?:make|set|keep|write|print|put|letter|have) .+?)(?:,? and |, )(?:make (?:it|them) )?(.+)$/.exec(t);
  const first = both ? readOne(both[1]!, said(both[1]!), said) : null;
  const same = first?.length === 1 && first[0]!.op === "set_lettering" ? first[0]! : null;
  if (!both || !same) return null;
  const rest = both[2]!.split(/,? and |, /).map((p) => ({ p, how: howSaid(p, said) }));
  if (rest.some((r) => !r.how)) return null;
  return [same, ...rest.map(({ p, how }): AssistOp => ({ op: "set_lettering", target: same.target, change: how!.change, amount: how!.amount, font: how!.font, quote: said(p) }))];
}

function readOne(t: string, original: string, said: Said): AssistOp[] | null {
  const set = (target: string | null, how: How | null): AssistOp[] | null => (target && how ? [{ op: "set_lettering", target, change: how.change, amount: how.amount, font: how.font, quote: original }] : null);

  if (/^(?:change|edit|format|update|modify) (?:(?:only|just) )?(?:the )?(?:selected|picked|highlighted) (?:text|words?|label|ones?|piece)(?: only)?$/.test(t))
    return [{ op: "ask", question: HOW_PICKED, choices: ["Make this text bigger", "Make this text smaller", "Make this text narrower", "Turn this text along the nearest line"] }];

  // Taking a style from a paper, and keeping one.
  if (/^(?:analy[sz]e|learn|study|extract|measure|take|get|capture|detect|identify|copy|find|read) (?:.+ )?(?:lettering|text styles?|writing styles?|typography|fonts?|handwriting|lettering styles?)\b.*$/.test(t) && PLANS.test(t)) return [{ op: "learn_lettering", quote: original }];
  const save = /^save (?:(?:this|the|my|current|plan's|plans) )*(?:lettering|text style|lettering style|typography|style|formatting)(?: (?:style|as a style))?(?: (?:as|called|named|with the name) (.+))?$/.exec(t);
  if (save) return [{ op: "save_lettering", name: save[1] ? said(save[1].replace(/^(?:a style )?(?:called|named) /, "")) : "", quote: original }];

  // A look given to others, and a style by its name.
  const named = /^(?:apply|use|switch to|change to) (?:the )?(?:lettering|text) style (?:called |named )?(.+)$/.exec(t);
  if (named) {
    // "... for the title": some of the words, when what follows names them; otherwise it's part of the style's name.
    const some = /^(.+) (?:to|for|on) (.+)$/.exec(named[1]!);
    const to = some ? targetOrPlan(some[2]!) : null;
    return [{ op: "use_lettering", style: said(to ? some![1]! : named[1]!), target: to ?? "all", quote: original }];
  }
  const use = /^(?:apply|use|give|copy|follow|match) (?:a |the )?(.+?)(?: (?:to|for|on) (.+))?$/.exec(t);
  if (use) {
    // "The" was taken off above, and is put back where the look is "the same".
    const look = tidy(use[1]!);
    const to = use[2] ? targetOrPlan(use[2]) : "all";
    if (to && use[2] && (THIS_LOOK.test(look) || THIS_LOOK.test(`the ${look}`)) && !PLANS.test(look)) return [{ op: "copy_lettering", target: to, quote: original }];
    if (to && STYLE.test(look) && !THIS_LOOK.test(look)) return [{ op: "use_lettering", style: said(look), target: to, quote: original }];
  }
  const turnInto = /^(?:change|set|put|switch|letter|convert|make|write|print) (.+?) (?:to|in|into|with|using|like) ((?:my|our|the|his|her|a) .+)$/.exec(t);
  if (turnInto && STYLE.test(turnInto[2]!) && !THIS_LOOK.test(turnInto[2]!)) {
    const to = targetOrPlan(turnInto[1]!);
    if (to) return [{ op: "use_lettering", style: said(turnInto[2]!), target: to, quote: original }];
  }

  // Turning.
  const turn = /^(?:rotate|turn|angle|align) (.+?) ((?:(?:by|to) )?(?:slightly|a little|a bit|a lot)?.*)$/.exec(t);
  if (turn) {
    const words = t.replace(/^(?:rotate|turn|angle|align) /, "").split(" ");
    for (let n = Math.min(words.length - 1, 6); n > 0; n--) {
      const target = targetOf(words.slice(0, n).join(" "));
      if (!target) continue;
      const rest = words.slice(n).join(" ");
      const how = howSaid(rest, said);
      if (how && (how.change === "along_line" || how.change === "level" || how.change === "upright")) return set(target, { ...how, change: how.change === "along_line" ? "along_line" : "level" });
      const way = /\b(?:anti ?clockwise|counter ?clockwise|anti-clockwise|counter-clockwise|to the left|left)\b/.test(rest) ? "turn_left" : "turn_right";
      const known = without(rest, SLIGHT, FAR, FIGURE, /\b(?:anti ?clockwise|counter ?clockwise|anti-clockwise|counter-clockwise|clockwise|to the (?:left|right)|left|right)\b/, /^(?:by|to) [0-9 ]+$/);
      return known === "" ? set(target, { change: way, amount: amountOf(rest), font: "" }) : null;
    }
    return null;
  }

  // One word that says it all: "underline the headings", "capitalise the title".
  const verb = /^(underline|bold|embolden|capitali[sz]e|italici[sz]e|slant|lean|slope|cent(?:re|er)|widen|narrow|condense|thicken) (.+)$/.exec(t);
  if (verb) {
    const change: Record<string, LetterWord> = { underline: "underline", bold: "bold", embolden: "bold", slant: "lean", lean: "lean", slope: "lean", widen: "wider", narrow: "narrower", condense: "narrower", thicken: "thicker" };
    const word = change[verb[1]!] ?? (verb[1]!.startsWith("capital") ? "capitals" : verb[1]!.startsWith("ital") ? "lean" : "line_centre");
    const which = word === "lean" && / to the left\b/.test(verb[2]!) ? "lean_left" : word;
    const what = without(verb[2]!, SLIGHT, FAR, FIGURE, word === "lean" ? / to the (?:left|right)\b/ : /(?!)/);
    return set(targetOf(what), { change: which, amount: amountOf(verb[2]!), font: "" });
  }

  // "Increase the title size", "reduce the width of the notes by 10%".
  const grow = /^(increase|enlarge|raise|decrease|reduce|shrink|lower) (.+)$/.exec(t);
  if (grow) {
    const up = /^(?:increase|enlarge|raise)$/.test(grow[1]!);
    const what = without(grow[2]!, SLIGHT, FAR, FIGURE, / by [0-9 ]+$/, TWICE);
    const setting = settingOf(what);
    const target = setting?.what ?? targetOf(what);
    return set(target, { change: setting ? (up ? setting.up : setting.down) : up ? "bigger" : "smaller", amount: amountOf(grow[2]!), font: "" });
  }

  // "Make all point numbers smaller", "set the title 3 mm high", "change the title font to CAD Simplex".
  const make = /^(?:make|set|turn|change|keep|write|print|put|letter|have) (.+)$/.exec(t);
  if (!make) return null;
  const words = make[1]!.split(" ");
  for (let n = Math.min(words.length - 1, 8); n > 0; n--) {
    const [what, rest] = [words.slice(0, n).join(" "), words.slice(n).join(" ")];
    const setting = settingOf(what);
    const how = howSaid(rest, said);
    if (setting && how) {
      // "The width of the title to 80%" has only its figure to say; "the title size bigger" says both.
      if (how.change === "height") return set(setting.what, setting.up === "bigger" ? how : null);
      return how.change === "bigger" || how.change === "smaller" ? set(setting.what, { ...how, change: how.change === "bigger" ? setting.up : setting.down }) : null;
    }
    if (setting && FIGURE.test(` ${rest}`) && without(rest, FIGURE) === "") return set(setting.what, { change: setting.up, amount: "some", font: "" });
    const target = targetOf(what) ?? targetOf(what.replace(/ (?:font|typeface|lettering|text)$/, ""));
    if (target && how) return set(target, how);
  }
  return null;
}

/**
 * Whether words sent with a scan ask for how it's lettered rather than for what it says (stage 371): then its letters are measured, and
 * nothing of the plan on it is read. Words that also ask for its details are about those.
 */
export function saysLettering(words: string): boolean {
  const t = words.toLowerCase();
  if (!/\b(?:lettering|typography|fonts?|(?:text|writing|handwriting|letter) styles?|style of (?:the |its )?(?:text|letters|lettering|writing))\b/.test(t)) return false;
  return !/\b(?:details?|fields?|points?|measurements?|figures?|names?|dates?|boundar(?:y|ies)|everything|numbers?|import|fill)\b/.test(t);
}
