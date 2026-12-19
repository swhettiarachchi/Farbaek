"use client";

/**
 * The Text tab (stage 371, ADR 0379): how the words of the plan look, changed for what's selected on the sheet, for one kind of words, or
 * for all of them; words added to the paper; and the lettering styles a surveyor keeps. The words themselves are changed where they're
 * printed (in-place-words.tsx), and a figure worked out from the survey can be lettered but never typed over.
 */
import { CopyIcon, EyeIcon, EyeSlashIcon, MinusIcon, PaintBrushIcon, PencilSimpleIcon, PlusIcon, TextAlignCenterIcon, TextAlignLeftIcon, TextAlignRightIcon, TrashIcon } from "@/components/icons";
import { useId, useMemo, useState, type ReactNode } from "react";
import { buttonClasses } from "@/components/ui/button";
import { LABEL_CLASSES, inputClasses, textareaClasses } from "@/components/ui/field";
import type { SurveyDocument } from "@/core/survey/document";
import { ALWAYS_PRINTED, leftOffKeys, pieceName } from "@/core/survey/lettering/dress";
import type { LineUp } from "@/core/survey/lettering/edit";
import { FACE_INFO, isBuiltInFace, penFor } from "@/core/survey/lettering/face";
import { sampleOf } from "@/core/survey/lettering/sample";
import { EXACT_ROLES, LETTER_ROLES, LINED_ROLES, PART_OF, STYLE_LIMITS, facesOf, faceById, roleName } from "@/core/survey/lettering/style";
import { SheetSvg } from "../sheet-svg";
import { FontPicker } from "./font-picker";
import type { LetteringTools, Scope } from "./use-lettering";

/** A number with a step either side: typed, or pressed up and down. Kept within its limits, and kept only when it's a number. */
export function Stepper({ label, value, unit, step, min, max, digits = 0, disabled, onChange }: { label: string; value: number; unit: string; step: number; min: number; max: number; digits?: number; disabled: boolean; onChange: (v: number) => void }) {
  const id = useId();
  const shown = String(Number(value.toFixed(digits)));
  const [typed, setTyped] = useState<string | null>(null);
  const put = (v: number) => {
    const to = Number(Math.min(max, Math.max(min, v)).toFixed(Math.max(digits, 3)));
    if (Math.abs(to - value) > 10 ** -(digits + 1)) onChange(to);
  };
  const keep = () => {
    const v = typed === null ? NaN : Number(typed.replace(",", "."));
    setTyped(null);
    if (typed !== null && typed.trim() !== "" && Number.isFinite(v)) put(v);
  };
  const press = (by: number) => put(Math.round((value + by) / step) * step);
  const button = "tap inline-flex size-10 shrink-0 items-center justify-center text-ink-2 transition-colors duration-150 hover:text-ink disabled:text-ink-3 disabled:opacity-50";
  return (
    <div className="grid min-w-0 gap-1.5">
      <label htmlFor={id} className={LABEL_CLASSES}>
        {label} <span className="font-normal text-ink-3">{unit}</span>
      </label>
      <div className="flex min-w-0 items-center rounded-sm border border-line-strong bg-surface focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/25">
        <button type="button" aria-label={`${label}: less`} disabled={disabled || value <= min} onClick={() => press(-step)} className={button}>
          <MinusIcon size={14} weight="bold" aria-hidden />
        </button>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={typed ?? shown}
          disabled={disabled}
          onChange={(e) => setTyped(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={keep}
          onKeyDown={(e) => {
            if (e.key === "Enter") keep();
            else if (e.key === "Escape") setTyped(null);
            else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              setTyped(null);
              press(e.key === "ArrowUp" ? step : -step);
            }
          }}
          className="h-10 w-full min-w-0 bg-transparent text-center text-base tabular text-ink focus-visible:outline-hidden disabled:text-ink-3 lg:pointer-fine:text-sm"
        />
        <button type="button" aria-label={`${label}: more`} disabled={disabled || value >= max} onClick={() => press(step)} className={button}>
          <PlusIcon size={14} weight="bold" aria-hidden />
        </button>
      </div>
    </div>
  );
}

/** The weight of letters that aren't bold, as a style keeps it. */
const PLAIN = "regular" as const;

const LINE_UPS: readonly [LineUp, string][] = [
  ["left", "By their left edges"],
  ["center", "By their middles, across"],
  ["right", "By their right edges"],
  ["top", "By their tops"],
  ["middle", "By their middles, down"],
  ["bottom", "By their bottoms"],
  ["across", "Evenly across"],
  ["down", "Evenly down"],
];

export function TextPanel({
  tools: t,
  doc,
  readOnly,
  selectedName,
  changeWords,
  lineAngle,
  moved,
  onPutBack,
  onAddWords,
  onRemove,
  children,
}: {
  tools: LetteringTools;
  doc: SurveyDocument;
  readOnly: boolean;
  /** The words selected, as the panel names them; null when nothing with words is. */
  selectedName: string | null;
  /** Opens the words selected where they're printed, when they can be typed. */
  changeWords: { label: string; open: () => void } | null;
  /** The direction of the line nearest the piece selected, as words run along it. */
  lineAngle: number | null;
  /** Whether what's selected was moved from where the sheet puts it. */
  moved: boolean;
  onPutBack: () => void;
  /** Puts words on the sheet in the middle of what's in view. */
  onAddWords: (text: string) => boolean;
  /** Takes words added by hand off the plan. */
  onRemove: () => void;
  /** A font file chosen to letter with: null when fonts can't be added here. */
  children: ReactNode;
}) {
  const id = useId();
  const [words, setWords] = useState("");
  const { style, role, scope, drawn } = t;
  const face = style.face ?? "sheet";
  const own = faceById(doc.lettering, face);
  const stroke = own?.kind === "stroke";
  const sample = useMemo(() => (drawn ? sampleOf(drawn) : null), [drawn]);
  const exact = role !== null && EXACT_ROLES.has(role);
  const lined = role !== null && LINED_ROLES.has(PART_OF[role] ?? role);
  const one = scope === "picked" && t.keys.length === 1;
  const isOwn = scope === "picked" && t.keys.length > 0 && t.keys.every((k) => k.startsWith("own:"));
  const off = leftOffKeys(doc);
  const select = inputClasses("pr-8");
  const change = t.change;

  return (
    <div className="grid gap-3">
      {children}
      <div className="grid gap-4 rounded-md bg-surface p-4 ring-1 ring-line">
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-scope`} className={LABEL_CLASSES}>
            Change
          </label>
          <select id={`${id}-scope`} value={scope} onChange={(e) => t.setScope(e.target.value as Scope)} className={select}>
            {selectedName ? <option value="picked">{selectedName}</option> : null}
            <option value="all">All the words on the plan</option>
            {(["sheet", "drawing"] as const).map((g) => (
              <optgroup key={g} label={g === "sheet" ? "Round the drawing" : "On the drawing"}>
                {LETTER_ROLES.filter((r) => r.group === g).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {selectedName ? null : <p className="text-label text-ink-3">To change one piece, tap its words on the sheet.</p>}
        </div>

        {sample ? (
          // The words as they print, on the paper's white in either look.
          <div data-theme="light" className="flex h-16 items-center justify-center overflow-hidden rounded-sm bg-surface px-3 ring-1 ring-line">
            <SheetSvg page={sample.page} viewBox={sample.viewBox} label="The words as they look now" className="max-h-12 w-full" />
          </div>
        ) : (
          <p className="text-sm text-ink-3">This plan has no {roleName(role ?? "").toLowerCase()} yet. They take this style when it does.</p>
        )}

        <div className="grid gap-1.5">
          <label htmlFor={`${id}-face`} className={LABEL_CLASSES}>
            Lettering
          </label>
          <select id={`${id}-face`} value={face} disabled={readOnly} onChange={(e) => change({ face: e.target.value === "sheet" ? (scope === "all" ? null : "sheet") : e.target.value })} className={select}>
            <option value="sheet">Geist, the sheet&apos;s own</option>
            <option value="mono">Geist Mono, for figures</option>
            {facesOf(doc.lettering).map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          {isBuiltInFace(face) ? <p className="text-label text-ink-3">{FACE_INFO[face].about}</p> : null}
        </div>
        <FontPicker key={t.scope + t.keys.join()} tools={t} readOnly={readOnly} what={scope === "all" ? "every word" : scope === "picked" ? (t.keys.length > 1 ? `these ${t.keys.length} pieces` : "this piece") : roleName(scope).toLowerCase()} />

        <div className="grid grid-cols-2 gap-x-3 gap-y-3.5">
          {t.heightMm === null ? (
            <div className="col-span-2 grid gap-1.5">
              <span className={LABEL_CLASSES}>Height</span>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={readOnly} onClick={() => t.shift({ scale: 1 / 1.05 })} className={buttonClasses("secondary", "sm")}>
                  Smaller
                </button>
                <button type="button" disabled={readOnly} onClick={() => t.shift({ scale: 1.05 })} className={buttonClasses("secondary", "sm")}>
                  Larger
                </button>
              </div>
              {scope === "all" ? <p className="text-label text-ink-3">Each kind keeps its size beside the others.</p> : null}
            </div>
          ) : (
            <Stepper label="Height" unit="mm" value={t.heightMm} step={0.1} min={0.6} max={15} digits={2} disabled={readOnly} onChange={t.setHeight} />
          )}
          <Stepper label="Width" unit="%" value={(style.wide ?? 1) * 100} step={5} min={STYLE_LIMITS.wide[0] * 100} max={STYLE_LIMITS.wide[1] * 100} disabled={readOnly} onChange={(v) => change({ wide: v / 100 })} />
          <Stepper label="Letter spacing" unit="%" value={(style.track ?? 0) * 100} step={1} min={STYLE_LIMITS.track[0] * 100} max={STYLE_LIMITS.track[1] * 100} disabled={readOnly} onChange={(v) => change({ track: v / 100 })} />
          <Stepper label="Line spacing" unit="%" value={(style.gap ?? 1) * 100} step={5} min={STYLE_LIMITS.gap[0] * 100} max={STYLE_LIMITS.gap[1] * 100} disabled={readOnly} onChange={(v) => change({ gap: v / 100 })} />
          <Stepper label="Lean" unit="°" value={style.slant ?? drawn?.slant ?? 0} step={1} min={STYLE_LIMITS.slant[0]} max={STYLE_LIMITS.slant[1]} disabled={readOnly} onChange={(v) => change({ slant: v })} />
          {stroke ? <Stepper label="Pen" unit="mm" value={penFor(drawn?.size ?? 2.5, drawn?.look, drawn?.weight ?? PLAIN)} step={0.05} min={STYLE_LIMITS.pen[0]} max={STYLE_LIMITS.pen[1]} digits={2} disabled={readOnly} onChange={(v) => change({ pen: v })} /> : null}
          {one ? <Stepper label="Angle" unit="°" value={style.turn ?? drawn?.rotate ?? 0} step={5} min={-180} max={180} digits={1} disabled={readOnly} onChange={(v) => change({ turn: v })} /> : null}
          {stroke ? <Stepper label="Unevenness" unit="%" value={(style.hand ?? 0) * 100} step={10} min={0} max={100} disabled={readOnly} onChange={(v) => change({ hand: v / 100 })} /> : null}
        </div>

        {one ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={readOnly} onClick={() => change({ turn: 0 })} className={buttonClasses("secondary", "sm")}>
              Straight
            </button>
            {lineAngle !== null ? (
              <button type="button" disabled={readOnly} onClick={() => change({ turn: lineAngle })} className={buttonClasses("secondary", "sm")}>
                Along the nearest line
              </button>
            ) : null}
            {style.turn !== undefined ? (
              <button type="button" disabled={readOnly} onClick={() => change({ turn: null })} className={buttonClasses("ghost", "sm")}>
                As the sheet turns it
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-case`} className={LABEL_CLASSES}>
              Capitals
            </label>
            <select id={`${id}-case`} value={exact ? "typed" : (style.case ?? "typed")} disabled={readOnly || exact} onChange={(e) => change({ case: e.target.value as "typed" | "upper" | "start" })} className={select}>
              <option value="typed">As typed</option>
              <option value="upper">ALL CAPITALS</option>
              <option value="start">Each Word</option>
            </select>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-color`} className={LABEL_CLASSES}>
              Ink
            </label>
            <select id={`${id}-color`} value={style.color ?? (drawn && drawn.color !== "paper" && drawn.color !== "wash" ? drawn.color : "ink")} disabled={readOnly} onChange={(e) => change({ color: e.target.value as "ink" | "muted" | "faint" | "red" })} className={select}>
              <option value="ink">Black</option>
              <option value="muted">Dark grey</option>
              <option value="faint">Light grey</option>
              <option value="red">Red</option>
            </select>
          </div>
        </div>
        {exact ? <p className="-mt-2 text-label text-ink-3">Capitals here are part of what the words say, so they stay as written.</p> : null}

        <div className="flex flex-wrap items-center gap-2">
          <Toggle on={(style.weight ?? drawn?.weight) === "bold"} disabled={readOnly} onClick={(on) => change({ weight: on ? "bold" : PLAIN })}>
            <span className="font-semibold">Bold</span>
          </Toggle>
          <Toggle on={style.under === true} disabled={readOnly} onClick={(on) => change({ under: on })}>
            <span className="underline underline-offset-2">Underline</span>
          </Toggle>
          {lined ? (
            <div role="group" aria-label="Line up the lines" className="inline-flex rounded-full bg-canvas-2 p-0.5 ring-1 ring-line">
              {(
                [
                  ["start", "On the left", TextAlignLeftIcon],
                  ["middle", "In the middle", TextAlignCenterIcon],
                  ["end", "On the right", TextAlignRightIcon],
                ] as const
              ).map(([how, label, Icon]) => (
                <button key={how} type="button" aria-label={label} title={label} aria-pressed={style.align === how} disabled={readOnly} onClick={() => change({ align: style.align === how ? null : how })} className={`tap inline-flex size-9 items-center justify-center rounded-full transition-colors duration-150 ${style.align === how ? "bg-surface text-ink shadow-e1" : "text-ink-2 hover:text-ink"}`}>
                  <Icon size={16} weight="bold" aria-hidden />
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {t.notes.length > 0 ? (
          <ul role="status" className="grid gap-1 text-sm text-ink-2">
            {t.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        ) : null}
        {t.scaleWas !== null ? (
          <p role="status" className="text-sm text-ink-2">
            The words take more room, so the sheet chose a smaller drawing: it was at 1:{t.scaleWas.toLocaleString("en-US")}. To keep that scale, set it on the Sheet tab, or make the words smaller.
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2 border-t border-line pt-4 empty:hidden">
          {scope === "picked" && changeWords ? (
            <button type="button" disabled={readOnly} onClick={changeWords.open} className={buttonClasses("secondary", "sm")}>
              <PencilSimpleIcon size={16} weight="bold" aria-hidden /> Change the words
            </button>
          ) : null}
          {one ? (
            <>
              <button type="button" aria-pressed={t.taken !== null} onClick={t.copy} className={buttonClasses("secondary", "sm")}>
                <PaintBrushIcon size={16} weight="bold" aria-hidden /> Copy this look
              </button>
              <button type="button" disabled={readOnly} onClick={t.duplicate} className={buttonClasses("secondary", "sm")}>
                <CopyIcon size={16} weight="bold" aria-hidden /> Duplicate
              </button>
            </>
          ) : null}
          {scope === "picked" && t.keys.length > 0 && !isOwn && t.keys.some((k) => !ALWAYS_PRINTED.has(k)) ? (
            <button
              type="button"
              disabled={readOnly}
              onClick={() =>
                t.leaveOff(
                  t.keys.filter((k) => !ALWAYS_PRINTED.has(k)),
                  true,
                )
              }
              className={buttonClasses("secondary", "sm")}
            >
              <EyeSlashIcon size={16} weight="bold" aria-hidden /> Leave off the print
            </button>
          ) : null}
          {isOwn ? (
            <button type="button" disabled={readOnly} onClick={onRemove} className={buttonClasses("secondary", "sm")}>
              <TrashIcon size={16} weight="bold" aria-hidden /> Delete
            </button>
          ) : null}
          {scope === "picked" && moved ? (
            <button type="button" disabled={readOnly} onClick={onPutBack} className={buttonClasses("ghost", "sm")}>
              Put it back where it was
            </button>
          ) : null}
          {t.own ? (
            <button type="button" disabled={readOnly} onClick={t.clear} className={buttonClasses("ghost", "sm")}>
              {scope === "all" ? "Back to the sheet's lettering" : "Letter it like the rest"}
            </button>
          ) : null}
        </div>

        {t.taken ? (
          <div className="grid gap-2 rounded-sm bg-canvas-2 p-3">
            <p className="text-sm text-ink-2">
              The look of {t.taken.name.toLowerCase()} is copied. Choose other words on the sheet, or a kind of words above, then give it to them.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={readOnly || scope === "all"} onClick={t.paste} className={buttonClasses("primary", "sm")}>
                Give it to {scope === "picked" ? (t.keys.length > 1 ? `these ${t.keys.length}` : "this") : scope === "all" ? "them" : roleName(scope).toLowerCase()}
              </button>
              <button type="button" onClick={t.stopCopying} className={buttonClasses("ghost", "sm")}>
                Done
              </button>
            </div>
          </div>
        ) : null}

        {scope === "picked" && t.keys.length > 1 ? (
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-line`} className={LABEL_CLASSES}>
              Line up these {t.keys.length}
            </label>
            <select id={`${id}-line`} value="" disabled={readOnly} onChange={(e) => e.target.value && t.lineUp(e.target.value as LineUp)} className={select}>
              <option value="">Choose how</option>
              {LINE_UPS.map(([how, label]) => (
                <option key={how} value={how}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      <form
        className="grid gap-3 rounded-md bg-surface p-4 ring-1 ring-line"
        onSubmit={(e) => {
          e.preventDefault();
          if (onAddWords(words)) setWords("");
        }}
      >
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-new`} className={LABEL_CLASSES}>
            Add words to the sheet
          </label>
          <textarea id={`${id}-new`} value={words} rows={2} maxLength={400} disabled={readOnly} onChange={(e) => setWords(e.target.value)} placeholder="Not to be used for construction" className={textareaClasses()} />
        </div>
        <button type="submit" disabled={readOnly || !words.trim()} className={buttonClasses("secondary", "sm", "w-fit")}>
          <PlusIcon size={16} weight="bold" aria-hidden /> Put them on the sheet
        </button>
      </form>

      {off.length > 0 ? (
        <div className="grid gap-2 rounded-md bg-surface p-4 ring-1 ring-line">
          <p className="text-sm font-medium text-ink">Left off the print</p>
          <ul className="grid gap-1">
            {off.map((key) => (
              <li key={key} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-sm text-ink-2">{pieceName(key)}</span>
                <button type="button" disabled={readOnly} onClick={() => t.leaveOff([key], false)} className={buttonClasses("ghost", "sm", "shrink-0")}>
                  <EyeIcon size={16} weight="bold" aria-hidden /> Print it
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function Toggle({ on, disabled, onClick, children }: { on: boolean; disabled: boolean; onClick: (on: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} disabled={disabled} onClick={() => onClick(!on)} className={buttonClasses(on ? "primary" : "secondary", "sm", "px-4")}>
      {children}
    </button>
  );
}
