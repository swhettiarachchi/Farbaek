"use client";

/**
 * The Symbols tab beside the drawing (stage 346, ADR 0348): the symbol library by category, found by name, code or Sinhala code, each
 * with its picture; a press starts placing it on the drawing (or places it at the point a Points card aimed at). Below, the symbols on
 * this plan, each with its eye, and one switch for all of them. Nothing here changes a surveyed point.
 */
import { EyeIcon, EyeSlashIcon, MagnifyingGlassIcon } from "@/components/icons";
import { useMemo, useState } from "react";
import type { SurveyDocument } from "@/core/survey/document";
import type { SurveyPoint } from "@/core/survey/parcel";
import { CATEGORY_NAMES, SOURCE_WORDS, SYMBOL_CATEGORIES, searchSymbols, type LibrarySymbol } from "@/core/survey/symbols/library";
import { placedName, setPlacedShown, updatePlaced } from "@/core/survey/symbols/placed";
import { buttonClasses } from "@/components/ui/button";
import { inputClasses } from "@/components/ui/field";
import { SymbolPreview } from "./symbol-preview";

const PAGE = 40;

export function SymbolLibrary(props: {
  doc: SurveyDocument;
  points: readonly SurveyPoint[];
  /** Why symbols can't be placed here (the Sample, the demo, a viewer), or null. */
  readOnly: string | null;
  /** The library id being placed, while placing. */
  placing: string | null;
  /** A surveyed point a Points card aimed the library at: a press places the symbol there. */
  aim: { id: string; pointId: string } | null;
  onChoose: (entry: LibrarySymbol) => void;
  onCancelAim: () => void;
  onSelect: (id: string) => void;
  update: (change: (d: SurveyDocument) => void, key?: string) => void;
}) {
  const { doc, readOnly } = props;
  const [query, setQuery] = useState("");
  const [shownCount, setShownCount] = useState(PAGE);
  const found = useMemo(() => searchSymbols(query), [query]);
  const byId = useMemo(() => new Map(props.points.map((p) => [p.id, p])), [props.points]);
  const placed = doc.placedSymbols?.items ?? [];
  const on = doc.placedSymbols?.shown ?? true;
  const set = (next: (d: SurveyDocument) => SurveyDocument) =>
    props.update((d) => {
      const n = next(d);
      if (n.placedSymbols) d.placedSymbols = n.placedSymbols;
    });

  return (
    <section aria-label="Symbols" className="grid gap-4 rounded-md bg-surface p-4 ring-1 ring-line">
      <div className="grid gap-2">
        {props.aim ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 text-sm text-ink">Choose the symbol to place at point {props.aim.pointId}.</p>
            <button type="button" onClick={props.onCancelAim} className={buttonClasses("ghost", "sm")}>
              Cancel
            </button>
          </div>
        ) : (
          <p className="text-sm text-ink-2">Choose a symbol, then tap the drawing where it goes. It snaps onto surveyed points and lines, and stays ready for the next tap until you press Done.</p>
        )}
        {readOnly ? <p className="text-sm text-ink-3">{readOnly}</p> : null}
        <label className="relative block">
          <span className="sr-only">Find a symbol by its name or code</span>
          <MagnifyingGlassIcon size={16} weight="bold" aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
          <input type="search" inputMode="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a symbol" className={inputClasses("pl-10 lg:pointer-fine:pl-10")} />
        </label>
      </div>

      {found.length === 0 ? <p className="text-sm text-ink-3">No symbol matches. Try its code, such as EP, or a word of its name.</p> : null}
      {SYMBOL_CATEGORIES.map((c) => {
        const inIt = found.filter((s) => s.category === c);
        if (inIt.length === 0) return null;
        return (
          <div key={c} className="grid gap-2">
            <h3 className="text-xs font-medium text-ink-3">{CATEGORY_NAMES[c]}</h3>
            <ul className="grid grid-cols-2 gap-2 @lg:grid-cols-3">
              {inIt.map((s) => {
                const active = props.placing === s.id;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      aria-pressed={active}
                      disabled={readOnly !== null}
                      title={`${SOURCE_WORDS[s.source.status]}. ${s.source.ref}`}
                      onClick={() => props.onChoose(s)}
                      className={`tap flex min-h-14 w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left ring-1 transition-colors duration-150 disabled:opacity-60 ${active ? "bg-surface-sunken ring-accent" : "bg-canvas-2 ring-line hover:ring-accent/60"}`}
                    >
                      <SymbolPreview symbol={s} size={36} />
                      <span className="min-w-0">
                        <span className="block text-sm leading-tight text-ink [overflow-wrap:anywhere]">{s.name}</span>
                        <span className="block text-xs text-ink-3">{s.atPoint ? "At a surveyed point" : s.turn ? `Turns ${s.turn === "along" ? "along" : "across"} a line` : (s.code ?? "Anywhere")}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      <p className="text-xs text-ink-3">Hold the pointer over a symbol to see where its drawing comes from. Most are the Survey Department&apos;s; a few are a practising surveyor&apos;s, and one is Farbaek&apos;s own, which says so.</p>

      <div className="grid gap-2 border-t border-line pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-ink">On this plan</h3>
          {placed.length > 0 ? (
            <button type="button" disabled={readOnly !== null} onClick={() => set((d) => setPlacedShown(d, !on))} className={buttonClasses("secondary", "sm")}>
              {on ? <EyeSlashIcon size={16} weight="bold" aria-hidden /> : <EyeIcon size={16} weight="bold" aria-hidden />} {on ? "Hide all symbols" : "Show all symbols"}
            </button>
          ) : null}
        </div>
        {placed.length === 0 ? (
          <p className="text-sm text-ink-3">None placed yet.</p>
        ) : (
          <>
            <p className="text-sm text-ink-2">
              {placed.length === 1 ? "One symbol" : `${placed.length} symbols`}
              {on ? "." : ", all hidden: they stay in the plan, and don't print."}
            </p>
            <ul className="grid divide-y divide-line rounded-sm ring-1 ring-line">
              {placed.slice(0, shownCount).map((s) => (
                <li key={s.id} className="flex items-center gap-1 px-1.5 py-1">
                  <button
                    type="button"
                    aria-pressed={!s.hidden}
                    aria-label={`${s.hidden ? "Show" : "Hide"} the ${placedName(s, byId).replace(/^./, (c) => c.toLowerCase())}`}
                    disabled={readOnly !== null || !on}
                    onClick={() => set((d) => updatePlaced(d, s.id, { hidden: !s.hidden }))}
                    className={buttonClasses("ghost", "icon", "shrink-0")}
                  >
                    {s.hidden ? <EyeSlashIcon size={16} weight="bold" aria-hidden /> : <EyeIcon size={16} weight="bold" aria-hidden />}
                  </button>
                  <button type="button" onClick={() => props.onSelect(s.id)} className="tap min-h-10 min-w-0 flex-1 truncate rounded-sm px-1.5 py-1 text-left text-sm text-ink hover:bg-canvas-2">
                    {placedName(s, byId)}
                  </button>
                </li>
              ))}
            </ul>
            {placed.length > shownCount ? (
              <button type="button" onClick={() => setShownCount((n) => n + PAGE)} className={buttonClasses("secondary", "sm", "w-fit")}>
                Show {Math.min(PAGE, placed.length - shownCount)} more
              </button>
            ) : null}
          </>
        )}
        <p className="text-sm text-ink-3">A symbol shows something on the plan. It never changes a surveyed point, a line or a measurement, and hiding one only stops it printing.</p>
      </div>
    </section>
  );
}
