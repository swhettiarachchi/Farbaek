/**
 * The export route's SVG (stage 359, ADR 0362), end to end on the Sample project: SYNTHETIC data, which the route reads without a
 * database and never records. The file is checked as bytes: what it is, how it is sent, and that it is the plan the PDF prints.
 */
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ loadAppContext: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/workspace/context", () => ({ loadAppContext: mocks.loadAppContext }));

import { buildPlan } from "@/core/survey/view";
import { planInputFor } from "@/server/survey/present";
import { sampleProject } from "@/server/survey/sample";
import { GET } from "./route";

const get = (kind: string, query = "") => GET(new Request(`https://farbaek.test/app/survey/sample/export/${kind}${query}`), { params: Promise.resolve({ projectId: "sample", kind }) });

describe("GET /app/survey/<project>/export/svg", () => {
  beforeEach(() => {
    mocks.loadAppContext.mockReset();
    mocks.loadAppContext.mockResolvedValue({ mode: "demo", user: { id: "u1", email: "ada@example.com" }, current: { id: "o1" } });
  });

  it("sends the plan's first page as a download that may load and run nothing", async () => {
    const r = await get("svg");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="[A-Za-z0-9-]+-plan\.svg"$/);
    expect(r.headers.get("content-security-policy")).toBe("default-src 'none'; style-src 'unsafe-inline'; font-src data:; sandbox; frame-ancestors 'none'");
    // Nothing but the plan's own PDF, shown in place, is ever framed (stage 362).
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    const body = Buffer.from(await r.arrayBuffer());
    expect(r.headers.get("x-farbaek-sha256")).toBe(createHash("sha256").update(body).digest("hex"));
    expect(Number(r.headers.get("content-length"))).toBe(body.length);
    const svg = body.toString("utf8");
    expect(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    // It says what it is, as the PDF and the DXF do: a draft that certifies nothing.
    expect(svg).toMatch(/<desc>DRAFT, version \d+\. Not certified: [^<]+ Coordinate system: [^<]+<\/desc>/);
    // The sheet's own font travels in the file, so a browser draws the words as the PDF prints them.
    expect(svg).toContain('@font-face{font-family:"Geist";src:url(data:font/ttf;base64,');
  }, 30_000);

  it("is the same page the PDF prints: every word of the sheet, at the sheet's size", async () => {
    const data = sampleProject();
    const view = buildPlan(await planInputFor(data));
    const page = view.sheet.pages[0]!;
    const svg = await (await get("svg", "?page=1")).text();
    expect(svg).toContain(`width="${page.widthMm}mm" height="${page.heightMm}mm"`);
    const words = page.items.filter((i) => i.kind === "text" && i.text !== "").length;
    expect(svg.match(/<text /g)).toHaveLength(words);
    expect(words).toBeGreaterThan(20);
  }, 30_000);

  it("sends each page of the sheet by its number, and is the same file each time", async () => {
    const data = sampleProject();
    const pages = buildPlan(await planInputFor(data)).sheet.pages.length;
    expect(pages).toBeGreaterThan(1);
    const last = await get("svg", `?page=${pages}`);
    expect(last.status).toBe(200);
    expect(last.headers.get("content-disposition")).toMatch(/-schedule(?:-\d+)?\.svg"$/);
    expect(last.headers.get("x-farbaek-sha256")).toBe((await get("svg", `?page=${pages}`)).headers.get("x-farbaek-sha256"));
    expect(last.headers.get("x-farbaek-sha256")).not.toBe((await get("svg")).headers.get("x-farbaek-sha256"));
  }, 30_000);

  it("refuses a page the sheet doesn't have, with what it does have", async () => {
    const none = await get("svg", "?page=99");
    expect(none.status).toBe(404);
    expect(await none.text()).toMatch(/^This plan's sheet has \d+ pages\.$/);
    for (const bad of ["0", "-1", "1.5", "x", ""]) expect((await get("svg", `?page=${bad}`)).status).toBe(400);
  }, 30_000);

  it("is never shown in a page of the app, even when asked to be", async () => {
    expect((await get("svg", "?inline=1")).headers.get("content-disposition")).toMatch(/^attachment;/);
  }, 30_000);

  it("answers no one who isn't signed in to a workspace", async () => {
    mocks.loadAppContext.mockResolvedValue(null);
    expect((await get("svg")).status).toBe(404);
  });
});
