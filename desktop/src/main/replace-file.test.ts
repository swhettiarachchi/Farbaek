import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { replaceFile } from "./replace-file";

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "farbaek-replace-"));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("replacing a file whole", () => {
  it("writes many asked for at once one after another: none fails, and the last one asked for is what's left", async () => {
    // As a run finishing and the person pressing Submit both save the run at the same moment, many times over.
    const file = path.join(dir, "runs", "r1.json");
    const writes = Array.from({ length: 40 }, (_, i) => replaceFile(file, () => JSON.stringify({ write: i })));
    await expect(Promise.all(writes)).resolves.toBeDefined();
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual({ write: 39 });
    await expect(fs.access(`${file}.tmp`)).rejects.toThrow();
  });

  it("reads what to write when its turn comes, so a later write saves the newest state", async () => {
    const file = path.join(dir, "state.json");
    const state = { n: 0 };
    const first = replaceFile(file, () => JSON.stringify(state));
    state.n = 1;
    const second = replaceFile(file, () => JSON.stringify(state));
    state.n = 2;
    await Promise.all([first, second]);
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual({ n: 2 });
  });

  it("goes on after a write that failed, and keeps other files apart", async () => {
    const file = path.join(dir, "a.json");
    const failing = replaceFile(file, () => {
      throw new Error("couldn't make the data");
    });
    const after = replaceFile(file, () => "ok");
    const other = replaceFile(path.join(dir, "b.json"), () => "other");
    await expect(failing).rejects.toThrow("couldn't make the data");
    await Promise.all([after, other]);
    expect(await fs.readFile(file, "utf8")).toBe("ok");
    expect(await fs.readFile(path.join(dir, "b.json"), "utf8")).toBe("other");
  });
});
