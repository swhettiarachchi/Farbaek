import { describe, expect, it } from "vitest";
import type { SceneText } from "../sheet/scene";
import { FIT_LEAST, fitLine, inkDarkness, type Grey } from "./fit";
import { builtInFace, type BuiltInFace } from "./face";
import { cut, shoot, type Shot } from "./raster.fixture";
import { CAP } from "./look";

const PX = 6;
const text = (words: string, look: { face: BuiltInFace; wide?: number; pen?: number }, capMm: number, slant: number, x: number, y: number, rotate = 0): SceneText => ({
  kind: "text",
  x,
  y,
  text: words,
  size: capMm / CAP,
  weight: "regular",
  font: "sans",
  anchor: "start",
  rotate,
  color: "ink",
  layer: "TITLE",
  ...(slant ? { slant } : {}),
  look: { ...look, face: builtInFace(look.face) },
});
const photo = (items: SceneText[], w: number, h: number, shot: Partial<Shot> = {}) => shoot({ widthMm: w, heightMm: h, items }, { px: PX, ...shot });

describe("measuring how a printed line is lettered", () => {
  it.each<[BuiltInFace, string, number, number, number]>([
    ["simplex", "Entire land bounded as follows", 1.8, 17, 1],
    ["simplex", "Surveyed on 12.10.2026", 1.8, 0, 1.2],
    ["complex", "SAMPLE DISTRICT", 3.8, 17, 1],
    ["complex", "situated at Sample Village in Test Pattu", 2.1, 10, 0.9],
    ["triplex", "WESTERN PROVINCE", 3.5, 0, 1],
  ])("finds %s in \"%s\" with its height, lean and width", (face, words, cap, slant, wide) => {
    const g = photo([text(words, { face, wide, pen: 0.22 }, cap, slant, 4, 6)], 100, 10);
    const f = fitLine(g, words)!;
    expect(f.face).toBe(face);
    expect(f.match).toBeGreaterThan(0.84);
    expect(Math.abs(f.capPx / PX - cap)).toBeLessThan(cap * 0.08);
    expect(Math.abs(f.slant - slant)).toBeLessThan(3);
    expect(Math.abs(f.wide - wide)).toBeLessThan(0.1);
  });

  it("reads through uneven light and a line turned in the picture", () => {
    const words = "The boundaries were surveyed";
    const f = fitLine(photo([text(words, { face: "simplex", pen: 0.22 }, 1.8, 17, 5, 5, 1.5)], 80, 14, { shade: 0.35 }), words)!;
    expect([f.face, Math.round(f.turn * 2) / 2]).toEqual(["simplex", 1.5]);
    expect(Math.abs(f.capPx / PX - 1.8)).toBeLessThan(0.16);
  });

  it("measures the words it was told about, not their neighbours on the line or the line under it", () => {
    const look = { face: "simplex", pen: 0.22 } as const;
    const g = photo([text("North by Land claimed by A. Sample", look, 1.8, 17, 3, 6), text("East by Lot 4 in Plan No. 12", look, 1.8, 17, 3, 9.2)], 95, 12);
    const own = photo([text("North by", look, 1.8, 17, 3, 6)], 95, 12);
    let end = 0;
    for (let i = 0; i < own.data.length; i++) if (own.data[i]! < 150) end = Math.max(end, i % own.w);
    const f = fitLine(g, "North by", { within: [3 * PX - 2, end + 3] })!;
    expect(f.face).toBe("simplex");
    expect(Math.abs(f.capPx / PX - 1.8)).toBeLessThan(0.16);
  });

  it("measures the pen by its ink, the same in a sharp scan and a soft one", () => {
    const soft = (g: Grey): Grey => {
      let from = Float32Array.from(g.data);
      for (let n = 0; n < 2; n++) {
        const to = from.slice();
        for (let y = 1; y < g.h - 1; y++) for (let x = 1; x < g.w - 1; x++) to[y * g.w + x] = [-1, 0, 1].reduce((s, j) => s + [-1, 0, 1].reduce((t, i) => t + from[(y + j) * g.w + x + i]! * (2 - Math.abs(i)) * (2 - Math.abs(j)), 0), 0) / 16;
        from = to;
      }
      return { ...g, data: from };
    };
    // A scale bar's black, and the words beside it.
    const bar = { kind: "path" as const, points: [[4, 12], [34, 12]] as [number, number][], closed: false, width: 1, color: "ink" as const, layer: "SHEET" as const };
    const words = "Surveyed on 12.10.2026";
    for (const pen of [0.2, 0.35]) {
      const sheet = shoot({ widthMm: 52, heightMm: 16, items: [text(words, { face: "simplex", pen }, 1.8, 17, 4, 6), ...[0, 0.18, 0.36, 0.54, 0.72].map((d) => ({ ...bar, points: bar.points.map(([x, y]) => [x, y + d] as [number, number]) }))] as never }, { px: 9, shade: 0.1 });
      for (const g of [sheet, soft(sheet)]) {
        const f = fitLine(cut(g, 0, 0, g.w, 9 * 9), words)!;
        expect(Math.abs((f.penPx * f.dark) / inkDarkness([g]) / 9 - pen), `${pen}`).toBeLessThan(0.04);
      }
    }
  }, 60_000);

  it("finds how dark full ink is past a shadow and the table the plan lies on", () => {
    const strip = (v: (x: number, y: number) => number): Grey => ({ w: 640, h: 64, data: Uint8Array.from({ length: 640 * 64 }, (_, i) => v(i % 640, Math.floor(i / 640))) });
    const paper = strip((x, y) => (y > 30 && y < 36 ? 50 : 200) * (1 - x / 1280));
    expect(inkDarkness([paper])).toBeCloseTo(0.75, 1);
    expect(inkDarkness([paper, strip(() => 20)])).toBeCloseTo(0.75, 1);
    expect(inkDarkness([])).toBe(0);
  });

  it("says nothing of a blank picture, of one letter, or of words that aren't there", () => {
    const blank = photo([], 40, 8);
    expect(fitLine(blank, "Surveyed on")).toBeNull();
    expect(fitLine(photo([text("A", { face: "simplex" }, 2, 0, 4, 6)], 20, 8), "A")).toBeNull();
    const other = fitLine(photo([text("GAMPOLA 1234 XX", { face: "complex" }, 2.5, 0, 4, 6)], 60, 9), "Licensed Surveyor and Leveller of Sample Town");
    expect(other === null || other.match < FIT_LEAST).toBe(true);
  });
});
