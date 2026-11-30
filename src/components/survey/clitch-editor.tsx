"use client";

import { ArrowsLeftRightIcon, PenNibIcon, TrashIcon, WarningCircleIcon } from "@/components/icons";
import { useState } from "react";
import { CLITCHES_MAX, clitchLeg, clitchName, clitchSays, isWell, landsBeside, onWell, type Clitch, type ClitchSide } from "@/core/survey/clitch";
import type { SurveyDocument } from "@/core/survey/document";
import type { SurveyPoint } from "@/core/survey/parcel";
import { buttonClasses } from "@/components/ui/button";
import { LABEL_CLASSES, inputClasses } from "@/components/ui/field";
import { clitchKey } from "@/core/survey/sketchintel/clitch-reads";
import { pointsFromNumbers } from "./selection-editor";

type Update = (change: (d: SurveyDocument) => void, key?: string) => void;
type Kind = "half" | "full";

/** One surveyed point by its number, or why not. */
function onePoint(text: string, points: readonly SurveyPoint[]): string | { problem: string } {
  const r = pointsFromNumbers(text, points);
  if ("problem" in r) return r;
  if (r.ids.length !== 1) return { problem: "Give one point number." };
  return r.ids[0]!;
}

/** The two lands either side of a line, named for the person: "lot 6A", the adjoining land's label, or the side. */
function sideNames(doc: SurveyDocument, points: readonly SurveyPoint[], from: string, to: string, at: number): Record<ClitchSide, string> {
  const byId = new Map(points.map((p) => [p.id, p]));
  const num = (id: string) => byId.get(id)?.pointId ?? "?";
  return landsBeside(doc, byId, { from, to, at }, num(from), num(to));
}

const pill = (on: boolean) => buttonClasses(on ? "primary" : "secondary", "sm");

/** Whose a boundary is, chosen by a press: one button for each side's land. Nothing is chosen until the surveyor presses. */
function SideChoice(props: { names: Record<ClitchSide, string>; value: ClitchSide | null; disabled: boolean; onChoose: (side: ClitchSide) => void }) {
  return (
    <div role="radiogroup" aria-label="Whose land the half is on" className="flex flex-wrap gap-2">
      {(["left", "right"] as const).map((side) => (
        <button key={side} type="button" role="radio" aria-checked={props.value === side} disabled={props.disabled} onClick={() => props.onChoose(side)} className={pill(props.value === side)}>
          {props.names[side].replace(/^./, (c) => c.toUpperCase())}
        </button>
      ))}
    </div>
  );
}

/**
 * Adding a clitch (stage 332, ADR 0335): on the line between two points next to each other on a line, lot or road the plan draws, or on
 * a well. Its kind, and a half's side, are the surveyor's to choose: nothing is chosen for them, and a building's side or a well takes a
 * full clitch only.
 */
export function AddClitch(props: { doc: SurveyDocument; points: readonly SurveyPoint[]; update: Update; readOnly: boolean; onAdded: (id: string) => void }) {
  const list = props.doc.clitches ?? [];
  const num = (id: string) => props.points.find((p) => p.id === id)?.pointId;
  const [on, setOn] = useState<"line" | "well">("line");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [well, setWell] = useState("");
  const [kind, setKind] = useState<Kind | null>(null);
  const [side, setSide] = useState<ClitchSide | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // The line, once both numbers name points next to each other on one: its kind decides what can go on it, and its lands name the sides.
  const a = on === "line" && from.trim() ? onePoint(from, props.points) : null;
  const b = on === "line" && to.trim() ? onePoint(to, props.points) : null;
  const both = typeof a === "string" && typeof b === "string" && a !== b ? ([a, b] as const) : null;
  const leg = both ? clitchLeg(props.doc, both[0], both[1]) : null;
  const building = leg?.kind === "building";
  const names = both && leg ? sideNames(props.doc, props.points, both[0], both[1], 0.5) : null;
  const layerLocked = leg ? Boolean(props.doc.layers[leg.layer]?.locked) : false;
  const readOnly = props.readOnly;
  const reset = () => (setFrom(""), setTo(""), setWell(""), setKind(null), setSide(null));
  const add = () => {
    if (list.length >= CLITCHES_MAX) return setProblem(`The plan holds ${CLITCHES_MAX} clitches, its most.`);
    const id = `cl-${crypto.randomUUID().slice(0, 8)}`;
    let made: Clitch;
    if (on === "well") {
      const p = onePoint(well, props.points);
      if (typeof p !== "string") return setProblem(p.problem);
      const point = props.points.find((x) => x.id === p)!;
      if (!isWell(props.doc, point)) return setProblem(`${point.pointId} isn't drawn as a well. Give it the well's code or symbol first.`);
      if (props.doc.layers.BOUNDARY_MARKS?.locked) return setProblem("The Boundary marks layer is locked: unlock it on the Layers tab to add one.");
      made = { id, kind: "full", point: p, bearing: 45 };
    } else {
      if (typeof a !== "string") return setProblem(a?.problem ?? "Give the line's first point.");
      if (typeof b !== "string") return setProblem(b?.problem ?? "Give the line's second point.");
      if (a === b) return setProblem("A clitch stands on a line between two different points.");
      if (!leg) return setProblem(`${num(a)} and ${num(b)} aren't next to each other on any line, lot or road the plan draws.`);
      if (leg.curved) return setProblem(`${num(a)} to ${num(b)} is drawn as a curve: a clitch isn't drawn on a curve yet.`);
      if (layerLocked) return setProblem("That line's layer is locked: unlock it on the Layers tab to add one.");
      if (!kind) return setProblem("Choose half or full.");
      if (kind === "half" && building) return setProblem("A building in a lot takes a full clitch.");
      if (kind === "half" && !side) return setProblem("Choose whose land the half is on.");
      made = kind === "half" ? { id, kind, from: a, to: b, at: 0.5, side: side! } : { id, kind, from: a, to: b, at: 0.5 };
    }
    setProblem(null);
    props.update((d) => void (d.clitches = [...(d.clitches ?? []), made]));
    reset();
    props.onAdded(id);
  };
  const ready = on === "well" ? Boolean(well.trim()) : Boolean(leg && !leg.curved && kind && (kind === "full" || side) && !(kind === "half" && building));
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <span className={LABEL_CLASSES}>Add a clitch</span>
      <div role="radiogroup" aria-label="Where the clitch goes" className="flex flex-wrap gap-2">
        <button type="button" role="radio" aria-checked={on === "line"} disabled={readOnly} onClick={() => (setOn("line"), setProblem(null))} className={pill(on === "line")}>
          On a line
        </button>
        <button type="button" role="radio" aria-checked={on === "well"} disabled={readOnly} onClick={() => (setOn("well"), setProblem(null))} className={pill(on === "well")}>
          On a well
        </button>
      </div>
      {on === "line" ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <input value={from} disabled={readOnly} onChange={(e) => (setFrom(e.target.value), setSide(null))} placeholder="From" aria-label="Clitch's line from point" className={inputClasses("w-24 font-mono")} />
            <input value={to} disabled={readOnly} onChange={(e) => (setTo(e.target.value), setSide(null))} placeholder="To" aria-label="Clitch's line to point" className={inputClasses("w-24 font-mono")} />
          </div>
          {both && !leg ? <span className="text-sm text-ink-3">{`${num(both[0])} and ${num(both[1])} aren't next to each other on a line the plan draws.`}</span> : null}
          {leg?.curved ? <span className="text-sm text-ink-3">{`${num(both![0])} to ${num(both![1])} is drawn as a curve: a clitch isn't drawn on a curve yet.`}</span> : null}
          {leg && !leg.curved ? (
            <>
              <div role="radiogroup" aria-label="Half or full clitch" className="flex flex-wrap gap-2">
                <button type="button" role="radio" aria-checked={kind === "half"} disabled={readOnly || building} onClick={() => setKind("half")} className={pill(kind === "half")}>
                  Half: one land&apos;s
                </button>
                <button type="button" role="radio" aria-checked={kind === "full"} disabled={readOnly} onClick={() => (setKind("full"), setSide(null))} className={pill(kind === "full")}>
                  Full: both lands&apos;
                </button>
              </div>
              {building ? <span className="text-sm text-ink-3">This is a building&apos;s side: a building in a lot takes a full clitch.</span> : null}
              {kind === "half" && names ? (
                <>
                  <span className="text-sm text-ink-2">The half goes on the side of the land the boundary belongs to.</span>
                  <SideChoice names={names} value={side} disabled={readOnly} onChoose={setSide} />
                </>
              ) : null}
            </>
          ) : null}
        </>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <input value={well} disabled={readOnly} onChange={(e) => setWell(e.target.value)} placeholder="Well's point" aria-label="The well's point number" className={inputClasses("w-32 font-mono")} />
          <span className="text-sm text-ink-3">A well takes a full clitch.</span>
        </div>
      )}
      <button type="submit" disabled={readOnly || !ready} className={buttonClasses("secondary", "md", "w-fit")}>
        <PenNibIcon size={16} weight="bold" aria-hidden /> Add the clitch
      </button>
      {list.length > 0 ? (
        // Every clitch, so one can be opened even when it isn't drawn (its line gone, or its layer hidden).
        <ul aria-label="Clitches" className="flex flex-wrap gap-2">
          {list.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => props.onAdded(c.id)} className={buttonClasses("ghost", "sm")}>
                {clitchName(c, num)}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {problem ? (
        <p role="alert" className="flex items-start gap-2 text-sm text-failed">
          <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          {problem}
        </p>
      ) : null}
    </form>
  );
}

/** The usual sizes offered, times the usual. */
const SIZES: [number, string][] = [
  [0.75, "Smaller"],
  [1, "As usual"],
  [1.5, "Larger"],
  [2, "Largest"],
];

/**
 * A selected clitch (stage 332): what it says, and its kind, side, place along the line, look and removal. A change of kind or side is
 * the surveyor's press and nothing else: making a full one half asks whose land the half goes on before anything changes.
 */
export function ClitchEditor(props: { id: string; doc: SurveyDocument; points: readonly SurveyPoint[]; update: Update; readOnly: boolean; onRemoved: () => void }) {
  const c = (props.doc.clitches ?? []).find((x) => x.id === props.id);
  const [askingSide, setAskingSide] = useState(false);
  const [bearingText, setBearingText] = useState(c && onWell(c) ? String(c.bearing) : "");
  if (!c) return null;
  const leg = onWell(c) ? null : clitchLeg(props.doc, c.from, c.to);
  const layer = onWell(c) ? "BOUNDARY_MARKS" : leg?.layer;
  const readOnly = props.readOnly || Boolean(layer && props.doc.layers[layer]?.locked);
  const set = (change: (x: Clitch) => Clitch, key?: string) =>
    props.update((d) => {
      d.clitches = (d.clitches ?? []).map((x) => (x.id === c.id ? change(x) : x));
    }, key);
  const names = !onWell(c) && leg ? sideNames(props.doc, props.points, c.from, c.to, c.at) : null;
  return (
    <div className="mt-4 grid gap-3">
      <p className="text-sm text-ink-2">{clitchSays(props.doc, props.points, c)}</p>
      {!onWell(c) && !leg ? <p className="text-sm text-ink-3">Its line isn&apos;t on the plan any more, so it isn&apos;t drawn.</p> : null}
      {!onWell(c) ? (
        <div className="grid gap-2">
          <span className={LABEL_CLASSES}>Whose it is</span>
          <div role="radiogroup" aria-label="Half or full clitch" className="flex flex-wrap gap-2">
            <button type="button" role="radio" aria-checked={c.kind === "half" || askingSide} disabled={readOnly || !leg || leg.kind === "building" || c.kind === "half"} onClick={() => setAskingSide(true)} className={pill(c.kind === "half" || askingSide)}>
              Half: one land&apos;s
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={c.kind === "full" && !askingSide}
              disabled={readOnly || (c.kind === "full" && !askingSide)}
              onClick={() => {
                setAskingSide(false);
                if (c.kind === "half") set((x) => (onWell(x) ? x : { id: x.id, kind: "full", from: x.from, to: x.to, at: x.at, ...(x.mirror ? { mirror: x.mirror } : {}), ...(x.size ? { size: x.size } : {}) }));
              }}
              className={pill(c.kind === "full" && !askingSide)}
            >
              Full: both lands&apos;
            </button>
          </div>
          {leg?.kind === "building" && c.kind === "full" ? <span className="text-sm text-ink-3">A building in a lot takes a full clitch.</span> : null}
          {(c.kind === "half" || askingSide) && names ? (
            <>
              <span className="text-sm text-ink-2">{askingSide && c.kind === "full" ? "Choose whose land the half goes on. Nothing changes until you do." : "The half is on the side of the land the boundary belongs to."}</span>
              <SideChoice
                names={names}
                value={c.kind === "half" ? c.side : null}
                disabled={readOnly}
                onChoose={(side) => {
                  setAskingSide(false);
                  set((x) => (onWell(x) ? x : { id: x.id, kind: "half", from: x.from, to: x.to, at: x.at, side, ...(x.mirror ? { mirror: x.mirror } : {}), ...(x.size ? { size: x.size } : {}) }));
                }}
              />
            </>
          ) : null}
          <label className="grid gap-1">
            <span className={LABEL_CLASSES}>Where along the line</span>
            <input
              type="range"
              min={5}
              max={95}
              step={1}
              value={Math.round(c.at * 100)}
              disabled={readOnly}
              aria-valuetext={`${Math.round(c.at * 100)}% of the way`}
              onChange={(e) => set((x) => (onWell(x) ? x : { ...x, at: Number(e.target.value) / 100 }), `clitch-at:${c.id}`)}
              className="tap w-full accent-[var(--color-accent)]"
            />
            <span className="text-sm text-ink-3">{`${Math.round(c.at * 100)}% of the way from ${props.points.find((p) => p.id === c.from)?.pointId ?? "?"} to ${props.points.find((p) => p.id === c.to)?.pointId ?? "?"}.`}</span>
          </label>
        </div>
      ) : (
        <label className="grid gap-1">
          <span className={LABEL_CLASSES}>Where on the well&apos;s rim, degrees clockwise from north</span>
          <input
            type="number"
            step={5}
            min={0}
            max={360}
            value={bearingText}
            disabled={readOnly}
            onChange={(e) => {
              setBearingText(e.target.value);
              const v = e.target.value.trim() === "" ? NaN : Number(e.target.value);
              if (!Number.isFinite(v)) return;
              const held = Math.max(0, Math.min(360, v));
              if (held !== v) setBearingText(String(held));
              set((x) => (onWell(x) ? { ...x, bearing: held } : x), `clitch-bearing:${c.id}`);
            }}
            className={inputClasses("w-32")}
          />
        </label>
      )}
      <div className="grid gap-2">
        <span className={LABEL_CLASSES}>Size</span>
        <div role="radiogroup" aria-label="Clitch size" className="flex flex-wrap gap-2">
          {SIZES.map(([v, label]) => (
            <button key={v} type="button" role="radio" aria-checked={(c.size ?? 1) === v} disabled={readOnly} onClick={() => set(({ size: _, ...x }) => (void _, v === 1 ? x : { ...x, size: v }) as Clitch)} className={pill((c.size ?? 1) === v)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <button type="button" disabled={readOnly} onClick={() => set(({ mirror, ...x }) => (mirror ? x : { ...x, mirror: true }) as Clitch)} className={buttonClasses("secondary", "sm", "w-fit")}>
        <ArrowsLeftRightIcon size={16} weight="bold" aria-hidden /> Turn its hooks the other way
      </button>
      <button
        type="button"
        disabled={readOnly}
        onClick={() => {
          props.update((d) => {
            const rest = (d.clitches ?? []).filter((x) => x.id !== c.id);
            if (rest.length > 0) d.clitches = rest;
            else delete d.clitches;
            // One drawn from the sketch, taken off: left off, so the next read doesn't draw it again (stage 333). Its card says so.
            if (c.id.startsWith("sk-") && !onWell(c)) d.kept = [...new Set([...d.kept, clitchKey(c.from, c.to)])];
            delete d.provenance[`clitch:${c.id}`];
          });
          props.onRemoved();
        }}
        className={buttonClasses("ghost", "sm", "w-fit")}
      >
        <TrashIcon size={16} weight="bold" aria-hidden /> Remove this clitch
      </button>
    </div>
  );
}
