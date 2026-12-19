"use client";

import { ArrowCounterClockwiseIcon, CheckCircleIcon, CircleNotchIcon, FileTextIcon, ImageIcon, UploadSimpleIcon, WarningCircleIcon, XIcon } from "@/components/icons";
import Link from "next/link";
import { useRef, type ReactNode } from "react";
import { bringBackSurveyVersionAction } from "@/app/app/survey/actions";
import { buttonClasses } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { StatusBadge } from "@/components/ui/status-badge";
import { TraverseChoice } from "./traverse-choice";
import { useAddFiles, type AddFiles, type AddFilesSetup, type AddItem, type AddOutcome } from "./use-add-files";

/**
 * "Add to this plan" (stage 306, ADR 0311): a surveyor back with more survey files, another sketch or the deed. What each file holds is
 * shown at once, against the points the plan has: how many are new, which are already here, and any point it gives somewhere else. One
 * press adds the files and updates only what the new points change, reads the sketches again with the ones the plan keeps, and the deed
 * into the title. What changed is then said, with the plan's comparison one press away.
 */
export function AddToPlan(setup: AddFilesSetup) {
  const files = useAddFiles(setup)!;
  const input = useRef<HTMLInputElement>(null);
  const id = `add-${setup.projectId}`;
  return (
    <div className="grid gap-4">
      <p className="text-sm text-ink-2">Farbaek reads them, adds what&apos;s new, and updates only what it changes. Anything you confirmed stays as it is.</p>
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={input}
          id={id}
          type="file"
          multiple
          className="sr-only"
          onChange={(e) => {
            files.add([...(e.target.files ?? [])]);
            if (input.current) input.current.value = "";
          }}
          disabled={files.pending}
        />
        <label htmlFor={id} className={buttonClasses("secondary", "sm", `w-fit ${files.pending ? "pointer-events-none opacity-60" : "cursor-pointer"}`)}>
          <UploadSimpleIcon size={16} weight="bold" aria-hidden />
          Choose files
        </label>
        <span className="text-sm text-ink-3">Points files, instrument files, sketch photos, the deed.</span>
      </div>
      <AddedFiles files={files} />
      {files.outcome ? <AddResult outcome={files.outcome} projectId={setup.projectId} readOnly={setup.readOnly} /> : null}
    </div>
  );
}

function state(x: AddItem): { status: "done" | "attention" | "off" | "pending"; label: string; text: string } {
  if (x.kind === "unread") return { status: "off", label: "Not read", text: x.reason };
  if (x.kind === "photo") {
    const problem = x.problem ?? (x.deed ? null : x.small);
    if (problem) return { status: "attention", label: "Needs a look", text: problem };
    return { status: "pending", label: "Read next", text: x.deed ? "Read into the plan's title, each fact waiting for your confirmation." : "Read with the sketches this plan keeps, and what it draws waits for your confirmation." };
  }
  if (x.problem) return { status: "attention", label: "Needs a look", text: x.problem };
  const r = x.read!;
  const what = x.fresh === 0 ? `every one already in the plan, so nothing new` : `${x.fresh} new${x.repeats > 0 ? `, ${x.repeats} already in the plan` : ""}`;
  return { status: "done", label: "Read", text: `${r.formatLabel}, ${r.points.length} ${r.points.length === 1 ? "point" : "points"}: ${what}.${x.note ? ` ${x.note}` : ""}` };
}

/** The files chosen, what each holds, and the press that adds them. `more` stands beside that press. */
export function AddedFiles({ files, more }: { files: AddFiles; more?: ReactNode }) {
  const { items, pending, reading, blocked, working, error, over, setup } = files;
  const shown = items.length > 0;
  return (
    <>
      {shown || reading ? (
        <ul aria-label="Files to add" className="grid gap-2">
          {items.map((x) => {
            const s = state(x);
            return (
              <li key={x.key} className="grid gap-1 rounded-md p-3 ring-1 ring-line">
                <div className="flex items-start gap-2">
                  <span className="mt-2.5 shrink-0 text-ink-3" aria-hidden>
                    {x.kind === "photo" ? <ImageIcon size={16} weight="bold" /> : <FileTextIcon size={16} weight="bold" />}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 pt-2">
                    <span className="min-w-0 break-all text-sm font-medium text-ink">{x.name}</span>
                    <StatusBadge status={s.status} label={s.label} />
                  </div>
                  <button type="button" onClick={() => files.remove(x.key)} disabled={pending} className="tap -mr-1 inline-flex shrink-0 size-10 items-center justify-center rounded-full text-ink-3 hover:bg-surface-sunken" aria-label={`Remove ${x.name}`}>
                    <XIcon size={16} weight="bold" aria-hidden />
                  </button>
                </div>
                <p className="break-words text-sm text-ink-2">{s.text}</p>
                {x.kind === "data" && (x.adjust !== null || x.read?.reduction?.traverse) ? <TraverseChoice value={x.adjust} onChange={(m) => files.setAdjust(x.key, m)} disabled={pending} /> : null}
                {x.kind === "photo" && !x.pdf && !x.problem ? (
                  <div className="flex flex-wrap gap-2" role="group" aria-label={`What ${x.name} is`}>
                    {([false, true] as const).map((deed) => (
                      <button key={String(deed)} type="button" aria-pressed={x.deed === deed} disabled={pending} onClick={() => files.setDeed(x.key, deed)} className={buttonClasses(x.deed === deed ? "secondary" : "ghost", "sm", "w-fit")}>
                        {deed ? "Deed or old plan" : "Sketch"}
                      </button>
                    ))}
                  </div>
                ) : null}
              </li>
            );
          })}
          {reading ? (
            <li className="flex min-h-11 items-center gap-2 px-1 text-sm text-ink-2">
              <CircleNotchIcon size={16} weight="bold" className="motion-safe:animate-spin" aria-hidden />
              Reading what it holds
            </li>
          ) : null}
        </ul>
      ) : null}
      {files.photos && !setup.photosOff ? (
        <label className="flex items-start gap-3 text-sm text-ink">
          <input type="checkbox" checked={files.consent} onChange={(e) => files.setConsent(e.target.checked)} disabled={pending} className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]" />
          <span>Read the photos with Claude. They go to Anthropic, outside Sri Lanka, to be read{setup.keptSketches > 0 && files.sketches ? `, with the ${setup.keptSketches} sketch ${setup.keptSketches === 1 ? "photo" : "photos"} this plan keeps, read again together` : ""}. Sketches are kept with this plan, so your team can see what each reading came from. It&apos;s free while Survey Studio is being tested.</span>
        </label>
      ) : null}
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={files.update} disabled={pending || reading || blocked !== null} className={buttonClasses("primary", "md", "w-fit")}>
            <UploadSimpleIcon size={16} weight="bold" aria-hidden />
            {pending ? "Updating…" : "Update the plan"}
          </button>
          {more}
        </div>
        {working ? (
          <p className="text-sm text-ink-2" role="status">
            {working}
          </p>
        ) : blocked && (shown || setup.readOnly) ? (
          <p className="text-sm text-ink-3">{blocked}</p>
        ) : null}
      </div>
      {over ? (
        <p role="status" className="flex items-start gap-2 text-sm text-ink">
          <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-ink-3" aria-hidden />
          {over}
        </p>
      ) : null}
      {error ? (
        <div role="alert" className="grid gap-1.5 text-sm text-failed">
          <p className="flex items-start gap-2">
            <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
            {error.message}
          </p>
          {error.problems.length > 0 ? (
            <ul className="ml-6 list-disc text-ink-2">
              {error.problems.map((p, k) => (
                <li key={k} className="break-words">
                  <span className="font-medium text-ink">{p.file}:</span> {p.problem}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** What an update did, with the comparison and the way back. */
export function AddResult({ outcome, projectId, readOnly }: { outcome: AddOutcome; projectId: string; readOnly: string | null }) {
  const rest = [...outcome.said.slice(1), ...outcome.kept];
  return (
    <div role="status" className="grid gap-1.5 text-sm">
      {outcome.said.length > 0 ? (
        <p className="flex items-start gap-2 text-ink">
          <CheckCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-verified" aria-hidden />
          <span>{outcome.said[0]}</span>
        </p>
      ) : null}
      {rest.length > 0 ? (
        <ul className="ml-6 list-disc text-ink-2">
          {rest.map((t, k) => (
            <li key={k}>{t}</li>
          ))}
        </ul>
      ) : null}
      {outcome.failed.map((t, k) => (
        <p key={k} className="flex items-start gap-2 text-failed">
          <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          {t}
        </p>
      ))}
      {outcome.version !== outcome.before ? (
        <>
          <Link href={`/app/survey/${projectId}?step=history&compare=${outcome.before}`} className="w-fit font-medium text-accent underline-offset-2 hover:underline">
            See what changed since version {outcome.before}
          </Link>
          {/* Stage 307: the update undone as a whole, the plan as it was before it saved as the newest. The points stay imported. */}
          <ConfirmAction
            action={bringBackSurveyVersionAction}
            fields={{ projectId, baseVersion: outcome.version, version: outcome.before }}
            trigger={
              <>
                <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden />
                Undo this update
              </>
            }
            triggerVariant="ghost"
            question={`Make the plan as it was at version ${outcome.before}, before this update? It's saved as a new version, and the update stays in the history. The points added stay in the project, unused.`}
            confirmLabel={`Bring back version ${outcome.before}`}
            pendingLabel="Bringing it back…"
            keepLabel="Keep the update"
            danger={false}
            disabledReason={readOnly}
          />
        </>
      ) : null}
    </div>
  );
}
