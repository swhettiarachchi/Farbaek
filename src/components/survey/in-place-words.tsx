"use client";

import { CheckIcon, WarningCircleIcon } from "@/components/icons";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { buttonClasses } from "@/components/ui/button";
import { inputClasses, textareaClasses } from "@/components/ui/field";
import type { WordsInPlace } from "@/core/survey/sheet/in-place";

/**
 * A plan's words changed where they're printed (stage 351, ADR 0353): the field opens over the words on the sheet, Enter or Save keeps
 * the change and Escape or Cancel leaves it. Presses and keys stay here, so typing never moves or zooms the sheet underneath.
 *
 * Words put on the sheet by hand (stage 371) may run over several lines: there Enter starts a line, and Ctrl or Cmd with it keeps them.
 */
export function InPlaceWords(props: {
  field: WordsInPlace;
  /** Where to open, in pixels from the sheet's top left corner, and the sheet's size on the screen. */
  at: { left: number; top: number };
  box: { width: number; height: number };
  /** Keeps the words, or says why it can't. */
  onSave: (value: string) => string | null;
  onCancel: () => void;
}) {
  const id = useId();
  // One line of words: a clause typed on the Sheet tab over several lines opens with spaces where its line ends were, since a line of
  // text would drop them and glue the words together (stage 351 review). Saved as opened, nothing changes.
  // A date kept as an old plan wrote it (15.01.2020) opens as the date it is; saved as opened, nothing changes either way.
  const opened = props.field.date ? props.field.value.replace(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/, (_, d: string, m: string, y: string) => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`) : props.field.lines ? props.field.value : props.field.value.replace(/\s*\n\s*/g, " ");
  const [value, setValue] = useState(opened);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  // Focused without scrolling the sheet's box under it (stage 351 review): the sheet's own view says where it is.
  useEffect(() => {
    input.current?.focus({ preventScroll: true });
    if (!props.field.date) input.current?.select();
  }, [props.field.date]);
  const width = Math.max(200, Math.min(props.box.width - 16, 352));
  const left = Math.max(8, Math.min(props.at.left, props.box.width - width - 8));
  // Under the words where there's room, else over them; always inside the sheet's box.
  const height = (problem ? 148 : 120) + (props.field.lines ? 40 : 0);
  const wanted = props.at.top + height + 8 <= props.box.height ? props.at.top : props.at.top - height - 36;
  const top = Math.max(8, Math.min(wanted, props.box.height - height - 8));
  const keep = () => {
    if (value === opened) return props.onCancel();
    setProblem(props.onSave(value));
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    keep();
  };
  return (
    <form
      onSubmit={save}
      role="dialog"
      data-in-place=""
      aria-label={`Change ${props.field.label.toLowerCase()}`}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") props.onCancel();
        // Ctrl or Cmd+S keeps the words, as it saves the plan elsewhere: never the browser's "Save page".
        if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "s" || (e.key === "Enter" && props.field.lines))) {
          e.preventDefault();
          keep();
        }
      }}
      style={{ left, top, width }}
      className="absolute z-20 grid gap-2 rounded-md bg-surface p-3 shadow-e3 ring-1 ring-line"
    >
      <label htmlFor={id} className="text-xs font-medium text-ink-3">
        {props.field.label}
      </label>
      {props.field.lines ? (
        <textarea
          id={id}
          ref={input}
          value={value}
          rows={2}
          maxLength={props.field.max}
          onChange={(e) => {
            setValue(e.target.value);
            setProblem(null);
          }}
          className={textareaClasses("resize-none")}
        />
      ) : (
        <input
          id={id}
          // The words open ready to type over, as a CAD program's text edit does.
          ref={input}
          type={props.field.date ? "date" : "text"}
          value={value}
          maxLength={props.field.max}
          onChange={(e) => {
            setValue(e.target.value);
            setProblem(null);
          }}
          className={inputClasses()}
        />
      )}
      {problem ? (
        <p role="alert" className="flex items-start gap-2 text-sm text-failed">
          <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClasses("primary", "sm")}>
          <CheckIcon size={16} weight="bold" aria-hidden /> Save
        </button>
        <button type="button" onClick={props.onCancel} className={buttonClasses("ghost", "sm")}>
          Cancel
        </button>
      </div>
    </form>
  );
}
