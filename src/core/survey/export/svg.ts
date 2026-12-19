/**
 * One page of a composed sheet as an SVG file (stage 359, ADR 0362): the same scene the screen shows and the PDF prints (ADR 0201),
 * written out as lines, circles and words, never a picture of them.
 *
 * - It is in millimetres: the file's size is the paper's, and one unit inside it is one millimetre, so a plan at 1:500 is at 1:500
 *   when it is printed at actual size, as the PDF is.
 * - Its ink is the print's (PRINT_COLORS), not the screen's.
 * - A word is real text, in the sheet's font by name. Geist isn't on most computers, so each word also says how wide Geist draws it
 *   (`textLength`, from the font's own measured widths): a program that uses another font keeps the word in the same place at the
 *   same width, and nothing runs over a line because a font changed. Where the server gives the fonts they travel in the file too,
 *   for the programs that read them (browsers do; most drawing editors don't).
 * - The same page always makes the same file, byte for byte: nothing in it is a date or a random value.
 *
 * Every word on a sheet may have been typed by a person, so all of it is written as escaped text. The file holds no script, no link
 * and nothing loaded from an address.
 */
import { drawnText } from "../lettering/drawn";
import { shapeData, shapePieces } from "../lettering/face";
import { advanceWidth, PRINT_COLORS, type SceneItem, type SceneText, type SheetPage } from "../sheet/scene";

export interface SvgMeta {
  /** The plan's name and version, for the program that opens the file. */
  title: string;
  /** What the file is: the plan's status line. It certifies nothing. */
  description: string;
}

export interface SvgOptions {
  /** The sheet's fonts as base64 TrueType, carried in the file when given. Only the fonts the page uses are written. */
  fonts?: { sans?: string; mono?: string };
}

/** Font names for a program that doesn't have Geist: common sans and monospace faces, then whatever it has. */
const FAMILY = { sans: "Geist, 'Segoe UI', Arial, Helvetica, sans-serif", mono: "'Geist Mono', Consolas, 'Courier New', monospace" } as const;

/** Bold is the regular letter with a thin outline, as the PDF draws it: 4.5% of the letter's size. */
const BOLD_STROKE = 0.045;

/** A number as the file writes it: to a thousandth of a millimetre, with no trailing zeros and never "-0". */
export function svgNumber(v: number): string {
  if (!Number.isFinite(v)) throw new Error("The sheet has a measurement that isn't a number, so no SVG is made of it.");
  const t = v.toFixed(3).replace(/\.?0+$/, "");
  return t === "-0" || t === "" ? "0" : t;
}

/** Text as XML: the five characters XML reserves, and nothing XML 1.0 can't hold (control characters become a space). */
export function xmlText(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === "&") out += "&amp;";
    else if (ch === "<") out += "&lt;";
    else if (ch === ">") out += "&gt;";
    else if (ch === '"') out += "&quot;";
    else if (ch === "'") out += "&#39;";
    else if (c < 0x20 || c === 0x7f) out += " ";
    // Half of a pair with no partner, and the two code points XML forbids.
    else if ((c >= 0xd800 && c <= 0xdfff) || c === 0xfffe || c === 0xffff) out += "\ufffd";
    else out += ch;
  }
  return out;
}

/** True when every character's width in Geist is one Farbaek measured (scene.ts), so the word's width can be stated. */
function measured(text: string, font: "sans" | "mono"): boolean {
  if (font === "mono") return true;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (!((c >= 32 && c <= 126) || "°′″²×–’".includes(ch))) return false;
  }
  return true;
}

function pathData(points: readonly [number, number][], closed: boolean): string {
  return points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${svgNumber(x)} ${svgNumber(y)}`).join("") + (closed ? "Z" : "");
}

/** Rotation, then the lean of slanted lettering and its width, all about the word's own point: the PDF's and the preview's transform. */
function textTransform(item: SceneText, wide = 1): string {
  if (!item.rotate && !item.slant && wide === 1) return "";
  const parts = [`translate(${svgNumber(item.x)} ${svgNumber(item.y)})`];
  if (item.rotate) parts.push(`rotate(${svgNumber(item.rotate)})`);
  if (item.slant) parts.push(`skewX(${svgNumber(-item.slant)})`);
  if (wide !== 1) parts.push(`scale(${svgNumber(wide)} 1)`);
  parts.push(`translate(${svgNumber(-item.x)} ${svgNumber(-item.y)})`);
  return ` transform="${parts.join(" ")}"`;
}

function element(item: SceneItem): string {
  if (item.kind === "path") {
    // As the PDF: a path needs two points to be a line.
    if (item.points.length < 2) return "";
    const dash = item.dash && item.dash.length >= 2 ? ` stroke-dasharray="${item.dash.map(svgNumber).join(" ")}"` : "";
    return `<path d="${pathData(item.points, item.closed)}" stroke="${PRINT_COLORS[item.color]}" stroke-width="${svgNumber(item.width)}"${dash}${item.fill ? ` fill="${PRINT_COLORS[item.fill]}"` : ""}/>`;
  }
  if (item.kind === "circle") {
    return `<circle cx="${svgNumber(item.cx)}" cy="${svgNumber(item.cy)}" r="${svgNumber(item.r)}" stroke="${PRINT_COLORS[item.color]}" stroke-width="${svgNumber(item.width)}"${item.fill ? ` fill="${PRINT_COLORS[item.fill]}"` : ""}/>`;
  }
  if (!item.text) return "";
  const ink = PRINT_COLORS[item.color];
  // Lettered in a face (stage 371, ADR 0379): the letters as the lines the PDF draws, with the words beside them for whoever reads the file.
  const { shape, fitted, under } = drawnText(item);
  const line = under ? `<path d="${pathData(under.points, false)}" stroke="${ink}" stroke-width="${svgNumber(under.width)}"/>` : "";
  if (shape) return `<g aria-label="${xmlText(item.text)}" ${shape.pen === null ? `fill="${ink}" stroke="none"` : `fill="none" stroke="${ink}" stroke-width="${svgNumber(shape.pen)}" stroke-linecap="round" stroke-linejoin="round"`}>${shapePieces(shape).map((commands) => `<path d="${shapeData({ commands })}"/>`).join("")}</g>${line}`;
  const mono = item.font === "mono";
  const attrs = [
    `x="${svgNumber(item.x + (fitted ? fitted.start / fitted.wide : 0))}"`,
    `y="${svgNumber(item.y)}"`,
    `font-size="${svgNumber(item.size)}"`,
    ...(mono ? [`font-family="${FAMILY.mono}"`] : []),
    ...(item.anchor === "start" || fitted ? [] : [`text-anchor="${item.anchor}"`]),
    ...(fitted?.spacing ? [`letter-spacing="${svgNumber(fitted.spacing)}"`] : []),
    `fill="${ink}"`,
    item.weight === "bold" ? `stroke="${ink}" stroke-width="${svgNumber(item.size * BOLD_STROKE)}"` : `stroke="none"`,
  ];
  // The width Geist draws the word at, so another font keeps it in its place. A word with a letter Farbaek hasn't measured says none.
  const width = measured(item.text, item.font) ? advanceWidth(item.text, item.size, item.font, item.look) / (fitted?.wide ?? 1) : 0;
  if (width > 0 && [...item.text].length > 1) attrs.push(`textLength="${svgNumber(width)}"`, `lengthAdjust="spacingAndGlyphs"`);
  // Spaces at an end or two together are part of the word as the sheet set it.
  if (/^\s|\s$|\s\s/.test(item.text)) attrs.push(`xml:space="preserve"`);
  return `<text ${attrs.join(" ")}${textTransform(item, fitted?.wide)}>${xmlText(item.text)}</text>${line}`;
}

/** The fonts the page uses, as @font-face rules, when the caller gave them. */
function fontRules(page: SheetPage, fonts: SvgOptions["fonts"]): string {
  if (!fonts) return "";
  // A page lettered in faces throughout needs no font of the sheet's.
  const uses = (font: "sans" | "mono") => page.items.some((i) => i.kind === "text" && i.text !== "" && i.font === font && !drawnText(i).shape);
  const rule = (family: string, data: string) => {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Error("A font for the SVG isn't base64.");
    return `@font-face{font-family:"${family}";src:url(data:font/ttf;base64,${data}) format("truetype")}`;
  };
  const rules = [fonts.sans && uses("sans") ? rule("Geist", fonts.sans) : "", fonts.mono && uses("mono") ? rule("Geist Mono", fonts.mono) : ""].join("");
  return rules ? `<style>${rules}</style>\n` : "";
}

/**
 * The page as an SVG document. Items are written in the scene's own order, which is the order they are painted in; a run of items on
 * one layer is one group named for that layer, so a drawing program shows the plan's layers as it finds them.
 */
export function sheetSvg(page: SheetPage, meta: SvgMeta, options: SvgOptions = {}): string {
  const w = svgNumber(page.widthMm);
  const h = svgNumber(page.heightMm);
  if (!(page.widthMm > 0) || !(page.heightMm > 0)) throw new Error("The sheet has no size, so no SVG is made of it.");
  const out: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">`,
    `<title>${xmlText(meta.title)}</title>`,
    `<desc>${xmlText(meta.description)}</desc>`,
  ];
  const rules = fontRules(page, options.fonts);
  if (rules) out.push(rules.trimEnd());
  out.push(`<rect id="paper" width="${w}" height="${h}" fill="${PRINT_COLORS.paper}"/>`);
  out.push(`<g fill="none" stroke-linejoin="round" stroke-linecap="butt" font-family="${FAMILY.sans}">`);
  let layer: string | null = null;
  for (const item of page.items) {
    const el = element(item);
    if (!el) continue;
    if (item.layer !== layer) {
      if (layer !== null) out.push("</g>");
      layer = item.layer;
      out.push(`<g data-layer="${xmlText(layer)}">`);
    }
    out.push(el);
  }
  if (layer !== null) out.push("</g>");
  out.push("</g>", "</svg>", "");
  return out.join("\n");
}

/** What a page of a plan is called: "Plan", or "Sheet 2" of several, then "Schedule", or "Schedule 2" of several (as the PDF names them). */
export function pageName(pages: readonly Pick<SheetPage, "role">[], index: number): string {
  const fronts = pages.filter((p) => p.role === "front").length;
  const schedule = pages.length - fronts;
  if (index < fronts) return fronts > 1 ? `Sheet ${index + 1}` : "Plan";
  return schedule > 1 ? `Schedule ${index - fronts + 1}` : "Schedule";
}
