import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

/**
 * Survey Studio writes (migration v93). Each call goes to an app_survey_*
 * function that only the service role can run; the function checks the
 * person's role again and writes the audit event. Callers check first too.
 */

export type SurveyResult<T> = { ok: true; value: T } | { ok: false; code: SurveyErrorCode; message: string };

export const SURVEY_MESSAGES = {
  FORBIDDEN: "Only owners, admins and members of this workspace can change survey projects.",
  WORKSPACE_SUSPENDED: "Farbaek has paused this workspace, so its survey projects can't change right now.",
  NOT_FOUND: "That survey project isn't in this workspace, or it has been archived.",
  PLAN_TYPE_NOT_AVAILABLE: "Only land survey (cadastral) plans can be made in this version of Survey Studio.",
  QUOTA_EXCEEDED: "This workspace has reached a Survey Studio limit (200 projects, 20,000 points or 5,000 versions per project).",
  POINT_CONFLICT: "Some point numbers are already in this project with different coordinates. An import never changes a point already there: give corrected points new numbers, or correct a point on the Points tab beside the drawing.",
  VERSION_CONFLICT: "Someone saved a newer version of this plan while you were working. Reload to see it, then make your change again.",
  NOT_THE_SURVEYOR: "Only the surveyor this plan names can approve it.",
  NO_SURVEYOR_PROFILE: "Enter your surveyor details before approving a plan.",
  ALREADY_APPROVED: "This version is already approved.",
  CRS_CHANGED: "The project's coordinate system changed while you were working. Reload, check it, and try again. Nothing was changed.",
  INVALID_REQUEST: "That request wasn't valid. Nothing was changed.",
  NO_CHANGE: "The point already has these values, so nothing was saved.",
  CORRECTIONS_NOT_READY: "Points can be corrected once Farbaek's database update v110 is applied. Meanwhile, import the corrected shot under a new number.",
  NOT_CONFIGURED: "Farbaek's server isn't set up to save changes yet. Write to support@farbaek.com.",
  FORMAT_NOT_READY: "This kind of file can be imported once Farbaek's database update v104 is applied. Upload the job's .sdr or a points CSV meanwhile.",
  PROFILES_NOT_READY: "Office profiles can be saved once Farbaek's database update v105 is applied. New plans start from your recent plans meanwhile.",
  UNKNOWN: "That didn't work, and nothing was changed. Try again in a moment.",
} as const;

export type SurveyErrorCode = keyof typeof SURVEY_MESSAGES;

export function surveyError(code: SurveyErrorCode): { ok: false; code: SurveyErrorCode; message: string } {
  return { ok: false, code, message: SURVEY_MESSAGES[code] };
}

/** The code a database error names, or UNKNOWN. POINT_CONFLICT carries the first point numbers after a colon. */
export function surveyErrorFrom(message: string): { ok: false; code: SurveyErrorCode; message: string } {
  // A format the database doesn't list yet (stage 242's Sokkia point list and DXF, before schema v104): said, not "try again".
  if (message.includes("survey_sources_format_check")) return surveyError("FORMAT_NOT_READY");
  // Office profiles before schema v105 (stage 248): the functions aren't there yet.
  if (message.includes("app_survey_profile_")) return surveyError("PROFILES_NOT_READY");
  // Corrections before schema v110 (stage 345): the function isn't there yet.
  if (message.includes("app_survey_correct_point")) return surveyError("CORRECTIONS_NOT_READY");
  const code = (Object.keys(SURVEY_MESSAGES) as SurveyErrorCode[]).find((c) => message.includes(c)) ?? "UNKNOWN";
  if (code === "POINT_CONFLICT") {
    const ids = /POINT_CONFLICT: ([^\n]+)/.exec(message)?.[1]?.slice(0, 120);
    return { ok: false, code, message: ids ? `${SURVEY_MESSAGES.POINT_CONFLICT} Points: ${ids}.` : SURVEY_MESSAGES.POINT_CONFLICT };
  }
  return surveyError(code);
}

async function rpc<T>(admin: SupabaseClient, fn: string, args: Record<string, unknown>, schema: z.ZodType<T>): Promise<SurveyResult<T>> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) return surveyErrorFrom(error.message);
  const parsed = schema.safeParse(data);
  return parsed.success ? { ok: true, value: parsed.data } : surveyError("UNKNOWN");
}

export interface Actor {
  orgId: string;
  userId: string;
}

export const surveyStore = {
  createProject: (admin: SupabaseClient, a: Actor, i: { name: string; planType: string; crsId: string; confirm: boolean; document: unknown }) =>
    rpc(admin, "app_survey_create_project", { p_org: a.orgId, p_actor: a.userId, p_name: i.name, p_plan_type: i.planType, p_crs: i.crsId, p_confirm: i.confirm, p_document: i.document }, z.string().uuid()),
  updateProject: (admin: SupabaseClient, a: Actor, i: { projectId: string; name: string; crsId: string; confirm: boolean }) =>
    rpc(admin, "app_survey_update_project", { p_org: a.orgId, p_actor: a.userId, p_project: i.projectId, p_name: i.name, p_crs: i.crsId, p_confirm: i.confirm }, z.unknown()),
  importPoints: (admin: SupabaseClient, a: Actor, i: { projectId: string; fileName: string; format: string; content: string; settings: unknown; points: unknown[] }) =>
    rpc(admin, "app_survey_import", { p_org: a.orgId, p_actor: a.userId, p_project: i.projectId, p_file_name: i.fileName, p_format: i.format, p_content: i.content, p_settings: i.settings, p_points: i.points }, z.object({ source_id: z.string(), added: z.number(), skipped: z.number() })),
  saveDrawing: (admin: SupabaseClient, a: Actor, i: { projectId: string; baseVersion: number; document: unknown; note: string | null }) =>
    rpc(admin, "app_survey_save_drawing", { p_org: a.orgId, p_actor: a.userId, p_project: i.projectId, p_base_version: i.baseVersion, p_document: i.document, p_note: i.note }, z.number().int()),
  setProfile: (admin: SupabaseClient, a: Actor, i: { fullName: string; designation: string; registration: string; address: string; contact: string }) =>
    rpc(admin, "app_survey_set_profile", { p_org: a.orgId, p_actor: a.userId, p_full_name: i.fullName, p_designation: i.designation, p_registration: i.registration, p_address: i.address, p_contact: i.contact }, z.unknown()),
  approve: (admin: SupabaseClient, a: Actor, i: { projectId: string; version: number; crsId: string; sha256: string }) =>
    rpc(admin, "app_survey_approve", { p_org: a.orgId, p_actor: a.userId, p_project: i.projectId, p_version: i.version, p_crs: i.crsId, p_content_sha256: i.sha256 }, z.string().uuid()),
  recordExport: (admin: SupabaseClient, a: Actor, i: { projectId: string; version: number; kind: string; sha256: string; size: number; options: unknown }) =>
    rpc(admin, "app_survey_record_export", { p_org: a.orgId, p_actor: a.userId, p_project: i.projectId, p_version: i.version, p_kind: i.kind, p_sha256: i.sha256, p_size: i.size, p_options: i.options }, z.string().uuid()),
  /** Office profiles (v105, ADR 0256): a new one (profileId null) or a new version from the one the surveyor started from. */
  saveOfficeProfile: (admin: SupabaseClient, a: Actor, i: { profileId: string | null; baseVersion: number | null; name: string; body: unknown }) =>
    rpc(admin, "app_survey_profile_save", { p_org: a.orgId, p_actor: a.userId, p_profile: i.profileId, p_base_version: i.baseVersion, p_name: i.name, p_body: i.body }, z.array(z.object({ id: z.string().uuid(), version: z.number().int() })).length(1).transform((r) => r[0]!)),
  archiveOfficeProfile: (admin: SupabaseClient, a: Actor, profileId: string) => rpc(admin, "app_survey_profile_archive", { p_org: a.orgId, p_actor: a.userId, p_profile: profileId }, z.unknown()),
  /** Remembers the profile a plan was generated with, or (null) forgets the surveyor's choice when they chose none. */
  chooseOfficeProfile: (admin: SupabaseClient, a: Actor, profileId: string | null) => rpc(admin, "app_survey_profile_choose", { p_org: a.orgId, p_actor: a.userId, p_profile: profileId }, z.unknown()),
  /** AutoSurvey's jobs (v102, ADR 0239): one Generate Plan run, its stages, and its end. */
  jobStart: (admin: SupabaseClient, a: Actor, i: { projectId: string; stages: unknown }) => rpc(admin, "app_survey_job_start", { p_org: a.orgId, p_actor: a.userId, p_project: i.projectId, p_kind: "generate", p_stages: i.stages }, z.string().uuid()),
  jobUpdate: (admin: SupabaseClient, orgId: string, i: { jobId: string; stages: unknown; state: "running" | "done" | "failed" | "interrupted"; result: unknown }) =>
    rpc(admin, "app_survey_job_update", { p_org: orgId, p_job: i.jobId, p_stages: i.stages, p_state: i.state, p_result: i.result }, z.unknown()),
  /** One read's sketch photos, kept with the project (v103, ADR 0240). */
  keepSketches: (admin: SupabaseClient, a: Actor, i: { projectId: string; readAt: string; photos: { name: string; mime: string; sha256: string; content: string }[] }) =>
    rpc(admin, "app_survey_keep_sketches", { p_org: a.orgId, p_actor: a.userId, p_project: i.projectId, p_read_at: i.readAt, p_photos: i.photos }, z.number().int()),
  /** The scans an old plan or deed was read from, kept with the project once each (v113, ADR 0367). */
  keepSources: (admin: SupabaseClient, a: Actor, i: { projectId: string; sources: { name: string; mime: string; sha256: string; content: string }[] }) =>
    rpc(admin, "app_survey_keep_sources", { p_org: a.orgId, p_actor: a.userId, p_project: i.projectId, p_sources: i.sources }, z.number().int()),
  /** Every kept scan of one project, removed: what was read from them stays on the plan. */
  /** Every kept scan of a project, or only the ones named by their hashes. */
  forgetSources: (admin: SupabaseClient, a: Actor, projectId: string, only?: readonly string[]) => rpc(admin, "app_survey_forget_sources", { p_org: a.orgId, p_actor: a.userId, p_project: projectId, p_only: only ? [...only] : null }, z.number().int()),
  /** A correction to one surveyed point, or back to its field values (v110, stage 345): kept beside the point, never over it. */
  correctPoint: (admin: SupabaseClient, a: Actor, i: { projectId: string; point: string; e: number | null; n: number | null; z: number | null; code: string | null; reason: string; restore: boolean }) =>
    rpc(admin, "app_survey_correct_point", { p_org: a.orgId, p_actor: a.userId, p_project: i.projectId, p_point: i.point, p_e: i.e, p_n: i.n, p_z: i.z, p_code: i.code, p_reason: i.reason, p_restore: i.restore }, z.string().uuid()),
  archive: (admin: SupabaseClient, a: Actor, projectId: string) => rpc(admin, "app_survey_archive_project", { p_org: a.orgId, p_actor: a.userId, p_project: projectId }, z.unknown()),
};
