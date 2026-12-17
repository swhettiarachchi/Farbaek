/**
 * The reads of the scans kept with a plan (stage 360, ADR 0367), with the database standing in: asked only with a real project and a
 * real hash, a failure means "not kept here" and never an error, and a row that isn't what it should be is left out.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { SupabaseClient } from "@supabase/supabase-js";
import { keptScansReady, loadKeptScans, readKeptScan } from "./read-sources";

const PROJECT = "11111111-1111-4111-8111-111111111111";
const SHA = "b".repeat(64);

/** A stand-in for the query builder: it records what was asked and answers with one result, however the call is chained. */
function client(answer: { data?: unknown; error?: unknown } | Error) {
  const asked: { table: string; filters: [string, unknown][] }[] = [];
  const from = (table: string) => {
    const call = { table, filters: [] as [string, unknown][] };
    asked.push(call);
    const result = () => {
      if (answer instanceof Error) throw answer;
      return Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null });
    };
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (column: string, value: unknown) => {
        call.filters.push([column, value]);
        return chain;
      },
      order: () => chain,
      limit: () => result(),
      maybeSingle: () => result(),
    };
    return chain;
  };
  return { client: { from } as unknown as SupabaseClient, asked };
}

describe("the scans kept with a plan, as they are read", () => {
  it("lists a project's kept scans, and leaves out a row that isn't a scan's", async () => {
    const good = { sha256: SHA, file_name: "SYNTHETIC old plan.jpg", mime: "image/jpeg", size_bytes: 420000 };
    const c = client({ data: [good, { sha256: "not a hash", file_name: "x", mime: "image/png", size_bytes: 1 }, { ...good, size_bytes: "big" }] });
    const r = await loadKeptScans(c.client, PROJECT);
    expect(r).toEqual({ ready: true, scans: [{ sha256: SHA, fileName: "SYNTHETIC old plan.jpg", mime: "image/jpeg", sizeBytes: 420000 }] });
    expect(c.asked).toEqual([{ table: "survey_read_sources", filters: [["project_id", PROJECT]] }]);
  });

  it("says scans aren't kept here when the table isn't there or the read fails, and never throws", async () => {
    expect(await loadKeptScans(client({ error: { code: "42P01" } }).client, PROJECT)).toEqual({ ready: false, scans: [] });
    expect(await loadKeptScans(client(new Error("network")).client, PROJECT)).toEqual({ ready: false, scans: [] });
    expect(await loadKeptScans(client({ data: "not rows" }).client, PROJECT)).toEqual({ ready: false, scans: [] });
    expect(await keptScansReady(client({ error: { code: "42P01" } }).client)).toBe(false);
    expect(await keptScansReady(client(new Error("network")).client)).toBe(false);
    expect(await keptScansReady(client({ data: [] }).client)).toBe(true);
  });

  it("asks nothing of the database for what isn't a project or a hash", async () => {
    const c = client({ data: [] });
    expect(await loadKeptScans(c.client, "sample")).toEqual({ ready: false, scans: [] });
    expect(await readKeptScan(c.client, "sample", SHA)).toBeNull();
    for (const bad of ["", "abc", "B".repeat(64), `${"b".repeat(63)}/`, `${SHA}0`, "../../etc/passwd"]) expect(await readKeptScan(c.client, PROJECT, bad)).toBeNull();
    expect(c.asked).toEqual([]);
  });

  it("reads one scan by its project and its hash together", async () => {
    const c = client({ data: { mime: "application/pdf", content: "JVBERg==", file_name: "SYNTHETIC deed.pdf" } });
    expect(await readKeptScan(c.client, PROJECT, SHA)).toEqual({ mime: "application/pdf", content: "JVBERg==", fileName: "SYNTHETIC deed.pdf" });
    expect(c.asked).toEqual([{ table: "survey_read_sources", filters: [["project_id", PROJECT], ["sha256", SHA]] }]);
    // A row with no bytes or no kind is no scan.
    expect(await readKeptScan(client({ data: { mime: "image/png", content: null } }).client, PROJECT, SHA)).toBeNull();
    expect(await readKeptScan(client({ data: { content: "AA==" } }).client, PROJECT, SHA)).toBeNull();
    expect(await readKeptScan(client({ data: null }).client, PROJECT, SHA)).toBeNull();
    expect(await readKeptScan(client({ error: { message: "x" } }).client, PROJECT, SHA)).toBeNull();
    expect(await readKeptScan(client(new Error("network")).client, PROJECT, SHA)).toBeNull();
  });
});
