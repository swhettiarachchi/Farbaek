"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { confirmSurveyItemAction } from "@/app/app/survey/actions";
import { ArrowClockwiseIcon, ArrowRightIcon, ArrowUpRightIcon, CheckCircleIcon, DownloadSimpleIcon, PrinterIcon, WarningCircleIcon, XIcon } from "@/components/icons";
import { buttonClasses } from "@/components/ui/button";
import { SURVEY_MODE_COOKIE, parseMode, type SurveyMode } from "@/core/survey/modes";
import {
  FRAME_WAIT_MS,
  ORIENTATION_NAMES,
  PREPARE_WAIT_MS,
  PRINT_WORDS,
  copyWords,
  fileNameFrom,
  frameable,
  openWords,
  paperName,
  pdfHref,
  printWay,
  printsAs,
  quickPapers,
  refusalLines,
  tabAsked,
  type FixTab,
  type Orientation,
  type PaperSetting,
  type PrintBlocker,
} from "@/core/survey/sheet/print-ready";

/**
 * Print and Download PDF for a survey plan (stage 362, ADR 0370): one press each, on the Plan step's toolbar and the Export step's
 * card.
 *
 * Print loads the plan's PDF in a hidden frame of the app's own and asks that frame to print, so the browser's print window opens
 * over the plan with nothing to find in a viewer first. Where that can't be done (a touch-first device, a server that doesn't let
 * the PDF be framed, a frame that doesn't load in time, a browser that refuses), the PDF opens in a new tab and one line says so.
 * A plan with checks still open prints and downloads just the same (stage 369, ADR 0378): the server marks every page "Not finished", and
 * the press lists what is open, each with what to do, a link to where it's fixed and, for a lot only Farbaek doubts, the surveyor's own
 * word in one press. Only a plan with nothing on it doesn't print. Everything it decides and says is in print-ready.ts, with its tests;
 * this file is the browser's part.
 *
 * What a press is doing and what it said are kept outside React, for the page: the Plan step's editor starts afresh when a version
 * is saved, which a press of Print with unsaved edits does, and the line it said (and the frame that is printing) must outlast that.
 */

type Phase = "saving" | "preparing" | "blocked" | "asked" | "tab" | "held" | "downloaded" | "refused" | "unreachable" | "confirming" | "settled" | "notSettled";

interface Said {
  /** The project it's about, so another project's page shows nothing of it. */
  base: string;
  phase: Phase;
  /** The server's own reasons, when it refused. */
  lines: string[];
  /** The PDF's address, where the person may need to open it themselves. */
  href: string | null;
  /** The version a finished press was about: its line and its link are shown only while that is the version on the screen. */
  version?: number;
  /** What went was a copy marked "Not finished": what is still open is listed with the line. */
  marked?: boolean;
}

let said: Said | null = null;
let fade: number | undefined;
const listeners = new Set<() => void>();

function say(next: Said | null): void {
  window.clearTimeout(fade);
  said = next;
  // What went as asked steps aside by itself; anything to read or act on stays until it's closed.
  const after = next?.marked ? 0 : next?.phase === "asked" ? 20_000 : next?.phase === "downloaded" ? 8_000 : 0;
  if (after) fade = window.setTimeout(() => (said === next ? say(null) : undefined), after);
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

const noSubscribe = () => () => {};

/** Express, Professional or Manual CAD, as this person chose (a cookie their browser wrote): Express until the page has loaded. */
export function useSurveyMode(): SurveyMode {
  return useSyncExternalStore(
    noSubscribe,
    () => parseMode(new RegExp(`(?:^|;\\s*)${SURVEY_MODE_COOKIE}=([a-z]+)`).exec(document.cookie)?.[1]),
    () => "express" as const,
  );
}

// ---- The press, for other parts of the page ------------------------------------------------------------------------------------

let pressPrint: (() => boolean) | null = null;
let pressDownload: (() => boolean) | null = null;

/** What a press did: "busy" when the plan is still being saved or made ready from an earlier one, null when no control is on the page. */
export type Pressed = "pressed" | "busy" | null;

/**
 * Presses Print as a person would: the unsaved edits are saved first, then the print window opens, on a copy marked "Not finished" while
 * a check is open. Call it straight from a press (a click handler), never after
 * waiting for something: a browser lets a print window or a tab open only while it's handling the person's own press.
 */
export function startPrint(): Pressed {
  return pressPrint ? (pressPrint() ? "pressed" : "busy") : null;
}

/** Presses Download PDF as a person would. */
export function startDownload(): Pressed {
  return pressDownload ? (pressDownload() ? "pressed" : "busy") : null;
}

/** The control on the page offers its two presses, and takes them back when it leaves. */
function offer(print: () => boolean, download: () => boolean): () => void {
  pressPrint = print;
  pressDownload = download;
  return () => {
    if (pressPrint === print) pressPrint = null;
    if (pressDownload === download) pressDownload = null;
  };
}

// ---- The browser's part ---------------------------------------------------------------------------------------------------------

/** The one hidden frame a PDF prints from. It stays until the next press: taken away sooner, it would close the print window. */
let frame: HTMLIFrameElement | null = null;

function dropFrame(): void {
  frame?.remove();
  frame = null;
}

/** The Print button a press came from, by its mark: the editor may have started afresh (a save) since the press. */
const pressed = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-print-press]");

/** Loads the PDF in a hidden frame of the app's own and asks it to print. False when that couldn't be done here. */
function printInFrame(href: string): Promise<boolean> {
  return new Promise((resolve) => {
    dropFrame();
    const el = document.createElement("iframe");
    frame = el;
    let over = false;
    const done = (ok: boolean) => {
      if (over) return;
      over = true;
      window.clearTimeout(timer);
      if (!ok && frame === el) dropFrame();
      resolve(ok);
    };
    const timer = window.setTimeout(() => done(false), FRAME_WAIT_MS);
    el.setAttribute("aria-hidden", "true");
    el.tabIndex = -1;
    el.title = "The plan's PDF, for printing";
    // Out of sight but laid out: a frame that isn't laid out at all never loads its PDF.
    el.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    el.addEventListener("load", () => {
      window.clearTimeout(timer);
      const print = () => {
        try {
          // A refusal says nobody may frame it, so the browser shows its own blank page there instead: asking that to print throws.
          const inside = el.contentWindow;
          if (!inside) return done(false);
          inside.focus();
          inside.print();
          done(true);
          // The frame is out of sight, and the keyboard must not stay in it: once the print window has been asked for, the place
          // goes back to the Print button, which is where it returns when the window closes.
          window.setTimeout(() => (document.activeElement === el ? pressed()?.focus({ preventScroll: true }) : undefined), 1000);
        } catch {
          done(false);
        }
      };
      // Firefox's own viewer is still drawing the page when its frame says it has loaded: asked at once, it prints a blank sheet.
      if (navigator.userAgent.includes("Firefox/")) window.setTimeout(print, 1000);
      else print();
    });
    el.addEventListener("error", () => done(false));
    el.src = href;
    document.body.appendChild(el);
  });
}

type Ready = { is: "ready"; frame: boolean } | { is: "refused"; lines: string[] } | { is: "unreachable" };

/**
 * Asks for the PDF's headers first. The server makes the file for this ask and keeps it, so the frame or the tab that asks next is
 * given it at once; and a refusal is read here as its plain reasons, never loaded into the frame and printed.
 */
async function ask(href: string): Promise<Ready> {
  try {
    const head = await fetch(href, { method: "HEAD", headers: { accept: "application/pdf" }, cache: "no-store" });
    if (head.ok) {
      return {
        is: "ready",
        frame: frameable({
          status: head.status,
          type: head.headers.get("content-type"),
          disposition: head.headers.get("content-disposition"),
          policy: head.headers.get("content-security-policy"),
          frameOptions: head.headers.get("x-frame-options"),
        }),
      };
    }
    const why = await fetch(href, { headers: { accept: "text/plain" }, cache: "no-store" });
    return why.ok ? { is: "ready", frame: false } : { is: "refused", lines: refusalLines(await why.text()) };
  } catch {
    return { is: "unreachable" };
  }
}

/** A tab opened while the press is being handled, to be sent to the PDF once it's ready. Null when the browser held it back. */
function openTab(href = "about:blank"): Window | null {
  const tab = window.open(href, "_blank");
  // The PDF is Farbaek's own page, but nothing opened from here needs a way back to this one.
  if (tab) tab.opener = null;
  return tab;
}

interface Job {
  base: string;
  version: number;
  unsaved: boolean;
  /** Checks are open, so a copy marked "Not finished" is asked for. */
  marked: boolean;
  prepare?: () => Promise<number | null>;
  settled?: (saved: boolean) => void;
}

/** `way` is how a print goes (print-ready.ts); `tab` is the tab opened for it at the press, when it goes by a tab and the browser let one open. */
async function run(job: Job, doing: "print" | "download", way: "frame" | "tab", tab: Window | null): Promise<void> {
  const tell = (phase: Phase, more: Partial<Said> = {}) => say({ base: job.base, phase, lines: [], href: null, ...more });
  let version = job.version;
  try {
    if (job.prepare) {
      tell(job.unsaved ? "saving" : "preparing");
      // A save that takes this long is said to, rather than left as "Saving": the buttons come back when its request ends.
      const prepared = job.prepare();
      const ready = await Promise.race([prepared, new Promise<"late">((resolve) => window.setTimeout(() => resolve("late"), PREPARE_WAIT_MS))]);
      if (ready === "late") {
        tab?.close();
        // The save may land after all. The page catches up with it then: left on the version before, its next save would be refused.
        void prepared.then(
          (late) => {
            if (late === null) return;
            if (said?.base === job.base && said.phase === "unreachable") say(null);
            job.settled?.(late !== job.version);
          },
          () => undefined,
        );
        return tell("unreachable");
      }
      // The plan couldn't be saved: the editor says why, and nothing is printed from an older version.
      if (ready === null) {
        tab?.close();
        return say(null);
      }
      version = ready;
    }
    tell("preparing");
    // What a finished press says is about this version, and steps aside once another is on the screen.
    const end = (phase: Phase, more: Partial<Said> = {}) => tell(phase, { ...more, version, marked: job.marked && phase !== "refused" });
    if (doing === "download") {
      const href = pdfHref(job.base, version, false, job.marked);
      const file = await fetch(href, { headers: { accept: "application/pdf" }, cache: "no-store" });
      if (!file.ok) end("refused", { lines: refusalLines(await file.text()) });
      // Not the PDF (signed out, say): the address itself is opened, and says what it has to say.
      else if (!(file.headers.get("content-type") ?? "").startsWith("application/pdf")) window.location.assign(href);
      else {
        const url = URL.createObjectURL(await file.blob());
        const a = document.createElement("a");
        a.href = url;
        a.download = fileNameFrom(file.headers.get("content-disposition"));
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        end("downloaded");
      }
    } else {
      const href = pdfHref(job.base, version, true, job.marked);
      const ready = await ask(href);
      if (ready.is !== "ready") {
        tab?.close();
        if (ready.is === "refused") end("refused", { lines: ready.lines });
        else tell("unreachable");
      } else if (tab) {
        tab.location.replace(href);
        end("tab", { href });
      } else if (way === "tab") {
        // A touch-first device whose browser held the tab back: the line carries the link, pressed by the person themselves.
        end("held", { href });
      } else if (ready.frame && (await printInFrame(href))) {
        end("asked", { href });
      } else {
        // The press was a while ago by now, so the browser may hold the tab back: then the line carries the link.
        end(openTab(href) ? "tab" : "held", { href });
      }
    }
  } catch {
    tab?.close();
    tell("unreachable");
  }
  job.settled?.(version !== job.version);
}

// ---- The control ---------------------------------------------------------------------------------------------------------------

export interface PaperChoice {
  /** What the plan is set to. */
  setting: PaperSetting;
  orientation: Orientation;
  /** The paper the sheet is on now: what Automatic chose. */
  chosen: string;
  /** The sheet as it prints now, in a sentence (print-ready.ts). */
  now: string;
  set: (paper: PaperSetting) => void;
  turn: (orientation: Orientation) => void;
}

export interface PrintPlanProps {
  /** The project's own address: /app/survey/<id>. */
  base: string;
  /** The saved version the PDF is made from. */
  version: number;
  /** The checks still open, from the plan as it stands on this screen (print-ready.ts): while there is one, the PDF is marked. */
  blockers: readonly PrintBlocker[];
  /** This person can settle a check from the list with their own word: not on the Sample, nor for someone who only looks. */
  canSettle?: boolean;
  /** In a row of tools: the short form, and what it says opens over the page below, never pushing the drawing down. */
  toolbar?: boolean;
  /** The plan has edits that aren't saved: a press saves them first. */
  unsaved?: boolean;
  /** Changes made where nothing can be saved (the Sample): the PDF is made from the plan as it's kept, so they aren't in it, and that is said. */
  leftOut?: boolean;
  /** Something else is being saved: the buttons wait for it. */
  wait?: boolean;
  /** Saves what isn't saved and gives the version to print, or null when it couldn't (the editor says why). */
  prepare?: () => Promise<number | null>;
  /** Runs when a press is over; `saved` says a version was saved for it. */
  settled?: (saved: boolean) => void;
  /**
   * Takes the person to where a check is fixed, for a page that can do that itself (the editor saves first, or only turns to a tab).
   * Without it each check carries a plain link.
   */
  onFix?: (blocker: PrintBlocker) => void;
  /** Opens the tab a link asked for (`?tab=sheet`), once. */
  openTab?: (tab: FixTab) => void;
  /** The paper, to change beside Print (the Plan step). */
  paper?: PaperChoice;
}

const LINK = "inline-flex min-h-10 w-fit items-center gap-1 font-medium text-accent underline-offset-2 hover:underline pointer-coarse:min-h-11";

export function PrintPlan({ base, version, blockers, canSettle = false, toolbar = false, unsaved = false, leftOut = false, wait = false, prepare, settled, onFix, openTab: showTab, paper }: PrintPlanProps) {
  const all = useSyncExternalStore(
    subscribe,
    () => said,
    () => null,
  );
  // A finished press's line is about one version: a plan saved again since shows nothing of it, least of all a link to the older PDF.
  const mine = all && all.base === base && (all.version === undefined || all.version === version) ? all : null;
  const busy = mine?.phase === "saving" || mine?.phase === "preparing" || mine?.phase === "confirming";
  const router = useRouter();
  const prints = printsAs(blockers);
  const open = blockers.length > 0;
  const blocked = prints === "nothing";
  const marked = prints === "marked";
  const nowId = useId();
  const list = useRef<HTMLDivElement>(null);

  /** False when an earlier press, or a save, is still being seen to: nothing was started. */
  const start = (doing: "print" | "download"): boolean => {
    if (busy || wait) return false;
    if (blocked) {
      // Nothing is asked of the server for a plan with nothing on it.
      say({ base, phase: "blocked", lines: [], href: null });
      // On the card the list is already there: the press takes the person to it, and a line under the buttons says where it is.
      if (!toolbar) {
        list.current?.scrollIntoView({ block: "nearest" });
        list.current?.focus({ preventScroll: true });
      }
      return true;
    }
    // A touch-first device prints from its own viewer, in a tab that has to be opened now, while the press is being handled.
    const way = printWay({ touchFirst: window.matchMedia("(pointer: coarse)").matches });
    const tab = doing === "print" && way === "tab" ? openTab() : null;
    void run({ base, version, unsaved, marked, prepare, settled }, doing, way, tab);
    return true;
  };

  /** The surveyor's own word that a lot Farbaek doubts is right as drawn: saved as a version of its own, as on the lot's card. */
  const settle = async (b: PrintBlocker) => {
    if (!b.confirm || busy || wait) return;
    const tell = (phase: Phase, more: Partial<Said> = {}) => say({ base, phase, lines: [], href: null, ...more });
    tell("confirming");
    const at = prepare ? await prepare().catch(() => null) : version;
    // The edits couldn't be saved: the editor says why, and nothing is confirmed on an older version.
    if (at === null) return say(null);
    const projectId = base.split("/").pop() ?? "";
    const r = await confirmSurveyItemAction({ projectId, baseVersion: at, key: b.confirm.key, confirmed: true }).catch(() => ({ status: "error" as const, message: "Farbaek couldn't be reached, or was updated while this page was open. Reload the page, then confirm it again.", version: undefined }));
    if (r.status === "done" && r.version) tell("settled", { lines: [b.confirm.done], version: r.version });
    else tell("notSettled", { lines: [r.status === "error" ? r.message : "Reload the page, then confirm it again."], version: at });
    router.refresh();
  };
  const onPrint = () => start("print");
  const onDownload = () => start("download");

  // The same press, for another part of the page (the assistant's own Print button).
  useEffect(() => offer(onPrint, onDownload));

  // A link from another step names the tab its check is fixed on. It is opened once, then leaves the address, so the editor starting
  // afresh after a save doesn't turn back to it.
  useEffect(() => {
    if (!showTab) return;
    const tab = tabAsked(window.location.search);
    if (!tab) return;
    showTab(tab);
    const url = new URL(window.location.href);
    url.searchParams.delete("tab");
    window.history.replaceState(null, "", url);
  }, [showTab]);

  // Over the sheet and the assistant, a line about what has gone steps aside as soon as the person goes on: a press anywhere else, words
  // typed, or Escape. One that failed, or that holds the only link to the PDF, stays until it's closed.
  const noteRef = useRef<HTMLDivElement>(null);
  const passing = toolbar && (mine?.phase === "asked" || mine?.phase === "tab" || mine?.phase === "downloaded" || mine?.phase === "blocked" || mine?.phase === "settled");
  useEffect(() => {
    if (!passing) return;
    const onward = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target instanceof Node && noteRef.current?.contains(e.target))) say(null);
    };
    const on = ["pointerdown", "input", "keydown"] as const;
    for (const name of on) document.addEventListener(name, onward);
    return () => {
      for (const name of on) document.removeEventListener(name, onward);
    };
  }, [passing]);

  const download = (e: MouseEvent<HTMLAnchorElement>) => {
    // A press with a key held, or another mouse button, is the browser's own (a new tab, a saved link).
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onDownload();
  };
  const way = (b: PrintBlocker): ReactNode => {
    const inside = (
      <>
        {b.link}
        <ArrowRightIcon size={14} weight="bold" aria-hidden />
      </>
    );
    if (!onFix) {
      return (
        <Link href={b.href} className={LINK}>
          {inside}
        </Link>
      );
    }
    return (
      <button
        type="button"
        onClick={() => {
          say(null);
          onFix(b);
        }}
        className={LINK}
      >
        {inside}
      </button>
    );
  };

  const stops = (
    <ul className="grid gap-3">
      {blockers.map((b) => (
        <li key={b.id} className="grid gap-0.5 text-sm">
          <span className="text-ink">{b.message}</span>
          {b.confirm?.why ? <span className="text-ink-2">{b.confirm.why}</span> : null}
          <span className="text-ink-2">{b.action}</span>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {way(b)}
            {b.confirm && canSettle ? (
              <button type="button" onClick={() => void settle(b)} disabled={busy || wait} className={buttonClasses("secondary", "sm")}>
                <CheckCircleIcon size={16} weight="bold" aria-hidden />
                {b.confirm.label}
              </button>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );

  const openPdf = mine?.href ? (
    <a href={mine.href} target="_blank" rel="noopener" className={LINK}>
      {PRINT_WORDS.openPdf}
      <ArrowUpRightIcon size={14} weight="bold" aria-hidden />
    </a>
  ) : null;

  // What the last press said. On the card a blocked plan's list is always there, so the press says only where it is.
  const phase = mine && !(mine.phase === "blocked" && !blocked) ? mine.phase : null;
  const failed = phase === "refused" || phase === "unreachable" || phase === "notSettled";
  // A marked copy went: the line says so, and what is still open is under it (on the card, the list is already above).
  const copied = mine?.marked === true && open && (phase === "asked" || phase === "tab" || phase === "held" || phase === "downloaded");
  const words =
    phase === "saving" ? PRINT_WORDS.saving : phase === "preparing" ? PRINT_WORDS.preparing : phase === "asked" ? PRINT_WORDS.asked : phase === "tab" ? PRINT_WORDS.tab : phase === "held" ? PRINT_WORDS.held : phase === "downloaded" ? PRINT_WORDS.downloaded : phase === "refused" ? PRINT_WORDS.refused : phase === "unreachable" ? PRINT_WORDS.unreachable : phase === "confirming" ? PRINT_WORDS.confirming : phase === "settled" || phase === "notSettled" ? (mine?.lines[0] ?? null) : phase === "blocked" ? (toolbar ? openWords(blockers) : PRINT_WORDS.blockedAbove) : null;
  const note =
    phase && words ? (
      <div
        ref={noteRef}
        role={failed || phase === "held" ? "alert" : "status"}
        className={
          toolbar
            ? // Over the drawing, under the tools: a line appearing above the drawing would move it under the next tap.
              "absolute left-4 right-4 top-full z-30 mt-1 grid max-h-[min(70vh,30rem)] gap-2 overflow-y-auto rounded-md bg-surface p-4 pr-12 shadow-e2 ring-1 ring-line sm:left-auto sm:right-6 sm:w-[26rem] lg:right-0"
            : "relative grid gap-2 rounded-md bg-canvas-2 p-4 pr-12 ring-1 ring-line"
        }
      >
        <p className={`flex items-start gap-2 text-sm ${failed ? "text-failed" : phase === "blocked" ? "font-medium text-ink" : "text-ink-2"}`}>
          {failed ? <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden /> : null}
          {words}
        </p>
        {phase === "refused" && mine && mine.lines.length > 0 ? (
          <ul className="grid list-disc gap-1 pl-5 text-sm text-ink">
            {mine.lines.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        ) : null}
        {phase === "settled" ? (
          <div className="grid gap-2">
            <p className="text-sm text-ink-2">{open ? `${blockers.length === 1 ? "One more check is" : `${blockers.length} more checks are`} still open.` : PRINT_WORDS.settled}</p>
            <button type="button" onClick={onPrint} disabled={wait} className={buttonClasses("primary", "sm", "w-fit")}>
              <PrinterIcon size={16} weight="bold" aria-hidden />
              Print
            </button>
          </div>
        ) : null}
        {leftOut && (phase === "asked" || phase === "tab" || phase === "held" || phase === "downloaded") ? <p className="text-sm font-medium text-ink">{PRINT_WORDS.leftOut}</p> : null}
        {copied ? <p className="text-sm font-medium text-ink">{toolbar ? copyWords(blockers.length) : PRINT_WORDS.markedAbove}</p> : null}
        {toolbar && (phase === "blocked" || copied || (phase === "settled" && open)) ? stops : null}
        {phase === "asked" || phase === "tab" || phase === "held" ? openPdf : null}
        {paper && !copied && (phase === "asked" || phase === "tab" || phase === "held") ? <p className="text-sm text-ink-3">{paper.now}</p> : null}
        {busy ? null : (
          <button type="button" aria-label="Close" title="Close" onClick={() => say(null)} className={buttonClasses("ghost", "icon", "absolute right-1 top-1")}>
            <XIcon size={16} weight="bold" aria-hidden />
          </button>
        )}
      </div>
    ) : null;

  if (toolbar) {
    const other: Orientation | null = paper ? (paper.orientation === "portrait" ? "landscape" : "portrait") : null;
    return (
      <>
        {/* A phone's toolbar has no room for the paper: there it's on the Sheet tab, the same setting. */}
        {paper && other ? (
          <span className="flex shrink-0 items-center gap-2 max-sm:hidden">
            <span role="group" aria-label="Paper" aria-describedby={nowId} title={paper.now} className="flex rounded-full bg-canvas-2 p-1 ring-1 ring-line">
              {quickPapers(paper.setting).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={p === paper.setting}
                  aria-label={paperName(p, paper.chosen)}
                  onClick={() => paper.set(p)}
                  className={`tap min-h-8 rounded-full px-2.5 text-label font-medium transition-colors duration-150 ${p === paper.setting ? "bg-surface text-ink shadow-e1" : "text-ink-2 hover:text-ink"}`}
                >
                  {paperName(p, p === paper.setting ? paper.chosen : null, true)}
                </button>
              ))}
            </span>
            <button type="button" aria-label={`Turn the sheet to ${other}`} title={`${ORIENTATION_NAMES[paper.orientation]} now. Turn the sheet to ${other}.`} onClick={() => paper.turn(other)} className={buttonClasses("secondary", "icon")}>
              <ArrowClockwiseIcon size={16} weight="bold" aria-hidden />
            </button>
            {/* The sheet as it prints now, for a screen reader beside the choice. The line under the drawing says it to the eye, and so does a press of Print. */}
            <span id={nowId} className="sr-only">
              {paper.now}
            </span>
          </span>
        ) : null}
        <button type="button" data-print-press="" onClick={onPrint} disabled={busy || wait} aria-label="Print the plan" title={unsaved ? "Print the plan: your changes are saved first" : "Print the plan"} className={buttonClasses("secondary", "sm", "shrink-0")}>
          <PrinterIcon size={16} weight="bold" aria-hidden />
          {/* Its word steps aside on a phone, and where the tools must stay on one row beside the drawing. */}
          <span aria-hidden className="contents max-sm:hidden">
            <span className="@4xl:hidden">Print</span>
          </span>
          <span aria-hidden className="hidden @[60rem]:inline">
            Print
          </span>
        </button>
        <a href={pdfHref(base, version, false, marked)} download onClick={download} aria-disabled={busy || wait || undefined} aria-label="Download PDF" title="Download PDF" className={buttonClasses("secondary", "icon", busy || wait ? "pointer-events-none opacity-50" : "")}>
          <DownloadSimpleIcon size={16} weight="bold" aria-hidden />
        </a>
        {note}
      </>
    );
  }

  return (
    <div className="grid gap-3">
      {open ? (
        <div ref={list} tabIndex={-1} className="grid gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-accent">
          <p className="text-sm font-medium text-ink">{openWords(blockers)}</p>
          {stops}
        </div>
      ) : null}
      <div className="grid gap-2">
        <button type="button" data-print-press="" onClick={onPrint} disabled={busy || wait} className={buttonClasses("primary", "md", "justify-start")}>
          <PrinterIcon size={16} weight="bold" aria-hidden />
          Print
        </button>
        <a href={pdfHref(base, version, false, marked)} download onClick={download} aria-disabled={busy || undefined} className={buttonClasses("secondary", "md", `justify-start ${busy ? "pointer-events-none opacity-50" : ""}`)}>
          <DownloadSimpleIcon size={16} weight="bold" aria-hidden />
          Download PDF
        </a>
      </div>
      {note}
    </div>
  );
}
