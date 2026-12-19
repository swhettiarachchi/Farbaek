/**
 * Ready messages for the drafting assistant (stage 364, ADR 0372): what a surveyor can press instead of typing, and the ones they keep.
 *
 * A message marked `send` goes at once, and every one of them is read by the local rules, so it works with the AI off (messages.test.ts
 * reads each). One marked `finish` is put in the message box for the surveyor to finish, because the value in it is theirs: nothing
 * here ever holds a measurement, a name or a date. What is offered follows the plan as it is.
 */
import { isCopy, fieldText, NEXT_WORDS } from "./proactive";
import type { SurveyDocument } from "../document";

export interface ReadyMessage {
  /** The words sent, or the start of them. */
  words: string;
  /** What the button says, where the words alone wouldn't read well. */
  label: string;
  how: "send" | "finish";
}
export interface ReadyGroup {
  id: "ask" | "old" | "sheet" | "letters" | "plan" | "finish";
  title: string;
  items: ReadyMessage[];
}

export interface ReadyInput {
  doc: SurveyDocument;
  /** An old plan was read into this plan. */
  oldPlan: boolean;
  /** Old plans can be uploaded and read here (stage 366). */
  canReadOld?: boolean;
  approved: boolean;
  readOnly: boolean;
}

const send = (label: string, words: string): ReadyMessage => ({ label, words, how: "send" });
const finish = (label: string, words: string): ReadyMessage => ({ label, words, how: "finish" });

/** The ready messages for the plan as it stands, by what they are for. A group with nothing in it is left out. */
export function readyMessages({ doc, oldPlan, canReadOld = false, approved, readOnly }: ReadyInput): ReadyGroup[] {
  const shown = (layer: keyof SurveyDocument["layers"]) => doc.layers[layer]?.visible !== false;
  const ask: ReadyMessage[] = [
    send("What's still needed?", NEXT_WORDS.approval),
    send("Is it ready to print?", NEXT_WORDS.ready),
    ...(oldPlan ? [send("What's missing from the old plan?", NEXT_WORDS.oldPlan)] : []),
    send("What's the total area?", "what is the total area"),
    ...(doc.lots.length > 1 ? [send("What are the lot areas?", "what are the lot areas")] : []),
    send("Check the points", NEXT_WORDS.points),
    send("What do the checks say?", "what do the checks say"),
    ...(readOnly ? [] : [send("Check my changes", NEXT_WORDS.changes)]),
    send("Look into what I picked", "check the selected point"),
  ];
  // About an old plan: one that isn't here yet is asked for, so these are offered before there is one.
  const old: ReadyMessage[] =
    canReadOld && !readOnly
      ? [
          send("Import everything from the old plan", "import all the details from the old plan"),
          send("Compare the dates in both plans", "compare the dates in both plans"),
          send("Check the boundaries against the old plan", "check the boundaries against the old plan"),
          send("Show what hasn't come across", "show me which information has not been transferred from the old plan"),
          send("Check everything again before printing", "check everything again before printing"),
        ]
      : [];
  const sheet: ReadyMessage[] = [
    send("Show the whole sheet", "show the whole sheet"),
    shown("POINT_NUMBERS") ? send("Hide the point numbers", "hide the point numbers") : send("Show the point numbers", "show the point numbers"),
    shown("DIMENSIONS") ? send("Hide the dimensions", "hide the dimensions") : send("Show the dimensions", "show the dimensions"),
    ...(readOnly
      ? []
      : [
          ...(doc.settings.paper === "A3" ? [send("A4 portrait", "A4 portrait")] : [send("A3 landscape", "A3 landscape")]),
          ...(doc.settings.scale === null ? [] : [send("Automatic scale", "automatic scale")]),
          finish("Scale 1 to …", "scale 1 to "),
        ]),
  ];
  // How words look (stage 371): a kind of words, what's picked, or a whole style.
  const letters: ReadyMessage[] = readOnly
    ? []
    : [
        send("Letter it like a CAD plan", "use the lettering style CAD plan"),
        send("Make the point numbers smaller", "make the point numbers smaller"),
        send("Make the title bigger", "make the title bigger"),
        send("Make the picked words narrower", "make the picked words narrower"),
        send("Turn the picked words along the line", "turn the picked words along the nearest line"),
        ...(canReadOld ? [send("Take the lettering from an old plan", "take the lettering from an old plan")] : []),
        finish("Save this lettering as …", "save this lettering as "),
      ];
  const plan: ReadyMessage[] = readOnly
    ? []
    : [
        // Today's date is for a plan made now. A copy of an old plan carries the old plan's own date.
        ...(!approved && !isCopy(doc) && fieldText(doc, "planDate") === "" ? [send("Add today's date", NEXT_WORDS.today)] : []),
        finish("Plan number …", "plan number "),
        finish("Village …", "village "),
        finish("District …", "district "),
        finish("Previous plan number …", "previous plan number "),
        finish("North by …", "north by "),
        finish("Add a note …", "add a note saying "),
        finish("New lot from points …", "add lot "),
        ...(doc.lots.length > 0 ? [finish("Divide the land into …", "divide the land into ")] : []),
      ];
  const end: ReadyMessage[] = [...(readOnly ? [] : [send("Save the plan", "save"), send("Undo the last step", "undo")]), send("Print the plan", "print the plan"), send("What marks it \"Not finished\"?", NEXT_WORDS.print)];
  const groups: ReadyGroup[] = [
    { id: "ask", title: "Ask about the plan", items: ask },
    { id: "old", title: "Work from an old plan", items: old },
    { id: "sheet", title: "Change how the sheet looks", items: sheet },
    { id: "letters", title: "Change the lettering", items: letters },
    { id: "plan", title: "Fill in or change the plan", items: plan },
    { id: "finish", title: "Finish", items: end },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/** The surveyor's own messages, kept on their device: this many at most, each this long at most. */
export const KEPT_MOST = 12;
export const KEPT_LENGTH = 300;

/** The kept messages with one more, the newest first; the same words are never kept twice. Null when the list is full. */
export function keepMessage(kept: readonly string[], words: string): string[] | null {
  const w = words.trim().slice(0, KEPT_LENGTH);
  if (!w) return [...kept];
  const rest = kept.filter((k) => k.toLowerCase() !== w.toLowerCase());
  return rest.length >= KEPT_MOST ? null : [w, ...rest];
}

/** What was kept on the device, read back: words only, within the limits, whatever else is there. */
export function readKept(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    const w = typeof x === "string" ? x.trim().slice(0, KEPT_LENGTH) : "";
    if (w && out.length < KEPT_MOST && !out.some((k) => k.toLowerCase() === w.toLowerCase())) out.push(w);
  }
  return out;
}
