import { describe, expect, it } from "vitest";
import type { RunCheckpoint } from "@/core/agent/run-checkpoint";
import type { RunPerson } from "./executor";
import { resumeTick, type ResumeTickDeps } from "./resume-tick";
import type { ClaimedCheckpoint } from "./store";

const checkpoint: RunCheckpoint = { v: 1, changes: [], messages: [], earlier: [], spentUnits: 0, workedMs: 1_000, skills: [], kitTier: "core", designPass: false, theme: "light" };
const claimed = (runId: string, over: Partial<ClaimedCheckpoint> = {}): ClaimedCheckpoint => ({
  runId,
  orgId: "o1",
  taskId: "t1",
  projectId: "p1",
  startedBy: "u-alice",
  effort: "balanced",
  mode: "review_only",
  contractVersion: 1,
  contractSha256: "c".repeat(64),
  capUnits: null,
  steps: 0,
  inputTokens: 0,
  outputTokens: 0,
  attempt: 1,
  checkpoint,
  held: null,
  ...over,
});
const alice: RunPerson = { orgId: "o1", userId: "u-alice", role: "member", permissions: {} };

/** Stand-ins for the database, the model's wiring and the executor, which keep what was asked of them. */
function harness(over: Partial<ResumeTickDeps> & { waiting?: ClaimedCheckpoint[] } = {}) {
  const asked: number[] = [];
  const ended: { run: string; status: string; outcome: string; member: boolean }[] = [];
  const takenUp: string[] = [];
  const logged: { level: string; event: string; fields: Record<string, unknown> }[] = [];
  const d: ResumeTickDeps = {
    stopping: () => false,
    claim: async (limit) => (asked.push(limit), { ok: true, value: over.waiting ?? [] }),
    person: async () => alice,
    end: async (c, decision, member) => void ended.push({ run: c.runId, status: decision.status, outcome: decision.outcome, member }),
    takeUp: async (c) => (takenUp.push(c.runId), "resumed"),
    log: (level, event, fields) => void logged.push({ level, event, fields }),
    ...over,
  };
  return { d, asked, ended, takenUp, logged };
}

describe("taking up what a stopped server left (stage 357, ADR 0359)", () => {
  it("takes up each claimed build as the person who started it, and says how the round went", async () => {
    const t = harness({ waiting: [claimed("r1"), claimed("r2")] });
    expect(await resumeTick(t.d)).toEqual({ status: "ran", claimed: 2, resumed: 2, kept: 0, ended: 0, waiting: 0 });
    expect(t.asked).toEqual([3]);
    expect(t.takenUp).toEqual(["r1", "r2"]);
    expect(t.ended).toEqual([]);
    expect(t.logged).toEqual([{ level: "info", event: "cloud_run.resume_tick", fields: { claimed: 2, resumed: 2, kept: 0, ended: 0, waiting: 0 } }]);
  });

  it("claims nothing on a server that is itself stopping", async () => {
    const t = harness({ stopping: () => true, waiting: [claimed("r1")] });
    expect(await resumeTick(t.d)).toEqual({ status: "stopping" });
    expect(t.asked).toEqual([]);
    expect(t.takenUp).toEqual([]);
  });

  it("ends a build under a pause or a suspension without putting anything together for it", async () => {
    const t = harness({ waiting: [claimed("r-paused", { held: "pause" }), claimed("r-suspended", { held: "suspended" })] });
    expect(await resumeTick(t.d)).toMatchObject({ status: "ran", ended: 2, resumed: 0 });
    // No model and no sandbox were asked for: a paused platform ends the build with nothing else working.
    expect(t.takenUp).toEqual([]);
    expect(t.ended).toEqual([
      { run: "r-paused", status: "cancelled", outcome: "Stopped, because AI work was paused. Nothing was suggested.", member: true },
      { run: "r-suspended", status: "cancelled", outcome: "Stopped, because this workspace was suspended. Nothing was suggested.", member: true },
    ]);
  });

  it("says when the person has left a paused workspace, so they are not written to about its task", async () => {
    const t = harness({ waiting: [claimed("r-gone", { held: "pause" })], person: async () => null });
    expect(await resumeTick(t.d)).toMatchObject({ status: "ran", ended: 1 });
    // The pause is why it ends; that they have left is why nobody is told.
    expect(t.ended).toEqual([{ run: "r-gone", status: "cancelled", outcome: "Stopped, because AI work was paused. Nothing was suggested.", member: false }]);
  });

  it("ends the build of someone who is no longer a member, and never works for them", async () => {
    const t = harness({ waiting: [claimed("r1")], person: async () => null });
    expect(await resumeTick(t.d)).toMatchObject({ status: "ran", ended: 1 });
    expect(t.takenUp).toEqual([]);
    expect(t.ended).toEqual([{ run: "r1", status: "cancelled", outcome: expect.stringContaining("can no longer run builds in this workspace"), member: false }]);
  });

  it("neither ends nor takes up a build whose person couldn't be read: it waits for its lease, and the next build is still seen to", async () => {
    let n = 0;
    const t = harness({
      waiting: [claimed("r-unread"), claimed("r-fine")],
      person: async () => {
        n += 1;
        if (n === 1) throw new Error("connection reset: postgres://secret-in-a-message");
        return alice;
      },
    });
    expect(await resumeTick(t.d)).toEqual({ status: "ran", claimed: 2, resumed: 1, kept: 0, ended: 0, waiting: 1 });
    expect(t.ended).toEqual([]);
    expect(t.takenUp).toEqual(["r-fine"]);
    // The log names the run and the kind of error, never its message.
    const failure = t.logged.find((l) => l.event === "cloud_run.resume_failed");
    expect(failure).toEqual({ level: "error", event: "cloud_run.resume_failed", fields: { run: "r-unread", error: "Error" } });
    expect(JSON.stringify(t.logged)).not.toContain("secret-in-a-message");
  });

  it("leaves a build waiting when what it needs can't be put together now, when the executor passes on it, or when taking it up throws", async () => {
    const order: (Awaited<ReturnType<ResumeTickDeps["takeUp"]>> | "throws")[] = ["waiting", "skipped", "throws", "kept"];
    const t = harness({
      waiting: [claimed("r1"), claimed("r2"), claimed("r3"), claimed("r4")],
      takeUp: async () => {
        const next = order.shift()!;
        // The task couldn't be read, say: a failed read ends nothing.
        if (next === "throws") throw new Error("Couldn't load the task.");
        return next;
      },
    });
    expect(await resumeTick(t.d)).toEqual({ status: "ran", claimed: 4, resumed: 0, kept: 1, ended: 0, waiting: 3 });
    expect(t.ended).toEqual([]);
  });

  it("says nothing every minute on a database that has no checkpoints yet, and does say when the claim fails another way", async () => {
    const before = harness({ claim: async () => ({ ok: false, error: "Could not find the function public.app_agent_run_checkpoint_claim(p_limit) in the schema cache" }) });
    expect(await resumeTick(before.d)).toEqual({ status: "failed" });
    expect(before.logged).toEqual([]);

    const none = harness({ claim: async () => undefined });
    expect(await resumeTick(none.d)).toEqual({ status: "failed" });
    expect(none.logged).toEqual([]);

    // Postgres's own words for the same thing.
    const older = harness({ claim: async () => ({ ok: false, error: "function public.app_agent_run_checkpoint_claim(integer) does not exist" }) });
    expect(await resumeTick(older.d)).toEqual({ status: "failed" });
    expect(older.logged).toEqual([]);

    const down = harness({ claim: async () => ({ ok: false, error: "connection refused" }) });
    expect(await resumeTick(down.d)).toEqual({ status: "failed" });
    expect(down.logged).toEqual([{ level: "warn", event: "cloud_run.resume_claim_failed", fields: { error: "connection refused" } }]);

    // Something else that is missing is a fault, not a database that is merely older: it is said, every time.
    for (const error of ['relation "public.agent_run_checkpoints" does not exist', "function private.agents_paused(uuid) does not exist", 'column r.resumes does not exist']) {
      const broken = harness({ claim: async () => ({ ok: false, error }) });
      expect(await resumeTick(broken.d)).toEqual({ status: "failed" });
      expect(broken.logged).toEqual([{ level: "warn", event: "cloud_run.resume_claim_failed", fields: { error } }]);
    }

    const threw = harness({
      claim: async () => {
        throw new Error("boom");
      },
    });
    expect(await resumeTick(threw.d)).toEqual({ status: "failed" });
  });

  it("is quiet when there is nothing to take up", async () => {
    const t = harness();
    expect(await resumeTick(t.d)).toEqual({ status: "ran", claimed: 0, resumed: 0, kept: 0, ended: 0, waiting: 0 });
    expect(t.logged).toEqual([]);
  });
});
