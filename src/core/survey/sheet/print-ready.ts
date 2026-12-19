/**
 * A plan printed in one press (stage 362, ADR 0370): everything the Print control decides that isn't the browser's to do. What is still
 * open on a plan, each with what to do and where it's fixed; the paper choice it shares with the Sheet tab; how a press goes (the app's
 * own hidden frame, or a new tab); and every sentence the control says.
 *
 * An open check never holds the paper back (stage 369, ADR 0378): the plan prints and downloads at once, with "Not finished" across every
 * page (marked-copy.ts), and the press says what is open. Only a sheet with nothing on it doesn't print.
 *
 * Where a check is fixed is `stepFor`'s answer (exceptions.ts), the one the "needs you" list uses, so both lead the same way. A link
 * always opens the step it names: a step opened by its link is shown in every mode (modes.ts). What changes with the mode is only the
 * words, which never send someone to look for a step their mode's bar doesn't show.
 */
import type { SurveyDocument } from "../document";
import { stepFor, type ExceptionStep } from "../exceptions";
import { stepsFor, type SurveyMode } from "../modes";
import type { Finding } from "../qc";
import type { ComposedSheet } from "./compose";
import { copyPrints } from "./marked-copy";
import { printGuide } from "./print";

// ---- What is still open, and where each is fixed ----------------------------------------------------------------------------------

/** The tabs beside the drawing where an open check is fixed. */
export type FixTab = "sheet" | "selection";

export interface PrintBlocker {
  /** Its place in the list, for a key. */
  id: string;
  code: string;
  /** What's wrong. */
  message: string;
  /** What to do about it. */
  action: string;
  /** The step it's fixed on, and the tab beside the drawing when that's the Plan step. */
  step: ExceptionStep;
  tab: FixTab | null;
  /** The address that opens that step (and tab). */
  href: string;
  /** What the link says. */
  link: string;
  /** What to select on the sheet when the Selected tab is opened for it: null where the check names nothing drawn. */
  entity: string | null;
  /**
   * The surveyor's own word that settles it, where one press can: a lot Farbaek drew from the sketch and doubts. It carries why Farbaek
   * doubts it, which is said before the press, never after.
   */
  confirm: { key: string; label: string; done: string; why: string } | null;
}

/** A lot Farbaek doubts is settled by the surveyor confirming it as drawn (confirmSurveyItemAction), the same press as on its card. */
function confirmOf(f: Finding): PrintBlocker["confirm"] {
  if (f.code !== "LOT_DOUBTED" || !f.target.id) return null;
  return { key: `lot:${f.target.id}`, label: "It's right as drawn", done: "The lot is confirmed as drawn.", why: f.detail ?? "" };
}

/** What a check is about, as the sheet names it for a selection (`lot:<id>`, `pt:<id>`): null where it names nothing drawn. */
export function entityOf(target: Finding["target"]): string | null {
  if (!target.id) return null;
  if (target.kind === "point") return `pt:${target.id}`;
  if (target.kind === "lot" || target.kind === "feature" || target.kind === "road") return `${target.kind}:${target.id}`;
  // A leg is named by its lot and its place in that lot: the lot is what can be selected.
  if (target.kind === "leg") return target.id.includes(":") ? `lot:${target.id.slice(0, target.id.lastIndexOf(":"))}` : null;
  return null;
}

const STEP_NAMES: Record<ExceptionStep, string> = { import: "Import", points: "Points", draft: "Draft", boundary: "Lots", plan: "Plan", settings: "Settings" };

/** What a link opens, said without the step's name: for a mode whose bar doesn't show that step. */
const PLAIN_LINKS: Record<ExceptionStep, string> = {
  import: "Open the import",
  points: "Open the list of points",
  draft: "Open the sketch and its readings",
  boundary: "Open the lots",
  plan: "Open the plan",
  settings: "Open the project's settings",
};

/**
 * Checks whose own words say where they're fixed, where that isn't the step their target would give: a swapped file is imported again,
 * an adjoining land's leg is chosen on the Lots step, a line's points and a strip's source are given beside the drawing.
 */
const FIXED_ON: Record<string, ExceptionStep> = { AXES_LOOK_SWAPPED: "import", ADJOINING_NO_LEG: "boundary", CONSTRUCTED_CORNER_MISPLACED: "plan", STRIP_NO_SOURCE: "plan" };

/** Where one check is fixed. Every check has a place: one nothing else places is fixed beside the drawing, where the plan is changed. */
export function fixPlace(f: Pick<Finding, "code" | "target">): { step: ExceptionStep; tab: FixTab | null } {
  const step = FIXED_ON[f.code] ?? stepFor(f as Finding) ?? "plan";
  if (step !== "plan") return { step, tab: null };
  // The sheet's own settings and fields are on the Sheet tab; a line, a clitch, a strip or a dimension is opened on the Selected tab.
  return { step, tab: f.target.kind === "sheet" || f.target.kind === "field" ? "sheet" : "selection" };
}

/** Whether a mode's bar shows a step once the plan is drawn. */
function shownIn(mode: SurveyMode, step: ExceptionStep): boolean {
  return stepsFor(mode, [{ id: step }], { drawn: true, current: "" }).length > 0;
}

/**
 * The checks that keep the plan's PDF marked "Not finished", each as the Print control and the Export step say it: what's wrong, what to
 * do, and a link to where it's fixed. `base` is the project's own address (/app/survey/<id>).
 */
export function printBlockers(findings: readonly Finding[], opts: { base: string; mode: SurveyMode }): PrintBlocker[] {
  return findings
    .filter((f) => f.blocks.includes("export"))
    .map((f, n) => {
      const { step, tab } = fixPlace(f);
      const link = step === "plan" ? (tab === "sheet" ? "Open the Sheet tab" : "Open the Selected tab") : shownIn(opts.mode, step) ? `Fix it on the ${STEP_NAMES[step]} step` : PLAIN_LINKS[step];
      return { id: `${f.code}:${f.target.id ?? ""}:${n}`, code: f.code, message: f.message, action: f.action, step, tab, href: `${opts.base}?step=${step}${tab ? `&tab=${tab}` : ""}`, link, entity: step === "plan" && tab === "selection" ? entityOf(f.target) : null, confirm: confirmOf(f) };
    });
}

/** How a plan with these open prints: as it is, as a marked copy, or not at all because nothing is on it. */
export type PrintAs = "clean" | "marked" | "nothing";
export const printsAs = (open: readonly Pick<PrintBlocker, "code">[]): PrintAs => (open.length === 0 ? "clean" : copyPrints(open) ? "marked" : "nothing");

/** The line that leads the list, where it stands beside the buttons. */
export function openWords(open: readonly Pick<PrintBlocker, "code">[]): string {
  const n = open.length;
  if (printsAs(open) === "nothing") return "There is nothing on this plan to print yet.";
  return `It prints now, marked "Not finished" on every page. ${n === 1 ? "One check is" : `${n} checks are`} still open:`;
}

/** The line over the list once a marked copy has gone to print or to the downloads. */
export function copyWords(count: number): string {
  return `Every page is marked "Not finished", because ${count === 1 ? "one check is" : `${count} checks are`} still open. Settle ${count === 1 ? "it" : "them"}, and the plan prints without the mark:`;
}

/** Under the drawing: how many are open, and that it prints all the same. */
export function stopsWords(open: readonly Pick<PrintBlocker, "code">[]): string {
  const n = open.length;
  if (printsAs(open) === "nothing") return "There is nothing on this plan to print yet: press Print to see what it needs.";
  return `${n === 1 ? "1 check is" : `${n} checks are`} still open, so it prints marked "Not finished". Press Print to print it now and see ${n === 1 ? "it" : "them"}.`;
}

/** The tab a link asked for (`?tab=sheet`), or null: only a tab a check is fixed on is ever taken from an address. */
export function tabAsked(search: string): FixTab | null {
  const tab = new URLSearchParams(search).get("tab");
  return tab === "sheet" || tab === "selection" ? tab : null;
}

// ---- The paper, shared with the Sheet tab --------------------------------------------------------------------------------------------

export type PaperSetting = SurveyDocument["settings"]["paper"];
export type Orientation = SurveyDocument["settings"]["orientation"];

/** Every paper the Sheet tab offers, in its order. */
export const PAPER_SETTINGS: readonly PaperSetting[] = ["auto", "A4", "A3", "A2", "A1"];
export const ORIENTATIONS: readonly Orientation[] = ["portrait", "landscape"];
export const ORIENTATION_NAMES: Record<Orientation, string> = { portrait: "Portrait", landscape: "Landscape" };

/**
 * A paper as a choice names it. Automatic says the paper it chose, so nobody has to guess what will print: in full in a list, short
 * on a small button (and there only while it's the one chosen: `chosen` is null otherwise).
 */
export function paperName(paper: PaperSetting, chosen: string | null, short = false): string {
  if (paper !== "auto") return paper;
  if (!chosen) return short ? "Auto" : "Automatic";
  return short ? `Auto (${chosen})` : `Automatic (${chosen})`;
}

/**
 * The papers beside Print: automatic, and the two an office printer takes. A plan set to A2 or A1 on the Sheet tab shows that too, so the
 * choice always shows what's set.
 */
export function quickPapers(current: PaperSetting): PaperSetting[] {
  const quick: PaperSetting[] = ["auto", "A4", "A3"];
  return quick.includes(current) ? quick : [...quick, current];
}

/** The one way the paper is set: by the Sheet tab and by the choice beside Print. */
export function setPaper(d: SurveyDocument, paper: PaperSetting): void {
  d.settings.paper = paper;
}

/** The one way the sheet is turned. */
export function setOrientation(d: SurveyDocument, orientation: Orientation): void {
  d.settings.orientation = orientation;
}

/** The sheet as it prints now, in a sentence: "Prints on A4 portrait at 1:500." Said from the sheet as composed, never the raw setting. */
export function sheetNow(sheet: Pick<ComposedSheet, "pages" | "paper" | "scale" | "printCheck">): string {
  return `Prints on ${printGuide(sheet).sheet}.`;
}

// ---- How a press goes ----------------------------------------------------------------------------------------------------------------

/** How long the hidden frame may take to show the PDF before the new tab is used instead. */
export const FRAME_WAIT_MS = 8000;

/** How long a press waits for the plan's unsaved edits to be saved before it gives up and says so: a save that never answers must not hold Print for good. */
export const PREPARE_WAIT_MS = 60_000;

/**
 * The plan's PDF: shown in the browser (to print) or sent as a file to keep. `marked` asks for a plan with checks still open to be made as
 * a marked copy; the server marks it only while it finds one open itself, and refuses an unfinished plan that didn't ask.
 */
export function pdfHref(base: string, version: number, inline: boolean, marked = false): string {
  return `${base}/export/pdf?version=${version}${inline ? "&inline=1" : ""}${marked ? "&unfinished=1" : ""}`;
}

/**
 * Where a press of Print goes first. A touch-first device has no print window a hidden frame can open, so the PDF opens in a tab of
 * its own, where the device's own viewer prints or shares it; so does a browser without frames' print.
 */
export function printWay(env: { touchFirst: boolean }): "frame" | "tab" {
  return env.touchFirst ? "tab" : "frame";
}

/**
 * Whether the server's answer may be shown in the app's own frame: the PDF itself, sent to be shown in place, and said by its own
 * headers to be framed by Farbaek only. Anything else (an older server, a host the exception isn't made for) goes to a new tab.
 */
export function frameable(answer: { status: number; type: string | null; disposition: string | null; policy: string | null; frameOptions: string | null }): boolean {
  if (answer.status !== 200) return false;
  if (!(answer.type ?? "").toLowerCase().startsWith("application/pdf")) return false;
  if (!(answer.disposition ?? "").toLowerCase().startsWith("inline")) return false;
  if ((answer.frameOptions ?? "").trim().toLowerCase() === "deny") return false;
  // Every policy sent must allow the app itself, and one at least must say so.
  const ancestors = (answer.policy ?? "")
    .split(/[;,]/)
    .map((d) => d.trim().toLowerCase())
    .filter((d) => d.startsWith("frame-ancestors"));
  return ancestors.length > 0 && ancestors.every((d) => d === "frame-ancestors 'self'");
}

/** The file's name from the server's answer, kept to plain letters, digits, dots and hyphens; a plain name when it gives none. */
export function fileNameFrom(disposition: string | null): string {
  const name = /filename="([^"]+)"/.exec(disposition ?? "")?.[1]?.replace(/[^A-Za-z0-9._-]+/g, "-") ?? "";
  return /^[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$/.test(name) ? name : "survey-plan.pdf";
}

/** The server's refusal as lines to show: its sentences, without the list marks a plain-text answer carries. */
export function refusalLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^-\s+/, "").trim())
    .filter(Boolean)
    .slice(0, 12);
}

/** What the control says while it works and when a press ends, each a plain sentence. */
export const PRINT_WORDS = {
  saving: "Saving your changes first…",
  preparing: "Getting the plan ready…",
  /** The print window was asked for. A browser doesn't say whether it opened, so the way out is always beside it. */
  asked: "The print window is opening. Choose Actual size or 100%, never Fit to page.",
  /** The frame couldn't be used and a tab opened. */
  tab: "The plan's PDF opened in a new tab. Print it from there, at Actual size or 100%.",
  /** The frame couldn't be used and the browser held the new tab back. */
  held: "The print window couldn't open here. Open the PDF and print it from there, at Actual size or 100%.",
  downloaded: "The PDF is in your downloads.",
  /** Changes made where nothing can be saved, such as on the Sample. */
  leftOut: "What you changed here isn't on it. Nothing is saved here, so it's the plan as it was when you opened it.",
  unreachable: "Farbaek couldn't be reached. Check the connection, then try again.",
  refused: "This plan couldn't be made into a PDF:",
  /** Print pressed on the Export step's card while there is nothing to print: what it needs is already on the card. */
  blockedAbove: "There is nothing on this plan to print yet. What it needs is listed above.",
  confirming: "Saving your answer…",
  /** After the surveyor settled the last check from the list. */
  settled: "Nothing holds the plan's print back now: it prints without the mark.",
  /** A marked copy went from the Export step's card, where the list is already shown. */
  markedAbove: "Every page is marked \"Not finished\": what is still open is listed above.",
  openPdf: "Open the PDF",
} as const;
