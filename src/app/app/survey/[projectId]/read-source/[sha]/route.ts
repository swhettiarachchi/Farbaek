import { createSupabaseServerClient } from "@/server/supabase/server";
import { readKeptScan } from "@/server/survey/read-sources";

export const dynamic = "force-dynamic";

const KINDS = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

/**
 * A scan an old plan or deed was read from, kept with a plan (stage 360, ADR 0367), read as the person through row-level security:
 * only a workspace they're in. Served with the type checked from its bytes when it was kept, never sniffed. A photo is sandboxed, as
 * a sketch photo is; a PDF opens in the browser's own viewer, as the plan's exported PDF does, and is never framed by another site.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ projectId: string; sha: string }> }) {
  const { projectId, sha } = await params;
  const client = await createSupabaseServerClient();
  if (!client) return new Response("Not found", { status: 404 });
  const scan = await readKeptScan(client, projectId, sha);
  if (!scan || !KINDS.includes(scan.mime)) return new Response("Not found", { status: 404 });
  const bytes = Buffer.from(scan.content, "base64");
  const pdf = scan.mime === "application/pdf";
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": scan.mime,
      "content-length": String(bytes.length),
      "content-disposition": pdf ? 'inline; filename="scan.pdf"' : "inline",
      "x-content-type-options": "nosniff",
      "content-security-policy": pdf ? "frame-ancestors 'self'" : "sandbox; default-src 'none'",
      "cross-origin-resource-policy": "same-origin",
      "referrer-policy": "no-referrer",
      // A deed is somebody's personal paper: once the scans are removed, or the person signs out, no copy stays in the browser.
      "cache-control": "private, no-store",
    },
  });
}
