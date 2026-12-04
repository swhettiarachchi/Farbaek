import { after } from "next/server";
import { startDueTasks } from "@/server/automation/wiring";
import { resumeCheckpointedRuns } from "@/server/cloud-agent/resume";
import { checkSchedulerToken } from "@/server/jobs/auth";
import { log } from "@/server/observability/log";
import { noteJobRun } from "@/server/ops/jobs";
import { readSandboxConfig } from "@/server/sandbox/config";
import { json, problem } from "@/server/sandbox/http";
import { resolveSandboxRuntime } from "@/server/sandbox/registry";
import { createSandboxService } from "@/server/sandbox/service";
import { createSupabaseSandboxStore } from "@/server/sandbox/supabase-store";
import { createSupabaseAdminClient } from "@/server/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * POST /api/internal/sandbox/sweep, called by a scheduler every few minutes
 * with "Authorization: Bearer $SANDBOX_CRON_SECRET". Ends expired and idle
 * sessions, finishes cleanups, closes lost commands, destroys orphaned
 * runtime sandboxes and prunes old history. Not part of the public API.
 */
export async function POST(request: Request) {
  const config = readSandboxConfig();
  const auth = checkSchedulerToken(request, config.cronSecret);
  if (auth === "missing") return problem(503, "NOT_CONFIGURED", "Not configured.");
  if (auth === "denied") return problem(401, "UNAUTHENTICATED", "Not allowed.");
  const admin = createSupabaseAdminClient();
  if (!admin) return problem(503, "NOT_CONFIGURED", "The server key for writes isn't set.");

  const service = createSandboxService({
    store: createSupabaseSandboxStore(null, admin),
    resolution: resolveSandboxRuntime(config),
    role: async () => null,
    billing: async () => null,
    now: () => new Date(),
    randomKey: () => crypto.randomUUID(),
  });
  // People's scheduled tasks that are due (ADR 0278) start here too, so they run within 15 minutes of their time on a server whose
  // every-minute timer isn't switched on yet. Claimed under a lease, so the two timers never run one due time twice. Claimed after
  // the sweep, whichever way it went: a run starts once this request has answered, and its lease shouldn't wait on the sweep.
  // And the builds a stopped server left for the next one (stage 357, ADR 0359), for the same reason: where the every-minute
  // timer isn't on, this is what finds one the server's start missed.
  after(() => resumeCheckpointedRuns());
  const startScheduled = () =>
    startDueTasks((work) => after(work))
      .then((tick) => (tick.status === "not_configured" ? undefined : noteJobRun(admin, "scheduled_tasks", tick.status !== "failed", tick.status === "ran" ? `Started ${tick.claimed}; ${tick.running} running.` : tick.status)))
      .catch(() => undefined);
  try {
    const swept = await service.sweep();
    await noteJobRun(admin, "sandbox_sweep", true);
    await startScheduled();
    return json({ data: swept });
  } catch (e) {
    log("error", "sandbox.sweep_failed", { error: e instanceof Error ? e.message : String(e) });
    await noteJobRun(admin, "sandbox_sweep", false, "The sweep failed; see the app log.");
    await startScheduled();
    return problem(500, "INTERNAL", "The sweep failed; it is safe to run again.");
  }
}
