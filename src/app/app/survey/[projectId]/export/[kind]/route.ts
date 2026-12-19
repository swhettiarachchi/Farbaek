import { createHash } from "node:crypto";
import { unstable_rethrow } from "next/navigation";
import { blockOutSheet, readDivision } from "@/core/survey/blockout";
import { crsById } from "@/core/survey/crs";
import { withConstructed } from "@/core/survey/construct";
import { writeDxf } from "@/core/survey/export/dxf";
import { pointsCsv, surveyGeoJson } from "@/core/survey/export/points";
import { reportPages } from "@/core/survey/export/report";
import { lotScheduleCsv } from "@/core/survey/export/schedule";
import { pageName, sheetSvg } from "@/core/survey/export/svg";
import { SURVEY_MODE_COOKIE, parseMode } from "@/core/survey/modes";
import type { Finding } from "@/core/survey/qc";
import { copyPrints, markedCopy } from "@/core/survey/sheet/marked-copy";
import { pdfHref, printBlockers } from "@/core/survey/sheet/print-ready";
import { buildPlan } from "@/core/survey/view";
import { SRI_LANKA_CADASTRAL_V1 } from "@/core/survey/sheet/template";
import { log } from "@/server/observability/log";
import { createSupabaseAdminClient } from "@/server/supabase/admin";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { alreadyRecorded, exportCacheKey, keepExport, keptExport, makeOnce, type KeptExport } from "@/server/survey/export-cache";
import { refusal, wantsPage, type RefusalMore } from "@/server/survey/export-refusal";
import { renderPdf, sheetFontsBase64 } from "@/server/survey/pdf";
import { planInputFor } from "@/server/survey/present";
import { loadSurveyProject, type SurveyProjectData } from "@/server/survey/read";
import { reportInputFor } from "@/server/survey/report";
import { SAMPLE_PROJECT_ID, sampleProject } from "@/server/survey/sample";
import { SURVEY_MESSAGES, surveyStore } from "@/server/survey/store";
import { loadAppContext } from "@/server/workspace/context";

/**
 * GET /app/survey/<project>/export/<pdf|svg|dxf|csv|geojson|lots|blockout|report>[?version=N][&inline=1][&page=N][&division=<json>][&unfinished=1]
 *
 * A plan with a check still open is made into a PDF only when it is asked for as an unfinished copy (stage 369, ADR 0378), and then every
 * page is marked "Not finished" here, from the checks as this server finds them: the browser can't ask for the sheet without its mark.
 * The record of the file says it was one. Every other kind waits for the checks as before: a mark could be taken off a drawing file.
 *
 * The SVG (stage 359, ADR 0362) is one page of the plan's sheet, the first unless `page` names another: the same scene the PDF prints,
 * held back by the same checks, and always a download, never shown in the app's own pages.
 *
 * The checks and sources report (report.ts, ADR 0245) is made for any version, held back by nothing: it says what holds the plan back.
 *
 * A block-out plan (blockout.ts) is worked out again here from the version and the surveyor's choices in `division`, never from
 * figures the browser computed, and is recorded as a PDF with what it holds in its options.
 *
 * Builds the file from one drawing version, the immutable points and the
 * tested engine, records it (kind, version, SHA-256, size) in the project's
 * audit trail, then sends it. Members only: the project is read as the
 * signed-in person, through row level security. A plan with a check that
 * blocks export is refused with the reasons, or printed as a marked copy when
 * that was asked for, never printed half-right as if it were finished. If the
 * export can't be recorded, it isn't sent.
 *
 * A plan printed in one press (stage 362, ADR 0370):
 *
 * - The sheet's files (PDF, SVG, DXF) are kept in the server's memory once made (export-cache.ts), under a key of everything that
 *   decides their bytes, so opening one again doesn't draw the sheet again. The project is read as the signed-in person on every
 *   request before a kept file is looked for.
 * - A file is recorded the first time it is made for the project: the same version, kind and SHA-256 isn't written again on every
 *   open. What the record's function refuses (a paused workspace, an archived project) is refused here first, so a file that needs
 *   no new record is held to the same rules.
 * - The plan's PDF asked to be shown in place (`inline=1`) says the app itself may frame it, so Print can open the print window from
 *   a hidden frame. Every other answer here, each refusal included, says nobody may frame it.
 * - A refusal is a page a person can read when their browser was sent here, and the plain sentence for a program (export-refusal.ts).
 */

const KINDS = {
  pdf: { type: "application/pdf", ext: "pdf" },
  // One page of the plan's sheet as a vector drawing: recorded with the plan's PDFs, with what it holds in its options.
  svg: { type: "image/svg+xml; charset=utf-8", ext: "svg" },
  dxf: { type: "application/dxf", ext: "dxf" },
  csv: { type: "text/csv; charset=utf-8", ext: "csv" },
  geojson: { type: "application/geo+json", ext: "geojson" },
  // The lot schedule: a CSV, recorded as one with what it holds in its options.
  lots: { type: "text/csv; charset=utf-8", ext: "csv" },
  // A block-out plan of one lot's division: a PDF, recorded as one with what it holds in its options.
  blockout: { type: "application/pdf", ext: "pdf" },
  // The version's checks and where everything on it came from: a PDF, recorded as one with what it holds in its options.
  report: { type: "application/pdf", ext: "pdf" },
} as const;
type Kind = keyof typeof KINDS;

/**
 * The files kept once made: the sheet's own, which are the slow ones (the drawing is composed, then written). Each is decided wholly
 * by what its key covers. The report isn't kept: it carries the moment it was made.
 */
const KEPT: ReadonlySet<Kind> = new Set<Kind>(["pdf", "svg", "dxf"]);

/** A file, or why there isn't one: plain data, so several requests waiting on one making can each be answered. */
type Made = { file: KeptExport } | { status: number; text: string; stops?: readonly Finding[] };

/** A file name of plain ASCII letters, digits and hyphens. */
function fileStem(data: SurveyProjectData, approved: boolean, unfinished = false): string {
  const base = (data.drawing.document.sheet.planNumber.trim() || data.project.name).normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "survey-plan";
  return `${base}-v${data.drawing.version}${unfinished ? "-not-finished" : approved ? "" : "-draft"}`;
}

export async function GET(request: Request, { params }: { params: Promise<{ projectId: string; kind: string }> }) {
  const asPage = wantsPage(request);
  try {
    return await answer(request, await params, asPage);
  } catch (error) {
    // A redirect to sign-in is Next's own to carry out.
    unstable_rethrow(error);
    log("error", "survey.export_failed", { error });
    return refusal(asPage, 500, "Something went wrong while the file was being made. Try again in a moment.");
  }
}

async function answer(request: Request, { projectId, kind: rawKind }: { projectId: string; kind: string }, asPage: boolean): Promise<Response> {
  // Where a refusal's page leads back to: the plan, once the project is known to be this person's to open.
  const known: { back?: RefusalMore["back"] } = {};
  const no = (status: number, text: string, more: RefusalMore = {}) => refusal(asPage, status, text, { ...(known.back ? { back: known.back } : {}), ...more });

  if (!Object.hasOwn(KINDS, rawKind)) return no(404, "There's no such export.");
  const kind = rawKind as Kind;
  const url = new URL(request.url);
  const versionParam = url.searchParams.get("version");
  const version = versionParam === null ? undefined : Number(versionParam);
  if (version !== undefined && (!Number.isInteger(version) || version < 1)) return no(400, "That version number isn't valid.");
  const pageParam = url.searchParams.get("page");
  const pageNo = pageParam === null ? 1 : Number(pageParam);
  if (!Number.isInteger(pageNo) || pageNo < 1) return no(400, "That page number isn't valid.");

  const ctx = await loadAppContext();
  if (!ctx?.current) return no(404, "There's no such survey project.");
  const sample = projectId === SAMPLE_PROJECT_ID;
  let loaded: SurveyProjectData | null;
  if (sample) loaded = sampleProject();
  else if (ctx.mode === "demo") loaded = null;
  else {
    const client = await createSupabaseServerClient();
    loaded = client ? await loadSurveyProject(client, ctx.current.id, projectId, version) : null;
  }
  if (!loaded) return no(404, "There's no such survey project, or it isn't in this workspace.");
  const data = loaded;
  const userId = ctx.user.id;
  const orgId = ctx.current.id;
  const base = `/app/survey/${sample ? SAMPLE_PROJECT_ID : data.project.id}`;
  known.back = { href: `${base}?step=plan`, label: "Back to the plan" };

  // What the record's own function refuses, refused before anything is made: so a file that needs no new record (below) is held to
  // the same rules as one that does. Membership is the read above, made as the signed-in person.
  if (!sample) {
    if (ctx.current.suspension) return no(403, SURVEY_MESSAGES.WORKSPACE_SUSPENDED);
    if (data.project.archivedAt) return no(404, SURVEY_MESSAGES.NOT_FOUND);
  }

  const input = await planInputFor(data);
  const approved = input.approval !== null;
  const divisionAsked = kind === "blockout" ? url.searchParams.get("division") : null;
  // Only the plan's PDF can be an unfinished copy, and only when it is asked for once and plainly.
  const copyAsked = kind === "pdf" && url.searchParams.getAll("unfinished").length === 1 && url.searchParams.get("unfinished") === "1";
  const recordKind = kind === "lots" ? "csv" : kind === "blockout" || kind === "report" || kind === "svg" ? "pdf" : kind;
  // Everything that decides the file's bytes (export-cache.ts says why each part is there). Worked out after the project was read as
  // this person, and only ever used to find a file this same request would have made.
  const key = KEPT.has(kind)
    ? exportCacheKey({
        orgId,
        projectId: data.project.id,
        projectName: data.project.name,
        kind,
        page: kind === "svg" ? pageNo : 1,
        division: divisionAsked,
        unfinished: copyAsked,
        version: data.drawing.version,
        readable: data.drawing.readable,
        createdAt: data.drawing.createdAt,
        document: data.drawing.document,
        points: data.points,
        corrections: data.corrections,
        crsId: input.crsId,
        crsConfirmation: input.crsConfirmation,
        surveyor: input.surveyor,
        approval: input.approval,
        pointsFromOldPlan: input.pointsFromOldPlan === true,
      })
    : null;

  const build = async (): Promise<Made> => {
    const view = buildPlan(input);
    // The CSV is every point as it is now: as imported, or as corrected by hand (stage 345). The GeoJSON waits for checks on the coordinates and the parcel;
    // the PDF and DXF also wait for the sheet's.
    const blockers = kind === "csv" || kind === "report" ? [] : kind === "geojson" || kind === "lots" || kind === "blockout" ? view.blocksData : view.blocksExport;
    // An unfinished copy: the sheet as it is, with the mark on every page. A sheet with nothing on it isn't one, nor is a version whose
    // settings can't be read, which would print as a plan that isn't there.
    const marked = copyAsked && data.drawing.readable && blockers.length > 0 && copyPrints(blockers) ? blockers : null;
    // Approval waits for every check that marks a print. One given before that was so isn't printed on a copy that says not to sign it.
    const sheet = marked && input.approval ? buildPlan({ ...input, approval: null }).sheet : view.sheet;
    if (blockers.length > 0 && !marked) {
      return { status: 409, text: `This plan can't be exported yet:\n${blockers.map((f) => `- ${f.message} ${f.action}`).join("\n")}`, stops: blockers };
    }

    const status = input.approval
      ? `Approved in Farbaek by ${input.approval.by} on ${input.approval.at}, version ${data.drawing.version}. Approval records a review; the signed print certifies the plan.`
      : `DRAFT, version ${data.drawing.version}. Not certified: the plan is certified only by the licensed surveyor's signature on the printed sheet.`;
    const crsStatus = input.crsConfirmation ? `Coordinate system: ${input.crsConfirmation}.` : "Coordinate system: not confirmed by a person.";
    let body: Buffer;
    let blockOutOptions: Record<string, unknown> | null = null;
    let svgPage: { n: number; of: number; name: string } | null = null;
    if (kind === "svg") {
      const pages = view.sheet.pages;
      const page = pages[pageNo - 1];
      if (!page) return { status: 404, text: pages.length === 1 ? "This plan's sheet has one page." : `This plan's sheet has ${pages.length} pages.` };
      svgPage = { n: pageNo, of: pages.length, name: pageName(pages, pageNo - 1) };
      const plan = data.drawing.document.sheet.planNumber.trim() || data.project.name;
      body = Buffer.from(sheetSvg(page, { title: `${plan} (version ${data.drawing.version})${pages.length > 1 ? `, ${svgPage.name.toLowerCase()}` : ""}`, description: `${status} ${crsStatus}` }, { fonts: sheetFontsBase64() }), "utf8");
    } else if (kind === "blockout") {
      const division = readDivision(divisionAsked);
      if (!division) return { status: 400, text: "That division can't be read. Open the Lots step and choose the division again." };
      const made = blockOutSheet({ template: SRI_LANKA_CADASTRAL_V1, crs: crsById(input.crsId), crsConfirmation: input.crsConfirmation, surveyor: input.surveyor, version: data.drawing.version }, data.drawing.document, withConstructed(data.points, data.drawing.document), division);
      if (!made.ok) return { status: 409, text: made.error };
      const stops = made.sheet.findings.filter((f) => f.blocks.includes("export"));
      if (stops.length > 0) return { status: 409, text: `This block-out plan can't be printed yet:\n${stops.map((f) => `- ${f.message} ${f.action}`).join("\n")}` };
      body = await renderPdf(made.sheet.pages, {
        title: `Block-out plan of lot ${made.lot.label}${made.lot.sup} (from version ${data.drawing.version})`,
        subject: "Planned sub division, not yet surveyed; not certified",
        createdAt: new Date(data.drawing.createdAt),
      }, { planPages: true });
      // The choices that made it, so the record says what was printed (the options column holds 4 KB: a long one keeps only its SHA-256).
      const asked = JSON.stringify(division);
      blockOutOptions = { content: "blockout", lot: made.lot.id, scale: made.sheet.scale, paper: made.sheet.paper, engine: made.result.engine, divisionSha256: createHash("sha256").update(asked).digest("hex"), ...(asked.length <= 2000 ? { division } : {}) };
    } else if (kind === "report") {
      // A version whose settings can't be read shows defaults on screen; a report of those defaults would describe a plan that isn't there.
      if (!data.drawing.readable) return { status: 409, text: "This version's saved settings couldn't be read, so there's no report of it. Save a new version to replace it." };
      const now = new Date();
      body = await renderPdf(reportPages(reportInputFor(data, input, view, now)), {
        title: `Checks and sources report: ${data.project.name} (version ${data.drawing.version})`,
        subject: "The checks on one version of a survey plan and where everything on it came from; certifies nothing",
        createdAt: now,
      });
    } else if (kind === "pdf") {
      body = await renderPdf(marked ? markedCopy(sheet.pages, marked.length) : sheet.pages, {
        title: `${data.drawing.document.sheet.planNumber.trim() || data.project.name} (version ${data.drawing.version}${marked ? ", not finished" : ""})`,
        subject: marked ? `Not finished: ${marked.length === 1 ? "1 check is" : `${marked.length} checks are`} still open. For checking only, not certified` : input.approval ? `Approved in Farbaek by ${input.approval.by} on ${input.approval.at}` : "Draft survey plan, not certified",
        createdAt: new Date(data.drawing.createdAt),
      }, { planPages: true });
    } else if (kind === "dxf") {
      body = Buffer.from(writeDxf({ document: data.drawing.document, points: withConstructed(data.points, data.drawing.document), lots: view.lots, crs: view.crs, scale: view.sheet.scale ?? 500, projectName: data.project.name, status: `${status} ${crsStatus}` }), "ascii");
    } else if (kind === "csv") {
      body = Buffer.from(pointsCsv(data.points), "utf8");
    } else if (kind === "lots") {
      body = Buffer.from(lotScheduleCsv(view.lots, data.drawing.document.settings.perchDecimals), "utf8");
    } else {
      body = Buffer.from(surveyGeoJson({ points: data.points, lots: view.lots, crs: view.crs, crsConfirmed: input.crsConfirmation !== null, status, projectName: data.project.name }), "utf8");
    }

    const part = svgPage && svgPage.of > 1 ? `-${svgPage.name.toLowerCase().replace(" ", "-")}` : "";
    return {
      file: {
        body,
        sha256: createHash("sha256").update(body).digest("hex"),
        name: `${fileStem(data, approved, marked !== null)}${kind === "lots" ? "-lots" : kind === "blockout" ? "-block-out" : kind === "report" ? "-checks" : part}.${KINDS[kind].ext}`,
        options: blockOutOptions ?? (kind === "report" ? { content: "report", paper: "A4", orientation: "portrait" } : { paper: data.drawing.document.settings.paper, orientation: data.drawing.document.settings.orientation, scale: view.sheet.scale, ...(marked ? { content: "unfinished", open: marked.length, checks: [...new Set(marked.map((f) => f.code))].slice(0, 20) } : {}), ...(kind === "lots" ? { content: "lots" } : {}), ...(svgPage ? { content: "svg", page: svgPage.n, pages: svgPage.of, name: svgPage.name } : {}) }),
      },
    };
  };

  // One making for a key however many ask at once: the others wait for it, and its record is written once.
  const made = await makeOnce<Made>(key, async () => {
    let file = keptExport(key);
    if (!file) {
      const built = await build();
      if (!("file" in built)) return built;
      file = built.file;
      keepExport(key, file);
    }
    // Recorded the first time this very file is made for the project, not on every open. If it can't be recorded, it isn't sent.
    if (!sample && !alreadyRecorded(data.exports, { version: data.drawing.version, kind: recordKind, sha256: file.sha256, approvedAt: input.approvalStatus.current?.approved_at ?? null })) {
      const admin = createSupabaseAdminClient();
      if (!admin) return { status: 503, text: "Farbaek's server isn't set up to record exports, so none is made." };
      const recorded = await surveyStore.recordExport(admin, { orgId, userId }, { projectId, version: data.drawing.version, kind: recordKind, sha256: file.sha256, size: file.body.length, options: file.options });
      if (!recorded.ok) return { status: recorded.code === "FORBIDDEN" || recorded.code === "WORKSPACE_SUSPENDED" ? 403 : recorded.code === "NOT_FOUND" ? 404 : 500, text: recorded.message };
    }
    return { file };
  });

  if (!("file" in made)) {
    const mode = parseMode(new RegExp(`(?:^|;\\s*)${SURVEY_MODE_COOKIE}=([a-z]+)`).exec(request.headers.get("cookie") ?? "")?.[1]);
    const copy = kind === "pdf" && data.drawing.readable && made.stops && copyPrints(made.stops) ? { copy: pdfHref(base, data.drawing.version, true, true) } : {};
    return no(made.status, made.text, made.stops ? { blockers: printBlockers(made.stops, { base, mode }), ...copy } : {});
  }

  const { file } = made;
  const inline = (kind === "pdf" || kind === "blockout" || kind === "report") && url.searchParams.get("inline") === "1";
  // Only the plan's own PDF, asked once and plainly to be shown in place, may be framed, and only by the app itself.
  const framed = kind === "pdf" && inline && url.searchParams.getAll("inline").length === 1;
  return new Response(new Uint8Array(file.body), {
    headers: {
      "content-type": KINDS[kind].type,
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${file.name}"`,
      "content-length": String(file.body.length),
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "x-farbaek-sha256": file.sha256,
      "x-frame-options": framed ? "SAMEORIGIN" : "DENY",
      // An SVG is a document a browser would run if it were shown as a page of the app. It is only ever a download, and it is told to
      // load and run nothing, whatever opens it from here.
      "content-security-policy": kind === "svg" ? "default-src 'none'; style-src 'unsafe-inline'; font-src data:; sandbox; frame-ancestors 'none'" : framed ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
      ...(framed ? { "cross-origin-resource-policy": "same-origin" } : {}),
    },
  });
}
