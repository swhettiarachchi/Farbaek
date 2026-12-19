"use client";

/**
 * What the drawing tools draw over the sheet while they're used (stage 365, ADR 0373): the grid, the line being drawn, where the next press
 * would land and what it lines up with, the side that's picked, and what a drag would change before it's let go. It lies over the sheet in the
 * same view, takes no presses, and never prints. Only its own small parts are drawn again as the pointer moves.
 */
import { draftLines, sideWords, type Draft } from "@/core/survey/hand-tools";
import type { Point } from "@/core/survey/geometry";
import { gridLines, gridSpacing, measurePath, type Snap } from "@/core/survey/snap";
import { toModel, toPage, type Viewport } from "@/core/survey/sheet/scene";
import type { View } from "@/core/survey/sheet/view-math";
import { useCell, type Cell, type DrawSettings } from "./draw-settings";

/** Where the pointer is, and what a press there lands on. */
export interface Aim {
  snap: Snap;
  /** The pointer, in pixels from the canvas's top left corner, and the canvas's size. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What a drag would change, before it's let go. */
export interface Dragging extends Aim {
  pieces: [Point, Point][];
  words: string[];
  problem: string | null;
}

/** The grid's spacing on the screen: as set, or about 28 pixels apart at this zoom. */
export const spacingAt = (settings: Pick<DrawSettings, "spacing">, pxPerMetre: number) => settings.spacing ?? gridSpacing(28 / pxPerMetre);

export function DraftOverlay(props: {
  view: View;
  viewport: Viewport;
  draft: Draft | null;
  settings: DrawSettings;
  /** Screen pixels per metre on the ground at this zoom: what the grid's own spacing is worked out from. */
  pxPerMetre: number;
  aim: Cell<Aim | null>;
  dragging: Cell<Dragging | null>;
  /** The side or corner picked on the selected line. */
  picked: Point[];
}) {
  const { view, viewport, draft, settings } = props;
  return (
    <>
      <svg viewBox={view.join(" ")} preserveAspectRatio="xMidYMid meet" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" data-draw-overlay="">
        {settings.grid ? <Grid view={view} viewport={viewport} spacing={spacingAt(settings, props.pxPerMetre)} /> : null}
        {props.picked.length > 1 ? <Run viewport={viewport} line={props.picked} width={6} opacity={0.45} /> : props.picked.length === 1 ? <Dot viewport={viewport} at={props.picked[0]!} size={22} ring /> : null}
        {draft ? <DraftLines viewport={viewport} draft={draft} aim={props.aim} /> : null}
        <Dragged viewport={viewport} dragging={props.dragging} />
      </svg>
      <Readout draft={draft} aim={props.aim} dragging={props.dragging} />
    </>
  );
}

const path = (v: Viewport, line: readonly Point[]) => line.map((p, k) => `${k === 0 ? "M" : "L"}${toPage(v, p.e, p.n).map((x) => x.toFixed(3)).join(" ")}`).join("");

function Run({ viewport, line, width = 2, dashed = false, opacity = 1 }: { viewport: Viewport; line: readonly Point[]; width?: number; dashed?: boolean; opacity?: number }) {
  return <path d={path(viewport, line)} fill="none" stroke="var(--color-accent)" strokeWidth={width} strokeOpacity={opacity} strokeDasharray={dashed ? "7 5" : undefined} strokeLinejoin="round" strokeLinecap={dashed ? "butt" : "round"} vectorEffect="non-scaling-stroke" />;
}

/** A dot of one size on the screen at any zoom; a ring where a press would land on something. */
function Dot({ viewport, at, size, ring = false }: { viewport: Viewport; at: Point; size: number; ring?: boolean }) {
  const [x, y] = toPage(viewport, at.e, at.n);
  const d = `M${x.toFixed(3)} ${y.toFixed(3)}h0.001`;
  return (
    <>
      <path d={d} fill="none" stroke="var(--color-accent)" strokeWidth={size} strokeOpacity={ring ? 0.28 : 1} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      {ring ? <path d={d} fill="none" stroke="var(--color-accent)" strokeWidth={6} strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null}
    </>
  );
}

function Grid({ view, viewport, spacing }: { view: View; viewport: Viewport; spacing: number }) {
  // Inside the drawing's own area only: the title and the tables have no ground under them.
  // The canvas shows more than the view on whichever way it's longer, so the lines run on past the view's own edges.
  const more = Math.max(view[2], view[3]);
  const [x0, x1] = [Math.max(view[0] - more, viewport.x), Math.min(view[0] + view[2] + more, viewport.x + viewport.w)];
  const [y0, y1] = [Math.max(view[1] - more, viewport.y), Math.min(view[1] + view[3] + more, viewport.y + viewport.h)];
  if (x1 <= x0 || y1 <= y0) return null;
  const [a, b] = [toModel(viewport, x0, y1), toModel(viewport, x1, y0)];
  const lines = gridLines({ minE: a.e, maxE: b.e, minN: a.n, maxN: b.n }, spacing);
  const d = [...lines.e.map((e) => `M${toPage(viewport, e, 0)[0].toFixed(3)} ${y0}V${y1}`), ...lines.n.map((n) => `M${x0} ${toPage(viewport, 0, n)[1].toFixed(3)}H${x1}`)].join("");
  return d ? <path d={d} fill="none" stroke="var(--color-accent)" strokeOpacity={0.22} strokeWidth={1} vectorEffect="non-scaling-stroke" data-grid={spacing} /> : null;
}

function Guides({ viewport, snap }: { viewport: Viewport; snap: Snap }) {
  return (
    <>
      {snap.guides.map(([a, b], k) => (
        <path key={k} d={path(viewport, [a, b])} fill="none" stroke="var(--color-accent)" strokeOpacity={0.7} strokeWidth={1} strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
      ))}
      <Dot viewport={viewport} at={snap} size={snap.kind === "free" ? 7 : 22} ring={snap.kind !== "free"} />
    </>
  );
}

function DraftLines({ viewport, draft, aim }: { viewport: Viewport; draft: Draft; aim: Cell<Aim | null> }) {
  const at = useCell(aim);
  const { drawn, coming } = draftLines(draft, at?.snap ?? null);
  return (
    <g data-draft={draft.tool}>
      {drawn.map((line, k) => (
        <Run key={`d${k}`} viewport={viewport} line={line} />
      ))}
      {coming.map((line, k) => (
        <Run key={`c${k}`} viewport={viewport} line={line} dashed />
      ))}
      {draft.places.map((p, k) => (
        <Dot key={k} viewport={viewport} at={p} size={8} />
      ))}
      {at ? <Guides viewport={viewport} snap={at.snap} /> : null}
    </g>
  );
}

function Dragged({ viewport, dragging }: { viewport: Viewport; dragging: Cell<Dragging | null> }) {
  const d = useCell(dragging);
  if (!d) return null;
  return (
    <g data-dragging="">
      {d.pieces.map((line, k) => (
        <Run key={k} viewport={viewport} line={line} dashed />
      ))}
      <Guides viewport={viewport} snap={d.snap} />
    </g>
  );
}

/** Beside the pointer: what a press lands on, and the length and bearing it would give. */
function Readout({ draft, aim, dragging }: { draft: Draft | null; aim: Cell<Aim | null>; dragging: Cell<Dragging | null> }) {
  const a = useCell(aim);
  const d = useCell(dragging);
  const at = d ?? (draft ? a : null);
  if (!at) return null;
  const lines: string[] = [];
  if (d) lines.push(...(d.problem ? [d.problem] : [...(d.snap.words ? [d.snap.words] : []), ...d.words]));
  else if (draft) {
    if (at.snap.words) lines.push(at.snap.words);
    const last = draft.places[draft.places.length - 1];
    // A dimension's figure is the distance between its two points, wherever its line is put.
    if (draft.tool === "dimension" && draft.places.length > 1) lines.push(sideWords(draft.places[0]!, draft.places[1]!));
    else if (last && draft.tool !== "text" && draft.tool !== "point") lines.push(sideWords(last, at.snap));
    if (draft.tool === "measure" && draft.places.length > 1) {
      const m = measurePath([...draft.places, at.snap]);
      lines.push(`${m.total.toFixed(3)} m in all${m.angle === null ? "" : `, ${m.angle.toFixed(2)}° between`}`);
      if (m.area !== null) lines.push(`${m.area.toFixed(2)} m² inside`);
    }
    if (!last && !at.snap.words) lines.push(`E ${at.snap.e.toFixed(3)}, N ${at.snap.n.toFixed(3)}`);
  }
  if (lines.length === 0) return null;
  // On the side of the pointer that has room, so it never covers the place and never leaves the canvas.
  const right = at.x > at.w * 0.6;
  const below = at.y < at.h * 0.75;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-10 grid max-w-[min(16rem,70%)] gap-0.5 rounded-sm bg-surface/95 px-2.5 py-1.5 text-xs text-ink tabular shadow-e1 ring-1 ring-line"
      style={{ ...(right ? { right: at.w - at.x + 16 } : { left: at.x + 16 }), ...(below ? { top: at.y + 14 } : { bottom: at.h - at.y + 14 }) }}
    >
      {lines.map((l, k) => (
        <span key={k} className={d?.problem ? "text-failed" : k === 0 && at.snap.words && !d?.problem ? "font-medium" : undefined}>
          {l}
        </span>
      ))}
    </div>
  );
}
