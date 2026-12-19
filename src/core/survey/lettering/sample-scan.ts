/**
 * A made-up old plan for the Sample (stage 371): the Sample's own plan lettered another way, so taking the lettering from an old plan can
 * be tried with nothing sent anywhere. Where its words stand is known from the sheet itself; how they're lettered is measured from its
 * picture, exactly as from a scan. Labelled as a sample wherever it's shown.
 */
import { LETTER_ROLES } from "./style";
import type { SurveyDocument } from "../document";
import type { SceneText, SheetPage } from "../sheet/scene";
import { textBox } from "./drawn";
import { sheetFrame } from "./edit";
import { LEARN_ROLES, foundWords, type FoundWords, type LetteringRead } from "./learn";
import type { LetteringStyles, LetterRole } from "./style";

/** Unlike the ready-made styles, so it shows what was measured and not what was there. */
export const SAMPLE_SCAN_STYLES: LetteringStyles = {
  base: { face: "duplex", slant: 12, wide: 0.9, pen: 0.2 },
  roles: { title: { face: "triplex", slant: 0, wide: 1, scale: 1.1 }, region: { face: "triplex", slant: 0, scale: 0.95 }, heading: { face: "triplex", slant: 0 }, extent: { scale: 1.1 } },
};

export const sampleScanDocument = (doc: SurveyDocument): SurveyDocument => ({ ...doc, lettering: SAMPLE_SCAN_STYLES, labelOffsets: {} });

/** The places of its words, as a read of its picture would give them. */
export function sampleFound(page: SheetPage): FoundWords {
  const thou = (v: number, of: number) => Math.round((v / of) * 1000);
  const { widthMm: w, heightMm: h } = page;
  const f = sheetFrame(page);
  const texts = page.items.filter((i): i is SceneText => i.kind === "text" && i.rotate === 0 && (LEARN_ROLES as readonly string[]).includes(i.role ?? "") && i.text.trim().length > 1);
  const lines = LETTER_ROLES.flatMap(({ id }) =>
    texts
      .filter((t) => t.role === id)
      .sort((a, b) => Math.min(60, b.text.length) - Math.min(60, a.text.length))
      .slice(0, 3)
      .map((t): LetteringRead["lines"][number] => {
        const box = textBox(t);
        const [x0, x1] = [Math.min(...box.map((p) => p[0])), Math.max(...box.map((p) => p[0]))];
        const [y0, y1] = [Math.min(...box.map((p) => p[1])), Math.max(...box.map((p) => p[1]))];
        return { kind: id as Exclude<LetterRole, "schedule">, words: t.text, x: thou(x0, w), y: thou(y0, h), w: thou(x1 - x0, w), h: thou(y1 - y0, h), underlined: t.look?.under === true };
      }),
  );
  return foundWords({ turn: "none", frame: { x: thou(f.x, w), y: thou(f.y, h), w: thou(f.w, w), h: thou(f.h, h) }, lines });
}
