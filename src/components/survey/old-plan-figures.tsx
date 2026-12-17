"use client";

/**
 * The bearings, distances and extents an old plan prints, as the plan keeps them (stage 360, ADR 0365): each lot's sides as copied,
 * both copies where they differ, and what tested code makes of them as the surveyor corrects them: whether the lot closes, by how
 * much it misses, and the area beside the printed extent. Farbaek never changes a figure to make a lot close. A plan is drawn from
 * them only when the surveyor presses, in a project with no survey of its own, on local coordinates. Once it is drawn the figures
 * stay as they were, since the plan's points came from them: only a side's tick can still change.
 */
import { CheckCircleIcon, CircleNotchIcon, DownloadSimpleIcon, FloppyDiskIcon, PlusIcon, PolygonIcon, RulerIcon, TrashIcon, WarningCircleIcon } from "@/components/icons";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import type { SurveyDocument } from "@/core/survey/document";
import { areaSentence, closureSentence, copiesSaid } from "@/core/survey/oldplan/findings";
import { ASSUMED_START, FIGURE_LIMITS, FIGURE_UNITS, UNIT_METRES, UNIT_WORDS, checkFigures, coordinatesCsv, coordinatesForFile, lotName, type FigureLeg, type FiguresRecord, type LotCheck } from "@/core/survey/oldplan/figures";
import { legTrust, lotTrust, sidesCompared } from "@/core/survey/oldplan/trust";
import { whereOf } from "@/core/survey/oldplan/where";
import { drawFromOldPlanFiguresAction, saveSurveyDrawingAction } from "@/app/app/survey/actions";
import { Card, CardTitle } from "@/components/app/primitives";
import { buttonClasses } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { LABEL_CLASSES, inputClasses } from "@/components/ui/field";
import { StatusBadge } from "@/components/ui/status-badge";
import { ScanSpot, TrustBadge, type KeptScanInfo } from "./old-plan-read";

export interface OldPlanFiguresProps {
  projectId: string;
  baseVersion: number;
  document: SurveyDocument;
  kept: readonly KeptScanInfo[];
  /** Why nothing can be saved here (read-only, the demo), or null. */
  off: string | null;
  /** Why a plan can't be drawn from the figures in this project, or null when it can. */
  drawOff: string | null;
}

type Field = "bearing" | "distance" | "from" | "to";
const FIELD_MAX: Record<Field, number> = { bearing: FIGURE_LIMITS.figure, distance: FIGURE_LIMITS.figure, from: FIGURE_LIMITS.name, to: FIGURE_LIMITS.name };

/** A side without the other copy's reading of one figure or corner name: settled by the surveyor's own choice or typing. */
function settled(leg: FigureLeg, field: Field, value: string): FigureLeg {
  const other = { ...leg.other };
  delete other[field];
  const next: FigureLeg = { from: leg.from, to: leg.to, bearing: leg.bearing, distance: leg.distance, clear: leg.clear, checked: true, [field]: value.slice(0, FIELD_MAX[field]) };
  return Object.keys(other).length > 0 ? { ...next, other } : next;
}

/** The lot's shape as its figures make it, north up: a picture to recognise the land by, not to any scale. */
function Shape({ check, name }: { check: LotCheck; name: string }) {
  if (!check.shape || check.shape.length < 3) return null;
  const es = check.shape.map((p) => p.e);
  const ns = check.shape.map((p) => p.n);
  const [minE, maxE, minN, maxN] = [Math.min(...es), Math.max(...es), Math.min(...ns), Math.max(...ns)];
  const span = Math.max(maxE - minE, maxN - minN) || 1;
  const pad = 8;
  const size = 120;
  const room = size - 2 * pad;
  const [offE, offN] = [(room - ((maxE - minE) / span) * room) / 2, (room - ((maxN - minN) / span) * room) / 2];
  const at = (p: { e: number; n: number }) => `${(pad + offE + ((p.e - minE) / span) * room).toFixed(2)},${(pad + offN + ((maxN - p.n) / span) * room).toFixed(2)}`;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`The shape lot ${name}'s figures make, north up`} className="size-28 shrink-0 rounded-sm bg-surface ring-1 ring-line">
      {/* A tint by opacity, not by mixing colours: an older browser draws a mixed colour in a drawing as black. */}
      <polygon points={check.shape.map(at).join(" ")} strokeWidth={1.25} strokeLinejoin="round" style={{ fill: "var(--color-accent)", fillOpacity: 0.1, stroke: "var(--color-ink)" }} />
    </svg>
  );
}

export function OldPlanFigures({ projectId, baseVersion, document: doc, kept, off, drawOff }: OldPlanFiguresProps) {
  const router = useRouter();
  const saved = doc.detailsRead?.figures;
  const [record, setRecord] = useState<FiguresRecord | undefined>(saved);
  const [saving, startSaving] = useTransition();
  const [drawing, startDrawing] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  // What a drawing that went through still has to say: a lot left out, or lots set beside each other by one corner name.
  const [after, setAfter] = useState<string[] | null>(null);
  const checks = useMemo(() => (record ? checkFigures(record) : []), [record]);
  // Which lots to draw, where the surveyor said. Left to itself, a lot is drawn once its figures can be and they close within their
  // own rounding; one that misses closing is drawn only when the surveyor ticks it, knowing what the plan's checks will say.
  const [choice, setChoice] = useState<ReadonlyMap<number, boolean>>(new Map());
  const keptHashes = useMemo(() => new Set(kept.map((k) => k.sha256)), [kept]);
  if (!record || !saved || (record.lots.length === 0 && record.coordinates.length === 0)) return null;

  const sources = doc.detailsRead?.sources ?? [];
  const twoReads = record.reads === 2;
  const dirty = record !== saved;
  // Drawn: the figures stay as they were. Only a side's tick, the surveyor's own word that they compared it, can still change.
  const done = Boolean(record.drawn) || after !== null;
  const busy = saving || drawing;
  const locked = done || off !== null || busy;
  const tickOff = off !== null || busy || after !== null;
  const names = record.lots.map((_, i) => lotName(record, i));
  const allLegs = record.lots.reduce((sum, l) => sum + l.legs.length, 0);
  const chosen = (i: number) => checks[i]?.drawable === true && (choice.get(i) ?? checks[i]!.closes !== "beyond_rounding");
  const toDraw = checks.flatMap((_, i) => (chosen(i) ? [i] : []));
  const file = coordinatesForFile(record);
  const copies = [copiesSaid("north", record.north, record.northOther), copiesSaid("scale", record.scale, record.scaleOther)].filter(Boolean);
  const unitCopies = copiesSaid("unit", record.unitPrinted, record.unitOther);

  const editLot = (li: number, change: (legs: FigureLeg[]) => FigureLeg[]) => setRecord((r) => (r ? { ...r, lots: r.lots.map((l, i) => (i !== li ? l : { ...l, legs: change(l.legs) })) } : r));
  const editLeg = (li: number, gi: number, change: (leg: FigureLeg) => FigureLeg) => editLot(li, (legs) => legs.map((g, j) => (j !== gi ? g : change(g))));
  const tick = (li: number, gi: number, on: boolean) =>
    editLeg(li, gi, (g) => {
      const next: FigureLeg = { from: g.from, to: g.to, bearing: g.bearing, distance: g.distance, clear: g.clear, ...(g.other ? { other: g.other } : {}) };
      return on ? { ...next, checked: true } : next;
    });
  // A side the copy missed, typed by the surveyor from the paper: it starts where the last one ended.
  const addLeg = (li: number) => editLot(li, (legs) => [...legs, { from: legs.at(-1)?.to ?? "", to: "", bearing: "", distance: "", clear: "clear", checked: true }]);
  const removeLeg = (li: number, gi: number) => editLot(li, (legs) => legs.filter((_, j) => j !== gi));
  const editExtent = (li: number, extent: string) =>
    setRecord((r) => {
      if (!r) return r;
      return {
        ...r,
        lots: r.lots.map((l, i) => {
          if (i !== li) return l;
          const next = { ...l, extent: extent.slice(0, FIGURE_LIMITS.extent) };
          delete next.otherExtent;
          return next;
        }),
      };
    });

  const save = () => {
    setError(null);
    setSaid(null);
    startSaving(async () => {
      const r = await saveSurveyDrawingAction({ projectId, baseVersion, document: { ...doc, detailsRead: { ...doc.detailsRead!, figures: record } }, note: "Checked the old plan's figures" }).catch(() => null);
      if (r === null) return setError("The save didn't reach Farbaek, or its answer didn't come back. Keep this page open and save again in a minute.");
      if (r.status === "error") return setError(r.message);
      if (r.status === "done") setSaid(r.message);
      router.refresh();
    });
  };
  const openPlan = () => {
    router.push(`/app/survey/${projectId}?step=plan`);
    router.refresh();
  };
  const draw = () => {
    setError(null);
    setSaid(null);
    startDrawing(async () => {
      const r = await drawFromOldPlanFiguresAction({ projectId, baseVersion, lots: toDraw }).catch(() => null);
      if (r === null) return setError("The request didn't reach Farbaek, or its answer didn't come back. Reload the page to see whether the plan was drawn.");
      if (r.status === "error") return setError(r.message);
      // Something was left out or needs a look: said here before the plan is opened, never lost in the move to it.
      if (r.status === "done" && (r.notDrawn?.length ?? 0) > 0) {
        setSaid(r.message);
        setAfter(r.notDrawn ?? []);
        return;
      }
      openPlan();
    });
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([coordinatesCsv(record)], { type: "text/csv" }));
    const a = window.document.createElement("a");
    a.href = url;
    a.download = "coordinates-listed-on-the-old-plan.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const unsure = toDraw.filter((i) => lotTrust(record.lots[i]!, checks[i]!, twoReads).level !== "sure");
  const drawWhy = done
    ? null
    : (off ??
      drawOff ??
      (dirty
        ? "Save what you changed first, so the plan is drawn from the figures as you corrected them."
        : record.lots.length === 0
          ? "No lot's sides were read, so there is nothing to draw from."
          : toDraw.length === 0
            ? checks.some((c) => c.drawable)
              ? "Tick at least one lot to draw."
              : "No lot can be drawn yet: see what each one still needs above."
            : null));
  const saveButton = (
    <button type="button" onClick={save} disabled={busy || off !== null} className={buttonClasses("primary", "md")}>
      {saving ? <CircleNotchIcon size={16} weight="bold" className="motion-safe:animate-spin" aria-hidden /> : <FloppyDiskIcon size={16} weight="bold" aria-hidden />}
      {saving ? "Saving" : `Save as version ${baseVersion + 1}`}
    </button>
  );

  return (
    <Card id="old-plan-figures" className="scroll-mt-24">
      <CardTitle icon={RulerIcon}>The old plan&apos;s bearings and distances</CardTitle>
      <p className="mt-1 text-sm text-ink-2">
        {twoReads ? "Copied from the old plan twice, and the two copies set side by side." : "Copied from the old plan once, since the second copy didn't come back, so nothing here can be called agreed."} Farbaek&apos;s own tested code works out whether each lot closes and
        what area its figures enclose. No figure was changed to make a lot close, and none of this was measured by a new survey.
      </p>

      <div className="mt-4 grid gap-3 rounded-sm bg-canvas-2 p-3 ring-1 ring-line">
        <div className="grid gap-1.5">
          <span className={LABEL_CLASSES} id="figures-unit">
            Distances are in
          </span>
          <div role="group" aria-labelledby="figures-unit" className="flex flex-wrap gap-1.5">
            {FIGURE_UNITS.map((u) => (
              <button key={u} type="button" aria-pressed={record.unit === u} disabled={locked} onClick={() => setRecord((r) => (r ? { ...r, unit: u } : r))} className={buttonClasses(record.unit === u ? "primary" : "secondary", "sm")}>
                {UNIT_WORDS[u]}
              </button>
            ))}
          </div>
          {unitCopies ? (
            <span className="flex items-start gap-2 text-sm text-ink">
              <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-caution" aria-hidden />
              {unitCopies} {record.unit ? `Farbaek didn't choose between them: ${UNIT_WORDS[record.unit]} is the unit chosen here.` : "Farbaek doesn't choose between them: choose the unit from the paper."}
            </span>
          ) : (
            <span className="text-sm text-ink-3">{record.unitPrinted ? `The plan's own words: "${record.unitPrinted}".` : "The plan doesn't say what its distances are in, so Farbaek doesn't assume: choose the unit."}</span>
          )}
          <span className="text-sm text-ink-3">
            {record.unit && record.unit !== "metre" ? `1 ${record.unit} is ${UNIT_METRES[record.unit]} m. ` : ""}A distance printed with its own unit keeps it.
          </span>
        </div>
        <p className="text-sm text-ink-2">
          {record.north ? `Its north, in its own words: "${record.north}".` : "It doesn't say which north its bearings are from."} A plan drawn from these figures is turned as the old plan&apos;s bearings give it, and says so in its checks.
          {record.scale ? ` Its scale, as printed: "${record.scale}".` : ""}
        </p>
        {copies.map((c) => (
          <p key={c} className="flex items-start gap-2 text-sm text-ink-2">
            <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-caution" aria-hidden />
            {c}
          </p>
        ))}
      </div>

      <div className="mt-4 grid gap-4">
        {record.lots.map((lot, li) => {
          const check = checks[li]!;
          const trust = lotTrust(lot, check, twoReads);
          const compared = sidesCompared(twoReads, lot);
          const where = whereOf(sources, lot);
          const area = areaSentence(check);
          const drawn = record.drawn?.lots.includes(names[li]!) === true;
          return (
            <section key={li} aria-label={`Lot ${names[li]}`} className="grid gap-3 rounded-md border border-line p-3 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-ink">Lot {names[li]}</h3>
                <span className="flex flex-wrap items-center gap-2">
                  {drawn ? <StatusBadge status="done" label="Drawn" /> : null}
                  <TrustBadge trust={trust} figure />
                </span>
              </div>
              <div className="flex flex-wrap items-start gap-3">
                <Shape check={check} name={names[li]!} />
                <div className="grid min-w-0 flex-1 basis-56 gap-1.5 text-sm text-ink-2">
                  <p className="text-ink">{closureSentence(check)}</p>
                  {area ? <p>{area}</p> : null}
                  <ul className="grid list-disc gap-1 pl-5">
                    {trust.why.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                  <p className="text-ink-3">
                    Read from {lot.from === "table" ? "a table" : "the figures along its sides"}: {where.said}.{check.shape ? " The picture is the shape its figures make, north up, not to any scale." : ""}
                  </p>
                  {where.source ? <ScanSpot projectId={projectId} where={where} kept={keptHashes.has(where.source.sha256)} /> : null}
                </div>
              </div>

              <label className="grid gap-1.5">
                <span className={LABEL_CLASSES}>Its extent, as the plan prints it</span>
                <input value={lot.extent} disabled={locked} maxLength={FIGURE_LIMITS.extent} onChange={(e) => editExtent(li, e.target.value)} className={inputClasses("font-mono")} />
                {lot.otherExtent !== undefined ? (
                  <span className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
                    The other copy reads <span className="font-mono text-ink">{lot.otherExtent || "nothing"}</span>
                    <button type="button" disabled={locked} onClick={() => editExtent(li, lot.otherExtent ?? "")} className={buttonClasses("secondary", "sm")}>
                      Use it
                    </button>
                  </span>
                ) : null}
              </label>

              <Disclosure summary={`Its ${lot.legs.length} ${lot.legs.length === 1 ? "side" : "sides"}`} hint="Compare each with the paper. Type the right figure or corner where one is wrong." open={trust.level !== "sure" && !done}>
                <ul className="grid gap-2">
                  {lot.legs.map((g, gi) => {
                    const t = legTrust(g, check, compared);
                    const id = `fig-${li}-${gi}`;
                    return (
                      <li key={gi} className="grid gap-2 rounded-sm bg-canvas-2 p-3 ring-1 ring-line">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm text-ink">Side {gi + 1}</span>
                          {/* A side the surveyor ticked or typed is theirs: said as that, never as the copies agreeing. */}
                          {g.checked === true ? <StatusBadge status="done" label="Checked by you" /> : <TrustBadge trust={t} figure />}
                        </div>
                        <div className="grid max-w-sm grid-cols-2 items-start gap-2">
                          {(["from", "to"] as const).map((c) => (
                            <label key={c} className="grid content-start gap-1.5">
                              <span className={LABEL_CLASSES}>{c === "from" ? "From corner" : "To corner"}</span>
                              <input id={`${id}-${c}`} value={g[c]} disabled={locked} maxLength={FIGURE_LIMITS.name} onChange={(e) => editLeg(li, gi, (leg) => settled(leg, c, e.target.value))} className={inputClasses("font-mono")} />
                              {g.other?.[c] !== undefined ? (
                                <span className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
                                  The other copy has <span className="font-mono text-ink">{g.other[c] || "no name"}</span>
                                  <button type="button" disabled={locked} onClick={() => editLeg(li, gi, (leg) => settled(leg, c, leg.other?.[c] ?? ""))} className={buttonClasses("secondary", "sm")}>
                                    Use it
                                  </button>
                                </span>
                              ) : null}
                            </label>
                          ))}
                        </div>
                        <div className="grid items-start gap-2 sm:grid-cols-2">
                          {(["bearing", "distance"] as const).map((f) => (
                            <label key={f} className="grid content-start gap-1.5">
                              <span className={LABEL_CLASSES}>{f === "bearing" ? "Bearing" : "Distance"}</span>
                              <input id={`${id}-${f}`} value={g[f]} disabled={locked} maxLength={FIGURE_LIMITS.figure} onChange={(e) => editLeg(li, gi, (leg) => settled(leg, f, e.target.value))} className={inputClasses("font-mono")} />
                              {g.other?.[f] !== undefined ? (
                                <span className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
                                  The other copy reads <span className="font-mono text-ink">{g.other[f] || "nothing"}</span>
                                  <button type="button" disabled={locked} onClick={() => editLeg(li, gi, (leg) => settled(leg, f, leg.other?.[f] ?? ""))} className={buttonClasses("secondary", "sm")}>
                                    Use it
                                  </button>
                                </span>
                              ) : null}
                            </label>
                          ))}
                        </div>
                        {t.level !== "sure" ? <p className="text-sm text-ink-2">{t.why.join(" ")}</p> : null}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex min-h-10 items-center gap-2.5 text-sm text-ink">
                            <input type="checkbox" checked={g.checked === true} disabled={tickOff} onChange={(e) => tick(li, gi, e.target.checked)} className="size-5 shrink-0 accent-[var(--color-accent)]" />I compared this side with the paper
                          </label>
                          {!done ? (
                            <button type="button" disabled={locked} onClick={() => removeLeg(li, gi)} className={buttonClasses("ghost", "sm")}>
                              <TrashIcon size={16} weight="bold" aria-hidden />
                              Remove this side
                            </button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {!done ? (
                  <div className="mt-2 grid gap-1.5">
                    <button type="button" disabled={locked || lot.legs.length >= FIGURE_LIMITS.legs || allLegs >= FIGURE_LIMITS.allLegs} onClick={() => addLeg(li)} className={buttonClasses("secondary", "sm", "w-fit")}>
                      <PlusIcon size={16} weight="bold" aria-hidden />
                      Add a side the copy missed
                    </button>
                    {lot.otherLegs !== undefined ? (
                      <p className="text-sm text-ink-3">
                        The other copy counted {lot.otherLegs} {lot.otherLegs === 1 ? "side" : "sides"} for this lot. Count them on the paper.
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </Disclosure>

              {!done ? (
                <label className="flex min-h-10 items-center gap-2.5 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={chosen(li)}
                    disabled={locked || !check.drawable}
                    onChange={(e) => setChoice((m) => new Map(m).set(li, e.target.checked))}
                    className="size-5 shrink-0 accent-[var(--color-accent)]"
                  />
                  {!check.drawable ? `Lot ${names[li]} can't be drawn yet` : check.closes === "beyond_rounding" ? `Draw lot ${names[li]} as it stands, though its figures don't close` : `Draw lot ${names[li]}`}
                </label>
              ) : null}
            </section>
          );
        })}
      </div>

      {(record.notes?.length ?? 0) > 0 || (record.questions?.length ?? 0) > 0 ? (
        <div className="mt-4 grid gap-3 rounded-sm bg-canvas-2 p-3 ring-1 ring-line">
          {(record.notes?.length ?? 0) > 0 ? (
            <div className="grid gap-1.5">
              <p className="text-sm font-medium text-ink">Left out of the copy</p>
              <ul className="grid list-disc gap-1 pl-5 text-sm text-ink-2">
                {record.notes!.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {(record.questions?.length ?? 0) > 0 ? (
            <div className="grid gap-1.5">
              <p className="text-sm font-medium text-ink">What the reader wasn&apos;t sure of, in its own words</p>
              <ul className="grid list-disc gap-1 pl-5 text-sm text-ink-2">
                {record.questions!.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {record.coordinates.length > 0 ? (
        <div className="mt-4 grid gap-2 rounded-sm bg-canvas-2 p-3 ring-1 ring-line">
          <p className="text-sm text-ink-2">
            The old plan also lists {record.coordinates.length} {record.coordinates.length === 1 ? "coordinate" : "coordinates"}. They are kept as a record, as printed. Farbaek doesn&apos;t draw from them, because the plan may not say which grid they are on: download
            them, and import them under the grid you confirm.
          </p>
          <p className="text-sm text-ink-2">
            {file.rows.length === 0 ? "None of them goes in the file" : `The file holds the ${file.rows.length} read clearly, the same in both copies, as plain numbers`}
            {file.held > 0 ? `${file.rows.length === 0 ? ":" : "."} ${file.held} ${file.held === 1 ? "was" : "were"} faint, differed between the copies or could be read two ways, so ${file.held === 1 ? "it is" : "they are"} left for you to type from the paper.` : "."}
          </p>
          <Disclosure summary="The coordinates as printed" hint="Northing, then easting, as the old plan gives them.">
            <ul className="grid gap-1 text-sm text-ink-2">
              {record.coordinates.map((c, i) => (
                <li key={i}>
                  <span className="font-mono text-ink">
                    {c.point || "?"}: N {c.northing || "?"}, E {c.easting || "?"}
                  </span>
                  {c.other ? ` The other copy reads ${[c.other.northing !== undefined ? `N ${c.other.northing || "nothing"}` : "", c.other.easting !== undefined ? `E ${c.other.easting || "nothing"}` : ""].filter(Boolean).join(", ")}.` : ""}
                  {c.once ? " Only one of the two copies lists it." : ""}
                  {c.clear !== "clear" ? " It was faint or smudged." : ""}
                </li>
              ))}
            </ul>
          </Disclosure>
          <button type="button" onClick={download} disabled={file.rows.length === 0} className={buttonClasses("secondary", "sm", "w-fit")}>
            <DownloadSimpleIcon size={16} weight="bold" aria-hidden />
            Download the coordinates (CSV)
          </button>
        </div>
      ) : null}

      {after !== null ? (
        <div className="mt-5 grid gap-3 border-t border-line pt-4">
          <p className="text-sm font-medium text-ink">Before you open the plan</p>
          <ul className="grid list-disc gap-1 pl-5 text-sm text-ink-2">
            {after.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
          <button type="button" onClick={openPlan} className={buttonClasses("primary", "md", "w-fit")}>
            <PolygonIcon size={16} weight="bold" aria-hidden />
            Open the plan
          </button>
        </div>
      ) : done ? (
        <div className="mt-4 grid gap-3">
          <p className="flex items-start gap-2 text-sm text-ink-2">
            <CheckCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-ink-3" aria-hidden />
            The plan was drawn from these figures ({record.drawn!.lots.length === 1 ? `lot ${record.drawn!.lots[0]}` : `lots ${record.drawn!.lots.join(", ")}`}), from an assumed starting point on local coordinates. They stay as they were when it was drawn, since the
            plan&apos;s points came from them: you can still tick a side once you have compared it with the paper. To draw from corrected figures, start another plan from the old plan.
          </p>
          {dirty ? <div>{saveButton}</div> : null}
        </div>
      ) : (
        <div className="mt-5 grid gap-3 border-t border-line pt-4">
          {unsure.length > 0 && !drawWhy ? (
            <p className="flex items-start gap-2 text-sm text-ink-2">
              <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-caution" aria-hidden />
              {unsure.length === 1 ? `Lot ${names[unsure[0]!]} still has` : `${unsure.length} lots still have`} something to check. It can be drawn as it stands: the plan&apos;s checks will say what differs, and nothing will be adjusted.
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {dirty ? saveButton : null}
            <button type="button" onClick={draw} disabled={drawWhy !== null || busy} aria-describedby="figures-draw-note" className={buttonClasses(dirty ? "secondary" : "primary", "md")}>
              {drawing ? <CircleNotchIcon size={16} weight="bold" className="motion-safe:animate-spin" aria-hidden /> : <PolygonIcon size={16} weight="bold" aria-hidden />}
              {drawing ? "Drawing the plan" : "Draw the plan from these figures"}
            </button>
          </div>
          <p id="figures-draw-note" className="text-sm text-ink-3">
            {drawWhy ??
              `Draws ${toDraw.length === 1 ? `lot ${names[toDraw[0]!]}` : `${toDraw.length} lots`} from an assumed starting point (N ${ASSUMED_START.n}, E ${ASSUMED_START.e}) on local coordinates. The plan shows the land as the old plan records it, and its checks say its points weren't measured.`}
          </p>
        </div>
      )}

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
