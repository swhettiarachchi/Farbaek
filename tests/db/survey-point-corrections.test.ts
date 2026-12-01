/**
 * Migration v110: audited corrections to surveyed points (stage 345, ADR 0347). A surveyed point's row never changes; a correction is a
 * row of its own beside it, written only by app_survey_correct_point, which checks the role again and audits it. Members read them.
 * All coordinates are SYNTHETIC.
 */
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { USERS, as, createOrg, createTestDb } from "./harness";

let db: PGlite;
let org: string;
let otherOrg: string;
let project: string;
let otherProject: string;
let point: string;
let otherPoint: string;

const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => as(db, "service_role", null, async () => (await db.query<T>(sql, params)).rows);
const su = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const doc = JSON.stringify({ schema: 1, boundary: [], features: [], labelOffsets: {}, layers: {}, sheet: {}, settings: {}, surveyorUserId: null });
const create = (orgId: string, actor: string) => q<{ id: string }>("select public.app_survey_create_project($1, $2, 'Sample site', 'cadastral', 'EPSG:5235', true, $3::jsonb) as id", [orgId, actor, doc]).then((r) => r[0]!.id);
const pointsJson = JSON.stringify([
  { point_id: "1", e: 450000.0, n: 700000.0, z: 12.5, code: "CP", line: 1 },
  { point_id: "2", e: 450020.0, n: 700000.0, z: null, code: "CP", line: 2 },
]);
const importPoints = (orgId: string, actor: string, projectId: string) =>
  q("select public.app_survey_import($1, $2, $3, 'pts.csv', 'delimited', 'synthetic', $5::jsonb, $4::jsonb)", [orgId, actor, projectId, pointsJson, JSON.stringify({ crs: "EPSG:5235" })]);
const correct = (o: { actor?: string; orgId?: string; projectId?: string; pointId?: string; e?: number | null; n?: number | null; z?: number | null; code?: string | null; reason?: string; restore?: boolean }) =>
  q<{ id: string }>("select public.app_survey_correct_point($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) as id", [
    o.orgId ?? org,
    o.actor ?? USERS.alice,
    o.projectId ?? project,
    o.pointId ?? point,
    o.e === undefined ? 450000.03 : o.e,
    o.n === undefined ? 700000.0 : o.n,
    o.z === undefined ? 12.5 : o.z,
    o.code === undefined ? "CP" : o.code,
    o.reason ?? "Easting mistyped in the field book",
    o.restore ?? false,
  ]).then((r) => r[0]!.id);
const corrections = () => su<{ e: number; n: number; z: number | null; code: string | null; was_e: number; was_z: number | null; restores: boolean; reason: string; corrected_by: string }>("select e::float8 as e, n::float8 as n, z::float8 as z, code, was_e::float8 as was_e, was_z::float8 as was_z, restores, reason, corrected_by from public.survey_point_corrections where point_row = $1 order by created_at, id", [point]);

beforeAll(async () => {
  db = await createTestDb();
  org = await createOrg(db, USERS.alice, "Alice Surveys");
  otherOrg = await createOrg(db, USERS.bob, "Bob Surveys");
  project = await create(org, USERS.alice);
  otherProject = await create(otherOrg, USERS.bob);
  await importPoints(org, USERS.alice, project);
  await importPoints(otherOrg, USERS.bob, otherProject);
  point = (await su<{ id: string }>("select id from public.survey_points where project_id = $1 and point_id = '1'", [project]))[0]!.id;
  otherPoint = (await su<{ id: string }>("select id from public.survey_points where project_id = $1 and point_id = '1'", [otherProject]))[0]!.id;
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe("a correction to a surveyed point (v110)", () => {
  it("is kept beside the point, with what it was before, why, who and an audit event; the point's own row never changes", async () => {
    await correct({});
    expect(await corrections()).toEqual([{ e: 450000.03, n: 700000, z: 12.5, code: "CP", was_e: 450000, was_z: 12.5, restores: false, reason: "Easting mistyped in the field book", corrected_by: USERS.alice }]);
    // A second correction starts from the first.
    await correct({ e: 450000.04, z: 12.45, reason: "Target height was 1.55, not 1.50" });
    const [, second] = await corrections();
    expect(second).toMatchObject({ e: 450000.04, was_e: 450000.03, z: 12.45, was_z: 12.5 });
    const [row] = await su<{ e: number; z: number }>("select e::float8 as e, z::float8 as z from public.survey_points where id = $1", [point]);
    expect(row).toEqual({ e: 450000, z: 12.5 });
    const events = await su<{ metadata: Record<string, unknown> }>("select metadata from public.audit_events where org_id = $1 and action = 'survey.point_corrected' order by id", [org]);
    expect(events).toHaveLength(2);
    expect(events[0]!.metadata).toMatchObject({ point: "1", restores: false, reason: "Easting mistyped in the field book" });
  });

  it("goes back to the field values, as a correction of its own", async () => {
    await correct({ restore: true, e: null, n: null, z: null, code: null, reason: "Checked in the field: the book was right" });
    const last = (await corrections()).at(-1)!;
    expect(last).toMatchObject({ e: 450000, n: 700000, z: 12.5, code: "CP", was_e: 450000.04, restores: true });
    // Nothing to put back now, and a correction to the same values changes nothing.
    await expect(correct({ restore: true, reason: "Again" })).rejects.toThrow(/NO_CHANGE/);
    await expect(correct({ e: 450000.0, z: 12.5, reason: "Same values" })).rejects.toThrow(/NO_CHANGE/);
  });

  it("refuses another workspace's point, a viewer, a short reason, missing coordinates and an archived project", async () => {
    await expect(correct({ pointId: otherPoint })).rejects.toThrow(/NOT_FOUND/);
    await expect(correct({ actor: USERS.bob })).rejects.toThrow(/FORBIDDEN/);
    await su("insert into public.organization_members (org_id, user_id, role) values ($1, $2, 'viewer')", [org, USERS.bob]);
    await expect(correct({ actor: USERS.bob })).rejects.toThrow(/FORBIDDEN/);
    await su("delete from public.organization_members where org_id = $1 and user_id = $2", [org, USERS.bob]);
    await expect(correct({ reason: "no" })).rejects.toThrow(/INVALID_REQUEST/);
    await expect(correct({ e: null })).rejects.toThrow(/INVALID_REQUEST/);
    await expect(correct({ e: 1e9 })).rejects.toThrow();
  });

  it("lets members read their own corrections, and nobody write one but the function", async () => {
    const mine = await as(db, "authenticated", USERS.alice, async () => (await db.query("select id from public.survey_point_corrections")).rows);
    expect(mine.length).toBeGreaterThan(0);
    const theirs = await as(db, "authenticated", USERS.bob, async () => (await db.query("select id from public.survey_point_corrections")).rows);
    expect(theirs).toEqual([]);
    await as(db, "authenticated", USERS.alice, async () => {
      await expect(db.query("insert into public.survey_point_corrections (project_id, org_id, point_row, e, n, was_e, was_n, reason) values ($1, $2, $3, 1, 2, 1, 2, 'made up')", [project, org, point])).rejects.toThrow(/permission denied/);
      await expect(db.query("update public.survey_point_corrections set e = 1")).rejects.toThrow(/permission denied/);
      await expect(db.query("delete from public.survey_point_corrections")).rejects.toThrow(/permission denied/);
      await expect(db.query("select public.app_survey_correct_point($1, $2, $3, $4, 1, 2, null, null, 'by hand', false)", [org, USERS.alice, project, point])).rejects.toThrow(/permission denied/);
    });
  });

  it("leaves an import of the original file as it was: the field values are the row's, so nothing conflicts", async () => {
    await correct({ e: 450000.05, reason: "Easting mistyped again" });
    const r = await importPoints(org, USERS.alice, project);
    expect(r[0]).toBeDefined();
    const [count] = await su<{ n: number }>("select count(*)::int as n from public.survey_points where project_id = $1", [project]);
    expect(count?.n).toBe(2);
  });

  it("passes the read-back the owner runs on production after applying it", async () => {
    const script = readFileSync(join(process.cwd(), "scripts/vps/check-migrations.ps1"), "utf8");
    const line = script.split(/\r?\n/).find((l) => l.startsWith("union all select 'v110 "));
    expect(line).toBeDefined();
    const [row] = await su<{ ok: boolean }>(`select ${line!.replace(/^union all select '[^']+', /, "").replace(/;$/, "")} as ok`);
    expect(row?.ok).toBe(true);
  });

  it("takes no more corrections once the project is archived", async () => {
    await q("select public.app_survey_archive_project($1, $2, $3)", [org, USERS.alice, project]);
    await expect(correct({ e: 450000.06, reason: "After archiving" })).rejects.toThrow(/NOT_FOUND/);
  });
});
