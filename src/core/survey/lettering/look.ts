/**
 * A text's look beyond its font, size and weight (stage 371, ADR 0379): the face its letters are drawn with, how wide and how far apart
 * they stand, the pen, a line under it, and how much they waver. A text with no look is drawn and measured exactly as before lettering
 * could be chosen.
 */
import type { SceneText } from "../sheet/scene";
import type { Face } from "./face";

export type { SceneText };

/** A capital's height as a share of the font size: Geist's own, so a face of the same size stands as tall. */
export const CAP = 0.71;

export interface Look {
  /** The face, or none for the sheet's font. */
  face?: Face;
  /** Width of the letters: 1 is the face's own. */
  wide?: number;
  /** Extra space between letters, as a share of the font size. */
  track?: number;
  /** The pen's thickness, mm, for a stroke face. */
  pen?: number;
  /** A line under the words. */
  under?: boolean;
  /** How much the letters waver, 0 to 1. */
  hand?: number;
}
