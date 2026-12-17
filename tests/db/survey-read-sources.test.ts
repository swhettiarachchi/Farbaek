/**
 * Migration v113: the scans an old plan or deed was read from, kept with the project (stage 360, ADR 0367). Members read them; only
 * the server keeps them, each scan's SHA-256 checked against its bytes, once each, within 3 MB a scan, 12 scans and 30 MB a project;
 * a contributor can remove them, all or by their hashes, and they go when the project is archived. SYNTHETIC bytes.
 */
import { createHash } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { USERS, as, createOrg, createTestDb } from "./harness";

let db: PGlite;
let org: string;
let otherOrg: string;
let project: string;

const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => as(db, "service_role", null, async () => (await db.query<T>(sql, params)).rows);
const scan = (bytes: Buffer, name = "old plan.jpg", mime = "image/jpeg", sha = createHash("sha256").update(bytes).digest("hex")) => ({ name, mime, sha256: sha, content: bytes.toString("base64") });
const keep = (scans: unknown[], actor: string = USERS.alice, orgId = org, projectId = project) =>
  q<{ n: number }>("select public.app_survey_keep_sources($1, $2, $3, $4::jsonb) as n", [orgId, actor, projectId, JSON.stringify(scans)]).then((r) => r[0]!.n);
const forget = (actor: string = USERS.alice, orgId = org) => q<{ n: number }>("select public.app_survey_forget_sources($1, $2, $3) as n", [orgId, actor, project]).then((r) => r[0]!.n);
const count = async () => Number((await q<{ n: string }>("select count(*) as n from public.survey_read_sources where project_id = $1", [project]))[0]!.n);
const newProject = async () => {
  const doc = JSON.stringify({ schema: 1, boundary: [], features: [], labelOffsets: {}, layers: {}, sheet: {}, settings: {}, surveyorUserId: null });
  return (await q<{ id: string }>("select public.app_survey_create_project($1, $2, 'Sample site', 'cadastral', 'LOCAL', true, $3::jsonb) as id", [org, USERS.alice, doc]))[0]!.id;
};

beforeAll(async () => {
  db = await createTestDb();
  org = await createOrg(db, USERS.alice, "Alice Surveys");
  otherOrg = await createOrg(db, USERS.bob, "Bob Surveys");
  project = await newProject();
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe("the scans an old plan was read from, kept with a plan", () => {
  it("keeps a read's scans, a photo and a PDF, which the workspace's members read and others don't", async () => {
    const pdf = Buffer.from("%PDF-1.7 a synthetic scan");
    expect(await keep([scan(Buffer.from("first scan")), scan(pdf, "deed.pdf", "application/pdf")])).toBe(2);
    const mine = await as(db, "authenticated", USERS.alice, async () => (await db.query<{ file_name: string; mime: string; size_bytes: number }>("select file_name, mime, size_bytes from public.survey_read_sources where project_id = $1 order by created_at, file_name", [project])).rows);
    expect(mine).toHaveLength(2);
    expect(mine).toContainEqual({ file_name: "old plan.jpg", mime: "image/jpeg", size_bytes: 10 });
    expect(mine).toContainEqual({ file_name: "deed.pdf", mime: "application/pdf", size_bytes: pdf.length });
    const theirs = await as(db, "authenticated", USERS.bob, async () => (await db.query("select id from public.survey_read_sources where project_id = $1", [project])).rows);
    expect(theirs).toEqual([]);
  });

  it("keeps a scan once, by the hash of its bytes, however often it is read", async () => {
    expect(await count()).toBe(2);
    expect(await keep([scan(Buffer.from("first scan"), "renamed.jpg")])).toBe(1);
    expect(await count()).toBe(2);
    // The name it was first kept under stands: the bytes are the same scan.
    const names = await q<{ file_name: string }>("select file_name from public.survey_read_sources where project_id = $1 and size_bytes = 10", [project]);
    expect(names).toEqual([{ file_name: "old plan.jpg" }]);
    // One audit line for the two scans kept, none for the repeat.
    const audit = await q<{ metadata: { scans: number } }>("select metadata from public.audit_events where action = 'survey.read_sources_kept' and target = $1", [project]);
    expect(audit.map((a) => a.metadata.scans)).toEqual([2]);
  });

  it("refuses bytes that don't match their SHA-256, a type that isn't a scan, a nameless one, too many at once, and a stranger", async () => {
    await expect(keep([scan(Buffer.from("x"), "a.jpg", "image/jpeg", "0".repeat(64))])).rejects.toThrow(/INVALID_REQUEST/);
    await expect(keep([scan(Buffer.from("x"), "a.svg", "image/svg+xml")])).rejects.toThrow(/INVALID_REQUEST/);
    await expect(keep([scan(Buffer.from("x"), "a.html", "text/html")])).rejects.toThrow(/INVALID_REQUEST/);
    await expect(keep([scan(Buffer.from("x"), "  ")])).rejects.toThrow(/INVALID_REQUEST/);
    await expect(keep([])).rejects.toThrow(/INVALID_REQUEST/);
    await expect(keep(Array.from({ length: 7 }, (_, i) => scan(Buffer.from(`p${i}`))))).rejects.toThrow(/INVALID_REQUEST/);
    // Another workspace's contributor, against this workspace's project and against their own workspace's name.
    await expect(keep([scan(Buffer.from("x"))], USERS.bob, org)).rejects.toThrow();
    await expect(keep([scan(Buffer.from("x"))], USERS.bob, otherOrg)).rejects.toThrow();
    expect(await count()).toBe(2);
  });

  it("keeps nothing of a read that would take the project past its 12 scans, and stays within its limit however often it's read", async () => {
    // Ten more make twelve.
    expect(await keep(Array.from({ length: 5 }, (_, i) => scan(Buffer.from(`a${i}`))))).toBe(5);
    expect(await keep(Array.from({ length: 5 }, (_, i) => scan(Buffer.from(`b${i}`))))).toBe(5);
    expect(await count()).toBe(12);
    // A thirteenth is refused whole, with the scan beside it that was already kept.
    await expect(keep([scan(Buffer.from("a0")), scan(Buffer.from("one too many"))])).rejects.toThrow(/QUOTA_EXCEEDED/);
    expect(await count()).toBe(12);
    // Scans already kept can be read again at the limit.
    expect(await keep([scan(Buffer.from("a0")), scan(Buffer.from("b4"))])).toBe(2);
  });

  it("lets a contributor remove a project's kept scans, and says how many there were", async () => {
    await expect(forget(USERS.bob, org)).rejects.toThrow();
    expect(await forget()).toBe(12);
    expect(await count()).toBe(0);
    expect(await forget()).toBe(0);
    const audit = await q<{ metadata: { scans: number } }>("select metadata from public.audit_events where action = 'survey.read_sources_removed' and target = $1", [project]);
    expect(audit.map((a) => a.metadata.scans)).toEqual([12]);
  });

  it("can't be written by a signed-in person or the public, only the server", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      await expect(as(db, role, USERS.alice, () => db.query("select public.app_survey_keep_sources($1, $2, $3, '[]'::jsonb)", [org, USERS.alice, project]))).rejects.toThrow(/permission denied/);
      await expect(as(db, role, USERS.alice, () => db.query("select public.app_survey_forget_sources($1, $2, $3)", [org, USERS.alice, project]))).rejects.toThrow(/permission denied/);
      await expect(as(db, role, USERS.alice, () => db.query("insert into public.survey_read_sources (org_id, project_id, sha256, file_name, mime, size_bytes, content, created_by) values ($1, $2, $3, 'x.jpg', 'image/jpeg', 1, 'eA==', $4)", [org, project, "a".repeat(64), USERS.alice]))).rejects.toThrow(/permission denied/);
    }
    await expect(as(db, "authenticated", USERS.alice, () => db.query("delete from public.survey_read_sources where project_id = $1", [project]))).rejects.toThrow(/permission denied/);
  });

  it("goes with its project when the project is deleted", async () => {
    const gone = await newProject();
    await keep([scan(Buffer.from("goes with it"))], USERS.alice, org, gone);
    // Nobody the app runs as can delete a project: this is the database's own owner, as when a workspace is deleted.
    await db.query("delete from public.survey_projects where id = $1", [gone]);
    expect(await q("select id from public.survey_read_sources where project_id = $1", [gone])).toEqual([]);
  });
});

describe("scans that are no longer wanted", () => {
  const sha = (text: string) => createHash("sha256").update(Buffer.from(text)).digest("hex");
  const forgetOnly = (only: string[], projectId = project) => q<{ n: number }>("select public.app_survey_forget_sources($1, $2, $3, $4::text[]) as n", [org, USERS.alice, projectId, only]).then((r) => r[0]!.n);

  it("removes only the scans named by their hashes, when told which", async () => {
    await keep([scan(Buffer.from("kept on the plan")), scan(Buffer.from("from a read that was discarded"))]);
    expect(await forgetOnly([sha("from a read that was discarded"), sha("never kept")])).toBe(1);
    const left = await q<{ sha256: string }>("select sha256 from public.survey_read_sources where project_id = $1", [project]);
    expect(left).toEqual([{ sha256: sha("kept on the plan") }]);
    // A list that names nothing, or isn't hashes, is refused: an empty list never means "all of them".
    await expect(forgetOnly([])).rejects.toThrow(/INVALID_REQUEST/);
    await expect(forgetOnly(["not a hash"])).rejects.toThrow(/INVALID_REQUEST/);
    expect(await count()).toBe(1);
  });

  it("removes a project's scans when the project is archived, in the same step", async () => {
    const going = await newProject();
    await keep([scan(Buffer.from("a deed")), scan(Buffer.from("an old plan"))], USERS.alice, org, going);
    await q("select public.app_survey_archive_project($1, $2, $3)", [org, USERS.alice, going]);
    expect(await q("select id from public.survey_read_sources where project_id = $1", [going])).toEqual([]);
    expect(await q<{ archived: boolean }>("select archived_at is not null as archived from public.survey_projects where id = $1", [going])).toEqual([{ archived: true }]);
    // Another project's scans are untouched, and so is a project that is only renamed.
    expect(await count()).toBe(1);
    await q("select public.app_survey_update_project($1, $2, $3, 'Sample site renamed', 'LOCAL', true)", [org, USERS.alice, project]);
    expect(await count()).toBe(1);
  });

  it("records a read that started no project, by the server only", async () => {
    await q("select public.app_survey_record_read_unfiled($1, $2, 'claude-test', 0, 2, 1)", [org, USERS.alice]);
    const audit = await q<{ target: string; metadata: Record<string, unknown> }>("select target, metadata from public.audit_events where action = 'survey.ai_drafted' and target = 'no project' and org_id = $1", [org]);
    expect(audit).toEqual([{ target: "no project", metadata: { operation: "survey_read", model: "claude-test", accepted: 0, dropped: 2, questions: 1, started: false } }]);
    await expect(q("select public.app_survey_record_read_unfiled($1, $2, 'Not A Model', 0, 0, 0)", [org, USERS.alice])).rejects.toThrow(/INVALID_MODEL/);
    await expect(q("select public.app_survey_record_read_unfiled($1, $2, 'claude-test', 0, 0, 0)", [org, USERS.bob])).rejects.toThrow();
    for (const role of ["anon", "authenticated"] as const) {
      await expect(as(db, role, USERS.alice, () => db.query("select public.app_survey_record_read_unfiled($1, $2, 'claude-test', 0, 0, 0)", [org, USERS.alice]))).rejects.toThrow(/permission denied/);
      await expect(as(db, role, USERS.alice, () => db.query("select public.app_survey_forget_sources($1, $2, $3, null)", [org, USERS.alice, project]))).rejects.toThrow(/permission denied/);
    }
  });
});
