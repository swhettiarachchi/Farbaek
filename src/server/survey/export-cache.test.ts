/**
 * The kept exports (stage 362, ADR 0370): what a file is kept under, how much is kept, and when an export is written to the project's
 * record. The data is the Sample project's: SYNTHETIC.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { sampleDocument, SAMPLE_POINTS } from "@/core/survey/fixtures";
import { EXPORT_CACHE_LIMITS, alreadyRecorded, clearExportCache, exportCacheKey, exportCacheSize, keepExport, keptExport, makeOnce, type ExportKeyParts, type KeptExport } from "./export-cache";

const parts = (): ExportKeyParts => ({
  orgId: "org-1",
  projectId: "project-1",
  projectName: "Sample land survey",
  kind: "pdf",
  page: 1,
  division: null,
  unfinished: false,
  version: 3,
  readable: true,
  createdAt: "2026-11-15T00:00:00.000Z",
  document: sampleDocument(),
  points: SAMPLE_POINTS,
  corrections: [],
  crsId: "EPSG:5235",
  crsConfirmation: "Confirmed by A. Surveyor on 2026-11-15",
  surveyor: { name: "A. Surveyor", designation: "Licensed Surveyor", registration: "LS 1", address: "1 Sample Road", contact: "0110000000" },
  approval: null,
  pointsFromOldPlan: false,
});

const file = (bytes: number, mark = "a"): KeptExport => ({ body: Buffer.alloc(bytes, mark), sha256: mark.repeat(64), name: `${mark}.pdf`, options: {} });

beforeEach(() => clearExportCache());

describe("the key a file is kept under", () => {
  it("is the same for the same request, however its parts are ordered", () => {
    const a = exportCacheKey(parts());
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(exportCacheKey(parts())).toBe(a);
    const p = parts();
    const reordered = Object.fromEntries(Object.entries(p).reverse()) as unknown as ExportKeyParts;
    expect(exportCacheKey(reordered)).toBe(a);
  });

  it("changes with everything that decides the file: whose it is, what was asked, which drawing, and what it's drawn from", () => {
    const base = exportCacheKey(parts())!;
    const changed: Record<string, (p: ExportKeyParts) => void> = {
      "another workspace": (p) => void (p.orgId = "org-2"),
      "another project": (p) => void (p.projectId = "project-2"),
      "the project renamed": (p) => void (p.projectName = "Another name"),
      "another kind of file": (p) => void (p.kind = "dxf"),
      "another page": (p) => void (p.page = 2),
      "another division": (p) => void (p.division = '{"lot":"lot-b1"}'),
      "a copy marked not finished": (p) => void (p.unfinished = true),
      "another version": (p) => void (p.version = 4),
      "a version that couldn't be read": (p) => void (p.readable = false),
      "saved at another time": (p) => void (p.createdAt = "2026-11-16T00:00:00.000Z"),
      "the paper changed": (p) => void ((p.document as ReturnType<typeof sampleDocument>).settings.paper = "A3"),
      "the sheet turned": (p) => void ((p.document as ReturnType<typeof sampleDocument>).settings.orientation = "landscape"),
      "a word on the sheet changed": (p) => void ((p.document as ReturnType<typeof sampleDocument>).sheet.planNumber = "2937"),
      "a point corrected": (p) => void (p.points = SAMPLE_POINTS.map((x, i) => (i === 0 ? { ...x, e: x.e + 0.001 } : x))),
      "a point's code changed": (p) => void (p.points = SAMPLE_POINTS.map((x, i) => (i === 0 ? { ...x, code: "NEW" } : x))),
      "a correction recorded": (p) => void (p.corrections = [{ id: "c1", pointRow: SAMPLE_POINTS[0]!.id, reason: "Mistyped in the field book" }]),
      "another coordinate system": (p) => void (p.crsId = "LOCAL"),
      "the coordinate system confirmed by someone else": (p) => void (p.crsConfirmation = "Confirmed by B. Surveyor on 2026-11-16"),
      "the coordinate system not confirmed": (p) => void (p.crsConfirmation = null),
      "the surveyor's details changed": (p) => void (p.surveyor = { ...(p.surveyor as object), address: "2 Sample Road" }),
      "no surveyor named": (p) => void (p.surveyor = null),
      "the version approved": (p) => void (p.approval = { by: "A. Surveyor", at: "2026-11-17" }),
      "points from an old plan's figures": (p) => void (p.pointsFromOldPlan = true),
    };
    const seen = new Set([base]);
    for (const [what, change] of Object.entries(changed)) {
      const p = parts();
      change(p);
      const key = exportCacheKey(p);
      expect(key, what).toMatch(/^[0-9a-f]{64}$/);
      expect(key, what).not.toBe(base);
      seen.add(key!);
    }
    // Each change gives a key of its own.
    expect(seen.size).toBe(Object.keys(changed).length + 1);
  });

  it("covers every part a request is described by", () => {
    // A part added to ExportKeyParts joins the key without being named anywhere: the whole of it is hashed.
    const p = { ...parts(), somethingNew: "x" } as ExportKeyParts;
    expect(exportCacheKey(p)).not.toBe(exportCacheKey(parts()));
  });

  it("gives no key, and so keeps nothing, for something that can't be written down exactly", () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(exportCacheKey({ ...parts(), document: loop })).toBeNull();
    expect(exportCacheKey({ ...parts(), points: [{ e: Number.NaN }] })).toBeNull();
    expect(exportCacheKey({ ...parts(), createdAt: new Date(0) as unknown as string })).toBeNull();
    // A member that isn't there is the same as one left out, as in a stored document.
    expect(exportCacheKey({ ...parts(), surveyor: { name: "A", extra: undefined } })).toBe(exportCacheKey({ ...parts(), surveyor: { name: "A" } }));
    keepExport(null, file(10));
    expect(keptExport(null)).toBeNull();
    expect(exportCacheSize()).toEqual({ files: 0, bytes: 0 });
  });
});

describe("what is kept", () => {
  it("gives back the file kept under a key, and nothing under any other", () => {
    const key = exportCacheKey(parts())!;
    const other = exportCacheKey({ ...parts(), orgId: "org-2" })!;
    const f = file(1000);
    keepExport(key, f);
    expect(keptExport(key)).toBe(f);
    expect(keptExport(other)).toBeNull();
    expect(exportCacheSize()).toEqual({ files: 1, bytes: 1000 });
  });

  it("replaces a file kept under the same key, counting its bytes once", () => {
    keepExport("k", file(1000, "a"));
    keepExport("k", file(400, "b"));
    expect(keptExport("k")!.name).toBe("b.pdf");
    expect(exportCacheSize()).toEqual({ files: 1, bytes: 400 });
  });

  it("drops the least lately used once the total is over its limit", () => {
    const each = Math.floor(EXPORT_CACHE_LIMITS.totalBytes / 4);
    for (const k of ["a", "b", "c", "d"]) keepExport(k, file(each, k));
    expect(exportCacheSize().files).toBe(4);
    // "a" is asked for again, so "b" is now the one used longest ago.
    expect(keptExport("a")).not.toBeNull();
    keepExport("e", file(each, "e"));
    expect(keptExport("b")).toBeNull();
    for (const k of ["a", "c", "d", "e"]) expect(keptExport(k), k).not.toBeNull();
    expect(exportCacheSize().bytes).toBeLessThanOrEqual(EXPORT_CACHE_LIMITS.totalBytes);
  });

  it("never keeps more files than its limit, however small they are", () => {
    for (let i = 0; i < EXPORT_CACHE_LIMITS.files + 10; i++) keepExport(`k${i}`, file(10));
    expect(exportCacheSize().files).toBe(EXPORT_CACHE_LIMITS.files);
    expect(keptExport("k0")).toBeNull();
    expect(keptExport(`k${EXPORT_CACHE_LIMITS.files + 9}`)).not.toBeNull();
  });

  it("doesn't keep a file over the single-file limit", () => {
    keepExport("big", file(EXPORT_CACHE_LIMITS.fileBytes + 1));
    expect(keptExport("big")).toBeNull();
    expect(exportCacheSize()).toEqual({ files: 0, bytes: 0 });
  });

  it("is one store for every copy of the module the server holds", async () => {
    keepExport("shared", file(123));
    vi.resetModules();
    const again = await import("./export-cache");
    expect(again.keptExport).not.toBe(keptExport);
    expect(again.keptExport("shared")?.body.length).toBe(123);
    expect(again.exportCacheSize()).toEqual({ files: 1, bytes: 123 });
  });
});

describe("one making for many asks", () => {
  it("runs once for a key while it's being made, and again afterwards", async () => {
    let runs = 0;
    let finish: (v: string) => void = () => {};
    const make = () => {
      runs++;
      return new Promise<string>((resolve) => (finish = resolve));
    };
    const first = makeOnce("k", make);
    const second = makeOnce("k", make);
    expect(runs).toBe(1);
    finish("done");
    expect(await first).toBe("done");
    expect(await second).toBe("done");
    const third = makeOnce("k", make);
    expect(runs).toBe(2);
    finish("again");
    expect(await third).toBe("again");
  });

  it("keeps different keys, and asks without a key, apart", async () => {
    let runs = 0;
    const make = async () => ++runs;
    expect(await Promise.all([makeOnce("a", make), makeOnce("b", make), makeOnce(null, make), makeOnce(null, make)])).toEqual([1, 2, 3, 4]);
  });

  it("gives a failure to everyone waiting and remembers nothing of it", async () => {
    let runs = 0;
    const fail = async () => {
      runs++;
      throw new Error("no");
    };
    const both = await Promise.allSettled([makeOnce("k", fail), makeOnce("k", fail)]);
    expect(both.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(runs).toBe(1);
    expect(await makeOnce("k", async () => "fine")).toBe("fine");
  });
});

describe("when an export is written to the project's record", () => {
  const row = { kind: "pdf", drawing_version: 3, sha256: "a".repeat(64), created_at: "2026-12-01T10:00:00.000000+00:00" };

  it("is the first time this very file is made: the same version, kind and SHA-256 isn't written again", () => {
    const same = { version: 3, kind: "pdf", sha256: "a".repeat(64), approvedAt: null };
    expect(alreadyRecorded([row], same)).toBe(true);
    expect(alreadyRecorded([], same)).toBe(false);
    expect(alreadyRecorded([row], { ...same, version: 4 })).toBe(false);
    expect(alreadyRecorded([row], { ...same, kind: "dxf" })).toBe(false);
    expect(alreadyRecorded([row], { ...same, sha256: "b".repeat(64) })).toBe(false);
  });

  it("writes an approved file again when its only record is from before the approval", () => {
    // "Approved and exported" is read from the records written since the approval.
    const file = { version: 3, kind: "pdf", sha256: "a".repeat(64) };
    expect(alreadyRecorded([row], { ...file, approvedAt: "2026-12-02T09:00:00.000000+00:00" })).toBe(false);
    expect(alreadyRecorded([row], { ...file, approvedAt: "2026-11-30T09:00:00.000000+00:00" })).toBe(true);
    expect(alreadyRecorded([row, { ...row, created_at: "2026-12-03T09:00:00.000000+00:00" }], { ...file, approvedAt: "2026-12-02T09:00:00.000000+00:00" })).toBe(true);
  });
});
