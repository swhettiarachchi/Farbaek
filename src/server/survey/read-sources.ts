import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

/**
 * The scans an old plan or deed was read from, kept with a plan (stage 360, ADR 0367, schema v113), read as the person through
 * row-level security: only a workspace they're in. A read that fails (the v113 migration not yet applied) says the scans aren't
 * kept here, never an error: everything else about a read works without them.
 */

export interface KeptScan {
  sha256: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
}

const uuid = z.string().uuid();
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const row = z.object({ sha256: sha, file_name: z.string(), mime: z.string(), size_bytes: z.number().int() });

/** Whether this database keeps scans at all (v113), asked without a project: for the start screen, before a plan exists. */
export async function keptScansReady(client: SupabaseClient): Promise<boolean> {
  try {
    const { error } = await client.from("survey_read_sources").select("sha256").limit(1);
    return !error;
  } catch {
    return false;
  }
}

/** Whether this database keeps scans at all (v113), and the ones kept for one project, oldest first. */
export async function loadKeptScans(client: SupabaseClient, projectId: string): Promise<{ ready: boolean; scans: KeptScan[] }> {
  if (!uuid.safeParse(projectId).success) return { ready: false, scans: [] };
  try {
    const { data, error } = await client.from("survey_read_sources").select("sha256, file_name, mime, size_bytes").eq("project_id", projectId).order("created_at").limit(24);
    if (error || !Array.isArray(data)) return { ready: false, scans: [] };
    return {
      ready: true,
      scans: data.flatMap((d) => {
        const r = row.safeParse(d);
        return r.success ? [{ sha256: r.data.sha256, fileName: r.data.file_name, mime: r.data.mime, sizeBytes: r.data.size_bytes }] : [];
      }),
    };
  } catch {
    return { ready: false, scans: [] };
  }
}

/** One kept scan's bytes, of one project, by the hash the plan's record names it by. */
export async function readKeptScan(client: SupabaseClient, projectId: string, sha256: string): Promise<{ mime: string; content: string; fileName: string } | null> {
  if (!uuid.safeParse(projectId).success || !sha.safeParse(sha256).success) return null;
  try {
    const { data, error } = await client.from("survey_read_sources").select("mime, content, file_name").eq("project_id", projectId).eq("sha256", sha256).maybeSingle();
    if (error || !data || typeof data.content !== "string" || typeof data.mime !== "string") return null;
    return { mime: data.mime, content: data.content, fileName: typeof data.file_name === "string" ? data.file_name : "scan" };
  } catch {
    return null;
  }
}
