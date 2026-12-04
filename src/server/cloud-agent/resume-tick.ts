/**
 * One round of taking up the builds a stopped server left for the next one (stage 357, ADR 0359): what is claimed, who
 * is asked, and what happens to each. Everything it touches is handed in, so the order of its decisions is tested
 * without a database or a model (`resume-tick.test.ts`); `resume.ts` hands in the real ones.
 */
import { decideResume, type ResumeDecision } from "@/core/agent/run-checkpoint";
import type { RpcResult } from "@/server/workspace/use-cases";
import type { ResumeResult, RunPerson } from "./executor";
import type { ClaimedCheckpoint } from "./store";

/** How many builds one round takes up. A deploy rarely lands on more than one or two; the rest wait for the next minute's tick. */
export const RESUME_TAKE = 3;

export type ResumeTick = { status: "not_configured" | "stopping" | "failed" } | { status: "ran"; claimed: number; resumed: number; kept: number; ended: number; waiting: number };

export interface ResumeTickDeps {
  /** This server has itself been told to stop. */
  stopping(): boolean;
  /** Claims waiting checkpoints under a lease. Undefined when the store keeps none. */
  claim(limit: number): Promise<RpcResult<ClaimedCheckpoint[]> | undefined>;
  /**
   * The person who started the run, as they are now: their role today, and what an owner has turned off for them since.
   * Null when they are no longer a member of the workspace. Throws when that can't be read.
   */
  person(orgId: string, userId: string): Promise<RunPerson | null>;
  /**
   * Ends a run that may not carry on, with nothing suggested. Needs no model and no sandbox. `member`: the person who
   * started it still belongs to the workspace; someone who has left is not written to.
   */
  end(claimed: ClaimedCheckpoint, decision: Extract<ResumeDecision, { kind: "end" }>, member: boolean): Promise<void>;
  /** Takes the run up with everything it needs to work. "waiting" when that can't be put together just now. */
  takeUp(claimed: ClaimedCheckpoint, person: RunPerson): Promise<ResumeResult | "waiting">;
  log(level: "info" | "warn" | "error", event: string, fields: Record<string, unknown>): void;
}

/**
 * A database that has no claim function yet (before migration v111): expected, and not worth a line every minute. Only
 * that: anything else that is missing (the table, a column, a helper the function calls) is a fault, and is said.
 */
const noClaimFunction = (error: string) => /app_agent_run_checkpoint_claim/i.test(error) && /could not find the function|does not exist/i.test(error);

/** Never throws. A build it can't take up now is handed out again when its lease is over. */
export async function resumeTick(d: ResumeTickDeps, take = RESUME_TAKE): Promise<ResumeTick> {
  // A server that is stopping takes nothing up: it would only have to put it down again.
  if (d.stopping()) return { status: "stopping" };
  let claimed: RpcResult<ClaimedCheckpoint[]> | undefined;
  try {
    claimed = await d.claim(take);
  } catch {
    claimed = { ok: false, error: "threw" };
  }
  if (!claimed?.ok) {
    if (claimed && !noClaimFunction(claimed.error)) d.log("warn", "cloud_run.resume_claim_failed", { error: claimed.error.slice(0, 200) });
    return { status: "failed" };
  }
  const tally = { resumed: 0, kept: 0, ended: 0, waiting: 0 };
  for (const c of claimed.value) {
    try {
      tally[await one(d, c)] += 1;
    } catch (e) {
      // Its name only: an error's message can carry anything.
      tally.waiting += 1;
      d.log("error", "cloud_run.resume_failed", { run: c.runId, error: e instanceof Error ? e.name : "unknown" });
    }
  }
  if (claimed.value.length > 0) d.log("info", "cloud_run.resume_tick", { claimed: claimed.value.length, ...tally });
  return { status: "ran", claimed: claimed.value.length, ...tally };
}

async function one(d: ResumeTickDeps, c: ClaimedCheckpoint): Promise<"resumed" | "kept" | "ended" | "waiting"> {
  // Read first, and a failed read throws: a run is never ended because its person couldn't be looked up.
  const person = await d.person(c.orgId, c.startedBy);
  // What needs no model and no sandbox: a pause, a suspension, or a person who is no longer a member here. Decided
  // before anything is put together for the run, so a paused platform ends it with nothing else working.
  if (c.held || !person) {
    const decision = decideResume({ held: c.held, personMayRun: person !== null, taskReady: true, samePlan: true, projectArchived: false, attempt: c.attempt, readable: true });
    if (decision.kind !== "end") return "waiting";
    await d.end(c, decision, person !== null);
    return "ended";
  }
  const result = await d.takeUp(c, person);
  return result === "skipped" ? "waiting" : result;
}
