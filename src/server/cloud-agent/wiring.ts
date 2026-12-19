/**
 * Builds a cloud run's dependencies from the signed-in context (ADR 0022).
 *
 * The run outlives the request that starts it, so it can't use the request's
 * cookies. Sandbox calls use the person's own access token, refreshed when
 * the run starts (it outlasts the run's 40-minute limit) and kept in memory
 * only, so the sandbox service's Row Level Security reads and its
 * role-aware guard work exactly as they do for the person. Runs, the wallet
 * and proposals go through the service-role functions, which re-check the
 * person in the database.
 */
import { createClient } from "@supabase/supabase-js";
import { aiForWorkspace } from "@/server/ai/workspace-ai";
import { createAnthropicGatewayModel } from "@/server/ai/gateway-model";
import { createSupabaseAgentStore } from "@/server/agent/supabase-store";
import { sandboxExecutionMode } from "@/server/sandbox/registry";
import { sandboxServiceFor } from "@/server/sandbox/wiring";
import { createSupabaseAdminClient } from "@/server/supabase/admin";
import { readSupabaseConfig } from "@/server/supabase/config";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { createServerUsageDeps } from "@/server/workspace/usage-store";
import { templateFor } from "@/core/agent/cloud-run";
import type { OrgRole } from "@/server/workspace/types";
import type { ExecutorDeps } from "./executor";
import { createSandboxRunner } from "./sandbox-runner";
import { createSupabaseRunStore } from "./store";
import { pinMap, readSkillPins } from "@/server/workspace/skill-pins";
import { limitsFrom, readAutonomy } from "@/server/workspace/autonomy";
import { autoApplyWithinLimits } from "@/server/workspace/proposals";
import { createSupabaseWriteDeps } from "@/server/workspace/supabase-writer";
import { verifyAppliedChange } from "@/server/verification/runner";
import { createSupabaseVerificationStore } from "@/server/verification/store";
import { serverNotifier } from "@/server/email/wiring";
import { loadPassport } from "@/server/workspace/context-readiness";
import { createSupabaseReader } from "@/server/workspace/supabase-reader";

const SESSION_MINUTES = 45;

export type CloudRunWiring = { ok: true; deps: ExecutorDeps } | { ok: false; reason: string };

/** The person's access token, refreshed now. Never logged or stored. */
async function freshAccessToken(): Promise<string | null> {
  const client = await createSupabaseServerClient();
  if (!client) return null;
  const { data } = await client.auth.refreshSession().catch(() => ({ data: { session: null } }));
  return data.session?.access_token ?? null;
}

/**
 * `system`: a run started by the server rather than a page (a governed workflow's step, ADR 0092). It has no
 * session, so the sandbox acts for the person through the server's client, scoped to their workspace by the
 * sandbox service as other background work is.
 *
 * `withoutModel`: for a run that is only having its work kept after a restart (ADR 0359). Nothing is asked of a
 * model, so Farbaek's AI being unreachable can't stand in the way of keeping the work.
 */
export async function cloudRunDeps(person: { orgId: string; userId: string; role: OrgRole }, options: { system?: boolean; accessToken?: string; withoutModel?: boolean } = {}): Promise<CloudRunWiring> {
  const admin = createSupabaseAdminClient();
  const config = readSupabaseConfig();
  if (!admin || !config) return { ok: false, reason: "Accounts aren't configured on this server." };

  const agentStore = createSupabaseAgentStore(admin);
  // The workspace's own AI key when it has one (ADR 0125); otherwise Farbaek's, which must be Claude.
  const ai = options.withoutModel ? null : await aiForWorkspace(person.orgId, { ...agentStore, ...createServerUsageDeps(admin) }, { timeout: 600_000, claudeOnly: "Cloud runs" });
  if (ai && "error" in ai) return { ok: false, reason: ai.error };
  const sandboxed = sandboxExecutionMode().mode === "sandboxed";
  // A phone passes its own token (ADR 0110), checked to outlast the run; a page's session is refreshed for it.
  const token = sandboxed && !options.system ? (options.accessToken ?? (await freshAccessToken())) : null;
  const canSandbox = sandboxed && (token !== null || options.system === true);

  const deps: ExecutorDeps = {
    runs: createSupabaseRunStore(admin),
    checks: agentStore,
    ...(ai
      ? { gateway: { deps: ai.deps, model: createAnthropicGatewayModel(ai.client) } }
      : {
          noModel: true,
          // Never reached: the executor asks no step of a run put together without a model. If one were ever asked, it
          // is refused twice over: nothing is let through the rate limit, and the model itself only throws.
          gateway: {
            deps: { ...agentStore, ...createServerUsageDeps(admin), rateLimit: async () => false },
            model: {
              family: "anthropic" as const,
              call: async () => {
                throw new Error("This run was put together without a model.");
              },
            },
          },
        }),
    sandboxAvailable: () => canSandbox,
    // Tells the person who started the run when it ends (ADR 0060); null while email is off.
    notify: serverNotifier(),
    // A governed workflow's step records how it went and carries on (ADR 0092). Loaded lazily: the workflow wiring starts runs too.
    afterRun: async (taskId) => {
      await (await import("@/server/workflows/wiring")).settleWorkflowStep(taskId);
      // A fix whose checks failed too gets its AI usage back (ADR 0101).
      await (await import("@/server/workspace/fix-retry")).settleFixRetry(taskId);
    },
    skillPins: async (orgId, projectId) => pinMap(await readSkillPins(admin, orgId, projectId)),
    autonomy: async (orgId) => limitsFrom(await readAutonomy(admin, orgId)),
    // Read with the server's client, scoped by workspace and task in every query, as a background run has no session.
    context: (orgId, taskId) => loadPassport(createSupabaseReader(admin), orgId, taskId),
    async applyWithinLimits(input) {
      // The server's client, scoped by workspace and person in every query, as a background run has no session.
      const r = await autoApplyWithinLimits(createSupabaseWriteDeps(admin, admin, input.userId), { ...input, execution: sandboxExecutionMode() });
      return r.ok ? { ok: true } : { ok: false, message: r.message };
    },
    async sandbox(input) {
      if (!canSandbox) return null;
      const user = token
        ? createClient(config.url, config.publishableKey, {
            global: { headers: { Authorization: `Bearer ${token}` } },
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          })
        : admin;
      const { service, actor } = sandboxServiceFor(user, person.userId, person.orgId, person.role);
      const overview = await service.overview(actor);
      const limits = overview.limits.limits;
      const created = await service.createSession(
        actor,
        {
          name: `Agent: ${input.taskTitle}`.slice(0, 80),
          template: templateFor(input.paths),
          size: limits.sizes.includes("standard") ? "standard" : "small",
          network: limits.networkProfiles.includes("package_registries") ? "package_registries" : "none",
          minutes: Math.max(5, Math.min(SESSION_MINUTES, limits.maxSessionMinutes)),
          projectId: input.projectId,
          taskId: input.taskId,
          include: [],
        },
        // A run taken up after a restart gets a test space of its own (ADR 0359): the same key would hand back the one
        // its first server stopped.
        input.attempt ? `run:${input.runId}:r${input.attempt}` : `run:${input.runId}`,
      );
      if (!created.ok) return { error: created.message };
      const sessionId = created.value.sessionId;
      return {
        sessionId,
        runner: createSandboxRunner({ service, actor, sessionId, pending: input.pending, onCommand: input.onCommand, newKey: () => crypto.randomUUID() }),
        // A change the run applied on its own is checked straight away (ADR 0047), in a fresh test space rather than this
        // one, which the agent could have changed (ADR 0175). Stopping this one first frees its place.
        verify: async () => {
          await service.stopSession(actor, sessionId).catch(() => undefined);
          return verifyAppliedChange({ store: createSupabaseVerificationStore(admin), checks: createSupabaseAgentStore(admin), sandbox: { service, actor }, newKey: () => crypto.randomUUID() }, person, input.taskId);
        },
        stop: async () => {
          await service.stopSession(actor, sessionId);
        },
      };
    },
  };
  return { ok: true, deps };
}
