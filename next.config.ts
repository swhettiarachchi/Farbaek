import type { NextConfig } from "next";
import { OFFICE_STATIC_HEADERS, officeHostPattern } from "./src/server/http/office-headers";

// Baseline headers for every route. A nonce-based script-src CSP arrives with the
// authenticated app routes (Stage 1); see docs/security/threat-model.md.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  // No includeSubDomains here: these headers also reach people's published sites, and on their own domain it would force
  // every other host of that domain to https. Farbaek's own host adds it below (ADR 0175).
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  },
];

// Every path but the preview frame (ADR 0169), which the app frames and which sends its own headers.
const NOT_PREVIEW_FRAME = "/:path((?!preview-frame$).*)";

// A survey plan's PDF (stage 362, ADR 0370). Asked to be shown in place (`inline=1`) on Farbaek's own host, it is loaded in a hidden
// frame of the app so Print opens the print window at once. Its route says, answer by answer, who may frame it: the app itself for
// the PDF, nobody for a refusal. A header set here would replace the route's own, so for that one request this file sends no
// Content-Security-Policy, and "same origin" as the floor under whatever the route says. Asked any other way, or on any other host,
// the address keeps the headers every other page has.
const PLAN_PDF = "/app/survey/:project/export/pdf";
const NOT_FRAMED_BY_THE_APP = "/:path((?!preview-frame$|app/survey/[^/]+/export/pdf$).*)";
const SHOWN_IN_PLACE = { type: "query" as const, key: "inline", value: "1" };
const planPdfHeaders = securityHeaders.filter((h) => h.key !== "Content-Security-Policy").map((h) => (h.key === "X-Frame-Options" ? { ...h, value: "SAMEORIGIN" } : h));

// Office Space (ADR 0032) has its own, stricter set; the proxy adds its nonce CSP.
const OFFICE_HOST = officeHostPattern(process.env.OFFICE_HOST);

// Farbaek for Android buys plans through Google Play with the Payment Request API (ADR 0154). Only Farbaek's
// own host may use it: people's published sites, previews and frames keep payment=(). Without the site URL
// at build time there's no exception, so purchases fail closed.
const APP_HOST = (() => {
  try {
    // The hostname, without a port: Next.js matches a host rule against the Host header's name only.
    return new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "").hostname.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") || null;
  } catch {
    return null;
  }
})();

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // AVIF first, WebP for browsers without it: the same images in fewer bytes on phones (ADR 0052).
  images: { formats: ["image/avif", "image/webp"] },
  reactStrictMode: true,
  // Survey Studio's PDF writer (ADR 0200) reads its font metric files from its own package folder at run time, so it
  // isn't bundled.
  serverExternalPackages: ["pdfkit"],
  experimental: {
    // Project imports send up to 4 MB of text (src/config/workspace.ts); JSON escaping and form encoding add overhead.
    serverActions: { bodySizeLimit: "6mb" },
  },
  async headers() {
    // Preview hosts are excluded: the sandbox preview gateway sets their headers,
    // including frame-ancestors for the app's own origin. So is the preview frame
    // (ADR 0169): the app frames it, and its route sends its own policy.
    return [
      {
        // Without the site's address at build time there's no exception for the plan's PDF: it can't be framed, and Print opens a tab.
        source: APP_HOST ? NOT_FRAMED_BY_THE_APP : NOT_PREVIEW_FRAME,
        missing: [
          { type: "host", value: "p-[a-zA-Z2-7]{26}\\..*" },
          { type: "host", value: OFFICE_HOST },
        ],
        headers: securityHeaders,
      },
      // The plan's PDF: every header as above unless it's Farbaek's own host and the PDF was asked to be shown in place.
      ...(APP_HOST
        ? [
            {
              source: PLAN_PDF,
              missing: [
                { type: "host" as const, value: "p-[a-zA-Z2-7]{26}\\..*" },
                { type: "host" as const, value: OFFICE_HOST },
                { type: "host" as const, value: APP_HOST },
              ],
              headers: securityHeaders,
            },
            { source: PLAN_PDF, has: [{ type: "host" as const, value: APP_HOST }], missing: [SHOWN_IN_PLACE], headers: securityHeaders },
            { source: PLAN_PDF, has: [{ type: "host" as const, value: APP_HOST }, SHOWN_IN_PLACE], headers: planPdfHeaders },
          ]
        : []),
      // The exception is for Farbaek's own host only: on a published site or a custom domain,
      // a person's own /preview-frame page keeps the same headers as every other page.
      ...(APP_HOST
        ? [
            {
              source: "/preview-frame",
              missing: [
                { type: "host" as const, value: "p-[a-zA-Z2-7]{26}\\..*" },
                { type: "host" as const, value: OFFICE_HOST },
                { type: "host" as const, value: APP_HOST },
              ],
              headers: securityHeaders,
            },
          ]
        : []),
      { source: "/(.*)", has: [{ type: "host", value: OFFICE_HOST }], headers: [...OFFICE_STATIC_HEADERS] },
      // Later rules win for the same header: payment for Farbaek's own pages only.
      ...(APP_HOST
        ? [{ source: NOT_PREVIEW_FRAME, has: [{ type: "host" as const, value: APP_HOST }], headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self)" }, { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] }]
        : []),
      // Survey Studio's drafting assistant listens (stage 195, ADR 0210): the microphone on Farbaek's own Survey Studio pages, nowhere
      // else. The whole header is repeated because a later rule replaces it, so payment stays as above.
      ...(APP_HOST
        ? [{ source: "/app/survey/:path*", has: [{ type: "host" as const, value: APP_HOST }], headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), payment=(self)" }] }]
        : []),
      // Farbaek Chat listens when someone speaks a message (stage 199, ADR 0213): the microphone on the chat's own pages too.
      ...(APP_HOST
        ? [{ source: "/app/chat/:path*", has: [{ type: "host" as const, value: APP_HOST }], headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), payment=(self)" }] }]
        : []),
      // Farbaek Scenes and the media library (ADR 0156) load into people's published sites and
      // previews, from other origins: module scripts and WebGL textures need CORS. Library files
      // never change under their versioned path; the kit may get fixes, so it's cached for a day.
      {
        source: "/media/v1/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      {
        source: "/kit/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
          { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" },
        ],
      },
      // Film recordings and tracks are requested with their content hash (?v=, ADR 0051), so a
      // phone can keep them; a re-recording has a new URL. Unversioned requests keep the default.
      {
        source: "/films/:path*",
        has: [{ type: "query", key: "v", value: "[0-9a-f]{12}" }],
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
