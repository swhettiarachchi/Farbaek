/** Several pieces picked with Shift held (stage 371): the one already selected is the first of them. */
import { describe, expect, it } from "vitest";
import { pickedWith } from "./entities";

describe("picking several pieces", () => {
  it("counts what was selected before as the first, as every other program does", () => {
    expect(pickedWith([], "adj:a", "adj:b")).toEqual(["adj:a", "adj:b"]);
    expect(pickedWith([], "title", "adj:b")).toEqual(["title", "adj:b"]);
    expect(pickedWith([], "pt:1", "pt:2")).toEqual(["pt:1", "pt:2"]);
  });
  it("adds in the order they're tapped, and takes one out when it's tapped again", () => {
    expect(pickedWith(["adj:a", "adj:b"], "adj:b", "adj:c")).toEqual(["adj:a", "adj:b", "adj:c"]);
    expect(pickedWith(["adj:a", "adj:b"], "adj:b", "adj:a")).toEqual(["adj:b"]);
  });
  it("never puts a lot or a label among points picked for a lot: they're picked in order, for the engine", () => {
    expect(pickedWith([], "lot:1", "pt:2")).toEqual(["pt:2"]);
    expect(pickedWith([], "adj:a", "pt:2")).toEqual(["pt:2"]);
    expect(pickedWith([], "pt:1", "adj:a")).toEqual(["adj:a"]);
  });
  it("starts with the piece alone when nothing was selected, or it's the same piece", () => {
    expect(pickedWith([], null, "adj:b")).toEqual(["adj:b"]);
    expect(pickedWith([], "adj:b", "adj:b")).toEqual(["adj:b"]);
  });
});
