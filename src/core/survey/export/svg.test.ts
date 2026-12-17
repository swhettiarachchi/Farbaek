/**
 * The plan sheet as an SVG file (stage 359, ADR 0362): what the file says, measured from the file itself, and read back by a second
 * reader (linkedom's XML parser). Data is SYNTHETIC (src/core/survey/fixtures.ts).
 */
import { DOMParser } from "linkedom";
import { describe, expect, it } from "vitest";
import { crsById } from "../crs";
import { SAMPLE_POINTS, sampleDocument } from "../fixtures";
import { computeLots } from "../lots";
import { composeSheet } from "../sheet/compose";
import { advanceWidth, PRINT_COLORS, toPage, type SceneItem, type SheetPage } from "../sheet/scene";
import { SRI_LANKA_CADASTRAL_V1 } from "../sheet/template";
import { pageName, sheetSvg, svgNumber, xmlText } from "./svg";

const doc = sampleDocument();
const lots = computeLots(SAMPLE_POINTS, doc.lots);
const compose = (document = doc) => composeSheet({ template: SRI_LANKA_CADASTRAL_V1, document, points: SAMPLE_POINTS, lots, crs: crsById("EPSG:5235"), crsConfirmation: "Confirmed by Test Person on 2026-11-15", surveyor: null, approval: null });
const sheet = compose();
const front = sheet.pages[0]!;
const meta = { title: "Sample plan (version 1)", description: "DRAFT, version 1. Not certified." };
const svg = sheetSvg(front, meta);

/** What the file should hold of a page: every item the PDF would draw. */
const drawn = (page: SheetPage) => page.items.filter((i) => (i.kind === "path" ? i.points.length >= 2 : i.kind === "text" ? i.text !== "" : true));

/** A page of the given items, for the cases the sample plan doesn't reach. */
const pageOf = (items: SceneItem[]): SheetPage => ({ widthMm: 100, heightMm: 50, role: "front", items });
const text = (over: Partial<Extract<SceneItem, { kind: "text" }>>): SceneItem => ({ kind: "text", x: 10, y: 20, text: "Lot 1", size: 3, weight: "regular", font: "sans", anchor: "start", rotate: 0, color: "ink", layer: "LOT_TEXT", ...over });

/** Every tag in the file, in order: its name, whether it opens, closes or does both. A strict reader's view of the nesting. */
function tags(xml: string): { name: string; open: boolean; close: boolean }[] {
  const body = xml.replace(/^<\?xml[^>]*\?>\s*/, "");
  return [...body.matchAll(/<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>/g)].map((m) => ({ name: m[2]!, open: m[1] === "", close: m[1] === "/" || m[4] === "/" }));
}

describe("the plan sheet as an SVG file", () => {
  it("is the paper's size in millimetres, with one unit a millimetre", () => {
    expect(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="210mm" height="297mm" viewBox="0 0 210 297">')).toBe(true);
    expect(svg).toContain("<title>Sample plan (version 1)</title>");
    expect(svg).toContain("<desc>DRAFT, version 1. Not certified.</desc>");
    expect(svg).toContain('<rect id="paper" width="210" height="297" fill="#ffffff"/>');
  });

  it("draws the boundary at exactly the plan's scale", () => {
    const parcel = lots.lots[0]!.parcel!;
    const v = sheet.viewport!;
    const [x0, y0] = toPage(v, parcel.vertices[0]!.e, parcel.vertices[0]!.n);
    const [x1, y1] = toPage(v, parcel.vertices[1]!.e, parcel.vertices[1]!.n);
    // The first leg as the file writes it, read back as numbers from the file's own text.
    const at = svg.indexOf(`M${svgNumber(x0)} ${svgNumber(y0)}L${svgNumber(x1)} ${svgNumber(y1)}`);
    expect(at).toBeGreaterThan(0);
    const [, ax, ay, bx, by] = /M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)/.exec(svg.slice(at))!.map(Number);
    // The leg's ground length at 1:scale, in millimetres of paper, to the thousandth of a millimetre the file keeps.
    expect(Math.hypot(bx! - ax!, by! - ay!)).toBeCloseTo((parcel.legs[0]!.distance * 1000) / v.scale, 2);
  });

  it("holds every line, circle and word of the scene, in the order they are painted", () => {
    const want = drawn(front);
    const got = [...svg.matchAll(/<(path|circle|text) /g)].map((m) => m[1]);
    expect(got).toEqual(want.map((i) => i.kind));
    expect(got.length).toBeGreaterThan(50);
    // A run of items on one layer is one group named for the layer.
    const runs = want.reduce<string[]>((r, i) => (r[r.length - 1] === i.layer ? r : [...r, i.layer]), []);
    expect([...svg.matchAll(/<g data-layer="([^"]+)">/g)].map((m) => m[1])).toEqual(runs);
  });

  it("prints in the sheet's ink, never the screen's colours", () => {
    const colours = new Set([...svg.matchAll(/(?:stroke|fill)="([^"]+)"/g)].map((m) => m[1]));
    for (const c of colours) expect([...Object.values(PRINT_COLORS), "none"]).toContain(c);
    expect(svg).not.toContain("var(");
  });

  it("is well formed, and a second reader finds the same words in it", () => {
    const stack: string[] = [];
    for (const t of tags(svg)) {
      if (t.open && !t.close) stack.push(t.name);
      else if (!t.open) expect(stack.pop()).toBe(t.name);
    }
    expect(stack).toEqual([]);
    // Nothing is left over once the tags and the words between them are taken out: no stray "<" or "&".
    const words = drawn(front).flatMap((i) => (i.kind === "text" ? [i.text] : []));
    const read = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect([...read.querySelectorAll("text")].map((t) => t.textContent)).toEqual(words);
    expect(read.querySelectorAll("path").length).toBe(drawn(front).filter((i) => i.kind === "path").length);
    expect(read.querySelector("svg")!.getAttribute("viewBox")).toBe("0 0 210 297");
  });

  it("is the same file for the same page, and holds no script, link or address", () => {
    expect(sheetSvg(compose().pages[0]!, meta)).toBe(svg);
    expect(svg).not.toMatch(/<script|<a[\s>]|href|<image|<foreignObject|<use|url\(|javascript:|\son[a-z]+=/i);
    expect(svg.match(/https?:\/\/[^"\s]+/g)).toEqual(["http://www.w3.org/2000/svg"]);
  });

  it("writes typed words as text, whatever they hold", () => {
    const typed = structuredClone(doc);
    typed.sheet.landName = `</text><script>alert(1)</script> & "Sons" <b>'s</b>`;
    const page = compose(typed).pages[0]!;
    const hostile = sheetSvg(page, { title: `a </title><script>x</script>`, description: `b & c "d"` });
    expect(hostile).not.toMatch(/<script|<b>/i);
    expect(hostile).toContain("<title>a &lt;/title&gt;&lt;script&gt;x&lt;/script&gt;</title>");
    expect(hostile).toContain("<desc>b &amp; c &quot;d&quot;</desc>");
    // The words are on the sheet as typed, read back by the second reader.
    const read = new DOMParser().parseFromString(hostile, "image/svg+xml");
    const all = [...read.querySelectorAll("text")].map((t) => t.textContent).join(" ");
    // The classic sheet writes a land's name in capitals.
    expect(all).toContain(`</TEXT><SCRIPT>ALERT(1)</SCRIPT> & "SONS" <B>'S</B>`);
    expect(read.querySelectorAll("script").length).toBe(0);
    expect(xmlText("a\u0000b\u0007c\ud800d\ufffee\tf")).toBe("a b c\ufffdd\ufffde f");
  });
});

describe("words in the file", () => {
  it("say how wide Geist draws them, so another font keeps them in place", () => {
    const out = sheetSvg(pageOf([text({ text: "N 45° 30′ 10″ E" }), text({ text: "12.345", font: "mono", anchor: "end" }), text({ text: "A" }), text({ text: "ගම්පහ" })]), meta);
    expect(out).toContain(`textLength="${svgNumber(advanceWidth("N 45° 30′ 10″ E", 3))}" lengthAdjust="spacingAndGlyphs"`);
    // Geist Mono is 0.6 em a character: six characters at 3 mm.
    expect(out).toContain(`font-family="'Geist Mono', Consolas, 'Courier New', monospace" text-anchor="end" fill="#000000" stroke="none" textLength="10.8"`);
    // One letter has nothing to space, and letters Farbaek hasn't measured (Sinhala here) state no width.
    expect(out).toMatch(/<text x="10" y="20" font-size="3" fill="#000000" stroke="none">A<\/text>/);
    expect(out).toMatch(/<text x="10" y="20" font-size="3" fill="#000000" stroke="none">ගම්පහ<\/text>/);
  });

  it("are turned, leaned and made bold as the PDF draws them", () => {
    const out = sheetSvg(pageOf([text({ rotate: -32.5, slant: 15, weight: "bold", anchor: "middle", color: "red" })]), meta);
    expect(out).toContain('text-anchor="middle" fill="#b3261e" stroke="#b3261e" stroke-width="0.135"');
    expect(out).toContain('transform="translate(10 20) rotate(-32.5) skewX(-15) translate(-10 -20)"');
    // Upright words carry no transform at all.
    expect(sheetSvg(pageOf([text({})]), meta)).not.toContain("transform=");
  });

  it("keep spaces the sheet set", () => {
    expect(sheetSvg(pageOf([text({ text: "A  B" })]), meta)).toContain('xml:space="preserve">A  B</text>');
    expect(sheetSvg(pageOf([text({ text: "A B" })]), meta)).not.toContain("xml:space");
  });

  it("travel with their fonts when the server gives them, and only the fonts the page uses", () => {
    const fonts = { sans: "AAAA", mono: "BBBB" };
    const sans = sheetSvg(pageOf([text({})]), meta, { fonts });
    expect(sans).toContain('<style>@font-face{font-family:"Geist";src:url(data:font/ttf;base64,AAAA) format("truetype")}</style>');
    expect(sans).not.toContain("BBBB");
    expect(sheetSvg(pageOf([text({ font: "mono" })]), meta, { fonts })).toContain('font-family:"Geist Mono";src:url(data:font/ttf;base64,BBBB)');
    expect(sheetSvg(pageOf([]), meta, { fonts })).not.toContain("<style>");
    expect(() => sheetSvg(pageOf([text({})]), meta, { fonts: { sans: 'x");}</style><script>' } })).toThrow("isn't base64");
  });
});

describe("lines and circles in the file", () => {
  it("carry their width, their whole dash pattern and their fill", () => {
    const out = sheetSvg(
      pageOf([
        { kind: "path", points: [[0, 0], [10, 0], [10, 5.12345]], closed: true, width: 0.25, color: "ink", fill: "paper", layer: "BOUNDARY" },
        { kind: "path", points: [[0, 0], [10, 0]], closed: false, width: 0.13, color: "muted", dash: [4, 1.2, 0.8, 1.2], layer: "SHEET" },
        { kind: "path", points: [[1, 1]], closed: false, width: 0.13, color: "ink", layer: "SHEET" },
        { kind: "circle", cx: 5, cy: 5, r: 0.6, width: 0.18, color: "ink", fill: "paper", layer: "POINTS" },
        { kind: "circle", cx: 6, cy: 5, r: 0.6, width: 0.18, color: "faint", layer: "POINTS" },
      ]),
      meta,
    );
    expect(out).toContain('<path d="M0 0L10 0L10 5.123Z" stroke="#000000" stroke-width="0.25" fill="#ffffff"/>');
    expect(out).toContain('<path d="M0 0L10 0" stroke="#4a4a4a" stroke-width="0.13" stroke-dasharray="4 1.2 0.8 1.2"/>');
    expect(out).toContain('<circle cx="5" cy="5" r="0.6" stroke="#000000" stroke-width="0.18" fill="#ffffff"/>');
    expect(out).toContain('<circle cx="6" cy="5" r="0.6" stroke="#8a8a8a" stroke-width="0.18"/>');
    // A path of one point is no line: the PDF doesn't draw it either.
    expect(out.match(/<path /g)).toHaveLength(2);
    // Joins are round and ends are square, as printed.
    expect(out).toContain('<g fill="none" stroke-linejoin="round" stroke-linecap="butt"');
  });

  it("refuse a measurement that isn't a number, never writing a broken file", () => {
    expect(() => sheetSvg(pageOf([{ kind: "circle", cx: Number.NaN, cy: 5, r: 1, width: 0.1, color: "ink", layer: "POINTS" }]), meta)).toThrow("isn't a number");
    expect(() => sheetSvg({ ...pageOf([]), widthMm: 0 }, meta)).toThrow("no size");
    expect([svgNumber(-0.0001), svgNumber(12.5), svgNumber(100), svgNumber(0.1 + 0.2), svgNumber(-7.25)]).toEqual(["0", "12.5", "100", "0.3", "-7.25"]);
  });
});

describe("a plan's pages", () => {
  it("are named as the PDF names them", () => {
    const f = { role: "front" as const };
    const o = { role: "overleaf" as const };
    expect([0, 1].map((i) => pageName([f, o], i))).toEqual(["Plan", "Schedule"]);
    expect([0, 1, 2, 3].map((i) => pageName([f, f, o, o], i))).toEqual(["Sheet 1", "Sheet 2", "Schedule 1", "Schedule 2"]);
    expect(pageName([f], 0)).toBe("Plan");
  });

  it("each make a file: the sample plan's schedule too", () => {
    expect(sheet.pages.length).toBe(2);
    const back = sheetSvg(sheet.pages[1]!, meta);
    expect(back).toContain('width="210mm" height="297mm"');
    expect(back.match(/<text /g)!.length).toBe(drawn(sheet.pages[1]!).filter((i) => i.kind === "text").length);
  });
});
