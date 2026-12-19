import "server-only";
import { createHash } from "node:crypto";
import type { PrintBlocker } from "@/core/survey/sheet/print-ready";

/**
 * What the export route says when it can't send a file (stage 362, ADR 0370). A program gets the plain sentence it always got. A
 * person whose browser was sent there (a download link, the PDF opened in a tab) gets a small page instead of bare text where the
 * app was: what's wrong, what to do, and a link back.
 *
 * The page is outside the app's frame: it isn't a page of the app, and it must show even when the app's own scripts and styles
 * can't load. So it carries no script, loads nothing, and can't use the design tokens: its few styles are in the page, in the
 * browser's own system colours (`Canvas`, `CanvasText`, `LinkText`), which follow the device's light or dark. It is kept this small
 * on purpose. Every word put into it is escaped.
 */

const STYLES =
  'body{margin:0;padding:2.5rem 1.25rem;background:Canvas;color:CanvasText;font:1rem/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
  "main{max-width:36rem;margin:0 auto}h1{margin:0 0 .75rem;font-size:1.375rem;font-weight:600;line-height:1.3}p{margin:.5rem 0}" +
  "ul{margin:1rem 0;padding-left:1.25rem}li{margin:0 0 1rem}li p{margin:.125rem 0}a{color:LinkText;text-underline-offset:.15em}.back{margin-top:1.5rem}";

/** Only this page's own styles may apply: named by their hash, so nothing added to the page could bring styles of its own. */
const STYLE_SOURCE = `'sha256-${createHash("sha256").update(STYLES, "utf8").digest("base64")}'`;
const PAGE_POLICY = `default-src 'none'; style-src ${STYLE_SOURCE}; base-uri 'none'; form-action 'none'`;

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** A link the page may carry: a page of the app by its plain name (letters, digits, hyphens), never an address that leaves it or climbs out. */
const inApp = (href: string) => (/^\/app(?:\/[A-Za-z0-9_-]+)*(?:\?[A-Za-z0-9_=&-]*)?$/.test(href) ? href : "/app/survey");

const HEADINGS: Record<number, string> = {
  400: "That address isn't right",
  403: "You can't make this file",
  404: "There's nothing here to open",
  409: "This plan can't be exported yet",
};

const NEXT: Record<number, string> = {
  400: "Go back to the plan and press the button again.",
  403: "Ask an owner or admin of this workspace.",
  404: "Check the address, or open the project from your list of survey projects.",
};

export interface RefusalMore {
  /** The checks that stop the file, each with what to do and where: listed in place of the plain lines. */
  blockers?: readonly PrintBlocker[];
  /** The plan's PDF as a copy marked "Not finished" (stage 369), where one can be made: the way on while the checks are open. */
  copy?: string;
  /** Where to go back to: the plan when the project is known, else the list of projects. */
  back?: { href: string; label: string };
}

/** The page for a person: the same refusal as the plain text, with what to do and a way back. */
export function refusalPage(status: number, text: string, more: RefusalMore = {}): string {
  const heading = HEADINGS[status] ?? "The file couldn't be made";
  const back = more.back ?? { href: "/app/survey", label: "Back to your survey projects" };
  const blockers = more.blockers ?? [];
  // With the checks listed, the plain text's own lines would only repeat them.
  const lines = blockers.length > 0 ? [] : text.split(/\r?\n/).map((l) => l.replace(/^-\s+/, "").trim()).filter((l) => l && l.replace(/[:.]$/, "") !== heading);
  const next = blockers.length > 0 ? `${blockers.length === 1 ? "One thing" : `${blockers.length} things`} to fix first:` : (NEXT[status] ?? (status >= 500 ? "If it keeps happening, write to support@farbaek.com." : ""));
  const list =
    blockers.length > 0
      ? `<ul>${blockers.map((b) => `<li><p>${escape(b.message)}</p><p>${escape(b.action)}</p><p><a href="${escape(inApp(b.href))}">${escape(b.link)}</a></p></li>`).join("")}</ul>`
      : "";
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<meta name="color-scheme" content="light dark"><meta name="robots" content="noindex">` +
    `<meta http-equiv="Content-Security-Policy" content="${escape(PAGE_POLICY)}"><title>${escape(heading)}</title><style>${STYLES}</style></head>` +
    `<body><main><h1>${escape(heading)}</h1>${lines.map((l) => `<p>${escape(l)}</p>`).join("")}${next ? `<p>${escape(next)}</p>` : ""}${list}` +
    (more.copy && blockers.length > 0 ? `<p><a href="${escape(inApp(more.copy))}">Open it now, marked &quot;Not finished&quot; on every page</a></p>` : "") +
    `<p class="back"><a href="${escape(inApp(back.href))}">${escape(back.label)}</a></p></main></body></html>`
  );
}

/** The refusal as the request asked for it: a page for a browser's own navigation, the plain sentence for everything else. */
export function refusal(asPage: boolean, status: number, text: string, more: RefusalMore = {}): Response {
  const common = { "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex", "x-frame-options": "DENY" };
  if (!asPage) return new Response(text, { status, headers: { ...common, "content-type": "text/plain; charset=utf-8", "content-security-policy": "frame-ancestors 'none'" } });
  return new Response(refusalPage(status, text, more), { status, headers: { ...common, "content-type": "text/html; charset=utf-8", "content-security-policy": `${PAGE_POLICY}; frame-ancestors 'none'`, "referrer-policy": "no-referrer" } });
}

/** Whether a browser is navigating there itself (a link, a new tab, a frame): it asks for a page. A `fetch` or a program doesn't. */
export function wantsPage(request: Request): boolean {
  return (request.headers.get("accept") ?? "").toLowerCase().includes("text/html");
}
