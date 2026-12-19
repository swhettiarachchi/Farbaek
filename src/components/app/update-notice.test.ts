import { describe, expect, it } from "vitest";
import { publicBuildId } from "@/server/deployment";
import { newBuild } from "./update-notice";

const mine = publicBuildId("a".repeat(40))!;
const next = publicBuildId("b".repeat(40))!;

describe("telling an open page that Farbaek was updated", () => {
  it("says so when the server runs another build", () => {
    expect(newBuild(mine, { ok: true, build: next }, null)).toBe(next);
  });
  it("says nothing on the same build, or one the person put away", () => {
    expect(newBuild(mine, { ok: true, build: mine }, null)).toBeNull();
    expect(newBuild(mine, { ok: true, build: next }, next)).toBeNull();
  });
  it("says nothing when either side doesn't know its build, or the answer isn't one", () => {
    expect(newBuild(null, { ok: true, build: next }, null)).toBeNull();
    for (const answer of [{ ok: true, build: null }, { ok: true }, null, "down", { build: "<b>hello</b>" }, { build: 12 }]) expect(newBuild(mine, answer, null)).toBeNull();
  });
});
