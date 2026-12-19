/**
 * Checking a turn (stage 195, ADR 0210): what the model (or the local reader)
 * returned, turned into typed changes, item by item. It runs in the browser
 * for the preview and again on the server.
 *
 * The rules:
 * - Every value comes from the surveyor's own words: its quote must be in the
 *   instruction, word for word, and code reads the value from it.
 * - Point numbers must be the project's; lots, roads and other items must be
 *   on the plan; the picked points are taken in the order picked.
 * - The model's own words carry no figures: a reply with a digit or a number
 *   word is replaced, so every number on screen came from the surveyor or the
 *   engine. A general explanation is held to the same, sentence by sentence
 *   (explain.ts).
 * - At most 12 steps for a spoken instruction, 30 for a typed one.
 * - Nothing here can touch points, coordinates, the coordinate system, the
 *   approval, who the surveyor is, or the export.
 * Anything that can't be done is left out with the reason, or asked.
 */
import { fold, hasPhrase } from "../ai-draft";
import { entryFor } from "../codes";
import { legIndex, lotName, type LayerId, type Lot, type SurveyDocument } from "../document";
import { HOW_PICKED } from "./letter-reader";
import { pieceName, roleOfKey } from "../lettering/dress";
import type { LetterTarget } from "../lettering/edit";
import type { LetterRole } from "../lettering/style";
import { CHANGE_WORDS, KINDS, amountSaid, faceNamed, kindsSaid, landMeant, letterDo, meansAll, meansPicked, namesAKind, namesKinds, pointsAtWords, rolesOfKind, sayDo, saysEvery, styleNamed, withoutStyle, type LetterWord, type StyleName } from "../lettering/words";
import type { SurveyPoint } from "../parcel";
import { offsetKeyForEntity } from "../sheet/entities";
import type { RefMap } from "./context";
import { EXPLAIN_MAX, explained } from "./explain";
import { hasFigure } from "./figures";
import { scriptOf } from "./languages";
import { readCoordinateRows, readLegs } from "./measure";
import { TODAY_FIELDS, type AssistField, type AssistOp, type AssistOutput, type CheckedTurn, type PlanOp } from "./ops";
import { legFacing } from "./sides";
import { numbersExactly, readCount, readDate, readLotName, readNumber, readPointList, readScale } from "./spoken";

export { hasFigure };

export const OP_LIMIT = { voice: 12, typed: 30 } as const;

/** The document's own limits, so a checked change always saves. */
const MAX = { lots: 60, roads: 20, adjoining: 80, features: 300, notes: 10, note: 300, lotNote: 80, roadName: 80, direction: 60, adjoiningText: 200, code: 12 } as const;
const FIELD_MAX: Partial<Record<AssistField, number>> = {
  previousPlanByDesignation: 60,
  planNumber: 40,
  landName: 120,
  alias: 160,
  nowKnownAs: 120,
  parentLots: 60,
  previousPlanNumber: 40,
  previousPlanBy: 80,
  previousPlanFiling: 160,
  village: 60,
  pattu: 60,
  korale: 60,
  district: 60,
  province: 60,
  gnDivision: 60,
  dsDivision: 60,
  boundaryNorth: 200,
  boundaryEast: 200,
  boundarySouth: 200,
  boundaryWest: 200,
  statedExtent: 80,
  statement: 200,
  remarks: 600,
};
const DATE_FIELDS = new Set<AssistField>(["previousPlanDate", "surveyDate", "partitionDate", "planDate"]);
const PICK_WORDS = "Which words should it be? Tap them on the sheet and say it again, or say which, such as the title, the point numbers or the boundary notes.";

const WHAT: Record<AssistOp["op"], string> = {
  view: "Showing it",
  history: "Undo or redo",
  set_layer: "A layer",
  move_label: "Moving the label",
  set_lettering: "How words look",
  copy_lettering: "Copying a look",
  use_lettering: "A lettering style",
  learn_lettering: "Lettering from an old plan",
  save_lettering: "Saving a style",
  set_sheet: "The sheet",
  set_number: "A setting with a number",
  add_lot: "A new lot",
  edit_lot: "Changing a lot",
  add_road: "A road",
  add_adjoining: "An adjoining land",
  add_feature: "A line",
  set_field: "A title field",
  set_today: "Today's date",
  add_note: "A note",
  remove: "Removing it",
  answer: "An answer",
  divide: "Dividing a lot",
  enter_measurements: "Measurements",
  explain: "An explanation",
  ask: "A question",
  cannot: "Something it can't do",
};
const LABEL_STEP_MM = { slight: 1, some: 3, far: 8 } as const;

export interface CheckInput {
  /** The instruction exactly as sent, digits shown as the surveyor saw them. */
  instruction: string;
  output: AssistOutput;
  doc: SurveyDocument;
  points: readonly SurveyPoint[];
  /** Entity ids picked on the sheet, in order. */
  selection: readonly string[];
  refs: RefMap;
  inputMethod: "voice" | "typed";
  /** The lettering styles that can be used by name: the workspace's saved ones, then the ready-made ones (stage 371). */
  styles?: readonly StyleName[];
  /** The surveyor's own day as a whole date (2026-12-18), for "today's date" (stage 363). Without it, today is never filled in. */
  today?: string;
}

/** Words that ask for today: only an instruction with one of them may put today's date anywhere. */
const TODAY_WORDS = /\btoday(?:['’]s)?\b|\bthis day\b|අද|இன்று/i;
const TODAY_FIELD_WORDS: Record<(typeof TODAY_FIELDS)[number], string> = { planDate: "The plan's date", surveyDate: "The survey date", partitionDate: "The partition date" };

/** Text as written, for matching quotes that carry values: case, runs of spaces and quotation marks aside. Punctuation stays, since "1-5" and "1, 5" read differently. */
function asWritten(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/ ([,;])/g, "$1")
    .trim();
}

/**
 * Whether the quote is in the instruction as written, at word edges (a closing full stop or comma on the quote aside). A quote needs
 * two characters at least; a value inside a quote already found (a count of 4, lot 7) may be one.
 */
export function writtenIn(instruction: string, quote: string, min = 2): boolean {
  const q = asWritten(quote).replace(/[.,;!?]+$/, "");
  if (fold(q).length < min) return false;
  const t = asWritten(instruction);
  const edge = (c: string | undefined) => c === undefined || !/[\p{L}\p{N}]/u.test(c);
  for (let at = t.indexOf(q); at >= 0; at = t.indexOf(q, at + 1)) if (edge(t[at - 1]) && edge(t[at + q.length])) return true;
  return false;
}

/** The words that name each layer, so a layer change needs its layer in the words. */
const LAYER_WORDS: Record<LayerId, RegExp> = {
  BOUNDARY: /\bboundar/i,
  POINTS: /\bpoints?\b|\bcorners?\b/i,
  POINT_NUMBERS: /\bnumbers?\b/i,
  DIMENSIONS: /\bdimensions?\b|\bbearings?\b|\bdistances?\b/i,
  LOT_TEXT: /\blabels?\b|\bnames?\b|\blot text\b/i,
  BOUNDARY_MARKS: /\bmarks?\b|\bsymbols?\b/i,
  BUILDINGS: /\bbuildings?\b|\bhouses?\b/i,
  WALLS: /\bwalls?\b/i,
  FENCES: /\bfences?\b/i,
  DRAINS: /\bdrains?\b/i,
  ROADS: /\broads?\b/i,
  UTILITIES: /\butilit|\bposts?\b/i,
  ADJOINING: /\badjoin|\bneighbou?rs?\b/i,
  TEXT: /\btext\b|\bnotes?\b/i,
  TITLE: /\btitle\b|\bnorth\b|\bscale bar\b/i,
};
/** The words for each sheet switch. */
const SWITCH_WORDS: Record<"overleaf" | "faceDimensions" | "slant" | "permitBox", RegExp> = {
  overleaf: /\boverleaf\b|\bschedule\b/i,
  faceDimensions: /\bdimensions?\b|\bbearings?\b|\bdistances?\b/i,
  slant: /\bslant|\bangle|\bitalic|\bstraight\b|\bupright\b/i,
  permitBox: /\bpermit\b|\bbox\b/i,
};

const SIDE_WORDS: Record<"north" | "east" | "south" | "west", RegExp> = {
  north: /\bnorth(?:ern)?\b|උතුර/i,
  east: /\beast(?:ern)?\b|නැගෙනහිර/i,
  south: /\bsouth(?:ern)?\b|දකුණ/i,
  west: /\bwest(?:ern)?\b|බටහිර/i,
};

/**
 * The unit a length or area is said in, from the words, or null when none is. Lot names are taken out first, and a bare letter (m, p)
 * counts only right after a figure, so "lot M" or "lot P" is never a unit.
 */
function unitSaid(text: string): "perch" | "m2" | "m" | "ft" | null {
  const t = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\b(?:lot|allotment)s?\s+[a-z0-9]+(?:\s+(?:superscript\s+|sup\s+)?[a-z0-9]+)?/g, " ");
  if (/\b(feet|foot)\b|\d\s*ft\b|\bft\b/.test(t)) return "ft";
  if (/\bperch(?:es)?\b|\d\s*p\b/.test(t)) return "perch";
  if (/\bsquare met(?:re|er)s?\b|\bsq\.? ?m\b|\d\s*m2\b|m²/.test(t)) return "m2";
  if (/\bmet(?:re|er)s?\b|\d\s*m\b/.test(t)) return "m";
  return null;
}

/** Number words and figures that can follow a lot's letter as its superscript ("lot B one"), so a lot name is never cut short there. */
const SUPERSCRIPT_WORD = /^(?:\d{1,3}|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|superscript|sup)$/i;

export function checkTurn(input: CheckInput): CheckedTurn {
  const { instruction, doc, points } = input;
  const out: PlanOp[] = [];
  const dropped: { what: string; why: string }[] = [];
  let question: CheckedTurn["question"] = null;
  let cannot: CheckedTurn["cannot"] = null;
  let explain = "";
  const byNumber = new Map(points.map((p) => [p.pointId, p]));
  const byId = new Map(points.map((p) => [p.id, p]));
  const known = new Set(byNumber.keys());
  // Quotes are matched as written, punctuation included, so a quote can't read differently from the words it came from.
  const said = (q: string) => q.trim() !== "" && writtenIn(instruction, q);
  // A value with a figure in it must be written as said too; plain words (a name, a note) match whole words, folded.
  const from = (value: string, quote: string) =>
    value.trim() !== "" && said(quote) && (/\p{N}/u.test(value) ? writtenIn(quote, value, 1) || writtenIn(instruction, value, 1) : hasPhrase(quote, value) || hasPhrase(instruction, value));
  /** A lot's name from the words. A one-letter name needs the word "lot" with it, so "add a lot" never names lot A. */
  const lotNameSaid = (label: string, quote: string) => {
    if (!from(label, quote)) return null;
    const name = readLotName(label);
    if (!name) return null;
    // In Sinhala the words for "lot" aren't all known yet, so there the card is the check.
    // ("rename lot B3 to C" names it too: the letter follows "to" or "as" and ends the words, so "as a garden" names nothing.)
    if (fold(label).length < 2 && scriptOf(instruction) === "en") {
      const letter = fold(label).replace(/[^a-z0-9]/g, "");
      const after = new RegExp(`\\b(?:to|as) ${letter}(?=\\s*(?:$|[,.;!?]|\\band\\b|\\bthen\\b))`, "i");
      if (!["lot", "allotment"].some((w) => hasPhrase(instruction, `${w} ${label}`)) && !(letter && after.test(instruction.normalize("NFKC")))) return null;
    }
    return name;
  };
  /**
   * Whether the surveyor's words name this lot, or it's picked on the sheet and the words say "this". The whole instruction counts,
   * since the model may quote only part of it. Words in other scripts are left to the card.
   */
  const namesLot = (lot: Lot) => {
    // Typed superscripts ("lot B¹") read as their figures.
    const words = instruction.normalize("NFKC");
    if (scriptOf(words) !== "en") return true;
    if (input.selection.includes(`lot:${lot.id}`) && /\b(this|that|it|selected|picked)\b/i.test(words)) return true;
    // A name written with its letter and figure ("divide B1 into four lots") names the lot on its own.
    const whole = `${lot.label}${lot.sup}`;
    if (/[A-Za-z]/.test(whole) && /\d/.test(whole) && !/^a[0-5]$/i.test(whole) && hasPhrase(words, whole)) return true;
    return [...words.matchAll(/\b(?:lot|allotment)s?\s+([a-z0-9]+(?:\s+(?:superscript\s+|sup\s+)?[a-z0-9]+)?)/gi)].some((m) => {
      // The whole name first ("lot B one" is B¹, never B). The first word alone when it's already whole with its figure ("lot B3 ten
      // feet"), or when the next word can't be part of a name ("lot B to").
      const parts = m[1]!.split(/\s+/);
      const whole = /^(?:[a-z]{1,2}\d{1,3}|\d{1,3}[a-z]{1,2})$/i.test(parts[0]!);
      const n = readLotName(m[1]!) ?? (parts.length > 1 && (whole || !SUPERSCRIPT_WORD.test(parts[1]!)) ? readLotName(parts[0]!) : null);
      return Boolean(n && n.label === lot.label.toUpperCase() && n.sup === lot.sup.toUpperCase());
    });
  };
  const usedIds = new Set([...doc.lots, ...doc.roads, ...doc.adjoining, ...doc.features].map((x) => x.id));
  const newId = (prefix: string) => {
    let n = 1;
    while (usedIds.has(`${prefix}-a${n}`)) n++;
    const id = `${prefix}-a${n}`;
    usedIds.add(id);
    return id;
  };
  const drop = (what: string, why: string) => dropped.push({ what, why });

  /** An entity id from a ref ("L1", "P:12", "selection") or a lot's name ("B1", "lot B1"). */
  const entityOf = (ref: string): string | null => {
    const r = ref.trim();
    if (!r) return null;
    if (r === "selection") return input.selection[0] ?? null;
    if (input.refs[r]) return input.refs[r]!;
    const name = readLotName(r);
    const lot = name ? doc.lots.find((l) => l.label.toUpperCase() === name.label && l.sup.toUpperCase() === name.sup) : null;
    return lot ? `lot:${lot.id}` : null;
  };
  const lotOf = (ref: string): Lot | null => {
    const e = entityOf(ref);
    const id = e?.startsWith("lot:") ? e.slice(4) : e?.startsWith("leg:") ? e.split(":")[1] : null;
    return id ? (doc.lots.find((l) => l.id === id) ?? null) : null;
  };
  /** Point ids from the words or from the points picked on the sheet, in order. */
  const pointsOf = (pq: { from: "words" | "selection" | "none"; quote: string }, what: string, min: number): string[] | null => {
    if (pq.from === "none") {
      drop(what, "No points were said or picked.");
      return null;
    }
    if (pq.from === "selection") {
      const ids = input.selection.filter((e) => e.startsWith("pt:") || e.startsWith("mark:")).map((e) => e.slice(e.indexOf(":") + 1));
      if (ids.length < min) {
        drop(what, min === 1 ? "No point is picked on the sheet. Tap the points first, then say it again." : `It needs at least ${min} points picked on the sheet, in order. Tap them, then say it again.`);
        return null;
      }
      return ids.filter((id) => byId.has(id));
    }
    if (!said(pq.quote)) {
      drop(what, "The points it names aren't in what you said.");
      return null;
    }
    const list = readPointList(pq.quote, known);
    if (!list) {
      drop(what, `"${pq.quote}" doesn't read as a list of point numbers. Say them one by one, or "1 to 5".`);
      return null;
    }
    if (list.unknown.length > 0) {
      drop(what, `${list.unknown.length === 1 ? "Point" : "Points"} ${list.unknown.slice(0, 6).join(", ")} ${list.unknown.length === 1 ? "isn't" : "aren't"} in this project.`);
      return null;
    }
    if (list.ids.length < min) {
      drop(what, `It needs at least ${min} points; ${list.ids.length} ${list.ids.length === 1 ? "was" : "were"} said.`);
      return null;
    }
    return list.ids.map((n) => byNumber.get(n)!.id);
  };

  const limit = OP_LIMIT[input.inputMethod];
  const ops = input.output.ops.slice(0, limit);
  if (input.output.ops.length > limit) drop("The rest of the instruction", `One ${input.inputMethod === "voice" ? "spoken" : "typed"} instruction does at most ${limit} things. Say the rest next.`);
  // Counts as the turn goes, so limits hold across several additions.
  const count = { lots: doc.lots.length, roads: doc.roads.length, adjoining: doc.adjoining.length, features: doc.features.length, notes: doc.notes.length };
  // Lot names as the turn goes, so two new lots can't share one, and a rename can't take another lot's.
  const lotNames = new Set(doc.lots.map((l) => `${l.label.toUpperCase()}|${l.sup.toUpperCase()}`));

  for (const op of ops) {
    const r = checkOne(op);
    if (r) out.push(...(Array.isArray(r) ? r : [r]));
  }

  /** Which words a change of lettering is for: the pieces picked, a kind or several, one thing on the plan, or all of them. */
  function lettersOf(target: string, what: string): { targets: LetterTarget[]; said: string; many: boolean } | null {
    const t = target.trim().toLowerCase();
    const en = scriptOf(instruction) === "en";
    const pieces = (entities: readonly string[]) => [...new Set(entities.map((e) => offsetKeyForEntity(e.replace(/^(?:mark|corner|fp):/, "pt:").replace(/^sym:/, "symw:"))).filter((k) => roleOfKey(k) !== null))];
    const picked = pieces(input.selection);
    // "Make this text bigger" is for the words picked, whatever it was read as: every word only when the words say every one.
    const pointed = en && t === "all" && !saysEvery(instruction) && (picked.length > 0 ? meansPicked(instruction) : pointsAtWords(instruction));
    if (t === "" || t === "selection" || pointed || (t === "text" && (picked.length > 0 || (en && !saysEvery(instruction) && pointsAtWords(instruction))))) {
      if (en && t !== "" && !meansPicked(instruction)) return drop(what, "The words don't say it's for the words picked on the sheet."), null;
      if (picked.length === 0) {
        question ??= { text: PICK_WORDS, choices: [] };
        return null;
      }
      const one = picked.length === 1 ? pieceName(picked[0]!).toLowerCase() : "";
      return { targets: picked.map((key) => ({ kind: "item", key })), said: one ? `the ${one} you picked` : `the ${picked.length} pieces you picked`, many: picked.length > 1 || /s$/.test(one) };
    }
    if (t === "all" || t === "text") {
      // Words that name a kind are about that kind: "all the point numbers" is never every word.
      if (en && (!meansAll(instruction) || namesAKind(instruction))) return drop(what, "The words don't ask for every word on the plan."), null;
      return { targets: [{ kind: "all" }], said: "all the words", many: true };
    }
    const ids = t.split(/\s*[,;]\s*|\s+and\s+/).filter(Boolean);
    const roles = [...new Set(ids.flatMap((id) => rolesOfKind(id.replace(/\s+/g, "-")) ?? []))] as LetterRole[];
    if (roles.length > 0 && ids.every((id) => rolesOfKind(id.replace(/\s+/g, "-")))) {
      // Held to the surveyor's words where they name a kind at all; words of their own for one ("the writing beside the fences") are left to the card.
      if (en && !namesKinds(instruction, roles) && KINDS.some((k) => namesKinds(instruction, k.roles))) return drop(what, `The words don't name ${kindsSaid(roles)}.`), null;
      const said = kindsSaid(roles);
      return { targets: roles.map((role) => ({ kind: "role", role })), said, many: roles.length > 1 || /s$/.test(said) };
    }
    const entity = entityOf(target);
    const key = entity ? pieces([entity])[0] : undefined;
    if (!entity || !key) return drop(what, "Those words aren't on the plan. Tap them on the sheet, then say it again."), null;
    const lot = key.startsWith("lot:") ? doc.lots.find((l) => `lot:${l.id}` === key) : undefined;
    if (lot && !namesLot(lot)) return drop(what, `The words don't name lot ${lotName(lot)}.`), null;
    return { targets: [{ kind: "item", key }], said: lot ? `lot ${lotName(lot)}'s number` : `the ${pieceName(key).toLowerCase()}`, many: false };
  }

  function checkOne(op: AssistOp): PlanOp | PlanOp[] | null {
    // Every change needs its own words in the instruction: a change the surveyor didn't ask for never gets through on another's words.
    if ("quote" in op && !said(op.quote)) {
      drop(WHAT[op.op], "Its words aren't in what you said.");
      return null;
    }
    switch (op.op) {
      case "view": {
        const entities: string[] = [];
        if (op.points.from !== "none") {
          const ids = pointsOf(op.points, "Showing the points", 1);
          if (!ids) return null;
          entities.push(...ids.map((id) => `pt:${id}`));
        } else if (op.target) {
          const e = entityOf(op.target);
          if (!e) {
            drop("Showing it", "That isn't on the plan.");
            return null;
          }
          entities.push(e);
        }
        if ((op.action === "focus" || op.action === "select") && entities.length === 0) {
          drop("Showing it", "Say which lot, road or point, or pick it on the sheet.");
          return null;
        }
        return { kind: "view", action: op.action, entities, quote: op.quote };
      }
      case "history":
        if (scriptOf(op.quote) === "en" && !(op.action === "undo" ? /\b(undo|take (?:(?:it|that|this|the last (?:change|step)) )?back|go back|reverse)\b/i : /\b(redo|again|put (?:it|that) back)\b/i).test(op.quote)) {
          drop(op.action === "undo" ? "Undo" : "Redo", `The words don't say to ${op.action} it.`);
          return null;
        }
        return { kind: "history", action: op.action, quote: op.quote };
      case "set_layer": {
        if (op.layer === "TITLE") {
          drop("The north point and title", "The north point, scale bar and title always print, so they can't be hidden.");
          return null;
        }
        const visible = op.visible === "keep" ? null : op.visible === "on";
        const locked = op.locked === "keep" ? null : op.locked === "on";
        if (visible === null && locked === null) return null;
        if (scriptOf(op.quote) === "en" && !LAYER_WORDS[op.layer].test(op.quote)) return dropped.push({ what: "A layer", why: "The words don't name that layer." }), null;
        return { kind: "layer", layer: op.layer, visible, locked, quote: op.quote };
      }
      case "set_lettering": {
        const what = WHAT.set_lettering;
        const asks = (c: LetterWord) => scriptOf(op.quote) !== "en" || CHANGE_WORDS[c].test(op.quote);
        if (!asks(op.change)) return drop(what, "The words don't ask for that change."), null;
        const land = scriptOf(op.quote) === "en" ? landMeant(op.quote, op.change) : null;
        if (land) {
          question ??= { text: `Do you mean how the ${land.writing} ${/s$/.test(land.writing) ? "are" : "is"} written? Lettering changes nothing on the land.`, choices: [land.say] };
          return null;
        }
        let to = lettersOf(op.target, what);
        if (!to) return null;
        if (to.targets.some((t) => t.kind === "all") && (op.change === "along_line" || op.change === "turn_left" || op.change === "turn_right")) {
          // "The text" with nothing picked is one piece the surveyor has in mind, never the whole sheet on its side. Said of every word, it
          // is for the ones that stand beside lines: the title and the notes have none.
          if (scriptOf(instruction) === "en" && !/\b(?:all|every|whole)\b/i.test(instruction)) {
            question ??= { text: "Which words should turn? Tap them on the sheet and say it again, or choose a kind.", choices: op.change === "along_line" ? ["Turn the boundary notes along the nearest line", "Turn the road names along the nearest line"] : [] };
            return null;
          }
          const beside = ["adjoining", "roads", "words"] as const;
          to = { targets: beside.map((role) => ({ kind: "role", role })), said: kindsSaid([...beside]), many: true };
        }
        const face = op.change === "font" && op.font.trim() && from(op.font, op.quote) ? faceNamed(op.font, doc.lettering) : null;
        const r = letterDo(op.change, op.amount, op.quote, face);
        if (!r.ok) return drop(what, r.why), null;
        return { kind: "letter", targets: to.targets, do: r.do, text: sayDo(r, to.said, to.many), quote: op.quote };
      }
      case "copy_lettering": {
        const what = WHAT.copy_lettering;
        const key = input.selection.map((e) => offsetKeyForEntity(e.replace(/^(?:mark|corner|fp):/, "pt:").replace(/^sym:/, "symw:"))).find((k) => roleOfKey(k) !== null);
        if (!key) {
          question ??= { text: "Which words have the look to copy? Tap them on the sheet, then say it again.", choices: [] };
          return null;
        }
        const to = lettersOf(op.target, what);
        if (!to) return null;
        if (to.targets.some((t) => t.kind === "all")) return drop(what, "Giving every word the height of one would lose the headings. Say which kind of words should look like it."), null;
        const targets = to.targets.filter((t) => t.kind !== "item" || t.key !== key);
        if (targets.length === 0) return drop(what, "Say which other words should look like the ones picked."), null;
        return { kind: "letter_like", from: key, targets, text: `Letter ${to.said} like the ${pieceName(key).toLowerCase()} you picked`, quote: op.quote };
      }
      case "use_lettering": {
        const what = WHAT.use_lettering;
        const styles = input.styles ?? [];
        const named = styleNamed(op.style && from(op.style, op.quote) ? op.style : op.quote, styles) ?? styleNamed(op.quote, styles);
        if (!named) {
          // The style of a plan that isn't saved here is taken from that plan's scan; nothing is made up for it.
          if (/\b(?:plans?|drawings?|scans?|photos?|deeds?)\b/i.test(op.quote) && /\b(?:old(?:er)?|previous|earlier|uploaded|father|his|her|their|like|same|similar|that|this)\b/i.test(op.quote)) return { kind: "letter_open", what: "learn", name: "", quote: op.quote };
          question ??= { text: "Which lettering style? None saved here has that name. One can also be taken from the scan of an old plan.", choices: [...styles.slice(0, 3).map((s) => `Use the lettering style ${s.name}`), "Take the lettering from an old plan"] };
          return null;
        }
        const t = op.target.trim().toLowerCase();
        const about = withoutStyle(instruction, named.name);
        const en = scriptOf(instruction) === "en";
        // Every word takes the style unless the words are for some of them: the ones picked, or a kind, which is asked about when it wasn't read.
        const everyWord = t === "" || t === "all" || t === "text";
        if (everyWord && en && !saysEvery(about) && namesAKind(about)) {
          const kinds = kindsSaid([...new Set(KINDS.filter((k) => k.id !== "words" && namesKinds(about, k.roles)).flatMap((k) => k.roles))]);
          question ??= { text: `Which words should take the style "${named.name}"?`, choices: [`Use the lettering style ${named.name} for ${kinds}`, `Use the lettering style ${named.name} for all the words`] };
          return null;
        }
        const forPicks = everyWord && en && !saysEvery(about) && input.selection.length > 0 && pointsAtWords(about);
        if (everyWord && !forPicks) return { kind: "letter_style", style: { id: named.id, name: named.name }, roles: null, keys: null, text: `Letter the plan in the style "${named.name}"`, quote: op.quote };
        const to = lettersOf(forPicks ? "selection" : op.target, what);
        if (!to) return null;
        const roles = to.targets.flatMap((x) => (x.kind === "role" ? [x.role] : []));
        const keys = to.targets.flatMap((x) => (x.kind === "item" ? [x.key] : []));
        return { kind: "letter_style", style: { id: named.id, name: named.name }, roles: roles.length > 0 ? roles : null, keys: keys.length > 0 ? keys : null, text: `Letter ${to.said} in the style "${named.name}"`, quote: op.quote };
      }
      case "learn_lettering":
        return { kind: "letter_open", what: "learn", name: "", quote: op.quote };
      case "save_lettering":
        return { kind: "letter_open", what: "save", name: op.name.trim() && from(op.name, op.quote) ? op.name.trim().slice(0, 80) : "", quote: op.quote };
      case "move_label": {
        const e = entityOf(op.target);
        if (!e) {
          drop("Moving the label", "Pick the label on the sheet first, or say whose label it is.");
          return null;
        }
        if (scriptOf(op.quote) === "en" && !new RegExp(`\\b${op.direction}\\b`, "i").test(op.quote) && !(op.direction === "back" && /\b(reset|put back|restore)\b/i.test(op.quote)))
          return dropped.push({ what: "Moving the label", why: `The words don't say ${op.direction}.` }), null;
        // Several pieces picked move together, by the same amount, so they keep to one another (stage 371).
        const all = op.target.trim() === "selection" ? [...new Set(input.selection)] : [e];
        if (op.direction === "back") return all.map((entity) => ({ kind: "label_back", entity, quote: op.quote }) as const);
        // How far, when the words say: "5 mm to the left". Never further than a label can be moved.
        const said = amountSaid(op.quote);
        if (said === "unread" || (said?.unit === "mm" && !(said.value > 0 && said.value <= 100))) return drop("Moving the label", "Say how far in millimetres on the paper, up to 100, such as 5 mm."), null;
        const mm = said?.unit === "mm" ? said.value : LABEL_STEP_MM[op.amount];
        const [dx, dy] = op.direction === "left" ? [-mm, 0] : op.direction === "right" ? [mm, 0] : op.direction === "up" ? [0, -mm] : [0, mm];
        return all.map((entity) => ({ kind: "label", entity, dx, dy, quote: op.quote }) as const);
      }
      case "set_sheet": {
        const v = op.value.trim().toLowerCase();
        if (op.setting === "paper") {
          const paper = v === "auto" || v === "automatic" ? "auto" : (["A4", "A3", "A2", "A1"] as const).find((p) => p.toLowerCase() === v);
          if (!paper) return dropped.push({ what: "The paper", why: "Farbaek prints on A4, A3, A2 or A1, or picks the paper itself." }), null;
          // The paper's name must be in the words: "zoom in" never changes it. Written, it isn't a lot's name ("rename lot A1"); said
          // aloud as a recogniser writes it ("a three"), it ends the words or comes before what a paper is ("a one landscape"), never
          // ordinary speech ("a one metre wide road", "a one way arrow").
          const spokenPaper = { A1: "one", A2: "two", A3: "three", A4: "four" }[paper as "A2"];
          const written = `(?<!\\b(?:lot|lots|plot|plots|block|parcel|no\\.?|number)\\s+)(?<![\\p{L}\\p{N}])${paper}(?![\\p{L}\\p{N}])`;
          const said = `(?<![\\p{L}\\p{N}])a ${spokenPaper}(?=\\s*(?:$|[.,;!?)]|(?:paper|sheet|size|page|portrait|landscape|please|instead)\\b))`;
          if (paper === "auto" ? !/\b(auto|automatic|automatically|best)\b/i.test(op.quote) : !new RegExp(`${written}|${said}`, "iu").test(op.quote))
            return dropped.push({ what: "The paper", why: `The words don't name ${paper === "auto" ? "automatic paper" : paper}.` }), null;
          return { kind: "sheet", setting: "paper", value: paper, quote: op.quote };
        }
        if (op.setting === "orientation") {
          if (v !== "portrait" && v !== "landscape") return dropped.push({ what: "The orientation", why: "Say portrait or landscape." }), null;
          if (scriptOf(op.quote) === "en" && !new RegExp(`\\b${v}\\b`, "i").test(op.quote)) return dropped.push({ what: "The orientation", why: `The words don't say ${v}.` }), null;
          return { kind: "sheet", setting: "orientation", value: v, quote: op.quote };
        }
        if (op.setting === "template") {
          if (v !== "classic" && v !== "panel") return dropped.push({ what: "The layout", why: "The layouts are classic and panel." }), null;
          // Laying the whole sheet out again is asked for by name, as a paper size is: never read into "make the title tidier".
          if (scriptOf(op.quote) === "en" && !new RegExp(`\\b${v}\\b`, "i").test(op.quote)) return dropped.push({ what: "The layout", why: `The words don't say ${v}.` }), null;
          return { kind: "sheet", setting: "template", value: v, quote: op.quote };
        }
        const on = ["on", "yes", "true", "show"].includes(v) ? true : ["off", "no", "false", "hide"].includes(v) ? false : null;
        if (on === null) return null;
        if (scriptOf(op.quote) === "en" && !SWITCH_WORDS[op.setting].test(op.quote)) return dropped.push({ what: "The sheet", why: "The words don't name that part of the sheet." }), null;
        return { kind: "sheet", setting: op.setting, value: on, quote: op.quote };
      }
      case "set_number": {
        if (!said(op.quote)) {
          drop("A setting with a number", "The number isn't in what you said.");
          return null;
        }
        if (op.setting === "scale") {
          // A scale is said as one: the word scale or a written ratio. "points 1 to 500" is never a scale.
          if (scriptOf(op.quote) === "en" && !/\bscale\b|(?<![\p{L}\p{N}.])1\s*[:/]\s*\d|^at (?:a scale of )?one (?:is )?to\b/iu.test(op.quote.trim())) {
            drop("The scale", "Say the scale as a scale, such as \"scale 1:500\".");
            return null;
          }
          const s = readScale(op.quote);
          if (!s) {
            drop("The scale", `"${op.quote}" doesn't read as a scale between 1:50 and 1:100,000.`);
            return null;
          }
          return { kind: "number", setting: "scale", value: s.scale, quote: op.quote };
        }
        // Which decimals: the words must say so (perches, seconds or distances), so one setting's number never lands on another.
        const which = op.setting === "perchDecimals" ? /\bperch/i : op.setting === "secondDecimals" ? /\bsecond/i : /\b(distance|length|metre|meter)/i;
        if (scriptOf(op.quote) === "en" && !(/\b(decimal|place|digit)/i.test(op.quote) && which.test(op.quote))) {
          drop("The decimals", "Say which decimals, such as \"two decimals for distances\".");
          return null;
        }
        const n = readNumber(op.quote.replace(/\b(perch(?:es)?|seconds?|distances?|lengths?|met(?:re|er)s?)\b/gi, " "));
        const range = op.setting === "perchDecimals" ? [0, 4] : op.setting === "secondDecimals" ? [0, 2] : [2, 4];
        if (!n || !Number.isInteger(n.value) || n.value < range[0]! || n.value > range[1]!) {
          drop("The decimals", `Say a whole number from ${range[0]} to ${range[1]}.`);
          return null;
        }
        return { kind: "number", setting: op.setting, value: n.value, quote: op.quote };
      }
      case "add_lot": {
        const name = lotNameSaid(op.label, op.quote);
        if (!name) {
          drop("A new lot", "Its name (such as lot B1) isn't clear in what you said.");
          return null;
        }
        const label = `Lot ${name.label}${name.sup}`;
        if (lotNames.has(`${name.label}|${name.sup}`)) {
          drop(label, `${label} is already on the plan. Say "change ${label.toLowerCase()}" to change it.`);
          return null;
        }
        if (count.lots >= MAX.lots) return dropped.push({ what: label, why: `A plan holds ${MAX.lots} lots.` }), null;
        const ids = pointsOf(op.corners, label, 3);
        if (!ids) return null;
        const note = op.note && from(op.note, op.quote) ? op.note.trim().slice(0, MAX.lotNote) : "";
        count.lots++;
        lotNames.add(`${name.label}|${name.sup}`);
        return { kind: "lot_add", lot: { id: newId("lot"), label: name.label, sup: name.sup, points: ids, note }, quote: op.quote };
      }
      case "edit_lot": {
        const lot = lotOf(op.target);
        if (!lot) {
          drop("Changing a lot", "That lot isn't on the plan.");
          return null;
        }
        const what = `Lot ${lotName(lot)}`;
        if (!namesLot(lot)) return dropped.push({ what, why: `The words don't name lot ${lotName(lot)}.` }), null;
        if (op.change === "label") {
          const name = lotNameSaid(op.label, op.quote);
          if (!name) return dropped.push({ what, why: "The new name isn't clear in what you said." }), null;
          const key = `${name.label}|${name.sup}`;
          if (lotNames.has(key) && key !== `${lot.label.toUpperCase()}|${lot.sup.toUpperCase()}`) return dropped.push({ what, why: `Lot ${name.label}${name.sup} is already on the plan.` }), null;
          lotNames.delete(`${lot.label.toUpperCase()}|${lot.sup.toUpperCase()}`);
          lotNames.add(key);
          return { kind: "lot_edit", id: lot.id, label: name.label, sup: name.sup, quote: op.quote };
        }
        if (op.change === "note") {
          if (!from(op.note, op.quote)) return dropped.push({ what, why: "The note isn't in what you said." }), null;
          return { kind: "lot_edit", id: lot.id, note: op.note.trim().slice(0, MAX.lotNote), quote: op.quote };
        }
        const ids = pointsOf(op.corners, what, 3);
        if (!ids) return null;
        return { kind: "lot_edit", id: lot.id, points: ids, quote: op.quote };
      }
      case "add_road": {
        if (count.roads >= MAX.roads) return dropped.push({ what: "A road", why: `A plan holds ${MAX.roads} roads.` }), null;
        const name = op.name && from(op.name, op.quote) ? op.name.trim().slice(0, MAX.roadName) : "";
        const what = name ? `The road ${name}` : "A road";
        const a = pointsOf(op.edgeA, `${what}, one edge`, 2);
        if (!a) return null;
        const b = pointsOf(op.edgeB, `${what}, the other edge`, 2);
        if (!b) return null;
        const text = (t: string) => (t && from(t, op.quote) ? t.trim().slice(0, MAX.direction) : "");
        count.roads++;
        return { kind: "road_add", road: { id: newId("road"), name, edgeA: a, edgeB: b, width: op.width, start: text(op.start), end: text(op.end) }, quote: op.quote };
      }
      case "add_adjoining": {
        if (!from(op.text, op.quote)) {
          drop("An adjoining land", "What it says isn't in what you said.");
          return null;
        }
        const text = op.text.trim().slice(0, MAX.adjoiningText);
        const named = op.lot ? lotOf(op.lot) : null;
        const lot = named && namesLot(named) ? named : doc.lots.length === 1 ? doc.lots[0]! : null;
        if (!lot) return dropped.push({ what: `"${text}"`, why: "Say which lot it adjoins." }), null;
        if (op.side && op.leg.from === "none" && !SIDE_WORDS[op.side].test(op.quote)) return dropped.push({ what: `"${text}"`, why: `The words don't say it's on the ${op.side}.` }), null;
        if (count.adjoining >= MAX.adjoining) return dropped.push({ what: `"${text}"`, why: `A plan holds ${MAX.adjoining} adjoining lands.` }), null;
        let leg: [string, string] | null = null;
        if (op.leg.from !== "none") {
          const ids = pointsOf(op.leg, `"${text}"`, 2);
          if (!ids) return null;
          if (ids.length !== 2 || legIndex(lot, ids[0]!, ids[1]!) < 0) return dropped.push({ what: `"${text}"`, why: `Those two points aren't one leg of lot ${lotName(lot)}.` }), null;
          leg = [ids[0]!, ids[1]!];
        } else if (op.side) {
          const ring = lot.points.map((id) => byId.get(id)).filter((p): p is SurveyPoint => Boolean(p));
          const f = ring.length === lot.points.length ? legFacing(ring, op.side) : null;
          if (!f) return dropped.push({ what: `"${text}"`, why: `No leg of lot ${lotName(lot)} faces ${op.side}.` }), null;
          if ("candidates" in f) {
            // "between 3 and 8", never "from 3 to 8": a tapped answer is read back as the leg's two points, not a range.
            const name = (i: number) => `between ${ring[i]!.pointId} and ${ring[(i + 1) % ring.length]!.pointId}`;
            question = { text: `Two legs of lot ${lotName(lot)} face ${op.side} about equally. Which one does "${text}" adjoin?`, choices: f.candidates.slice(0, 4).map(name) };
            return null;
          }
          leg = [lot.points[f.leg]!, lot.points[(f.leg + 1) % lot.points.length]!];
        } else return dropped.push({ what: `"${text}"`, why: "Say which side it's on (north, east, south or west), or the two points of its leg." }), null;
        count.adjoining++;
        return { kind: "adjoining_add", adjoining: { id: newId("adj"), text, lot: lot.id, from: leg[0], to: leg[1] }, quote: op.quote };
      }
      case "add_feature": {
        if (count.features >= MAX.features) return dropped.push({ what: "A line", why: `A plan holds ${MAX.features} lines.` }), null;
        const ids = pointsOf(op.points, "A line", op.closed ? 3 : 2);
        if (!ids) return null;
        const code = op.code && from(op.code, op.quote) ? op.code.trim().slice(0, MAX.code) : "";
        count.features++;
        return { kind: "feature_add", feature: { id: newId("f"), layer: op.layer, code, closed: op.closed && ids.length >= 3, points: ids }, quote: op.quote };
      }
      case "set_field": {
        const what = `The title's ${op.field}`;
        if (op.field === "previousPlanMine") {
          if (!said(op.quote) || !/\b(my own|mine|i made|i surveyed|by me)\b/i.test(op.quote)) return dropped.push({ what, why: "Say that the earlier plan is your own." }), null;
          return { kind: "field", field: op.field, value: !/\b(?:not|never|neither|nor)\b|n['’]t\b|\bno\b(?!\.?\s*\d)/i.test(op.quote), quote: op.quote };
        }
        if (op.field === "operation") {
          const v = op.quote.toLowerCase();
          const kind = /\bsub ?divi/.test(v) ? "subdivision" : /\bamalgamat/.test(v) ? "amalgamation" : /\bre ?survey/.test(v) ? "resurvey" : null;
          if (!kind || !said(op.quote)) return dropped.push({ what: "The kind of survey", why: "Say resurvey, subdivision or amalgamation." }), null;
          return { kind: "field", field: op.field, value: kind, quote: op.quote };
        }
        if (!from(op.value, op.quote)) {
          drop(what, "That value isn't in what you said, so it wasn't filled in.");
          return null;
        }
        if (DATE_FIELDS.has(op.field)) {
          const iso = readDate(op.value);
          if (!iso) return dropped.push({ what, why: `"${op.value}" isn't a whole date with day, month and year.` }), null;
          return { kind: "field", field: op.field, value: iso, quote: op.quote };
        }
        const max = FIELD_MAX[op.field] ?? 80;
        if (op.value.trim().length > max) return dropped.push({ what, why: `It's longer than ${max} characters.` }), null;
        return { kind: "field", field: op.field, value: op.value.trim(), quote: op.quote };
      }
      case "set_today": {
        const what = TODAY_FIELD_WORDS[op.field];
        // Today is only ever the surveyor's own word: the instruction must say it, in the quote the operation came from.
        if (!said(op.quote) || !TODAY_WORDS.test(op.quote)) return dropped.push({ what, why: "You didn't say today, so no date was filled in." }), null;
        if (!input.today || !/^\d{4}-\d{2}-\d{2}$/.test(input.today) || readDate(input.today) !== input.today) return dropped.push({ what, why: "Today's date isn't known here. Say the date itself." }), null;
        return { kind: "field", field: op.field, value: input.today, quote: op.quote, today: true };
      }
      case "add_note": {
        if (!from(op.text, op.quote)) return dropped.push({ what: "A note", why: "Its words aren't in what you said." }), null;
        if (count.notes >= MAX.notes) return dropped.push({ what: "A note", why: `A plan holds ${MAX.notes} notes.` }), null;
        count.notes++;
        return { kind: "note_add", text: op.text.trim().slice(0, MAX.note), quote: op.quote };
      }
      case "remove": {
        const e = entityOf(op.target);
        const [kind, ...rest] = (e ?? "").split(":");
        const id = rest.join(":");
        const lot = kind === "lot" ? doc.lots.find((l) => l.id === id) : undefined;
        if (lot) return namesLot(lot) ? { kind: "remove", target: "lot", id, quote: op.quote } : (dropped.push({ what: `Removing lot ${lotName(lot)}`, why: `The words don't name lot ${lotName(lot)}.` }), null);
        const road = kind === "road" ? doc.roads.find((r) => r.id === id) : undefined;
        if (road) {
          const named = scriptOf(op.quote) !== "en" || /\b(road|lane|path|street|way|access)\b/i.test(op.quote) || (road.name.trim() !== "" && hasPhrase(op.quote, road.name));
          return named ? { kind: "remove", target: "road", id, quote: op.quote } : (dropped.push({ what: "Removing a road", why: "The words don't name the road." }), null);
        }
        if (kind === "adjoining" && doc.adjoining.some((a) => a.id === id)) return { kind: "remove", target: "adjoining", id, quote: op.quote };
        if (kind === "feature" && doc.features.some((f) => f.id === id)) return { kind: "remove", target: "feature", id, quote: op.quote };
        if (kind === "note" && Number(id) < doc.notes.length) return { kind: "remove", target: "note", index: Number(id), quote: op.quote };
        if (kind === "pt") return dropped.push({ what: "Removing a point", why: "Surveyed points can't be removed: they're the record of the survey." }), null;
        return dropped.push({ what: "Removing it", why: "That isn't on the plan, or can't be removed." }), null;
      }
      case "answer": {
        if (op.topic === "picked") {
          // A point by its number, drawn ones too, then anything else the words name, then what's picked on the sheet.
          const named = /^(?:P:|point |corner |no\.? ?)?([A-Za-z]{0,3}\d[A-Za-z0-9]*'{0,2})$/i.exec(op.target.trim())?.[1]?.toLowerCase();
          const at = named ? (points.find((p) => p.pointId.toLowerCase() === named)?.id ?? (doc.constructed ?? []).flatMap((c) => (c.kind !== "square" && c.name.toLowerCase() === named ? [c.id] : []))[0]) : undefined;
          const entity = at ? `pt:${at}` : op.target.trim() ? entityOf(op.target) : (input.selection[0] ?? null);
          if (op.target.trim() && !entity) return dropped.push({ what: "Looking at it", why: `"${op.target.trim()}" isn't on the plan. Pick it on the sheet, then ask again.` }), null;
          return { kind: "answer", topic: "picked", lotId: null, quote: "", ...(entity ? { entity } : {}) };
        }
        if (op.topic === "code") {
          const said = op.target.trim();
          if (!/^\p{L}[\p{L}\p{N}]{0,11}$/u.test(said) || !writtenIn(instruction, said, 1)) return dropped.push({ what: "What a short form means", why: "Say which one, as the plan writes it." }), null;
          return { kind: "answer", topic: "code", lotId: null, quote: "", code: entryFor(doc.codes, said)?.code ?? said };
        }
        const lot = op.target ? lotOf(op.target) : null;
        return { kind: "answer", topic: op.topic, lotId: lot?.id ?? null, quote: "" };
      }
      case "divide": {
        const named = op.lot ? lotOf(op.lot) : null;
        const lot = named && namesLot(named) ? named : doc.lots.length === 1 ? doc.lots[0]! : null;
        if (!lot) return dropped.push({ what: "Dividing a lot", why: "Say which lot to divide." }), null;
        const halfSize = /\bhalf[\s-]+(?:an?[\s-]+)?(?:acre|rood|perch|hectare)/i.test(instruction) && /half/i.test(op.count);
        const parts = op.count && !halfSize && from(op.count, op.quote) ? readCount(op.count) : null;
        // The values must read whole: one that reads two ways stops the division rather than go missing.
        const read = op.values && from(op.values, op.quote) ? numbersExactly(op.values) : [];
        if (read === null) return dropped.push({ what: `Dividing lot ${lotName(lot)}`, why: `"${op.values}" doesn't read one way only. Say each value on its own.` }), null;
        const values = read.map((n) => n.value).filter((v) => v > 0);
        // "2 lots of 20": a number before "lots" is how many, not a size.
        const counted = [...op.values.matchAll(/(\S+)\s+(?:equal\s+)?(?:lots|parts|shares|plots|blocks)\b/gi)].some((m) => readNumber(m[1]!) !== null);
        if ((parts !== null || counted) && values.length > 0) {
          question = { text: `Should lot ${lotName(lot)} be divided into equal lots, or into lots of the sizes you said?`, choices: ["Equal lots", "The sizes I said"] };
          return null;
        }
        if (op.by === "width" && values.length === 0) {
          question = { text: `How wide should the strip along lot ${lotName(lot)} be? Say it in feet or metres.`, choices: [] };
          return null;
        }
        if (op.by === "area" && parts === null && values.length === 0) {
          question = { text: `Into how many lots should lot ${lotName(lot)} be divided, or what areas?`, choices: [] };
          return null;
        }
        // The unit comes from the words, never from the model alone, and must fit what's divided: a width in feet or metres, an area
        // in perches or square metres.
        const fits = (u: string | null): u is "perch" | "m2" | "m" | "ft" => (op.by === "width" ? u === "m" || u === "ft" : u === "perch" || u === "m2");
        const spoken = unitSaid(op.values) ?? unitSaid(op.quote);
        if (values.length > 0 && !fits(spoken)) {
          question = op.by === "width" ? { text: `Is the width in feet or metres?`, choices: ["feet", "metres"] } : { text: `Are the areas in perches or square metres?`, choices: ["perches", "square metres"] };
          return null;
        }
        const unit = fits(spoken) ? spoken : op.by === "width" ? "m" : "perch";
        let leg: number | null = null;
        if (op.side) {
          const ring = lot.points.map((id) => byId.get(id)).filter((p): p is SurveyPoint => Boolean(p));
          const f = ring.length === lot.points.length ? legFacing(ring, op.side) : null;
          if (f && "leg" in f) leg = f.leg;
          else if (f && "candidates" in f) leg = f.candidates[0]!;
        }
        return { kind: "divide", lotId: lot.id, by: op.by, count: parts, values, unit, lines: op.lines || null, leg, quote: op.quote };
      }
      case "enter_measurements": {
        if (!said(op.quote)) return dropped.push({ what: "Measurements", why: "They aren't in what you said." }), null;
        if (op.mode === "bearings") {
          const r = readLegs(op.quote);
          r.problems.forEach((p) => drop("A leg", p));
          return r.rows.length ? { kind: "measure", mode: "bearings", rows: r.rows, quote: op.quote } : null;
        }
        const r = readCoordinateRows(op.quote);
        r.problems.forEach((p) => drop("A point", p));
        return r.rows.length ? { kind: "measure", mode: "coordinates", rows: r.rows, quote: op.quote } : null;
      }
      case "explain": {
        const shown = explained(op.text, doc, points);
        if (!shown) return dropped.push({ what: "An explanation", why: "It gave a figure or a detail that only the plan may give, so it isn't shown. Ask about your plan, or ask it another way." }), null;
        // Two questions can come back as two explanations: each is kept, a paragraph to itself, as far as there is room.
        if (explain.length + shown.length <= EXPLAIN_MAX * 2) explain = explain ? `${explain}\n${shown}` : shown;
        return null;
      }
      case "ask":
        if (op.question === HOW_PICKED && input.selection.length === 0) question ??= { text: PICK_WORDS, choices: [] };
        if (!question && op.question.trim() && !hasFigure(op.question)) question = { text: op.question.trim().slice(0, 300), choices: op.choices.filter((c) => c.trim() && !hasFigure(c)).slice(0, 4).map((c) => c.trim().slice(0, 80)) };
        return null;
      case "cannot":
        cannot = op.reason;
        return null;
    }
  }

  const say = input.output.say.trim();
  return { say: say && !hasFigure(say) ? say.slice(0, 300) : "", ops: out, dropped, question, cannot, explain };
}
