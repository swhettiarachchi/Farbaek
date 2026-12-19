/** A few words drawn in a style, for a list of styles and the Text tab's sample (stage 371): the same letters the sheet draws. */
import type { SceneText, SheetPage } from "../sheet/scene";
import { textBox } from "./drawn";
import { dressFor, styleOf } from "./dress";
import { CAP } from "./look";
import type { Lettering, LetterRole } from "./style";

export interface Sample {
  page: SheetPage;
  viewBox: [number, number, number, number];
}

/** Texts on a small page of their own, with a little room round them. */
function page(texts: SceneText[], margin = 0.8): Sample {
  const pts = texts.flatMap((t) => textBox(t));
  const [x0, x1] = [Math.min(...pts.map((p) => p[0])) - margin, Math.max(...pts.map((p) => p[0])) + margin];
  const [y0, y1] = [Math.min(...pts.map((p) => p[1])) - margin, Math.max(...pts.map((p) => p[1])) + margin];
  // The page starts at nothing: its white is drawn from there, so everything stands on it.
  const items = texts.map((t) => ({ ...t, x: t.x - x0, y: t.y - y0 }));
  return { page: { widthMm: x1 - x0, heightMm: y1 - y0, role: "front", items }, viewBox: [0, 0, x1 - x0, y1 - y0] };
}

/** One of the sheet's own texts, laid straight. */
export const sampleOf = (t: SceneText): Sample => page([{ ...t, x: 0, y: 0, rotate: 0, anchor: "start", entity: undefined }]);

/** Some words of a kind as a style letters them, capitals this tall, mm: to stand beside the words they were measured from. */
export function wordsIn(l: Lettering, role: LetterRole, words: string, capMm: number): Sample {
  const d = dressFor(l, styleOf(l, role), role);
  return page([{ kind: "text", x: 0, y: 0, text: d.say(words), size: capMm / CAP, weight: "regular", font: "sans", anchor: "start", rotate: 0, color: "ink", layer: "TITLE", ...d.put }], 0.4);
}

const LINES: readonly [LetterRole, string, number, SceneText["weight"]][] = [
  ["title", "Plan of the land called", 2.6, "regular"],
  ["adjoining", "Land claimed by the owner", 2, "regular"],
  ["bearings", "MW 12   25.60 m   084° 15'", 2, "regular"],
];

/** A style's look in three lines: the title, a boundary note, and codes with figures. */
export function styleSample(l: Lettering): Sample {
  let y = 0;
  return page(
    LINES.map(([role, words, plain, weight]) => {
      const d = dressFor(l, styleOf(l, role), role);
      const size = plain * Math.min(1.5, Math.max(0.75, d.k));
      y += size * 1.45;
      return { kind: "text", x: 0, y, text: d.say(words), size, weight, font: "sans", anchor: "start", rotate: 0, color: "ink", layer: "TITLE", ...d.put } satisfies SceneText;
    }),
  );
}
