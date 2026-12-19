/**
 * Ready-made ways to letter a plan (stage 371, ADR 0379), to use as they are or to start a surveyor's own from.
 *
 * "CAD plan" is measured, not designed: the faces, heights, lean, word space and pen of printed plans of a practising surveyor, found by
 * fitting every face to photographs of the prints (fit.ts; the measures are in docs/survey/PLAN_LETTERING.md). Heights are shares of the
 * sheet's own, worked out so that on A4 the words print as tall as they do on those plans.
 */
import type { LetteringStyles } from "./style";

export interface LetteringPreset {
  id: string;
  name: string;
  about: string;
  styles: LetteringStyles;
}

const SERIF = { face: "complex" } as const;

export const LETTERING_PRESETS: readonly LetteringPreset[] = [
  {
    id: "preset:cad",
    name: "CAD plan",
    about: "The lettering of plans drawn in AutoCAD: leaning single strokes, with serif capitals for the headings.",
    styles: {
      base: { face: "simplex", slant: 17, pen: 0.35, weight: "regular" },
      roles: {
        "surveyor-name": { ...SERIF, scale: 1.3 },
        surveyor: { ...SERIF, scale: 1 },
        "plan-number": { ...SERIF, scale: 1.28 },
        heading: { ...SERIF, scale: 1.04 },
        title: { ...SERIF, scale: 1.1 },
        region: { ...SERIF, scale: 0.95 },
        scale: { ...SERIF, scale: 1 },
        bounded: { scale: 1 },
        extent: { scale: 1 },
        dates: { scale: 1 },
        statement: { scale: 1 },
        signature: { scale: 1 },
        reference: { scale: 0.9 },
        codes: { scale: 0.88 },
        lots: { scale: 1.04 },
        adjoining: { scale: 1.28 },
        roads: { scale: 1.2 },
        words: { scale: 0.9 },
      },
    },
  },
  {
    id: "preset:cad-upright",
    name: "CAD plan, upright",
    about: "The same single strokes standing straight, easier to read when a plan is copied small.",
    styles: {
      base: { face: "simplex", slant: 0, pen: 0.25, weight: "regular" },
      roles: { "surveyor-name": { scale: 1.2 }, "plan-number": { face: "duplex", scale: 1.2 }, heading: { face: "duplex" }, region: { face: "duplex", scale: 0.9 }, title: { scale: 1.05 } },
    },
  },
  {
    id: "preset:hand",
    name: "Drawn by hand",
    about: "Single strokes that waver a little, as a draughtsman letters with a pen. Inspired by handwriting, not a copy of anyone's.",
    styles: {
      base: { face: "simplex", slant: 8, pen: 0.32, weight: "regular", hand: 0.5, track: 0.03 },
      roles: { heading: { scale: 1.1, track: 0.12 }, region: { scale: 0.9, track: 0.1 }, "plan-number": { scale: 1.15 }, "surveyor-name": { scale: 1.2 }, codes: { hand: 0.3 }, points: { hand: 0.3 } },
    },
  },
];

export const presetById = (id: string): LetteringPreset | null => LETTERING_PRESETS.find((p) => p.id === id) ?? null;
