"use client";

import { ArrowCounterClockwiseIcon, CheckCircleIcon, EyeSlashIcon, WarningCircleIcon } from "@/components/icons";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addSketchClitchAction, joinSketchPointsAction, putBackSketchLineAction, setFieldPointsShownAction, setKeptAsSurveyedAction } from "@/app/app/survey/actions";
import type { ClitchOffer } from "@/core/survey/sketchintel/clitch-reads";
import { joinWords } from "@/core/survey/sketchintel/interpret";
import { buttonClasses } from "@/components/ui/button";
import { PLAN_UNSAVED_REASON, usePlanUnsaved } from "./unsaved-plan";

/** The surveyor's answer to a near miss, or to a lot's corner drawn by hand (stage 365): keep it (recorded in a new version), or check it again. */
export function KeepAsSurveyed({ projectId, baseVersion, keyId, kept, readOnly, label = keyId.startsWith("drawn:") ? "It's right as drawn" : "Keep as surveyed" }: { projectId: string; baseVersion: number; keyId: string; kept: boolean; readOnly: string | null; label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const unsaved = usePlanUnsaved();
  const run = () =>
    start(async () => {
      const r = await setKeptAsSurveyedAction({ projectId, baseVersion, key: keyId, keep: !kept });
      if (r.status === "error") return setError(r.message);
      setError(null);
      router.refresh();
    });
  return (
    <div className="grid gap-1.5">
      <button type="button" onClick={run} disabled={pending || readOnly !== null || unsaved} className={buttonClasses(kept ? "ghost" : "secondary", "sm", "w-fit")}>
        {kept ? <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden /> : <CheckCircleIcon size={16} weight="bold" aria-hidden />}
        {kept ? "Check it again" : label}
      </button>
      {readOnly ? <p className="text-sm text-ink-3">{readOnly}</p> : unsaved ? <p className="text-sm text-ink-3">{PLAN_UNSAVED_REASON}</p> : null}
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-sm text-failed">
          <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Hides the field points drawn for checking (stage 344, ADR 0346), in one press saved as a version: nothing else on the plan changes. */
export function HideFieldPoints({ projectId, baseVersion, readOnly }: { projectId: string; baseVersion: number; readOnly: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const unsaved = usePlanUnsaved();
  const run = () =>
    start(async () => {
      const r = await setFieldPointsShownAction({ projectId, baseVersion, shown: false });
      if (r.status === "error") return setError(r.message);
      setError(null);
      router.refresh();
    });
  return (
    <div className="grid gap-1.5">
      <button type="button" onClick={run} disabled={pending || readOnly !== null || unsaved} className={buttonClasses("secondary", "sm", "w-fit")}>
        <EyeSlashIcon size={16} weight="bold" aria-hidden />
        {pending ? "Hiding them" : "Points checked: hide them"}
      </button>
      {readOnly ? <p className="text-sm text-ink-3">{readOnly}</p> : unsaved ? <p className="text-sm text-ink-3">{PLAN_UNSAVED_REASON}</p> : null}
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-sm text-failed">
          <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Puts back a line Farbaek left out (stage 302, ADR 0308): drawn as the sketch was read, and what it draws drawn again, for the surveyor. */
export function PutBackLine({ projectId, baseVersion, line, readOnly }: { projectId: string; baseVersion: number; line: string; readOnly: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const unsaved = usePlanUnsaved();
  const run = () =>
    start(async () => {
      const r = await putBackSketchLineAction({ projectId, baseVersion, line });
      if (r.status === "error") return setError(r.message);
      setError(null);
      router.refresh();
    });
  return (
    <div className="grid gap-1.5">
      <button type="button" onClick={run} disabled={pending || readOnly !== null || unsaved} className={buttonClasses("ghost", "sm", "w-fit")}>
        <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden />
        {pending ? "Putting it back…" : "Put it back"}
      </button>
      {readOnly ? <p className="text-sm text-ink-3">{readOnly}</p> : unsaved ? <p className="text-sm text-ink-3">{PLAN_UNSAVED_REASON}</p> : null}
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-sm text-failed">
          <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Joins numbers on a sketch as the surveyor's word, one pair or several in one press, or takes a join off (stage 303, 304, ADR 0309):
 * what the sketch draws is redrawn.
 */
export function JoinPoints({ projectId, baseVersion, pairs, join, readOnly }: { projectId: string; baseVersion: number; pairs: { from: string; to: string }[]; join: boolean; readOnly: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const unsaved = usePlanUnsaved();
  const run = () =>
    start(async () => {
      const r = await joinSketchPointsAction({ projectId, baseVersion, pairs, join });
      if (r.status === "error") return setError(r.message);
      setError(null);
      router.refresh();
    });
  return (
    <div className="grid gap-1.5">
      <button type="button" onClick={run} disabled={pending || readOnly !== null || unsaved} className={buttonClasses(join ? "secondary" : "ghost", "sm", "w-fit")}>
        {join ? <CheckCircleIcon size={16} weight="bold" aria-hidden /> : <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden />}
        {pending ? (join ? "Joining…" : "Taking it off…") : join ? `Join ${joinWords(pairs)}` : "Take the join off"}
      </button>
      {readOnly ? <p className="text-sm text-ink-3">{readOnly}</p> : unsaved ? <p className="text-sm text-ink-3">{PLAN_UNSAVED_REASON}</p> : null}
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-sm text-failed">
          <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The clitch a sketch draws, added as the reads saw it (stage 333, ADR 0336): one button for each reading, the one most reads gave first,
 * none chosen. The server adds only what the card offers now.
 */
export function AddReadClitch({ projectId, baseVersion, offers, asked = false, readOnly }: { projectId: string; baseVersion: number; offers: readonly ClitchOffer[]; asked?: boolean; readOnly: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const unsaved = usePlanUnsaved();
  // A boundary line the sketch says nothing about (stage 337): every choice, none counted as a read.
  const several = !asked && offers.length > 1;
  const run = (o: ClitchOffer) =>
    start(async () => {
      const r = await addSketchClitchAction({ projectId, baseVersion, from: o.from, to: o.to, kind: o.kind, ...(o.side ? { side: o.side } : {}) });
      if (r.status === "error") return setError(r.message);
      setError(null);
      router.refresh();
    });
  return (
    <div className="grid gap-1.5">
      {several ? <p className="text-sm text-ink-2">The reads don&apos;t settle it: choose the one the sketch draws.</p> : asked ? <p className="text-sm text-ink-2">Choose the one your plan shows.</p> : null}
      <div className="flex flex-wrap gap-2">
        {offers.map((o) => (
          <button key={`${o.kind}:${o.side ?? ""}`} type="button" onClick={() => run(o)} disabled={pending || readOnly !== null || unsaved} className={buttonClasses("secondary", "sm", "w-fit")}>
            <CheckCircleIcon size={16} weight="bold" aria-hidden />
            {pending ? "Adding…" : `${asked ? "Add" : "Add it"}: ${o.words}${several ? ` (${o.reads} ${o.reads === 1 ? "read" : "reads"})` : ""}`}
          </button>
        ))}
      </div>
      {readOnly ? <p className="text-sm text-ink-3">{readOnly}</p> : unsaved ? <p className="text-sm text-ink-3">{PLAN_UNSAVED_REASON}</p> : null}
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-sm text-failed">
          <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}
    </div>
  );
}
