/**
 * Between the surveyor's words, the list of an old plan's items and the sheet (stage 366, ADR 0374): what a request ticks, which ticks
 * still hold when the plan has changed under them, what is marked on the sheet while they look, and whether the result can be kept.
 */
import { surveyDocumentSchema, type SurveyDocument } from "../document";
import type { OldPlanAsk } from "./ask";
import { GROUP_WORDS, startChoice, type MergeChoice, type MergeGroup, type MergedItem, type MergePlan } from "./merge";

/** Looked at side by side, with nothing chosen. */
export const noChoice = (): MergeChoice => ({ taken: new Map(), mine: new Set(), confirmed: new Set(), edits: {} });

/**
 * What a request does to the choices made so far. Comparing ticks nothing. Bringing a part over ticks what is new and plainly read in
 * that part, beside what was ticked before, and never an item the surveyor said to keep as their plan has it. Null: no choice of theirs
 * yet, so the ticks follow the plan as it stands.
 */
export function choiceFor(plan: MergePlan, had: MergeChoice | null, ask: Pick<OldPlanAsk, "do" | "groups">): MergeChoice | null {
  if (ask.do === "compare") return had ?? noChoice();
  if (!had) return null;
  const taken = new Map(had.taken);
  for (const [key, now] of startChoice(plan, ask.groups).taken) if (!had.mine.has(key)) taken.set(key, now);
  return { ...had, taken };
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
    return key === "codes" || key === "detailsRead.toPlace" ? [] : [key];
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
