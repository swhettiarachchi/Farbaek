/**
 * Between the surveyor's words, the list of an old plan's items and the sheet (stage 366, ADR 0374): what a request ticks, which ticks
 * still hold when the plan has changed under them, what is marked on the sheet while they look, and whether the result can be kept.
 */
import { surveyDocumentSchema, type SurveyDocument } from "../document";
import type { OldPlanAsk } from "./ask";
import type { PlanAs } from "./lines";
import { GROUP_WORDS, startChoice, type MergeChoice, type MergeGroup, type MergedItem, type MergePlan } from "./merge";

/** Looked at side by side, with nothing chosen. */
export const noChoice = (): MergeChoice => ({ taken: new Map(), mine: new Set(), confirmed: new Set(), edits: {} });

/**
 * What a request does to the choices made so far. Comparing ticks nothing. Bringing a part over ticks what is new and plainly read in
 * that part, beside what was ticked before, and never an item the surveyor said to keep as their plan has it. One they took the tick off
 * stays off when everything is asked for, and is ticked when its own part is asked for by name. Null: no choice of theirs yet, so the
 * ticks follow the plan as it stands.
 */
export function choiceFor(plan: MergePlan, had: MergeChoice | null, ask: Pick<OldPlanAsk, "do" | "groups">): MergeChoice | null {
  if (ask.do === "compare") return had ?? noChoice();
  if (!had) return null;
  const taken = new Map(had.taken);
  const off = new Set(had.off);
  for (const [key, now] of startChoice(plan, ask.groups).taken) {
    if (had.mine.has(key) || (ask.groups === null && off.has(key))) continue;
    taken.set(key, now);
    off.delete(key);
  }
  return { ...had, taken, off };
}

/**
 * The choices once the surveyor says their plan is something else beside the old one. Its own ticks to start with; and what they had
 * ticked, unticked, kept, checked or put right stands wherever the two lists ask the same thing: the same words from the old plan, over
 * the same words on theirs.
 */
export function choiceAs(from: MergePlan, to: MergePlan, had: MergeChoice | null, groups: readonly MergeGroup[] | null, as: PlanAs): MergeChoice {
  const start = startChoice(to, groups);
  if (!had) return { ...start, as };
  const was = new Map(from.items.map((i) => [i.key, i]));
  const alike = new Set(to.items.filter((i) => was.get(i.key)?.old === i.old && was.get(i.key)?.now === i.now && was.get(i.key)?.take === i.take).map((i) => i.key));
  const keep = (s: ReadonlySet<string> | undefined) => new Set([...(s ?? [])].filter((k) => alike.has(k)));
  const [mine, off] = [keep(had.mine), keep(had.off)];
  const taken = new Map([...start.taken, ...[...had.taken].filter(([k]) => alike.has(k))].filter(([k]) => !mine.has(k) && !off.has(k)));
  return { as, taken, mine, off, confirmed: keep(had.confirmed), edits: Object.fromEntries(Object.entries(had.edits).filter(([k]) => alike.has(k))) };
}

/** The choice with one thing settled: to be put on, to stay as the plan has it, or neither. */
export function choose(choice: MergeChoice, items: readonly Pick<MergePlan["items"][number], "key" | "now">[], what: "take" | "mine" | "none"): MergeChoice {
  const next = { ...choice, taken: new Map(choice.taken), mine: new Set(choice.mine), off: new Set(choice.off) };
  for (const i of items) {
    next.taken.delete(i.key);
    next.mine.delete(i.key);
    next.off.delete(i.key);
    // What the plan had when it was chosen goes with the choice, so a later edit of the plan is never written over.
    if (what === "take") next.taken.set(i.key, i.now);
    else if (what === "mine") next.mine.add(i.key);
    else next.off.add(i.key);
  }
  return next;
}

/** The ticks of some parts alone, to put on now, and the others, which stay in hand. */
export function partOfChoice(plan: MergePlan, choice: MergeChoice, groups: readonly MergeGroup[]): { now: MergeChoice; rest: MergeChoice } {
  const of = new Map(plan.items.map((i) => [i.key, i.group]));
  const [inside, outside] = [new Map<string, string>(), new Map<string, string>()];
  for (const [k, v] of choice.taken) (of.has(k) && groups.includes(of.get(k)!) ? inside : outside).set(k, v);
  return { now: { ...choice, taken: inside }, rest: { ...choice, taken: outside } };
}

/** The first few by name. One that holds a comma of its own ("side 5 to 6" doesn't, "on the north, beside 4 to 5" does) parts the list with semicolons. */
const listed = (names: readonly string[], most = 4) => `${names.slice(0, most).join(names.slice(0, most).some((n) => n.includes(",")) && names.length > 1 ? "; " : ", ")}${names.length > most ? ` and ${names.length - most} more` : ""}`;

/** The answer to what was asked, a sentence or two for each part: how much of the old plan's is on this one, and which isn't. */
export function partAnswers(plan: MergePlan, groups: readonly MergeGroup[]): string[] {
  return groups.map((g) => {
    const name = GROUP_WORDS[g];
    const all = plan.items.filter((i) => i.group === g);
    const items = all.filter((i) => i.category !== "not_applicable");
    if (items.length === 0) return all.length > 0 ? `${name}: what the old plan gives isn't for this plan.` : `${name}: none could be read on the old plan.`;
    // A note has no name but its own words.
    const nameOf = (i: (typeof items)[number]) => (g === "notes" ? `"${i.old.length > 40 ? `${i.old.slice(0, 38).trimEnd()}…` : i.old}"` : i.label);
    const of = (c: (typeof items)[number]["category"]) => items.filter((i) => i.category === c).map(nameOf);
    const [same, differs, fresh, look] = [of("same"), of("differs"), of("new"), of("unclear")];
    const n = items.length;
    const measures = g === "measures";
    const agree = measures ? "with your survey" : "on yours too";
    const said =
      same.length === n
        ? n === 1
          ? `the one on the old plan ${measures ? `agrees ${agree}` : `is ${agree}`}.`
          : `${n === 2 ? "both" : `all ${n}`} on the old plan ${measures ? `agree ${agree}` : `are ${agree}`}.`
        : [
            same.length === 0 ? (measures ? `none of the ${n} on the old plan could be matched to a side that agrees.` : n === 1 ? "the one on the old plan isn't on yours as it is there." : `none of the ${n} on the old plan is on yours as it is there.`) : `${same.length} of ${n} on the old plan ${measures ? (same.length === 1 ? "agrees" : "agree") : same.length === 1 ? "is" : "are"} ${agree}.`,
            differs.length > 0 ? `Different: ${listed(differs)}.` : "",
            fresh.length > 0 ? `Not on yours yet: ${listed(fresh)}.` : "",
            look.length > 0 ? `To look at: ${listed(look)}.` : "",
            measures && differs.length > 0 ? "Old figures are never written over your survey's." : "",
          ]
            .filter(Boolean)
            .join(" ");
    return `${name}: ${said}`;
  });
}

/** The choices that still hold. One made when the plan said something else there is taken off, so the surveyor sees it and chooses again. */
export function choiceNow(plan: MergePlan, choice: MergeChoice): MergeChoice {
  const now = new Map(plan.items.filter((i) => i.take).map((i) => [i.key, i.now]));
  const taken = new Map([...choice.taken].filter(([key, was]) => now.get(key) === was));
  return taken.size === choice.taken.size ? choice : { ...choice, taken };
}

/** What to mark on the sheet for the things put on: the item, or the words of the title they were put in. */
export function importMarks(doc: SurveyDocument, put: readonly Pick<MergedItem, "key" | "now">[]): string[] {
  const marks = put.flatMap(({ key, now }) => {
    if (key === "notes") return doc.notes.flatMap((n, i) => (n === now ? [`note:${i}`] : []));
    if (key === "settings.scale") return ["scale"];
    return key === "codes" || key.startsWith("detailsRead.") ? [] : [key];
  });
  return [...new Set(marks)];
}

/** The most a plan's record may hold, as the database keeps it (512 KB), with room for the save's own marks. */
const PLAN_BYTES = 500_000;

/** Why a plan with the old plan's details on it couldn't be kept, or null. Checked before anything is changed, so nothing is half done. */
export function cantKeep(doc: SurveyDocument): string | null {
  if (!surveyDocumentSchema.safeParse(doc).success) return "With these on it the plan wouldn't pass its own checks, so nothing was put on. Try fewer of them, or leave out the one you changed last.";
  if (new TextEncoder().encode(JSON.stringify(doc)).length > PLAN_BYTES) return "With these on it the plan would be too large to save, so nothing was put on. Try fewer of them.";
  return null;
}
