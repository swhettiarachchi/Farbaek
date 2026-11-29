/**
 * The numbers beside one on a sketch's line (stage 312, ADR 0316), past any corner word between them, a closed line's wrap round counted,
 * as the engine matches numbers: what a line must be drawn between to say a number on it was settled by its place. Pure, so the read's
 * settling (`autosurvey/line-places.ts`) and the engine (`interpret.ts`) share it.
 */
import { numberKey } from "./corrected";

const isCornerWord = (s: string) => /^corner$/i.test(s.trim());
const isUnread = (s: string) => /^\?+$/.test(s.trim());

export function numbersBeside(pts: readonly string[], k: number, closes: boolean): string[] {
  const out: string[] = [];
  for (const step of [-1, 1]) {
    for (let n = 1; n < pts.length; n++) {
      const j = k + step * n;
      const at = closes ? (j + pts.length) % pts.length : j;
      if (at < 0 || at >= pts.length || at === k) break;
      const p = pts[at]!;
      if (isCornerWord(p)) continue;
      if (!isUnread(p)) out.push(numberKey(p));
      break;
    }
  }
  return [...new Set(out)];
}
