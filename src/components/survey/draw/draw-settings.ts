"use client";

/**
 * How the drawing tools behave (stage 365, ADR 0373): what a press lands on, the grid, and whether lines that meet at a point move together.
 * Kept in this browser, as a drawing program keeps them: they change how the surveyor draws, never what the plan holds. And a small cell for
 * what follows the pointer, so moving the mouse draws the pointer's own marks again and not the whole editor.
 */
import { useSyncExternalStore } from "react";
import { GRID_SPACINGS, SNAP_DEFAULTS } from "@/core/survey/snap";

export interface DrawSettings {
  /** A press lands on a point near it, on a line near it, and square to or in line with the side before. */
  points: boolean;
  lines: boolean;
  square: boolean;
  /** The grid is drawn, and a press lands on it. */
  grid: boolean;
  gridSnap: boolean;
  /** Metres between the grid's lines; null lets the zoom choose. */
  spacing: number | null;
  /** Lines that meet at a moved point move with it. */
  follow: boolean;
}

const DEFAULTS: DrawSettings = { points: SNAP_DEFAULTS.points, lines: SNAP_DEFAULTS.lines, square: SNAP_DEFAULTS.square, grid: false, gridSnap: false, spacing: null, follow: true };
const KEY = "farbaek.survey.draw";

let cachedRaw: string | null | undefined;
let cached = DEFAULTS;
let memoryOnly = false;
const listeners = new Set<() => void>();

function read(): DrawSettings {
  if (memoryOnly) return cached;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    raw = null;
  }
  if (raw === cachedRaw) return cached;
  cachedRaw = raw;
  try {
    const v = raw ? (JSON.parse(raw) as Partial<DrawSettings>) : {};
    const on = (k: "points" | "lines" | "square" | "grid" | "gridSnap" | "follow") => (typeof v[k] === "boolean" ? v[k] : DEFAULTS[k]);
    cached = { points: on("points"), lines: on("lines"), square: on("square"), grid: on("grid"), gridSnap: on("gridSnap"), follow: on("follow"), spacing: GRID_SPACINGS.find((s) => s === v.spacing) ?? null };
  } catch {
    cached = DEFAULTS;
  }
  return cached;
}

export function setDrawSettings(change: Partial<DrawSettings>) {
  const next = { ...read(), ...change };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage off: the choice lasts this visit.
    memoryOnly = true;
    cached = next;
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useDrawSettings = (): DrawSettings => useSyncExternalStore(subscribe, read, () => DEFAULTS);

export interface Cell<T> {
  get: () => T;
  set: (v: T) => void;
  subscribe: (l: () => void) => () => void;
}

export function cell<T>(first: T): Cell<T> {
  let now = first;
  const all = new Set<() => void>();
  return {
    get: () => now,
    set: (v) => {
      if (Object.is(v, now)) return;
      now = v;
      all.forEach((l) => l());
    },
    subscribe: (l) => {
      all.add(l);
      return () => void all.delete(l);
    },
  };
}

export const useCell = <T,>(c: Cell<T>): T => useSyncExternalStore(c.subscribe, c.get, c.get);
