/**
 * A scan kept with a plan, as it is sent (stage 360, ADR 0367): only what the person's own read finds, by a project and a hash, as the
 * kind it was kept as, never run, never framed by another site and never left in the browser. SYNTHETIC bytes.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const kept = vi.hoisted(() => ({ client: {} as object | null, asked: [] as { projectId: string; sha: string }[], scan: null as { mime: string; content: string; fileName: string } | null }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => kept.client }));
vi.mock("@/server/survey/read-sources", () => ({
  readKeptScan: async (_client: unknown, projectId: string, sha: string) => {
    kept.asked.push({ projectId, sha });
    return kept.scan;
  },
}));

import { GET } from "./route";

const PROJECT = "11111111-1111-4111-8111-111111111111";
const SHA = "a".repeat(64);
const get = (sha = SHA) => GET(new Request(`https://farbaek.test/app/survey/${PROJECT}/read-source/${sha}`), { params: Promise.resolve({ projectId: PROJECT, sha }) });
const b64 = (bytes: number[]) => Buffer.from(new Uint8Array(bytes)).toString("base64");

describe("GET /app/survey/<project>/read-source/<hash>", () => {
  beforeEach(() => {
    kept.client = {};
    kept.asked = [];
    kept.scan = null;
  });

  it("sends a kept photo as what it was kept as, sandboxed, and leaves no copy in the browser", async () => {
    kept.scan = { mime: "image/jpeg", content: b64([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), fileName: "SYNTHETIC deed.jpg" };
    const r = await get();
    expect(r.status).toBe(200);
    expect(kept.asked).toEqual([{ projectId: PROJECT, sha: SHA }]);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'");
    expect(r.headers.get("content-disposition")).toBe("inline");
    expect(r.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(r.headers.get("referrer-policy")).toBe("no-referrer");
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    const body = new Uint8Array(await r.arrayBuffer());
    expect([...body]).toEqual([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    expect(r.headers.get("content-length")).toBe("7");
  });

  it("sends a kept PDF for the browser's own viewer, framed by Farbaek only, under a name of Farbaek's choosing", async () => {
    kept.scan = { mime: "application/pdf", content: b64([0x25, 0x50, 0x44, 0x46]), fileName: 'x".pdf\r\nSet-Cookie: a=b' };
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect(r.headers.get("content-security-policy")).toBe("frame-ancestors 'self'");
    // The file's own name never reaches a header.
    expect(r.headers.get("content-disposition")).toBe('inline; filename="scan.pdf"');
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(r.headers.get("cache-control")).toBe("private, no-store");
  });

  it("answers Not found, and nothing else, when there is no scan, no sign-in, or a kind it doesn't serve", async () => {
    const none = await get();
    expect(none.status).toBe(404);
    expect(await none.text()).toBe("Not found");

    // A kind that could run in the page is never sent, whatever the row says.
    for (const mime of ["text/html", "image/svg+xml", "application/javascript", ""]) {
      kept.scan = { mime, content: b64([60, 115, 118, 103]), fileName: "x" };
      const r = await get();
      expect(r.status).toBe(404);
      expect(await r.text()).toBe("Not found");
    }

    kept.client = null;
    kept.asked = [];
    kept.scan = { mime: "image/png", content: b64([1]), fileName: "x.png" };
    const signedOut = await get();
    expect(signedOut.status).toBe(404);
    expect(kept.asked).toEqual([]);
  });
});
