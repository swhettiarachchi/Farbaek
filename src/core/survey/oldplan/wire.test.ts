/** What the server sends while an old plan is read (stage 366): whole lines only, and a read that doesn't fit its form is never half taken. */
import { describe, expect, it } from "vitest";
import { rawRead, wholeRead } from "./fixture";
import { readEventLine, readEventOf, takeLines } from "./wire";

describe("the lines of a read", () => {
  it("carries a whole read there and back unchanged", () => {
    const raw = wholeRead();
    expect(readEventOf(readEventLine({ type: "done", raw, scansKept: true }).trim())).toEqual({ type: "done", raw, scansKept: true });
    expect(readEventOf(readEventLine({ type: "done", raw: rawRead() }).trim())).not.toHaveProperty("scansKept");
  });

  it("waits for the rest of a line that came in two", () => {
    const line = readEventLine({ type: "part", part: "writing", came: true });
    const first = takeLines(line.slice(0, 12));
    expect(first).toEqual({ lines: [], rest: line.slice(0, 12) });
    const both = takeLines(first.rest + line.slice(12) + readEventLine({ type: "alive" }));
    expect(both.lines.map(readEventOf)).toEqual([{ type: "part", part: "writing", came: true }, { type: "alive" }]);
    expect(both.rest).toBe("");
  });

  it("says a read in a form it doesn't know failed, and takes nothing from it", () => {
    for (const raw of [undefined, null, {}, { ...wholeRead(), details: "everything" }, { ...wholeRead(), sources: "one" }]) {
      const e = readEventOf(JSON.stringify({ type: "done", raw }));
      expect(e?.type).toBe("failed");
      expect(JSON.stringify(e)).not.toContain("raw");
    }
  });

  it("passes over what it doesn't know", () => {
    for (const line of ["", "{", "null", "[]", '"done"', '{"type":"new"}', '{"type":"part","part":"else","came":true}']) expect(readEventOf(line)).toBeNull();
    expect(readEventOf('{"type":"reading","parts":["details","else"]}')).toEqual({ type: "reading", parts: ["details"] });
    expect(readEventOf('{"type":"failed"}')).toMatchObject({ type: "failed", message: expect.stringContaining("couldn't be read") });
  });
});
