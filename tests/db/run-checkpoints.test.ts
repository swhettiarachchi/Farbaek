/**
 * Migration v111: a build's checkpoint, so the server that starts next can carry the same run on (stage 357, ADR 0359).
 * Only the server reads or writes one; a live run with one waiting is not taken for a stopped run; a checkpoint is
 * handed out under a lease, to one server at a time; and nothing is kept while AI work is paused or a workspace suspended.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { USERS, as, createOrg, createTestDb } from "./harness";

let db: PGlite;
let org: string;
let project: string;

const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => as(db, "service_role", null, async () => (await db.query<T>(sql, params)).rows);
const admin = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const asUser = <T>(uid: string, fn: () => Promise<T>) => as(db, "authenticated", uid, fn);
const H = (c: string) => c.repeat(64);

let seq = 0;
const step = (from: string, to: string, type: string) => ({ event_id: `e-${++seq}`, event_type: type, from, to });

async function approvedTask(title: string): Promise<string> {
  const id = (await q<{ id: string }>("select public.app_create_task($1, $2, $3, $4) as id", [org, USERS.alice, project, title]))[0]!.id;
  await q("select public.app_save_contract($1, $2, $3, $4, 0, 0, $5)", [
    id,
    USERS.alice,
    JSON.stringify({ schema: "farbaek.intent-contract/v1", version: 1 }),
    H("c"),
    JSON.stringify([step("RECEIVED", "CONTEXT_ASSEMBLED", "assemble_context"), step("CONTEXT_ASSEMBLED", "CONTRACT_DRAFTED", "draft_contract")]),
  ]);
  await q("select public.app_approve_contract($1, $2, 1, $3, 2, $4)", [id, USERS.alice, H("c"), JSON.stringify([step("CONTRACT_DRAFTED", "CONTRACT_APPROVED", "approve_contract")])]);
  return id;
}

async function liveRun(title: string): Promise<string> {
  const task = await approvedTask(title);
  const id = (await q<{ id: string }>("select public.app_start_agent_run($1, $2, $3, 'balanced', 'sandboxed', 1, $4, 900) as id", [org, USERS.alice, task, H("c")]))[0]!.id;
  await q("select public.app_update_agent_run($1, 'waiting', null, 3, 1200, 300, null, null, null, null)", [id]);
  return id;
}

const STATE = { v: 1, changes: [{ path: "README.md", kind: "edit", baseRevision: 1, content: "# Readme\nRun pnpm test.\n", reason: "Name the command." }], messages: [], spentUnits: 4, workedMs: 60_000, skills: [], kitTier: "core", designPass: false, theme: "light" };
const save = (run: string, state: unknown = STATE) => q("select public.app_agent_run_checkpoint_save($1, $2)", [run, JSON.stringify(state)]);
type Claimed = { run_id: string; org_id: string; started_by: string; effort: string; mode: string; contract_version: number; contract_sha256: string; cap_units: number | null; steps: number; resumes: number; state: typeof STATE; held: string | null };
const claim = (limit = 10) => q<Claimed>("select * from public.app_agent_run_checkpoint_claim($1)", [limit]);
const run = (id: string) => admin<{ status: string; resumes: number; ended_at: string | null; outcome: string | null }>("select status, resumes, ended_at, outcome from public.agent_runs where id = $1", [id]).then((r) => r[0]!);
const checkpoints = (id: string) => admin<{ lease_until: string | null }>("select lease_until from public.agent_run_checkpoints where run_id = $1", [id]);
/** Takes up and settles whatever earlier tests left, so each test sees only its own. */
const clear = () => admin("delete from public.agent_run_checkpoints");

beforeAll(async () => {
  db = await createTestDb();
  org = await createOrg(db, USERS.alice, "Alice Studio");
  project = (await q<{ id: string }>("select public.app_create_project($1, $2, 'Storefront', null, null) as id", [org, USERS.alice]))[0]!.id;
  await q("select public.app_import_files($1, $2, $3, 524288, 4194304, 26214400, 3000)", [project, USERS.alice, JSON.stringify([{ path: "README.md", content: "# Readme\n" }])]);
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe("saving a checkpoint", () => {
  it("writes down where a live run stands, and leaves it working, not waiting for anybody", async () => {
    const id = await liveRun("Saved");
    await save(id);
    expect(await checkpoints(id)).toEqual([{ lease_until: null }]);
    expect(await run(id)).toMatchObject({ status: "working", ended_at: null, resumes: 0 });
    // Saved again, it is the newer one that is kept.
    await save(id, { ...STATE, spentUnits: 9 });
    expect(await admin("select state->>'spentUnits' as spent from public.agent_run_checkpoints where run_id = $1", [id])).toEqual([{ spent: "9" }]);
  });

  it("is refused for a run that has ended, a run that isn't there, and anything that isn't a checkpoint's shape", async () => {
    const id = await liveRun("Ended");
    await q("select public.app_update_agent_run($1, 'cancelled', null, 0, 0, 0, null, 'Cancelled.', null, null)", [id]);
    await expect(save(id)).rejects.toThrow(/RUN_ENDED/);
    await expect(save("00000000-0000-4000-8000-000000000000")).rejects.toThrow(/NOT_FOUND/);
    const live = await liveRun("Shape");
    await expect(q("select public.app_agent_run_checkpoint_save($1, $2)", [live, JSON.stringify([1, 2])])).rejects.toThrow(/INVALID_REQUEST/);
    await expect(q("select public.app_agent_run_checkpoint_save($1, null)", [live])).rejects.toThrow(/INVALID_REQUEST/);
  });

  it("keeps nothing while AI work is paused, for the workspace or for everybody, or the workspace is suspended", async () => {
    const id = await liveRun("Paused");
    await admin("update public.organizations set agents_paused_at = now() where id = $1", [org]);
    await expect(save(id)).rejects.toThrow(/AGENTS_PAUSED/);
    await admin("update public.organizations set agents_paused_at = null where id = $1", [org]);
    await admin("update public.platform_flags set paused = true where key = 'ai_runs'");
    await expect(save(id)).rejects.toThrow(/AGENTS_PAUSED/);
    await admin("update public.platform_flags set paused = false where key = 'ai_runs'");
    await admin("update public.organizations set suspended_at = now() where id = $1", [org]);
    await expect(save(id)).rejects.toThrow(/WORKSPACE_SUSPENDED/);
    await admin("update public.organizations set suspended_at = null where id = $1", [org]);
    expect(await checkpoints(id)).toEqual([]);
  });
});

describe("taking a checkpoint up", () => {
  it("hands it out once, under a lease, with what the next server needs to carry the run on", async () => {
    await clear();
    const id = await liveRun("Claimed");
    await save(id);
    const first = await claim();
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ run_id: id, org_id: org, started_by: USERS.alice, effort: "balanced", mode: "sandboxed", contract_version: 1, contract_sha256: H("c"), cap_units: 900, steps: 3, resumes: 1, held: null });
    expect(first[0]!.state).toEqual(STATE);
    expect((await run(id)).resumes).toBe(1);
    // A second server asking a moment later gets nothing: the first one has it.
    expect(await claim()).toEqual([]);
    // If the first server never settles it, it is handed out again once the lease is over.
    await admin("update public.agent_run_checkpoints set lease_until = now() - interval '1 second' where run_id = $1", [id]);
    expect(await claim()).toMatchObject([{ run_id: id, resumes: 2 }]);
  });

  it("says when a run may not carry on: its workspace suspended, or AI work paused", async () => {
    await clear();
    const id = await liveRun("Held");
    await save(id);
    await admin("update public.organizations set agents_paused_at = now() where id = $1", [org]);
    expect(await claim()).toMatchObject([{ run_id: id, held: "pause" }]);
    await admin("update public.organizations set agents_paused_at = null, suspended_at = now() where id = $1", [org]);
    await admin("update public.agent_run_checkpoints set lease_until = null where run_id = $1", [id]);
    expect(await claim()).toMatchObject([{ run_id: id, held: "suspended" }]);
    await admin("update public.organizations set suspended_at = null where id = $1", [org]);
  });

  it("says the same of a run on its own, for the look a server takes once the run is in its list of live runs", async () => {
    const id = await liveRun("Held on its own");
    const held = async () => (await q<{ held: string | null }>("select public.app_agent_run_held($1) as held", [id]))[0]!.held;
    expect(await held()).toBeNull();
    await admin("update public.organizations set agents_paused_at = now() where id = $1", [org]);
    expect(await held()).toBe("pause");
    await admin("update public.organizations set agents_paused_at = null where id = $1", [org]);
    await admin("update public.platform_flags set paused = true where key = 'ai_runs'");
    expect(await held()).toBe("pause");
    await admin("update public.platform_flags set paused = false where key = 'ai_runs'");
    await admin("update public.organizations set suspended_at = now() where id = $1", [org]);
    expect(await held()).toBe("suspended");
    await admin("update public.organizations set suspended_at = null where id = $1", [org]);
    expect(await held()).toBeNull();
    // A run that isn't there is held by nothing: there is nothing to carry on either.
    expect((await q<{ held: string | null }>("select public.app_agent_run_held('00000000-0000-4000-8000-000000000000') as held"))[0]!.held).toBeNull();
  });

  it("drops the checkpoint of a run that ended some other way, and never hands one out for it", async () => {
    await clear();
    const id = await liveRun("Ended meanwhile");
    await save(id);
    await q("select public.app_update_agent_run($1, 'cancelled', null, 0, 0, 0, null, 'Cancelled.', null, null)", [id]);
    expect(await claim()).toEqual([]);
    expect(await checkpoints(id)).toEqual([]);
  });

  it("ends a run that keeps being handed out and never settled, so it can't hold its task for good", async () => {
    await clear();
    const id = await liveRun("Never settled");
    await save(id);
    for (let i = 1; i <= 5; i += 1) {
      expect(await claim()).toMatchObject([{ run_id: id, resumes: i }]);
      await admin("update public.agent_run_checkpoints set lease_until = now() - interval '1 second' where run_id = $1", [id]);
    }
    expect(await claim()).toEqual([]);
    expect(await run(id)).toMatchObject({ status: "interrupted", outcome: expect.stringMatching(/couldn't be carried on\. Start a new run\.$/) });
    expect(await checkpoints(id)).toEqual([]);
    expect(await admin("select payload->>'text' as text from public.agent_run_events where run_id = $1 order by id desc limit 1", [id])).toEqual([{ text: "Interrupted: the run couldn't be carried on after the restart." }]);
  });

  it("settling removes it, and settling twice is harmless", async () => {
    await clear();
    const id = await liveRun("Settled");
    await save(id);
    await q("select public.app_agent_run_checkpoint_settle($1)", [id]);
    await q("select public.app_agent_run_checkpoint_settle($1)", [id]);
    expect(await checkpoints(id)).toEqual([]);
    expect((await run(id)).status).toBe("working");
  });
});

describe("a run that stopped reporting", () => {
  it("is left alone while its checkpoint waits to be taken up, and found as before once that is six hours old", async () => {
    await clear();
    const waiting = await liveRun("Waiting for the next server");
    const gone = await liveRun("No checkpoint");
    await save(waiting);
    await admin("update public.agent_runs set updated_at = now() - interval '20 minutes' where id = any($1)", [[waiting, gone]]);
    await q("select public.app_interrupt_stale_agent_runs(now() - interval '3 minutes')");
    expect((await run(waiting)).status).toBe("working");
    expect(await run(gone)).toMatchObject({ status: "interrupted", outcome: expect.stringMatching(/won't continue/) });

    await admin("update public.agent_run_checkpoints set saved_at = now() - interval '7 hours' where run_id = $1", [waiting]);
    await q("select public.app_interrupt_stale_agent_runs(now() - interval '3 minutes')");
    expect((await run(waiting)).status).toBe("interrupted");
    expect(await checkpoints(waiting)).toEqual([]);
  });
});

describe("access", () => {
  it("nobody signed in reads a checkpoint or calls its functions, and the server's own key can't read the table directly", async () => {
    await clear();
    const id = await liveRun("Private");
    await save(id);
    await expect(asUser(USERS.alice, () => db.query("select * from public.agent_run_checkpoints"))).rejects.toThrow(/permission denied/);
    await expect(as(db, "anon", null, () => db.query("select * from public.agent_run_checkpoints"))).rejects.toThrow(/permission denied/);
    await expect(q("select * from public.agent_run_checkpoints")).rejects.toThrow(/permission denied/);
    await expect(asUser(USERS.alice, () => db.query("select public.app_agent_run_checkpoint_save($1, '{}'::jsonb)", [id]))).rejects.toThrow(/permission denied/);
    await expect(asUser(USERS.alice, () => db.query("select * from public.app_agent_run_checkpoint_claim(5)"))).rejects.toThrow(/permission denied/);
    await expect(asUser(USERS.alice, () => db.query("select public.app_agent_run_checkpoint_settle($1)", [id]))).rejects.toThrow(/permission denied/);
    await expect(asUser(USERS.alice, () => db.query("select public.app_agent_run_held($1)", [id]))).rejects.toThrow(/permission denied/);
    await expect(as(db, "anon", null, () => db.query("select public.app_agent_run_held($1)", [id]))).rejects.toThrow(/permission denied/);
    await expect(as(db, "anon", null, () => db.query("select * from public.app_agent_run_checkpoint_claim(5)"))).rejects.toThrow(/permission denied/);
    // The run itself is read by its workspace as before, with the new count.
    expect(await asUser(USERS.alice, async () => (await db.query("select resumes from public.agent_runs where id = $1", [id])).rows)).toEqual([{ resumes: 0 }]);
  });
});
