"use client";

/**
 * Correcting a surveyed point (stage 345, ADR 0347), on its card on the Points tab beside the drawing. The point's own record never
 * changes: a correction is saved beside it, with the reason, and the field values come back in one press. Before anything is saved
 * the card says what changes: how far the point moves, each lot's area before and after, and an approval that would stop counting.
 */
import { useMemo, useState, useTransition, type ChangeEvent } from "react";
import { ArrowCounterClockwiseIcon, CaretRightIcon, PencilSimpleIcon } from "@/components/icons";
import { correctSurveyPointAction } from "@/app/app/survey/actions";
import { checkCorrection, readValues, changeParts, correctionWords, fieldValueOf, isCorrected, lotChangeWords, lotsAfter, reasonProblem, REASON_MAX, valuesText, type PointCorrection, type PointValues } from "@/core/survey/corrections";
import type { SurveyDocument } from "@/core/survey/document";
import type { SurveyPoint } from "@/core/survey/parcel";
import { buttonClasses } from "@/components/ui/button";
import { inputClasses, LABEL_CLASSES } from "@/components/ui/field";
import { StatusBadge } from "@/components/ui/status-badge";

type Mode = "closed" | "correct" | "restore";

const listed = (parts: readonly string[]) => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

export function PointCorrectionCard(props: {
  projectId: string;
  point: SurveyPoint;
  /** This point's corrections, oldest first. */
  mine: readonly PointCorrection[];
  /** Who made each correction, by user id, already in words ("you", a name). */
  names: Readonly<Record<string, string>>;
  /** The plan as drawn now, and every point, for the lots' areas before and after. */
  doc: SurveyDocument;
  points: readonly SurveyPoint[];
  /** The approved version whose approval covers this point, or null: a correction makes it stop counting. */
  approvedVersion: number | null;
  /** Why corrections can't be made here (the Sample, the demo, a viewer), or null. */
  disabledReason: string | null;
}) {
  const { point, mine } = props;
  const [mode, setMode] = useState<Mode>("closed");
  const [form, setForm] = useState({ e: "", n: "", z: "", code: "", reason: "" });
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const field = useMemo(() => fieldValueOf(point, mine), [point, mine]);
  const corrected = isCorrected(point, mine);
  const who = (c: PointCorrection) => (c.by ? (props.names[c.by] ?? "a member of this workspace") : "a former member");

  // The values a save would give the point, or why the form can't be saved yet.
  const check = useMemo(() => {
    if (mode === "restore") {
      const why = reasonProblem(form.reason);
      return why ? ({ ok: false, message: why } as const) : ({ ok: true, values: field } as const);
    }
    if (mode === "correct") return checkCorrection(form, point);
    return null;
  }, [mode, form, point, field]);
  // What changes is shown as soon as the values are numbers, before a reason is given.
  const next: PointValues | null = useMemo(() => {
    if (mode === "restore") return field;
    if (mode !== "correct") return null;
    const c = readValues(form);
    return c.ok ? c.values : null;
  }, [mode, form, field]);
  const lots = useMemo(() => (next ? lotsAfter(props.doc, props.points, point.id, next) : []), [next, props.doc, props.points, point.id]);

  const open = (m: Mode) => {
    setSaid(null);
    setProblem(null);
    setForm({ e: String(point.e), n: String(point.n), z: point.z === null ? "" : String(point.z), code: point.code ?? "", reason: "" });
    setMode(m);
  };
  const save = () => {
    if (!check) return;
    if (!check.ok) return setProblem(check.message);
    setProblem(null);
    const restore = mode === "restore";
    start(async () => {
      const r = await correctSurveyPointAction({ projectId: props.projectId, point: point.id, restore, e: restore ? null : check.values.e, n: restore ? null : check.values.n, z: restore ? null : check.values.z, code: restore ? null : check.values.code, reason: form.reason });
      if (r.status === "done") {
        setMode("closed");
        setSaid(r.message);
      } else if (r.status === "error") setProblem(r.message);
    });
  };
  const set = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const history = [...mine].reverse();

  return (
    <div className="grid gap-3 border-t border-line pt-3">
      {corrected ? (
        <div className="grid gap-1.5">
          <StatusBadge status="info" label="Corrected" />
          <p className="text-sm text-ink-2">
            Field values, as imported: <span className="tabular text-ink">{valuesText(field)}</span>
          </p>
        </div>
      ) : null}
      {history.length > 0 ? (
        <details className="group text-sm">
          <summary className="tap inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 font-medium text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            <CaretRightIcon size={14} weight="bold" aria-hidden className="shrink-0 text-ink-3 group-open:rotate-90" />
            {history.length === 1 ? "Its correction" : `Its ${history.length} corrections, newest first`}
          </summary>
          <ul className="mt-1 grid list-disc gap-1 pl-5 text-ink-2">
            {history.map((c) => (
              <li key={c.id}>{correctionWords(c, who(c))}</li>
            ))}
          </ul>
        </details>
      ) : null}

      {mode === "closed" ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={props.disabledReason !== null} onClick={() => open("correct")} className={buttonClasses("secondary", "sm")}>
            <PencilSimpleIcon size={16} weight="bold" aria-hidden /> Correct its values
          </button>
          {corrected ? (
            <button type="button" disabled={props.disabledReason !== null} onClick={() => open("restore")} className={buttonClasses("secondary", "sm")}>
              <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden /> Back to the field values
            </button>
          ) : null}
        </div>
      ) : (
        <form
          className="grid gap-3 rounded-sm bg-surface p-3 ring-1 ring-line"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <p className="font-medium text-ink">{mode === "restore" ? `Put point ${point.pointId} back to its field values` : `Correct point ${point.pointId}`}</p>
          {mode === "correct" ? (
            <div className="grid gap-3 @sm:grid-cols-2">
              <label className="grid gap-1.5">
                <span className={LABEL_CLASSES}>Easting (m)</span>
                <input value={form.e} onChange={set("e")} inputMode="decimal" autoComplete="off" spellCheck={false} className={inputClasses("font-mono tabular")} />
              </label>
              <label className="grid gap-1.5">
                <span className={LABEL_CLASSES}>Northing (m)</span>
                <input value={form.n} onChange={set("n")} inputMode="decimal" autoComplete="off" spellCheck={false} className={inputClasses("font-mono tabular")} />
              </label>
              <label className="grid gap-1.5">
                <span className={LABEL_CLASSES}>Height (m), empty for none</span>
                <input value={form.z} onChange={set("z")} inputMode="decimal" autoComplete="off" spellCheck={false} className={inputClasses("font-mono tabular")} />
              </label>
              <label className="grid gap-1.5">
                <span className={LABEL_CLASSES}>Code</span>
                <input value={form.code} onChange={set("code")} maxLength={64} autoComplete="off" spellCheck={false} className={inputClasses()} />
              </label>
            </div>
          ) : null}
          <label className="grid gap-1.5">
            <span className={LABEL_CLASSES}>Why</span>
            <input value={form.reason} onChange={set("reason")} maxLength={REASON_MAX} placeholder={mode === "restore" ? "Checked again: the field book was right" : "Easting mistyped in the field book"} className={inputClasses()} />
          </label>

          {next ? (
            <div className="grid gap-1 text-sm text-ink-2" aria-live="polite">
              <p className="text-ink">{changeParts(point, next).length === 0 ? "These are the values it has now." : `What changes: ${listed(changeParts(point, next))}.`}</p>
              {lots.map((l) => (
                <p key={l.lot}>{lotChangeWords(l)}</p>
              ))}
              {props.approvedVersion !== null && changeParts(point, next).length > 0 ? <p className="text-ink">The approval of version {props.approvedVersion} stops counting, since it covers this point. To approve the plan again, you save it as a new version on the Approve step.</p> : null}
              <p>{mode === "restore" ? "Every version of the plan uses the field values again. The correction stays in the point's history, with your reason." : "Every version of the plan uses the new values. The field values are kept, with your reason."}</p>
            </div>
          ) : mode === "correct" ? (
            <p className="text-sm text-ink-3">Give the easting and northing in metres to see what changes.</p>
          ) : null}

          {problem ? (
            <p role="alert" className="text-sm text-failed">
              {problem}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className={buttonClasses("primary", "sm")}>
              {pending ? "Saving…" : mode === "restore" ? "Put back the field values" : "Save the correction"}
            </button>
            <button type="button" disabled={pending} onClick={() => setMode("closed")} className={buttonClasses("ghost", "sm")}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {props.disabledReason ? <p className="text-sm text-ink-3">{props.disabledReason}</p> : null}
      {said ? (
        <p role="status" className="text-sm text-ink-2">
          {said}
        </p>
      ) : null}
    </div>
  );
}
