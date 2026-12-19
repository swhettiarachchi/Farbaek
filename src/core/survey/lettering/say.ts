/** A plan's lettering in words (stage 371): what a style sets, and what changed between two versions, as the history says it. */
import { pieceName } from "./dress";
import { FACE_INFO, isBuiltInFace } from "./face";
import { isLetterRole, roleName, STYLE_KEYS, type ItemStyle, type Lettering, type TextStyle } from "./style";

const pct = (v: number) => `${Math.round(v * 100)}%`;
/** A face's name as a person sees it. */
export function faceName(id: string, l?: Pick<Lettering, "faces">): string {
  if (id === "sheet") return "the sheet's own font";
  if (id === "mono") return "the sheet's figures font";
  return isBuiltInFace(id) ? FACE_INFO[id].name : (l?.faces?.find((f) => f.id === id)?.name ?? "a font this plan doesn't have");
}

/** What a style sets, in short phrases: "CAD Simplex, 120% high, 90% wide". Empty when it sets nothing. */
export function styleWords(s: ItemStyle, l?: Pick<Lettering, "faces">): string {
  const out: string[] = [];
  if (s.face) out.push(faceName(s.face, l));
  if (s.scale !== undefined) out.push(`${pct(s.scale)} of the usual height`);
  if (s.wide !== undefined) out.push(`${pct(s.wide)} wide`);
  if (s.track !== undefined) out.push(s.track === 0 ? "normal letter spacing" : s.track > 0 ? "letters farther apart" : "letters closer together");
  if (s.pen !== undefined) out.push(`${s.pen} mm pen`);
  if (s.weight) out.push(s.weight);
  if (s.slant !== undefined) out.push(s.slant === 0 ? "upright" : `leaning ${Math.abs(s.slant)}° ${s.slant > 0 ? "right" : "left"}`);
  if (s.case && s.case !== "typed") out.push(s.case === "upper" ? "in capitals" : "each word with a capital");
  if (s.case === "typed") out.push("capitals as typed");
  if (s.under !== undefined) out.push(s.under ? "underlined" : "not underlined");
  if (s.color) out.push({ ink: "black", muted: "dark grey", faint: "light grey", red: "red" }[s.color]);
  if (s.gap !== undefined) out.push(`lines ${pct(s.gap)} apart`);
  if (s.hand) out.push("a little uneven, as by hand");
  if (s.align) out.push({ start: "lined up on the left", middle: "centred", end: "lined up on the right" }[s.align]);
  if (s.turn !== undefined) out.push(`turned to ${s.turn}°`);
  if (s.hidden) out.push("not printed");
  return out.join(", ");
}

const differs = (a: TextStyle | undefined, b: TextStyle | undefined) => STYLE_KEYS.some((k) => (a?.[k] ?? null) !== (b?.[k] ?? null)) || JSON.stringify([(a as ItemStyle)?.turn, (a as ItemStyle)?.hidden]) !== JSON.stringify([(b as ItemStyle)?.turn, (b as ItemStyle)?.hidden]);

/** What changed in a plan's lettering, one line each, for the history and the comparison of two versions. */
export function letteringChanges(a: Lettering | undefined, b: Lettering | undefined): string[] {
  const out: string[] = [];
  if ((b?.from?.id ?? null) !== (a?.from?.id ?? null) && b?.from) out.push(`The lettering style "${b.from.name}" was applied.`);
  const kinds = [...new Set([...Object.keys(a?.roles ?? {}), ...Object.keys(b?.roles ?? {})])].filter((r) => isLetterRole(r) && differs(a?.roles?.[r], b?.roles?.[r]));
  if (differs(a?.base, b?.base)) out.push("The lettering of all words changed.");
  if (kinds.length > 0) out.push(`The lettering of ${kinds.slice(0, 4).map((k) => roleName(k).toLowerCase()).join(", ")}${kinds.length > 4 ? ` and ${kinds.length - 4} more` : ""} changed.`);
  const keys = [...new Set([...Object.keys(a?.items ?? {}), ...Object.keys(b?.items ?? {})])].filter((k) => differs(a?.items?.[k], b?.items?.[k]));
  const shown = (l: Lettering | undefined, k: string) => !l?.items?.[k]?.hidden;
  const off = keys.filter((k) => shown(a, k) && !shown(b, k));
  const on = keys.filter((k) => !shown(a, k) && shown(b, k));
  const styled = keys.length - off.length - on.length;
  if (styled > 0) out.push(`${styled} ${styled === 1 ? "piece of text was" : "pieces of text were"} lettered on ${styled === 1 ? "its" : "their"} own.`);
  const names = (ks: string[]) => [...new Set(ks.map((k) => pieceName(k).toLowerCase()))].slice(0, 4).join(", ");
  if (off.length > 0) out.push(`${off.length} ${off.length === 1 ? "piece of text was" : "pieces of text were"} left off the sheet: ${names(off)}.`);
  if (on.length > 0) out.push(`${on.length} ${on.length === 1 ? "piece of text is" : "pieces of text are"} on the sheet again: ${names(on)}.`);
  const wa = new Map((a?.words ?? []).map((w) => [w.id, w]));
  const wb = new Map((b?.words ?? []).map((w) => [w.id, w]));
  for (const [id, w] of wb) if (!wa.has(id)) out.push(`The words "${w.text.replace(/\s+/g, " ").slice(0, 60)}" were added to the sheet.`);
  for (const [id, w] of wa) if (!wb.has(id)) out.push(`The words "${w.text.replace(/\s+/g, " ").slice(0, 60)}" were taken off the sheet.`);
  for (const [id, w] of wb) {
    const was = wa.get(id);
    if (was && was.text !== w.text) out.push(`The words "${was.text.replace(/\s+/g, " ").slice(0, 60)}" became "${w.text.replace(/\s+/g, " ").slice(0, 60)}".`);
  }
  return out;
}
