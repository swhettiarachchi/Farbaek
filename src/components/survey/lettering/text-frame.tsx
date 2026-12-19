"use client";

/**
 * The frame round the words selected on the sheet (stage 371, ADR 0379): its corners change their size, its ends their width, and the round
 * handle above turns them. Dragging inside it moves them. Everything here is also on the Text tab, by number and from the keyboard, so
 * the handles are for the pointer only.
 */
import { ArrowClockwiseIcon } from "@/components/icons";
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { PieceFrame } from "@/core/survey/lettering/drawn";
import { alongLine } from "@/core/survey/lettering/edit";
import { boxPoint, scaleIn, type View } from "@/core/survey/sheet/view-math";

type Grip = "nw" | "ne" | "sw" | "se" | "w" | "e" | "turn";
/** Angles a turn settles on when it comes within a few degrees: straight, upright, the half turns between, and the line beside the words. */
const SETTLES = [-180, -135, -90, -45, 0, 45, 90, 135, 180];
const NEAR = 3;

export function TextFrame({
  frame,
  view,
  size,
  lineAngle,
  onHold,
  onPull,
  onDrop,
  onMove,
}: {
  frame: PieceFrame;
  view: View;
  /** The sheet's box on the screen, in pixels. */
  size: { width: number; height: number };
  /** The direction of the plan's line nearest the words, or null. */
  lineAngle: number | null;
  onHold: () => void;
  onPull: (by: { size?: number; wide?: number; turn?: number }) => void;
  onDrop: () => void;
  /** A press inside the frame: the editor's own drag takes it. */
  onMove: (e: ReactPointerEvent<Element>) => void;
}) {
  const at = useRef<{ grip: Grip; id: number; cx: number; cy: number; along: number; across: number; far: number; turn: number; angle: number } | null>(null);
  const [turning, setTurning] = useState<number | null>(null);
  // Which handles there were when one was taken hold of: they stay until it's let go, since one that went away would leave the drag unfinished.
  const [held, setHeld] = useState<boolean | null>(null);
  const root = useRef<HTMLDivElement>(null);
  if (size.width <= 0) return null;
  const box = { left: 0, top: 0, ...size };
  const k = scaleIn(view, box);
  const [x, y] = boxPoint(view, box, frame.x, frame.y);
  // Never so small that its handles lie on one another, however far out the sheet is seen.
  const [w, h] = [Math.max(frame.w * k + 8, 28), Math.max(frame.h * k + 8, 22)];
  // Corners on either side of a small frame would meet: there the one at the lower right does for all, and its width has one handle.
  const roomy = held ?? (w > 64 && h > 30);

  const down = (grip: Grip) => (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const r = root.current?.parentElement?.getBoundingClientRect();
    if (!r) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [cx, cy] = [r.left + x, r.top + y];
    const [dx, dy] = [e.clientX - cx, e.clientY - cy];
    const rad = (frame.angle * Math.PI) / 180;
    at.current = { grip, id: e.pointerId, cx, cy, along: dx * Math.cos(rad) + dy * Math.sin(rad), across: -dx * Math.sin(rad) + dy * Math.cos(rad), far: Math.hypot(dx, dy) || 1, turn: (Math.atan2(dy, dx) * 180) / Math.PI, angle: frame.angle };
    setHeld(roomy);
    onHold();
  };
  const move = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const g = at.current;
    if (!g || g.id !== e.pointerId) return;
    e.stopPropagation();
    const [dx, dy] = [e.clientX - g.cx, e.clientY - g.cy];
    if (g.grip === "turn") {
      let to = g.angle + (Math.atan2(dy, dx) * 180) / Math.PI - g.turn;
      to = ((((to + 180) % 360) + 360) % 360) - 180;
      const settle = [...SETTLES, ...(lineAngle === null ? [] : [alongLine(lineAngle)])].find((s) => Math.abs(s - to) <= NEAR);
      if (settle !== undefined && !e.altKey) to = settle;
      setTurning(to);
      return onPull({ turn: to });
    }
    if (g.grip === "e" || g.grip === "w") {
      const rad = (g.angle * Math.PI) / 180;
      const along = dx * Math.cos(rad) + dy * Math.sin(rad);
      return onPull({ wide: Math.max(0.05, along / (g.along || 1)) });
    }
    onPull({ size: Math.max(0.05, Math.hypot(dx, dy) / g.far) });
  };
  const up = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (at.current?.id !== e.pointerId) return;
    e.stopPropagation();
    at.current = null;
    setTurning(null);
    setHeld(null);
    onDrop();
  };
  const grip = (g: Grip, place: string, look: string, cursor: string, inner?: ReactNode) => (
    // The touch area is wider than what's drawn, so a finger finds it without covering the words.
    <span
      key={g}
      data-text-grip={g}
      onPointerDown={down(g)}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      className={`pointer-events-auto absolute flex size-6 touch-none items-center justify-center pointer-coarse:size-9 ${cursor} ${place}`}
    >
      <span className={look}>{inner}</span>
    </span>
  );
  const corner = "size-2.5 rounded-[3px] border-[1.5px] border-accent bg-surface pointer-coarse:size-3.5";
  const side = "h-4 w-1.5 rounded-full border-[1.5px] border-accent bg-surface";
  return (
    <div ref={root} aria-hidden data-text-frame="" className="pointer-events-none absolute z-10" style={{ left: x, top: y, width: w, height: h, transform: `translate(-50%, -50%) rotate(${frame.angle}deg)` }}>
      <div onPointerDown={onMove} className="pointer-events-auto absolute inset-0 cursor-move touch-none rounded-[3px] border border-accent" />
      <span className="absolute bottom-full left-1/2 h-4 w-px -translate-x-1/2 bg-accent" />
      {grip("turn", "bottom-full left-1/2 mb-3 -translate-x-1/2", "flex size-6 items-center justify-center rounded-full border-[1.5px] border-accent bg-surface text-accent pointer-coarse:size-8", "cursor-grab active:cursor-grabbing", <ArrowClockwiseIcon size={14} weight="bold" aria-hidden />)}
      {roomy
        ? [
            grip("nw", "left-0 top-0 -translate-x-1/2 -translate-y-1/2", corner, "cursor-nwse-resize"),
            grip("ne", "right-0 top-0 translate-x-1/2 -translate-y-1/2", corner, "cursor-nesw-resize"),
            grip("sw", "bottom-0 left-0 -translate-x-1/2 translate-y-1/2", corner, "cursor-nesw-resize"),
          ]
        : null}
      {grip("se", "bottom-0 right-0 translate-x-1/2 translate-y-1/2", corner, "cursor-nwse-resize")}
      {grip("w", "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2", side, "cursor-ew-resize")}
      {roomy ? grip("e", "right-0 top-1/2 -translate-y-1/2 translate-x-1/2", side, "cursor-ew-resize") : null}
      {turning === null ? null : (
        <span className="absolute left-1/2 top-1/2 rounded-full bg-surface px-2 py-0.5 text-xs font-medium tabular text-ink shadow-e1 ring-1 ring-line" style={{ transform: `translate(-50%, -50%) rotate(${-frame.angle}deg)` }}>
          {Math.round(turning * 10) / 10}°
        </span>
      )}
    </div>
  );
}
