/**
 * What a surveyor's words ask of the lettering (stage 371, ADR 0380): "make all point numbers smaller", "set the title 3 mm high",
 * "rotate the text to follow the boundary line". One list of kinds and one list of changes, used by the local reader, by the checker that
 * holds the model to the surveyor's words, and by the card that says what was done.
 *
 * A figure in the words is read here, by code, with its unit. Nothing here can name a point, a coordinate or a measurement: a change is to
 * how words look, how they're turned, or whether they print.
 */
import { numbersIn } from "../assistant/spoken";
import type { StylePatch, StyleShift } from "./edit";
import { BUILT_IN_FACES, FACE_INFO } from "./face";
import { isLetterRole, roleName, STYLE_LIMITS, type Lettering, type LetterRole } from "./style";

// ---------------------------------------------------------------------------------------------- which words

/** A name the surveyor may use for one or more kinds of words, and the words that name it. */
interface KindWords {
  id: string;
  roles: readonly LetterRole[];
  /** What it's called back to the surveyor. */
  said: string;
  /** The whole phrase, without "the", "all" or "my". */
  is: RegExp;
}

const kind = (id: string, roles: readonly LetterRole[], said: string, is: string): KindWords => ({ id, roles, said, is: new RegExp(`^(?:${is})$`, "i") });
/** Words a phrase may end in that say no more about which words are meant: "the title text", "point number labels". */
const TAIL = "(?: (?:text|texts|words|wording|lettering|labels?|letters?|lines?))?";

/** The kinds, the longest names first where one holds another. "Descriptions" are the words that describe the land, wherever they stand. */
export const KINDS: readonly KindWords[] = [
  kind("points", ["points"], "the point numbers", `points?|(?:survey |corner |station )?point (?:numbers?|nos?|names?|ids?|identifiers?|labels?)|corner numbers?|station numbers?`),
  kind("codes", ["codes"], "the codes", `(?:(?:point|survey|field|feature) )?codes?|short forms?|(?:technical |survey |surveying )?abbreviations?`),
  kind("measurements", ["bearings", "dimensions"], "the measurements", `(?:survey )?measurements?|dimensions?|bearings?(?: and (?:distances?|angles?|lengths?))?|(?:distances?|angles?|lengths?)(?: and (?:bearings?|angles?|distances?))?|bearing (?:and distance )?figures`),
  kind("lots", ["lots"], "the lot numbers", `lots?|lot (?:numbers?|nos?|names?|letters?|labels?|identifiers?)`),
  kind("descriptions", ["title", "bounded", "adjoining"], "the title, the land description and the boundary notes", `descriptions?`),
  kind("bounded", ["bounded"], "the land description", `land descriptions?|boundary descriptions?|bounded as follows|boundaries(?: as follows)?`),
  kind("adjoining", ["adjoining"], "the boundary notes", `boundary (?:notes?|annotations?|names?|labels?)|adjoining(?: (?:lands?|owners?|names?|labels?|notes?))?|neighbou?rs?(?: names?)?|neighbou?ring (?:lands?|names?)|claimants?|owners?(?: names?)?|annotations?`),
  kind("roads", ["roads"], "the road names", `roads?(?: (?:names?|labels?|widths?))?`),
  kind("words", ["words"], "the other words", `other (?:words|text)|added (?:words|text)|(?:words|text) (?:i|we) added`),
  kind("surveyor-name", ["surveyor-name"], "the surveyor's name", `(?:surveyor'?s?|my) name`),
  kind("surveyor", ["surveyor", "surveyor-name"], "the surveyor's details", `surveyor'?s?(?: (?:details?|information|info|address|block))?|my (?:details?|address|information)`),
  kind("plan-number", ["plan-number"], "the plan number", `plan (?:numbers?|nos?)`),
  kind("heading", ["heading"], "the main heading", `(?:main )?heading|word plan`),
  kind("headings", ["heading", "subheading"], "the headings", `headings`),
  kind("subheading", ["subheading"], "the small headings", `(?:small|secondary|sub|second) ?headings?|sub-headings?`),
  kind("title", ["title"], "the title", `(?:main |plan |plan's )?title(?: sentence| block)?`),
  kind("region", ["region"], "the district and province", `district(?: and province| name)?|province(?: name)?|region`),
  kind("extent", ["extent"], "the extent", `extents?|areas?`),
  kind("dates", ["dates"], "the dates", `(?:survey )?dates?`),
  kind("statement", ["statement"], "the statement", `statement`),
  kind("signature", ["signature"], "the signature block", `signature(?: block)?`),
  kind("reference", ["reference"], "the Reference", `reference|legend|(?:code )?key`),
  kind("notes", ["notes"], "the notes", `(?:general )?notes?`),
  kind("scale", ["scale"], "the scale", `scale(?: bar| note)?`),
  kind("schedule", ["schedule"], "the tables overleaf", `coordinates?|schedules?|tables?|coordinate (?:list|table)s?`),
];

/** Every word of the plan, however it's said. */
const EVERY = /^(?:every(?: single)? word|everything|every text|(?:all|all of) (?:the |my )?(?:text|texts|words|lettering|letters|writing|labels)|(?:the )?whole plan(?:'s (?:text|lettering|words))?|(?:the |my )?(?:whole |entire )?plan(?:'s)? (?:text|lettering|words)|all)$/i;
/** The words picked on the sheet. */
const PICKED = /^(?:this|these|it|that|those|them|(?:only |just )?(?:the )?(?:selected|picked|chosen|highlighted) (?:ones?|text|texts|words?|labels?|descriptions?|pieces?|items?|things?)|(?:only |just )?(?:this|that|these|those)(?: (?:one|selected|picked))? (?:text|texts|words?|labels?|names?|notes?|descriptions?|numbers?|figures?|title|headings?|pieces?|lines?|measurements?|dimensions?|ones?)|(?:the )?selection)$/i;
/** "The text", which is the words picked when some are, and every word otherwise. */
const THE_TEXT = /^(?:the |my )?(?:text|words|lettering|letters|writing|label)$/i;

export type SaidWords = { kind: "picked" } | { kind: "all" } | { kind: "text" } | { kind: "roles"; id: string };

const tidyPhrase = (s: string) => s.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();

/** Which words a phrase names, or null when it isn't one of these: the whole phrase must be the name. */
export function wordsNamed(phrase: string): SaidWords | null {
  const p = tidyPhrase(phrase);
  if (!p) return null;
  if (EVERY.test(p)) return { kind: "all" };
  if (PICKED.test(p)) return { kind: "picked" };
  if (THE_TEXT.test(p)) return { kind: "text" };
  const bare = p.replace(/^(?:(?:all|all of|every|each|both|only|just) )?(?:the |my |our |a |an )?/i, "");
  const find = (s: string) => KINDS.find((k) => k.is.test(s));
  const hit = find(bare) ?? find(bare.replace(new RegExp(`${TAIL}$`, "i"), ""));
  return hit ? { kind: "roles", id: hit.id } : null;
}

const kindById = (id: string): KindWords | null => KINDS.find((k) => k.id === id) ?? (isLetterRole(id) ? { id, roles: [id], said: `the ${roleName(id).toLowerCase()}`, is: /(?!)/ } : null);
/** The kinds an id stands for ("measurements" is the bearings and the dimensions), or null when it's no kind. */
export const rolesOfKind = (id: string): readonly LetterRole[] | null => kindById(id)?.roles ?? null;
/** What a list of kinds is called: by one name when they're one, else each. */
export function kindsSaid(roles: readonly LetterRole[]): string {
  const whole = KINDS.find((k) => k.roles.length === roles.length && k.roles.every((r) => roles.includes(r)));
  if (whole) return whole.said;
  const names = roles.map((r) => kindById(r)!.said);
  return names.length < 2 ? (names[0] ?? "the words") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Whether the surveyor's words name these kinds anywhere in them: what a change the model asks for is held to. */
export function namesKinds(instruction: string, roles: readonly LetterRole[]): boolean {
  const words = tidyPhrase(instruction.normalize("NFKC").toLowerCase().replace(/[.,;:!?"()]+/g, " ")).split(" ");
  const found = new Set<LetterRole>();
  for (let i = 0; i < words.length; i++) for (let n = 1; n <= 4 && i + n <= words.length; n++) {
    const phrase = words.slice(i, i + n).join(" ");
    for (const k of KINDS) if (k.is.test(phrase)) k.roles.forEach((r) => found.add(r));
  }
  return roles.every((r) => found.has(r));
}
/** Whether the words name any kind at all. */
export const namesAKind = (instruction: string): boolean => KINDS.some((k) => k.id !== "words" && namesKinds(instruction, k.roles));
/** Whether they say every word outright: "all", "the whole plan". Capitals asked for as "all capitals" say nothing of how many words. */
export const saysEvery = (instruction: string): boolean => /\b(?:all|every(?:thing)?|each|whole|entire)\b/i.test(tidyPhrase(instruction).replace(/\ball (?:in )?(?:capitals?|caps|upper ?case)\b/gi, " "));
/** The words but for where they speak of the plan itself, which is no piece of the sheet: "this plan's lettering". */
const butThePlan = (instruction: string) => tidyPhrase(instruction).replace(/\b(?:this|that) (?:(?:current|whole|entire|new) )*(?:plan|sheet|drawing|style|lettering|font)\b/gi, " ");
/** Whether they point at words on the sheet: "this", "these", "it". */
export const pointsAtWords = (instruction: string): boolean => /\b(?:this|these|that|those|it|them|selected|selection|picked|chosen|highlighted)\b/i.test(butThePlan(instruction));
/** The words without the name of a style, so a style called "Title block" names no title. */
export const withoutStyle = (instruction: string, name: string): string => {
  const words = tidyPhrase(instruction.normalize("NFKC")).toLowerCase();
  const whole = name.normalize("NFKC").trim().toLowerCase();
  return whole && words.includes(whole) ? words.split(whole).join(" ") : naming(name).reduce((t, w) => t.split(w).join(" "), words);
};

/** What's of the land itself when nothing says its writing is meant, with what its writing is called. */
const LAND: readonly [RegExp, string][] = [
  [/\broads?\b/i, "road names"],
  [/\blots?\b/i, "lot numbers"],
  [/\b(?:extents?|areas?)\b/i, "extent text"],
  [/\bboundar(?:y|ies)\b/i, "land description"],
  [/\b(?:distances?|lengths?|angles?)\b/i, "measurements"],
  [/\bcoordinates?\b/i, "coordinate list"],
];
const WRITING = /\b(?:texts?|words?|wording|lettering|letters?|writing|written|labels?|fonts?|typeface|figures?|numbers?|nos?|names?|notes?|annotations?|descriptions?|characters?|print(?:ed|ing)?|title|headings?|style|capitals?|lists?|tables?|schedules?|bearings?|measurements?|dimensions?|owners?|neighbou?rs?|mm|millimet(?:re|er)s?|high|tall)\b|\dmm\b/i;
const SIZED: Partial<Record<LetterWord, string>> = { bigger: "bigger", smaller: "smaller", height: "bigger", wider: "wider", narrower: "narrower", thicker: "thicker", thinner: "thinner" };

/**
 * "Make the road wider", "increase the area": words that size the land itself and say nothing of writing. Lettering never answers for a
 * change to the land, so it's asked about: what its writing is called, and the change as it would be said of that. Null for any others.
 */
export function landMeant(words: string, change: LetterWord): { writing: string; say: string } | null {
  const how = SIZED[change];
  if (!how || WRITING.test(words.replace(/\bplan(?:'s)? (?:numbers?|nos?)\b/gi, " "))) return null;
  const thing = LAND.find(([re]) => re.test(words));
  return thing ? { writing: thing[1], say: `Make the ${thing[1]} ${how}` } : null;
}

/** Whether the words mean every word of the plan, the ones picked, or neither. */
export const meansAll = (instruction: string): boolean => /\b(?:all|every(?:thing| ?word)?|whole|entire|plan(?:'s)?|text|lettering|words|writing|style|font)\b/i.test(tidyPhrase(instruction));
export const meansPicked = (instruction: string): boolean => /\b(?:this|these|that|those|it|them|selected|selection|picked|chosen|highlighted|the (?:text|words?|label|description))\b/i.test(butThePlan(instruction));

// ---------------------------------------------------------------------------------------------- how much

/** A figure said with a change: "to 2.5 mm", "by 20%", "45 degrees", "twice". */
export interface SaidAmount {
  unit: "mm" | "percent" | "degrees" | "times" | "none";
  value: number;
  /** Said as "by" the figure, as "to" it, or neither ("20% bigger"). */
  way: "by" | "to" | null;
}

/** Each unit's names, and how many of the unit one of them is. */
const UNITS: readonly [SaidAmount["unit"], string, number][] = [
  ["mm", "mm|millimet(?:re|er)s?", 1],
  ["mm", "cm|centimet(?:re|er)s?", 10],
  ["percent", "%|per ?cent", 1],
  ["degrees", "°|deg|degrees?", 1],
  ["times", "times|x", 1],
];

/** The figure in a change's words, or null when none is said; "unread" when one is there that doesn't read one way. */
export function amountSaid(words: string): SaidAmount | "unread" | null {
  const t = ` ${tidyPhrase(words.normalize("NFKC").toLowerCase())} `;
  for (const [unit, names, each] of UNITS) {
    const at = new RegExp(`(\\d|[a-z]|\\s)(?:${names})(?![a-z0-9])`, "i").exec(t);
    if (!at) continue;
    const before = t.slice(0, at.index + 1);
    const n = numbersIn(before).at(-1);
    if (!n) {
      // "Two times" says how often, "the times" says nothing about lettering.
      if (unit === "times") continue;
      return "unread";
    }
    return { unit, value: n.value * each, way: wayOf(before) };
  }
  if (/\b(?:twice|double|doubled)\b/.test(t)) return { unit: "times", value: 2, way: "by" };
  if (/\bhalf\b|\bhalve\b/.test(t)) return { unit: "times", value: 0.5, way: "by" };
  // A figure with no unit counts only straight after "to" or "by": "turn it by 45", never "lot 4".
  const bare = /\b(?:to|by) ([a-z0-9. -]+)$/.exec(t.trim());
  const n = bare ? numbersIn(bare[1]!) : [];
  return n.length === 1 ? { unit: "none", value: n[0]!.value, way: wayOf(t) } : null;
}
/** Whether the words nearest before a figure say "by" or "to" it. */
const wayOf = (before: string): SaidAmount["way"] => {
  const [by, to] = [before.lastIndexOf(" by "), before.lastIndexOf(" to ")];
  return by < 0 && to < 0 ? null : by > to ? "by" : "to";
};

// ---------------------------------------------------------------------------------------------- what is changed

export const LETTER_CHANGES = [
  "bigger",
  "smaller",
  "height",
  "wider",
  "narrower",
  "spread",
  "tighten",
  "lines_apart",
  "lines_together",
  "thicker",
  "thinner",
  "bold",
  "not_bold",
  "lean",
  "lean_left",
  "upright",
  "capitals",
  "first_capitals",
  "as_typed",
  "underline",
  "no_underline",
  "black",
  "dark_grey",
  "light_grey",
  "red",
  "line_left",
  "line_centre",
  "line_right",
  "font",
  "along_line",
  "level",
  "turn_right",
  "turn_left",
  "leave_off",
  "print_again",
  "usual",
] as const;
export type LetterWord = (typeof LETTER_CHANGES)[number];
export type HowMuch = "slight" | "some" | "far";

/** What a change does, ready for edit.ts. */
export interface LetterDo {
  set?: StylePatch;
  shift?: StyleShift;
  /** Capitals printed this tall, mm, or taller or shorter by this much. */
  heightMm?: number;
  byMm?: number;
  /** Each piece turned along the line nearest it. */
  along?: true;
  /** Back to how the sheet, or the kind, letters it. */
  clear?: true;
}

/** The words that ask for each change, in English: a change the surveyor's words don't ask for is left out. */
export const CHANGE_WORDS: Record<LetterWord, RegExp> = {
  bigger: /\b(?:bigg?er|larger|taller|big|large|increase|enlarge|grow|raise|higher|double|twice|up)\b/i,
  smaller: /\b(?:small(?:er)?|shorter|decrease|reduce|shrink|lower|less|half|halve|down|little|tiny)\b/i,
  height: /\b(?:mm|millimet(?:re|er)s?|height|high|tall|size)\b|\dmm\b/i,
  wider: /\b(?:wid(?:er|th|e|en)|broad(?:er)?|stretch)\b/i,
  narrower: /\b(?:narrow(?:er)?|condensed?|compress(?:ed)?|slim(?:mer)?|thin(?:ner)?|squeeze|less wide|width)\b/i,
  spread: /\b(?:spac(?:e|ed|ing)|spread|apart|looser?|wider)\b/i,
  tighten: /\b(?:spac(?:e|ed|ing)|tight(?:en|er)?|clos(?:e|er)|together)\b/i,
  lines_apart: /\blines?\b|\bspac(?:e|ing)\b/i,
  lines_together: /\blines?\b|\bspac(?:e|ing)\b/i,
  thicker: /\b(?:thick(?:er|en|ness)?|heav(?:y|ier)|bold(?:er)?|dark(?:er)?|weight|stroke|pen)\b/i,
  thinner: /\b(?:thin(?:ner|ness)?|light(?:er|en)?|fine(?:r)?|weight|stroke|pen|thickness)\b/i,
  bold: /\bbold|\bembolden\b|\bheavy\b/i,
  not_bold: /\b(?:not bold|unbold|regular|normal|lighter|remove (?:the )?bold|no bold|without bold)\b/i,
  lean: /\b(?:lean(?:s|ing)?|slant(?:ed|ing)?|ital(?:ic|icise|ics)|slop(?:e|ed|ing)|oblique)\b/i,
  lean_left: /\b(?:lean|slant|slope)\w*\b.*\bleft\b|\bleft\b.*\b(?:lean|slant|slope)/i,
  upright: /\b(?:upright|straight|vertical|not (?:slanted|leaning|italic)|unslant|no slant|remove (?:the )?(?:slant|lean|italic))\b/i,
  capitals: /\b(?:capitals?|caps|upper ?case|capitali[sz]e|block letters)\b/i,
  first_capitals: /\b(?:capitals?|title ?case|each word|first letters?)\b/i,
  as_typed: /\b(?:as typed|lower ?case|not (?:in )?capitals|normal case|as written|no capitals|small letters)\b/i,
  underline: /\bunderlin/i,
  no_underline: /\bunderlin/i,
  black: /\bblack\b/i,
  dark_grey: /\bgr[ea]y\b/i,
  light_grey: /\b(?:gr[ea]y|faint(?:er)?|lighter)\b/i,
  red: /\bred\b/i,
  line_left: /\bleft\b/i,
  line_centre: /\b(?:cent(?:re|er)(?:ed|d)?|middle)\b/i,
  line_right: /\bright\b/i,
  font: /./,
  along_line: /\b(?:along|follow|parallel|align(?:ed)?|match|line)\b/i,
  level: /\b(?:level|horizontal(?:ly)?|straight|flat|upright)\b/i,
  turn_right: /\b(?:rotat(?:e|ed|ion)|turn(?:ed)?|clockwise|angle)\b/i,
  turn_left: /\b(?:rotat(?:e|ed|ion)|turn(?:ed)?|clockwise|anti|angle)\b/i,
  leave_off: /\b(?:leave|hide|remove|delete|take|don'?t print|not print|without|drop)\b/i,
  print_again: /\b(?:show|print|bring|put back|again|restore)\b/i,
  usual: /\b(?:usual|default|original|normal|reset|clear|back|own)\b/i,
};

const GROW: Record<HowMuch, number> = { slight: 1.1, some: 1.25, far: 1.6 };
const WIDEN: Record<HowMuch, number> = { slight: 1.08, some: 1.18, far: 1.4 };
const TRACK: Record<HowMuch, number> = { slight: 0.03, some: 0.06, far: 0.15 };
const APART: Record<HowMuch, number> = { slight: 1.1, some: 1.25, far: 1.6 };
const TURN: Record<HowMuch, number> = { slight: 5, some: 15, far: 45 };
/** The heights a surveyor may ask for, mm: what the Text tab's own control takes. */
export const HEIGHT_LIMITS = [0.6, 15] as const;

const mm = (v: number) => `${Number(v.toFixed(2))} mm`;
const pct = (v: number) => `${Number(v.toFixed(0))}%`;
const inside = (v: number, [min, max]: readonly [number, number]) => v >= min && v <= max;

export type LetterAsk = { ok: true; do: LetterDo; /** What it does, after the words it's done to: "Make the title", "smaller". */ verb: string; after: string } | { ok: false; why: string };

const yes = (does: LetterDo, after: string, verb = "Make"): LetterAsk => ({ ok: true, do: does, verb, after });
const no = (why: string): LetterAsk => ({ ok: false, why });

/**
 * A change with its figure, as what it does and how it's said. `words` are the surveyor's own; a figure in them outside what lettering can
 * be is refused with the limits, never quietly brought inside them.
 */
export function letterDo(change: LetterWord, howMuch: HowMuch, words: string, face: { id: string; name: string } | null): LetterAsk {
  const a = amountSaid(words);
  if (a === "unread") return no("The figure in it can't be read one way. Say it again, such as 2.5 mm.");
  const little = howMuch === "slight" ? "a little " : howMuch === "far" ? "much " : "";
  const factor = (up: boolean, table: Record<HowMuch, number>): number | null => {
    if (a === null || a.unit === "mm" || a.unit === "degrees" || a.unit === "none") return up ? table[howMuch] : 1 / table[howMuch];
    if (a.unit === "times") return up ? (a.value >= 1 ? a.value : null) : a.value < 1 ? a.value : 1 / a.value;
    // "To 80%" is that share of what it is; "by 20%", and "20% bigger", are more or less of it.
    return a.way === "to" ? a.value / 100 : up ? 1 + a.value / 100 : 1 - a.value / 100;
  };
  const height = (v: number): LetterAsk => (inside(v, HEIGHT_LIMITS) ? yes({ heightMm: v }, `${mm(v)} high`, "Print") : no(`Lettering can be printed from ${mm(HEIGHT_LIMITS[0])} to ${mm(HEIGHT_LIMITS[1])} high.`));
  switch (change) {
    case "bigger":
    case "smaller": {
      const up = change === "bigger";
      if (a?.unit === "mm") return a.way === "by" ? (inside(a.value, [0.05, 10]) ? yes({ byMm: up ? a.value : -a.value }, `${mm(a.value)} ${up ? "taller" : "shorter"}`) : no("That's too much to change lettering by.")) : height(a.value);
      const f = factor(up, GROW);
      if (f === null || f <= 0 || !inside(f, [0.2, 5])) return no("Say how much in another way, such as 20% bigger or 2.5 mm high.");
      return yes({ shift: { scale: f } }, a && a.unit !== "degrees" && a.unit !== "none" ? `${pct(f * 100)} of the height` : `${little}${up ? "bigger" : "smaller"}`);
    }
    case "height":
      if (a === null || (a.unit !== "mm" && a.unit !== "none")) return no("Say how tall the capitals should be printed, in millimetres, such as 2.5 mm.");
      return a.way === "by" ? no("Say how tall it should be, such as 2.5 mm, or say bigger or smaller by how much.") : height(a.value);
    case "wider":
    case "narrower": {
      const up = change === "wider";
      // "80% wide" is the width the letters have, as the Text tab counts it; "20% wider" is more than they have now.
      if (a?.unit === "percent" && a.way !== "by" && /\bwide\b/i.test(words)) return inside(a.value / 100, STYLE_LIMITS.wide) ? yes({ set: { wide: a.value / 100 } }, `${pct(a.value)} wide`) : no(`Letters can be from ${pct(STYLE_LIMITS.wide[0] * 100)} to ${pct(STYLE_LIMITS.wide[1] * 100)} of their own width.`);
      const f = factor(up, WIDEN);
      if (f === null || f <= 0 || !inside(f, [0.3, 3])) return no("Say how much in another way, such as 10% narrower.");
      return yes({ shift: { wide: f } }, a && (a.unit === "percent" || a.unit === "times") ? `${pct(f * 100)} of the width` : `${little}${up ? "wider" : "narrower"}`);
    }
    case "spread":
      return yes({ shift: { track: TRACK[howMuch] } }, `${little}more open, with its letters farther apart`);
    case "tighten":
      return yes({ shift: { track: -TRACK[howMuch] } }, `${little}closer, with its letters nearer together`);
    case "lines_apart":
      return yes({ shift: { gap: APART[howMuch] } }, `${little}more open, with its lines farther apart`);
    case "lines_together":
      return yes({ shift: { gap: 1 / APART[howMuch] } }, `${little}closer, with its lines nearer together`);
    case "thicker":
    case "thinner":
      if (a?.unit === "mm" && a.way !== "by") return inside(a.value, STYLE_LIMITS.pen) ? yes({ set: { pen: a.value } }, `a ${mm(a.value)} pen`, "Letter") : no(`A pen can be from ${mm(STYLE_LIMITS.pen[0])} to ${mm(STYLE_LIMITS.pen[1])} thick.`);
      return yes({ shift: { pen: change === "thicker" ? 1.3 : 1 / 1.3 } }, change === "thicker" ? "heavier" : "lighter");
    case "bold":
      return yes({ set: { weight: "bold" } }, "bold");
    case "not_bold":
      return yes({ set: { weight: "regular" } }, "regular, not bold");
    case "lean":
    case "lean_left": {
      const by = a?.unit === "degrees" || a?.unit === "none" ? a.value : 15;
      if (!inside(by, [1, STYLE_LIMITS.slant[1]])) return no(`Letters can lean up to ${STYLE_LIMITS.slant[1]} degrees.`);
      return yes({ set: { slant: change === "lean" ? by : -by } }, `lean ${by}° to the ${change === "lean" ? "right" : "left"}`);
    }
    case "upright":
      return yes({ set: { slant: 0 } }, "upright");
    case "capitals":
      return yes({ set: { case: "upper" } }, "in capitals", "Write");
    case "first_capitals":
      return yes({ set: { case: "start" } }, "with a capital to each word", "Write");
    case "as_typed":
      return yes({ set: { case: "typed" } }, "as typed", "Write");
    case "underline":
      return yes({ set: { under: true } }, "", "Underline");
    case "no_underline":
      return yes({ set: { under: false } }, "", "Take the underline off");
    case "black":
      return yes({ set: { color: "ink" } }, "in black", "Print");
    case "dark_grey":
      return yes({ set: { color: "muted" } }, "in dark grey", "Print");
    case "light_grey":
      return yes({ set: { color: "faint" } }, "in light grey", "Print");
    case "red":
      return yes({ set: { color: "red" } }, "in red", "Print");
    case "line_left":
      return yes({ set: { align: "start" } }, "with its lines starting together on the left", "Set");
    case "line_centre":
      return yes({ set: { align: "middle" } }, "with its lines centred", "Set");
    case "line_right":
      return yes({ set: { align: "end" } }, "with its lines ending together on the right", "Set");
    case "font":
      return face ? yes({ set: { face: face.id } }, `in ${face.name}`, "Letter") : no("That lettering isn't here. The Text tab lists the ones this plan can use, and takes a font file of your own.");
    case "along_line":
      return yes({ along: true }, "along the line beside it", "Turn");
    case "level":
      return yes({ set: { turn: 0 } }, "level", "Turn");
    case "turn_right":
    case "turn_left": {
      const deg = a === null ? TURN[howMuch] : a.unit === "degrees" || a.unit === "none" ? a.value : null;
      if (deg === null || !inside(Math.abs(deg), [0.1, 180])) return no("Say the angle in degrees, up to 180.");
      const signed = change === "turn_right" ? deg : -deg;
      const to = a?.way === "to";
      const way = change === "turn_right" ? "clockwise" : "anticlockwise";
      return to ? yes({ set: { turn: signed } }, `to ${deg}° ${way} from level`, "Turn") : yes({ shift: { turn: signed } }, `${deg}° ${way}`, "Turn");
    }
    case "leave_off":
      return yes({ set: { hidden: true } }, "off the print", "Leave");
    case "print_again":
      return yes({ set: { hidden: null } }, "again", "Print");
    case "usual":
      return yes({ clear: true }, "as the sheet letters it", "Print");
  }
}

/** Takes "it" and "its" to "them" and "their" where several things are changed. */
export const sayDo = (ask: Extract<LetterAsk, { ok: true }>, what: string, many: boolean): string => {
  const after = many ? ask.after.replace(/\bbeside it\b/, "beside each").replace(/\bits\b/g, "their").replace(/\bletters it\b/, "letters them") : ask.after;
  return `${ask.verb} ${what}${after ? ` ${after}` : ""}`;
};

// ---------------------------------------------------------------------------------------------- which lettering

/** Other names people use for the lettering here: AutoCAD's own for the same shapes among them. */
const FACE_ALSO: Record<string, readonly string[]> = {
  simplex: ["simplex", "romans", "roman simplex", "single stroke", "cad", "cad font", "autocad", "autocad font"],
  duplex: ["duplex", "romand", "roman duplex"],
  complex: ["complex", "romanc", "roman complex"],
  triplex: ["triplex", "romant", "roman triplex"],
  italic: ["cad italic", "italicc"],
  "italic-bold": ["italict", "heavy italic"],
  script: ["script", "scripts", "handwriting", "handwritten", "joined up"],
  "script-bold": ["heavy script", "scriptc"],
};

const plain = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\.(?:shx|ttf|ttc)\b/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\b(?:the|a|an|font|lettering|letters|typeface|style)\b/g, " ").replace(/\s+/g, " ").trim();

/** The lettering a name means: one built in, the sheet's own, or a font this plan has. Null when it's none of them. */
export function faceNamed(name: string, l: Pick<Lettering, "faces"> | undefined): { id: string; name: string } | null {
  const said = plain(name);
  if (!said) return null;
  for (const f of l?.faces ?? []) if (plain(f.name) === said || (said.length >= 4 && plain(f.name).startsWith(said))) return { id: f.id, name: f.name };
  if (/^(?:geist|sheet'?s?(?: own)?|sheet s(?: own)?|sans(?: serif)?)$/.test(said)) return { id: "sheet", name: "the sheet's own lettering" };
  if (/^(?:geist mono|mono|monospace|figures)$/.test(said)) return { id: "mono", name: "Geist Mono" };
  for (const id of BUILT_IN_FACES) if (plain(FACE_INFO[id].name) === said || (FACE_ALSO[id] ?? []).includes(said)) return { id, name: FACE_INFO[id].name };
  return null;
}

// ---------------------------------------------------------------------------------------------- which saved style

/** A style the surveyor can name: a saved one, or a ready-made one. Its look stays where it's kept. */
export interface StyleName {
  id: string;
  name: string;
  /** This surveyor's new plans start with it. */
  mine?: boolean;
}

const COMMON = new Set("the a an my our his her their this that these those same similar like as from in on to of for with and use used using apply give put set change make style styles lettering letters text texts font fonts typography format formatting look plan plans survey surveying previous old older earlier current new all whole everything please preferred usual own favourite favorite personal saved measurements descriptions".split(" "));
const naming = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[’']s\b/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w && !COMMON.has(w));

/**
 * The saved style the words name: one whose own words are all said, or that has a word of the surveyor's in its name ("my father's style"
 * finds "Father, boundary plans"). "My preferred style" is the one their new plans start with. Null when none is meant, or two fit as well.
 */
export function styleNamed(words: string, styles: readonly StyleName[]): StyleName | null {
  const t = words.normalize("NFKC").toLowerCase();
  const exact = styles.filter((s) => s.name.trim() && new RegExp(`(?<![\\p{L}\\p{N}])${s.name.trim().toLowerCase().replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(t));
  const longest = [...exact].sort((a, b) => b.name.length - a.name.length)[0];
  if (longest) return longest;
  const said = new Set(naming(words));
  const scored = styles.map((s) => ({ s, hits: naming(s.name).filter((w) => said.has(w)).length })).filter((x) => x.hits > 0);
  const best = Math.max(0, ...scored.map((x) => x.hits));
  const top = scored.filter((x) => x.hits === best);
  if (top.length === 1) return top[0]!.s;
  if (top.length === 0 && /\b(?:my|our)\b[^.]*\b(?:preferred|usual|own|favou?rite|personal|saved|normal)?\s*(?:lettering|text|writing)?\s*(?:style|lettering|formatting|font)\b/.test(t)) return styles.find((s) => s.mine) ?? null;
  return null;
}
