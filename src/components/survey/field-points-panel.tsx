"use client";

/**
 * The Points tab beside the drawing (stage 344, ADR 0346): the field data, point by point, with what the plan does with each, so a
 * surveyor checks every shot against the linework the way a CAD office does, then hides the field points for the final plan. Every change
 * here is an edit of the plan like any other (undone, redone, saved as a version), except a correction to a point's values (stage 345,
 * ADR 0347): that is saved at once, beside the point's field values, which are never changed.
 */
import { EyeIcon, EyeSlashIcon, LineSegmentsIcon, LinkBreakIcon, MagnifyingGlassIcon, MapPinSimpleIcon, SwapIcon } from "@/components/icons";
import { useMemo, useState } from "react";
import { correctionsByPoint, isCorrected, type PointCorrection } from "@/core/survey/corrections";
import { FIELD_POINT_LABELS, usedPointIds, type FieldPointLabel, type SurveyDocument } from "@/core/survey/document";
import { factLines, fieldPointFacts, naturalCompare, pointWords, printsFieldPoints, setFieldPointsHidden, setFieldPointsLabel, setFieldPointsOnly, setFieldPointsShown, showAllFieldPoints, summaryWords, type FieldPointFact } from "@/core/survey/field-points";
import type { SurveyPoint } from "@/core/survey/parcel";
import type { Finding } from "@/core/survey/qc";
import { applyTakeOff, checkTakeOff, type ReconnectTarget } from "@/core/survey/reconnect";
import { buttonClasses } from "@/components/ui/button";
import { inputClasses, LABEL_CLASSES } from "@/components/ui/field";
import { StatusBadge } from "@/components/ui/status-badge";
import { PointCorrectionCard } from "./point-correction";

export type FieldFilter = "all" | "off_plan" | "look" | "hidden" | "corrected";
const FILTERS: { id: FieldFilter; words: string }[] = [
  { id: "all", words: "All" },
  { id: "off_plan", words: "Not on the plan" },
  { id: "look", words: "Needs a look" },
  { id: "hidden", words: "Hidden" },
  { id: "corrected", words: "Corrected" },
];
const LABEL_WORDS: Record<FieldPointLabel, string> = { number: "Its number", "number-code": "Number and code", "number-height-code": "Number, height and code", none: "Nothing" };
const PAGE = 100;

/** The rows a filter and a search keep: a search matches a point's number, or its code from the start. */
export function filterRows(rows: readonly FieldPointFact[], which: FieldFilter, query: string, corrected: ReadonlySet<string> = new Set()): FieldPointFact[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => {
    if (which === "off_plan" && r.status !== "not_on_plan") return false;
    if (which === "look" && !r.needsLook) return false;
    if (which === "hidden" && !r.hidden) return false;
    if (which === "corrected" && !corrected.has(r.point.id)) return false;
    if (!q) return true;
    return r.point.pointId.toLowerCase().includes(q) || (r.point.code ?? "").toLowerCase().startsWith(q);
  });
}

const rowWords = pointWords;

const coord = (v: number | null) => (v === null ? "none" : v.toFixed(3));

export function FieldPointsPanel(props: {
  doc: SurveyDocument;
  points: readonly SurveyPoint[];
  findings: readonly Finding[];
  /** Points drawn on some sheet: the others are hidden, or fall outside every sheet's drawing. */
  drawnIds: ReadonlySet<string>;
  /** Whether there were too many points to mark at all, or to number (stage 344): said, never left silent. */
  limits?: { tooMany: boolean; labelsLeftOff: boolean };
  update: (change: (d: SurveyDocument) => void, key?: string) => void;
  readOnly: boolean;
  /** For someone who can't change this plan (stage 344): the field points shown or hidden on their screen only, never saved. */
  screenOnly?: boolean;
  selectedPoint: string | null;
  onShow: (id: string) => void;
  onHover: (id: string | null) => void;
  onPick: (target: ReconnectTarget, from: string) => void;
  onDrawFrom: (id: string) => void;
  onOpen: (entity: string) => void;
  /** Correcting a point's values (stage 345): the project's corrections, who made them, the saved plan's approval, and why it can't be done here. */
  correction?: Correcting;
  /** The symbol library aimed at a point (stage 346): the next symbol chosen is placed there. */
  onPlaceSymbol?: (pointId: string) => void;
}) {
  const { doc, update, readOnly } = props;
  // The plan is changed only by someone who can; the field points' setting also on a screen of its own.
  const field = !readOnly || props.screenOnly === true;
  const [filter, setFilter] = useState<FieldFilter>("all");
  const [query, setQuery] = useState("");
  const [shownCount, setShownCount] = useState(PAGE);
  const [said, setSaid] = useState<string | null>(null);
  const facts = useMemo(() => fieldPointFacts(doc, props.points, props.findings), [doc, props.points, props.findings]);
  const byPoint = useMemo(() => correctionsByPoint(props.correction?.corrections ?? []), [props.correction?.corrections]);
  const correctedIds = useMemo(() => new Set(props.points.filter((p) => isCorrected(p, byPoint.get(p.id) ?? [])).map((p) => p.id)), [props.points, byPoint]);
  const rows = useMemo(() => filterRows(facts.rows, filter, query, correctedIds), [facts.rows, filter, query, correctedIds]);
  const fp = doc.fieldPoints;
  const on = fp?.shown === true;
  const selected = props.selectedPoint ? (facts.rows.find((r) => r.point.id === props.selectedPoint) ?? null) : null;

  // Each change to the setting is one edit of the plan: only the field points setting changes.
  const set = (next: (d: SurveyDocument) => SurveyDocument, key?: string) =>
    update((d) => {
      const n = next(d);
      d.fieldPoints = n.fieldPoints;
    }, key);
  const toggle = (ids: string[], hide: boolean) => {
    const r = setFieldPointsHidden(doc, ids, hide);
    if (!r.ok) return setSaid(r.problem);
    set(() => r.doc);
  };
  const hideAll = () => {
    set((d) => setFieldPointsShown(d, false));
    setSaid("Field points hidden. The plan shows what prints. Show them again any time.");
  };
  const showAll = () => {
    set((d) => setFieldPointsShown(d, true));
    setSaid(null);
  };

  return (
    <section aria-label="Field points" className="grid gap-4 rounded-md bg-surface p-4 ring-1 ring-line">
      <div className="grid gap-2">
        <p className="text-sm text-ink">{summaryWords(facts.summary)}</p>
        <p className="text-sm text-ink-2">
          {on
            ? "Every surveyed point is drawn with an X and its number, so you can check each one against your field notes and sketch. When every point is checked, hide them for the final drawing. Nothing else on the plan changes."
            : "The field points are hidden: the drawing shows what prints. Show them to check the plan against the field data again."}
        </p>
        {!field ? null : on ? (
          <button type="button" onClick={hideAll} className={buttonClasses("primary", "sm", "w-fit")}>
            <EyeSlashIcon size={16} weight="bold" aria-hidden /> Points checked: hide them
          </button>
        ) : (
          <button type="button" onClick={showAll} className={buttonClasses("secondary", "sm", "w-fit")}>
            <EyeIcon size={16} weight="bold" aria-hidden /> Show the field points
          </button>
        )}
        {on && props.limits?.tooMany ? <p className="text-sm text-ink">More than 5,000 points would be marked, so none are drawn: the drawing stays quick. Mark only the points not on the plan, or hide some.</p> : null}
        {on && props.limits?.labelsLeftOff ? <p className="text-sm text-ink">More than 2,000 points are marked, so their numbers are left off the drawing: read them here.</p> : null}
        {said ? (
          <p role="status" className="text-sm text-ink-2">
            {said}
          </p>
        ) : null}
      </div>

      {on ? (
        <div className="grid gap-3 @sm:grid-cols-2">
          <label className="grid gap-1.5">
            <span className={LABEL_CLASSES}>Beside each point</span>
            <select value={fp?.label ?? "number"} disabled={!field} onChange={(e) => set((d) => setFieldPointsLabel(d, e.target.value as FieldPointLabel))} className={inputClasses()}>
              {FIELD_POINT_LABELS.map((l) => (
                <option key={l} value={l}>
                  {LABEL_WORDS[l]}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5">
            <span className={LABEL_CLASSES}>Mark</span>
            <select value={fp?.only === "unused" ? "unused" : "every"} disabled={!field} onChange={(e) => set((d) => setFieldPointsOnly(d, e.target.value === "unused" ? "unused" : null))} className={inputClasses()}>
              <option value="every">Every surveyed point</option>
              <option value="unused">Only points not on the plan</option>
            </select>
          </label>
        </div>
      ) : null}

      {selected ? <SelectedPoint key={selected.point.id} marked={!props.limits?.tooMany && !(fp?.only === "unused" && selected.uses.length > 0)} fact={selected} doc={doc} update={update} readOnly={readOnly} canToggle={field} drawn={props.drawnIds.has(selected.point.id)} on={on} onToggle={(hide) => toggle([selected.point.id], hide)} onPick={props.onPick} onDrawFrom={props.onDrawFrom} onOpen={props.onOpen} onPlaceSymbol={props.onPlaceSymbol} correction={props.correction ? { ...props.correction, mine: byPoint.get(selected.point.id) ?? [], points: props.points } : undefined} /> : null}

      <div className="grid gap-2">
        <div role="group" aria-label="Which points" className="flex flex-wrap gap-1.5">
          {FILTERS.filter((f) => f.id !== "corrected" || correctedIds.size > 0 || filter === "corrected").map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => (setFilter(f.id), setShownCount(PAGE))} className={`tap inline-flex min-h-10 items-center rounded-full border px-3.5 text-label font-medium transition-colors duration-150 ${filter === f.id ? "border-accent bg-surface text-ink ring-1 ring-accent" : "border-line bg-canvas-2 text-ink-2 hover:text-ink"}`}>
              {f.words}
            </button>
          ))}
        </div>
        <label className="relative block">
          <span className="sr-only">Find a point by its number or code</span>
          <MagnifyingGlassIcon size={16} weight="bold" aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
          <input type="search" inputMode="search" value={query} onChange={(e) => (setQuery(e.target.value), setShownCount(PAGE))} placeholder="Find a point" className={inputClasses("pl-10 lg:pointer-fine:pl-10")} />
        </label>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-ink-3">{facts.rows.length === 0 ? "No surveyed points yet." : "No point matches."}</p>
      ) : (
        <ul className="grid divide-y divide-line rounded-sm ring-1 ring-line">
          {rows.slice(0, shownCount).map((r) => {
            const current = r.point.id === props.selectedPoint;
            return (
              <li key={r.point.id} className={`flex items-start gap-1 px-1.5 py-1.5 ${current ? "bg-surface-sunken ring-1 ring-inset ring-accent" : ""}`} onMouseEnter={() => props.onHover(r.point.id)} onMouseLeave={() => props.onHover(null)}>
                <button
                  type="button"
                  aria-pressed={!r.hidden}
                  aria-label={`${r.hidden ? "Show" : "Hide"} point ${r.point.pointId} on the drawing`}
                  disabled={!field || !on}
                  onClick={() => toggle([r.point.id], !r.hidden)}
                  className={buttonClasses("ghost", "icon", "shrink-0")}
                >
                  {r.hidden ? <EyeSlashIcon size={16} weight="bold" aria-hidden /> : <EyeIcon size={16} weight="bold" aria-hidden />}
                </button>
                <button type="button" aria-current={current ? "true" : undefined} onClick={() => props.onShow(r.point.id)} onFocus={() => props.onHover(r.point.id)} onBlur={() => props.onHover(null)} className="tap min-h-10 min-w-0 flex-1 rounded-sm px-1.5 py-1 text-left hover:bg-canvas-2 focus-visible:outline-2 focus-visible:outline-accent">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium text-ink">{r.point.pointId}</span>
                    {r.point.code ? <span className="text-sm text-ink-2">{r.point.code}</span> : null}
                    <span className={`min-w-0 truncate text-sm ${r.uses.length === 0 ? "text-ink" : "text-ink-3"}`}>{rowWords(r)}</span>
                    {r.needsLook ? <StatusBadge status="attention" label="Needs a look" /> : null}
                    {correctedIds.has(r.point.id) ? <StatusBadge status="info" label="Corrected" /> : null}
                  </span>
                  <span className="mt-0.5 block font-mono text-xs text-ink-3 tabular">
                    E {coord(r.point.e)} N {coord(r.point.n)}
                    {r.point.z !== null ? ` Z ${coord(r.point.z)}` : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > shownCount ? (
        <button type="button" onClick={() => setShownCount((n) => n + PAGE)} className={buttonClasses("secondary", "sm", "w-fit")}>
          Show {Math.min(PAGE, rows.length - shownCount)} more
        </button>
      ) : null}

      {on && field ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => set((d) => setFieldPointsOnly(d, "unused"))} disabled={fp?.only === "unused"} className={buttonClasses("secondary", "sm")}>
            Hide those on the plan
          </button>
          <button type="button" onClick={() => set((d) => showAllFieldPoints(d))} disabled={!fp?.only && (fp?.hidden.length ?? 0) === 0} className={buttonClasses("secondary", "sm")}>
            Show all
          </button>
        </div>
      ) : null}
      {props.screenOnly ? <p className="text-sm text-ink-3">Only on this screen: you can&apos;t change this plan here, and its PDF prints it as saved.</p> : null}
      <p className="text-sm text-ink-3">Hiding a point only stops it being drawn: the field data keeps every point, and hiding never moves one.</p>
    </section>
  );
}

/** What correcting a point needs from the editor (stage 345). */
export interface Correcting {
  projectId: string;
  corrections: readonly PointCorrection[];
  /** Who made each correction, by user id, in words. */
  names: Readonly<Record<string, string>>;
  /** The saved version's approval, when it stands, and the saved plan it covers. */
  approved: { version: number; doc: SurveyDocument } | null;
  disabledReason: string | null;
}

/** The point picked on the drawing or in the list: its field data, what the plan does with it, and what can be changed. */
function SelectedPoint(props: {
  fact: FieldPointFact;
  doc: SurveyDocument;
  update: (change: (d: SurveyDocument) => void, key?: string) => void;
  readOnly: boolean;
  canToggle: boolean;
  /** Whether this point is one the setting marks at all: not when there are too many, or it's on the plan and only the others are marked. */
  marked: boolean;
  drawn: boolean;
  on: boolean;
  onToggle: (hide: boolean) => void;
  onPick: (target: ReconnectTarget, from: string) => void;
  onDrawFrom: (id: string) => void;
  onOpen: (entity: string) => void;
  correction?: Correcting & { mine: readonly PointCorrection[]; points: readonly SurveyPoint[] };
  onPlaceSymbol?: (pointId: string) => void;
}) {
  const { fact: f, readOnly } = props;
  const c = props.correction;
  const covered = c?.approved ? printsFieldPoints(c.approved.doc) || usedPointIds(c.approved.doc).has(f.point.id) : false;
  const [problem, setProblem] = useState<string | null>(null);
  const lines = factLines(f);
  const uses = [...f.uses].sort((a, b) => naturalCompare(a.words, b.words));
  return (
    <div className="grid gap-3 rounded-sm bg-canvas-2 p-3 ring-1 ring-line">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-ink">
          Point {f.point.pointId}
          {f.point.code ? <span className="ml-2 text-sm font-normal text-ink-2">{f.point.code}</span> : null}
        </p>
        {f.needsLook ? <StatusBadge status="attention" label="Needs a look" /> : null}
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        <dt className="text-ink-3">Easting</dt>
        <dd className="font-mono text-ink tabular">{coord(f.point.e)}</dd>
        <dt className="text-ink-3">Northing</dt>
        <dd className="font-mono text-ink tabular">{coord(f.point.n)}</dd>
        <dt className="text-ink-3">Height</dt>
        <dd className="font-mono text-ink tabular">{coord(f.point.z)}</dd>
      </dl>
      {props.on && props.marked && !props.drawn && !f.hidden ? <p className="text-sm text-ink-2">It falls outside the sheet&apos;s drawing, so its X isn&apos;t drawn.</p> : null}
      {uses.length > 0 ? (
        <ul className="grid gap-2">
          {uses.map((u, k) => (
            <li key={`${u.entity}:${k}`} className="grid gap-1.5">
              <span className="text-sm text-ink">{u.words}</span>
              <span className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => props.onOpen(u.entity)} className={buttonClasses("ghost", "sm", "px-3")}>
                  Open it
                </button>
                {u.reconnect && !readOnly ? (
                  <button type="button" onClick={() => props.onPick(u.reconnect!, f.point.id)} className={buttonClasses("secondary", "sm", "px-3")}>
                    <SwapIcon size={16} weight="bold" aria-hidden /> Use another point here
                  </button>
                ) : null}
                {u.takeOff && !readOnly ? (
                  <button
                    type="button"
                    onClick={() => {
                      const why = checkTakeOff(props.doc, u.takeOff!.feature, u.takeOff!.index);
                      if (why) return setProblem(why);
                      setProblem(null);
                      props.update((d) => applyTakeOff(d, u.takeOff!.feature, u.takeOff!.index));
                    }}
                    className={buttonClasses("secondary", "sm", "px-3")}
                  >
                    <LinkBreakIcon size={16} weight="bold" aria-hidden /> Take it off this line
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {lines.length > 0 ? (
        <ul className="grid list-disc gap-1 pl-5 text-sm text-ink-2">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : null}
      {problem ? (
        <p role="alert" className="text-sm text-failed">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {props.on && props.canToggle ? (
          <button type="button" onClick={() => props.onToggle(!f.hidden)} className={buttonClasses("secondary", "sm")}>
            {f.hidden ? <EyeIcon size={16} weight="bold" aria-hidden /> : <EyeSlashIcon size={16} weight="bold" aria-hidden />} {f.hidden ? "Show it on the drawing" : "Hide it on the drawing"}
          </button>
        ) : null}
        {f.uses.length === 0 && !readOnly ? (
          <button type="button" onClick={() => props.onDrawFrom(f.point.id)} className={buttonClasses("secondary", "sm")}>
            <LineSegmentsIcon size={16} weight="bold" aria-hidden /> Draw a line from here
          </button>
        ) : null}
        {!readOnly && props.onPlaceSymbol ? (
          <button type="button" onClick={() => props.onPlaceSymbol!(f.point.id)} className={buttonClasses("secondary", "sm")}>
            <MapPinSimpleIcon size={16} weight="bold" aria-hidden /> Place a symbol here
          </button>
        ) : null}
      </div>
      {c ? <PointCorrectionCard projectId={c.projectId} point={f.point} mine={c.mine} names={c.names} doc={props.doc} points={c.points} approvedVersion={covered ? c.approved!.version : null} disabledReason={c.disabledReason} /> : null}
      <p className="text-sm text-ink-3">
        The field data is kept as imported. A wrong value is corrected here, with your reason, and saved beside it; or the shot is imported again under a new number and used with Use another point here.
      </p>
    </div>
  );
}
