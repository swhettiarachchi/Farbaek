/** Where on a scan a detail was read, in words and as a box (stage 360, ADR 0367). SYNTHETIC names. */
import { describe, expect, it } from "vitest";
import { emptyDocument, type ReadSource, type SurveyDocument } from "../document";
import { PAGE_PARTS } from "./figures";
import { PART_WORDS, partBox, sourcesSentence, unusedScans, whereDetail, whereOf } from "./where";

const PHOTO: ReadSource = { name: "old plan.jpg", sha256: "a".repeat(64), kind: "image/jpeg", pages: 1 };
const PDF: ReadSource = { name: "deed.pdf", sha256: "b".repeat(64), kind: "application/pdf", pages: 3 };

describe("the kept scans no source on the plan names", () => {
  it("are the ones of a read that was never put on the plan, each once", () => {
    const [a, b, c] = ["a".repeat(64), "b".repeat(64), "c".repeat(64)];
    expect(unusedScans([a, b, c], [PHOTO, PDF])).toEqual([c]);
    expect(unusedScans([a, b], [PHOTO, PDF])).toEqual([]);
    // A plan with no record of a read names none, so every kept scan is left over.
    expect(unusedScans([a, c, a], [])).toEqual([a, c]);
    expect(unusedScans([], [PHOTO])).toEqual([]);
  });

  it("never asks for more than a plan's record holds at once", () => {
    const many = Array.from({ length: 40 }, (_, i) => i.toString(16).padStart(64, "0"));
    expect(unusedScans(many, [])).toHaveLength(24);
  });
});

describe("where on a scan a detail was read", () => {
  it("has words for every part, and a box for every part but the whole page", () => {
    for (const part of PAGE_PARTS) {
      expect(PART_WORDS[part]).toBeTruthy();
      const box = partBox(part);
      if (part === "whole") expect(box).toBeNull();
      else {
        expect(box!.x + box!.w).toBeLessThanOrEqual(100.0001);
        expect(box!.y + box!.h).toBeLessThanOrEqual(100.0001);
      }
    }
    expect(partBox("top_left")).toEqual({ x: 0, y: 0, w: 100 / 3, h: 100 / 3 });
    expect(partBox("middle")).toMatchObject({ x: 100 / 3, y: 100 / 3 });
    expect(partBox("bottom_right")).toMatchObject({ x: 200 / 3, y: 200 / 3 });
    expect(partBox("right")).toMatchObject({ x: 200 / 3, y: 100 / 3 });
    expect(partBox("bottom")).toMatchObject({ x: 100 / 3, y: 200 / 3 });
    // The nine boxes are nine different places.
    expect(new Set(PAGE_PARTS.filter((p) => p !== "whole").map((p) => JSON.stringify(partBox(p)))).size).toBe(9);
  });

  it("names the scan, the page only where there is more than one, and the part", () => {
    expect(whereOf([PHOTO, PDF], { file: 1, page: 1, part: "top_right" }).said).toBe("old plan.jpg, top right");
    expect(whereOf([PHOTO, PDF], { file: 2, page: 2, part: "bottom" }).said).toBe("deed.pdf, page 2, bottom middle");
    expect(whereOf([PHOTO, PDF], { file: 2, page: 1, part: "whole" }).said).toBe("deed.pdf, page 1");
    expect(whereOf([PHOTO], { file: 1, page: 1, part: "whole" }).said).toBe("old plan.jpg");
    // A place in a scan the plan's list doesn't hold is said as that, never as another scan.
    const lost = whereOf([PHOTO], { file: 4, page: 1, part: "left" });
    expect(lost.source).toBeNull();
    // Said in the middle of a sentence ("From a scan no longer listed.").
    expect(lost.said).toBe("a scan no longer listed, middle left");
  });

  it("reads a detail's place from the plan's own record, and nothing where none was kept", () => {
    const doc: SurveyDocument = { ...emptyDocument(), detailsRead: { at: "2026-12-17T08:00:00.000Z", toPlace: [], legend: [], sources: [PHOTO], trace: { "sheet.landName": { file: 1, page: 1, part: "top", clear: "clear", words: "SAMPLE WATTA" } } } };
    expect(whereDetail(doc, "sheet.landName")).toMatchObject({ said: "old plan.jpg, top middle", words: "SAMPLE WATTA", source: PHOTO });
    expect(whereDetail(doc, "sheet.village")).toBeNull();
    expect(whereDetail(emptyDocument(), "sheet.landName")).toBeNull();
  });

  it("says what a read was made from", () => {
    expect(sourcesSentence([])).toBe("");
    expect(sourcesSentence([PHOTO])).toBe("Read from old plan.jpg.");
    expect(sourcesSentence([PHOTO, PDF])).toBe("Read from old plan.jpg and deed.pdf (3 pages).");
    expect(sourcesSentence([PHOTO, PDF, PHOTO, PHOTO, PHOTO])).toBe("Read from old plan.jpg, deed.pdf (3 pages), old plan.jpg and 2 more.");
  });
});
