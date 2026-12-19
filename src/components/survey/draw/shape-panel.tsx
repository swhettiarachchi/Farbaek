"use client";

/**
 * A selected line's geometry, to the millimetre (stage 365, ADR 0373): its sides with their lengths and bearings, one side or corner picked to
 * change, the whole moved by typed metres. And a point drawn by hand: its name, where it stands, what uses it, and back to the surveyed point.
 *
 * Every figure shown is worked out from the points. A length or bearing typed here moves a point and is worked out again: nothing is ever
 * written over the drawing, and a surveyed point itself never moves.
 */
import { useId, useState, type ReactNode } from "react";
import { ArrowCounterClockwiseIcon, PlusIcon, TrashIcon, WarningCircleIcon } from "@/components/icons";
import { formatDms, parseBearing, toDms } from "@/core/survey/angles";
import { drawnWords } from "@/core/survey/drawn";
import type { SurveyDocument } from "@/core/survey/document";
import { moveShape, refKey, sidesOf, usesOf, type Side } from "@/core/survey/hand-tools";
import { insertVertex, lineOf, moveSideOff, placesOf, placeVertex, putBack, removeEntity, removeSide, removeVertex, renameDrawn, setDrawnAt, setLeg, type Edited, type Hand, type LineRef } from "@/core/survey/manual";
import type { SurveyPoint } from "@/core/survey/parcel";
import { placeAt, typedMetres } from "@/core/survey/snap";
import { buttonClasses } from "@/components/ui/button";
import { LABEL_CLASSES, inputClasses } from "@/components/ui/field";

/** One side or one corner of the selected line. */
export type Part = { entity: string; ref: LineRef; leg: number } | { entity: string; ref: LineRef; index: number };

const bearingWords = (s: Side) => (s.bearing === null ? "None" : formatDms(toDms(s.bearing, 0)));

function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 text-sm text-failed">
      <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
      {children}
    </p>
  );
}

/** Two short fields and a press, for figures typed. */
function Pair(props: { title: string; a: [string, string]; b: [string, string]; button: string; disabled: boolean; decimal?: boolean; onApply: (a: string, b: string) => string | null; hint?: string }) {
  const [a, setA] = useState(props.a[1]);
  const [b, setB] = useState(props.b[1]);
  const [problem, setProblem] = useState<string | null>(null);
  const same = a.trim() === props.a[1].trim() && b.trim() === props.b[1].trim();
  const uid = useId();
  return (
    <form
      className="grid gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        setProblem(props.onApply(a, b));
      }}
    >
      <span className={LABEL_CLASSES}>{props.title}</span>
      <div className="flex items-end gap-2">
        {(
          [
            [props.a[0], a, setA],
            [props.b[0], b, setB],
          ] as const
        ).map(([name, value, set]) => (
          <label key={name} className="grid min-w-0 flex-1 gap-1">
            <span className="text-xs text-ink-3">{name}</span>
            <input value={value} disabled={props.disabled} onChange={(e) => set(e.target.value)} inputMode={props.decimal === false ? "text" : "decimal"} autoComplete="off" aria-describedby={props.hint ? `${uid}-hint` : undefined} className={inputClasses("px-2.5 font-mono")} />
          </label>
        ))}
        <button type="submit" disabled={props.disabled || same || (a.trim() === "" && b.trim() === "")} className={buttonClasses("secondary", "sm", "px-3.5")}>
          {props.button}
        </button>
      </div>
      {props.hint ? (
        <span id={`${uid}-hint`} className="text-sm text-ink-3">
          {props.hint}
        </span>
      ) : null}
      {problem ? <Problem>{problem}</Problem> : null}
    </form>
  );
}

const fixed = (v: number) => v.toFixed(3);

export function ShapePanel(props: {
  entity: string;
  refs: readonly LineRef[];
  doc: SurveyDocument;
  points: readonly SurveyPoint[];
  part: Part | null;
  onPart: (p: Part | null) => void;
  hand: () => Hand;
  /** Puts an edit on the plan, or says over the drawing why not. Returns whether it did. */
  commit: (r: Edited) => boolean;
  readOnly: boolean;
}) {
  const { doc, points, refs, part, entity } = props;
  const [stay, setStay] = useState<"from" | "to">("from");
  const locked = refs.some((r) => lineOf(doc, r)?.locked);
  const off = props.readOnly || locked;
  const apply = (r: Edited): string | null => (r.ok ? (props.commit(r), null) : r.problem);
  const lists = refs.map((ref) => ({ ref, sides: sidesOf(doc, points, ref) }));
  const picked = part && "leg" in part ? lists.find((l) => refKey(l.ref) === refKey(part.ref))?.sides.find((s) => s.leg === part.leg) : undefined;
  const corner = part && "index" in part ? placesOf(doc, points).get(lineOf(doc, part.ref)?.list[part.index] ?? "") : undefined;
  const surveyed = corner ? points.some((p) => p.id === corner.id) : false;
  return (
    <div className="mt-4 grid gap-4 border-t border-line pt-4">
      {lists.map(({ ref, sides }) => (
        <div key={refKey(ref)} className="grid gap-1.5">
          <span className={LABEL_CLASSES}>{ref.owner === "road" ? `Edge ${ref.edge}` : "Sides"}</span>
          <div className="max-h-64 overflow-y-auto rounded-sm ring-1 ring-line">
            <table className="w-full text-left text-label tabular">
              <thead className="sr-only">
                <tr>
                  <th>Side</th>
                  <th>Length</th>
                  <th>Bearing</th>
                </tr>
              </thead>
              <tbody>
                {sides.map((s) => {
                  const on = part !== null && "leg" in part && part.leg === s.leg && refKey(part.ref) === refKey(ref);
                  return (
                    <tr key={s.leg} className={`border-b border-line last:border-0 ${on ? "bg-canvas-2" : ""}`}>
                      <td className="p-0">
                        <button type="button" aria-pressed={on} onClick={() => props.onPart(on ? null : { entity, ref, leg: s.leg })} className="min-h-10 w-full px-2.5 text-left font-medium text-ink hover:text-accent pointer-coarse:min-h-11">
                          {s.from.name} to {s.to.name}
                        </button>
                      </td>
                      <td className="px-1.5 text-right text-ink-2">{fixed(s.distance)} m</td>
                      <td className="whitespace-nowrap px-2.5 text-right text-ink-2">{s.curved ? "On a curve" : bearingWords(s)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {locked && !props.readOnly ? <p className="text-sm text-ink-3">Its layer is locked: unlock it on the Layers tab to change it.</p> : null}

      {picked && part && "leg" in part ? (
        <div className="grid gap-3 rounded-md bg-canvas-2 p-3">
          <p className="text-sm font-medium text-ink">
            Side {picked.from.name} to {picked.to.name}
          </p>
          {picked.curved ? (
            <p className="text-sm text-ink-2">It&apos;s part of a curve, so its length isn&apos;t typed: move the curve&apos;s points instead.</p>
          ) : (
            <>
              <fieldset className="grid gap-1" disabled={off}>
                <legend className="text-xs text-ink-3">When its length or bearing changes</legend>
                <div className="flex flex-wrap gap-x-4">
                  {(["from", "to"] as const).map((k) => (
                    <label key={k} className="flex min-h-10 items-center gap-2 text-sm text-ink">
                      <input type="radio" checked={stay === k} onChange={() => setStay(k)} className="size-5 accent-[var(--color-accent)]" />
                      {picked[k].name} stays
                    </label>
                  ))}
                </div>
              </fieldset>
              <Pair
                key={`${refKey(part.ref)}:${part.leg}:${fixed(picked.distance)}:${bearingWords(picked)}`}
                title="Length and bearing"
                a={["Metres", fixed(picked.distance)]}
                b={["Bearing", picked.bearing === null ? "" : bearingWords(picked)]}
                button="Apply"
                decimal={false}
                disabled={off}
                onApply={(m, b) => {
                  const distance = m.trim() === fixed(picked.distance) ? undefined : typedMetres(m);
                  if (distance === null) return "Give the length in metres, such as 12.50.";
                  const typed = b.trim() === (picked.bearing === null ? "" : bearingWords(picked)) ? undefined : parseBearing(b);
                  if (typed === null) return "Give the bearing as 123 45 10, 123.7528 or N 45 30 E.";
                  return apply(setLeg(doc, props.hand(), part.ref, part.leg, { ...(distance === undefined ? {} : { distance }), ...(typed === undefined ? {} : { bearing: typed.degrees }) }, stay === "from" ? "to" : "from"));
                }}
              />
            </>
          )}
          <SideOff key={`off:${refKey(part.ref)}:${part.leg}`} disabled={off} names={[picked.from.name, picked.to.name]} onApply={(out) => apply(moveSideOff(doc, props.hand(), part.ref, part.leg, out))} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={off}
              onClick={() => {
                const all = placesOf(doc, points);
                const [a, b] = [all.get(picked.from.id)!, all.get(picked.to.id)!];
                if (props.commit(insertVertex(doc, props.hand(), part.ref, part.leg, { e: (a.e + b.e) / 2, n: (a.n + b.n) / 2, how: "placed" }))) props.onPart({ entity, ref: part.ref, index: part.leg + 1 });
              }}
              className={buttonClasses("secondary", "sm")}
            >
              <PlusIcon size={16} weight="bold" aria-hidden /> Add a corner
            </button>
            {part.ref.owner === "feature" ? (
              <button type="button" disabled={off} onClick={() => props.commit(removeSide(doc, props.hand(), part.ref, part.leg)) && props.onPart(null)} className={buttonClasses("ghost", "sm")}>
                <TrashIcon size={16} weight="bold" aria-hidden /> Take this side off
              </button>
            ) : null}
          </div>
        </div>
      ) : corner && part && "index" in part ? (
        <div className="grid gap-3 rounded-md bg-canvas-2 p-3">
          <p className="text-sm text-ink-2">
            <span className="font-medium text-ink">Corner {corner.pointId}.</span> {surveyed ? "A surveyed point. Moving the corner here draws a new point and leaves the surveyed one where it was measured." : "Not surveyed."}
          </p>
          <Pair
            key={`${corner.id}:${fixed(corner.e)}:${fixed(corner.n)}`}
            title="Where it stands"
            a={["E", fixed(corner.e)]}
            b={["N", fixed(corner.n)]}
            button="Move"
            disabled={off}
            onApply={(e, n) => {
              const at = placeAt(e, n);
              return "problem" in at ? at.problem : apply(placeVertex(doc, props.hand(), part.ref, part.index, { ...at, how: "typed" }));
            }}
          />
          <button type="button" disabled={off} onClick={() => props.commit(removeVertex(doc, props.hand(), part.ref, part.index)) && props.onPart(null)} className={buttonClasses("ghost", "sm", "w-fit")}>
            <TrashIcon size={16} weight="bold" aria-hidden /> Take this corner off
          </button>
        </div>
      ) : off ? null : (
        <p className="text-sm text-ink-3">Tap a side here, or tap the line again on the sheet, to change one side. Drag a corner to move it.</p>
      )}

      <Pair
        key={`by:${entity}:${JSON.stringify(refs.map((r) => lineOf(doc, r)?.list))}`}
        title="Move all of it by"
        a={["Metres east", ""]}
        b={["Metres north", ""]}
        button="Move"
        disabled={off}
        hint="Minus for west or south."
        onApply={(e, n) => {
          const [dE, dN] = [e.trim() ? typedMetres(e) : 0, n.trim() ? typedMetres(n) : 0];
          return dE === null || dN === null ? "Give metres, such as 1.25 or -0.80." : apply(moveShape(doc, props.hand(), refs, dE, dN));
        }}
      />
    </div>
  );
}

/** A side moved square to itself by typed metres, to either hand looking along it. */
function SideOff({ names, disabled, onApply }: { names: [string, string]; disabled: boolean; onApply: (out: number) => string | null }) {
  const [m, setM] = useState("");
  const [hand, setHand] = useState<"left" | "right">("left");
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="grid gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        const v = typedMetres(m);
        setProblem(v === null || v === 0 ? "Give the distance in metres, such as 1.50." : onApply(hand === "left" ? v : -v));
      }}
    >
      <span className={LABEL_CLASSES}>Move it square to itself</span>
      <div className="flex items-end gap-2">
        <label className="grid min-w-0 flex-1 gap-1">
          <span className="text-xs text-ink-3">Metres</span>
          <input value={m} disabled={disabled} onChange={(e) => setM(e.target.value)} inputMode="decimal" autoComplete="off" className={inputClasses("px-2.5 font-mono")} />
        </label>
        <label className="grid min-w-0 flex-1 gap-1">
          <span className="truncate text-xs text-ink-3">
            From {names[0]} to {names[1]}
          </span>
          <select value={hand} disabled={disabled} onChange={(e) => setHand(e.target.value as "left" | "right")} className={inputClasses("px-2.5")}>
            <option value="left">To the left</option>
            <option value="right">To the right</option>
          </select>
        </label>
        <button type="submit" disabled={disabled || m.trim() === ""} className={buttonClasses("secondary", "sm", "px-3.5")}>
          Move
        </button>
      </div>
      {problem ? <Problem>{problem}</Problem> : null}
    </form>
  );
}

/** A point of the plan: what uses it, and for one drawn by hand its name, where it stands, and back to the surveyed point it stands in for. */
export function PointPanel(props: { id: string; doc: SurveyDocument; points: readonly SurveyPoint[]; hand: () => Hand; commit: (r: Edited) => boolean; onOpen: (entity: string | null) => void; readOnly: boolean }) {
  const { id, doc, points } = props;
  const p = placesOf(doc, points).get(id);
  const drawn = (doc.constructed ?? []).find((c) => c.id === id);
  const byHand = drawn?.kind === "drawn" ? drawn : null;
  const uses = usesOf(doc, id);
  const [name, setName] = useState(byHand?.name ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  if (!p) return null;
  const of = byHand?.of ? points.find((x) => x.id === byHand.of) : undefined;
  return (
    <div className="mt-4 grid gap-4 border-t border-line pt-4">
      {byHand ? (
        <>
          <p className="text-sm text-ink-2">Not surveyed: {drawnWords(byHand, new Map(points.map((x) => [x.id, x])))}.</p>
          <form
            className="grid gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              const r = renameDrawn(doc, props.hand(), id, name);
              setProblem(r.ok ? null : r.problem);
              if (r.ok) props.commit(r);
            }}
          >
            <span className={LABEL_CLASSES}>Name</span>
            <div className="flex gap-2">
              <input value={name} maxLength={12} disabled={props.readOnly} onChange={(e) => setName(e.target.value)} aria-label="The point's name" autoComplete="off" className={inputClasses("min-w-0 flex-1 font-mono")} />
              <button type="submit" disabled={props.readOnly || name.trim() === byHand.name || name.trim() === ""} className={buttonClasses("secondary", "sm")}>
                Rename
              </button>
            </div>
            {problem ? <Problem>{problem}</Problem> : null}
          </form>
          <Pair
            key={`${fixed(p.e)}:${fixed(p.n)}`}
            title="Where it stands"
            a={["E", fixed(p.e)]}
            b={["N", fixed(p.n)]}
            button="Move"
            disabled={props.readOnly}
            hint="Every line through it follows."
            onApply={(e, n) => {
              const at = placeAt(e, n);
              if ("problem" in at) return at.problem;
              const r = setDrawnAt(doc, id, at);
              return r.ok ? (props.commit(r), null) : r.problem;
            }}
          />
        </>
      ) : null}
      {uses.length > 0 ? (
        <div className="grid gap-1.5">
          <span className={LABEL_CLASSES}>Used by</span>
          <div className="flex flex-wrap gap-2">
            {uses.map((u) => (
              <button key={u.entity} type="button" onClick={() => props.onOpen(u.entity)} className={buttonClasses("secondary", "sm", "max-w-full whitespace-normal py-1.5 text-left")}>
                {u.words.charAt(0).toUpperCase()}
                {u.words.slice(1)}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {byHand || uses.some((u) => /^(lot|feature|road):/.test(u.entity)) ? (
        <div className="flex flex-wrap gap-2">
          {byHand && of ? (
            <button type="button" disabled={props.readOnly} onClick={() => props.commit(putBack(doc, props.hand(), id)) && props.onOpen(`pt:${of.id}`)} className={buttonClasses("secondary", "sm")}>
              <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden /> Put it back on point {of.pointId}
            </button>
          ) : null}
          <button type="button" disabled={props.readOnly} onClick={() => props.commit(removeEntity(doc, props.hand(), `pt:${id}`)) && props.onOpen(null)} className={buttonClasses("ghost", "sm")}>
            <TrashIcon size={16} weight="bold" aria-hidden /> {byHand ? "Remove the point" : "Take it off its lines"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
