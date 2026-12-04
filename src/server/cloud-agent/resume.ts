import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { MAX_RESUMES } from "@/core/agent/run-checkpoint";
import { parsePermissions } from "@/core/workspace/permissions";
import { serverNotifier } from "@/server/email/wiring";
import { log } from "@/server/observability/log";
import { createSupabaseAdminClient } from "@/server/supabase/admin";
import { ORG_ROLES } from "@/server/workspace/types";
import { endCheckpointedRun, holdForDrain, resumeCloudRun, serverStopping, type RunPerson } from "./executor";
import { resumeTick, type ResumeTick } from "./resume-tick";
import { createSupabaseRunStore } from "./store";
import { cloudRunDeps } from "./wiring";

/**
 * One call at a time in this process: the start-up call and a tick can land together. Kept on `globalThis`, as the
 * executor's registry is: the build holds this file once for the start-up code and once for the routes.
 */
const flight: { now: Promise<ResumeTick> | null } = ((globalThis as { __farbaekResumeFlight?: { now: Promise<ResumeTick> | null } }).__farbaekResumeFlight ??= { now: null });

/**
 * Takes up the builds a stopped server left for the next one (stage 357, ADR 0359). Called a few seconds after the server
 * starts and again at every minute's tick, so one that was missed is found within the minute. Safe to call at any time
 * and as often as wanted: a checkpoint is handed out under a lease in the database, to one server at a time.
 *
 * Never throws. A build it can't take up now (Farbaek's AI not reachable, say) is handed out again when its lease is over.
 */
export function resumeCheckpointedRuns(): Promise<ResumeTick> {
  // A server told to stop while a round is under way waits for it, so what the round had claimed is handed back at
  // once and not left under its lease for nobody.
  flight.now ??= holdForDrain(
    run()
      .catch((): ResumeTick => ({ status: "failed" }))
      .finally(() => {
        flight.now = null;
      }),
  );
  return flight.now;
}

async function run(): Promise<ResumeTick> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { status: "not_configured" };
  const runs = createSupabaseRunStore(admin);
  return resumeTick({
    stopping: serverStopping,
    claim: async (limit) => runs.claimCheckpoints?.(limit),
    person: (orgId, userId) => readPerson(admin, orgId, userId),
    async end(c, decision, member) {
      const { data } = await admin.from("tasks").select("title").eq("org_id", c.orgId).eq("id", c.taskId).maybeSingle();
      const title = z.object({ title: z.string() }).nullable().safeParse(data);
      await endCheckpointedRun(
        {
          runs,
          notify: serverNotifier(),
          // What waits on the run is settled, as it is when a live run ends. Loaded lazily: the workflow wiring starts runs too.
          afterRun: async (taskId) => {
            await (await import("@/server/workflows/wiring")).settleWorkflowStep(taskId);
            await (await import("@/server/workspace/fix-retry")).settleFixRetry(taskId);
          },
        },
        c,
        title.success && title.data ? title.data.title : null,
        decision,
        member,
      );
    },
    async takeUp(c, person) {
      // The run works as the person without their session, as a workflow's step does (ADR 0092). One that has been cut
      // off too often is only having its work kept, which asks nothing of a model: it is put together without one, so
      // Farbaek's AI being unreachable all this while doesn't cost the person the work.
      const wiring = await cloudRunDeps(person, { system: true, withoutModel: c.attempt > MAX_RESUMES });
      if (!wiring.ok) {
        log("warn", "cloud_run.resume_not_ready", { run: c.runId, reason: wiring.reason.slice(0, 200) });
        return "waiting";
      }
      return resumeCloudRun(wiring.deps, { claimed: c, person });
    },
    log,
  });
}

/** The person who started the run, as they are now. Null when they are no longer a member; throws when that can't be read. */
async function readPerson(admin: SupabaseClient, orgId: string, userId: string): Promise<RunPerson | null> {
  const { data, error } = await admin.from("organization_members").select("role, permissions").eq("org_id", orgId).eq("user_id", userId).maybeSingle();
  if (error) throw new Error("The person who started the run couldn't be read.");
  const row = z.object({ role: z.enum(ORG_ROLES), permissions: z.unknown() }).nullable().parse(data);
  return row ? { orgId, userId, role: row.role, permissions: parsePermissions(row.permissions) } : null;
}
