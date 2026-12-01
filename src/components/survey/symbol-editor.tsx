"use client";

/**
 * A placed symbol on the Selected tab (stage 346, ADR 0348): what it is and where its drawing comes from; where it stands, to the
 * millimetre; its turn, typed, a step at a time, or along or across the nearest line; its size and words; its eye; another like it;
 * and Remove, in two presses. Each change is an edit of the plan, undone and redone like any other. The editor is drawn afresh when the
 * symbol's place or turn changes from outside it (a drag, an undo), so a field never holds a value the plan no longer has.
 */
import { ArrowArcLeftIcon, ArrowArcRightIcon, CopyIcon, EyeIcon, EyeSlashIcon, TrashIcon } from "@/components/icons";
import { useState } from "react";
import { PLACED_SIZE_MAX, PLACED_SIZE_MIN, type SurveyDocument } from "@/core/survey/document";
import type { SurveyPoint } from "@/core/survey/parcel";
import { CATEGORY_NAMES, librarySymbol, SOURCE_WORDS } from "@/core/survey/symbols/library";
import { defaultWords, normalAngle, turnAs, typedNumber, updatePlaced, withoutPlaced } from "@/core/survey/symbols/placed";
import { buttonClasses } from "@/components/ui/button";
import { inputClasses, LABEL_CLASSES } from "@/components/ui/field";
import { SymbolPreview } from "./symbol-preview";

/** A turn as the field shows it: to a hundredth of a degree, though it's kept exactly (a line's own direction). */
const shown = (deg: number) => String(Math.round(deg * 100) / 100);

export function SymbolEditor(props: {
  id: string;
  doc: SurveyDocument;
  points: readonly SurveyPoint[];
  readOnly: boolean;
  update: (change: (d: SurveyDocument) => void, key?: string) => void;
  onRemoved: () => void;
  onPlaceAnother: (symbol: string) => void;
  /** The direction on paper (degrees clockwise from +x) of the plan's line nearest the symbol, within reach, or null. */
  lineAngle: number | null;
}) {
  const s = props.doc.placedSymbols?.items.find((x) => x.id === props.id);
  const entry = s ? librarySymbol(s.symbol) : null;
  const point = s && "point" in s.at ? (props.points.find((p) => p.id === (s.at as { point: string }).point) ?? null) : null;
  const [e, setE] = useState(s && !("point" in s.at) ? s.at.e.toFixed(3) : "");
  const [n, setN] = useState(s && !("point" in s.at) ? s.at.n.toFixed(3) : "");
  const [turn, setTurn] = useState(s ? shown(s.rotate) : "0");
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  if (!s) return <p className="text-sm text-ink-3">This symbol isn&apos;t on the plan any more.</p>;
  const ro = props.readOnly;
  const usual = entry ? (defaultWords(entry, point) ?? "") : "";
  const change = (patch: Parameters<typeof updatePlaced>[2], key?: string) =>
    props.update((d) => {
      const next = updatePlaced(d, s.id, patch);
      if (next.placedSymbols) d.placedSymbols = next.placedSymbols;
    }, key);
  const commitPlace = () => {
    const [ee, nn] = [typedNumber(e), typedNumber(n)];
    if (ee === null || nn === null || Math.abs(ee) >= 1e8 || Math.abs(nn) >= 1e8) return setProblem("Give the easting and northing in metres, with a full stop for the decimals and no commas.");
    setProblem(null);
    if ("point" in s.at || ee !== s.at.e || nn !== s.at.n) change({ at: { e: Math.round(ee * 1000) / 1000, n: Math.round(nn * 1000) / 1000 } });
  };
  const commitTurn = (value: number) => {
    const t = normalAngle(value);
    setTurn(shown(t));
    if (t !== s.rotate) change({ rotate: t });
  };
  const free = () => {
    if (!point) return;
    setE(point.e.toFixed(3));
    setN(point.n.toFixed(3));
    change({ at: { e: point.e, n: point.n } });
  };

  return (
    <div className="grid gap-4">
      <div className="flex items-start gap-3">
        {entry ? <SymbolPreview symbol={entry} size={44} /> : null}
        <div className="min-w-0">
          <p className="font-medium text-ink">{entry ? entry.name : `A symbol this version doesn't know (${s.symbol})`}</p>
          {entry ? (
            <p className="text-xs text-ink-3">
              {CATEGORY_NAMES[entry.category]}
              {entry.code ? `, ${entry.code}` : ""}. {SOURCE_WORDS[entry.source.status]}.
            </p>
          ) : null}
        </div>
      </div>
      {entry ? <p className="text-xs text-ink-3">{entry.source.ref}.</p> : null}

      <div className="grid gap-2">
        <span className={LABEL_CLASSES}>Where it stands</span>
        {point ? (
          <>
            <p className="text-sm text-ink">
              At surveyed point {point.pointId}: <span className="tabular">E {point.e.toFixed(3)}, N {point.n.toFixed(3)}</span>. It follows the point if the point is corrected.
            </p>
            {entry?.atPoint ? (
              <p className="text-sm text-ink-3">A {entry.category === "control" ? "control mark" : "boundary mark"} stays at a surveyed point. Drag it onto another to move it.</p>
            ) : (
              <button type="button" disabled={ro} onClick={free} className={buttonClasses("secondary", "sm", "w-fit")}>
                Free it from the point
              </button>
            )}
          </>
        ) : "point" in s.at ? (
          <p className="text-sm text-failed">Its surveyed point isn&apos;t in this project any more.</p>
        ) : (
          <form
            className="grid grid-cols-2 gap-2"
            onSubmit={(ev) => {
              ev.preventDefault();
              commitPlace();
            }}
          >
            <label className="grid gap-1">
              <span className="text-xs text-ink-3">Easting (m)</span>
              <input value={e} disabled={ro} onChange={(ev) => setE(ev.target.value)} onBlur={commitPlace} inputMode="decimal" autoComplete="off" className={inputClasses("font-mono tabular")} />
            </label>
            <label className="grid gap-1">
              <span className="text-xs text-ink-3">Northing (m)</span>
              <input value={n} disabled={ro} onChange={(ev) => setN(ev.target.value)} onBlur={commitPlace} inputMode="decimal" autoComplete="off" className={inputClasses("font-mono tabular")} />
            </label>
            <p className="col-span-2 text-sm text-ink-3">Placed by hand: it shows where something is, not a measured position. Drag it onto a surveyed point to pin it there.</p>
          </form>
        )}
      </div>

      <div className="grid gap-2">
        <label className="grid gap-1">
          <span className={LABEL_CLASSES}>Turn, degrees clockwise from grid north</span>
          <input
            value={turn}
            disabled={ro}
            onChange={(ev) => setTurn(ev.target.value)}
            onBlur={() => {
              const t = typedNumber(turn);
              if (t === null) return setTurn(shown(s.rotate));
              commitTurn(t);
            }}
            onKeyDown={(ev) => {
              if (ev.key !== "Enter") return;
              const t = typedNumber(turn);
              if (t !== null) commitTurn(t);
            }}
            inputMode="decimal"
            autoComplete="off"
            className={inputClasses("w-32 font-mono tabular")}
          />
        </label>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" disabled={ro} aria-label="Turn 15 degrees anticlockwise" onClick={() => commitTurn(s.rotate - 15)} className={buttonClasses("secondary", "sm", "px-3")}>
            <ArrowArcLeftIcon size={16} weight="bold" aria-hidden /> 15°
          </button>
          <button type="button" disabled={ro} aria-label="Turn 15 degrees clockwise" onClick={() => commitTurn(s.rotate + 15)} className={buttonClasses("secondary", "sm", "px-3")}>
            <ArrowArcRightIcon size={16} weight="bold" aria-hidden /> 15°
          </button>
          <button type="button" disabled={ro || props.lineAngle === null} onClick={() => props.lineAngle !== null && commitTurn(turnAs("along", props.lineAngle))} className={buttonClasses("secondary", "sm", "px-3")}>
            Along the line
          </button>
          <button type="button" disabled={ro || props.lineAngle === null} onClick={() => props.lineAngle !== null && commitTurn(turnAs("across", props.lineAngle))} className={buttonClasses("secondary", "sm", "px-3")}>
            Across it
          </button>
        </div>
        {props.lineAngle === null ? <p className="text-sm text-ink-3">No line of the plan is close enough to turn it along. Drag it onto one, or type its turn.</p> : null}
      </div>

      <label className="grid gap-1">
        <span className={LABEL_CLASSES}>Size: {Math.round(s.size * 100)}% of the library&apos;s size on paper</span>
        <input type="range" min={PLACED_SIZE_MIN * 100} max={PLACED_SIZE_MAX * 100} step={10} value={Math.round(s.size * 100)} disabled={ro} onChange={(ev) => change({ size: Number(ev.target.value) / 100 }, `symsize:${s.id}`)} className="tap h-10 w-full accent-[var(--color-accent)]" />
      </label>

      <div className="grid gap-1">
        <label className="grid gap-1">
          <span className={LABEL_CLASSES}>Words beside it</span>
          <input value={s.words ?? usual} disabled={ro} maxLength={24} onChange={(ev) => change({ words: ev.target.value }, `symwords:${s.id}`)} autoComplete="off" placeholder="None" className={inputClasses()} />
        </label>
        {s.words === undefined ? (
          entry?.words ? <p className="text-sm text-ink-3">{"from" in entry.words && entry.words.from === "height" ? "Its point's height, kept up to date as the point moves or is corrected." : "Its usual words."} Type to write your own.</p> : null
        ) : entry?.words ? (
          <button type="button" disabled={ro} onClick={() => change({ words: undefined })} className={buttonClasses("ghost", "sm", "w-fit px-3")}>
            Back to its usual words
          </button>
        ) : null}
      </div>

      {problem ? (
        <p role="alert" className="text-sm text-failed">
          {problem}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={ro || !(props.doc.placedSymbols?.shown ?? true)} onClick={() => change({ hidden: !s.hidden })} className={buttonClasses("secondary", "sm")}>
          {s.hidden ? <EyeIcon size={16} weight="bold" aria-hidden /> : <EyeSlashIcon size={16} weight="bold" aria-hidden />} {s.hidden ? "Show it" : "Hide it"}
        </button>
        {entry ? (
          <button type="button" disabled={ro} onClick={() => props.onPlaceAnother(entry.id)} className={buttonClasses("secondary", "sm")}>
            <CopyIcon size={16} weight="bold" aria-hidden /> Place another like this
          </button>
        ) : null}
        {removing ? (
          <>
            <button
              type="button"
              disabled={ro}
              onClick={() => {
                props.update((d) => {
                  const next = withoutPlaced(d, s.id);
                  d.labelOffsets = next.labelOffsets;
                  if (next.placedSymbols) d.placedSymbols = next.placedSymbols;
                  else delete d.placedSymbols;
                });
                props.onRemoved();
              }}
              className={buttonClasses("danger", "sm")}
            >
              <TrashIcon size={16} weight="bold" aria-hidden /> Remove it
            </button>
            <button type="button" onClick={() => setRemoving(false)} className={buttonClasses("ghost", "sm")}>
              Keep it
            </button>
          </>
        ) : (
          <button type="button" disabled={ro} onClick={() => setRemoving(true)} className={buttonClasses("secondary", "sm")}>
            <TrashIcon size={16} weight="bold" aria-hidden /> Remove
          </button>
        )}
      </div>
      {s.hidden ? <p className="text-sm text-ink-3">Hidden: it stays in the plan, and doesn&apos;t print.</p> : null}
    </div>
  );
}
