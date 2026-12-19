/**
 * The export route's refusal as a page (stage 362, ADR 0370): every word put into it is escaped, its links stay inside the app, and
 * it loads and runs nothing.
 */
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { PrintBlocker } from "@/core/survey/sheet/print-ready";
import { refusal, refusalPage, wantsPage } from "./export-refusal";

const blocker = (over: Partial<PrintBlocker> = {}): PrintBlocker => ({
  id: "TEXT_OVERFLOW::0",
  code: "TEXT_OVERFLOW",
  message: "The title doesn't fit its box.",
  action: "Shorten the title on the Sheet tab.",
  step: "plan",
  tab: "sheet",
  href: "/app/survey/p-1?step=plan&tab=sheet",
  link: "Open the Sheet tab",
  entity: null,
  confirm: null,
  ...over,
});

describe("the refusal page", () => {
  it("escapes every word a plan could carry into it", () => {
    const html = refusalPage(409, "ignored when the checks are listed", {
      blockers: [blocker({ message: `Lot <img src=x onerror=alert(1)> "A" & 'B' is too small.`, action: "</li><script>alert(2)</script>", link: "<b>Open</b>" })],
      back: { href: "/app/survey/p-1?step=plan", label: "<i>Back</i>" },
    });
    expect(html).not.toMatch(/<img|<script|<b>|<i>|onerror=alert\(1\)>/);
    expect(html).toContain("Lot &lt;img src=x onerror=alert(1)&gt; &quot;A&quot; &amp; &#39;B&#39; is too small.");
    expect(html).toContain("&lt;/li&gt;&lt;script&gt;alert(2)&lt;/script&gt;");
    expect(html).toContain("&lt;b&gt;Open&lt;/b&gt;");
    // The plain text too, when there are no checks to list.
    expect(refusalPage(409, "<script>alert(3)</script>\n- a & b")).toContain("<p>&lt;script&gt;alert(3)&lt;/script&gt;</p><p>a &amp; b</p>");
  });

  it("links only inside the app", () => {
    for (const href of ["javascript:alert(1)", "https://evil.example/app/survey", "//evil.example", "/api/internal/jobs", "/app/survey/p-1\"><script>", "data:text/html,x", "/app/../admin", "/app/survey/%2e%2e/x", "/app//evil.example", "/app/survey/p-1?next=https://evil.example", "/application"]) {
      const html = refusalPage(409, "x", { blockers: [blocker({ href })], back: { href, label: "Back" } });
      const links = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
      expect(links, href).toEqual(["/app/survey", "/app/survey"]);
    }
    const kept = refusalPage(409, "x", { blockers: [blocker()], back: { href: "/app/survey/8f1c-22?step=plan", label: "Back to the plan" } });
    expect(kept).toContain('href="/app/survey/p-1?step=plan&amp;tab=sheet"');
    expect(kept).toContain('href="/app/survey/8f1c-22?step=plan"');
  });

  it("says how many things there are to fix, and each with what to do", () => {
    expect(refusalPage(409, "x", { blockers: [blocker()] })).toContain("<p>One thing to fix first:</p>");
    const two = refusalPage(409, "x", { blockers: [blocker(), blocker({ id: "b", message: "No lots are set." })] });
    expect(two).toContain("<p>2 things to fix first:</p>");
    expect(two.match(/<li>/g)).toHaveLength(2);
  });

  it("offers the copy marked not finished where one can be made, and only inside the app", () => {
    const html = refusalPage(409, "x", { blockers: [blocker()], copy: "/app/survey/p-1/export/pdf?version=3&inline=1&unfinished=1" });
    expect(html).toContain('<a href="/app/survey/p-1/export/pdf?version=3&amp;inline=1&amp;unfinished=1">Open it now, marked &quot;Not finished&quot; on every page</a>');
    expect(refusalPage(409, "x", { blockers: [blocker()] })).not.toContain("Not finished");
    expect(refusalPage(409, "x", { copy: "/app/survey/p-1/export/pdf" })).not.toContain("Not finished");
    expect(refusalPage(409, "x", { blockers: [blocker()], copy: "https://evil.example/x" })).not.toContain("evil.example");
  });

  it("has a heading, what to do and a way back for every kind of refusal", () => {
    const cases: [number, string, RegExp][] = [
      [400, "That page number isn't valid.", /That address isn&#39;t right.*That page number isn&#39;t valid\..*Go back to the plan and press the button again\./],
      [403, "Farbaek has paused this workspace.", /You can&#39;t make this file.*Farbaek has paused this workspace\./],
      [404, "There's no such survey project.", /There&#39;s nothing here to open.*There&#39;s no such survey project\./],
      [409, "This version's saved settings couldn't be read.", /This plan can&#39;t be exported yet.*saved settings couldn&#39;t be read\./],
      [500, "That didn't work, and nothing was changed. Try again in a moment.", /The file couldn&#39;t be made.*Try again in a moment\..*write to support@farbaek\.com\./],
      [503, "Farbaek's server isn't set up to record exports, so none is made.", /The file couldn&#39;t be made.*so none is made\./],
    ];
    for (const [status, text, said] of cases) {
      const html = refusalPage(status, text);
      expect(html, String(status)).toMatch(said);
      expect(html).toContain('<a href="/app/survey">Back to your survey projects</a>');
      expect(html.match(/<h1>/g)).toHaveLength(1);
      // Plain sentences: no dash for a pause.
      expect(html).not.toMatch(/[\u2014\u2013]/);
    }
  });

  it("loads and runs nothing, and follows the device's light or dark in the browser's own colours", () => {
    const html = refusalPage(409, "x", { blockers: [blocker()] });
    expect(html).not.toMatch(/<script|<link|<img|<iframe|<object|<embed|<form|src=|url\(|@import|javascript:|\son[a-z]+=/i);
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    const styles = /<style>([^<]*)<\/style>/.exec(html)![1]!;
    expect(styles).toMatch(/background:Canvas;color:CanvasText/);
    expect(styles).toMatch(/color:LinkText/);
    // No colour of its own, no filter, and nothing a browser of 2023 lacks.
    expect(styles).not.toMatch(/#[0-9a-f]{3,8}\b|rgb|hsl|oklch|color-mix|filter|:has\(|@container|light-dark\(/i);
    // Sizes follow the person's text size.
    expect(styles).not.toMatch(/\d(px)\b/);
    // The page says its own policy as well, for where a policy set upstream is the one sent: only this block of styles, by its hash.
    const hash = `'sha256-${createHash("sha256").update(styles, "utf8").digest("base64")}'`;
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src ${hash.replace(/'/g, "&#39;")}; base-uri &#39;none&#39;; form-action &#39;none&#39;">`);
  });
});

describe("the refusal as it's sent", () => {
  it("is a page only for a browser's own navigation", () => {
    const ask = (accept?: string) => wantsPage(new Request("https://farbaek.test/x", accept ? { headers: { accept } } : {}));
    expect(ask("text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8")).toBe(true);
    expect(ask("TEXT/HTML")).toBe(true);
    expect(ask("application/pdf")).toBe(false);
    expect(ask("*/*")).toBe(false);
    expect(ask("text/plain")).toBe(false);
    expect(ask()).toBe(false);
  });

  it("may be framed by nobody, read as nothing but what it is, and kept by no cache", async () => {
    for (const asPage of [true, false]) {
      const r = refusal(asPage, 409, "This plan can't be exported yet:\n- No lots are set. Set them.");
      expect(r.status).toBe(409);
      expect(r.headers.get("content-type")).toBe(asPage ? "text/html; charset=utf-8" : "text/plain; charset=utf-8");
      expect(r.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
      expect(r.headers.get("x-frame-options")).toBe("DENY");
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(r.headers.get("x-robots-tag")).toBe("noindex");
      if (!asPage) expect(await r.text()).toBe("This plan can't be exported yet:\n- No lots are set. Set them.");
    }
    expect(refusal(true, 409, "x").headers.get("content-security-policy")).toMatch(/^default-src 'none'; style-src 'sha256-[A-Za-z0-9+/=]+'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'$/);
  });
});
