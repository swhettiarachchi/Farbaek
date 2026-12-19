"use client";

import { ArrowClockwiseIcon, CameraIcon, CheckCircleIcon, CircleNotchIcon, FileTextIcon, FloppyDiskIcon, InfoIcon, MapPinSimpleIcon, PenNibIcon, PencilSimpleIcon, QuestionIcon, TrashIcon, WarningCircleIcon, XIcon } from "@/components/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { applyReview, editableKey, itemWords, itemsInReview, rawTokens, replacedByDraft, withEdits, type AcceptedItem } from "@/core/survey/ai-draft";
import { sideWords } from "@/core/survey/autosurvey/details-placement";
import { itemLabel } from "@/core/survey/compare";
import { lotName, type SurveyDocument } from "@/core/survey/document";
import { bringBack, keepReview } from "@/core/survey/kept-review";
import { figuresSentence } from "@/core/survey/oldplan/start";
import { inventorySentence } from "@/core/survey/oldplan/inventory";
import { detailsTrust, trustCounts, waitingSentence, type Trust } from "@/core/survey/oldplan/trust";
import { figuresCount, whereDetail } from "@/core/survey/oldplan/where";
import type { SurveyPoint } from "@/core/survey/parcel";
import { buildPlan } from "@/core/survey/view";
import { draftSurveyPlanAction, readOldPlanAction, type SurveyDraftState } from "@/app/app/survey/ai-actions";
import { forgetUnusedScansAction, saveSurveyDrawingAction } from "@/app/app/survey/actions";
import { Card, CardTitle } from "@/components/app/primitives";
import { ReportResult } from "@/components/tasks/report-result";
import { buttonClasses } from "@/components/ui/button";
import { LABEL_CLASSES, inputClasses, textareaClasses } from "@/components/ui/field";
import { StatusBadge } from "@/components/ui/status-badge";
import { TrustBadge } from "./old-plan-read";
import { shrink } from "./photo";
import { SheetSvg } from "./sheet-svg";
import { reviewKey, stage, staged, unstage } from "./staging";

const BRIEF_MAX = 4_000;
/** Photos of an old plan or deed at a time (PHOTO_LIMITS.count): a plan is often photographed in parts. */
const PHOTO_MAX = 6;
/** A scanned PDF's size, as the server takes it (PHOTO_LIMITS.pdfBytes). */
const PDF_MAX = 3_000_000;
/** Everything in one read, as the server takes it (PHOTO_LIMITS.totalBytes), under the 6 MB a request carries. */
const TOTAL_MAX = 5_500_000;

export interface DraftPanelProps {
  projectId: string;
  baseVersion: number;
  document: SurveyDocument;
  points: SurveyPoint[];
  crsId: string;
  crsConfirmation: string | null;
  /** The project's points were worked out from an old plan's figures (the server's record of the import). */
  pointsFromOldPlan?: boolean;
  /** Why drafting from a description is off, or null when it works. */
  draftOff: string | null;
  /** Why reading a photo is off, or null when it works. */
  readOff: string | null;
  /** The AI provider's name for the consent line, such as "Claude". */
  provider: string | null;
  /** What the AI costs here, in a sentence (ADR 0212): free while Survey Studio is tested, or the workspace's own key. */
  aiCost: string;
  /** Whether this Farbaek can keep an old plan's scans with the plan (schema v113): the choice is offered only where it can. */
  canKeepScans?: boolean;
  /** The workspace, and the signed-in person (null in the demo): whose browser keeps a review while it's open (stage 353). */
  orgId: string;
  userId: string | null;
}

type Done = Extract<SurveyDraftState, { status: "done" }>;
interface Photo {
  name: string;
  /** A scanned PDF, sent as it is: Claude reads its pages (stage 296). */
  pdf?: boolean;
  blob: Blob;
  url: string;
}

/** A photo shrunk in the browser to what the model reads, as JPEG: smaller to send, and its original never leaves the device. */
const KIND_ORDER = ["lot", "road", "adjoining", "sheet", "notes"] as const;
const KIND_TITLES: Record<(typeof KIND_ORDER)[number], string> = { lot: "Lots", road: "Roads", adjoining: "Adjoining lands", sheet: "Title and boundaries", notes: "Notes" };
const kindOf = (key: string): (typeof KIND_ORDER)[number] => (key.startsWith("lot:") ? "lot" : key.startsWith("road:") ? "road" : key.startsWith("adjoining:") ? "adjoining" : key === "notes" ? "notes" : "sheet");
/** A read of an old plan or deed, grouped by where each detail goes on the new plan (stage 350). */
const PLACE_ORDER = ["title", "bounded", "drawing"] as const;
const PLACE_TITLES: Record<(typeof PLACE_ORDER)[number], string> = { title: "Title", bounded: "Bounded as follows", drawing: "On the drawing" };
const placeOf = (key: string): (typeof PLACE_ORDER)[number] => (key.startsWith("sheet.boundaries.") ? "bounded" : key.startsWith("sheet.") || key === "notes" ? "title" : "drawing");
const TO_PLACE_HOW: Record<"gate" | "well" | "building" | "note", string> = {
  gate: "Place it from the Symbols tab beside the drawing on the Plan step.",
  well: "Place it from the Symbols tab beside the drawing on the Plan step.",
  building: "Draw it from its surveyed corners, if this survey measured it.",
  note: "Add it as a note on the Plan step if it belongs on the new plan.",
};
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** One write to the browser's store after another, so a review saved or discarded is never kept again by a write still on its way. */
const serial = (chain: { current: Promise<unknown> }, write: () => Promise<unknown>) => (chain.current = chain.current.then(write, write));

export function DraftPanel(props: DraftPanelProps) {
  const router = useRouter();
  const [brief, setBrief] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [shrinking, setShrinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Done | null>(null);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(new Set());
  // Suggestions taken, and the surveyor's own words for items, before saving (stage 350).
  const [adopted, setAdopted] = useState<ReadonlySet<string>>(new Set());
  // The earlier plan the old plan cites, taken for a plan that redraws the same survey (stage 350 production check).
  const [redraw, setRedraw] = useState(false);
  const [edits, setEdits] = useState<Readonly<Record<string, string>>>({});
  const [editing, setEditing] = useState<{ key: string; value: string } | null>(null);
  const [running, startRunning] = useTransition();
  const [saving, startSaving] = useTransition();
  const [which, setWhich] = useState<"draft" | "read" | null>(null);
  // An old plan's printed bearings and distances (stage 360): asked for by default where the project has no survey of its own to draw from.
  const [figures, setFigures] = useState(props.points.length === 0);
  // Its scans kept with the plan, so each detail can be shown where it was read: only when the surveyor chooses it.
  const [keep, setKeep] = useState(false);

  // The review is kept in this browser while it's open (stage 353, ADR 0356): a deploy that fails a save, or a reload, brings it back
  // as it was left, on the same version of the plan.
  const keptAt = props.userId ? reviewKey(props.orgId, props.userId, props.projectId) : null;
  const reviewId = `draft-review-${props.projectId}`;
  const noticeId = `draft-notice-${props.projectId}`;
  // Set once a read starts or a review ends on this page, so a review kept before never takes its place.
  const settled = useRef(false);
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  // When the read on the page was first kept: a week from then it's put away, however often it's opened (ADR 0356).
  const since = useRef(0);
  const [broughtBack, setBroughtBack] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // A save that never reached Farbaek or whose answer never came back, as when a deploy lands: the page is offered to reload.
  const [unsent, setUnsent] = useState(false);

  useEffect(() => {
    if (!keptAt) return;
    let live = true;
    void staged<unknown>(keptAt).then((look) => {
      if (!live || settled.current || look.status !== "found") return;
      const back = bringBack(look.value, { projectId: props.projectId, version: props.baseVersion }, Date.now());
      if (back.status !== "back") {
        void serial(writes, () => unstage(keptAt));
        setNotice(
          back.status === "moved"
            ? back.sent
              ? `Your save of the read you were checking may have gone through: the plan is now version ${props.baseVersion}. Look for it on the Plan step, and read it again if it isn't there.`
              : `The plan changed to version ${props.baseVersion} after the read you were checking was made, so the read can't be saved onto it and was put away. Read it again.`
            : back.status === "expired"
              ? "The read you were checking was made more than a week ago, so it was put away. Read it again."
              : "The read you were checking couldn't be brought back. Read it again.",
        );
        return;
      }
      since.current = back.since;
      setResult({ status: "done", ...back.result });
      setRemoved(back.choices.removed);
      setConfirmed(back.choices.confirmed);
      setAdopted(back.choices.adopted);
      setRedraw(back.choices.redraw);
      setEdits(back.choices.edits);
      setBroughtBack(true);
    });
    return () => {
      live = false;
    };
  }, [keptAt, props.projectId, props.baseVersion]);

  // Kept as it changes: every choice made on the review is in the browser before the next press.
  useEffect(() => {
    if (!keptAt || !result) return;
    const kept = keepReview(props.projectId, result, { removed, confirmed, adopted, redraw, edits }, { since: since.current });
    void serial(writes, () => stage(keptAt, kept));
  }, [keptAt, props.projectId, result, removed, confirmed, adopted, redraw, edits]);

  // What came back is often folded away under "Other ways to draw the plan": it's opened, shown, and its line takes the focus, so a
  // screen reader says it.
  useEffect(() => {
    if (!broughtBack && !notice) return;
    const el = document.getElementById(broughtBack ? reviewId : noticeId);
    if (!el) return;
    for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
    el.scrollIntoView({ block: "start" });
    (broughtBack ? document.getElementById(`${reviewId}-back`) : el)?.focus({ preventScroll: true });
  }, [broughtBack, notice, reviewId, noticeId]);

  // Object URLs of the photo previews, released when the panel goes away.
  const urls = useRef<string[]>([]);
  useEffect(() => {
    const list = urls.current;
    return () => list.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  // The point numbers the description names, as it's typed. A number beside them that isn't a point is probably a typo.
  const named = useMemo(() => {
    const known = new Set(props.points.map((p) => p.pointId.toLowerCase()));
    const tokens = rawTokens(brief);
    const isKnown = (t: string | undefined) => t !== undefined && known.has(t.toLowerCase());
    const found = new Set(tokens.filter((t) => isKnown(t)).map((t) => t.toLowerCase()));
    const unknown = [...new Set(tokens.filter((t, i) => /^\d+[a-z]?$/i.test(t) && !isKnown(t) && (isKnown(tokens[i - 1]) || isKnown(tokens[i + 1]))))].slice(0, 6);
    return { known: found.size, unknown };
  }, [brief, props.points]);

  const review = useMemo(() => ({ removed, confirmed, adopted, redraw }), [removed, confirmed, adopted, redraw]);
  const proposal = useMemo(() => (result ? withEdits(applyReview(props.document, result, review), edits) : null), [result, props.document, review, edits]);
  const preview = useMemo(() => (proposal ? buildPlan({ points: props.points, document: proposal, crsId: props.crsId, crsConfirmation: props.crsConfirmation, surveyor: null, approval: null, pointsFromOldPlan: props.pointsFromOldPlan === true }) : null), [proposal, props.points, props.crsId, props.crsConfirmation, props.pointsFromOldPlan]);

  const take = (r: SurveyDraftState) => {
    if (r.status === "error") return setError(r.message);
    if (r.status !== "done") return;
    since.current = Date.now();
    setResult(r);
    setRemoved(new Set());
    setConfirmed(new Set());
    setAdopted(new Set());
    setRedraw(false);
    setEdits({});
    setEditing(null);
    setError(null);
    setBroughtBack(false);
    setUnsent(false);
  };

  const draft = () => {
    settled.current = true;
    setWhich("draft");
    setError(null);
    setNotice(null);
    // A request a deploy cuts off is said, and the description stays as typed.
    startRunning(async () =>
      take(
        await draftSurveyPlanAction({ projectId: props.projectId, baseVersion: props.baseVersion, brief }).catch(
          (): SurveyDraftState => ({ status: "error", message: "The description didn't reach Farbaek, or its answer didn't come back: Farbaek may be updating. Your words are still here. Draft the plan again in a minute." }),
        ),
      ),
    );
  };

  const read = () => {
    settled.current = true;
    setWhich("read");
    setError(null);
    setNotice(null);
    // Within what one request carries (stage 296): checked here, so a request too large to send is said, not lost.
    if (photos.reduce((sum, p) => sum + p.blob.size, 0) > TOTAL_MAX) return setError("The photos and scans are too large together. Remove one, or use a smaller scan.");
    startRunning(async () => {
      const form = new FormData();
      form.set("projectId", props.projectId);
      form.set("baseVersion", String(props.baseVersion));
      // The press on "Read" under the line that says where the scans go is the say-so.
      form.set("consent", "yes");
      if (figures) form.set("figures", "yes");
      if (keep && props.canKeepScans) form.set("keep", "yes");
      // Under the surveyor's own file names, so the plan can say which scan each detail was read from.
      photos.forEach((p, i) => form.append("photo", p.pdf ? new File([p.blob], p.name || `scan-${i + 1}.pdf`, { type: "application/pdf" }) : new File([p.blob], p.name || `photo-${i + 1}.jpg`, { type: "image/jpeg" })));
      take(
        await readOldPlanAction(form).catch(
          (): SurveyDraftState => ({ status: "error", message: "The photos couldn't be sent, or their answer didn't come back. They may be too large together: remove one, or use a smaller scan. Or Farbaek may be updating: read them again in a minute." }),
        ),
      );
    });
  };

  const choose = async (files: File[]) => {
    if (files.length === 0) return;
    setError(null);
    const room = PHOTO_MAX - photos.length;
    if (files.length > room) setError(`Up to ${PHOTO_MAX} photos at a time.`);
    // The picker stays off while these are shrunk, so a second pick can't pass the limit.
    setShrinking(true);
    const added: Photo[] = [];
    for (const f of files.slice(0, room)) {
      // A scanned PDF goes as it is, within its size: the server reads it by its own bytes (stage 296).
      if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) {
        if (f.size > PDF_MAX) setError(`${f.name} is larger than ${PDF_MAX / 1_000_000} MB. Scan it at a lower resolution, or photograph its pages.`);
        else added.push({ name: f.name, blob: f, url: "", pdf: true });
        continue;
      }
      try {
        const blob = await shrink(f);
        const url = URL.createObjectURL(blob);
        urls.current.push(url);
        added.push({ name: f.name, blob, url });
      } catch {
        setError(`Farbaek couldn't open ${f.name}. Use a JPEG or PNG photo or scan.`);
      }
    }
    setPhotos((p) => [...p, ...added].slice(0, PHOTO_MAX));
    setShrinking(false);
  };

  const removePhoto = (i: number) =>
    setPhotos((p) => {
      URL.revokeObjectURL(p[i]!.url);
      return p.filter((_, j) => j !== i);
    });

  const save = () => {
    if (!proposal || !result) return;
    setError(null);
    setUnsent(false);
    startSaving(async () => {
      const note = result.source === "ai_brief" ? "Drafted from your description" : "Details read from an old plan or deed";
      // Kept with a mark that its save is on its way, so a reload that finds the plan saved can say this save may have gone through;
      // and whether the browser keeps it at all decides what a failed save says.
      const choices = { removed, confirmed, adopted, redraw, edits };
      const kept = keptAt !== null && (await serial(writes, () => stage(keptAt, keepReview(props.projectId, result, choices, { since: since.current, sent: true })))) === true;
      // A deploy restarts the server: a save sent while one lands fails, and the review stays as it is.
      const r = await saveSurveyDrawingAction({ projectId: props.projectId, baseVersion: result.baseVersion, document: proposal, note }).catch(() => null);
      if (r === null) {
        setUnsent(kept);
        return setError(
          kept
            ? "The save didn't reach Farbaek, or its answer didn't come back: Farbaek may be updating. This browser keeps your review, so reload the page in a minute and it comes back as you left it."
            : "The save didn't reach Farbaek, or its answer didn't come back: Farbaek may be updating. Keep this page open and save again in a minute: this browser couldn't keep your review.",
        );
      }
      if (r.status === "error") {
        // Refused, so not saved: the mark comes off.
        if (keptAt) void serial(writes, () => stage(keptAt, keepReview(props.projectId, result, choices, { since: since.current })));
        return setError(r.message);
      }
      settled.current = true;
      if (keptAt) await serial(writes, () => unstage(keptAt));
      // Figures copied from the old plan wait on this step, to be checked before anything is drawn from them.
      router.push(newFigures ? `/app/survey/${props.projectId}?step=draft#old-plan-figures` : `/app/survey/${props.projectId}?step=plan`);
      router.refresh();
    });
  };

  // Whether this read brought figures the plan doesn't keep yet, and what they came to: from the read itself, or from the record when
  // the review was brought back without it.
  const readFigures = proposal?.detailsRead?.figures;
  const newFigures = Boolean(readFigures && readFigures.at !== props.document.detailsRead?.figures?.at);
  const figuresSaid = result?.figures ? figuresSentence(result.figures) : newFigures && readFigures ? figuresSentence({ reads: readFigures.reads === 2 ? 2 : 1, ...figuresCount(readFigures), replaces: false, dropped: [], questions: [] }) : "";

  const discard = () => {
    // A read that is thrown away takes its kept scans with it: none stays for a read that isn't on the plan.
    if (result?.scansKept === true) void forgetUnusedScansAction({ projectId: props.projectId }).catch(() => null);
    settled.current = true;
    if (keptAt) void serial(writes, () => unstage(keptAt));
    setBroughtBack(false);
    setUnsent(false);
    setError(null);
    setResult(null);
    setRemoved(new Set());
    setConfirmed(new Set());
    setAdopted(new Set());
    setRedraw(false);
    setEdits({});
    setEditing(null);
  };

  if (result && proposal) {
    const items = itemsInReview(result, proposal, review);
    const fromPhoto = result.source === "ai_photo";
    // A photo's read is grouped by where each detail goes; a description's by what it is.
    const groups = fromPhoto
      ? PLACE_ORDER.map((k) => ({ kind: k, title: PLACE_TITLES[k], items: items.filter((a) => placeOf(a.key) === k) })).filter((g) => g.items.length > 0)
      : KIND_ORDER.map((k) => ({ kind: k, title: KIND_TITLES[k], items: items.filter((a) => kindOf(a.key) === k) })).filter((g) => g.items.length > 0);
    const suggestions = result.suggestions ?? [];
    const toPlace = proposal.detailsRead?.toPlace ?? [];
    const legend = proposal.detailsRead?.legend ?? [];
    // What saving would drop of the plan's own: never what a read only names or adds beside it.
    const gone = replacedByDraft(props.document, proposal);
    const replaces = [
      gone.lots > 0 ? count(gone.lots, "lot", "lots") : null,
      gone.roads > 0 ? count(gone.roads, "road", "roads") : null,
      gone.adjoining > 0 ? count(gone.adjoining, "adjoining land", "adjoining lands") : null,
    ].filter(Boolean);
    const page = preview?.sheet.pages[0];
    // How sure each detail's read is, from tested rules, and where on which scan it was read (stage 360).
    const trust: Map<string, Trust> = fromPhoto ? detailsTrust(proposal) : new Map();
    const trustSaid = waitingSentence(trustCounts(items.flatMap((a) => (trust.has(a.key) && proposal.provenance[a.key]?.reviewed !== true ? [trust.get(a.key)!] : []))));
    const row = (a: AcceptedItem) => {
      const checked = proposal.provenance[a.key]?.reviewed === true;
      const sure = trust.get(a.key);
      const where = fromPhoto ? whereDetail(proposal, a.key) : null;
      const canEdit = fromPhoto && editableKey(a.key);
      // A title field said as its name and its words now, so a change shows at once; a label or a word as read, with its words now.
      const name = canEdit && a.key.startsWith("sheet.") ? itemLabel(a.key) : null;
      const words = canEdit ? itemWords(proposal, a.key) : "";
      const shown = name ? `${name}: ${words}` : edits[a.key] ? a.label.replace(itemWords(result.document, a.key), words) : a.label;
      if (editing?.key === a.key)
        return (
          <li key={a.key} className="grid gap-2 rounded-sm bg-canvas-2 p-3 ring-1 ring-line">
            <label className="grid gap-1.5">
              <span className={LABEL_CLASSES}>{name ?? "Its words"}</span>
              <input
                autoFocus
                value={editing.value}
                onChange={(e) => setEditing({ key: a.key, value: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && editing.value.trim()) {
                    setEdits((m) => ({ ...m, [a.key]: editing.value }));
                    setEditing(null);
                  }
                  if (e.key === "Escape") setEditing(null);
                }}
                className={inputClasses()}
              />
            </label>
            <span className="flex flex-wrap gap-2">
              <button type="button" disabled={!editing.value.trim()} onClick={() => (setEdits((m) => ({ ...m, [a.key]: editing.value })), setEditing(null))} className={buttonClasses("primary", "sm")}>
                <CheckCircleIcon size={16} weight="bold" aria-hidden />
                Use these words
              </button>
              <button type="button" onClick={() => setEditing(null)} className={buttonClasses("ghost", "sm")}>
                Cancel
              </button>
            </span>
          </li>
        );
      return (
        <li key={a.key} className="grid gap-2 rounded-sm bg-canvas-2 p-3 ring-1 ring-line sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <span className="grid min-w-0 gap-0.5">
            <span className="break-words text-sm text-ink">{shown}</span>
            {fromPhoto && a.evidence && a.evidence !== words ? <span className="break-words text-sm text-ink-3">Read as: {a.evidence}</span> : null}
            {where ? <span className="break-words text-sm text-ink-3">From {where.said}.</span> : null}
            {sure && !checked && sure.level !== "sure" ? <span className="text-sm text-ink-2">{sure.why.join(" ")}</span> : null}
          </span>
          <span className="flex flex-wrap items-center gap-2">
            {canEdit ? (
              <button type="button" aria-label={`Change the words of ${shown}`} onClick={() => setEditing({ key: a.key, value: words })} className={buttonClasses("ghost", "icon")}>
                <PencilSimpleIcon size={16} weight="bold" aria-hidden />
              </button>
            ) : null}
            {sure && !checked ? <TrustBadge trust={sure} /> : null}
            {checked ? (
              <StatusBadge status="done" label="Checked" />
            ) : (
              <button type="button" onClick={() => setConfirmed((s) => new Set(s).add(a.key))} className={buttonClasses("secondary", "sm")}>
                <CheckCircleIcon size={16} weight="bold" aria-hidden />
                Looks right
              </button>
            )}
            <button
              type="button"
              aria-label={`Take out ${shown}`}
              onClick={() => {
                setRemoved((s) => new Set(s).add(a.key));
                setEdits((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== a.key)));
              }}
              className={buttonClasses("ghost", "icon")}
            >
              <TrashIcon size={16} weight="bold" aria-hidden />
            </button>
          </span>
        </li>
      );
    };
    return (
      <Card id={reviewId} className="scroll-mt-24">
        <CardTitle icon={CheckCircleIcon}>Check the draft</CardTitle>
        <p className="mt-1 text-sm text-ink-2">
          {result.source === "ai_brief" ? "Read from your description." : "Read from your photos."} Every area, extent and width on the sheet is computed from your points, not by the AI. Mark each item as right, take out what isn&apos;t, then save it as a new version. You can change anything afterwards on the Lots and Plan steps.
        </p>
        {broughtBack ? (
          <p id={`${reviewId}-back`} role="status" tabIndex={-1} className="mt-3 text-sm text-ink outline-none">
            Brought back as you left it. This browser keeps your review for a week, until you save or discard it or sign out.
          </p>
        ) : null}
        {replaces.length > 0 ? <p className="mt-3 text-sm text-ink">The draft replaces the plan&apos;s {replaces.length > 1 ? `${replaces.slice(0, -1).join(", ")} and ${replaces[replaces.length - 1]}` : replaces[0]}. Take out every drafted one of a kind to keep the plan&apos;s own.</p> : null}

        <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="grid content-start gap-5">
            {groups.length === 0 ? <p className="text-sm text-ink-2">{newFigures ? "No title details are left from this read. Save it to keep the figures copied from the old plan." : "Nothing from the draft is left. Discard it, or draft again."}</p> : null}
            {trustSaid ? <p className="text-sm text-ink">{trustSaid}</p> : null}
            {figuresSaid ? (
              <p className="flex items-start gap-2 text-sm text-ink-2">
                <InfoIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-info" aria-hidden />
                <span>
                  {figuresSaid}
                  {newFigures ? " Once you save, they wait on this step for you to check against the paper. Nothing is drawn from them until you say so." : ""}
                </span>
              </p>
            ) : null}
            {result.inventory ? (
              <p className="flex items-start gap-2 text-sm text-ink-2">
                <InfoIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-info" aria-hidden />
                <span>
                  {inventorySentence(result.inventory)}
                  {result.inventory.missed ? "" : " Once you save, this step shows each line with whether the new plan has it."}
                </span>
              </p>
            ) : null}
            {result.scansKept === true ? <p className="text-sm text-ink-2">The scans are kept with this plan, so each detail can be shown where it was read.</p> : result.scansKept === false ? <p className="text-sm text-ink-2">The scans couldn&apos;t be kept this time. Everything read is here, with its words as printed.</p> : null}
            {groups.map((g) => (
              <section key={g.kind} aria-label={g.title} className="grid gap-2">
                <h3 className="text-sm font-medium text-ink">{g.title}</h3>
                <ul className="grid gap-2">{g.items.map(row)}</ul>
              </section>
            ))}

            {result.redraw ? (
              <section aria-label="The earlier plan the old plan cites" className="grid gap-2">
                <h3 className="text-sm font-medium text-ink">The earlier plan the old plan cites</h3>
                <div className="grid gap-2 rounded-sm bg-canvas-2 p-3 ring-1 ring-line">
                  <p className="break-words text-sm text-ink">{result.redraw.said}</p>
                  <p className="text-sm text-ink-3">
                    Read as the earlier plan of this land, your plan resurveys the old plan&apos;s own lot. If your plan redraws the same survey, use the earlier plan it cites
                    {result.redraw.lot ? `, and lot ${result.redraw.lot.label}` : ""} instead.
                  </p>
                  <button
                    type="button"
                    aria-pressed={redraw}
                    onClick={() => {
                      // What was marked right before changes with it, so it's checked again.
                      const keys = new Set(result.redraw!.values.map((v) => v.key));
                      setConfirmed((c) => new Set([...c].filter((k) => !keys.has(k))));
                      setRedraw((r) => !r);
                    }}
                    className={buttonClasses(redraw ? "primary" : "secondary", "sm", "w-fit")}
                  >
                    {redraw ? <CheckCircleIcon size={16} weight="fill" aria-hidden /> : null}
                    {redraw ? "Using the earlier plan it cites" : "Use the earlier plan it cites"}
                  </button>
                </div>
              </section>
            ) : null}

            {suggestions.length > 0 ? (
              <section aria-label="Differs from the plan" className="grid gap-2">
                <h3 className="text-sm font-medium text-ink">Differs from the plan</h3>
                <p className="text-sm text-ink-3">What you typed or checked stays as it is. Take the old plan&apos;s words only where they&apos;re right.</p>
                <ul className="grid gap-2">
                  {suggestions.map((sug) => {
                    const taken = adopted.has(sug.key);
                    return (
                      <li key={sug.key} className="grid gap-2 rounded-sm bg-canvas-2 p-3 ring-1 ring-line sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                        <span className="min-w-0 break-words text-sm text-ink-2">
                          <span className="text-ink">{sug.label}.</span> The plan has &ldquo;{sug.current}&rdquo;; the old plan says &ldquo;{sug.value}&rdquo;.
                        </span>
                        <button
                          type="button"
                          aria-pressed={taken}
                          aria-label={`Use the old plan's ${sug.label.toLowerCase()}`}
                          onClick={() => setAdopted((s) => { const n = new Set(s); if (taken) n.delete(sug.key); else n.add(sug.key); return n; })}
                          className={buttonClasses(taken ? "primary" : "secondary", "sm")}
                        >
                          {taken ? <CheckCircleIcon size={16} weight="fill" aria-hidden /> : null}
                          {taken ? "The old plan's words" : "Use the old plan's"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}

            {toPlace.length > 0 ? (
              <section aria-label="To place yourself" className="grid gap-2">
                <h3 className="text-sm font-medium text-ink">To place yourself</h3>
                <p className="text-sm text-ink-3">Where these stand isn&apos;t measured, so Farbaek doesn&apos;t place them. The plan keeps this list for you.</p>
                <ul className="grid gap-1.5 text-sm text-ink-2">
                  {toPlace.map((t, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <MapPinSimpleIcon size={16} weight="bold" className="mt-0.5 shrink-0 text-ink-3" aria-hidden />
                      <span>
                        <span className="text-ink">{t.text}</span>, {t.side === "inside" ? "inside the land" : t.side === "unsure" ? "on the old plan" : `on ${sideWords(t.side)}`}. {TO_PLACE_HOW[t.kind]}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {legend.length > 0 ? (
              <p className="text-sm text-ink-3">
                The old plan&apos;s Reference: {legend.map((l) => `${l.code} ${l.meaning}`).join(", ")}. The new plan&apos;s Reference lists the codes it uses.
              </p>
            ) : null}

            {result.questions.length > 0 ? (
              <section aria-label="What the draft still needs" className="grid gap-2">
                <h3 className="flex items-center gap-2 text-sm font-medium text-ink">
                  <QuestionIcon size={16} weight="bold" className="text-ink-3" aria-hidden /> What the draft still needs
                </h3>
                <ul className="grid list-disc gap-1 pl-5 text-sm text-ink-2">
                  {result.questions.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ul>
                <p className="text-sm text-ink-3">Fill these in on the Plan step, or add them to your description and draft again.</p>
              </section>
            ) : null}

            {result.dropped.length > 0 ? (
              <section aria-label="Left out" className="grid gap-2">
                <h3 className="text-sm font-medium text-ink">Left out</h3>
                <ul className="grid gap-1.5 text-sm text-ink-2">
                  {result.dropped.map((d, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-caution" aria-hidden />
                      <span>
                        <span className="text-ink">{d.what}.</span> {d.why}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>

          <div className="grid content-start gap-2">
            {page ? (
              <div className="aspect-[1/1.414] w-full overflow-hidden rounded-md bg-surface ring-1 ring-line">
                <SheetSvg page={page} label="The drafted plan sheet" className="h-full w-full" />
              </div>
            ) : null}
            <p className="text-sm text-ink-3">The sheet as it would print. Checks that stop export are on the Check step after you save.</p>
          </div>
        </div>

        {error ? (
          <p role="alert" className="mt-4 flex items-start gap-2 text-sm text-failed">
            <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
            {error}
          </p>
        ) : null}
        {unsent ? (
          <button type="button" onClick={() => window.location.reload()} className={buttonClasses("secondary", "sm", "mt-3")}>
            <ArrowClockwiseIcon size={16} weight="bold" aria-hidden />
            Reload the page
          </button>
        ) : null}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <button type="button" onClick={save} disabled={saving || (groups.length === 0 && adopted.size === 0 && proposal.detailsRead === props.document.detailsRead)} className={buttonClasses("primary", "md")}>
            {saving ? <CircleNotchIcon size={16} weight="bold" className="motion-safe:animate-spin" aria-hidden /> : <FloppyDiskIcon size={16} weight="bold" aria-hidden />}
            Save as version {result.baseVersion + 1}
          </button>
          <button type="button" onClick={discard} disabled={saving} className={buttonClasses("ghost", "md")}>
            <XIcon size={16} weight="bold" aria-hidden />
            Discard the draft
          </button>
          <ReportResult about={{ surveyProjectId: props.projectId }} className="ml-auto" />
        </div>
      </Card>
    );
  }

  const pickerOff = photos.length >= PHOTO_MAX || running || shrinking || props.readOff !== null;
  return (
    <div className="grid gap-6">
      {notice ? (
        <p id={noticeId} role="status" tabIndex={-1} className="flex scroll-mt-24 items-start gap-2 text-sm text-ink outline-none">
          <InfoIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-info" aria-hidden />
          {notice}
        </p>
      ) : null}
      <Card>
        <CardTitle icon={PenNibIcon}>Describe the job</CardTitle>
        <p className="mt-1 text-sm text-ink-2">
          Write it as you&apos;d brief someone drawing it for you: each lot and its corner points in order, roads and the points along their edges, what adjoins between which points, the land&apos;s name and where it is, the earlier plan and the dates. Farbaek reads it into the plan and
          computes every area, extent and width from your points. Nothing you didn&apos;t write is added, and each item waits for you to check it.
        </p>
        <label className="mt-4 grid gap-1.5">
          <span className={LABEL_CLASSES}>Your description</span>
          <textarea
            value={brief}
            onChange={(e) => setBrief(e.target.value.slice(0, BRIEF_MAX))}
            rows={8}
            maxLength={BRIEF_MAX}
            disabled={running || props.draftOff !== null}
            placeholder={"For example: Lot A is points 1 2 3 4. A road along points 9 and 10."}
            className={textareaClasses()}
          />
          <span className="text-sm text-ink-3">
            {named.known === 0 ? "Name the corner points by their numbers." : `Names ${named.known === 1 ? "one of your points" : `${named.known} of your points`}.`}
            {named.unknown.length > 0 ? ` Not in this project: ${named.unknown.join(", ")}.` : ""} {brief.length > BRIEF_MAX - 400 ? `${BRIEF_MAX - brief.length} characters left.` : ""}
          </span>
        </label>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" onClick={draft} disabled={running || props.draftOff !== null || brief.trim().length < 20} className={buttonClasses("primary", "md")}>
            {running && which === "draft" ? <CircleNotchIcon size={16} weight="bold" className="motion-safe:animate-spin" aria-hidden /> : <PenNibIcon size={16} weight="bold" aria-hidden />}
            {running && which === "draft" ? "Drafting the plan" : "Draft the plan"}
          </button>
          {/* Why the button is off, never a grey button with no word (stage 300). */}
          <span className="text-sm text-ink-3">
            {props.draftOff ?? (brief.trim().length < 20 ? (brief.trim().length === 0 ? "Write which points make each lot, then draft the plan." : "Write a little more: which points make each lot, by their numbers.") : props.aiCost)}
          </span>
        </div>
      </Card>

      <Card>
        <CardTitle icon={CameraIcon}>Read an old plan</CardTitle>
        <p className="mt-1 text-sm text-ink-2">
          Photograph or scan the earlier plan or the deed. Farbaek reads its title, the earlier plan&apos;s number, date and surveyor, the location, what bounds the land, the extent as stated, and what the drawing shows: the neighbours on each side, the road and where it leads, words along a side, a gate or a well. It puts each beside your own survey&apos;s sides, waiting for you to check it, and never takes points or measurements from a photo. Lay the sheet flat in even light and photograph the title and the boundaries close up.
        </p>
        <div className="mt-4 grid gap-3">
          {photos.length > 0 ? (
            <ul className="flex flex-wrap gap-3">
              {photos.map((p, i) => (
                <li key={`${i}-${p.name}`} className="grid w-28 gap-1">
                  {p.pdf ? (
                    <span className="grid aspect-square w-28 place-content-center justify-items-center gap-1 rounded-sm bg-canvas-2 p-2 text-center ring-1 ring-line">
                      <FileTextIcon size={24} weight="bold" className="text-ink-3" aria-hidden />
                      <span className="line-clamp-2 text-xs break-all text-ink-2">{p.name}</span>
                    </span>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element -- a local preview of a photo that's never uploaded as-is
                    <img src={p.url} alt={`Photo ${i + 1}, ${p.name}`} className="aspect-square w-28 rounded-sm object-cover ring-1 ring-line" />
                  )}
                  <button type="button" onClick={() => removePhoto(i)} disabled={running} className={buttonClasses("ghost", "sm")}>
                    <TrashIcon size={16} weight="bold" aria-hidden />
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <label className={`${buttonClasses("secondary", "md")} w-fit has-focus-visible:outline-2 has-focus-visible:outline-accent ${pickerOff ? "pointer-events-none opacity-50" : "cursor-pointer"}`}>
            {shrinking ? <CircleNotchIcon size={16} weight="bold" className="motion-safe:animate-spin" aria-hidden /> : <CameraIcon size={16} weight="bold" aria-hidden />}
            {shrinking ? "Preparing the photos" : photos.length === 0 ? "Choose photos or a PDF" : "Add another"}
            <input
              type="file"
              accept="image/*,application/pdf"
              multiple
              className="sr-only"
              disabled={pickerOff}
              onChange={(e) => {
                const list = [...(e.target.files ?? [])];
                e.target.value = "";
                void choose(list);
              }}
            />
          </label>
          <label className="flex min-h-11 items-start gap-3 text-sm text-ink">
            <input type="checkbox" checked={figures} disabled={running} onChange={(e) => setFigures(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]" />
            <span className="grid gap-0.5">
              <span>Also copy its bearings, distances and extents</span>
              <span className="text-ink-3">Copied twice and set side by side, then checked by Farbaek&apos;s own code: whether each lot closes, and its area beside the printed extent. It takes a minute or two longer.</span>
            </span>
          </label>
          {props.canKeepScans ? (
            <label className="flex min-h-11 items-start gap-3 text-sm text-ink">
              <input type="checkbox" checked={keep} disabled={running} onChange={(e) => setKeep(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]" />
              <span className="grid gap-0.5">
                <span>Keep the scans with this plan</span>
                <span className="text-ink-3">Everyone in this workspace can then see where on the page each detail was read. You can remove them at any time.</span>
              </span>
            </label>
          ) : null}
          <p className="text-sm text-ink-3">
            Up to {PHOTO_MAX} photos. They&apos;re sent to {props.provider ?? "the AI provider"} to be read{keep && props.canKeepScans ? "." : ", and Farbaek doesn't keep them."}
          </p>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" onClick={read} disabled={running || shrinking || props.readOff !== null || photos.length === 0} className={buttonClasses("primary", "md")}>
            {running && which === "read" ? <CircleNotchIcon size={16} weight="bold" className="motion-safe:animate-spin" aria-hidden /> : <CameraIcon size={16} weight="bold" aria-hidden />}
            {running && which === "read" ? "Reading the photos" : "Read the photos"}
          </button>
          <span className="text-sm text-ink-3">{props.readOff ?? props.aiCost}</span>
        </div>
      </Card>

      {error ? (
        <p role="alert" className="flex items-start gap-2 text-sm text-failed">
          <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      <p className="text-sm text-ink-2">
        Lines for walls, fences, drains and buildings come from your field codes, without AI:{" "}
        <Link href={`/app/survey/${props.projectId}?step=boundary`} className="font-medium text-accent underline-offset-4 hover:underline">
          suggest them on the Lots step
        </Link>
        .
      </p>
      {props.document.lots.length > 0 ? <p className="text-sm text-ink-3">The plan has {props.document.lots.map((l) => `lot ${lotName(l) || "without a label"}`).join(", ")} now.</p> : null}
    </div>
  );
}
