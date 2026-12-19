"use client";

/**
 * The new plan set beside the old one it was read from (stage 361, ADR 0368, ADR 0369): every line of writing the reader listed on
 * the paper, with whether the sheet the new plan prints has it. The report comes from tested code (src/core/survey/oldplan/transfer.ts)
 * run on the server over the composed sheet; nothing here judges a line. The surveyor settles what waits (put it on the plan, say the
 * plan has it, or leave it off), several at once, saved as one version.
 */
import { ArrowCounterClockwiseIcon, CheckCircleIcon, CircleNotchIcon, ListChecksIcon, MinusCircleIcon, NotePencilIcon, PlusCircleIcon, WarningCircleIcon } from "@/components/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import type { SurveyDocument } from "@/core/survey/document";
import { canChooseAs, planAs, planAsSentence } from "@/core/survey/oldplan/inventory";
import { LINE_KIND_WORDS, type PlanAs } from "@/core/survey/oldplan/lines";
import { OPEN_STATES, STATE_WORDS, applyDecisions, comparedByHand, listGap, printedScale, scansWithNoLine, transferSentence, unlistedScans, type Decision, type TransferLine, type TransferReport, type TransferState } from "@/core/survey/oldplan/transfer";
import { whereOf } from "@/core/survey/oldplan/where";
import { saveSurveyDrawingAction } from "@/app/app/survey/actions";
import { Card, CardTitle } from "@/components/app/primitives";
import { buttonClasses } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { StatusBadge, type Status } from "@/components/ui/status-badge";
import { ScanSpot, type KeptScanInfo } from "./old-plan-read";

/** Nothing waiting is green: a line on the plan is a plain tick, and only the surveyor's approval says the plan is right. */
const STATE_STATUS: Record<TransferState, Status> = { missing: "attention", differs: "attention", unclear: "unverified", changed: "info", carried: "done", left: "off" };

const DECISION_SAID: Record<Decision, string> = {
  note: "Will be added to the notes, exactly as printed.",
  scale: "The plan will be drawn at the old plan's scale.",
  extent: "The extent line will give the old plan's extent, as stated. The extent from your points stays in the schedule.",
  right: "Will be kept as your word that the plan has it.",
  off: "Will be left off the new plan.",
  back: "Your earlier word on it will be taken back.",
};

const AS_WORDS: Record<PlanAs, { label: string; said: string }> = {
  same: { label: "The same plan made again", said: "It keeps the old plan's own number and dates, and cites the earlier plan the old plan cites." },
  resurvey: { label: "A new survey of this land", said: "It cites the old plan as its earlier plan, and takes a number and dates of its own." },
};

export interface OldPlanTransferProps {
  projectId: string;
  baseVersion: number;
  document: SurveyDocument;
  report: TransferReport;
  kept: readonly KeptScanInfo[];
  /** Why nothing can be saved here (read-only, the demo), or null. */
  off: string | null;
}

/**
 * The writing on the paper that no list holds: a scan of it was never listed, or the paper has more than the list holds. No code can set that
 * beside the new plan, so it holds approval until the surveyor says, in their own press, that they compared it with the paper. Their
 * word is kept with the plan and can be taken back; a later read that lists more takes it back by itself.
 */
function Unlisted({ projectId, baseVersion, document: doc, off }: { projectId: string; baseVersion: number; document: SurveyDocument; off: string | null }) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const read = doc.detailsRead;
  const gap = listGap(doc);
  // Nothing at all was listed, or this scan wasn't while another was.
  const none = !read?.inventory?.length;
  const saidSo = read?.byHand === true && (Boolean(read.unlisted?.length) || read.cut === true);
  if (!gap && !saidSo) return null;
  const set = (yes: boolean) => {
    setError(null);
    startBusy(async () => {
      const note = yes ? "Compared the old plan's unlisted writing with the paper by hand" : "Took back that the old plan's unlisted writing was compared by hand";
      const r = await saveSurveyDrawingAction({ projectId, baseVersion, document: comparedByHand(doc, yes), note }).catch(() => null);
      if (r === null) return setError("That didn't reach Farbaek, or its answer didn't come back. Try again in a minute.");
      if (r.status === "error") return setError(r.message);
      router.refresh();
    });
  };
  return (
    <div className="mt-4 grid gap-2 rounded-sm bg-canvas-2 p-3 ring-1 ring-line">
      <span className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <span className="text-sm text-ink">
          {saidSo
            ? "You said you compared the old plan's writing that isn't listed here with the paper yourself."
            : gap === "unlisted"
              ? none
                ? "The old plan was read, but its writing was never listed, so the new plan isn't set beside it line by line."
                : `The writing on ${unlistedScans(doc)} was never listed, so the new plan isn't checked against it.`
              : "The old plan has more writing than this list holds, so the new plan isn't checked against all of it."}
        </span>
        <StatusBadge status={saidSo ? "done" : "attention"} label={saidSo ? "Compared by you" : "Not compared"} />
      </span>
      {saidSo ? null : (
        <span className="text-sm text-ink-2">
          {gap === "unlisted"
            ? `Read ${none ? "the old plan" : "it"} again to list it (under Other ways to draw the plan, below), or compare the printed plan with the paper yourself and say so here.`
            : "Read the part that is missing again as a closer photo (under Other ways to draw the plan, below), then compare the rest of the printed plan with the paper yourself and say so here."} Until then the plan can&apos;t be approved.
        </span>
      )}
      <span className="flex flex-wrap gap-2">
        {saidSo ? (
          <button type="button" disabled={busy || off !== null} onClick={() => set(false)} className={buttonClasses("ghost", "sm")}>
            <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden />
            Take that back
          </button>
        ) : (
          <button type="button" disabled={busy || off !== null} onClick={() => set(true)} className={buttonClasses("secondary", "sm")}>
            {busy ? <CircleNotchIcon size={16} weight="bold" className="motion-safe:animate-spin" aria-hidden /> : <CheckCircleIcon size={16} weight="bold" aria-hidden />}
            I compared it with the paper myself
          </button>
        )}
      </span>
      {off && !saidSo ? <span className="text-sm text-ink-3">{off}</span> : null}
      {error ? (
        <span role="alert" className="flex items-start gap-2 text-sm text-failed">
          <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          {error}
        </span>
      ) : null}
    </div>
  );
}

/** The same card for an old plan whose writing was never listed: there is no report to show, only that there is none, and what to do. */
export function OldPlanGap({ projectId, baseVersion, document: doc, off }: { projectId: string; baseVersion: number; document: SurveyDocument; off: string | null }) {
  return (
    <Card id="old-plan-transfer" className="scroll-mt-24">
      <CardTitle icon={ListChecksIcon}>Checked against the old plan</CardTitle>
      <p className="mt-1 text-sm text-ink-2">The details read from the old plan are on the plan, each waiting for you above. What couldn&apos;t be made is the list of every line of writing on the paper, which is what the new plan is set beside.</p>
      <Unlisted projectId={projectId} baseVersion={baseVersion} document={doc} off={off} />
    </Card>
  );
}

export function OldPlanTransfer({ projectId, baseVersion, document: doc, report, kept, off }: OldPlanTransferProps) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();
  const [picked, setPicked] = useState<Record<string, Decision>>({});
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const sources = doc.detailsRead?.sources ?? [];
  const keptHashes = useMemo(() => new Set(kept.map((k) => k.sha256)), [kept]);
  const settled = doc.detailsRead?.settled ?? {};
  const scale = printedScale(doc);
  const bare = scansWithNoLine(doc);
  const groups = useMemo(() => {
    const by = (test: (l: TransferLine) => boolean) => report.lines.filter(test);
    return { open: by((l) => OPEN_STATES.has(l.state)), changed: by((l) => l.state === "changed"), carried: by((l) => l.state === "carried"), left: by((l) => l.state === "left") };
  }, [report]);
  const count = Object.keys(picked).length;
  const locked = busy || off !== null;

  const pick = (id: string, decision: Decision | null) => {
    setError(null);
    setSaid(null);
    setPicked((p) => {
      const next = { ...p };
      if (decision === null || p[id] === decision) delete next[id];
      else next[id] = decision;
      return next;
    });
  };

  const save = () => {
    if (count === 0) return;
    setError(null);
    setSaid(null);
    startBusy(async () => {
      const made = applyDecisions(doc, picked);
      if (made.done === 0) return setError(`Nothing could be changed. ${made.undone.length > 0 ? "The plan's notes are full, or the line is too long for one: take a note off, or leave the line off." : ""}`.trim());
      const r = await saveSurveyDrawingAction({ projectId, baseVersion, document: made.document, note: `Checked against the old plan: ${made.done} ${made.done === 1 ? "line" : "lines"} settled` }).catch(() => null);
      if (r === null) return setError("Your decisions didn't reach Farbaek, or its answer didn't come back. They are still marked here: save them again in a minute.");
      if (r.status === "error") return setError(r.message);
      setPicked({});
      setSaid(`${made.done} ${made.done === 1 ? "line" : "lines"} settled and saved as a new version.${made.undone.length > 0 ? ` ${made.undone.length} couldn't be: the plan's notes are full, or the line is too long for one.` : ""}`);
      router.refresh();
    });
  };

  const choose = (as: PlanAs) => {
    if (as === report.as) return;
    setError(null);
    setSaid(null);
    startBusy(async () => {
      const made = planAs(doc, as);
      const r = await saveSurveyDrawingAction({ projectId, baseVersion, document: made.document, note: as === "same" ? "Made the same plan again, from its old plan" : "Made a new survey that cites its old plan" }).catch(() => null);
      if (r === null) return setError("The choice didn't reach Farbaek, or its answer didn't come back. Try again in a minute.");
      if (r.status === "error") return setError(r.message);
      setPicked({});
      setSaid(planAsSentence(as, made.took, made.held));
      router.refresh();
    });
  };

  const row = (l: TransferLine, actions: React.ReactNode) => {
    const where = l.file ? whereOf(sources, { file: l.file, page: l.page ?? 1, part: l.part ?? "whole" }) : null;
    const mine = picked[l.id];
    return (
      <li key={l.id} className="grid gap-2 rounded-sm bg-canvas-2 p-3 ring-1 ring-line">
        <span className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
          <span className="grid min-w-0 gap-0.5">
            <span className="break-words text-sm text-ink">{l.words}</span>
            <span className="break-words text-sm text-ink-3">
              {LINE_KIND_WORDS[l.kind]}
              {l.hand === "handwritten" ? ", written by hand" : l.hand === "stamp" ? ", a stamp" : ""}
              {where ? `. From ${where.said}.` : "."}
              {l.where ? ` On the new plan ${l.where}.` : ""}
            </span>
          </span>
          <StatusBadge status={STATE_STATUS[l.state]} label={STATE_WORDS[l.state]} />
        </span>
        {l.why ? <span className="break-words text-sm text-ink-2">{l.why}</span> : null}
        {l.now ? <span className="break-words text-sm text-ink-2">The new plan prints: {l.now}</span> : null}
        {mine ? (
          <span className="flex flex-wrap items-center gap-2 text-sm text-ink">
            <CheckCircleIcon size={16} weight="bold" className="shrink-0" aria-hidden />
            {DECISION_SAID[mine]}
            <button type="button" disabled={busy} onClick={() => pick(l.id, null)} className={buttonClasses("ghost", "sm")}>
              Undo
            </button>
          </span>
        ) : (
          actions
        )}
        {where && where.source && OPEN_STATES.has(l.state) ? <ScanSpot projectId={projectId} where={where} kept={keptHashes.has(where.source.sha256)} /> : null}
      </li>
    );
  };

  const openActions = (l: TransferLine) => (
    <span className="flex flex-wrap gap-2">
      {l.fix === "note" ? (
        <button type="button" disabled={locked} onClick={() => pick(l.id, "note")} className={buttonClasses("secondary", "sm")}>
          <NotePencilIcon size={16} weight="bold" aria-hidden />
          Add as a note
        </button>
      ) : null}
      {l.fix === "scale" && scale !== null ? (
        <button type="button" disabled={locked} onClick={() => pick(l.id, "scale")} className={buttonClasses("secondary", "sm")}>
          <PlusCircleIcon size={16} weight="bold" aria-hidden />
          Draw at 1:{scale}
        </button>
      ) : null}
      {l.fix === "extent" ? (
        <button type="button" disabled={locked} onClick={() => pick(l.id, "extent")} className={buttonClasses("secondary", "sm")}>
          <PlusCircleIcon size={16} weight="bold" aria-hidden />
          Give the old plan&apos;s extent
        </button>
      ) : null}
      {l.fix === "place" ? (
        <Link href={`/app/survey/${projectId}?step=plan`} className={buttonClasses("secondary", "sm")}>
          <PlusCircleIcon size={16} weight="bold" aria-hidden />
          Place it on the plan
        </Link>
      ) : null}
      {/* Where the field it was read into is empty, the plan has nothing to call right. */}
      {l.emptied ? null : (
        <button type="button" disabled={locked} onClick={() => pick(l.id, "right")} className={buttonClasses("ghost", "sm")}>
          <CheckCircleIcon size={16} weight="bold" aria-hidden />
          {l.state === "unclear" ? "It reads right" : l.state === "differs" ? "The plan has it right" : "It's on the plan another way"}
        </button>
      )}
      <button type="button" disabled={locked} onClick={() => pick(l.id, "off")} className={buttonClasses("ghost", "sm")}>
        <MinusCircleIcon size={16} weight="bold" aria-hidden />
        Leave it off
      </button>
    </span>
  );

  const back = (l: TransferLine) =>
    settled[l.id] ? (
      <span className="flex flex-wrap gap-2">
        <button type="button" disabled={locked} onClick={() => pick(l.id, "back")} className={buttonClasses("ghost", "sm")}>
          <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden />
          {l.state === "left" ? "Put it back" : "Take my word back"}
        </button>
      </span>
    ) : null;

  return (
    <Card id="old-plan-transfer" className="scroll-mt-24">
      <CardTitle icon={ListChecksIcon}>Checked against the old plan</CardTitle>
      <p className="mt-1 text-sm text-ink">{transferSentence(report)}</p>
      <p className="mt-1 text-sm text-ink-2">
        Each line of writing listed from the old plan is looked for on the sheet the new plan prints, by tested code and not by a model. Bearings, distances and coordinates are checked apart from this, with the figures.
        {report.open > 0 ? " While a line waits, the plan can be printed as a draft and can't be approved." : ""}
      </p>
      {bare ? <p className="mt-1 break-words text-sm text-ink-2">{bare}</p> : null}

      {canChooseAs(doc) ? (
        <fieldset className="mt-4 grid gap-2">
          <legend className="text-sm font-medium text-ink-2">The new plan is</legend>
          <div className="flex flex-wrap gap-2">
            {(["same", "resurvey"] as const).map((as) => (
              <button key={as} type="button" aria-pressed={report.as === as} disabled={locked} onClick={() => choose(as)} className={buttonClasses(report.as === as ? "primary" : "secondary", "sm")}>
                {AS_WORDS[as].label}
              </button>
            ))}
          </div>
          <p className="text-sm text-ink-2">{AS_WORDS[report.as].said} Nothing you typed or confirmed is changed by choosing.</p>
        </fieldset>
      ) : null}

      <Unlisted projectId={projectId} baseVersion={baseVersion} document={doc} off={off} />

      {groups.open.length > 0 ? (
        <section className="mt-5 grid gap-2">
          <h3 className="text-sm font-medium text-ink">Waiting for you</h3>
          <ul className="grid gap-2">{groups.open.map((l) => row(l, openActions(l)))}</ul>
        </section>
      ) : (
        <p className="mt-4 flex items-start gap-2 text-sm text-ink">
          <CheckCircleIcon size={16} weight="bold" className="mt-0.5 shrink-0" aria-hidden />
          No line of the old plan&apos;s writing is waiting. Compare the printed plan with the paper yourself before you approve it: this checks the writing that was listed, not the drawing.
        </p>
      )}

      <div className="mt-4 grid gap-3">
        {groups.changed.length > 0 ? (
          <Disclosure summary={`Changed on purpose (${groups.changed.length})`} hint="What the new plan words its own way, each with the reason.">
            <ul className="grid gap-2">{groups.changed.map((l) => row(l, null))}</ul>
          </Disclosure>
        ) : null}
        {groups.carried.length > 0 ? (
          <Disclosure summary={`On the new plan (${groups.carried.length})`} hint="Each line the sheet has, with where.">
            <ul className="grid gap-2">{groups.carried.map((l) => row(l, back(l)))}</ul>
          </Disclosure>
        ) : null}
        {groups.left.length > 0 ? (
          <Disclosure summary={`Left off by you (${groups.left.length})`} hint="Lines you chose not to carry. Put any of them back.">
            <ul className="grid gap-2">{groups.left.map((l) => row(l, back(l)))}</ul>
          </Disclosure>
        ) : null}
      </div>

      {count > 0 ? (
        <div className="sticky bottom-[var(--tab-bar)] z-10 mt-4 flex flex-wrap items-center gap-2 rounded-md bg-surface-raised p-3 shadow-e2 ring-1 ring-line">
          <span className="min-w-0 flex-1 text-sm text-ink">
            {count} {count === 1 ? "decision" : "decisions"} marked. They are saved together as one version.
          </span>
          <button type="button" disabled={locked} onClick={save} className={buttonClasses("primary", "sm")}>
            {busy ? <CircleNotchIcon size={16} weight="bold" className="motion-safe:animate-spin" aria-hidden /> : <CheckCircleIcon size={16} weight="bold" aria-hidden />}
            Save {count === 1 ? "it" : "them"}
          </button>
          <button type="button" disabled={busy} onClick={() => setPicked({})} className={buttonClasses("ghost", "sm")}>
            Clear
          </button>
        </div>
      ) : null}

      {off && report.open > 0 ? <p className="mt-3 text-sm text-ink-3">{off}</p> : null}
      {error ? (
        <p role="alert" className="mt-3 flex items-start gap-2 text-sm text-failed">
          <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}
      {said ? (
        <p role="status" className="mt-3 text-sm text-ink-2">
          {said}
        </p>
      ) : null}
    </Card>
  );
}
