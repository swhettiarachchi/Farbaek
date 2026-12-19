"use client";

/**
 * The old plan's smaller pieces in the assistant (stage 366, ADR 0374): the scans waiting beside the words, the read as it comes in, and
 * the last look at what came across. The last look is counted by tested code from the plan (import-report.ts) and calls nothing verified.
 */
import { useState } from "react";
import { ArrowClockwiseIcon, CaretDownIcon, CircleNotchIcon, FilePdfIcon, FileTextIcon, ImageIcon, ListChecksIcon, PaperclipIcon, PrinterIcon, StopIcon, WarningCircleIcon, XIcon } from "@/components/icons";
import { buttonClasses } from "@/components/ui/button";
import { StatusBadge, StatusGlyph } from "@/components/ui/status-badge";
import { SECTION_WORDS, type OldPlanReport, type ReportRow, type ReportSectionId } from "@/core/survey/oldplan/import-report";
import { PART_READ_WORDS } from "@/core/survey/oldplan/wire";
import { CardShell } from "./cards";
import type { OldPlanReads, Reading } from "./use-old-plan";

const SMALL = buttonClasses("ghost", "sm", "!px-2.5 text-xs");

/** A scan's picture, or its kind where it has none. */
export function ScanThumb({ name, url, size = "size-14" }: { name: string; url: string; size?: string }) {
  const Kind = /\.pdf$/i.test(name) ? FilePdfIcon : /\.(?:jpe?g|png|webp|heic|heif|gif|bmp|tiff?)$/i.test(name) ? ImageIcon : FileTextIcon;
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element -- the surveyor's own file, on their own screen
    <img src={url} alt={name} className={`${size} shrink-0 rounded-sm bg-surface object-cover ring-1 ring-line`} />
  ) : (
    <span role="img" aria-label={name} className={`${size} grid shrink-0 place-content-center rounded-sm bg-canvas-2 text-ink-3 ring-1 ring-line`}>
      <Kind size={20} weight="bold" aria-hidden />
    </span>
  );
}

/** The scans chosen and not sent yet, with who will read them and whether they're kept: above the words they go with. */
export function AttachedScans({ reads, onSample, onIs }: { reads: OldPlanReads; onSample(): void; /** It isn't an old plan: the files go on as what it is (stage 369). Null where nothing else can be added. */ onIs: ((what: "sketch" | "deed") => void) | null }) {
  const { scans, preparing, problem, setup, keep, setKeep, remove } = reads;
  if (scans.length === 0 && !preparing && !problem) return null;
  const others: ["sketch" | "deed", string][] = [...(scans.some((s) => s.pdf) ? [] : [["sketch", "Field sketch"] as ["sketch", string]]), ["deed", "Deed"]];
  return (
    <div className="grid gap-2 border-b border-line p-2.5">
      {scans.length > 0 || preparing ? (
        <ul aria-label="Scans to send" className="flex flex-wrap gap-2">
          {scans.map((s) => (
            <li key={s.id} className="flex max-w-full items-center gap-2 rounded-sm bg-canvas-2 p-1.5 pr-1 ring-1 ring-line">
              <ScanThumb name={s.name} url={s.url} size="size-10" />
              <span className="min-w-0 max-w-36 truncate text-label text-ink" title={s.name}>
                {s.name}
              </span>
              <button type="button" aria-label={`Remove ${s.name}`} onClick={() => remove(s.id)} className="inline-flex tap size-8 shrink-0 items-center justify-center rounded-full text-ink-3 transition-colors duration-150 hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
                <XIcon size={14} weight="bold" aria-hidden />
              </button>
            </li>
          ))}
          {preparing ? (
            <li className="flex min-h-13 items-center gap-2 px-2 text-label text-ink-2">
              <CircleNotchIcon size={14} weight="bold" className="motion-safe:animate-spin" aria-hidden />
              Getting it ready
            </li>
          ) : null}
        </ul>
      ) : null}
      {problem ? (
        <p role="alert" className="flex items-start gap-1.5 text-label text-ink">
          <WarningCircleIcon size={14} weight="fill" className="mt-0.5 shrink-0 text-caution" aria-hidden />
          <span className="min-w-0 break-words">{problem}</span>
        </p>
      ) : null}
      {problem && setup.off && setup.sample ? (
        <button type="button" onClick={onSample} className={buttonClasses("secondary", "sm", "w-fit")}>
          Use a sample old plan
        </button>
      ) : null}
      {scans.length > 0 ? (
        <>
          {onIs && !preparing && scans.every((s) => s.file) ? (
            <div role="group" aria-label={scans.length === 1 ? "What it is" : "What they are"} className="flex flex-wrap items-center gap-1">
              <button type="button" aria-pressed className={buttonClasses("secondary", "sm", "!px-3 text-xs")}>
                Old plan
              </button>
              {others.map(([what, label]) => (
                <button key={what} type="button" aria-pressed={false} onClick={() => onIs(what)} className={buttonClasses("ghost", "sm", "!px-3 text-xs")}>
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          <p className="text-label text-ink-2">
            Sending this has {setup.provider} read {scans.length === 1 ? "the scan" : `the ${scans.length} scans`}. Nothing changes on your plan until you put it on.
          </p>
          {setup.canKeep ? (
            <label className="flex min-h-9 cursor-pointer items-start gap-2 text-label text-ink-2">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-accent)]" />
              <span>Keep {scans.length === 1 ? "the scan" : "the scans"} with this project, so each detail can be looked up on {scans.length === 1 ? "it" : "them"} later</span>
            </label>
          ) : (
            <p className="text-label text-ink-3">Farbaek can&apos;t keep scans here yet, so keep the file or the paper.</p>
          )}
        </>
      ) : null}
    </div>
  );
}

/** The read while it comes in: which part is still being read, and the way to stop it. */
export function ReadingCard({ reading, onStop }: { reading: Reading; onStop(): void }) {
  const all = reading.parts.length > 0;
  return (
    <CardShell label="Reading the old plan" live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusBadge status="working" label="Reading the old plan" />
        <button type="button" onClick={onStop} className={SMALL}>
          <StopIcon size={14} weight="fill" aria-hidden />
          Stop
        </button>
      </div>
      {all ? (
        <ul className="mt-3 grid gap-2">
          {reading.parts.map(({ part, state }) => (
            <li key={part} className="flex items-start gap-2 text-sm">
              <span className="mt-0.5 shrink-0">
                <StatusGlyph status={state === "came" ? "done" : state === "missed" ? "attention" : "working"} size={16} />
              </span>
              <span className="min-w-0">
                <span className="text-ink">{PART_READ_WORDS[part]}</span>
                {state === "missed" ? <span className="block text-label text-ink-2">This part didn&apos;t come back. The rest is still used, and you&apos;re told what is missing.</span> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-ink-2">Sending {reading.scans.length === 1 ? "the scan" : "the scans"}.</p>
      )}
      <p className="mt-3 text-label text-ink-2">It can take a few minutes. Go on working on the plan; stay on this step until it&apos;s done.</p>
    </CardShell>
  );
}

const SHOWN_OPEN: ReadonlySet<ReportSectionId> = new Set<ReportSectionId>(["missing", "conflicts", "measures"]);

function Rows({ rows }: { rows: readonly ReportRow[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 12);
  return (
    <>
      <ul className="grid gap-1.5">
        {shown.map((r, i) => (
          <li key={i} className="grid gap-0.5 rounded-sm bg-canvas-2 px-3 py-2 text-label ring-1 ring-line">
            <span className="break-words text-sm text-ink [overflow-wrap:anywhere]">{r.what}</span>
            {r.old ? <span className="break-words text-ink-2">Old plan: {r.old}</span> : null}
            {r.now ? <span className="break-words text-ink-2">Yours: {r.now}</span> : null}
            {r.why ? <span className="break-words text-ink-2">{r.why}</span> : null}
            {r.where ? <span className="break-words text-ink-3">{r.where}</span> : null}
          </li>
        ))}
      </ul>
      {rows.length > shown.length ? (
        <button type="button" onClick={() => setAll(true)} className={`${SMALL} w-fit`}>
          Show all {rows.length}
        </button>
      ) : null}
    </>
  );
}

/** The last look at what came across, section by section. */
export function ReportCard({ report: r, stale, onAgain, onOpen, onList, onPrint }: { report: OldPlanReport; /** The plan has changed since it was counted. */ stale: boolean; onAgain(): void; /** Opens the read's own list again, while it is at hand. */ onOpen: (() => void) | null; /** Opens the paper's list on the Draft step; null where nothing is saved to list. */ onList: (() => void) | null; onPrint(): void }) {
  return (
    <div role="group" aria-label="Your plan against the old plan" className="rounded-md bg-surface p-3 ring-1 ring-line">
      {stale ? (
        <p className="-mt-1 mb-2 flex flex-wrap items-center gap-x-2 text-label text-ink-2">
          <span>Your plan has changed since this was counted.</span>
          <button type="button" onClick={onAgain} className={SMALL}>
            <ArrowClockwiseIcon size={14} weight="bold" aria-hidden />
            Look again
          </button>
        </p>
      ) : null}
      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0">
          <StatusGlyph status={r.open === 0 ? "done" : "attention"} size={16} />
        </span>
        <p className="min-w-0 text-sm text-ink">{r.verdict}</p>
      </div>
      <p className="mt-1 break-words text-label text-ink-2">{r.read}</p>
      {r.gap ? <p className="mt-2 text-label text-ink-2">{r.gap}</p> : null}
      {r.figures.length > 0 ? (
        <ul className="mt-2 grid list-disc gap-0.5 pl-5 text-label text-ink-2">
          {r.figures.map((f, i) => (
            <li key={i} className="break-words">
              {f}
            </li>
          ))}
        </ul>
      ) : null}
      {r.sections.map((s) => (
        <details key={s.id} open={SHOWN_OPEN.has(s.id)} className="group/sec mt-2">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-ink focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <CaretDownIcon size={14} weight="bold" className="shrink-0 text-ink-3 transition-transform duration-150 group-open/sec:rotate-180" aria-hidden />
            {SECTION_WORDS[s.id]} ({s.rows.length})
          </summary>
          <div className="grid gap-1.5">
            <Rows rows={s.rows} />
          </div>
        </details>
      ))}
      <p className="mt-3 text-label text-ink-2">
        {r.stops.printing > 0 ? `${r.stops.printing} ${r.stops.printing === 1 ? "open check marks" : "open checks mark"} the print "Not finished".` : "No check marks the print."} {r.stops.approval > 0 ? `${r.stops.approval} ${r.stops.approval === 1 ? "holds" : "hold"} approval.` : "None holds approval."}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {onOpen ? (
          <button type="button" onClick={onOpen} className={buttonClasses("secondary", "sm")}>
            <ListChecksIcon size={16} weight="bold" aria-hidden />
            Open the list again
          </button>
        ) : onList ? (
          <button type="button" onClick={onList} className={buttonClasses("secondary", "sm")}>
            <ListChecksIcon size={16} weight="bold" aria-hidden />
            Go through the list
          </button>
        ) : null}
        <button type="button" onClick={onPrint} className={buttonClasses("ghost", "sm")}>
          <PrinterIcon size={16} weight="bold" aria-hidden />
          Print
        </button>
      </div>
      <p className="mt-2 text-xs text-ink-3">Counted from your plan by Farbaek&apos;s own code, not by the AI. The surveyor checks the plan and signs it.</p>
    </div>
  );
}

/** Asked about an old plan that isn't here: the way to add it. */
export function AskForScan({ off, sample, onChoose, onSample }: { off: string | null; sample: boolean; onChoose(): void; onSample(): void }) {
  return (
    <div className="grid gap-2 rounded-md bg-surface p-3 ring-1 ring-line">
      <p className="text-sm text-ink">{off && !sample ? off : "No old plan has been read for this plan yet. Add a photo, a scan or a PDF of it, and Farbaek reads it and sets it beside your plan."}</p>
      <div className="flex flex-wrap gap-2">
        {off ? null : (
          <button type="button" onClick={onChoose} className={buttonClasses("secondary", "sm")}>
            <PaperclipIcon size={16} weight="bold" aria-hidden />
            Add the old plan
          </button>
        )}
        {sample ? (
          <button type="button" onClick={onSample} className={buttonClasses("secondary", "sm")}>
            <PaperclipIcon size={16} weight="bold" aria-hidden />
            Use a sample old plan
          </button>
        ) : null}
      </div>
    </div>
  );
}
