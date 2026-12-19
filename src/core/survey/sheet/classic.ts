/**
 * The classic Sri Lankan plan sheet (stage 191, ADR 0203), laid out as
 * practising surveyors' plans are (docs/survey/REFERENCE_PLANS_ANALYSIS.md):
 * surveyor top left, plan number top right, the needle north arrow, the
 * drawing with marks, roads and adjoining lands, the Reference legend bottom
 * left, then "Scale:-", "PLAN", the title sentence, district and province,
 * the bounded-as-follows lines, the extent in hectares and acres-roods-perches,
 * the dates, the statement and the signature block. Bearings, distances and
 * coordinates go overleaf.
 *
 * Paper and scale are chosen automatically unless the surveyor fixed them:
 * 1:500 first, on A4 then A3, then the next standard scale; A2 only when
 * nothing smaller fits; A1 only when chosen (stage 352). Beside "Scale:-" a
 * scale bar and "Print at 100% (actual size)" let a ruler check the print.
 */
import { BEARING_CONVENTION } from "../angles";
import { drawClitches, reserveClitches } from "./clitches";
import { drawStrips } from "./strips";
import { drawDimensions } from "./dimensions";
import { drawOwnPoints } from "./own-points";
import { codesAreCommonList } from "../codes";
import { lotName, PAPER_SIZES, type PaperSize } from "../document";
import { titleSentence, regionLine, type Run } from "../description";
import { deedExtentFace } from "../deed-extent";
import { arpClassic, dotDate, hectares } from "../formats";
import { bounds } from "../geometry";
import type { Finding } from "../qc";
import { fmt, toArp } from "../units";
import { SURVEY_ENGINE_VERSION } from "../version";
import { BLANK, commonFindings, drawCtx, entireAreaM2, overleafPages, plotStamp, sheetExtent, usedCodes, type ComposeInput, type ComposedSheet } from "./compose";
import { drawTexts } from "./texts";
import { drawPlacedSymbols, drawPlacedWords, legendGlyph, legendPictureWidth, reservePlaced } from "./placed";
import { movedPart, offsetKeyForEntity, partKey } from "./entities";
import { PLAIN, arrange, arrangeHere, dress, ownWords, type Dress } from "../lettering/dress";
import type { LetterRole } from "../lettering/style";
import type { Quad } from "./labels";
import { atPage, drawAdjoining, drawCheckLine, drawCorners, drawFeatures, drawLoosePoints, drawLotLabels, drawLots, drawNeedleNorth, drawRoads, drawSketchNumbers, quadsOverlap, textQuad, type DrawCtx } from "./draw";
import { advanceWidth, textWidth, wrap, type SceneColor, type SceneItem, type SceneText, type SheetPage, type Viewport } from "./scene";
import { drawingLines, drawingText, SRI_LANKA_CLASSIC_V1 as T } from "./template";
import { MAX_GRID_PLACES, MAX_SHEETS, clipItems, gridEdges, keyToSheets, matchLines, matchSpot, numberSheets, showsDrawing, tileGrid, type Sheet } from "./tiles";

const PREFERRED_SCALES = [500, 1000, 1250, 2000, 2500, 4000, 5000, 10000] as const;

/** Under the classic sheet's scale bar (stage 352): a print fitted to the page is no longer at the plan's scale. */
export const PRINT_NOTE = "Print at 100% (actual size)";

/**
 * The classic scale bar's length in metres (stage 352, ADR 0354): a round length (1, 2 or 5 times a power of ten) between 15 and 80 mm on
 * paper that fits the room, the nearest to 50 mm (the longer of two as near), or null when none fits. At every standard scale it's a
 * whole number of millimetres: 20 m is 40 mm at 1:500, 50 m is 50 mm at 1:1000.
 */
export function barMetres(scale: number, roomMm: number): number | null {
  let best: { metres: number; off: number } | null = null;
  for (let k = -1; k <= 6; k++) {
    for (const m of [1, 2, 5]) {
      const metres = Number((m * 10 ** k).toPrecision(6));
      const mm = (metres * 1000) / scale;
      if (mm < 15 || mm > 80 || mm > roomMm) continue;
      const off = Math.abs(mm - 50);
      if (!best || off < best.off - 1e-9 || (Math.abs(off - best.off) <= 1e-9 && metres > best.metres)) best = { metres, off };
    }
  }
  return best?.metres ?? null;
}

/** A piece of the sheet's words as the surveyor lettered it, and which kind of words it is (stage 371, ADR 0379). */
type Worn = Dress & { role: LetterRole };

interface Frame {
  paper: PaperSize;
  w: number;
  h: number;
  m: number;
  /** Frame inner box. */
  x0: number;
  y0: number;
  fw: number;
  fh: number;
  size: { region: number; heading: number; planNumber: number; lotLabel: number; description: number; body: number; label: number; small: number };
}

function frameFor(paper: PaperSize, landscape: boolean): Frame {
  const [a, b] = PAPER_SIZES[paper];
  const [w, h] = landscape ? [b, a] : [a, b];
  const m = T.margin[paper];
  const fh = h - 2 * m;
  const size = Object.fromEntries(Object.entries(T.text).map(([k, v]) => [k, Math.round(v * fh * 100) / 100])) as Frame["size"];
  return { paper, w, h, m, x0: m, y0: m, fw: w - 2 * m, fh, size };
}

/** Words with styles, wrapped and centred; lot suffixes raised. Returns the lines as scene text and the height used. */
function centredRuns(runs: Run[], cx: number, top: number, width: number, size: number, slant: number, d: Dress = PLAIN): { items: SceneText[]; height: number; tooWide: boolean } {
  const lineGap = 1.42 * d.gap;
  const { look } = d;
  type Tok = { text: string; style: Run["style"]; field?: string };
  const toks: Tok[] = runs.map((r) => ({ ...r, text: d.say(r.text, r.exact) })).flatMap((r) => (r.style === "sup" ? [{ text: r.text, style: r.style, field: r.field }] : r.text.split(/(\s+)/).filter(Boolean).map((t) => ({ text: t, style: r.style, field: r.field }))));
  const sizeOf = (t: Tok) => (t.style === "sup" ? size * 0.62 : size);
  // Wrapping uses the safe width; placing pieces one after another uses the font's own advance, so nothing drifts apart.
  const widthOf = (t: Tok) => textWidth(t.text, sizeOf(t), "sans", look);
  const advanceOf = (t: Tok) => advanceWidth(t.text, sizeOf(t), "sans", look);
  const space = (t: Tok) => /^\s+$/.test(t.text);
  // Words to wrap: pieces that touch with no space between, across fields ("Plan No." and "1234", "Colombo" and ")"), are one word, so
  // a line breaks only where the sentence has a space (stage 351 review).
  const words: Tok[][] = [];
  for (const t of toks) {
    const last = words[words.length - 1];
    if (!space(t) && last && !space(last[last.length - 1]!)) last.push(t);
    else words.push([t]);
  }
  const lines: Tok[][] = [];
  let line: Tok[] = [];
  let lw = 0;
  let tooWide = false;
  for (const w of words) {
    const tw = w.reduce((sum, t) => sum + widthOf(t), 0);
    const blank = w.every(space);
    if (blank && line.length === 0) continue;
    if (lw + tw > width && line.length > 0 && !blank) {
      while (line.length && space(line[line.length - 1]!)) line.pop();
      lines.push(line);
      line = [];
      lw = 0;
    }
    if (blank && line.length === 0) continue;
    line.push(...w);
    lw += tw;
    if (tw > width) tooWide = true;
  }
  while (line.length && space(line[line.length - 1]!)) line.pop();
  if (line.length) lines.push(line);
  const items: SceneText[] = [];
  let y = top;
  for (const l of lines) {
    y += size * lineGap;
    const total = l.reduce((s, t) => s + advanceOf(t), 0);
    let x = cx - total / 2;
    // Join neighbouring words of one style and one field into one text item, which carries the field (stage 351).
    let i = 0;
    while (i < l.length) {
      const { style, field } = l[i]!;
      let s = "";
      while (i < l.length && l[i]!.style === style && l[i]!.field === field && (style !== "sup" || s === "")) s += l[i++]!.text;
      const sz = style === "sup" ? size * 0.62 : size;
      // A piece's spaces are left out of its words and kept in where it stands: a browser drops a text's leading space, which glued
      // "lot B" to "depicted" on the screen while the PDF kept it (stage 351 review).
      const lead = s.length - s.trimStart().length;
      const shown = s.trim();
      if (!shown) {
        x += advanceWidth(s, sz, "sans", look);
        continue;
      }
      items.push({ kind: "text", x: x + (lead ? advanceWidth(s.slice(0, lead), sz, "sans", look) : 0), y: style === "sup" ? y - size * 0.42 : y, text: shown, size: sz, weight: style === "name" ? "bold" : "regular", font: "sans", anchor: "start", rotate: 0, color: "ink", layer: "TITLE", ...(slant ? { slant } : {}), ...(field ? { source: field } : {}), role: "title", ...d.put });
      x += advanceWidth(s, sz, "sans", look);
    }
  }
  return { items, height: y - top + size * 0.35, tooWide };
}

function addressLines(address: string): string[] {
  const byLine = address.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (byLine.length > 1) return byLine.slice(0, 4);
  return address.split(/,\s*/).map((s) => s.trim()).filter(Boolean).slice(0, 4);
}

/**
 * The surveyor's registration as the signature block gives it (stage 352): as typed when it names itself ("Reg. No. 1234", "Licence
 * 45"), else after "Registration:", as the panel layout writes it.
 */
export function registrationLine(registration: string): string {
  const r = registration.trim();
  const low = r.toLowerCase();
  return low.startsWith("reg") || low.startsWith("lic") ? r : `Registration: ${r}`;
}

export function composeClassic(input: ComposeInput): ComposedSheet {
  const { document: doc } = input;
  const s = doc.sheet;
  const cap = T.captions;
  const findings: Finding[] = [];
  const slant = doc.settings.slant ? T.slant : 0;
  const landscape = doc.settings.orientation === "landscape";
  const extract = s.extractOf ? (doc.lots.find((l) => l.id === s.extractOf) ?? null) : null;
  const byId = new Map(input.points.map((p) => [p.id, p]));
  const b = bounds(sheetExtent(input, byId));
  const used = usedCodes(doc, input.lots, input.points);
  const wear = (role: LetterRole, part: string, under?: LetterRole): Worn => ({ ...dress(doc.lettering, role, partKey(part), under), role });
  // Whether a piece has another size or face than the sheet's own: only then does what stands beside it make room.
  const lettered = (...ws: Worn[]) => ws.some((w) => w.fixed || w.look !== undefined);

  // --- Layout for one paper: bands top to bottom, measured from the content.
  // `g` spreads the title block (stage 261, ADR 0269): its line spacing and gaps grow by g, and its lettering by a third as much, so a
  // small drawing leaves the page as a practising surveyor's plan does, the title block filling the room the drawing doesn't need.
  const plan = (f: Frame, g = 1) => {
    const z = f.size;
    const k = 1 + (g - 1) / 3;
    const zf = { body: z.body * k, region: z.region * k, description: z.description * k, heading: z.heading * k };
    // Each piece as the surveyor lettered it (stage 371, ADR 0379): its own height, which its lines and gaps follow.
    // A height the surveyor set is the height printed: the spread enlarges only the lettering nobody set.
    const set = (w: Worn): Worn => (w.fixed ? { ...w, k: w.k / k } : w);
    const d = { name: wear("surveyor-name", "surveyor"), surveyor: wear("surveyor", "surveyor"), number: wear("plan-number", "plan-number"), signature: set(wear("signature", "signature")), statement: set(wear("statement", "statement")), dates: set(wear("dates", "dates")), extent: set(wear("extent", "extent")), bounded: set(wear("bounded", "boundaries")), boundedHead: set(wear("subheading", "boundaries", "bounded")), region: set(wear("region", "region")), title: set(wear("title", "title")), heading: set(wear("heading", "heading")), notes: wear("notes", "notes"), reference: wear("reference", "legend"), referenceHead: wear("subheading", "legend", "reference"), scale: wear("scale", "scale") };
    const left = f.x0 + f.fw * 0.03;
    const right = f.x0 + f.fw * 0.97;
    const items: SceneItem[] = [];
    const t = (x: number, y: number, value: string, size: number, opts: Partial<{ anchor: SceneText["anchor"]; weight: SceneText["weight"]; color: SceneColor; upright: boolean; entity: string; source: string; worn: Worn }> = {}): SceneText => {
      const it: SceneText = { kind: "text", x, y, text: opts.worn?.say(value) ?? value, size, weight: opts.weight ?? "regular", font: "sans", anchor: opts.anchor ?? "start", rotate: 0, color: opts.color ?? "ink", layer: "TITLE", ...(slant && !opts.upright ? { slant } : {}), ...(opts.entity ? { entity: opts.entity } : {}), ...(opts.source ? { source: opts.source } : {}), ...(opts.worn ? { role: opts.worn.role, ...opts.worn.put } : {}) };
      if (!opts.worn?.hidden) items.push(it);
      return it;
    };
    const widthIn = (w: Worn, words: string, size: number) => textWidth(w.say(words), size, "sans", w.look);
    const wrapIn = (w: Worn, words: string, size: number, width: number) => wrap(w.say(words), size, width, "sans", w.look);
    let tooWide = false;

    // Header: surveyor top left, plan number top right, the draft notice between them.
    const sv = input.surveyor;
    let hy = f.y0 + f.fh * 0.012;
    const surveyorLines = sv ? [sv.name, sv.designation, ...addressLines(sv.address)].filter((x) => x.trim()) : [];
    if (surveyorLines.length === 0) {
      hy += z.body * 1.35;
      // Who the surveyor is isn't known: said plainly, in the sheet's own lettering.
      t(left, hy, "Surveyor not chosen yet", z.body, { color: "muted", entity: "surveyor" });
    }
    surveyorLines.forEach((line, i) => {
      const wn = i === 0 && sv?.name.trim() ? d.name : d.surveyor;
      const zn = z.body * wn.k;
      hy += zn * 1.35 * wn.gap;
      t(left, hy, line, zn, { weight: i === 0 ? "bold" : "regular", entity: "surveyor", worn: wn });
      if (textWidth(wn.say(line), zn, "sans", wn.look) > f.fw * 0.42) tooWide = true;
    });
    const zn = z.planNumber * d.number.k;
    const pnY = f.y0 + f.fh * 0.012 + zn * 1.3;
    t(right - f.fw * 0.05, pnY, `${cap.planNumber}${s.planNumber.trim() || BLANK}`, zn, { anchor: "end", entity: "plan-number", source: "sheet.planNumber", worn: d.number });
    if (textWidth(`${cap.planNumber}${s.planNumber.trim()}`, zn, "sans", d.number.look) > f.fw * 0.45) tooWide = true;
    let headerBottom = Math.max(hy, pnY) + z.body * 0.8;
    if (extract) {
      t(right - f.fw * 0.05, pnY + zn * 1.25, `${cap.extractOf} ${lotName(extract)}`, z.body * 1.15, { anchor: "end", color: "red", entity: "plan-number" });
      headerBottom = Math.max(headerBottom, pnY + zn * 1.25 + z.body * 0.8);
    }
    if (!input.approval) {
      // Between the surveyor's details and the plan's number: narrower, or to one side, where these are lettered large.
      const room = !lettered(d.name, d.surveyor, d.number) ? null : (() => {
        const from = left + Math.max(0, ...surveyorLines.map((l, i) => widthIn(i === 0 ? d.name : d.surveyor, l, z.body * (i === 0 ? d.name : d.surveyor).k))) + z.body;
        const to = right - f.fw * 0.05 - widthIn(d.number, `${cap.planNumber}${s.planNumber.trim() || BLANK}`, zn) - z.body;
        const half = Math.max(f.fw * 0.09, Math.min(f.fw * 0.15, (to - from) / 2));
        return { w: half * 2, x: Math.max(from + half, Math.min(to - half, f.x0 + f.fw * 0.5)) };
      })();
      const draft = wrap(input.blockOut ? cap.blockOutNotice : "DRAFT. Not certified: the plan is certified only by the licensed surveyor's signature on the printed sheet.", z.small, room?.w ?? f.fw * 0.3);
      let dy = f.y0 + f.fh * 0.012;
      for (const l of draft) {
        dy += z.small * 1.3;
        t(room?.x ?? f.x0 + f.fw * 0.5, dy, l, z.small, { anchor: "middle", color: "red", upright: true });
      }
      headerBottom = Math.max(headerBottom, dy + z.small);
    }

    // Footer, built upwards from the frame's bottom.
    let y = f.y0 + f.fh - f.fh * 0.012;
    const footer: SceneItem[] = [];
    const ft = (x: number, yy: number, value: string, size: number, opts: Partial<{ anchor: SceneText["anchor"]; weight: SceneText["weight"]; color: SceneColor; entity: string; upright: boolean; source: string; worn: Worn }> = {}) => {
      if (opts.worn?.hidden) return;
      footer.push({ kind: "text", x, y: yy, text: opts.worn?.say(value) ?? value, size, weight: opts.weight ?? "regular", font: "sans", anchor: opts.anchor ?? "start", rotate: 0, color: opts.color ?? "ink", layer: "TITLE", ...(slant && !opts.upright ? { slant } : {}), ...(opts.entity ? { entity: opts.entity } : {}), ...(opts.source ? { source: opts.source } : {}), ...(opts.worn ? { role: opts.worn.role, ...opts.worn.put } : {}) });
    };
    // Signature block, bottom right: name, designation, the registration when the surveyor chose to give it (stage 352), date.
    const sigX = f.x0 + f.fw * 0.68;
    const registration = doc.settings.registrationOnSheet === true ? (sv?.registration.trim() ?? "") : "";
    const sigLines = [sv?.name.trim() || BLANK, sv?.designation.trim() || BLANK, ...(registration ? [registrationLine(registration)] : []), s.planDate.trim() ? dotDate(s.planDate) : BLANK];
    const zg = zf.body * d.signature.k;
    const sigRows = (n: number) => n * zg * 1.35 * d.signature.gap;
    const sigTop = y - sigRows(sigLines.length);
    sigLines.forEach((l, i) => ft(sigX, sigTop + sigRows(i + 1), l, zg, { entity: "signature", worn: d.signature, ...(i === sigLines.length - 1 ? { source: "sheet.planDate" } : {}) }));
    if (sigLines.some((l) => widthIn(d.signature, l, zg) > f.fw * 0.3)) tooWide = true;
    // Statement and the overleaf pointer, bottom left.
    const zt = zf.body * d.statement.k;
    const statementRows = (n: number) => n * zt * 1.35 * d.statement.gap;
    const statementLines = wrapIn(d.statement, s.statement.trim(), zt, f.fw * 0.42);
    const leftLines = [...statementLines, "", ...(doc.settings.overleaf ? wrapIn(d.statement, cap.overleaf, zt, f.fw * 0.42) : [])].filter((l, i, a) => l || (i > 0 && i < a.length - 1));
    const leftTop = y - statementRows(leftLines.length);
    leftLines.forEach((l, i) => l && ft(left, leftTop + statementRows(i + 1), l, zt, { entity: "statement", worn: d.statement, ...(i < statementLines.length ? { source: "sheet.statement" } : {}) }));
    y = Math.min(sigTop, leftTop) - zf.body * 0.6 * g;
    // Survey dates, centre right, above the signature.
    const surveyed = s.surveyDate.trim();
    const parted = s.partitionDate.trim();
    // A block-out plan isn't surveyed yet, so it has no survey dates.
    const dates: [string, string | null][] = input.blockOut
      ? []
      : surveyed && parted && dotDate(surveyed) === dotDate(parted)
        ? [[`${cap.surveyedAndPartitioned} ${dotDate(surveyed)}`, null]]
        : [[surveyed ? `${cap.surveyedOn} ${dotDate(surveyed)}` : `${cap.surveyedOn} ${BLANK}`, "sheet.surveyDate"], ...(parted ? [[`${cap.partitionedOn} ${dotDate(parted)}`, "sheet.partitionDate"] as [string, string]] : [])];
    for (let i = dates.length - 1; i >= 0; i--) {
      const [line, source] = dates[i]!;
      ft(f.x0 + f.fw * 0.56, y, line, zf.body * d.dates.k, { anchor: "start", entity: "dates", worn: d.dates, ...(source ? { source } : {}) });
      y -= zf.body * d.dates.k * 1.35 * d.dates.gap * g;
    }
    // Extent.
    // The deed's extent when the surveyor chose it for the whole plan (ADR 0252), else the extent computed from the survey.
    // One rule (deed-extent.ts) decides it for the face, the schedule and the checks alike.
    const deed = deedExtentFace(doc, input.lots);
    const area = deed.shown ? deed.stated.m2 : extract ? (input.lots.lots.find((r) => r.lot.id === extract.id)?.parcel?.areaM2 ?? null) : entireAreaM2(input.lots);
    const perchDecimals = deed.shown ? deed.perchDecimals : doc.settings.perchDecimals;
    const extentText = area !== null ? `${cap.extent} ${hectares(area)} ${cap.hectares} ( ${arpClassic(toArp(area, perchDecimals))} )` : `${cap.extent} ${BLANK} ${cap.hectares}`;
    y -= zf.body * 0.4 * g;
    const ze = zf.body * d.extent.k;
    ft(f.x0 + f.fw * 0.5, y, extentText, ze, { anchor: "middle", entity: "extent", worn: d.extent });
    if (lettered(d.extent) && widthIn(d.extent, extentText, ze) > f.fw * 0.94) tooWide = true;
    y -= zf.body * (d.extent.k + 0.8) * g;
    // Bounded as follows, with the ":-" in one column and hanging lines.
    const sides: [string, string, string][] = [
      [cap.north, s.boundaries.north, "sheet.boundaries.north"],
      [cap.east, s.boundaries.east, "sheet.boundaries.east"],
      [cap.south, s.boundaries.south, "sheet.boundaries.south"],
      [cap.west, s.boundaries.west, "sheet.boundaries.west"],
    ];
    const zb = zf.body * d.bounded.k;
    const boundedStep = zb * 1.35 * d.bounded.gap * g;
    const labelW = Math.max(...sides.map(([l]) => widthIn(d.bounded, l, zb)));
    const colonX = left + f.fw * 0.03 + labelW + zb * 1.2;
    const textX = colonX + widthIn(d.bounded, `${cap.by} `, zb) + zb * 0.6 * g;
    // One row per printed line: the first carries "North by" and ":-", wrapped lines hang under the text.
    const bounded: { x: number; text: string; source: string }[][] = sides.flatMap(([label, value, source]) =>
      wrapIn(d.bounded, value.trim() || BLANK, zb, right - textX).map((l, i) =>
        i === 0
          ? [
              { x: left + f.fw * 0.03, text: label, source },
              { x: colonX, text: cap.by, source },
              { x: textX, text: l, source },
            ]
          : [{ x: textX, text: l, source }],
      ),
    );
    for (let i = bounded.length - 1; i >= 0; i--) {
      for (const piece of bounded[i]!) ft(piece.x, y, piece.text, zb, { entity: "boundaries", source: piece.source, worn: d.bounded });
      y -= boundedStep;
    }
    ft(left, y, extract ? cap.lotBounded.replace("{lot}", lotName(extract)) : cap.entireBounded, zf.body * d.boundedHead.k, { entity: "boundaries", worn: d.boundedHead });
    const zr = zf.region * d.region.k;
    y -= zf.region * (d.region.k + 0.3) * g;
    // District and province, upright capitals.
    ft(f.x0 + f.fw * 0.5, y, regionLine(s.province, "PROVINCE"), zr, { anchor: "middle", entity: "region", upright: true, source: "sheet.province", worn: d.region });
    y -= zr * 1.25 * d.region.gap * g;
    ft(f.x0 + f.fw * 0.5, y, regionLine(s.district, "DISTRICT"), zr, { anchor: "middle", entity: "region", upright: true, source: "sheet.district", worn: d.region });
    if (lettered(d.region) && [regionLine(s.province, "PROVINCE"), regionLine(s.district, "DISTRICT")].some((l) => widthIn(d.region, l, zr) > f.fw * 0.94)) tooWide = true;
    y -= zr * (lettered(d.region) ? 1.15 : 0.9) * g;
    // The title sentence, centred, measured top-down into the space above.
    const sentence = centredRuns(titleSentence(s, doc.lots, extract, doc.settings), f.x0 + f.fw * 0.5, 0, f.fw * 0.86, zf.description * d.title.k, slant, d.title);
    if (sentence.tooWide) tooWide = true;
    const sentenceTop = y - sentence.height;
    if (!d.title.hidden) for (const it of sentence.items) footer.push({ ...it, y: it.y + sentenceTop, entity: "title" });
    const zh = zf.heading * d.heading.k;
    y = sentenceTop - zf.heading * 0.3 * g;
    // What a block-out plan is called says it isn't surveyed yet: it is never left off.
    ft(f.x0 + f.fw * 0.5, y, input.blockOut ? cap.blockOutHeading : cap.heading, zh, { anchor: "middle", weight: "bold", entity: "heading", upright: true, worn: input.blockOut ? { ...d.heading, hidden: false } : d.heading });
    y -= zh * 1.25 * g;
    const scaleY = y;
    y -= zf.body * 1.6 * d.scale.k * g;
    const titleTop = y;

    // The drawing band, between the header and the title block, less a strip for the legend and notes.
    const [zl, zm] = [z.label * d.reference.k, z.label * d.notes.k];
    const [legendStep, noteStep] = [zl * 1.3 * d.reference.gap, zm * 1.3 * d.notes.gap];
    const rowsOf = (n: number, size: number, gap: number) => n * size * 1.3 * gap;
    const legendRows = used.length > 0 ? used.length + (used.some((u) => !u.picture) && codesAreCommonList(doc.codes) && !doc.provenance["codes"]?.reviewed ? 1 : 0) : 0;
    const notes = [...doc.notes.map((n, i) => ({ n, source: `note:${i}` as string | null })), ...(input.scheduledLegs ? [{ n: input.scheduledLegs.note, source: null }] : [])].flatMap(({ n, source }) =>
      wrapIn(d.notes, `${cap.note} ${n}`, zm, f.fw * 0.4).map((text) => ({ text, source })),
    );
    const legendH = legendRows > 0 || notes.length ? (legendRows > 0 ? zl * 2.2 + rowsOf(legendRows, zl, d.reference.gap) : 0) + rowsOf(notes.length, zm, d.notes.gap) + z.label : 0;
    const bandTop = headerBottom + f.fh * 0.01;
    const vp = { x: f.x0 + f.fw * 0.05, y: bandTop, w: f.fw * 0.8, h: Math.max(0, titleTop - bandTop - legendH) };
    return { f, items, footer, vp, legendH, legendTop: titleTop - legendH, scaleY, titleTop, tooWide, notes, bandTop, d, zl, zm, legendStep, noteStep };
  };

  // --- Paper and scale.
  const papers: PaperSize[] = doc.settings.paper === "auto" ? ["A4", "A3"] : [doc.settings.paper];
  const fits = (lay: ReturnType<typeof plan>, scale: number) => !b || ((b.maxE - b.minE) * 1000) / scale <= lay.vp.w * 0.9 && ((b.maxN - b.minN) * 1000) / scale <= lay.vp.h * 0.88;
  let chosen: { lay: ReturnType<typeof plan>; scale: number | null } | null = null;
  let suggested: number | null = null;
  const tryScales = doc.settings.scale ? [doc.settings.scale] : [...PREFERRED_SCALES];
  // A paper's layout is the same at every scale, so it's laid out once however many scales are tried on it.
  const laid = new Map<PaperSize, ReturnType<typeof plan>>();
  const layOn = (p: PaperSize) => {
    const known = laid.get(p);
    if (known) return known;
    const lay = plan(frameFor(p, landscape));
    laid.set(p, lay);
    return lay;
  };
  // The first paper and scale the drawing fits is the choice. It is not passed over for a sheet whose own text doesn't fit (stage 362,
  // ADR 0370): every text size here is a share of the sheet's height, so a larger sheet is the same layout enlarged, and a line too wide
  // for A4 is too wide for A3 (auto-paper.test.ts). Turning the sheet is what gives a wide line room, and that is the person's choice.
  for (const pass of doc.settings.paper === "auto" ? [papers, ["A2" as PaperSize]] : [papers]) {
    for (const scale of tryScales) {
      for (const p of pass) {
        const lay = layOn(p);
        if (fits(lay, scale)) {
          chosen = { lay, scale };
          break;
        }
      }
      if (chosen) break;
    }
    if (chosen) break;
  }
  if (b && !doc.settings.scale) {
    for (const scale of PREFERRED_SCALES) {
      if (fits(chosen?.lay ?? layOn(papers[0]!), scale)) {
        suggested = scale;
        break;
      }
    }
  }
  // A drawing too big for one sheet at the scale chosen, drawn over several when the surveyor asked for that (ADR 0275): on A3 when the
  // paper is automatic, the size most offices print.
  const several = !chosen && Boolean(b) && doc.settings.scale !== null && doc.settings.severalSheets === true;
  if (!chosen && several) chosen = { lay: plan(frameFor(doc.settings.paper === "auto" ? "A3" : doc.settings.paper, landscape)), scale: doc.settings.scale };
  if (!chosen) {
    // Nothing fits: lay out on the largest paper allowed and report it.
    const lay = plan(frameFor(doc.settings.paper === "auto" ? "A2" : doc.settings.paper, landscape));
    chosen = { lay, scale: b ? (doc.settings.scale ?? null) : null };
    if (b) {
      findings.push(
        doc.settings.scale
          ? { code: "DRAWING_OFF_SHEET", severity: "error", message: `At 1:${doc.settings.scale} the drawing doesn't fit the sheet.`, target: { kind: "sheet" }, action: "Choose a smaller scale, a larger sheet or Automatic, or draw it over several sheets at this scale (Sheet tab).", blocks: ["export"] }
          : { code: "SCALE_TOO_LARGE_AREA", severity: "error", message: "The drawing is too large for any standard scale on this sheet.", target: { kind: "sheet" }, action: "Choose a larger sheet.", blocks: ["export"] },
      );
    }
  }
  // The title block spread into the room the drawing doesn't need at the chosen scale (stage 261): the widest spread that still fits,
  // up to 1.8 times the spacing. A drawing that fills its band keeps the title block as it was.
  if (b && chosen.scale && !several) {
    // The drawing keeps room around it: it may fill at most 55% of its band's height, and 90% of its width, once spread.
    const roomy = (l: ReturnType<typeof plan>, scale: number) => !b || (((b.maxE - b.minE) * 1000) / scale <= l.vp.w * 0.9 && ((b.maxN - b.minN) * 1000) / scale <= l.vp.h * 0.55);
    for (let g = 1.8; g > 1.001; g -= 0.1) {
      const spread = plan(frameFor(chosen.lay.f.paper, landscape), g);
      if (roomy(spread, chosen.scale) && !spread.tooWide) {
        chosen = { ...chosen, lay: spread };
        break;
      }
    }
  }
  const { lay } = chosen;
  const { f } = lay;
  const scale = chosen.scale;
  const z = f.size;
  const front: SceneItem[] = [{ kind: "path", points: [[f.x0, f.y0], [f.x0 + f.fw, f.y0], [f.x0 + f.fw, f.y0 + f.fh], [f.x0, f.y0 + f.fh]], closed: true, width: T.lines.frame, color: "ink", layer: "SHEET" }];
  const parts = (items: readonly SceneItem[]) => arrange(items.map((it) => movedPart(it, doc.labelOffsets)), doc.lettering, textQuad);
  front.push(...parts(lay.items));
  // Where the drawing goes among the sheet's items: after the frame and the header, before the title block, which paints over it.
  const drawAt = front.length;

  // The Reference legend, the notes and the scale line, made before the drawing (stage 351): with the title block they're the pieces a
  // surveyor may drag, so the drawing's words can keep clear of one moved over it. They're painted after the drawing, as before.
  const tail: SceneItem[] = [];
  // Reference legend and notes, bottom left of the drawing band.
  const { zl, zm, legendStep, noteStep } = lay;
  const wr = lay.d.reference;
  const refPut = { role: wr.role, ...wr.put };
  let ly = lay.legendTop + z.label;
  const lx = f.x0 + f.fw * 0.04;
  if (used.length > 0 && !wr.hidden) {
    ly += legendStep;
    const wh = lay.d.referenceHead;
    const zh = z.label * wh.k;
    // Its rule is the sheet's own, so a style that underlines doesn't draw a second.
    tail.push({ kind: "text", x: lx + f.fw * 0.03, y: ly, text: wh.say(T.captions.reference), size: zh, weight: "bold", font: "sans", anchor: "start", rotate: 0, color: "ink", layer: "TITLE", entity: "legend", ...(slant ? { slant } : {}), role: wh.role, ...wh.put, ...(wh.put.look?.under ? { look: { ...wh.put.look, under: false } } : {}) });
    const rw = textWidth(wh.say(T.captions.reference), zh, "sans", wh.look);
    tail.push({ kind: "path", points: [[lx + f.fw * 0.03, ly + zh * 0.3], [lx + f.fw * 0.03 + rw, ly + zh * 0.3]], closed: false, width: drawingLines(doc.settings, T.lines).thin, color: "ink", layer: "TITLE", entity: "legend" });
    ly += zl * 0.6;
    // The codes as they are, whatever the Reference's capitals: a code's letters are the code.
    const codeW = Math.max(...used.map((u) => (u.picture ? legendPictureWidth(zl) : textWidth(u.code, zl, "sans", wr.look))));
    for (const u of used) {
      ly += legendStep;
      // A placed symbol's picture (stage 346), where a code would be.
      if (u.picture) tail.push(...legendGlyph(u.picture, lx + legendPictureWidth(zl) / 2, ly - zl * 0.35, zl * 0.55, drawingLines(doc.settings, T.lines).thin));
      else tail.push({ kind: "text", x: lx, y: ly, text: u.code, size: zl, weight: "regular", font: "sans", anchor: "start", rotate: 0, color: "ink", layer: "TITLE", entity: "legend", ...(slant ? { slant } : {}), ...refPut });
      tail.push({ kind: "text", x: lx + codeW + zl * 2.5, y: ly, text: wr.say(u.meaning) || "(not in the code library)", size: zl, weight: "regular", font: "sans", anchor: "start", rotate: 0, color: "ink", layer: "TITLE", entity: "legend", ...(slant ? { slant } : {}), ...refPut, ...(u.meaning ? {} : { color: "red" as const }) });
    }
  }
  // The common code list isn't an official one: until the surveyor checks it, the sheet says so.
  if (used.some((u) => !u.picture) && codesAreCommonList(doc.codes) && !doc.provenance["codes"]?.reviewed) {
    ly += legendStep;
    tail.push({ kind: "text", x: lx, y: ly, text: "Codes from the common list, not yet checked by the surveyor.", size: z.small, weight: "regular", font: "sans", anchor: "start", rotate: 0, color: "red", layer: "TITLE", entity: "legend", ...(slant ? { slant } : {}) });
  }
  for (const n of lay.notes) {
    ly += noteStep;
    if (lay.d.notes.hidden) continue;
    tail.push({ kind: "text", x: lx, y: ly, text: n.text, size: zm, weight: "regular", font: "sans", anchor: "start", rotate: 0, color: "ink", layer: "TITLE", entity: "notes", ...(slant ? { slant } : {}), ...(n.source ? { source: n.source } : {}), role: "notes", ...lay.d.notes.put });
  }

  // Scale line, then the title block.
  const scaleText = `${T.captions.scale} ${scale ? `1:${fmt(scale, 0)}` : BLANK}`;
  // The scale is how the drawing is read, so it's lettered as the surveyor likes but always printed.
  const ws = lay.d.scale;
  const [zc, zcs] = [z.body * ws.k, z.small * ws.k];
  tail.push({ kind: "text", x: f.x0 + f.fw * 0.5, y: lay.scaleY, text: scaleText, size: zc, weight: "regular", font: "sans", anchor: "middle", rotate: 0, color: "ink", layer: "TITLE", entity: "scale", ...(slant ? { slant } : {}), role: "scale", ...ws.put });
  // The scale bar beside it (stage 352, ADR 0354): a round length a ruler checks on the printed sheet, on every paper (A4 portrait has no
  // room for the check line), with "Print at 100% (actual size)" under it. Part of the scale piece, so it moves with it.
  let bar: { metres: number; mm: number } | null = null;
  if (scale) {
    const cx = f.x0 + f.fw * 0.5;
    const noteW = textWidth(PRINT_NOTE, zcs, "sans", ws.look);
    // How far from the middle the bar keeps: past the scale line, and past the heading wherever the note under the bar shares its height
    // ("BLOCK OUT PLAN" is wider than the scale line, "PLAN" isn't).
    const heading = lay.footer.find((i): i is SceneText => i.kind === "text" && i.entity === "heading");
    const underHeading = heading !== undefined && heading.y - heading.size * 0.72 < lay.scaleY + zcs * 2.65;
    const reach = Math.max(textWidth(scaleText, zc, "sans", ws.look) / 2 + zc * 1.5, underHeading ? textWidth(heading.text, heading.size, "sans", heading.look) / 2 + zcs * 1.5 : 0);
    // The bar goes where the surveyor dragged the scale piece (stage 351), so it's laid out to stay on the sheet once moved: to the right of
    // the scale line where it fits, else to its left, else not at all.
    const dx = doc.labelOffsets[partKey("scale")]?.dx ?? 0;
    const tip = textWidth("000 m", zcs, "sans", ws.look) / 2;
    const sides = [
      { right: true, room: f.x0 + f.fw * 0.97 - (cx + reach + dx) },
      // On the left the length's figure is at the inner end: it keeps its half-width from the scale line too.
      { right: false, room: cx - reach - tip + dx - (f.x0 + f.fw * 0.03) },
    ];
    const side = sides.map((s) => ({ ...s, metres: s.room >= noteW ? barMetres(scale, s.room - tip) : null })).find((s) => s.metres !== null);
    if (side && side.metres !== null) {
      const metres = side.metres;
      const mm = (metres * 1000) / scale;
      const bx = side.right ? cx + reach : cx - reach - tip - mm;
      bar = { metres, mm };
      const thin = drawingLines(doc.settings, T.lines).thin;
      const top = lay.scaleY - zc * 0.55;
      const seg = mm / 4;
      for (let i = 0; i < 4; i++) {
        tail.push({ kind: "path", points: [[bx + i * seg, top], [bx + (i + 1) * seg, top], [bx + (i + 1) * seg, lay.scaleY], [bx + i * seg, lay.scaleY]], closed: true, width: thin, color: "ink", fill: i % 2 === 0 ? "ink" : "paper", layer: "TITLE", entity: "scale" });
      }
      const small = (x: number, y: number, text: string, anchor: SceneText["anchor"], color: SceneColor = "ink") =>
        tail.push({ kind: "text", x, y, text, size: zcs, weight: "regular", font: "sans", anchor, rotate: 0, color, layer: "TITLE", entity: "scale", ...(slant ? { slant } : {}), role: "scale", ...ws.put });
      // The figures under the bar, clear of the check line above it; half of 5 m is 2.5 m, never "3".
      const half = metres / 2;
      small(bx, lay.scaleY + zcs * 1.15, "0", "middle");
      small(bx + 2 * seg, lay.scaleY + zcs * 1.15, fmt(half, Number.isInteger(half) ? 0 : 1), "middle");
      small(bx + mm, lay.scaleY + zcs * 1.15, `${fmt(metres, Number.isInteger(metres) ? 0 : 1)} m`, "middle");
      // The note from the bar's end nearer the scale line, running outward, away from it and the heading.
      small(side.right ? bx : bx + mm, lay.scaleY + zcs * 2.45, PRINT_NOTE, side.right ? "start" : "end", "muted");
    }
  }

  // The sheet's own parts where the surveyor dragged them (stage 351, ADR 0353), each piece by its own offset, and the room of those moved,
  // which the drawing's words keep clear of.
  const below = parts([...tail, ...lay.footer]);
  const movedRoom = [...front, ...below].flatMap((i): Quad[] => {
    if (i.kind === "text") return i.offsetKey && doc.labelOffsets[i.offsetKey] ? [textQuad(i)] : [];
    // A moved piece's lines too, such as the scale bar (stage 352): the box round them.
    const key = i.kind === "path" && i.entity ? offsetKeyForEntity(i.entity) : null;
    if (i.kind !== "path" || !key?.startsWith("sheet:") || !doc.labelOffsets[key]) return [];
    const xs = i.points.map(([x]) => x);
    const ys = i.points.map(([, y]) => y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]];
  });

  // --- The drawing.
  let viewport: Viewport | null = null;
  const drawings: SceneItem[][] = [];
  const contexts: DrawCtx[] = [];
  let cut: { sheets: Sheet[]; cols: number; rows: number; area: [number, number, number, number]; parts: { sheet: Sheet; viewport: Viewport; items: SceneItem[] }[] } | null = null;
  const needle = { x: f.x0 + f.fw * 0.92, top: lay.bandTop + f.fh * 0.01, h: f.fh * 0.13 };
  const checkLine = f.fw * 0.5 >= 104 ? { x: f.x0 + f.fw * 0.97 - 100, y: lay.titleTop - z.small * 1.2 } : null;
  // One sheet's drawing at the viewport given, its words kept within `within`.
  const drawPlan = (drawing: SceneItem[], v: Viewport, within: [number, number, number, number], reserve: (ctx: DrawCtx) => void = () => {}): DrawCtx => {
    const ctx = drawCtx(drawing, v, input, drawingText(doc.settings, { label: z.label, small: z.small, lotLabel: z.lotLabel, body: z.body, heading: z.heading }), drawingLines(doc.settings, T.lines), slant, within);
    ctx.markSize = z.small;
    reserve(ctx);
    // The north arrow and the check line are drawn later, outside this context: reserve their room first.
    ctx.placer.add([[needle.x - needle.h * 0.2, needle.top], [needle.x + needle.h * 0.2, needle.top], [needle.x + needle.h * 0.2, needle.top + needle.h], [needle.x - needle.h * 0.2, needle.top + needle.h]]);
    // A piece of the title block the surveyor moved over the drawing (stage 351): the drawing's words keep clear of it.
    for (const q of movedRoom) ctx.placer.add(q);
    if (checkLine) ctx.placer.add([[checkLine.x, checkLine.y - z.small * 2], [checkLine.x + 100, checkLine.y - z.small * 2], [checkLine.x + 100, checkLine.y + 1], [checkLine.x, checkLine.y + 1]]);
    // The symbols the surveyor placed (stage 346): their room first, so every word the plan writes keeps clear of them.
    reservePlaced(ctx);
    drawRoads(ctx, doc.roads);
    drawLots(ctx, input.lots, { legLabels: doc.settings.faceDimensions, highlight: extract?.id ?? null, secondDecimals: doc.settings.secondDecimals, distanceDecimals: doc.settings.distanceDecimals, scheduled: input.scheduledLegs?.keys });
    const first = input.lots.lots.find((r) => r.parcel && r.parcel.vertices.length >= 3)?.parcel;
    // The clitches' room first (stage 332), so the lines' codes are written beside them, never over them.
    reserveClitches(ctx);
    drawFeatures(ctx, first ? atPage(ctx, first.labelAt) : null);
    // The symbols the surveyor placed (stage 346), over the lines they open (a gate in a wall), under the corners and marks.
    drawPlacedSymbols(ctx);
    drawCorners(ctx, input.lots, { numbers: doc.settings.faceDimensions, circles: doc.settings.noCornerCircles !== true });
    drawLoosePoints(ctx, input.points, input.lots);
    drawOwnPoints(ctx);
    // Reservation strips (stage 336, ADR 0339): the posts' line inside each, and its words outside.
    drawStrips(ctx);
    // The surveyor's clitches (stage 332, ADR 0335), across their lines and wells, before the numbers and words, which keep clear of them.
    drawClitches(ctx);
    // The numbers the sketch writes, once its sides are read (stage 323, ADR 0326): a corner's too, apart from its mark, when bearings and
    // distances aren't on the face, so a mark keeps the place it had. The Point numbers layer hides them.
    drawSketchNumbers(ctx, input.lots, { corners: !doc.settings.faceDimensions });
    if (doc.settings.noLotLetters !== true) drawLotLabels(ctx, input.lots, { extentUnder: null, highlight: extract?.id ?? null });
    drawAdjoining(ctx, doc.adjoining, input.lots);
    // The surveyor's dimension lines (stage 265, ADR 0273), before the words, which keep clear of them.
    drawDimensions(ctx, doc.dimensions ?? [], doc.settings.distanceDecimals);
    drawTexts(ctx, first ? atPage(ctx, first.labelAt) : null);
    drawPlacedWords(ctx);
    // What the surveyor lined up or turned, once every label has its place (stage 371, ADR 0379).
    arrangeHere(drawing, doc.lettering, textQuad);
    return ctx;
  };
  if (b && scale) {
    viewport = { ...lay.vp, scale, centreE: (b.minE + b.maxE) / 2, centreN: (b.minN + b.maxN) / 2 };
    // The grid filled to the same margins as the one-sheet fit (90% wide, 88% high), so a drawing too big for one sheet makes two at least.
    const grid = several ? tileGrid(b, lay.vp, scale, { w: 0.9, h: 0.88 }) : null;
    let refused = false;
    if (grid && grid.tiles.length > MAX_GRID_PLACES) {
      refused = true;
      findings.push({ code: "SHEETS_TOO_MANY", severity: "error", message: `At 1:${scale} the drawing spans ${grid.cols} by ${grid.rows} sheets; Farbaek draws a plan over ${MAX_SHEETS} sheets at most.`, target: { kind: "sheet" }, action: "Choose a smaller scale or a larger sheet.", blocks: ["export"] });
    } else if (grid && grid.tiles.length > 1) {
      // Each sheet's part of the drawing, cut at its drawing area's edge; its words kept inside it, clear of the match lines' words.
      const area: [number, number, number, number] = [lay.vp.x, lay.vp.y, lay.vp.x + lay.vp.w, lay.vp.y + lay.vp.h];
      const drawn = grid.tiles.map((g) => {
        const v: Viewport = { ...lay.vp, scale, centreE: g.centreE, centreN: g.centreN };
        const raw: SceneItem[] = [];
        const ctx = drawPlan(raw, v, area, (c) => gridEdges(g.col, g.row, grid.cols, grid.rows).forEach((e) => c.placer.add(matchSpot(area, e, z.small).quad)));
        return { g, v, ctx, items: clipItems(raw, area, 0.5) };
      });
      const shown = drawn.filter((d) => showsDrawing(d.items, area));
      if (shown.length > MAX_SHEETS) {
        refused = true;
        findings.push({ code: "SHEETS_TOO_MANY", severity: "error", message: `At 1:${scale} the drawing needs ${shown.length} sheets; Farbaek draws a plan over ${MAX_SHEETS} at most.`, target: { kind: "sheet" }, action: "Choose a smaller scale or a larger sheet.", blocks: ["export"] });
      } else if (shown.length >= 2) {
        const sheets = numberSheets(shown.map((d) => d.g));
        cut = { sheets, cols: grid.cols, rows: grid.rows, area, parts: shown.map((d) => ({ sheet: sheets.find((s) => s.col === d.g.col && s.row === d.g.row)!, viewport: d.v, items: d.items })) };
        cut.parts.sort((p, q) => p.sheet.n - q.sheet.n);
        for (const d of shown) contexts.push(d.ctx);
        for (const p of cut.parts) drawings.push(p.items);
        viewport = cut.parts[0]?.viewport ?? viewport;
        findings.push({ code: "SHEETS_SPLIT", severity: "information", message: `At 1:${scale} the drawing is drawn over ${sheets.length} sheets, each with match lines to the next and a key to the sheets.`, target: { kind: "sheet" }, action: "Check each sheet. The boundaries schedule overleaf covers the whole plan.", blocks: [] });
      }
    }
    if (several && !cut && !refused) {
      findings.push({ code: "DRAWING_OFF_SHEET", severity: "error", message: `At 1:${scale} the drawing doesn't fit the sheet.`, target: { kind: "sheet" }, action: "Choose a smaller scale or a larger sheet.", blocks: ["export"] });
    }
    if (!cut) {
      // Text in the drawing stays inside the frame and above the Reference and title block.
      const drawing: SceneItem[] = [];
      contexts.push(drawPlan(drawing, viewport, [f.x0 + 1, lay.bandTop, f.x0 + f.fw - 1, lay.vp.y + lay.vp.h]));
      drawings.push(drawing);
    }
  }
  // North needle, right of the drawing band.
  {
    const ctx = drawCtx(front, viewport ?? { ...lay.vp, scale: 500, centreE: 0, centreN: 0 }, input, { label: z.label, small: z.small, lotLabel: z.lotLabel, body: z.body, heading: z.heading }, drawingLines(doc.settings, T.lines), slant);
    drawNeedleNorth(ctx, needle.x, needle.top, needle.h);
    // The 100 mm check line, in the legend strip's right when there's room.
    if (checkLine) drawCheckLine(ctx, checkLine.x, checkLine.y);
  }

  // The Reference, the notes, the scale and the title block, each piece where the surveyor moved it (stage 351).
  front.push(...below);

  if (lay.tooWide) {
    // A larger sheet was the advice until stage 362. It is the same layout enlarged, so the line is as wide on it: turning the sheet is
    // what gives a line room (auto-paper.test.ts).
    findings.push({ code: "TEXT_OVERFLOW", severity: "error", message: "Some of the sheet's text is wider than the sheet.", target: { kind: "sheet" }, action: landscape ? "Shorten the longest word or line." : "Shorten the longest word or line, or turn the sheet to landscape.", blocks: ["export"] });
  }
  if (b && lay.vp.h < f.fh * 0.2) {
    findings.push({ code: "TEXT_OVERFLOW", severity: "error", message: "The title block leaves too little room for the drawing.", target: { kind: "sheet" }, action: "Shorten the description or the boundaries.", blocks: ["export"] });
  }

  const crsLine = !input.crs
    ? "Coordinate system: not set."
    : input.crs.kind === "local"
      ? `Coordinates: ${input.crs.name}.${input.crsConfirmation ? ` ${input.crsConfirmation}.` : ""}`
      : `Grid: ${input.crs.name}${input.crs.epsg ? ` (EPSG:${input.crs.epsg})` : ""}. ${input.crsConfirmation ? `${input.crsConfirmation}.` : "Not confirmed by a person."}`;
  front.push(plotStamp(input, f.w, f.h, f.m, Math.max(1.5, z.small * 0.8)));
  const keyOf = (self: Sheet, all: readonly Sheet[], cols: number, rows: number): SceneItem[] => {
    const x0 = lay.vp.x + lay.vp.w + 2;
    const w = f.x0 + f.fw - 2 - x0;
    const top = needle.top + needle.h + z.body * 2;
    const h = Math.min(w * (rows / Math.max(cols, rows)), 40);
    return [
      { kind: "text", x: x0 + w / 2, y: top - z.body * 0.6, text: `Sheet ${self.n} of ${all.length}`, size: z.body, weight: "bold", font: "sans", anchor: "middle", rotate: 0, color: "ink", layer: "SHEET", entity: "sheet-key" },
      ...keyToSheets({ x: x0, y: top, w, h }, self, all, cols, rows, z.small, T.lines.thin),
    ];
  };
  // Where each front page's drawing is (stage 344), for the field points drawn over it once the plan is composed: after the drawing's own
  // items, before the title block and legend, which paint over it.
  const thin = drawingLines(doc.settings, T.lines).thin;
  const pages: SheetPage[] = cut
    ? cut.parts.map((p) => ({
        widthMm: f.w,
        heightMm: f.h,
        role: "front" as const,
        items: [...front.slice(0, drawAt), ...p.items, ...matchLines(cut!.area, p.sheet, cut!.sheets, z.small, thin), ...front.slice(drawAt), ...keyOf(p.sheet, cut!.sheets, cut!.cols, cut!.rows)],
        viewport: p.viewport,
        sheet: { n: p.sheet.n, of: cut!.sheets.length },
        drawing: { area: cut!.area, end: drawAt + p.items.length, viewport: p.viewport, small: z.small, thin },
      }))
    : [
        {
          widthMm: f.w,
          heightMm: f.h,
          role: "front",
          items: [...front.slice(0, drawAt), ...(drawings[0] ?? []), ...front.slice(drawAt)],
          ...(viewport ? { drawing: { area: [f.x0 + 1, lay.bandTop, f.x0 + f.fw - 1, lay.vp.y + lay.vp.h] as [number, number, number, number], end: drawAt + (drawings[0]?.length ?? 0), viewport, small: z.small, thin } } : {}),
        },
      ];
  // Words the surveyor put on the paper by hand (stage 371): on the first sheet, over everything, where they were put.
  pages[0]!.items.push(...ownWords(doc, { x: f.x0, y: f.y0, w: f.fw, h: f.fh }, z.body, slant, textQuad));
  if (doc.settings.overleaf) {
    pages.push(
      ...overleafPages(input, {
        w: f.w,
        h: f.h,
        m: f.m,
        text: { heading: z.body * 1.2, body: z.body, tableBody: z.body, small: z.small },
        classicExtent: true,
        frame: T.lines.frame,
        thin: T.lines.thin,
        planCaption: T.captions.planNumber,
        slant,
        banner: input.approval ? null : { text: input.blockOut ? cap.blockOutNotice : "DRAFT. Not certified: the plan is certified only by the licensed surveyor's signature on the printed sheet.", color: "red" },
        notes: [crsLine, `${BEARING_CONVENTION} Distances are horizontal grid distances in metres.`, scale ? `Scale 1:${fmt(scale, 0)} on ${f.paper}. Print at 100% (actual size): fitting to the page changes the scale.` : "", `Prepared with Farbaek Survey Studio (${SURVEY_ENGINE_VERSION}).`].filter(Boolean),
      }),
    );
  }
  // Drawing text that covers the Reference, the notes or the title block.
  const titleBoxes = front.filter((i): i is SceneText => i.kind === "text" && (i.layer === "TITLE" || i.layer === "SHEET")).map(textQuad);
  const onTitle = drawings.flat().filter((i): i is SceneText => i.kind === "text").filter((t) => titleBoxes.some((q) => quadsOverlap(textQuad(t), q)));
  if (onTitle.length > 0) {
    findings.push({ code: "LABELS_ON_TITLE", severity: "warning", message: `${onTitle.length === 1 ? "A label in the drawing covers" : `${onTitle.length} labels in the drawing cover`} the Reference or the title.`, target: { kind: "sheet" }, detail: onTitle.slice(0, 4).map((t) => `"${t.text.slice(0, 30)}"`).join(", "), action: "Drag it clear in the editor, or choose a larger sheet or scale.", blocks: [] });
  }
  commonFindings(pages, drawings, scale, findings, { inner: [f.x0, f.y0, f.x0 + f.fw, f.y0 + f.fh], ctx: contexts });
  return { pages, viewport, scale, suggestedScale: suggested, paper: f.paper, findings, printCheck: scale ? { barMetres: bar?.metres ?? null, barMm: bar?.mm ?? null, line: checkLine !== null } : null };
}
