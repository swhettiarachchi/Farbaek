import {
  ArchiveIcon,
  ArrowCounterClockwiseIcon,
  ArrowsLeftRightIcon,
  ClockCounterClockwiseIcon,
  DownloadSimpleIcon,
  FileArrowUpIcon,
  FloppyDiskIcon,
  GearSixIcon,
  ListChecksIcon,
  MapPinSimpleIcon,
  PenNibIcon,
  PencilSimpleIcon,
  PolygonIcon,
  PrinterIcon,
  RulerIcon,
  ScissorsIcon,
  ScrollIcon,
  SealCheckIcon,
} from "@/components/icons";
import type { Icon } from "@/components/icons";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { fieldPointFacts, pointWords } from "@/core/survey/field-points";
import { correctionReportLines, correctionsByPoint, isCorrected } from "@/core/survey/corrections";
import { notFound } from "next/navigation";
import { archiveSurveyProjectAction, bringBackSurveyVersionAction, saveAgainForApprovalAction } from "../actions";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { Card, CardTitle, Notice, PageHeader } from "@/components/app/primitives";
import { LotsEditor } from "@/components/survey/boundary-editor";
import { FindingsList } from "@/components/survey/findings";
import { DraftPanel } from "@/components/survey/draft-panel";
import { OldPlanFigures } from "@/components/survey/old-plan-figures";
import { KeptScans, OldPlanDetails } from "@/components/survey/old-plan-read";
import { OldPlanGap, OldPlanTransfer } from "@/components/survey/old-plan-transfer";
import { listGap } from "@/core/survey/oldplan/transfer";
import { DraftNext } from "@/components/survey/draft-next";
import { Disclosure } from "@/components/ui/disclosure";
import { ResumeSketches } from "@/components/survey/resume-sketches";
import { jobState } from "@/core/survey/autosurvey/job";
import { SketchPanel } from "@/components/survey/sketch-panel";
import { ApproveForm, SurveyProjectSettingsForm } from "@/components/survey/forms";
import { ImportPanel } from "@/components/survey/import-panel";
import { InverseTool } from "@/components/survey/inverse-tool";
import { PartitionPanel } from "@/components/survey/partition-panel";
import { DrawFromPoints } from "@/components/survey/draw-from-points";
import { NeedsYou } from "@/components/survey/needs-you";
import { AddToPlan } from "@/components/survey/add-to-plan";
import { AssistantProvider } from "@/components/survey/assistant/assistant-context";
import { PlanEditorHost } from "@/components/survey/plan-editor-host";
import { JobProgress, showJob } from "@/components/survey/job-progress";
import { ModeChoice } from "@/components/survey/mode-choice";
import { StepNav } from "@/components/survey/step-nav";
import { buttonClasses } from "@/components/ui/button";
import { LocalTime } from "@/components/ui/local-time";
import { StatusBadge } from "@/components/ui/status-badge";
import { checkSketch } from "@/core/survey/autosurvey/sketch";
import { LOCAL_CRS, crsById } from "@/core/survey/crs";
import { SURVEY_MODE_COOKIE, parseMode, stepsFor } from "@/core/survey/modes";
import { autoDoubt, doubtContext, drawnWithoutDoubt, exceptionsFor, planStatus, type PlanStatus } from "@/core/survey/exceptions";
import { readModelKey } from "@/server/ai/workspace-ai";
import { fmt } from "@/core/survey/sheet/compose";
import { printGuide } from "@/core/survey/sheet/print";
import { printBlockers } from "@/core/survey/sheet/print-ready";
import { PrintPlan } from "@/components/survey/print-plan";
import { pageName } from "@/core/survey/export/svg";
import { compareDocuments, type ChangeArea } from "@/core/survey/compare";
import { withConstructed } from "@/core/survey/construct";
import { buildPlan } from "@/core/survey/view";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { surveyReadOnlyReason } from "@/server/survey/access";
import { isoDate, personName, planInputFor } from "@/server/survey/present";
import { exportName } from "@/server/survey/report";
import { loadLatestJob } from "@/server/survey/jobs";
import { loadLetteringProfiles } from "@/server/survey/profiles";
import { loadKeptScans } from "@/server/survey/read-sources";
import { loadSketchPhotos } from "@/server/survey/sketch-photos";
import { loadAssistantHistory, loadSurveyDrawing, loadSurveyProject, type SurveyProjectData } from "@/server/survey/read";
import { SAMPLE_PROJECT_ID, sampleProject } from "@/server/survey/sample";
import { loadAppContext } from "@/server/workspace/context";
import { loadAiAvailability } from "@/server/workspace/usage-summary";
import { planOnSketch } from "@/core/survey/sketchintel/overlay";
import { openAiKey } from "@/server/ai/openai-second-checker";
import { platformPause } from "@/server/platform/state";

export const metadata: Metadata = { title: "Survey project" };

const STEPS = [
  { id: "import", label: "Import", icon: FileArrowUpIcon },
  { id: "points", label: "Points", icon: MapPinSimpleIcon },
  { id: "draft", label: "Draft", icon: PenNibIcon },
  { id: "boundary", label: "Lots", icon: PolygonIcon },
  { id: "plan", label: "Plan", icon: RulerIcon },
  { id: "check", label: "Check", icon: ListChecksIcon },
  { id: "export", label: "Export", icon: DownloadSimpleIcon },
  { id: "history", label: "History", icon: ClockCounterClockwiseIcon },
  { id: "settings", label: "Settings", icon: GearSixIcon },
] as const satisfies readonly { id: string; label: string; icon: Icon }[];
type StepId = (typeof STEPS)[number]["id"];

const POINTS_SHOWN = 500;

/** The plan's status in its header: blue when it's the surveyor's turn, blocked (as in its list) when something must be fixed. */
const STATUS_BADGE: Record<PlanStatus, { status: "info" | "blocked" | "approval" | "done"; label: string }> = {
  not_drawn: { status: "info", label: "Not drawn yet" },
  needs_correction: { status: "blocked", label: "Needs correction" },
  needs_confirmation: { status: "approval", label: "Needs your confirmation" },
  ready: { status: "approval", label: "Ready for your review" },
  approved: { status: "done", label: "Approved" },
  exported: { status: "done", label: "Approved and exported" },
};

export default async function SurveyProjectPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ step?: string; compare?: string; point?: string }> }) {
  const [{ projectId }, sp] = await Promise.all([params, searchParams]);
  const ctx = await loadAppContext();
  if (!ctx?.current) notFound();
  const sample = projectId === SAMPLE_PROJECT_ID;
  let data: SurveyProjectData | null = null;
  if (sample) data = sampleProject();
  else if (ctx.mode === "live") {
    const client = await createSupabaseServerClient();
    data = client ? await loadSurveyProject(client, ctx.current.id, projectId) : null;
  }
  if (!data) notFound();

  const readOnly = surveyReadOnlyReason(ctx, sample);
  const input = await planInputFor(data);
  const view = buildPlan(input);
  // How to print it, said from the sheet as composed: the paper Farbaek chose, the PDF's pages, the ruler checks (stage 352).
  const printing = printGuide(view.sheet);
  const doc = data.drawing.document;
  const crs = crsById(data.project.crsId);
  const approval = input.approvalStatus.current;
  const lapsed = input.approvalStatus.lapsed;
  // A version's approval as History shows it: standing, withdrawn, or (for the version shown) no longer matching.
  const versionApproval = (version: number) => {
    const rows = data.approvals.filter((a) => a.drawing_version === version);
    if (version === data.drawing.version) return approval ? <StatusBadge status="done" label="Approved" /> : lapsed ? <StatusBadge status="off" label="Approval no longer applies" /> : null;
    if (rows.some((a) => a.withdrawn_at === null)) return <StatusBadge status="done" label="Approved" />;
    return rows.length > 0 ? <StatusBadge status="off" label="Approval withdrawn" /> : null;
  };
  // Where the plan stands, for its header (ADR 0235), and where it opens: on the plan as soon as anything is drawn on it (stage 300), so a
  // plan the sketch drew without its lot opens where its questions are, not on the tools for drawing it by hand.
  const drawn = doc.lots.length > 0 || doc.roads.length > 0 || doc.features.length > 0;
  // A symbol drawn from the sketch (a well) is something to check too.
  const anything = drawn || (doc.symbols ?? []).length > 0;
  // A plan started from an old plan alone (stage 360) has no points of its own yet: it opens where what was read waits to be checked.
  const fallback: StepId = data.points.length === 0 ? (doc.detailsRead ? "draft" : "import") : anything ? "plan" : "draft";
  const step: StepId = STEPS.some((s) => s.id === sp.step) ? (sp.step as StepId) : fallback;
  const base = `/app/survey/${projectId}`;
  const surveyors = data.profiles.map((p) => ({ userId: p.user_id, name: p.full_name, designation: p.designation, registration: p.registration, address: p.address, contact: p.contact }));
  const me = ctx.user.id;
  const named = doc.surveyorUserId;
  // The drafting assistant (ADR 0202): its availability, read only on its own step.
  const ws = ctx.current;
  const [draftAi, readAi] = step === "draft" && !readOnly ? await Promise.all([loadAiAvailability(ctx, ws, "survey_draft").catch(() => null), loadAiAvailability(ctx, ws, "survey_read").catch(() => null)]) : [null, step === "plan" && !readOnly && !sample ? await loadAiAvailability(ctx, ws, "survey_read").catch(() => null) : null];
  const aiOff = (a: typeof draftAi) => readOnly ?? (a ? a.disabledReason : "AI isn't available right now. Try again in a minute, or fill in the plan yourself on the Lots and Plan steps.");
  // Files given to a plan that is already drawn (stage 306; in the assistant too since stage 369): one thing in both places.
  const addSetup = {
    projectId,
    baseVersion: data.drawing.version,
    crsId: data.project.crsId,
    known: data.points.map((p) => ({ pointId: p.pointId, e: p.e, n: p.n, z: p.z, code: p.code })),
    keptSketches: doc.sketch?.files.length ?? 0,
    readOnly,
    photosOff: readOnly ?? (readAi ? readAi.disabledReason : "Reading photos isn't available right now. Try again in a minute."),
  };
  // The drafting assistant on the Plan step (stage 195, ADR 0210): why its AI is off here, if it is. Its local reader works regardless.
  const assistAi = step === "plan" && !readOnly && ctx.mode !== "demo" ? await loadAiAvailability(ctx, ws, "survey_assist").catch(() => null) : null;
  // What the AI costs here (ADR 0212): free on Farbaek's key while Survey Studio is tested; a workspace's own key is its own.
  const keyClient = (step === "draft" || step === "plan") && !readOnly && ctx.mode === "live" ? await createSupabaseServerClient() : null;
  const ownKey = keyClient ? await readModelKey(keyClient, ws.id).catch(() => null) : null;
  const draftCost = ownKey ? "Runs on your workspace's own Claude key." : "Free while Survey Studio is being tested.";
  const assistantCost = ownKey ? "The assistant's AI runs on your workspace's own Claude key." : "The assistant's AI is free while Survey Studio is being tested.";
  const assistantAiOff = ctx.mode === "demo" ? "The demo workspace is sample data, so the assistant's AI is off here." : (readOnly ?? (assistAi ? assistAi.disabledReason : "The assistant's AI isn't available right now."));
  // Earlier visits' instructions, for the assistant's drawer (read through RLS; none for the Sample or the demo).
  const historyClient = step === "plan" && !sample && ctx.mode === "live" ? await createSupabaseServerClient() : null;
  // The workspace's saved lettering styles (stage 371), for the Plan step's Text tab.
  const styleClient = step === "plan" && ctx.mode === "live" ? await createSupabaseServerClient() : null;
  const letteringStyles = styleClient ? await loadLetteringProfiles(styleClient, ws.id) : [];
  const assistHistory = historyClient ? await loadAssistantHistory(historyClient, projectId) : [];
  // History's compare (stage 191): an earlier version against the latest, in words.
  const asked = step === "history" && !sample && sp.compare ? Number(sp.compare) : null;
  // A link to one surveyed point on the drawing (stage 344): only one of this project's points is taken.
  // What the plan does with each surveyed point, for the Points step (stage 344).
  // Corrections to points (stage 345): which are corrected, and who made each, as the person reads it.
  const byPoint = correctionsByPoint(data.corrections);
  const corrected = new Set(data.points.filter((p) => isCorrected(p, byPoint.get(p.id) ?? [])).map((p) => p.id));
  const correctionNames = Object.fromEntries([...new Set(data.corrections.flatMap((c) => (c.by ? [c.by] : [])))].map((id) => [id, personName(id, data.profiles, me)]));
  const pointFacts = step === "points" ? new Map(fieldPointFacts(doc, data.points, view.findings).rows.map((r) => [r.point.id, r])) : null;
  const focusPoint = step === "plan" && sp.point && data.points.some((p) => p.id === sp.point) ? sp.point : null;
  const compareWith = asked && Number.isInteger(asked) && asked !== data.drawing.version ? asked : null;
  const reader = compareWith ? await createSupabaseServerClient() : null;
  const earlier = compareWith && reader ? await loadSurveyDrawing(reader, projectId, compareWith) : null;
  const changes = earlier?.readable ? compareDocuments(earlier.document, doc, data.points) : null;
  const changeAreas = changes ? ([...new Set(changes.map((c) => c.area))] as ChangeArea[]) : [];
  const draftOff = data.points.length === 0 ? "Import the surveyed points first: the draft names lots by their corner points." : aiOff(draftAi);
  // Express, Professional or Manual CAD (ADR 0238): which steps are on show, the person's choice, the Sample included.
  const mode = parseMode((await cookies()).get(SURVEY_MODE_COOKIE)?.value);
  // The latest Generate Plan run (ADR 0239), shown while it works, when it was cut off, or when a stage failed in the last day.
  const now = new Date();
  const jobClient = !sample && ctx.mode === "live" ? await createSupabaseServerClient() : null;
  const job = jobClient ? await loadLatestJob(jobClient, projectId) : null;
  // The photos the current readings came from (ADR 0240), for the Draft step's sketch card.
  const sketchPhotos = step === "draft" && jobClient && doc.sketch ? await loadSketchPhotos(jobClient, projectId, doc.sketch.readAt) : [];
  // The scans an old plan was read from, where the surveyor chose to keep them (stage 360, ADR 0367): asked of the database, never
  // read off the plan. And why a plan can't be drawn from the old plan's figures here, when it can't.
  const keptScans = (step === "draft" || step === "plan") && jobClient ? await loadKeptScans(jobClient, projectId) : { ready: false, scans: [] };
  // Corners an earlier press worked out from the figures, when the plan couldn't be saved after them, are the one case a plan is
  // drawn among points: the import's own record says what they are.
  const onlyFigurePoints = data.sources.length > 0 && data.sources.every((s) => s.settings.oldPlanFigures === true);
  const figuresDrawOff =
    data.points.length > 0 && !onlyFigurePoints
      ? "This project has surveyed points of its own, so nothing is drawn from the old plan's figures. They are kept here as a record to set your survey against."
      : data.project.crsId !== LOCAL_CRS.id
        ? "A plan is drawn from an old plan's figures only in a project on local coordinates: the figures don't say where on a grid the land is."
        : doc.lots.length > 0
          ? "This plan already has lots drawn."
          : null;
  // Exported means the approved sheet went out: a PDF or DXF of this version made after its approval, not a points list or a draft.
  const exported = Boolean(approval) && data.exports.some((e) => e.drawing_version === data.drawing.version && (e.kind === "pdf" || e.kind === "dxf") && e.options["content"] !== "unfinished" && approval !== null && e.created_at >= approval.approved_at);
  const status = planStatus({ drawn, findings: view.findings, approved: Boolean(approval), exported });
  const doubtContextNow = doubtContext(view.findings);
  const doubtful = Object.keys(doc.provenance).filter((k) => autoDoubt(doc, data.points, k, doubtContextNow) !== null);

  const drawFromPointsCard = (
    <Card>
      <CardTitle icon={PolygonIcon}>Draw the plan from the points</CardTitle>
      <p className="mt-1 text-sm text-ink-2">
        Farbaek draws the lot through the boundary marks (CP, St and the other marks in your code list) in the order they were observed, the walls, fences and buildings from their field codes, and the road from edges coded RD1 and RD2. Everything it draws is marked for you to check before approval; no point moves.
      </p>
      <div className="mt-4">
        <DrawFromPoints projectId={projectId} readOnly={readOnly} />
      </div>
    </Card>
  );

  return (
    <div className="grid gap-6">
      <PageHeader title={data.project.name} description={`Land survey plan on ${crs?.name ?? data.project.crsId}. ${data.points.length} ${data.points.length === 1 ? "point" : "points"}, version ${data.drawing.version}.`} />
      <div className="flex flex-wrap items-center gap-2">
        {sample ? <StatusBadge status="simulated" label="Sample" /> : null}
        {approval ? <StatusBadge status="done" label={`${status === "exported" ? "Approved and exported" : "Approved by surveyor"}, version ${approval.drawing_version}`} /> : <StatusBadge status={STATUS_BADGE[status].status} label={STATUS_BADGE[status].label} />}
        {sample ? null : data.project.crsConfirmedAt ? <StatusBadge status="verified" label="Coordinate system confirmed" /> : <StatusBadge status="unverified" label="Coordinate system not confirmed" />}
        {view.blocksExport.length > 0 ? <StatusBadge status="attention" label={`${view.blocksExport.length} ${view.blocksExport.length === 1 ? "check" : "checks"} to settle before it's finished`} /> : null}
      </div>
      {!data.drawing.readable ? <Notice tone="warning">This version&apos;s saved settings couldn&apos;t be read, so the plan shows defaults. Save a new version to replace it.</Notice> : null}

      {showJob(job, now) ? <JobProgress job={job} now={now} projectId={projectId} latestVersion={Math.max(data.drawing.version, ...data.versions.map((v) => v.version))} disabledReason={readOnly} /> : null}
      {/* Sketch photos this browser kept from a read that didn't finish (ADR 0258): where a run lands and where sketches live. Off the
          Draft step the read's availability is checked when it's pressed, and said if it's off. */}
      {(step === "plan" || step === "draft") && !sample ? (
        <ResumeSketches
          projectId={projectId}
          orgId={ctx.current.id}
          userId={ctx.mode === "live" ? me : null}
          baseVersion={data.drawing.version}
          runningJobId={job && jobState(job, now) === "running" ? job.id : null}
          record={doc.sketch ? { readAt: doc.sketch.readAt, files: doc.sketch.files, readings: doc.sketch.readings.length } : null}
          readOff={step === "draft" ? aiOff(readAi) : readOnly}
          aiCost={draftCost}
        />
      ) : null}
      <ModeChoice mode={mode} />
      {/* Express keeps Draft until there's a lot (stage 300): it's where a plan the sketch drew without its lot goes back to the sketch. */}
      <StepNav steps={stepsFor(mode, STEPS, { drawn: doc.lots.length > 0, current: step }).map(({ id, label }) => ({ id, label }))} current={step} base={base} />

      {step === "import" ? (
        <div className="grid gap-6">
          <Card>
            <CardTitle icon={FileArrowUpIcon}>Import points</CardTitle>
            <p className="mt-1 text-sm text-ink-2">Imported points are kept exactly as given. A wrong value is corrected on a point&apos;s card on the Plan step, with a reason, and saved beside its field values; or the shot is imported again under a new number.</p>
            <p className="mt-1 text-sm text-ink-2">
              Or say them: on the{" "}
              <Link href={`${base}?step=plan`} className="font-medium text-accent underline-offset-2 hover:underline">
                Plan step
              </Link>
              , the assistant takes dictated coordinates, or bearings and distances (with its AI on), and brings them here for you to check.
            </p>
            <div className="mt-5">
              <ImportPanel projectId={projectId} crsId={data.project.crsId} crsName={crs?.name ?? data.project.crsId} codes={doc.codes} grammar={doc.grammar} planHasLots={doc.lots.length > 0} known={data.points.map((p) => ({ pointId: p.pointId, e: p.e, n: p.n }))} readOnly={readOnly} />
            </div>
          </Card>
          <Card>
            <CardTitle icon={ClockCounterClockwiseIcon}>Imported files</CardTitle>
            {data.sources.length === 0 ? (
              <p className="mt-3 text-sm text-ink-2">Nothing imported yet.</p>
            ) : (
              <ul className="mt-3 grid gap-2">
                {data.sources.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                    <span className="font-medium text-ink">{s.file_name}</span>
                    <span className="text-ink-2">
                      {s.point_count} {s.point_count === 1 ? "point" : "points"}
                    </span>
                    {sample ? null : <span className="font-mono text-xs text-ink-3">SHA-256 {s.sha256.slice(0, 12)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}

      {step === "points" ? (
        <div className="grid gap-6">
        <Card>
          <CardTitle icon={MapPinSimpleIcon}>Points</CardTitle>
          <p className="mt-1 text-sm text-ink-2">
            Coordinates in metres, as imported{corrected.size > 0 ? ", except those marked corrected: a point's card on the drawing shows its field values and why it was corrected" : ""}. {data.points.length > POINTS_SHOWN ? `The first ${POINTS_SHOWN} of ${data.points.length} are shown; exports include every point.` : ""}
          </p>
          {data.points.length === 0 ? (
            <p className="mt-4 text-sm text-ink-2">No points yet. Import a file on the Import step.</p>
          ) : (
            // A long list scrolls in its own frame, the column names and point numbers staying in view (stage 196). The frame is
            // `relative` so the words kept for screen readers in its last column scroll with it: placed from the page instead, they
            // sat past the screen's edge and the whole page scrolled sideways on a phone (stage 355).
            <div className="relative mt-4 max-h-[min(70svh,40rem)] overflow-auto overscroll-contain rounded-md ring-1 ring-line">
              <table className="w-full min-w-[40rem] border-separate border-spacing-0 text-left text-label sm:text-sm">
                <thead className="sticky top-0 z-10 bg-canvas-2 text-ink-2">
                  <tr>
                    <th scope="col" className="sticky left-0 bg-canvas-2 p-2 font-medium max-[18em]:static">Point</th>
                    <th scope="col" className="p-2 text-right font-medium">Easting</th>
                    <th scope="col" className="p-2 text-right font-medium">Northing</th>
                    <th scope="col" className="p-2 text-right font-medium">Elevation</th>
                    <th scope="col" className="p-2 font-medium">Code</th>
                    <th scope="col" className="p-2 font-medium">On the plan</th>
                    <th scope="col" className="p-2 font-medium">
                      <span className="sr-only">On the drawing</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.points.slice(0, POINTS_SHOWN).map((p) => {
                    const f = pointFacts?.get(p.id);
                    return (
                      <tr key={p.id} className="[&>td]:border-t [&>td]:border-line">
                        <td className="sticky left-0 bg-surface p-2 font-medium text-ink max-[18em]:static">
                          {p.pointId}
                          {corrected.has(p.id) ? <span className="block text-xs font-normal text-ink-3">Corrected</span> : null}
                        </td>
                        <td className="p-2 text-right font-mono tabular">{fmt(p.e, 3)}</td>
                        <td className="p-2 text-right font-mono tabular">{fmt(p.n, 3)}</td>
                        <td className="p-2 text-right font-mono tabular">{p.z === null ? "" : fmt(p.z, 3)}</td>
                        <td className="p-2 text-ink-2">{p.code ?? ""}</td>
                        <td className={`p-2 ${f && f.uses.length === 0 ? "text-ink" : "text-ink-2"}`}>{f ? pointWords(f) : ""}</td>
                        <td className="p-2">
                          <Link href={`${base}?step=plan&point=${p.id}`} className="inline-flex min-h-10 items-center font-medium text-accent underline-offset-2 hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center">
                            Show<span className="sr-only"> point {p.pointId} on the drawing</span>
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        {data.points.length >= 2 ? (
          <Card>
            <CardTitle icon={RulerIcon}>Bearing and distance between two points</CardTitle>
            <p className="mt-1 text-sm text-ink-2">A check by hand on any two points, such as a tie to a control mark or across a lot.</p>
            <div className="mt-4">
              <InverseTool points={data.points} />
            </div>
          </Card>
        ) : null}
        </div>
      ) : null}

      {step === "boundary" && data.points.length > 0 && doc.lots.length === 0 && !input.pointsFromOldPlan ? drawFromPointsCard : null}

      {/* The Draft step leads with one next step and the field sketch (stage 300): the ways to draw by hand are folded away below. */}
      {step === "draft" && data.points.length > 0 ? (
        <DraftNext
          base={base}
          lots={doc.lots.length}
          lines={doc.features.length}
          symbols={(doc.symbols ?? []).length}
          roads={doc.roads.length}
          sketchRead={Boolean(doc.sketch)}
          fromSketch={[...doc.lots, ...doc.features, ...doc.roads, ...(doc.symbols ?? [])].every((x) => x.id.startsWith("sk-"))}
          reading={Boolean(job && jobState(job, now) === "running" && job.stages.some((s) => s.id === "sketches" && (s.state === "running" || s.state === "waiting")))}
          waiting={drawn ? (() => { const ex = exceptionsFor(doc, data.points, view.findings); return ex.fix.length + ex.confirm.length; })() : 0}
          codeless={data.points.every((p) => !p.code?.trim())}
        />
      ) : null}

      {step === "draft" ? (
        <SketchPanel
          key={`sketch-${data.drawing.version}`}
          projectId={projectId}
          baseVersion={data.drawing.version}
          sketch={doc.sketch}
          checks={doc.sketch && crs && data.project.crsConfirmedAt ? checkSketch(doc.sketch, data.points, crs) : null}
          readOff={aiOff(readAi)}
          aiCost={draftCost}
          photos={sketchPhotos}
          orgId={ctx.current.id}
          userId={ctx.mode === "live" ? me : null}
          overlays={doc.sketch && drawn ? doc.sketch.files.flatMap((f) => planOnSketch(doc, data.points, f) ?? []) : []}
          secondCheck={openAiKey() !== null && !ownKey && !platformPause("ai_runs")}
        />
      ) : null}

      {/* What was read from an old plan (stage 360): its figures to check and draw from, and its details with where each was read. */}
      {step === "draft" && !sample && doc.detailsRead?.figures ? (
        <OldPlanFigures key={`figures-${data.drawing.version}`} projectId={projectId} baseVersion={data.drawing.version} document={doc} kept={keptScans.scans} off={readOnly} drawOff={figuresDrawOff} />
      ) : null}
      {/* Scans kept for a read that was never put on the plan: still said, and still removable, with nothing else of the read here. */}
      {step === "draft" && !sample && !doc.detailsRead && keptScans.scans.length > 0 ? (
        <Card>
          <CardTitle icon={ScrollIcon}>Scans kept with this plan</CardTitle>
          <div className="mt-2">
            <KeptScans projectId={projectId} kept={keptScans.scans} sources={[]} off={readOnly} />
          </div>
        </Card>
      ) : null}
      {/* An old plan read with nothing surveyed and no figures printed on it (stage 361): said plainly, with what can be done. */}
      {step === "draft" && !sample && doc.detailsRead?.inventory && !doc.detailsRead.figures && data.points.length === 0 ? (
        <Notice tone="info">
          This old plan gives nothing to draw the land from. No bearings, distances or coordinates were found printed on it, and a shape taken off a picture is not a measurement. Everything written on it is listed below and carried to the new plan. To draw the land, add the survey&apos;s points on the Points step, or read a page of the old plan that prints its schedule of bearings and distances.
        </Notice>
      ) : null}
      {step === "draft" && !sample && doc.detailsRead ? (
        <OldPlanDetails key={`details-${data.drawing.version}`} projectId={projectId} baseVersion={data.drawing.version} document={doc} kept={keptScans.scans} off={readOnly} />
      ) : null}
      {/* The sheet the new plan prints, set beside every line of writing listed from the old plan (stage 361). */}
      {step === "draft" && !sample && view.transfer ? (
        <OldPlanTransfer key={`transfer-${data.drawing.version}`} projectId={projectId} baseVersion={data.drawing.version} document={doc} report={view.transfer} kept={keptScans.scans} off={readOnly} />
      ) : null}
      {/* An old plan whose writing was never listed has no report: the card says so, and takes the surveyor's word that they compared it. */}
      {step === "draft" && !sample && !view.transfer && (listGap(doc) !== null || doc.detailsRead?.byHand) ? <OldPlanGap key={`gap-${data.drawing.version}`} projectId={projectId} baseVersion={data.drawing.version} document={doc} off={readOnly} /> : null}

      {step === "draft" ? (
        <Disclosure summary="Other ways to draw the plan" hint="From the points' field codes, from a description of the job, or from an old plan.">
          <div className="grid gap-6">
            {data.points.length > 0 && doc.lots.length === 0 && !input.pointsFromOldPlan ? drawFromPointsCard : null}
            <DraftPanel
              key={data.drawing.version}
              projectId={projectId}
              baseVersion={data.drawing.version}
              document={doc}
              points={data.points}
              crsId={data.project.crsId}
              crsConfirmation={input.crsConfirmation}
              pointsFromOldPlan={input.pointsFromOldPlan === true}
              draftOff={draftOff}
              readOff={aiOff(readAi)}
              provider={readAi?.provider ?? null}
              aiCost={draftCost}
              canKeepScans={keptScans.ready}
              orgId={ctx.current.id}
              userId={ctx.mode === "live" ? me : null}
            />
          </div>
        </Disclosure>
      ) : null}

      {step === "boundary" ? (
        <Card>
          <CardTitle icon={PolygonIcon}>Lots, roads and adjoining lands</CardTitle>
          <p className="mt-1 text-sm text-ink-2">Type each lot&apos;s corner numbers in order. Areas, extents and road widths are computed from the coordinates as you type.</p>
          <p className="mt-1 text-sm text-ink-2">
            Or say it: on the{" "}
            <Link href={`${base}?step=plan`} className="font-medium text-accent underline-offset-2 hover:underline">
              Plan step
            </Link>
            , the assistant makes a lot from the points you pick or name, and sends divisions to the panel below.
          </p>
          <div className="mt-5">
            {data.points.length === 0 ? <p className="text-sm text-ink-2">Import points first.</p> : <LotsEditor projectId={projectId} baseVersion={data.drawing.version} document={doc} points={data.points} readOnly={readOnly} doubtful={doubtful} />}
          </div>
        </Card>
      ) : null}
      {step === "boundary" && doc.lots.length > 0 ? (
        <Card>
          <CardTitle icon={ScissorsIcon}>Divide a lot into shares</CardTitle>
          <p className="mt-1 text-sm text-ink-2">For a sub division: where the dividing lines fall for the shares you give, and how far along the boundary to peg each new corner, worked out from your surveyed corners. Nothing here changes the plan.</p>
          <div className="mt-5">
            <PartitionPanel
              key={JSON.stringify(doc.rules)}
              projectId={projectId}
              lots={doc.lots}
              points={withConstructed(data.points, doc)}
              features={doc.features}
              perchDecimals={doc.settings.perchDecimals}
              planRules={doc.rules}
              blockOutHref={`${base}/export/blockout?version=${data.drawing.version}`}
              blockOutUnavailable={view.blocksData.length > 0 ? `${view.blocksData[0]!.message} ${view.blocksData[0]!.action}` : null}
            />
          </div>
        </Card>
      ) : null}

      {/* Back with more (stage 306, ADR 0311): survey files, another sketch or the deed, added and the plan updated where they change it. */}
      {step === "plan" && data.points.length > 0 ? (
        <Disclosure summary="Add to this plan" hint="More survey files, another sketch or the deed. Only what they change is updated." icon={<FileArrowUpIcon size={20} weight="bold" aria-hidden />}>
          <AddToPlan {...addSetup} />
        </Disclosure>
      ) : null}

      {step === "plan" && anything ? <NeedsYou doc={doc} points={data.points} findings={view.findings} base={base} projectId={projectId} baseVersion={data.drawing.version} readOnly={readOnly} approved={Boolean(approval)} /> : null}

      {step === "plan" ? (
        <AssistantProvider
          earlier={assistHistory}
          serverDay={now.toISOString().slice(0, 10)}
          // An old plan uploaded beside the open one (stage 366). On the Sample nothing is sent anywhere: a made-up one can be tried.
          // Survey files, a sketch or the deed, given in the conversation (stage 369): the same thing as "Add to this plan" above.
          filesSetup={ctx.current && (sample || !readOnly) ? addSetup : null}
          oldPlanSetup={ctx.current && (sample || !readOnly) ? { projectId, orgId: ctx.current.id, userId: sample ? null : me, provider: readAi?.provider ?? "Anthropic", off: sample ? "Nothing is sent from the Sample, so your own scans can't be read here. Start a project to read an old plan of yours, or use the sample one." : aiOff(readAi), canKeep: keptScans.ready, sample } : null}
        >
        <PlanEditorHost
          focusPoint={focusPoint}
          corrections={data.corrections}
          correctionNames={correctionNames}
          lettering={{
            profiles: letteringStyles,
            userId: ctx.mode === "live" ? me : null,
            cannotSave: readOnly,
            // Taking the lettering from an old plan (stage 371). The Sample sends nothing anywhere: a made-up old plan can be tried there.
            learn: {
              projectId,
              provider: readAi?.provider ?? "Anthropic",
              off: sample ? "Nothing is sent from the Sample, so your own scans can't be read here. Start a project to take the lettering from an old plan of yours." : (readOnly ?? aiOff(readAi)),
              kept: keptScans.scans.map((s) => ({ sha256: s.sha256, fileName: s.fileName, mime: s.mime })),
              sample,
            },
          }}
          projectId={projectId}
          baseVersion={data.drawing.version}
          initialDocument={doc}
          points={data.points}
          crsId={data.project.crsId}
          crsConfirmation={input.crsConfirmation}
          pointsFromOldPlan={input.pointsFromOldPlan === true}
          surveyors={surveyors}
          approval={input.approval}
          approvedSurveyor={input.approval ? input.surveyor : null}
          readOnly={readOnly}
          // The Sample and the demo have nobody's plan to spoil: their tools work on this screen, and nothing is saved.
          tryHere={readOnly !== null && (sample || ctx.mode === "demo")}
          assistantAiOff={assistantAiOff}
          assistantAiCost={assistantCost}
        />
        </AssistantProvider>
      ) : null}

      {step === "check" ? (
        <Card>
          <CardTitle icon={ListChecksIcon}>Checks</CardTitle>
          <p className="mt-1 text-sm text-ink-2">Every check on version {data.drawing.version}, most serious first. Passing them doesn&apos;t certify a plan: the surveyor reviews it and signs it.</p>
          <div className="mt-5">
            <FindingsList findings={view.findings} keep={{ projectId, baseVersion: data.drawing.version, readOnly }} />
          </div>
        </Card>
      ) : null}

      {step === "export" ? (
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          <Card>
            <CardTitle icon={DownloadSimpleIcon}>Files</CardTitle>
            {/* Print and Download PDF, one press each (stage 362). A plan with checks still open prints too, marked "Not finished" (stage
                369): each check is listed with what to do and a link to where it's fixed, in the words of the mode this person works in. */}
            <div className="mt-4">
              <PrintPlan base={base} version={data.drawing.version} blockers={printBlockers(view.blocksExport, { base, mode })} canSettle={!readOnly} />
            </div>
            {view.blocksExport.length > 0 ? (
              <p className="mt-3 text-sm text-ink-2">{view.blocksData.length > 0 ? "The SVG, DXF and GeoJSON wait" : "The SVG and DXF wait"} until {view.blocksExport.length === 1 ? "it is" : "they are"} settled: a drawing file can&apos;t carry a mark that stays on it.</p>
            ) : (
              <div className="mt-2 grid gap-2">
                <a href={`${base}/export/dxf?version=${data.drawing.version}`} className={buttonClasses("secondary", "md", "justify-start")}>
                  <DownloadSimpleIcon size={16} weight="bold" aria-hidden />
                  DXF for CAD (R12, metres)
                </a>
                <p className="text-sm text-ink-3">The DXF is the drawing on the ground, with its points, lines and labels. The title block and any words you added to the paper are in the PDF and the SVG.</p>
                {view.sheet.pages.length === 1 ? (
                  <a href={`${base}/export/svg?version=${data.drawing.version}`} className={buttonClasses("secondary", "md", "justify-start")}>
                    <DownloadSimpleIcon size={16} weight="bold" aria-hidden />
                    SVG<span className="font-normal text-ink-3 max-sm:hidden">(the sheet as a vector drawing, to scale)</span>
                  </a>
                ) : (
                  <div className="mt-1 grid gap-1.5">
                    <p className="text-sm text-ink-2">SVG, the sheet as a vector drawing to scale, one file a page:</p>
                    <div className="flex flex-wrap gap-2">
                      {view.sheet.pages.map((_, i) => (
                        <a key={i} href={`${base}/export/svg?version=${data.drawing.version}&page=${i + 1}`} aria-label={`SVG of the ${pageName(view.sheet.pages, i).toLowerCase()}`} className={buttonClasses("secondary", "sm")}>
                          <DownloadSimpleIcon size={16} weight="bold" aria-hidden />
                          {pageName(view.sheet.pages, i)}
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            <div className="mt-2 grid gap-2">
              <a href={`${base}/export/csv?version=${data.drawing.version}`} className={buttonClasses("ghost", "md", "justify-start")}>
                <DownloadSimpleIcon size={16} weight="bold" aria-hidden />
                Points as CSV
              </a>
              {view.blocksData.length === 0 ? (
                <>
                  <a href={`${base}/export/lots?version=${data.drawing.version}`} className={buttonClasses("ghost", "md", "justify-start")}>
                    <DownloadSimpleIcon size={16} weight="bold" aria-hidden />
                    Lot schedule as CSV<span className="font-normal text-ink-3 max-sm:hidden">(areas, hectares, A-R-P)</span>
                  </a>
                  <a href={`${base}/export/geojson?version=${data.drawing.version}`} className={buttonClasses("ghost", "md", "justify-start")}>
                    <DownloadSimpleIcon size={16} weight="bold" aria-hidden />
                    Points and lots as GeoJSON
                  </a>
                </>
              ) : null}
              <a href={`${base}/export/report?version=${data.drawing.version}&inline=1`} target="_blank" rel="noopener" className={buttonClasses("ghost", "md", "justify-start")}>
                <ListChecksIcon size={16} weight="bold" aria-hidden />
                Checks and sources report<span className="font-normal text-ink-3 max-sm:hidden">(PDF to file with the plan)</span>
              </a>
            </div>
            <p className="mt-4 text-sm text-ink-3">
              Every file is made from version {data.drawing.version} and recorded with its fingerprint in this project&apos;s history.{approval ? "" : " Until the surveyor approves this version, the sheet says DRAFT."}
            </p>
          </Card>

          <div className="grid gap-6">
            <Card>
              <CardTitle icon={PrinterIcon}>Printing to scale</CardTitle>
              <p className="mt-1 text-sm text-ink-2">
                This plan is laid out on <span className="font-medium text-ink">{printing.sheet}</span>.
              </p>
              <ol className="mt-3 grid list-decimal gap-1.5 pl-5 text-sm text-ink-2">
                {printing.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <Link href={`${base}?step=plan&tab=sheet`} className="mt-2 inline-flex min-h-10 items-center font-medium text-sm text-accent underline-offset-2 hover:underline pointer-coarse:min-h-11">
                Change the paper or scale on the Sheet tab
              </Link>
            </Card>

            <Card>
              <CardTitle icon={SealCheckIcon}>Surveyor&apos;s approval</CardTitle>
              <div className="mt-4 grid gap-3">
                {lapsed ? (
                  <Notice tone="warning">
                    {lapsed.reason === "crs_changed"
                      ? `The approval of version ${data.drawing.version} no longer applies: the project's coordinate system changed after it. The surveyor can review and approve it again.`
                      : `The approval of version ${data.drawing.version} no longer matches the plan computed now: a point it covers was corrected, or Farbaek's checks changed. Save it as a new version, then the surveyor can check and approve that one.`}
                  </Notice>
                ) : null}
                {lapsed?.reason === "content_changed" && !sample ? (
                  <ConfirmAction
                    action={saveAgainForApprovalAction}
                    fields={{ projectId, baseVersion: data.drawing.version }}
                    trigger={
                      <>
                        <FloppyDiskIcon size={16} weight="bold" aria-hidden />
                        Save it as a new version
                      </>
                    }
                    question={`Save version ${data.drawing.version} again as version ${data.drawing.version + 1}, so it can be checked and approved as the plan is computed now? Version ${data.drawing.version} and its approval stay in the history.`}
                    confirmLabel={`Save as version ${data.drawing.version + 1}`}
                    pendingLabel="Saving…"
                    keepLabel="Not now"
                    danger={false}
                    disabledReason={readOnly}
                  />
                ) : null}
                {approval ? (
                  <>
                    <StatusBadge status="done" label="Approved by surveyor" />
                    <p className="text-sm text-ink-2">
                      Version {approval.drawing_version} was approved by {String(approval.surveyor.name ?? "the surveyor")} on <LocalTime iso={approval.approved_at} date />.
                    </p>
                    <p className="font-mono text-xs text-ink-3 break-all">SHA-256 {approval.content_sha256}</p>
                  </>
                ) : sample ? (
                  <p className="text-sm text-ink-2">The Sample can&apos;t be approved: it isn&apos;t a real survey.</p>
                ) : !named ? (
                  <p className="text-sm text-ink-2">Choose the responsible surveyor in the Plan step. Only they can approve.</p>
                ) : named === me ? (
                  <ApproveForm projectId={projectId} version={data.drawing.version} confirms={drawnWithoutDoubt(doc, data.points, view.findings)} disabledReason={readOnly ?? (lapsed?.reason === "content_changed" ? "Save it as a new version first (above): this one already has an approval that no longer matches." : view.blocksApproval.length > 0 ? `First: ${view.blocksApproval[0]!.message}` : null)} />
                ) : (
                  <>
                    <StatusBadge status="pending" label="Waiting" />
                    <p className="text-sm text-ink-2">Waiting for {personName(named, data.profiles, me)} to review and approve version {data.drawing.version}.</p>
                  </>
                )}
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {step === "history" ? (
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          {compareWith ? (
            <Card className="lg:col-span-2">
              <CardTitle icon={ArrowsLeftRightIcon}>
                Version {compareWith} to version {data.drawing.version}
              </CardTitle>
              {!earlier ? (
                <p className="mt-3 text-sm text-ink-2">Version {compareWith} couldn&apos;t be read.</p>
              ) : !earlier.readable ? (
                <p className="mt-3 text-sm text-ink-2">Version {compareWith}&apos;s saved settings couldn&apos;t be read, so it can&apos;t be compared.</p>
              ) : changes && changes.length === 0 ? (
                <p className="mt-3 text-sm text-ink-2">Nothing on the plan changed between these versions.</p>
              ) : (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  {changeAreas.map((area) => (
                    <section key={area} aria-label={area} className="grid content-start gap-1.5">
                      <h3 className="text-sm font-medium text-ink">{area}</h3>
                      <ul className="grid list-disc gap-1 pl-5 text-sm text-ink-2">
                        {changes!
                          .filter((c) => c.area === area)
                          .map((c, i) => (
                            <li key={i} className="break-words">
                              {c.text}
                            </li>
                          ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
              <p className="mt-4 text-sm text-ink-3">Versions change the drawing, never a point. A correction to a point applies to every version and is listed under Corrections to points.</p>
            </Card>
          ) : null}
          <Card>
            <CardTitle icon={ClockCounterClockwiseIcon}>Versions</CardTitle>
            <ul className="mt-3 grid gap-2">
              {data.versions.map((v) => (
                <li key={v.version} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                  <span className="font-medium text-ink">Version {v.version}</span>
                  <span className="text-ink-2">{v.note ?? "Saved"}</span>
                  <span className="text-ink-3">
                    {isoDate(v.createdAt)}, by {personName(v.createdBy, data.profiles, me)}
                  </span>
                  {versionApproval(v.version)}
                  {v.version !== data.drawing.version && !sample ? (
                    <Link href={`${base}?step=history&compare=${v.version}`} aria-current={compareWith === v.version ? "true" : undefined} className="inline-flex min-h-11 items-center gap-1.5 font-medium text-accent underline-offset-4 hover:underline">
                      <ArrowsLeftRightIcon size={16} weight="bold" aria-hidden />
                      Compare with version {data.drawing.version}
                    </Link>
                  ) : null}
                  {/* Stage 307, ADR 0312: an earlier version saved as the newest, so an update is undone as a whole. Every version is kept. */}
                  {v.version < data.drawing.version && !sample ? (
                    <ConfirmAction
                      className="basis-full"
                      action={bringBackSurveyVersionAction}
                      fields={{ projectId, baseVersion: data.drawing.version, version: v.version }}
                      trigger={
                        <>
                          <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden />
                          Bring back version {v.version}
                        </>
                      }
                      triggerVariant="ghost"
                      question={`Make the plan as it was at version ${v.version}? It's saved as a new version; version ${data.drawing.version} and every other stay in the history, so you can bring them back too. The points don't change: a correction to one stays.`}
                      confirmLabel={`Bring back version ${v.version}`}
                      pendingLabel="Bringing it back…"
                      keepLabel="Keep the plan as it is"
                      danger={false}
                      disabledReason={readOnly}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardTitle icon={DownloadSimpleIcon}>Exports</CardTitle>
            {data.exports.length === 0 ? (
              <p className="mt-3 text-sm text-ink-2">No files made yet.</p>
            ) : (
              <ul className="mt-3 grid gap-2">
                {data.exports.map((x, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                    <span className="font-medium text-ink">{exportName(x)}</span>
                    <span className="text-ink-2">version {x.drawing_version}</span>
                    <span className="text-ink-3">
                      {isoDate(x.created_at)}, by {personName(x.created_by, data.profiles, me)}
                    </span>
                    <span className="font-mono text-xs text-ink-3">{x.sha256.slice(0, 12)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="lg:col-span-2">
            <CardTitle icon={PencilSimpleIcon}>Corrections to points</CardTitle>
            {data.corrections.length === 0 ? (
              <p className="mt-3 text-sm text-ink-2">None: every point has the values its file gave it.</p>
            ) : (
              <>
                <p className="mt-1 text-sm text-ink-2">Newest first. Each point&apos;s field values are kept as imported, and its card on the drawing puts them back.</p>
                <ul className="mt-3 grid gap-3">
                  {correctionReportLines(data.points, data.corrections, (id) => personName(id, data.profiles, me)).map((c, i) => (
                    <li key={i} className="grid gap-1 text-sm">
                      <span className="text-ink">{c.line}</span>
                      <span className="text-xs text-ink-3 tabular">{c.values}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>
      ) : null}

      {step === "settings" ? (
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          <Card>
            <CardTitle icon={GearSixIcon}>Project settings</CardTitle>
            <div className="mt-4">
              <SurveyProjectSettingsForm projectId={projectId} name={data.project.name} crsId={data.project.crsId} confirmed={Boolean(data.project.crsConfirmedAt)} disabledReason={readOnly} />
            </div>
          </Card>
          <Card>
            <CardTitle icon={ArchiveIcon}>Archive</CardTitle>
            <p className="mt-2 text-sm text-ink-2">An archived project leaves the list and takes no more edits. Its points, versions, approvals and history are kept.</p>
            {readOnly ? (
              <p className="mt-3 text-sm text-ink-3">{readOnly}</p>
            ) : (
              <form action={archiveSurveyProjectAction} className="mt-4">
                <input type="hidden" name="projectId" value={projectId} />
                <button type="submit" className={buttonClasses("secondary", "sm")}>
                  Archive this project
                </button>
              </form>
            )}
          </Card>
        </div>
      ) : null}
    </div>
  );
}
