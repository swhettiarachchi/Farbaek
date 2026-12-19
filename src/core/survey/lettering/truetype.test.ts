import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SceneText } from "../sheet/scene";
import { advanceWidth } from "../sheet/scene";
import { letteredDocument } from "./fixture";
import { giveFace } from "./edit";
import { faceAdvance, letterShape, parsePath } from "./face";
import { CAP } from "./look";
import { FACE_MAX_CHARS, letteringSchema } from "./style";
import { readFont } from "./truetype";

const geist = new Uint8Array(readFileSync("android/app/src/main/assets/fonts/geist.ttf"));
const read = () => {
  const r = readFont(geist, "geist.ttf");
  if (!r.ok) throw new Error(r.message);
  return r;
};
/** Where a table of the file begins, and its length. */
const table = (bytes: Uint8Array, tag: string) => {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < v.getUint16(4); i++) {
    const row = 12 + i * 16;
    if (String.fromCharCode(...bytes.slice(row, row + 4)) === tag) return { row, at: v.getUint32(row + 8), length: v.getUint32(row + 12) };
  }
  throw new Error(tag);
};
const changed = (make: (v: DataView, copy: Uint8Array) => void) => {
  const copy = geist.slice();
  make(new DataView(copy.buffer), copy);
  return readFont(copy, "changed.ttf");
};
const box = (d: string) => {
  const n = parsePath(d).flatMap((c) => (c[0] === "Z" ? [] : [(c as readonly (string | number)[]).slice(1) as number[]]));
  const [xs, ys] = [n.flatMap((a) => a.filter((_, i) => i % 2 === 0)), n.flatMap((a) => a.filter((_, i) => i % 2 === 1))];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

describe("a font of the surveyor's own", () => {
  it("is read as outlines a plan can keep", () => {
    const { face, missing } = read();
    expect(face.name).toContain("Geist");
    expect(face.id).toMatch(/^own:[a-z0-9]{14}$/);
    expect(JSON.stringify(face.glyphs).length).toBeLessThanOrEqual(FACE_MAX_CHARS);
    expect(missing).toEqual([]);
    expect(letteringSchema.safeParse({ base: { face: face.id }, faces: [face] }).success).toBe(true);
    // A capital stands on the line and reaches the height it's said to; a p goes below the line.
    const [, top, , bottom] = box(face.glyphs["H"]![1]);
    expect([top, bottom]).toEqual([-face.cap, 0]);
    expect(box(face.glyphs["p"]![1])[3]).toBeGreaterThan(face.cap * 0.15);
    expect(face.glyphs[" "]![1]).toBe("");
  });

  it("is as wide as the same font measured the sheet's own way", () => {
    const { face } = read();
    const words = "Land claimed by the owner 25.60 m";
    // The sheet's measure allows for pairs set closer together, so the two agree to about a hundredth.
    const wide = faceAdvance({ ...face, name: "g" }, words, 10, {});
    expect(Math.abs(wide / advanceWidth(words, 10, "sans") - 1)).toBeLessThan(0.02);
  });

  it("draws a letter where the pen is, filled, as tall as any face of that size", () => {
    const { face } = read();
    const t: SceneText = { kind: "text", x: 20, y: 30, text: "H", size: 10, rotate: 0, weight: "regular", anchor: "start", font: "sans", color: "ink", layer: "TEXT", look: { face } };
    const shape = letterShape(t)!;
    expect(shape.pen).toBeNull();
    const ys = shape.commands.flatMap((c) => (c[0] === "Z" ? [] : [c[2]]));
    expect(Math.max(...ys)).toBeCloseTo(30, 5);
    expect(Math.min(...ys)).toBeCloseTo(30 - 10 * CAP, 5);
  });

  it("is the same font when it's brought again, and another when its letters differ", () => {
    expect(read().face.id).toBe(read().face.id);
    const narrower = changed((v) => {
      for (let g = 1; g < 200; g++) v.setUint16(table(geist, "hmtx").at + 4 * g, 321);
    });
    expect(narrower.ok && narrower.face.id).not.toBe(read().face.id);
  });

  it("keeps a font with too much detail as straight edges close to its own, and refuses one it can't", () => {
    const fine = read().face;
    const rough = readFont(geist, "geist.ttf", 26_000);
    if (!rough.ok) throw new Error(rough.message);
    expect(JSON.stringify(rough.face.glyphs).length).toBeLessThanOrEqual(26_000);
    const k = fine.cap / rough.face.cap;
    for (const ch of "ABgk@8&") {
      const [a, b] = [box(fine.glyphs[ch]![1]), box(rough.face.glyphs[ch]![1])];
      a.forEach((v, i) => expect(Math.abs(v - b[i]! * k)).toBeLessThanOrEqual(fine.cap * 0.03));
    }
    const none = readFont(geist, "geist.ttf", 2000);
    expect(!none.ok && none.message).toContain("too much detail");
  });

  it("isn't taken when its own settings say it may not be kept in a document that is edited", () => {
    for (const bits of [0x0002, 0x0004, 0x0100, 0x0200]) {
      const r = changed((v) => v.setUint16(table(geist, "OS/2").at + 8, bits));
      expect(!r.ok && r.message).toContain("may not be kept inside a document");
    }
    for (const bits of [0, 0x0008]) expect(changed((v) => v.setUint16(table(geist, "OS/2").at + 8, bits)).ok).toBe(true);
  });

  it("says what's wrong with a file that isn't one it can read", () => {
    const of = (s: string) => new Uint8Array([...new TextEncoder().encode(s), ...new Uint8Array(40)]);
    const said = (b: Uint8Array) => ((r) => (r.ok ? "read" : r.message))(readFont(b));
    expect(said(of("OTTO"))).toContain(".otf");
    expect(said(of("wOF2"))).toContain(".woff");
    expect(said(of("AutoCAD-86 shapes 1.0"))).toContain(".shx");
    expect(said(new Uint8Array(3))).toContain("isn't a font");
    expect(said(new Uint8Array([0, 1, 0, 0, ...new Uint8Array(40)]))).toContain("missing");
  });

  it("refuses a damaged file instead of failing, looping or drawing rubbish", () => {
    // The file cut short at many places, and filled with noise in each of its tables: every one is read or refused in words.
    for (let cut = 100; cut < geist.length; cut += Math.ceil(geist.length / 60)) expect(typeof readFont(geist.slice(0, cut)).ok).toBe("boolean");
    let seed = 7;
    const noise = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16;
    for (const tag of ["head", "maxp", "hhea", "hmtx", "loca", "glyf", "cmap", "name", "OS/2"]) {
      for (let round = 0; round < 12; round++) {
        const t = table(geist, tag);
        const started = performance.now();
        const r = changed((v) => {
          for (let i = 0; i < 12; i++) v.setUint8(t.at + (noise() * 31 + noise()) % Math.min(t.length, 4000), noise() & 255);
        });
        expect(performance.now() - started).toBeLessThan(3000);
        if (r.ok) expect(letteringSchema.safeParse({ base: { face: r.face.id }, faces: [r.face] }).success).toBe(true);
        else expect(r.message.length).toBeGreaterThan(10);
      }
    }
  });

  it("is kept with the plan while its words use it, and at most two are", () => {
    const { face } = read();
    const doc = letteredDocument();
    const one = giveFace(doc, [{ kind: "role", role: "title" }], face);
    expect(one.document.lettering).toMatchObject({ roles: { title: { face: face.id } }, faces: [{ id: face.id }] });
    // Using another lettering there lets it go.
    const gone = giveFace(one.document, [{ kind: "role", role: "title" }], { ...face, id: "own:aaaaaaaa" });
    expect(gone.document.lettering?.faces?.map((f) => f.id)).toEqual(["own:aaaaaaaa"]);
    const two = giveFace(one.document, [{ kind: "role", role: "extent" }], { ...face, id: "own:aaaaaaaa" }).document;
    const three = giveFace(two, [{ kind: "role", role: "dates" }], { ...face, id: "own:bbbbbbbb" });
    expect(three).toMatchObject({ changed: false, document: two });
    expect(three.left.join(" ")).toContain("at most 2 fonts");
  });
});
