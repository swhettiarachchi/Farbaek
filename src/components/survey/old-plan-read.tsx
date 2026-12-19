"use client";

/**
 * What was read from an old plan or deed, as the plan keeps it (stage 360, ADR 0366, ADR 0367): each detail with how sure the read
 * is and why, where on which scan it was read and its words as printed, confirmed or corrected here. The levels come from tested
 * rules in src/core/survey/oldplan/trust.ts, never from the model's own opinion of itself, and never as a made-up percentage.
 */
import { ArrowSquareOutIcon, CheckCircleIcon, CircleNotchIcon, EyeIcon, EyeSlashIcon, PencilSimpleIcon, ScrollIcon, WarningCircleIcon } from "@/components/icons";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { editableKey, itemWords, withEdits } from "@/core/survey/ai-draft";
import type { SurveyDocument } from "@/core/survey/document";
import { itemOf } from "@/core/survey/exceptions";
import { TRUST_LEVELS, TRUST_WORDS, detailsTrust, trustCounts, waitingSentence, type Trust, type TrustLevel } from "@/core/survey/oldplan/trust";
import { partBox, sourcesSentence, unusedScans, whereDetail, type Where } from "@/core/survey/oldplan/where";
import { confirmSurveyItemAction, forgetKeptScansFormAction, saveSurveyDrawingAction } from "@/app/app/survey/actions";
import { Card, CardTitle } from "@/components/app/primitives";
import { buttonClasses } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { LABEL_CLASSES, inputClasses } from "@/components/ui/field";
import { StatusBadge, type Status } from "@/components/ui/status-badge";

/** A level is a reason to look, so none of them is green: only the surveyor's own confirmation settles a detail. */
const TRUST_STATUS: Record<TrustLevel, Status> = { sure: "info", check: "attention", unclear: "unverified" };

export function TrustBadge({ trust, figure = false }: { trust: Trust; figure?: boolean }) {
  return <StatusBadge status={TRUST_STATUS[trust.level]} label={TRUST_WORDS[trust.level][figure ? "figure" : "detail"]} />;
}

/** A scan kept with the plan, as the page needs it: its hash and its size. */
export interface KeptScanInfo {
  sha256: string;
  sizeBytes: number;
}

const megabytes = (bytes: number) => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1_000))} KB`);

/**
 * The scan a detail was read from, with the part of the page marked. Shown for a scan that was kept, or, in the assistant, for one sent
 * on this visit (`local`: the surveyor's own file, on their own screen). A photo opens in place; a PDF opens at its page in a new tab.
 * The box is where the reader saw the words: a place to look, never a measurement.
 */
export function ScanSpot({ projectId, where, kept, local, small = false }: { projectId: string; where: Where; kept: boolean; local?: string; small?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!where.source || (!kept && !local)) return null;
  const url = local ?? `/app/survey/${projectId}/read-source/${where.source.sha256}`;
  const button = small ? buttonClasses("ghost", "sm", "w-fit !px-2.5 text-xs") : buttonClasses("ghost", "sm", "w-fit");
  const icon = small ? 14 : 16;
  if (where.source.kind === "application/pdf") {
    return (
      <a href={`${url}#page=${where.page}`} target="_blank" rel="noopener noreferrer" className={button}>
        <ArrowSquareOutIcon size={icon} weight="bold" aria-hidden />
        Open the scan at page {where.page}
      </a>
    );
  }
  const box = partBox(where.part);
  return (
    <span className="grid gap-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={button}>
        {open ? <EyeSlashIcon size={icon} weight="bold" aria-hidden /> : <EyeIcon size={icon} weight="bold" aria-hidden />}
        {open ? "Hide the scan" : "Show on the scan"}
      </button>
      {open ? (
        <span className="grid gap-1.5">
          <span data-theme="light" className="relative block max-w-xl overflow-hidden rounded-sm bg-surface ring-1 ring-line">
            {/* eslint-disable-next-line @next/next/no-img-element -- the surveyor's own kept scan, served to members of the workspace only */}
            <img src={url} alt={`The scan ${where.source.name}`} loading="lazy" className="block h-auto w-full" />
            {box ? <span aria-hidden className="pointer-events-none absolute rounded-[4px] border-2 border-accent bg-accent/10" style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%` }} /> : null}
          </span>
          {box ? <span className="text-sm text-ink-3">The box is the part of the page the reader saw it in: a place to look, not a measurement.</span> : null}
        </span>
      ) : null}
    </span>
  );
}

/** How the kept scans stand, with the way to remove them. */
export function KeptScans({ projectId, kept, sources, off }: { projectId: string; kept: readonly KeptScanInfo[]; /** The scans the plan's record names. */ sources: readonly { sha256: string }[]; off: string | null }) {
  const listed = sources.length;
  // Kept for a read that was never put on the plan: said, so a deed isn't kept without anybody knowing why.
  const unused = unusedScans(kept.map((k) => k.sha256), sources).length;
  if (kept.length === 0) {
    return listed > 0 ? <p className="text-sm text-ink-3">The scans weren&apos;t kept, so they can&apos;t be shown here. Each detail keeps its words as printed and where on the page they were.</p> : null;
  }
  return (
    <div className="grid gap-2">
      <p className="text-sm text-ink-2">
        {kept.length === 1 ? "1 scan is" : `${kept.length} scans are`} kept with this plan ({megabytes(kept.reduce((sum, k) => sum + k.sizeBytes, 0))}), so everyone in this workspace can see what each detail was read from.
        {unused > 0 ? ` ${unused === kept.length ? (unused === 1 ? "It is" : "They are") : `${unused} of them ${unused === 1 ? "is" : "are"}`} from a read that wasn't put on the plan.` : ""}
      </p>
      <ConfirmAction
        action={forgetKeptScansFormAction}
        fields={{ projectId }}
        trigger="Remove the scans"
        question="Remove the scans kept with this plan? What was read from them stays on the plan, with its words as printed. The scans themselves can't be brought back."
        confirmLabel="Remove the scans"
        pendingLabel="Removing the scans"
        keepLabel="Keep them"
        disabledReason={off}
      />
    </div>
  );
}

export interface OldPlanDetailsProps {
  projectId: string;
  baseVersion: number;
  document: SurveyDocument;
  kept: readonly KeptScanInfo[];
  /** Why nothing can be saved here (read-only, the demo), or null. */
  off: string | null;
}

/** The details read from an old plan and saved on the plan: confirmed or corrected one at a time, each a version of its own. */
export function OldPlanDetails({ projectId, baseVersion, document: doc, kept, off }: OldPlanDetailsProps) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();
  const [acting, setActing] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ key: string; value: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const trust = useMemo(() => detailsTrust(doc), [doc]);
  const sources = doc.detailsRead?.sources ?? [];
  const keptHashes = useMemo(() => new Set(kept.map((k) => k.sha256)), [kept]);
  // Still to confirm first, the hardest to read at the top; what the surveyor has confirmed after.
  const rows = useMemo(() => {
    const list = [...trust.entries()].flatMap(([key, t]) => (doc.provenance[key] ? [{ key, trust: t, done: doc.provenance[key]!.reviewed === true }] : []));
    const rank = (r: (typeof list)[number]) => (r.done ? 10 : 2 - TRUST_LEVELS.indexOf(r.trust.level));
    return list.sort((a, b) => rank(a) - rank(b));
  }, [trust, doc]);
  if (rows.length === 0 && sources.length === 0) return null;
  const waiting = rows.filter((r) => !r.done);
  const counts = trustCounts(waiting.map((r) => r.trust));

  const confirm = (key: string) => {
    setActing(key);
    setError(null);
    setSaid(null);
    startBusy(async () => {
      const r = await confirmSurveyItemAction({ projectId, baseVersion, key, confirmed: true }).catch(() => null);
      setActing(null);
      if (r === null) return setError("The confirmation didn't reach Farbaek, or its answer didn't come back. Try again in a minute.");
      if (r.status === "error") return setError(r.message);
      if (r.status === "done") setSaid(r.message);
      router.refresh();
    });
  };
  const change = () => {
    if (!editing || !editing.value.trim()) return;
    const { key, value } = editing;
    setActing(key);
    setError(null);
    setSaid(null);
    startBusy(async () => {
      const label = itemOf(doc, key).label;
      const r = await saveSurveyDrawingAction({ projectId, baseVersion, document: withEdits(doc, { [key]: value }), note: `Corrected from the old plan: ${label}`.slice(0, 200) }).catch(() => null);
      setActing(null);
      if (r === null) return setError("The change didn't reach Farbaek, or its answer didn't come back. Your words are still here: save them again in a minute.");
      if (r.status === "error") return setError(r.message);
      setEditing(null);
      if (r.status === "done") setSaid(r.message);
      router.refresh();
    });
  };

  return (
    <Card id="old-plan-details" className="scroll-mt-24">
      <CardTitle icon={ScrollIcon}>Read from the old plan</CardTitle>
      <p className="mt-1 text-sm text-ink-2">
        {sourcesSentence(sources)} {waiting.length > 0 ? "Compare each detail with the paper, then confirm it or change its words. Nothing read is taken as right until you do." : rows.length > 0 ? "You have confirmed every detail read from it." : ""}
      </p>
      {waiting.length > 0 ? <p className="mt-2 text-sm text-ink">{waitingSentence(counts)}</p> : null}
      <div className="mt-3">
        <KeptScans projectId={projectId} kept={kept} sources={sources} off={off} />
      </div>

      {rows.length > 0 ? (
        <ul className="mt-4 grid gap-2">
          {rows.map(({ key, trust: t, done }) => {
            const { label } = itemOf(doc, key);
            const words = itemWords(doc, key);
            const where = whereDetail(doc, key);
            const isSheet = key.startsWith("sheet.");
            if (editing?.key === key)
              return (
                <li key={key} className="grid gap-2 rounded-sm bg-canvas-2 p-3 ring-1 ring-line">
                  <label className="grid gap-1.5">
                    <span className={LABEL_CLASSES}>{isSheet ? label : "Its words"}</span>
                    <input
                      autoFocus
                      value={editing.value}
                      onChange={(e) => setEditing({ key, value: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") change();
                        if (e.key === "Escape") setEditing(null);
                      }}
                      disabled={busy}
                      className={inputClasses()}
                    />
                  </label>
                  {where?.words ? <span className="break-words text-sm text-ink-3">Printed as: {where.words}</span> : null}
                  <span className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy || !editing.value.trim()} onClick={change} className={buttonClasses("primary", "sm")}>
                      {busy && acting === key ? <CircleNotchIcon size={16} weight="bold" className="motion-safe:animate-spin" aria-hidden /> : <CheckCircleIcon size={16} weight="bold" aria-hidden />}
                      Save these words
                    </button>
                    <button type="button" disabled={busy} onClick={() => setEditing(null)} className={buttonClasses("ghost", "sm")}>
                      Cancel
                    </button>
                  </span>
                </li>
              );
            return (
              <li key={key} className="grid gap-2 rounded-sm bg-canvas-2 p-3 ring-1 ring-line">
                <span className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                  <span className="grid min-w-0 gap-0.5">
                    <span className="break-words text-sm text-ink">{isSheet ? `${label}: ${words}` : label}</span>
                    {where ? (
                      <span className="break-words text-sm text-ink-3">
                        From {where.said}.{where.words && where.words !== words ? ` Printed as: ${where.words}` : ""}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    {done ? <StatusBadge status="done" label="Confirmed" /> : <TrustBadge trust={t} />}
                    {!done && editableKey(key) ? (
                      <button type="button" aria-label={`Change the words of ${label}`} disabled={busy || off !== null} onClick={() => setEditing({ key, value: words })} className={buttonClasses("ghost", "icon")}>
                        <PencilSimpleIcon size={16} weight="bold" aria-hidden />
                      </button>
                    ) : null}
                    {!done ? (
                      <button type="button" disabled={busy || off !== null} onClick={() => confirm(key)} className={buttonClasses("secondary", "sm")}>
                        {busy && acting === key ? <CircleNotchIcon size={16} weight="bold" className="motion-safe:animate-spin" aria-hidden /> : <CheckCircleIcon size={16} weight="bold" aria-hidden />}
                        Looks right
                      </button>
                    ) : null}
                  </span>
                </span>
                {!done ? <span className="text-sm text-ink-2">{t.why.join(" ")}</span> : null}
                {where && where.source ? <ScanSpot projectId={projectId} where={where} kept={keptHashes.has(where.source.sha256)} /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {off && waiting.length > 0 ? <p className="mt-3 text-sm text-ink-3">{off}</p> : null}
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
