/**
 * Who may frame what (stage 362, ADR 0370). One answer in the whole app may be framed, and only by the app itself: a survey plan's
 * PDF, asked on Farbaek's own host to be shown in place, so Print can open the print window from a hidden frame. Its route says so
 * itself, which it can only do where nothing upstream has already set the header: Next.js keeps a header from this file's rules, or
 * from the proxy, over a route's own. So for that one request the rules send no Content-Security-Policy and "same origin" as the
 * floor, and the proxy sends no policy. Every other request keeps "nobody may frame this".
 *
 * The rules are matched here by Next.js's own matcher, as the server matches them, then laid over each other in order: a later rule
 * replaces an earlier one's header.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { modifyRouteRegex } from "next/dist/lib/redirect-status";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { matchHas } from "next/dist/shared/lib/router/utils/prepare-destination";
import { mistypedPlanPdf, saysOwnFramePolicy } from "@/server/http/app-headers";

type Condition = { type: "host" | "query" | "header" | "cookie"; key?: string; value?: string };
type Rule = { source: string; has?: Condition[]; missing?: Condition[]; headers: { key: string; value: string }[] };

async function rules(siteUrl: string | undefined): Promise<Rule[]> {
  vi.resetModules();
  if (siteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
  else process.env.NEXT_PUBLIC_SITE_URL = siteUrl;
  const config = (await import("../../next.config")).default;
  return (await config.headers!()) as Rule[];
}

/** The headers the rules give one request, as the server lays them over each other. */
function headersFor(all: Rule[], address: string): Record<string, string> {
  const url = new URL(address);
  const query: Record<string, string | string[]> = {};
  for (const key of new Set(url.searchParams.keys())) {
    const values = url.searchParams.getAll(key);
    query[key] = values.length === 1 ? values[0]! : values;
  }
  const out: Record<string, string> = {};
  for (const rule of all) {
    const match = getPathMatch(rule.source, { strict: true, removeUnnamedParams: true, regexModifier: (regex: string) => modifyRouteRegex(regex), sensitive: false });
    if (!match(url.pathname)) continue;
    if ((rule.has || rule.missing) && !matchHas({ headers: { host: url.host } } as never, query as never, rule.has as never, rule.missing as never)) continue;
    for (const h of rule.headers) out[h.key] = h.value;
  }
  return out;
}

const original = process.env.NEXT_PUBLIC_SITE_URL;
afterEach(() => {
  if (original === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
  else process.env.NEXT_PUBLIC_SITE_URL = original;
});

const APP = "https://www.farbaek.com";
const SHOWN = `${APP}/app/survey/8f1c/export/pdf?version=3&inline=1`;

describe("the headers every answer starts with (next.config.ts)", () => {
  it("leaves the frame policy of a plan's PDF shown in place to its route, with same origin as the floor", async () => {
    const all = await rules(APP);
    for (const address of [SHOWN, `${APP}/app/survey/sample/export/pdf?inline=1`, `${APP}/app/survey/8f1c/export/pdf?inline=1&version=3`]) {
      const h = headersFor(all, address);
      expect(h["X-Frame-Options"], address).toBe("SAMEORIGIN");
      // No policy from here: the route's own "frame-ancestors 'self'" (or 'none', on a refusal) is the one sent.
      expect(h["Content-Security-Policy"], address).toBeUndefined();
      // Everything else it had, it keeps.
      expect(h["X-Content-Type-Options"]).toBe("nosniff");
      expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
      expect(h["Strict-Transport-Security"]).toBe("max-age=63072000; includeSubDomains");
      expect(h["Permissions-Policy"]).toBe("camera=(), microphone=(self), geolocation=(), payment=(self)");
    }
  });

  it("keeps nobody-may-frame on the same address asked any other way", async () => {
    const all = await rules(APP);
    const others = [
      `${APP}/app/survey/8f1c/export/pdf`,
      `${APP}/app/survey/8f1c/export/pdf?version=3`,
      `${APP}/app/survey/8f1c/export/pdf?inline=0`,
      `${APP}/app/survey/8f1c/export/pdf?inline=true`,
      `${APP}/app/survey/8f1c/export/pdf?inline=11`,
      // Asked twice, the server reads the last one.
      `${APP}/app/survey/8f1c/export/pdf?inline=1&inline=0`,
    ];
    for (const address of others) {
      const h = headersFor(all, address);
      expect(h["X-Frame-Options"], address).toBe("DENY");
      expect(h["Content-Security-Policy"], address).toContain("frame-ancestors 'none'");
    }
  });

  it("keeps it on every other file, step and page of the app", async () => {
    const all = await rules(APP);
    const others = [
      `${APP}/app/survey/8f1c/export/svg?inline=1`,
      `${APP}/app/survey/8f1c/export/dxf?inline=1`,
      `${APP}/app/survey/8f1c/export/report?inline=1`,
      `${APP}/app/survey/8f1c/export/blockout?inline=1`,
      `${APP}/app/survey/8f1c/export/pdf/more?inline=1`,
      `${APP}/app/survey/8f1c/more/export/pdf?inline=1`,
      `${APP}/app/survey/8f1c/read-source/abc?inline=1`,
      `${APP}/app/survey/8f1c?step=export&inline=1`,
      `${APP}/app/survey?inline=1`,
      `${APP}/app/chat?inline=1`,
      `${APP}/app?inline=1`,
      `${APP}/?inline=1`,
      `${APP}/pricing?inline=1`,
      `${APP}/x/app/survey/8f1c/export/pdf?inline=1`,
    ];
    for (const address of others) {
      const h = headersFor(all, address);
      expect(h["X-Frame-Options"], address).toBe("DENY");
      expect(h["Content-Security-Policy"], address).toContain("frame-ancestors 'none'");
    }
  });

  it("makes the exception on Farbaek's own host only", async () => {
    const all = await rules(APP);
    // A person's published site or their own domain, with a page at the same path.
    for (const host of ["https://farbaek.com", "https://shop.example.com", "https://myplan.farbaek.site", "https://www.farbaek.com.evil.example"]) {
      const h = headersFor(all, `${host}/app/survey/8f1c/export/pdf?version=3&inline=1`);
      expect(h["X-Frame-Options"], host).toBe("DENY");
      expect(h["Content-Security-Policy"], host).toContain("frame-ancestors 'none'");
    }
  });

  it("makes no exception at all without the site's address at build time", async () => {
    const all = await rules(undefined);
    for (const host of [APP, "http://localhost:3000"]) {
      const h = headersFor(all, `${host}/app/survey/8f1c/export/pdf?version=3&inline=1`);
      expect(h["X-Frame-Options"], host).toBe("DENY");
      expect(h["Content-Security-Policy"], host).toContain("frame-ancestors 'none'");
    }
  });

  it("never leaves an address of the app without a frame header", async () => {
    for (const site of [APP, undefined]) {
      const all = await rules(site);
      // Paths are matched without regard to case, so the exception reaches a mistyped address too: held to the same origin, never open.
      for (const path of ["/app/survey/8f1c/export/pdf?inline=1", "/APP/Survey/8f1c/Export/PDF?inline=1", "/app/survey/8f1c/export/pdf/?inline=1", "/app/survey/a%2Fb/export/pdf?inline=1"]) {
        const h = headersFor(all, `${APP}${path}`);
        expect(["DENY", "SAMEORIGIN"], `${site} ${path}`).toContain(h["X-Frame-Options"]);
      }
    }
  });

  it("works on a local address in development", async () => {
    const all = await rules("http://localhost:3000");
    expect(headersFor(all, "http://localhost:3000/app/survey/sample/export/pdf?version=1&inline=1")["X-Frame-Options"]).toBe("SAMEORIGIN");
    expect(headersFor(all, "http://localhost:3000/app/survey/sample/export/pdf?version=1")["X-Frame-Options"]).toBe("DENY");
  });
});

describe("the proxy's policy (src/proxy.ts)", () => {
  const says = (address: string) => {
    const url = new URL(address, APP);
    return saysOwnFramePolicy(url.pathname, url.searchParams);
  };

  it("steps aside for a plan's PDF asked once and plainly to be shown in place, and for nothing else", () => {
    expect(says("/app/survey/8f1c/export/pdf?version=3&inline=1")).toBe(true);
    expect(says("/app/survey/sample/export/pdf?inline=1")).toBe(true);
    for (const other of [
      "/app/survey/8f1c/export/pdf",
      "/app/survey/8f1c/export/pdf?version=3",
      "/app/survey/8f1c/export/pdf?inline=0",
      "/app/survey/8f1c/export/pdf?inline=1&inline=1",
      "/app/survey/8f1c/export/pdf?inline=1&inline=0",
      "/app/survey/8f1c/export/pdf?inline=0&inline=1",
      "/app/survey/8f1c/export/pdf/?inline=1",
      "/app/survey/8f1c/export/svg?inline=1",
      "/app/survey/8f1c/export/report?inline=1",
      "/app/survey/8f1c/export/blockout?inline=1",
      "/app/survey/8f1c/x/export/pdf?inline=1",
      "/app/survey//export/pdf?inline=1",
      "/APP/survey/8f1c/export/pdf?inline=1",
      "/app/survey/8f1c?step=plan&inline=1",
      "/app/chat?inline=1",
      "/sign-in?inline=1",
    ]) {
      expect(says(other), other).toBe(false);
    }
  });

  it("is the only place the proxy leaves the app's policy off", async () => {
    const { readFileSync } = await import("node:fs");
    const proxy = readFileSync("src/proxy.ts", "utf8");
    // One use, in the one line that decides whether a policy is made.
    expect(proxy.match(/saysOwnFramePolicy\(/g)).toHaveLength(1);
    expect(proxy).toMatch(/signingIn \|\| \(APP_CSP_PATH\.test\(request\.nextUrl\.pathname\) && !saysOwnFramePolicy\(request\.nextUrl\.pathname, request\.nextUrl\.searchParams\)\)/);
  });
});

describe("the same address in other capitals", () => {
  it("is matched by the header rules, which don't look at capitals, so the exception would reach a page that isn't the PDF", async () => {
    const all = await rules(APP);
    const h = headersFor(all, `${APP}/APP/Survey/8f1c/Export/PDF?inline=1`);
    // This is why the proxy answers it itself: left alone, whatever is found there could be framed by the app's own origin.
    expect(h["X-Frame-Options"]).toBe("SAMEORIGIN");
    expect(h["Content-Security-Policy"]).toBeUndefined();
  });

  it("is known for what it is: the PDF's address but for its capitals, and nothing else", () => {
    for (const path of ["/APP/Survey/8f1c/Export/PDF", "/app/survey/8f1c/export/PDF", "/App/survey/8f1c/export/pdf", "/app/Survey/sample/export/pdf"]) expect(mistypedPlanPdf(path), path).toBe(true);
    // The real address, and addresses that aren't the PDF's at all.
    for (const path of ["/app/survey/8f1c/export/pdf", "/app/survey/8F1C/export/pdf", "/app/survey/8f1c/export/dxf", "/APP/Survey/8f1c/Export/DXF", "/app/survey/8f1c/export/pdf/x", "/app/survey/a/b/export/pdf", "/app"]) expect(mistypedPlanPdf(path), path).toBe(false);
  });

  it("is answered by the proxy as not found, framed by nobody, before anything else under the app", async () => {
    const { readFileSync } = await import("node:fs");
    const proxy = readFileSync("src/proxy.ts", "utf8");
    const at = proxy.indexOf("async function appRequest");
    const body = proxy.slice(at, at + 900);
    expect(body).toMatch(/if \(mistypedPlanPdf\(request\.nextUrl\.pathname\)\) \{\s*return new NextResponse\("There's nothing at this address\.", \{ status: 404,/);
    expect(body).toContain(`"content-security-policy": "frame-ancestors 'none'"`);
    expect(body).toContain(`"x-frame-options": "DENY"`);
    // It comes before the line that lets a path that isn't the app's go on untouched.
    expect(body.indexOf("mistypedPlanPdf")).toBeLessThan(body.indexOf("SESSION_PATH.test"));
  });
});
