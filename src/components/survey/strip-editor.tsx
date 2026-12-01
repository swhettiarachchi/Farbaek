"use client";

import { TrashIcon, WarningCircleIcon, PlusIcon } from "@/components/icons";
import { useState } from "react";
import type { SurveyDocument } from "@/core/survey/document";
import type { SurveyPoint } from "@/core/survey/parcel";
import { STRIPS_MAX, STRIP_WORDS, addStrip, removeStrip, withStripWidth } from "@/core/survey/strips";
import { buttonClasses } from "@/components/ui/button";
import { LABEL_CLASSES, inputClasses } from "@/components/ui/field";
import { pointsFromNumbers } from "./selection-editor";

type Update = (change: (d: SurveyDocument) => void, key?: string) => void;

/** The draft made the next plan, fields the next plan leaves out taken out too. */
function becomes(d: SurveyDocument, next: SurveyDocument): void {
  for (const k of Object.keys(d) as (keyof SurveyDocument)[]) if (!(k in next)) delete d[k];
  Object.assign(d, next);
}

/** One surveyed point by its number, or why not. */
function onePoint(text: string, points: readonly SurveyPoint[]): string | { problem: string } {
  const r = pointsFromNumbers(text, points);
  if ("problem" in r) return r;
  if (r.ids.length !== 1) return { problem: "Give one point number." };
  return r.ids[0]!;
}

const Problem = ({ text }: { text: string }) => (
  <p role="alert" className="flex items-start gap-2 text-sm text-failed">
    <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
    {text}
  </p>
);

/**
 * Adding a reservation strip along a lot's side (stage 336, ADR 0339): the side's two surveyed posts, the strip's width and where that
 * width is from (the old plan or the deed), and its words. The lot then runs to the strip's outer edge, as a practising surveyor draws it.
 */
export function AddStrip(props: { doc: SurveyDocument; points: readonly SurveyPoint[]; update: Update; readOnly: boolean; onAdded: (id: string) => void }) {
  const list = props.doc.strips ?? [];
  const num = (id: string) => props.points.find((p) => p.id === id)?.pointId ?? "?";
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [width, setWidth] = useState("");
  const [words, setWords] = useState(STRIP_WORDS);
  const [source, setSource] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const readOnly = props.readOnly || Boolean(props.doc.layers.BOUNDARY?.locked);
  const add = () => {
    const a = onePoint(from, props.points);
    if (typeof a !== "string") return setProblem(a.problem);
    const b = onePoint(to, props.points);
    if (typeof b !== "string") return setProblem(b.problem);
    const m = Number(width);
    const r = addStrip(props.doc, props.points, { from: a, to: b, m: width.trim() === "" ? NaN : m, label: words, source });
    if ("problem" in r) return setProblem(r.problem);
    setProblem(null);
    props.update((d) => becomes(d, r.document));
    setFrom("");
    setTo("");
    setWidth("");
    props.onAdded(r.id);
  };
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <span className={LABEL_CLASSES}>Add a reservation strip along a lot&apos;s side</span>
      <div className="flex flex-wrap items-end gap-2">
        <input value={from} disabled={readOnly} onChange={(e) => setFrom(e.target.value)} placeholder="From" aria-label="The strip's side from point" className={inputClasses("w-24 font-mono")} />
        <input value={to} disabled={readOnly} onChange={(e) => setTo(e.target.value)} placeholder="To" aria-label="The strip's side to point" className={inputClasses("w-24 font-mono")} />
        <input value={width} type="number" min={0.01} max={20} step={0.01} disabled={readOnly} onChange={(e) => setWidth(e.target.value)} placeholder="Width, m" aria-label="The strip's width, metres" className={inputClasses("w-32")} />
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <input value={words} maxLength={40} disabled={readOnly} onChange={(e) => setWords(e.target.value)} aria-label="The strip's words" className={inputClasses("w-48")} />
        <input value={source} maxLength={120} disabled={readOnly} onChange={(e) => setSource(e.target.value)} placeholder="From the old plan or deed" aria-label="Where the width is from" className={inputClasses("min-w-0 flex-1")} />
      </div>
      <button type="submit" disabled={readOnly || !from.trim() || !to.trim() || !width.trim() || !source.trim() || list.length >= STRIPS_MAX} className={buttonClasses("secondary", "md", "w-fit")}>
        <PlusIcon size={16} weight="bold" aria-hidden /> Add the strip
      </button>
      <span className="text-sm text-ink-3">The lot runs to the strip&apos;s outer edge, and its extent includes the strip; the posts&apos; line is drawn inside it.</span>
      {list.length > 0 ? (
        <ul aria-label="Reservation strips" className="flex flex-wrap gap-2">
          {list.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => props.onAdded(s.id)} className={buttonClasses("ghost", "sm")}>
                {`${s.label || "Strip"} along ${num(s.from)} to ${num(s.to)}`}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {problem ? <Problem text={problem} /> : null}
    </form>
  );
}

/** A selected reservation strip (stage 336): what it does, its width, words and source, and removing it. */
export function StripEditor(props: { id: string; doc: SurveyDocument; points: readonly SurveyPoint[]; update: Update; readOnly: boolean; onRemoved: () => void }) {
  const s = (props.doc.strips ?? []).find((x) => x.id === props.id);
  const [typing, setTyping] = useState<string | null>(null);
  const [citing, setCiting] = useState<string | null>(null);
  if (!s) return null;
  const num = (id: string) => props.points.find((p) => p.id === id)?.pointId ?? "?";
  const readOnly = props.readOnly || Boolean(props.doc.layers.BOUNDARY?.locked);
  const set = (change: (x: NonNullable<SurveyDocument["strips"]>[number]) => void, key?: string) =>
    props.update((d) => {
      const x = (d.strips ?? []).find((y) => y.id === s.id);
      if (x) change(x);
    }, key);
  const shown = typing ?? String(s.m);
  const value = Number(shown);
  const valid = shown.trim() !== "" && Number.isFinite(value) && value >= 0.01 && value <= 20;
  return (
    <div className="mt-4 grid gap-3">
      <p className="text-sm text-ink-2">{`The lot runs to this strip's outer edge, ${s.m.toFixed(2)} m outside the posts ${num(s.from)} and ${num(s.to)}, from ${s.source}. Its corners there are worked out from that width, not surveyed.`}</p>
      <label className="grid gap-1">
        <span className={LABEL_CLASSES}>Width, metres on the ground</span>
        <input
          type="number"
          min={0.01}
          max={20}
          step={0.01}
          value={shown}
          disabled={readOnly}
          onFocus={() => setTyping(String(s.m))}
          onBlur={() => setTyping(null)}
          onChange={(e) => {
            setTyping(e.target.value);
            const v = Number(e.target.value);
            if (e.target.value.trim() !== "" && Number.isFinite(v) && v >= 0.01 && v <= 20) props.update((d) => becomes(d, withStripWidth(d, s.id, v)), `strip-width:${s.id}`);
          }}
          className={inputClasses("w-32")}
        />
        {typing !== null && !valid ? <span className="text-sm text-failed">{`Give a width from 0.01 to 20 metres. The strip keeps ${s.m} m until then.`}</span> : null}
      </label>
      <label className="grid gap-1">
        <span className={LABEL_CLASSES}>Words along it</span>
        <input value={s.label} maxLength={40} disabled={readOnly} onChange={(e) => set((x) => void (x.label = e.target.value), `strip-label:${s.id}`)} className={inputClasses()} />
      </label>
      <label className="grid gap-1">
        <span className={LABEL_CLASSES}>Where the width is from</span>
        <input
          value={citing ?? s.source}
          maxLength={120}
          disabled={readOnly}
          onFocus={() => setCiting(s.source)}
          onBlur={() => setCiting(null)}
          onChange={(e) => {
            setCiting(e.target.value);
            // A strip's width is always from somewhere: an empty source is never saved.
            if (e.target.value.trim()) set((x) => void (x.source = e.target.value), `strip-source:${s.id}`);
          }}
          className={inputClasses()}
        />
        {citing !== null && !citing.trim() ? <span className="text-sm text-failed">{`Say where the width is from: the old plan or the deed. The strip keeps "${s.source}" until then.`}</span> : null}
      </label>
      <button
        type="button"
        disabled={readOnly}
        onClick={() => {
          props.update((d) => becomes(d, removeStrip(d, s.id)));
          props.onRemoved();
        }}
        className={buttonClasses("ghost", "sm", "w-fit")}
      >
        <TrashIcon size={16} weight="bold" aria-hidden /> Remove this strip: the lot runs to its posts again
      </button>
    </div>
  );
}
