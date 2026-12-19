"use client";

import {
  ArrowArcLeftIcon,
  ArrowArcRightIcon,
  ArrowsInIcon,
  ArrowsOutIcon,
  CornersInIcon,
  XIcon,
  ChatCenteredTextIcon,
  CheckCircleIcon,
  EyeIcon,
  EyeSlashIcon,
  FloppyDiskIcon,
  LineSegmentsIcon,
  LockSimpleIcon,
  LockSimpleOpenIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  MapPinSimpleIcon,
  SelectionPlusIcon,
  TextAaIcon,
  CursorClickIcon,
  TrashIcon,
  WarningCircleIcon,
} from "@/components/icons";
import { useRouter } from "next/navigation";
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { unknownCodes } from "@/core/survey/codehints";
import { LAYER_IDS, pruneConstructed, type LayerId, type SurveyDocument } from "@/core/survey/document";
import { GRAMMAR } from "@/core/survey/grammar";
import type { SurveyPoint } from "@/core/survey/parcel";
import { fmt, type SurveyorDetails } from "@/core/survey/sheet/compose";
import { printBlockers, setOrientation, setPaper, sheetNow, stopsWords, type FixTab } from "@/core/survey/sheet/print-ready";
import { textWidth, toModel, toPage, type SceneItem, type SceneText, type SheetPage } from "@/core/survey/sheet/scene";
import { sourceOf, withWords, wordsFor } from "@/core/survey/sheet/in-place";
import { InPlaceWords } from "./in-place-words";
import { librarySymbol, placeParts, glyphParts, type LibrarySymbol } from "@/core/survey/symbols/library";
import { aName, lineSegments, nearestLine, newPlacedSymbol, PLACE_SNAP_PX, placementProblem, snapPlacement, turnOnLine, updatePlaced, withoutPlaced, withPlaced, type SnapTarget } from "@/core/survey/symbols/placed";
import { partsToScene, placedAt } from "@/core/survey/sheet/placed";
import type { PlacedSymbol } from "@/core/survey/document";
import { SymbolLibrary } from "./symbol-library";
import { SymbolEditor } from "./symbol-editor";
import { SymbolPreview } from "./symbol-preview";
import { refreshCorners } from "@/core/survey/construct";
import { areaWords } from "@/core/survey/drawn";
import { sidesOf, type Put } from "@/core/survey/hand-tools";
import { placesOf, removeEntity, type Edited } from "@/core/survey/manual";
import { aftermath } from "@/core/survey/assistant/proactive";
import type { Finding } from "@/core/survey/qc";
import { formatDms, toDms } from "@/core/survey/angles";
import { buildPlan, planSheet } from "@/core/survey/view";
import { LAYER_NAMES } from "@/core/survey/assistant/describe";
import { applyOps, revertPatch, type Applied, type ApplyTools, type Patch } from "@/core/survey/assistant/apply";
import { LETTERING_PRESETS, presetById } from "@/core/survey/lettering/presets";
import type { StyleName } from "@/core/survey/lettering/words";
import type { PlanOp } from "@/core/survey/assistant/ops";
import type { StepId } from "@/core/survey/assistant/reader";
import { entitiesAt, entityBounds, movableLabel, offsetKeyOf, pickedWith, pointOf, selectable, viewAround } from "@/core/survey/sheet/entities";
import { setFieldPointsShown } from "@/core/survey/field-points";
import { reconnectPoint, type ReconnectTarget } from "@/core/survey/reconnect";
import { FieldPointsPanel } from "./field-points-panel";
import type { PointCorrection } from "@/core/survey/corrections";
import { placeOnSheets } from "@/core/survey/sheet/field-points";
import { textAt } from "@/core/survey/lettering/drawn";
import { pieceName, roleOfKey, styleKeyOf } from "@/core/survey/lettering/dress";
import { alongLine, applyStyles, moveWords } from "@/core/survey/lettering/edit";
import type { LetteringStyles } from "@/core/survey/lettering/style";
import { boxPoint, drawingView, pinchView, sameGround, scaleIn, sheetPoint, type Box, type View } from "@/core/survey/sheet/view-math";
import { buttonClasses } from "@/components/ui/button";
import { StatusGlyph } from "@/components/ui/status-badge";
import { inputClasses } from "@/components/ui/field";
import { useAssistant } from "./assistant/assistant-context";
import { importNote, saysTakenBack } from "@/core/survey/oldplan/take-back";
import { AssistantPanel, type EditorBridge } from "./assistant/assistant-panel";
import { handoffKey } from "./assistant/handoff";
import { CodesPanel, SheetFields, describeSelection, type SurveyorOption } from "./plan-panels";
import { SheetSvg } from "./sheet-svg";
import { TextFrame } from "./lettering/text-frame";
import { TextPanel } from "./lettering/text-panel";
import { StylesPanel, type LetteringSetup, type StyleAsk } from "./lettering/styles-panel";
import { take as takeLettering, useLettering } from "./lettering/use-lettering";
import { alignTo, type Guides } from "./align-guides";
import { setPlanUnsaved, usePlanHeld } from "./unsaved-plan";
import { PrintPlan, useSurveyMode } from "./print-plan";
import { saveDrawing } from "./save-drawing";
import { SelectionEditor } from "./selection-editor";
import { DraftOverlay } from "./draw/draft-overlay";
import { DrawBar } from "./draw/draw-bar";
import { PointPanel, ShapePanel } from "./draw/shape-panel";
import { SnapSettings, ToolRail } from "./draw/tool-rail";
import { useDrawing } from "./draw/use-drawing";
import { AddClitch } from "./clitch-editor";
import { AddStrip } from "./strip-editor";
import { AddDimension } from "./dimension-editor";
import { FindPoint } from "./point-editor";

export type { SurveyorOption } from "./plan-panels";

export interface PlanEditorProps {
  projectId: string;
  baseVersion: number;
  initialDocument: SurveyDocument;
  points: SurveyPoint[];
  crsId: string;
  crsConfirmation: string | null;
  /** The project's points were worked out from an old plan's figures (the server's record of the import). */
  pointsFromOldPlan?: boolean;
  surveyors: SurveyorOption[];
  approval: { by: string; at: string } | null;
  /** The surveyor's details as stored with the approval, shown while the approved version is unedited. */
  approvedSurveyor: SurveyorDetails | null;
  /** Why this person can't save here (the sample, the demo, a viewer), or null when they can. */
  readOnly: string | null;
  /** Nothing can be saved here, but the plan may be changed on this screen to try the tools (the Sample, the demo; stage 365). */
  tryHere?: boolean;
  /** A version this editor saved itself, before the page catches up with it (stage 365): it stays open, with its undo, its view and its tool. */
  onSaved?: (version: number) => void;
  /** Why the drafting assistant can't ask the model here (the demo, no AI), or null; undefined leaves the assistant out. */
  assistantAiOff?: string | null;
  /** What the assistant's AI costs, in a sentence (ADR 0212). */
  assistantAiCost?: string | null;
  /** A surveyed point to open on (stage 344): selected on the Points tab and brought into view, from a link on another step. */
  focusPoint?: string | null;
  /** The corrections to the points (stage 345), which the points already carry, and who made each, by user id, in words. */
  corrections?: PointCorrection[];
  correctionNames?: Record<string, string>;
  /** The workspace's saved lettering styles (stage 371), who is choosing, and why one can't be saved here. */
  lettering?: LetteringSetup;
}


type Tab = "points" | "symbols" | "sheet" | "text" | "codes" | "layers" | "selection";
const TABS: readonly (readonly [Tab, string])[] = [
  ["points", "Points"],
  ["symbols", "Symbols"],
  ["sheet", "Sheet"],
  ["text", "Text"],
  ["codes", "Codes"],
  ["layers", "Layers"],
  ["selection", "Selected"],
];

interface History {
  stack: SurveyDocument[];
  index: number;
  /** The index that matches the last saved version. */
  saved: number;
  /** That version itself, which stays known when its place in the stack is gone (an undo past it, then a new edit). */
  savedDoc: SurveyDocument;
  coalesce: { key: string; at: number } | null;
}

const clone = (d: SurveyDocument): SurveyDocument => structuredClone(d);

export function PlanEditor(props: PlanEditorProps) {
  const router = useRouter();
  // Why nothing is saved here, and why the plan can't be changed here: on the Sample the tools can be tried, and nothing is kept.
  const cannotSave = props.readOnly;
  // Held while files are being added to it (stage 369): the version that makes takes this editor's place.
  const held = usePlanHeld();
  const readOnly = held ?? (props.tryHere ? null : cannotSave);
  const [history, setHistory] = useState<History>({ stack: [props.initialDocument], index: 0, saved: 0, savedDoc: props.initialDocument, coalesce: null });
  const doc = history.stack[history.index]!;
  // The plan as it stands now, for the assistant's changes, which can arrive after the render that sent them.
  const docRef = useRef(doc);
  // Where the history stands, moved at once by the assistant's undo and redo, so "undo, undo" in one turn sees the first.
  const historyAt = useRef({ index: history.index, length: history.stack.length });
  const pageRef = useRef<SheetPage | null>(null);
  useLayoutEffect(() => {
    docRef.current = doc;
    historyAt.current = { index: history.index, length: history.stack.length };
  });
  const dirty = history.index !== history.saved;
  // Whether there are unsaved edits now, for a press that finishes later than it started.
  const dirtyNow = useRef(dirty);
  useEffect(() => {
    dirtyNow.current = dirty;
  }, [dirty]);
  const [baseVersion, setBaseVersion] = useState(props.baseVersion);
  // A plan with its field points shown opens on the Points tab (stage 344), as does a link to one point.
  const [tab, setTab] = useState<Tab>(props.focusPoint || props.initialDocument.fieldPoints?.shown ? "points" : "sheet");
  // The area beside the sheet, or under it where the editor has no room for a column (stage 364, ADR 0372): the assistant's conversation
  // or the plan's tools, as the surveyor last chose. The room is measured, since the layout below is a container query and not a screen size.
  const assistant = useAssistant();
  const rootRef = useRef<HTMLDivElement>(null);
  const [roomy, setRoomy] = useState(false);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setRoomy(el.getBoundingClientRect().width >= 56 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // One assistant, wherever it sits. It is drawn into a holder of its own, and the holder is moved between the editor's two frames (the
  // page and full screen): a conversation in flight, or one being listened to, must not end because the sheet went full screen. While
  // the plan's tools are shown it stays mounted, out of sight.
  const onClient = useSyncExternalStore(noSubscribe, () => true, () => false);
  const landscape = useSyncExternalStore(onTurn, () => window.matchMedia(LANDSCAPE).matches, () => false);
  const [assistHolder] = useState<HTMLDivElement | null>(() => {
    if (typeof document === "undefined") return null;
    const el = document.createElement("div");
    el.style.display = "contents";
    return el;
  });
  const sideSlot = useRef<HTMLDivElement>(null);
  // Asking for a selection's details shows the tools for now, without changing what the area opens with next time. A link to a point
  // opens on the tools, where that point is.
  const [sideNow, setSideNow] = useState<"assistant" | "tools" | null>(props.focusPoint ? "tools" : null);
  // In full screen the conversation is put away until it's asked for, so the sheet has the screen.
  const [fullAssist, setFullAssist] = useState(false);
  const [selected, setSelected] = useState<string | null>(props.focusPoint ? `pt:${props.focusPoint}` : null);
  // Choosing the surveyed point to use in a place on the plan (stage 344): tapped on the drawing or typed. Null when not choosing.
  const [picking, setPicking] = useState<{ target: ReconnectTarget; from: string } | null>(null);
  // The point a row of the Points tab is pointed at, ringed on the drawing.
  const [hoverPoint, setHoverPoint] = useState<string | null>(null);
  const [pickNumber, setPickNumber] = useState("");
  // Placing a symbol from the library (stage 346): which, and whether it snaps to points and lines; each tap places one until Done.
  const [placing, setPlacing] = useState<{ symbol: string; snap: boolean } | null>(null);
  // Where the symbol being placed would go under the mouse, drawn faint; and what the last tap did.
  const [ghost, setGhost] = useState<{ target: SnapTarget } | null>(null);
  // Said over the drawing, never above it: a line appearing above would move the drawing under the next tap.
  const [placeNote, setPlaceNote] = useState<{ tone: "done" | "error"; text: string } | null>(null);
  // A surveyed point a Points card aimed the library at: the next symbol chosen goes there.
  const [aim, setAim] = useState<string | null>(null);
  // For someone who can't change this plan (stage 344): the field points as set on their screen only, or null to show the plan as saved.
  const [screenField, setScreenField] = useState<SurveyDocument["fieldPoints"] | null>(null);
  // Items picked in order (shift, ctrl or cmd plus a tap, or "Select several" on phones), for "these points".
  const [picked, setPicked] = useState<string[]>([]);
  const [several, setSeveral] = useState(false);
  // What else is under the last tap (stage 365): small things close together are told apart by going through them.
  const [under, setUnder] = useState<string[]>([]);
  // What the last change by hand did, or why it couldn't be done (stage 365), said over the drawing while that plan is the one shown.
  const [did, setDid] = useState<{ tone: "done" | "error"; text: string; doc: SurveyDocument; was: readonly Finding[] } | null>(null);
  const [snapOpen, setSnapOpen] = useState(false);
  /**
   * The tool's bar, under the sheet, is brought into view when a tool is picked: from the rail only as far as it needs, and from the Selected
   * tab, which is under the sheet on a phone, with the sheet above it.
   */
  const revealDraw = useRef(false);
  const drawRef = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const block = revealDraw.current ? "end" : "nearest";
    revealDraw.current = false;
    el.scrollIntoView({ block, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, []);
  const [message, setMessage] = useState<{ tone: "done" | "error"; text: string } | null>(null);
  const [saving, startSaving] = useTransition();
  // The assistant's change while it waits for Apply, shown on the sheet, and what the last turn changed, marked until the next.
  const [previewOps, setPreviewOps] = useState<PlanOp[] | null>(null);
  const [marks, setMarks] = useState<string[]>([]);
  // An old plan's details while their list is open (stage 366): the whole plan with them on. A change that waits for Apply is shown first.
  const [whole, setWhole] = useState<{ doc: SurveyDocument; marks: string[] } | null>(null);
  // ---- Lettering (stage 371, ADR 0379): the sheets as a plan would be drawn, and the styles that can be used by name --------------
  const composePages = useCallback(
    (document: SurveyDocument): SheetPage[] =>
      planSheet({ points: props.points, corrections: props.corrections, document, crsId: props.crsId, crsConfirmation: props.crsConfirmation, surveyor: props.surveyors.find((s) => s.userId === document.surveyorUserId) ?? null, approval: null }).pages,
    [props.points, props.corrections, props.crsId, props.crsConfirmation, props.surveyors],
  );
  const composeItems = useCallback((document: SurveyDocument): SceneItem[] => composePages(document).flatMap((p) => p.items), [composePages]);
  const [styleProfiles, setStyleProfiles] = useState(props.lettering?.profiles ?? []);
  const letterTools = useMemo<ApplyTools>(() => ({ pages: composePages, styleOf: (id) => styleProfiles.find((p) => p.id === id)?.styles ?? presetById(id)?.styles ?? null }), [composePages, styleProfiles]);
  const styleNames = useMemo<StyleName[]>(() => {
    const me = props.lettering?.userId ?? null;
    return [...styleProfiles.map((p) => ({ id: p.id, name: p.name, ...(me !== null && p.usedBy.includes(me) ? { mine: true } : {}) })), ...LETTERING_PRESETS.map((p) => ({ id: p.id, name: p.name }))];
  }, [styleProfiles, props.lettering?.userId]);
  // What the assistant opened the styles for: to take the lettering from a scan, or to save the plan's by name.
  const [styleAsk, setStyleAsk] = useState<StyleAsk | null>(null);
  const preview = useMemo(() => (previewOps ? applyOps(doc, previewOps, props.points, letterTools) : whole ? ({ ok: true, doc: whole.doc, touched: whole.marks } as const) : null), [doc, previewOps, whole, props.points, letterTools]);
  // The codes on the points the library doesn't know, for the Codes tab's suggestions (ADR 0246): worked out only while it's open.
  const unknown = useMemo(() => (tab === "codes" ? unknownCodes(props.points, doc.codes, GRAMMAR[doc.grammar ?? "farbaek"]) : []), [tab, props.points, doc.codes, doc.grammar]);
  // Someone who can't change the plan sees the field points as set on their screen (stage 344); the plan itself is as saved.
  const viewDoc = useMemo(() => (readOnly && screenField !== null ? { ...doc, fieldPoints: screenField } : doc), [doc, screenField, readOnly]);
  const shown = preview?.ok ? preview.doc : viewDoc;
  const markSet = useMemo(() => new Set(preview?.ok ? preview.touched : marks), [preview, marks]);

  // An approved, unedited version shows the surveyor's details as they approved them, as the PDF does.
  const plan = useMemo(
    () => buildPlan({ points: props.points, corrections: props.corrections, document: shown, crsId: props.crsId, crsConfirmation: props.crsConfirmation, surveyor: !dirty && props.approval && props.approvedSurveyor ? props.approvedSurveyor : (props.surveyors.find((s) => s.userId === doc.surveyorUserId) ?? null), approval: dirty ? null : props.approval, version: dirty ? undefined : baseVersion, pointsFromOldPlan: props.pointsFromOldPlan === true }),
    [shown, doc.surveyorUserId, props.points, props.corrections, props.crsId, props.crsConfirmation, props.pointsFromOldPlan, props.surveyors, props.approval, props.approvedSurveyor, dirty, baseVersion],
  );
  // As a changed plan is checked: nobody's approval, the surveyor the plan names, and nothing previewed.
  const planOf = useCallback(
    (document: SurveyDocument) =>
      buildPlan({ points: props.points, corrections: props.corrections, document, crsId: props.crsId, crsConfirmation: props.crsConfirmation, surveyor: props.surveyors.find((s) => s.userId === document.surveyorUserId) ?? null, approval: null, pointsFromOldPlan: props.pointsFromOldPlan === true }),
    [props.points, props.corrections, props.crsId, props.crsConfirmation, props.pointsFromOldPlan, props.surveyors],
  );
  const checksOf = useCallback((document: SurveyDocument): Finding[] => planOf(document).findings, [planOf]);
  // While something is previewed, what the assistant answers from is the plan as it is, never the plan as it might be.
  const previewing = preview?.ok === true;
  const asItIs = useMemo(() => (previewing ? planOf(doc) : null), [previewing, planOf, doc]);
  // What the saved plan's checks said (stage 365), so the assistant can tell which came up with the edits since: worked out once for each
  // save, after the first edit is drawn, so that edit never waits for it.
  const edited = useDeferredValue(dirty);
  const before = useMemo(() => (edited && dirty ? { doc: history.savedDoc, findings: checksOf(history.savedDoc) } : null), [edited, dirty, history.savedDoc, checksOf]);
  // A plan over several sheets (ADR 0275) is edited one sheet at a time, each with its own part of the drawing and viewport.
  const fronts = useMemo(() => plan.sheet.pages.filter((p) => p.role === "front"), [plan]);
  const [sheetAt, setSheetAt] = useState(0);
  const sheetIndex = Math.min(sheetAt, Math.max(0, fronts.length - 1));
  const page = useMemo(() => fronts[sheetIndex] ?? plan.sheet.pages[0]!, [fronts, sheetIndex, plan]);
  // Where each field point's X is drawn (stage 344): its sheet and its place there, for the Points tab.
  const fieldAt = useMemo(() => {
    const out = new Map<string, { sheet: number; x: number; y: number }>();
    fronts.forEach((p, k) => {
      for (const it of p.items) if (it.kind === "path" && it.layer === "FIELD_POINTS" && it.entity && !out.has(it.entity.slice(3))) out.set(it.entity.slice(3), { sheet: k, x: it.points[2]![0], y: it.points[2]![1] });
    });
    return out;
  }, [fronts]);
  const drawnIds = useMemo(() => new Set(fieldAt.keys()), [fieldAt]);
  /** Where a surveyed point is on a sheet: its X, or where the sheet's drawing puts it when its X isn't drawn. */
  const placeOfPoint = useCallback(
    (id: string): { sheet: number; x: number; y: number } | null => {
      const drawn = fieldAt.get(id);
      if (drawn) return drawn;
      const p = props.points.find((x) => x.id === id);
      // Inside a sheet's drawing, not merely on its paper: every sheet of several maps the whole ground (review of stage 344).
      return p ? placeOnSheets(fronts, p) : null;
    },
    [fieldAt, fronts, props.points],
  );
  const ring = useMemo(() => {
    const at = hoverPoint ? placeOfPoint(hoverPoint) : null;
    return at && at.sheet === sheetIndex ? { x: at.x, y: at.y } : null;
  }, [hoverPoint, placeOfPoint, sheetIndex]);

  // The guides a dragged word or label lines up on (stage 297), across and down the sheet; none while nothing is dragged.
  const [guides, setGuides] = useState<Guides | null>(null);
  // Words changed where they're printed (stage 351, ADR 0353): the field they come from, where they're printed on the sheet, and the
  // sheet's size on the screen when they were opened. The words last tapped, for a second tap and for the Selected tab's button.
  // The words being changed in place (stage 351), with what they were when opened: words changed meanwhile (undo, the Sheet tab) aren't
  // written over.
  const [inPlace, setInPlace] = useState<{ source: string; was: string; x: number; y: number; box: { width: number; height: number } } | null>(null);
  const [tappedSource, setTappedSource] = useState<string | null>(null);
  const lastTap = useRef<{ source: string; at: number } | null>(null);
  // Whether the last tap was on words (stage 371): a lot picked by its edge shows its sides and corners, by its number the frame that
  // letters it.
  const [onWords, setOnWords] = useState(false);
  // Worked out on its own, not read off `page`, which the pointer handlers keep in a ref.
  const viewport = useMemo(() => plan.sheet.pages.filter((p) => p.role === "front")[sheetIndex]?.viewport ?? plan.sheet.viewport, [plan, sheetIndex]);
  // Every point of the plan by its id, the ones worked out and drawn by hand too (stage 365).
  const pointsById = useMemo(() => placesOf(doc, props.points), [doc, props.points]);
  useLayoutEffect(() => {
    pageRef.current = page;
  });
  const fullView: View = [0, 0, page.widthMm, page.heightMm];
  const [view, setView] = useState<View>(fullView);
  // A phone or a narrow tablet: the whole sheet's text is too small to read there, so the sheet opens on the drawing (stage 196).
  const [narrow, setNarrow] = useState(false);
  const viewKey = `${page.widthMm}x${page.heightMm}`;
  const [lastKey, setLastKey] = useState(viewKey);
  if (lastKey !== viewKey) {
    // The sheet changed size (paper or orientation): show the new sheet the way it opens.
    setLastKey(viewKey);
    setView(narrow ? drawingView(page) : [0, 0, page.widthMm, page.heightMm]);
  }
  // The plan changed and its sheet laid itself out again (a line drawn far out changes the scale or the middle): the same ground stays in
  // view, so what's being drawn beside never slides from under the pointer (stage 365).
  const [laidOut, setLaidOut] = useState({ sheetIndex, viewport });
  if (laidOut.viewport !== viewport || laidOut.sheetIndex !== sheetIndex) {
    setLaidOut({ sheetIndex, viewport });
    if (laidOut.viewport && viewport && laidOut.sheetIndex === sheetIndex && lastKey === viewKey) setView(sameGround(view, laidOut.viewport, viewport, page));
  }
  // Drawing full screen on a phone: the sheet and its tools only, the page and the tab bar out of the way.
  const [full, setFull] = useState(false);

  /** Applies an edit. Edits with the same key within 1.5 s (typing in one field) become one undo step. */
  const update = useCallback(
    (change: (d: SurveyDocument) => void, key?: string) => {
      if (readOnly) return;
      setHistory((h) => {
        let next = clone(h.stack[h.index]!);
        change(next);
        // A line's points changed (dragged, typed, closed or opened): its constructed corners are worked out again between their new
        // neighbours, or taken out, and ones no line uses go (ADR 0270).
        if (next.constructed) next = pruneConstructed(refreshCorners(next, props.points).plan);
        const now = Date.now();
        const merge = key && h.coalesce && h.coalesce.key === key && now - h.coalesce.at < 1500 && h.index > h.saved;
        const base = h.stack.slice(0, merge ? h.index : h.index + 1);
        const stack = [...base, next];
        return { ...h, stack, index: stack.length - 1, saved: h.saved > stack.length - 1 ? -1 : h.saved, coalesce: key ? { key, at: now } : null };
      });
      setMessage(null);
    },
    [readOnly, props.points],
  );
  // Lettering measured from an old plan (stage 371): shown on the sheet first, then put on the plan as one step to undo.
  const learning = useMemo(
    () => ({
      locked: readOnly,
      compose: composePages,
      onShow: (d: SurveyDocument | null) => setWhole(d ? { doc: d, marks: [] } : null),
      onUse: (styles: LetteringStyles, as: { id: string; name: string }, keepOwn: boolean) => {
        const r = applyStyles(docRef.current, styles, as, { keepOwn });
        if (r.changed) update((d) => takeLettering(d, r.document));
      },
    }),
    [readOnly, composePages, update],
  );
  // Counted, so a corner or a side that was picked before an undo isn't taken for the one in its place after it.
  const [turns, setTurns] = useState(0);
  const undo = useCallback(() => {
    setHistory((h) => (h.index > 0 ? { ...h, index: h.index - 1, coalesce: null } : h));
    setTurns((n) => n + 1);
  }, []);
  const redo = useCallback(() => {
    setHistory((h) => (h.index < h.stack.length - 1 ? { ...h, index: h.index + 1, coalesce: null } : h));
    setTurns((n) => n + 1);
  }, []);

  /**
   * Saves a version; `after` runs once it's saved (or at once when nothing needs saving), with the version the plan then is. `failed`
   * runs when it couldn't be saved (stage 362: Print saves first, and must hear either way).
   */
  const save = (after?: (version: number) => void, failed?: () => void) => {
    // Nothing can be saved here (the sample, a viewer), so there's nothing unsaved either: go on.
    if (cannotSave || !dirty) {
      after?.(baseVersion);
      return;
    }
    startSaving(async () => {
      // A call that never reached the server (the connection dropped) is a failed save like any other: said here, and whoever was
      // waiting on it (a press of Print) is told, so nothing stays waiting for good.
      // A scan taken back since the last save is named in what is sent, so the save lets its lines go, and no others (stage 366).
      const sent = saysTakenBack(history.savedDoc, doc, new Date().toISOString());
      const note = importNote(history.savedDoc, doc);
      const r = await saveDrawing(props.projectId, { baseVersion, document: sent, ...(note ? { note } : {}) });
      if (r.status === "done" && r.version) {
        setBaseVersion(r.version);
        props.onSaved?.(r.version);
        // What was saved is the plan that was sent. Edits made while it was on its way are unsaved: one that took its place in the history
        // (an undo and a new edit, or more words typed in the same field) is never taken for it.
        setHistory((h) => ({ ...h, saved: h.stack.indexOf(doc), savedDoc: doc, coalesce: null }));
        setMessage({ tone: "done", text: r.message });
        if (after) after(r.version);
        else router.refresh();
      } else {
        if (r.status === "error") setMessage({ tone: "error", text: r.message });
        failed?.();
      }
    });
  };

  /** One change from the assistant, as one undo step. */
  const pushDocument = (next: SurveyDocument) =>
    setHistory((h) => {
      const stack = [...h.stack.slice(0, h.index + 1), next];
      return { ...h, stack, index: stack.length - 1, saved: h.saved > stack.length - 1 ? -1 : h.saved, coalesce: null };
    });

  // One-press answers elsewhere on the page wait while the plan has unsaved edits, so saving them never throws the edits away.
  useEffect(() => {
    setPlanUnsaved(dirty && !cannotSave);
    return () => setPlanUnsaved(false);
  }, [dirty, cannotSave]);

  // Leaving with unsaved edits asks first: closing the page, and following a link in the app (a step, the tab bar, the sidebar).
  useEffect(() => {
    if (!dirty || cannotSave) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const leave = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const to = new URL(a.href, window.location.href);
      if (to.origin !== window.location.origin || (to.pathname === window.location.pathname && to.search === window.location.search)) return;
      if (!window.confirm("The plan has changes that aren't saved. Leave without saving them?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", leave, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", leave, true);
    };
  }, [dirty, cannotSave]);

  // Full screen holds the page still behind it, and Esc leaves it.
  useEffect(() => {
    if (!full) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setFull(false);
    };
    window.addEventListener("keydown", esc);
    return () => {
      root.style.overflow = before;
      window.removeEventListener("keydown", esc);
    };
  }, [full]);

  // ---- Pan, zoom and dragging -------------------------------------------------
  const svgWrap = useRef<HTMLDivElement>(null);
  const drag = useRef<
    | { kind: "pan"; startX: number; startY: number; view: View; moved: boolean; entity: string | null; source: string | null; words?: string | null }
    // Held by the drawing tools (stage 365): the selected line, its side or its corner, or a place aimed at with a finger.
    | { kind: "held"; startX: number; startY: number; moved: boolean; entity: string | null; source: null }
    | { kind: "label"; entity: string; key: string; startX: number; startY: number; base: { dx: number; dy: number }; slot: number | undefined; moved: boolean; x0: number; y0: number; source: string | null; words: string | null; with: { keys: string[]; doc: SurveyDocument; items: readonly SceneItem[] } | null }
    | { kind: "symbol"; entity: string; id: string; startX: number; startY: number; moved: boolean }
    | null
  >(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  /** Keeps receiving a pointer that leaves the canvas. Best effort: a pointer the browser no longer tracks can't be captured. */
  const capture = (id: number) => {
    try {
      svgWrap.current?.setPointerCapture(id);
    } catch {
      // Not an active pointer: the drag still works while it stays over the canvas.
    }
  };
  const pinch = useRef<{ from: [[number, number], [number, number]]; view: View } | null>(null);

  /** The sheet's box on the screen. */
  const boxOf = useCallback((): Box => {
    const r = svgWrap.current?.getBoundingClientRect();
    return r ? { left: r.left, top: r.top, width: r.width || 1, height: r.height || 1 } : { left: 0, top: 0, width: 1, height: 1 };
  }, []);
  // The sheet's size on the screen, for what's drawn over it (stage 365): how near counts as on something, and how far apart the grid is.
  const [size, setSize] = useState({ width: 0, height: 0 });
  /** Screen pixels per sheet millimetre at the current view. */
  const pxPerMm = useCallback(() => scaleIn(view, boxOf()), [view, boxOf]);

  // How wide the editor is, and on first sight on a narrow one, the drawing rather than the whole sheet; or, opened on a point from a link
  // (stage 344), that point and what's round it.
  const opened = useRef(false);
  const focusFirst = useRef(props.focusPoint ? placeOfPoint(props.focusPoint) : null);
  useEffect(() => {
    const el = svgWrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      const w = entry?.contentRect.width ?? 0;
      if (w <= 0) return;
      setNarrow(w < 640);
      setSize({ width: w, height: entry!.contentRect.height });
      if (!opened.current) {
        opened.current = true;
        const at = focusFirst.current;
        if (at && pageRef.current) {
          setSheetAt(at.sheet);
          setView(viewAround([at.x - 15, at.y - 15, 30, 30], pageRef.current));
        } else if (w < 640 && pageRef.current) setView(drawingView(pageRef.current));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
    // Full screen draws the sheet in another element, which is then the one measured.
  }, [full]);

  const zoomAt = useCallback(
    (factor: number, cx?: number, cy?: number) => {
      setView((v) => {
        const w = Math.min(page.widthMm * 1.2, Math.max(8, v[2] / factor));
        const h = (w / v[2]) * v[3];
        const fx = cx ?? v[0] + v[2] / 2;
        const fy = cy ?? v[1] + v[3] / 2;
        return [fx - ((fx - v[0]) / v[2]) * w, fy - ((fy - v[1]) / v[3]) * h, w, h];
      });
    },
    [page.widthMm],
  );

  /** A client point as sheet millimetres in the current view. */
  const toSheet = useCallback((clientX: number, clientY: number): [number, number] => sheetPoint(view, boxOf(), clientX, clientY), [view, boxOf]);

  // Stable while the layers and the right to edit stay the same, so the memoised drawing keeps its move cursors without redrawing.
  const layers = doc.layers;
  const canDrag = useCallback(
    // The title block's words move only as the pieces the classic sheet moves itself (stage 351): the panel layout's never take an offset,
    // so they're never offered. A field point's words (stage 344) are placed afresh each time they're drawn: never dragged.
    (item: SceneItem) => !readOnly && movableLabel(item) && !layers[item.layer as LayerId]?.locked,
    [readOnly, layers],
  );
  const hidden = useMemo(() => new Set(LAYER_IDS.filter((l) => l !== "TITLE" && shown.layers[l]?.visible === false)), [shown.layers]);
  const planItems = useMemo(() => plan.sheet.pages.flatMap((p) => p.items), [plan]);
  const lettering = useLettering({
    doc,
    current: () => docRef.current,
    items: planItems,
    page,
    scale: plan.sheet.scale,
    autoScale: doc.settings.scale === null,
    compose: composeItems,
    canMove: canDrag,
    selected,
    picked,
    // A change of the assistant's that's shown and not yet kept draws another plan: its words aren't lettered.
    readOnly: readOnly !== null || preview?.ok === true,
    update,
    onSelect: (entity) => {
      setPicked([]);
      setUnder([]);
      setSelected(entity);
      setTappedSource(entity);
      setOnWords(true);
      setTab("text");
    },
  });

  // ---- Placing symbols (stage 346, ADR 0348) ----------------------------------
  // The plan's lines and surveyed points on this sheet, in mm: what a symbol snaps to.
  const segments = useMemo(() => lineSegments(page.items), [page]);
  const pagePoints = useMemo(() => (viewport ? props.points.map((p) => ({ id: p.id, x: toPage(viewport, p.e, p.n)[0], y: toPage(viewport, p.e, p.n)[1] })) : []), [viewport, props.points]);
  /** Where a symbol goes for a pointer at (x, y) mm: a point, a line, or free; points only for a boundary or control mark. */
  const targetAt = (x: number, y: number, entry: LibrarySymbol, snap: boolean): SnapTarget => snapPlacement(x, y, pagePoints, segments, PLACE_SNAP_PX / pxPerMm(), { snap, pointOnly: entry.atPoint === true });
  /** A target as where the symbol stands: a surveyed point, or grid metres to the millimetre. */
  const standAt = (t: SnapTarget): PlacedSymbol["at"] | null => {
    if (t.kind === "point") return { point: t.id };
    if (!viewport) return null;
    const m = toModel(viewport, t.x, t.y);
    return { e: Math.round(m.e * 1000) / 1000, n: Math.round(m.n * 1000) / 1000 };
  };
  const whereWords = (at: PlacedSymbol["at"]) => ("point" in at ? `at point ${pointsById.get(at.point)?.pointId ?? "?"}` : `at E ${at.e.toFixed(3)}, N ${at.n.toFixed(3)}`);
  /** One symbol placed, one undo step: refused with the reason when it can't go there. Returns its id. */
  const placeSymbol = (entry: LibrarySymbol, at: PlacedSymbol["at"], rotate = 0): string | null => {
    if (readOnly) return null;
    const problem = placementProblem(docRef.current, entry, at, props.points);
    if (problem) {
      // While placing, said over the drawing; from a Points card, where messages are.
      if (placing) setPlaceNote({ tone: "error", text: problem });
      else setMessage({ tone: "error", text: problem });
      return null;
    }
    const id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const item = newPlacedSymbol(entry, at, id, { rotate });
    // A symbol placed while all are switched off would never be seen: they're shown again, and that's said.
    const wasOff = docRef.current.placedSymbols?.shown === false;
    update((d) => void (d.placedSymbols = { ...withPlaced(d, item).placedSymbols!, shown: true }), `place:${id}`);
    const said = `${entry.name} placed ${whereWords(at)}${rotate ? `, turned ${rotate.toFixed(1)}° to lie ${entry.turn === "across" ? "across" : "along"} the line` : ""}.${wasOff ? " The symbols were switched off: they're shown again." : ""}`;
    if (placing) setPlaceNote({ tone: "done", text: said });
    else setMessage({ tone: "done", text: said });
    return id;
  };
  const placeAtPointer = (clientX: number, clientY: number, snap: boolean) => {
    const entry = placing ? librarySymbol(placing.symbol) : null;
    if (!placing || !entry) return;
    const [x, y] = toSheet(clientX, clientY);
    const t = targetAt(x, y, entry, snap);
    const at = standAt(t);
    if (!at) return;
    placeSymbol(entry, at, t.kind === "line" && entry.turn ? turnOnLine(entry, t.angle) : 0);
  };
  /** A symbol chosen in the library: placed at once at the point a card aimed at, else ready to place with each tap on the drawing. */
  const chooseSymbol = (entry: LibrarySymbol) => {
    if (readOnly) return;
    if (aim) {
      const id = placeSymbol(entry, { point: aim });
      setAim(null);
      if (id) {
        setSelected(`sym:${id}`);
        setTab("selection");
      }
      return;
    }
    setPicking(null);
    draw.pick(null);
    setPlacing({ symbol: entry.id, snap: true });
    setPlaceNote(null);
    // On a phone the library is under the drawing: bring the drawing into view to tap on.
    const sheetBox = svgWrap.current?.getBoundingClientRect();
    const panelBox = panelsRef.current?.getBoundingClientRect();
    if (sheetBox && panelBox && panelBox.top >= sheetBox.bottom - 1) svgWrap.current?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const stopPlacing = () => {
    setPlacing(null);
    setGhost(null);
  };

  // ---- Drawing and changing lines by hand (stage 365, ADR 0373) ----------------
  /** A finished edit put on the plan as one undo step, with what it did; or why it couldn't be done. Nothing else on the plan changes. */
  const commit = (r: Edited): boolean => {
    if (readOnly) return false;
    const before = docRef.current;
    if (!r.ok) {
      setDid({ tone: "error", text: r.problem, doc: before, was: [] });
      return false;
    }
    if (r.doc === before) return true;
    docRef.current = r.doc;
    pushDocument(r.doc);
    setMessage(null);
    setDid({ tone: "done", text: [r.words, areaWords(before, r.doc, props.points)].filter(Boolean).join(" "), doc: r.doc, was: plan.findings });
    if (r.entity) {
      setPicked([]);
      setUnder([]);
      setSelected(r.entity);
      setTab("selection");
    }
    return true;
  };
  const draw = useDrawing({
    doc,
    docRef,
    points: props.points,
    viewport,
    pxPerMetre: viewport && size.width > 0 ? (scaleIn(view, { left: 0, top: 0, ...size }) * 1000) / viewport.scale : 1,
    readOnly: readOnly !== null,
    turns,
    selected,
    picked,
    toSheet,
    boxOf,
    commit,
    say: (text) => setDid({ tone: "error", text, doc: docRef.current, was: [] }),
    onTool: (tool) => {
      setDid(null);
      if (!tool) return;
      // One mode at a time: the tool takes the taps.
      setPlacing(null);
      setGhost(null);
      setPicking(null);
      setSeveral(false);
      setPicked([]);
      setUnder([]);
      setSelected(null);
      svgWrap.current?.focus({ preventScroll: true });
    },
    onHold: () => {
      const d = drag.current;
      if (d) drag.current = { kind: "held", startX: d.startX, startY: d.startY, moved: true, entity: null, source: null };
    },
    onRemoved: () => {
      setSelected(null);
      setPicked([]);
      setUnder([]);
    },
  });
  /** A tool from the Selected tab or the Points tab, which sit under the sheet on a phone: the sheet and its bar are brought into view. */
  const drawFrom = (places: Put[] = []) => {
    revealDraw.current = true;
    draw.pick("line", places);
  };

  useEffect(() => {
    const el = svgWrap.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      // Over the words being changed in place (stage 351 review), the wheel is theirs: the sheet doesn't zoom under them.
      if (e.target instanceof Element && e.target.closest("[data-in-place]")) return;
      e.preventDefault();
      const [x, y] = toSheet(e.clientX, e.clientY);
      zoomAt(e.deltaY < 0 ? 1.18 : 1 / 1.18, x, y);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [toSheet, zoomAt, full]);

  /**
   * Every pointer starts here, on the sheet or on something drawn on it, so a second finger always pinches, wherever it lands
   * (stage 196). A label moves under a mouse at once; under a finger only once it's selected, so a finger on a label pans the sheet.
   */
  const begin = (e: ReactPointerEvent<Element>, item: SceneItem | null) => {
    capture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { from: [[a!.x, a!.y], [b!.x, b!.y]], view };
      drag.current = null;
      draw.drop(false);
      return;
    }
    // A tool in use (stage 365) takes the tap, and dragging still moves the sheet. A finger left resting shows where the place would go.
    if (draw.draft) {
      drag.current = { kind: "pan", startX: e.clientX, startY: e.clientY, view, moved: false, entity: null, source: null };
      draw.rest(e.clientX, e.clientY, e.pointerType);
      return;
    }
    // What's selected, taken hold of by its own line: the whole of it, or the side that's picked.
    if (!placing && !picking && !several && !e.shiftKey && !e.ctrlKey && !e.metaKey && draw.grab(item, e.clientX, e.clientY, e.pointerType)) {
      drag.current = { kind: "held", startX: e.clientX, startY: e.clientY, moved: false, entity: item?.entity ?? selected, source: null };
      return;
    }
    // A placed symbol (stage 346) moves as a label does: under a mouse at once, under a finger once it's selected.
    if (!placing && !readOnly && item?.entity?.startsWith("sym:") && (e.pointerType === "mouse" || selected === item.entity)) {
      drag.current = { kind: "symbol", entity: item.entity, id: item.entity.slice(4), startX: e.clientX, startY: e.clientY, moved: false };
      return;
    }
    // The field the words come from (stage 351), so a second tap on them opens it.
    const source = item ? sourceOf(item) : null;
    const words = item?.kind === "text" ? styleKeyOf(item) : null;
    if (!placing && item?.entity && canDrag(item) && (e.pointerType === "mouse" || selected === item.entity || picked.includes(item.entity))) {
      // A sheet part's offset is its piece's (stage 351); a label's is its own.
      const key = offsetKeyOf(item) ?? item.entity;
      const base = doc.labelOffsets[key] ?? { dx: 0, dy: 0 };
      // The place the label is drawn at (ADR 0242): the offset is measured from it, so the label stays where it's dropped.
      const slot = base.slot ?? (item.kind === "text" ? item.slot : undefined);
      // Where it's drawn as the drag starts, on the sheet: what lines up with the other words is measured from here (stage 297).
      const [x0, y0] = item.kind === "text" ? [item.x, item.y] : [0, 0];
      drag.current = { kind: "label", entity: item.entity, key, startX: e.clientX, startY: e.clientY, base, slot, moved: false, x0, y0, source, words, with: picked.length > 1 && picked.includes(item.entity) && lettering.moving.length > 1 ? { keys: lettering.moving, doc: docRef.current, items: page.items } : null };
    } else {
      drag.current = { kind: "pan", startX: e.clientX, startY: e.clientY, view, moved: false, entity: item?.entity ?? null, source, words };
    }
  };
  const onEntityDown = (item: SceneItem, e: ReactPointerEvent<SVGElement>) => {
    if (!item.entity || e.button !== 0) return;
    // Taken here, so the sheet doesn't take it again.
    e.stopPropagation();
    begin(e, item);
  };
  // The drawing is memoised (SheetSvg), so it gets one handler for good, which calls the newest.
  const entityDown = useRef(onEntityDown);
  useLayoutEffect(() => {
    entityDown.current = onEntityDown;
  });
  const onEntityPointerDown = useCallback((item: SceneItem, e: ReactPointerEvent<SVGElement>) => entityDown.current(item, e), []);

  // Only the main button picks, places or moves anything. The middle one, or the wheel held down, moves the sheet, as in a CAD program.
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button === 1 && pointers.current.size === 0) {
      capture(e.pointerId);
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      drag.current = { kind: "pan", startX: e.clientX, startY: e.clientY, view, moved: true, entity: null, source: null };
      return;
    }
    if (e.button === 0) begin(e, null);
  };
  const onHandleDown = (key: string, e: ReactPointerEvent<SVGElement>) => {
    if (e.button !== 0) return;
    // A second finger pinches, wherever it lands; and only a handle of what's selected is taken.
    if (pointers.current.size > 0) return;
    if (!draw.grabCorner(key)) return;
    // Taken here, so the sheet doesn't take it again.
    e.stopPropagation();
    capture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag.current = { kind: "held", startX: e.clientX, startY: e.clientY, moved: false, entity: null, source: null };
  };

  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      setView(pinchView(pinch.current.view, boxOf(), pinch.current.from, [[a!.x, a!.y], [b!.x, b!.y]], { minWidth: 8, maxWidth: page.widthMm * 1.2 }));
      return;
    }
    const d = drag.current;
    if (!d) {
      if (draw.draft) {
        if (e.pointerType === "mouse") draw.hover(e.clientX, e.clientY, e.altKey);
        return;
      }
      // The symbol being placed, faint under the mouse where a tap would put it (stage 346). Alt held: where the pointer is, no snapping.
      const entry = placing ? librarySymbol(placing.symbol) : null;
      if (placing && entry && e.pointerType === "mouse") {
        const [x, y] = toSheet(e.clientX, e.clientY);
        setGhost({ target: targetAt(x, y, entry, placing.snap && !e.altKey) });
      }
      return;
    }
    const k = pxPerMm();
    const dx = (e.clientX - d.startX) / k;
    const dy = (e.clientY - d.startY) / k;
    // A finger wobbles: under one, a tap moves nothing until it's gone 10 pixels, so a double tap opens the words rather than nudging
    // them (stage 351 review). A mouse moves from 3.
    if (Math.abs(e.clientX - d.startX) + Math.abs(e.clientY - d.startY) > (e.pointerType === "mouse" ? 3 : 10)) d.moved = true;
    if (d.moved) draw.stopResting();
    if (d.kind === "held") {
      // Worked out on a copy of the plan and shown, and put on it only when it's let go. Alt held: no snapping.
      if (d.moved) draw.dragTo(e.clientX, e.clientY, e.pointerType, e.altKey);
    } else if (d.kind === "pan") {
      if (d.moved) setView([d.view[0] - dx, d.view[1] - dy, d.view[2], d.view[3]]);
    } else if (d.kind === "symbol") {
      // A placed symbol dragged (stage 346): it snaps as placing does, one drag one undo step. Alt held: no snapping.
      if (!d.moved) return;
      const s = docRef.current.placedSymbols?.items.find((x) => x.id === d.id);
      const entry = s ? librarySymbol(s.symbol) : null;
      if (!s || !entry) return;
      const [x, y] = toSheet(e.clientX, e.clientY);
      const t = targetAt(x, y, entry, !e.altKey);
      // A boundary or control mark stays at a surveyed point: between points it waits where it was.
      if (entry.atPoint && t.kind !== "point") return;
      const at = standAt(t);
      if (!at || (t.kind === "point" && placementProblem(withoutPlaced(docRef.current, s.id), entry, at, props.points))) return;
      const rotate = t.kind === "line" && entry.turn ? turnOnLine(entry, t.angle) : undefined;
      // Back where it was: nothing changed, so no edit (and no empty undo step).
      if (JSON.stringify(at) === JSON.stringify(s.at) && (rotate === undefined || rotate === s.rotate)) return;
      update((doc2) => void (doc2.placedSymbols = updatePlaced(doc2, s.id, { at, ...(rotate !== undefined ? { rotate } : {}) }).placedSymbols), `symdrag:${d.id}:${d.startX}:${d.startY}`);
    } else if (d.moved) {
      // Lined up with another word or label on the page when it comes within 6 screen pixels of one, across or down, with a guide where
      // (stage 297). Only where it's drawn changes, never anything measured.
      const others = page.items.flatMap((it) => (it.kind === "text" && it.entity && it.entity !== d.entity && it.layer !== "FIELD_LABELS" ? [{ x: it.x, y: it.y }] : []));
      const lined = alignTo({ x: d.x0 + dx, y: d.y0 + dy }, others, 6 / k);
      setGuides(lined.guides.x === null && lined.guides.y === null ? null : lined.guides);
      const [ax, ay] = [lined.x - d.x0, lined.y - d.y0];
      // One of several picked pieces takes the rest with it (stage 371), each from where it stood.
      if (d.with) {
        const together = moveWords(d.with.doc, d.with.keys.map((key) => ({ key, dx: ax, dy: ay })), d.with.items);
        update((doc2) => void (doc2.labelOffsets = together.labelOffsets), `drag:${d.key}:${d.startX}:${d.startY}`);
        return;
      }
      const next = { dx: Math.max(-200, Math.min(200, d.base.dx + ax)), dy: Math.max(-200, Math.min(200, d.base.dy + ay)), ...(d.slot !== undefined ? { slot: d.slot } : {}) };
      update((doc2) => {
        doc2.labelOffsets[d.key] = next;
      }, `drag:${d.key}:${d.startX}:${d.startY}`);
    }
  };

  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const d = drag.current;
    drag.current = null;
    setGuides(null);
    draw.stopResting();
    if (d?.kind === "held") {
      if (d.moved) return draw.drop(true);
      // A handle pressed and let go picks its corner; the line pressed and let go is a tap on it, below.
      const corner = draw.heldCorner();
      draw.drop(false);
      if (corner) return draw.setPart(corner);
    }
    if (!d || d.moved) return;
    // With a tool in use (stage 365) the tap is its next place, whatever is under it. Alt held: no snapping.
    if (draw.draft) return draw.tap(e.clientX, e.clientY, e.pointerType, e.altKey);
    // A tap without movement selects what was tapped, or clears the selection. With shift, ctrl or cmd, or "Select several", it adds
    // the item to the picked ones, in order, or takes it out again.
    // A field point's words select the point (stage 344).
    const entity = d.entity ? selectable(d.entity) : d.entity;
    // A symbol placed at a surveyed point (stage 346) is that point when a point is wanted: choosing one, drawing a line, the Points tab.
    const symbolAt = entity?.startsWith("sym:") ? docRef.current.placedSymbols?.items.find((x) => x.id === entity.slice(4))?.at : undefined;
    const tappedPoint = entity ? (pointOf(entity) ?? (symbolAt && "point" in symbolAt ? symbolAt.point : null)) : null;
    // Choosing the point to use in a place on the plan (stage 344): a tapped surveyed point is it; anything else is left alone.
    if (picking) {
      if (tappedPoint && props.points.some((p) => p.id === tappedPoint)) {
        takeOtherPoint(picking.target, tappedPoint, picking.from);
        setPicking(null);
      }
      return;
    }
    // Placing a symbol (stage 346): a tap anywhere places one there, snapped, whatever was under it. Alt held: no snapping.
    if (placing) {
      placeAtPointer(e.clientX, e.clientY, placing.snap && !e.altKey);
      return;
    }
    // Words printed from a field of the plan (stage 351): tapped twice, the second soon after the first, their field opens over them.
    const source = d.kind === "pan" || d.kind === "label" ? d.source : null;
    const words = d.kind === "pan" || d.kind === "label" ? (d.words ?? null) : null;
    setTappedSource(source);
    setOnWords(words !== null);
    const twice = source ?? words;
    if (twice && !readOnly && !several && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const last = lastTap.current;
      if (last && last.source === twice && e.timeStamp - last.at < 500) {
        lastTap.current = null;
        if (source) openInPlace(source);
        else setDid({ tone: "error", text: notTyped(twice), doc: docRef.current, was: [] });
        return;
      }
      lastTap.current = { source: twice, at: e.timeStamp };
    } else lastTap.current = null;
    if ((several || e.shiftKey || e.ctrlKey || e.metaKey) && entity) {
      setPicked((p) => pickedWith(p, selected, entity));
      setSelected(entity);
      return;
    }
    setPicked([]);
    setDid(null);
    // What's selected tapped again on its line: the side under the tap, then the whole of it again (stage 365).
    if (entity && entity === selected && draw.refs.length > 0) return draw.tapAgain(e.clientX, e.clientY, e.pointerType);
    const [sx, sy] = toSheet(e.clientX, e.clientY);
    setUnder(entity ? entitiesAt(page, sx, sy, (e.pointerType === "mouse" ? 6 : 14) / pxPerMm(), hidden) : []);
    // On the Points tab a tapped point is shown there, beside its field data (stage 344); anything else opens on the Selected tab.
    if (tab === "points" && tappedPoint && props.points.some((p) => p.id === tappedPoint)) {
      setSelected(`pt:${tappedPoint}`);
      return;
    }
    setSelected(entity);
    // Lettering one piece after another (stage 371): words tapped on the Text tab are lettered there.
    if (entity && !(tab === "text" && words && roleOfKey(words))) setTab("selection");
  };

  /**
   * Opens a field over the first of its words on this sheet (stage 351), where they start on the page, brought into view first when
   * they're outside it (stage 351 review).
   */
  const openInPlace = (source: string) => {
    const item = page.items.find((i): i is SceneText => i.kind === "text" && sourceOf(i) === source);
    const r = svgWrap.current?.getBoundingClientRect();
    const field = wordsFor(docRef.current, source);
    if (!item || !r || readOnly || !field) return;
    // An assistant's change shown and not yet kept draws another plan: its notes aren't the plan's, so words wait until it's settled.
    if (preview?.ok) return setMessage({ tone: "error", text: "Keep or drop the assistant's change first, then change the words." });
    const w = item.rotate === 0 ? textWidth(item.text, item.size) : 0;
    const x = item.anchor === "middle" ? item.x - w / 2 : item.anchor === "end" ? item.x - w : item.x;
    const y = item.y + item.size * 0.6;
    const [px, py] = boxPoint(view, { left: 0, top: 0, width: r.width, height: r.height }, x, y);
    if (px < 0 || py < 24 || px > r.width - 24 || py > r.height - 24) setView([x - view[2] / 2, y - view[3] / 2, view[2], view[3]]);
    setInPlace({ source, was: field.value, x, y, box: { width: r.width, height: r.height } });
  };
  /** Keeps the words typed over the sheet as one undo step, or says why they can't be kept. */
  const keepInPlace = (source: string, value: string): string | null => {
    if (wordsFor(docRef.current, source)?.value !== inPlace?.was) return "These words changed while this was open. Cancel, then open them again.";
    const r = withWords(docRef.current, source, value);
    if ("problem" in r) return r.problem;
    if (r.changed)
      update((d) => {
        const w = withWords(d, source, value);
        if ("document" in w && w.changed) Object.assign(d, w.document);
      });
    setInPlace(null);
    svgWrap.current?.focus();
    return null;
  };
  const closeInPlace = () => {
    setInPlace(null);
    svgWrap.current?.focus();
  };
  const inPlaceField = inPlace ? wordsFor(doc, inPlace.source) : null;
  const inPlaceAt = inPlace ? boxPoint(view, { left: 0, top: 0, ...inPlace.box }, inPlace.x, inPlace.y) : null;
  // The selected piece's offset key (a sheet part's own, stage 351), and the words last tapped in it, which can be changed in place.
  const selectedKey = selected ? (page.items.find((i): i is SceneText => i.kind === "text" && i.entity === selected && Boolean(i.offsetKey))?.offsetKey ?? selected) : null;
  const tappedWords = tappedSource && !readOnly ? wordsFor(doc, tappedSource) : null;
  const changeWords =
    tappedWords && tappedSource && selected && page.items.some((i) => i.kind === "text" && i.entity === selected && sourceOf(i) === tappedSource) ? { label: tappedWords.label, open: () => openInPlace(tappedSource) } : null;

  /** A press the browser took back (a call, the system's own gesture) changes nothing. */
  const onCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    drag.current = null;
    setGuides(null);
    draw.drop(false);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    // A button over the sheet keeps its own Enter and Space.
    if (e.target !== e.currentTarget && (e.key === "Enter" || e.key === " ")) return;
    const mod = e.ctrlKey || e.metaKey;
    // The drawing tools' keys first (stage 365): a tool by its letter, Enter to finish, Backspace for the last place, Delete for what's picked.
    if (!placing && !picking && draw.key(e)) {
      e.preventDefault();
      return;
    }
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
    } else if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      save();
    } else if (e.key === "+" || e.key === "=") zoomAt(1.25);
    else if (e.key === "-") zoomAt(0.8);
    else if (e.key === "0") setView(fullView);
    else if (e.key === "Escape") {
      // Esc leaves the mode, then the selection, then full screen: one press, one thing.
      if (placing) stopPlacing();
      else if (picking) setPicking(null);
      else if (selected || picked.length > 0) {
        setSelected(null);
        setPicked([]);
      } else return;
      e.preventDefault();
    } else if (e.key.startsWith("Arrow") && framed && lettering.moving.length > 0) {
      // Words being lettered are nudged (stage 371): half a millimetre, or two with Shift.
      e.preventDefault();
      const step = e.shiftKey ? 2 : 0.5;
      lettering.move(e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0, e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0);
    } else if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      const step = view[2] * 0.08;
      const [dx, dy] = e.key === "ArrowLeft" ? [-step, 0] : e.key === "ArrowRight" ? [step, 0] : e.key === "ArrowUp" ? [0, -step] : [0, step];
      setView([view[0] + dx, view[1] + dy, view[2], view[3]]);
    }
  };

  // The frame that letters the words selected (stage 371): after a tap on words, or on the Text tab; never beside another tool in use.
  const framed = !readOnly && !preview?.ok && !draw.draft && !placing && !picking && !inPlace && lettering.keys.length > 0 && (onWords || tab === "text");
  const textFrame = framed && lettering.frame && !(hidden as ReadonlySet<string>).has(lettering.frame.texts[0]!.layer) ? lettering.frame : null;
  // The direction of the line nearest the words, as words read along it: what "Along the nearest line" and the frame's turn settle on.
  const wordsLine = useMemo(() => {
    const near = lettering.frame ? nearestLine(lettering.frame.x, lettering.frame.y, segments, 40) : null;
    return near ? alongLine(near.angle) : null;
  }, [lettering.frame, segments]);
  const selection = describeSelection(selected, plan, props.points, doc);
  // The side or corner picked on it (stage 365), said over the sheet in its place.
  const partSide = draw.part && "leg" in draw.part ? sidesOf(doc, props.points, draw.part.ref)[draw.part.leg] : undefined;
  const partWords = partSide
    ? { title: `Side ${partSide.from.name} to ${partSide.to.name}`, row: `${partSide.distance.toFixed(3)} m${partSide.bearing === null ? "" : ` at ${formatDms(toDms(partSide.bearing, 0))}`}` }
    : draw.part && "index" in draw.part && draw.partPoints[0]
      ? { title: `Corner ${(draw.partPoints[0] as SurveyPoint).pointId}`, row: `E ${draw.partPoints[0].e.toFixed(3)}, N ${draw.partPoints[0].n.toFixed(3)}` }
      : null;
  // What the change by hand did, and what the plan's checks say now that they didn't before: while the plan is the one it made.
  const didNow = did && did.doc === doc ? { ...did, after: did.tone === "done" ? aftermath(did.was, plan.findings) : "" } : null;
  // The symbol being placed, faint where the mouse would put it, turned along a line it snaps to (stage 346).
  const ghostView = useMemo(() => {
    const entry = placing ? librarySymbol(placing.symbol) : null;
    if (!entry || !ghost) return null;
    const t = ghost.target;
    const rotate = t.kind === "line" && entry.turn ? turnOnLine(entry, t.angle) : 0;
    return { items: partsToScene(placeParts(glyphParts(entry), t.x, t.y, rotate, 1), 0.25, "SYMBOLS"), at: { x: t.x, y: t.y }, snapped: t.kind !== "free" };
  }, [placing, ghost]);
  const selectedSymbol = selected?.startsWith("sym:") ? doc.placedSymbols?.items.find((x) => x.id === selected.slice(4)) : undefined;
  const symbolKey = selectedSymbol ? `${JSON.stringify(selectedSymbol.at)}|${selectedSymbol.rotate}` : "";
  // The direction of the plan's line nearest the selected symbol, within 3 mm on paper: what "Along the line" turns it to.
  const symbolLine = useMemo(() => {
    if (!selected?.startsWith("sym:") || !viewport) return null;
    const s = doc.placedSymbols?.items.find((x) => x.id === selected.slice(4));
    const at = s ? placedAt(s, pointsById) : null;
    if (!at) return null;
    const [x, y] = toPage(viewport, at.e, at.n);
    return nearestLine(x, y, segments, 3)?.angle ?? null;
  }, [selected, viewport, doc.placedSymbols, pointsById, segments]);

  // What the drafting assistant can see and do: the plan as it stands, through the editor's own history and view.
  /** To another step, once the edits are saved. Refreshed as well, so coming back to this step never shows the version before. */
  const leaveFor = (href: string) =>
    save(() => {
      router.push(href);
      router.refresh();
    });
  const go = (step: StepId, hash?: string) => leaveFor(`/app/survey/${props.projectId}?step=${step}${hash && /^[a-z][a-z0-9-]*$/.test(hash) ? `#${hash}` : ""}`);
  const handOver = (value: unknown, step: StepId) => {
    try {
      window.sessionStorage.setItem(handoffKey(props.projectId), JSON.stringify(value));
    } catch {
      setMessage({ tone: "error", text: "This browser won't keep the values for the next step. Type them there instead." });
      return;
    }
    go(step);
  };
  // An assistant's nudge is measured from the place the label is drawn at now, as a drag is (ADR 0242).
  const slotOf = (entity: string) => page.items.find((i): i is SceneText => i.kind === "text" && i.entity === entity && i.slot !== undefined)?.slot;
  function withSlots<T extends PlanOp[] | null>(ops: T): T {
    return (ops ? ops.map((op) => (op.kind === "label" && op.slot === undefined ? { ...op, slot: slotOf(op.entity) } : op)) : ops) as T;
  }
  const bridge: EditorBridge = {
    projectId: props.projectId,
    doc,
    current: () => docRef.current,
    points: props.points,
    plan: asItIs ?? plan,
    previewed: previewing ? plan : null,
    sheet: { page, hidden, marks: markSet, label: `Plan sheet, ${plan.sheet.paper} ${shown.settings.orientation}, scale 1:${plan.sheet.scale ?? "not set"}` },
    // A corner picked on a line is "this point" to the assistant.
    selection: picked.length ? picked : draw.part && "index" in draw.part && draw.partPoints[0] ? [`pt:${(draw.partPoints[0] as SurveyPoint).id}`] : selected ? [selected] : [],
    readOnly,
    aiOff: props.assistantAiOff ?? null,
    aiCost: props.assistantAiCost ?? null,
    approved: Boolean(props.approval),
    dirty,
    setPreview: (ops) => setPreviewOps(withSlots(ops)),
    setWhole,
    replace: (next) => {
      if (readOnly) return { ok: false, error: readOnly };
      docRef.current = next;
      pushDocument(next);
      setMessage(null);
      return { ok: true };
    },
    apply: (ops): Applied => {
      if (readOnly) return { ok: false, error: readOnly };
      const r = applyOps(docRef.current, withSlots(ops), props.points, letterTools);
      // Nothing to undo where nothing was changed: every part was left as it was, and the assistant says why.
      if (r.ok && r.patch.parts.length > 0) {
        docRef.current = r.doc;
        pushDocument(r.doc);
        setMessage(null);
      }
      return r;
    },
    revert: (patch: Patch) => {
      if (readOnly) return { ok: false, changedSince: [] };
      const r = revertPatch(docRef.current, patch);
      if (r.ok) {
        docRef.current = r.doc;
        pushDocument(r.doc);
      }
      return r.ok ? { ok: true } : r;
    },
    view: (op) => {
      if (op.action === "zoom_in") zoomAt(1.25);
      else if (op.action === "zoom_out") zoomAt(0.8);
      else if (op.action === "whole_sheet") setView(fullView);
      else if (op.action === "clear_selection") {
        setSelected(null);
        setPicked([]);
      } else {
        const boxes = op.entities.map((e) => entityBounds(page, e)).filter((b): b is [number, number, number, number] => b !== null);
        if (boxes.length) {
          const [x0, y0] = [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1]))];
          const [x1, y1] = [Math.max(...boxes.map((b) => b[0] + b[2])), Math.max(...boxes.map((b) => b[1] + b[3]))];
          setView(viewAround([x0, y0, x1 - x0, y1 - y0], page));
        }
        if (op.action === "select") {
          setPicked(op.entities.length > 1 ? op.entities : []);
          setSelected(op.entities[0] ?? null);
          if (op.entities.length === 1) setTab("selection");
        }
      }
    },
    // Whether there was a step to take: the assistant says so either way.
    history: (action) => {
      const h = historyAt.current;
      const can = action === "undo" ? h.index > 0 : h.index < h.length - 1;
      if (can) {
        historyAt.current = { ...h, index: h.index + (action === "undo" ? -1 : 1) };
        (action === "undo" ? undo : redo)();
      }
      return can;
    },
    clearSelection: () => {
      setSelected(null);
      setPicked([]);
    },
    setMarks,
    save: () => (cannotSave ? setMessage({ tone: "error", text: cannotSave }) : save()),
    openDivide: (op) => handOver({ kind: "divide", op }, "boundary"),
    openEntry: (op) => handOver({ kind: "entry", op }, "import"),
    styles: styleNames,
    openLettering: (what, name, scans) => {
      setStyleAsk((was) => ({ id: (was?.id ?? 0) + 1, what, name, scans: scans ?? [] }));
      // Full screen has no room for the panel it opens.
      setFull(false);
      setSideNow("tools");
      setTab("text");
    },
    goto: go,
    checksOf,
    planOf,
    before,
  };
  const hasAssistant = props.assistantAiOff !== undefined && assistant !== null;
  const side = hasAssistant ? (sideNow ?? assistant.settings.side) : "tools";
  const assistShown = hasAssistant && (full ? fullAssist : side === "assistant");
  // Something of the assistant's waits for the surveyor, or it's listening: said wherever the conversation is out of sight.
  const assistWaits = hasAssistant && assistant.turns.some((t) => t.open && (t.outcome === "suggested" || t.outcome === "asked"));
  const assistSays = !hasAssistant ? null : assistant.session.phase === "listening" ? "listening" : assistWaits ? "your turn" : null;
  // After every draw the holder is put where the assistant sits now. Moving the holder moves what is in it, and ends nothing.
  useLayoutEffect(() => {
    const slot = sideSlot.current;
    if (assistHolder && slot && assistHolder.parentElement !== slot) slot.appendChild(assistHolder);
  });
  const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** The assistant brought forward, and into view where it's under the sheet; ready to type into when asked. */
  const bringAssistant = (write: boolean) => {
    if (full) setFullAssist(true);
    else setSideNow("assistant");
    window.requestAnimationFrame(() => {
      const slot = sideSlot.current;
      if (!slot) return;
      if (!full && !roomy) slot.scrollIntoView({ block: "end", behavior: calm() ? "auto" : "smooth" });
      if (write) slot.querySelector<HTMLElement>("[data-assist-input]")?.focus({ preventScroll: true });
    });
  };
  // The same place in both of the editor's frames, under one key, so going full screen doesn't start it afresh either.
  const assistantNode =
    onClient && assistHolder && hasAssistant
      ? createPortal(
          <AssistantPanel
            bridge={bridge}
            className={full ? "absolute inset-0" : "relative max-h-[min(38rem,calc(100svh-16rem))] min-h-[24rem] @4xl:absolute @4xl:inset-0 @4xl:max-h-none @4xl:min-h-0"}
            onBring={() => assistShown || bringAssistant(false)}
            onSheet={full || roomy ? null : () => svgWrap.current?.scrollIntoView({ block: "center", behavior: calm() ? "auto" : "smooth" })}
          />,
          assistHolder,
          "assistant",
        )
      : null;

  /**
   * Another surveyed point used in a place on the plan (stage 344, the rules of stage 260 in core): a tapped point while choosing one, or a typed
   * number. The square corner beside it is worked out again; what changed is said either way.
   */
  const takeOtherPoint = (target: ReconnectTarget, to: string, expected?: string) => {
    const r = reconnectPoint(docRef.current, props.points, target, to, expected);
    if (!r.ok) return setMessage({ tone: "error", text: r.problem });
    pushDocument(r.doc);
    setMessage({ tone: "done", text: r.words });
  };

  const panelsRef = useRef<HTMLDivElement>(null);
  /**
   * A point from the Points tab (stage 344): selected, its sheet shown and the view moved to it at the same zoom; where the panels sit
   * under the sheet (a phone), the sheet scrolled back into sight.
   */
  const showPoint = (id: string) => {
    setSelected(`pt:${id}`);
    setPicked([]);
    const at = placeOfPoint(id);
    if (at) {
      setSheetAt(at.sheet);
      setView((v) => {
        const w = Math.min(v[2], 60);
        const h = (w / v[2]) * v[3];
        return [at.x - w / 2, at.y - h / 2, w, h];
      });
    }
    const sheetBox = svgWrap.current?.getBoundingClientRect();
    const panelBox = panelsRef.current?.getBoundingClientRect();
    if (sheetBox && panelBox && panelBox.top >= sheetBox.bottom - 1) svgWrap.current?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  /** A line started at a point the plan doesn't use yet (stage 344): the line tool, with that point first. */
  const startDrawingFrom = (id: string) => {
    const p = pointsById.get(id);
    if (p) drawFrom([{ id, name: p.pointId, e: p.e, n: p.n, how: "placed" }]);
  };
  const fieldShown = viewDoc.fieldPoints?.shown === true;
  // The field points' setting changed: in the plan, or on this screen only for someone who can't change it.
  const fieldUpdate = (change: (d: SurveyDocument) => void, key?: string) => {
    if (!readOnly) return update(change, key);
    const d: SurveyDocument = { ...viewDoc, ...(viewDoc.fieldPoints ? { fieldPoints: { ...viewDoc.fieldPoints, hidden: [...viewDoc.fieldPoints.hidden] } } : {}) };
    change(d);
    setScreenField(d.fieldPoints ?? null);
  };
  const toggleFieldPoints = () => fieldUpdate((d) => void (d.fieldPoints = setFieldPointsShown(d, !fieldShown).fieldPoints));
  /** From the selection card to its details, under the sheet (leaving full screen first). */
  const showDetails = () => {
    setFull(false);
    setSideNow("tools");
    setTab((t) => (t === "text" && lettering.keys.length > 0 ? "text" : "selection"));
    window.requestAnimationFrame(() => panelsRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };
  const status = cannotSave ? null : held ? "Adding your files…" : saving ? "Saving…" : dirty ? "Unsaved changes" : `Version ${baseVersion}`;

  // A plan printed in one press (stage 362, ADR 0370). What is still open on this plan, each with where it's fixed, from the plan as it
  // stands on this screen: while there is one, the PDF is marked "Not finished" (stage 369), and a press of Print lists them.
  const surveyMode = useSurveyMode();
  const planBase = `/app/survey/${props.projectId}`;
  const printStops = useMemo(() => printBlockers(plan.findings, { base: planBase, mode: surveyMode }), [plan, planBase, surveyMode]);
  /** To the tab a check is fixed on, under the sheet (leaving full screen first), as `showDetails` goes to the selection's. */
  const showTab = (t: FixTab) => {
    setFull(false);
    setSideNow("tools");
    setTab(t);
    window.requestAnimationFrame(() => panelsRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };
  const printPlan = (
    <PrintPlan
      toolbar
      base={planBase}
      version={baseVersion}
      blockers={printStops}
      canSettle={!cannotSave}
      unsaved={dirty && !cannotSave}
      leftOut={dirty && Boolean(cannotSave)}
      wait={saving}
      // Unsaved edits are saved as a version first, with no question asked: the PDF is always made from a saved version.
      prepare={() => new Promise<number | null>((resolve) => save(resolve, () => resolve(null)))}
      // The page catches up with a version saved for the print once the print window has been asked for.
      // Edits made while the PDF was being prepared stay: the page catches up when they are saved.
      settled={(saved) => (saved && !dirtyNow.current ? router.refresh() : undefined)}
      // A check fixed beside the drawing only turns to its tab; one fixed on another step is gone to once the edits are saved.
      // The Selected tab opens on the thing the check names, where it names one.
      onFix={(b) => {
        if (b.step !== "plan" || !b.tab) return leaveFor(b.href);
        if (b.entity) setSelected(b.entity);
        showTab(b.tab);
      }}
      openTab={showTab}
      // The same two settings the Sheet tab changes, set the same way (print-ready.ts).
      paper={cannotSave ? undefined : { setting: doc.settings.paper, orientation: doc.settings.orientation, chosen: plan.sheet.paper, now: sheetNow(plan.sheet), set: (p) => update((d) => setPaper(d, p)), turn: (o) => update((d) => setOrientation(d, o)) }}
    />
  );

  const toolbar = (
    // Sticky under the phone's header, so Save and whether the plan is saved stay in reach while the panels below are edited.
    // Beside the drawing (the editor at its widest) the tools stay on one row, as the drawing is held just under them: there the
    // words "Unsaved changes" give way first. Print's note opens under this row, so in full screen the row is its anchor too.
    <div
      role="toolbar"
      aria-label="Plan tools"
      className={`z-20 flex flex-wrap items-center gap-2 @4xl:flex-nowrap ${full ? "relative" : "sticky top-14 -mx-4 bg-canvas/90 px-4 py-2 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:top-0 lg:mx-0 lg:rounded-full lg:px-0"}`}
    >
      <ToolButton label="Undo" onClick={undo} disabled={history.index === 0} icon={<ArrowArcLeftIcon size={16} weight="bold" aria-hidden />} />
      <ToolButton label="Redo" onClick={redo} disabled={history.index >= history.stack.length - 1} icon={<ArrowArcRightIcon size={16} weight="bold" aria-hidden />} />
      <span className="mx-0.5 h-6 w-px bg-line sm:mx-1" aria-hidden />
      {/* Fingers pinch to zoom, so on a touch screen the zoom buttons step aside for the rest. */}
      <span className="contents pointer-coarse:hidden">
        <ToolButton label="Zoom out" onClick={() => zoomAt(0.8)} icon={<MagnifyingGlassMinusIcon size={16} weight="bold" aria-hidden />} />
        <ToolButton label="Zoom in" onClick={() => zoomAt(1.25)} icon={<MagnifyingGlassPlusIcon size={16} weight="bold" aria-hidden />} />
      </span>
      <ToolButton label="Whole sheet" onClick={() => setView(fullView)} icon={<ArrowsInIcon size={16} weight="bold" aria-hidden />} />
      <button type="button" aria-pressed={several} aria-label="Select several" title="Select several: tap points in order. Shift, Ctrl or Cmd and a click do the same." onClick={() => setSeveral((v) => !v)} className={buttonClasses(several ? "primary" : "secondary", "icon")}>
        <SelectionPlusIcon size={16} weight="bold" aria-hidden />
      </button>
      {/* The field points, shown for checking or hidden for the final drawing (stage 344): here too, as full screen has no panels. */}
      <button type="button" aria-pressed={fieldShown} aria-label={fieldShown ? "Hide the field points" : "Show the field points"} title={fieldShown ? "Hide the field points: the drawing shows what prints" : "Show the field points: every surveyed point with an X and its number"} onClick={toggleFieldPoints} className={buttonClasses(fieldShown ? "primary" : "secondary", "icon")}>
        <MapPinSimpleIcon size={16} weight="bold" aria-hidden />
      </button>
      <span className="contents lg:hidden">
        <ToolButton
          label={full ? "Leave full screen" : "Draw full screen"}
          onClick={() => {
            setFullAssist(false);
            setFull((f) => !f);
          }}
          icon={full ? <CornersInIcon size={16} weight="bold" aria-hidden /> : <ArrowsOutIcon size={16} weight="bold" aria-hidden />}
        />
      </span>
      {/* Where the conversation isn't beside the sheet, one press goes to it, and says when something there waits. */}
      {hasAssistant && (full || !roomy) ? (
        <button
          type="button"
          aria-pressed={full ? fullAssist : undefined}
          aria-label={assistSays && !assistShown ? `Assistant: ${assistSays}` : "Assistant"}
          title="Assistant"
          onClick={() => (full && fullAssist ? setFullAssist(false) : bringAssistant(true))}
          className={buttonClasses(full && fullAssist ? "primary" : "secondary", "icon", "relative")}
        >
          <ChatCenteredTextIcon size={16} weight="bold" aria-hidden />
          {assistWaits ? (
            <span aria-hidden className="absolute -right-0.5 -top-0.5 rounded-full bg-surface">
              <StatusGlyph status="approval" size={14} />
            </span>
          ) : null}
        </button>
      ) : null}
      <div className="ml-auto flex min-w-0 items-center gap-2">
        {printPlan}
        {cannotSave ? (
          // The whole reason for a screen reader and a wider screen; on a phone, the short of it.
          <span className="min-w-0 truncate text-label text-ink-3" title={cannotSave}>
            <span aria-hidden className="sm:hidden">
              Not saved here
            </span>
            <span className="max-sm:sr-only">{cannotSave}</span>
          </span>
        ) : (
          <>
            <span className="min-w-0 truncate text-label text-ink-3 max-[25em]:sr-only" aria-live="polite">
              {status}
            </span>
            <button type="button" onClick={() => save()} disabled={!dirty || saving} aria-label="Save version" className={buttonClasses("primary", "sm", "shrink-0")}>
              <FloppyDiskIcon size={16} weight="bold" aria-hidden />
              {/* The short word on a phone, and where the tools share one row beside the drawing with Print and the paper. */}
              <span aria-hidden className="sm:hidden">
                Save
              </span>
              <span aria-hidden className="hidden @4xl:inline @[66rem]:hidden">
                Save
              </span>
              <span aria-hidden className="contents max-sm:hidden">
                <span className="@4xl:hidden @[66rem]:inline">Save version</span>
              </span>
            </button>
          </>
        )}
      </div>
    </div>
  );

  const selectedPoint = selected ? pointOf(selected) : null;
  /** The next thing under the last tap: small things that lie on one another are gone through one by one. */
  const alsoHere =
    under.length > 1 && selected && under.includes(selected) ? (
      <button
        type="button"
        title={`${under.length} things are here. Show the next one.`}
        onClick={() => {
          setPicked([]);
          setSelected(under[(under.indexOf(selected) + 1) % under.length]!);
        }}
        className={buttonClasses("ghost", "sm", "shrink-0 !px-3 text-xs")}
      >
        <CursorClickIcon size={16} weight="bold" aria-hidden /> Next here
      </button>
    ) : null;
  /** What's selected taken off the plan, from its panel. */
  const deleteSelected = () => {
    if (selected && commit(removeEntity(docRef.current, draw.hand(), selected))) {
      setSelected(null);
      setPicked([]);
    }
  };

  // What the last change by hand did, what the checks say now, and the way back: over the drawing, so nothing on the page moves, and at
  // the end of it away from what was changed, so it never covers that.
  const noteHigh = (() => {
    if (!didNow || !selected) return false;
    const b = entityBounds(page, selected);
    return b !== null && (b[1] + b[3] - view[1]) / view[3] > 0.72 && (b[1] - view[1]) / view[3] > 0.3;
  })();
  const handNote =
    didNow && !(didNow.tone === "done" && draw.draft && draw.draft.places.length > 0) ? (
      <div
        role={didNow.tone === "error" ? "alert" : "status"}
        data-hand-note={didNow.tone}
        onPointerDown={(e) => e.stopPropagation()}
        className={`flex max-w-[min(28rem,100%)] items-start gap-2 rounded-md bg-surface/95 py-2 pl-3 pr-1.5 text-label shadow-e2 ring-1 ${didNow.tone === "error" ? "text-failed ring-failed" : "text-ink ring-line"} ${noteHigh ? "pointer-events-auto" : `absolute bottom-2 left-2 right-2 z-10 w-fit sm:bottom-3 sm:left-3 ${fronts.length > 1 ? "max-sm:bottom-16" : ""}`}`}
      >
        <div className="grid min-w-0 gap-1 py-1">
          <p>{didNow.text}</p>
          {didNow.after ? <p className="text-ink-2">{didNow.after}</p> : null}
        </div>
        {didNow.tone === "done" ? (
          <button type="button" onClick={undo} className={buttonClasses("secondary", "sm", "shrink-0 !px-3 text-xs")}>
            Undo
          </button>
        ) : null}
        <button type="button" aria-label="Close this note" onClick={() => setDid(null)} className={buttonClasses("ghost", "icon", "shrink-0")}>
          <XIcon size={14} weight="bold" aria-hidden />
        </button>
      </div>
    ) : null;

  const canvas = (
    <div className={full ? "relative min-h-0 min-w-0 flex-1" : "relative min-w-0 flex-1"}>
      <div
        ref={svgWrap}
        tabIndex={0}
        role="application"
        data-plan-canvas="true"
        aria-label="Plan sheet. Drag to move around, scroll or pinch to zoom. Tap a line to select it, then drag it, its side or its corners; drag a label to move it. Letters pick the drawing tools, Enter finishes, Escape leaves. Delete removes what's selected. Plus and minus zoom, 0 shows the whole sheet, arrow keys move. On the Text tab, arrow keys move the words you picked, and two taps on words open them to type."
        onPointerDown={onDown}
        // The browser's own scrolling on a middle press would move the page under the sheet.
        onMouseDown={(e) => e.button === 1 && e.preventDefault()}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
        onPointerLeave={() => (setGhost(null), draw.leave())}
        onKeyDown={onKey}
        className={`relative touch-none select-none overflow-hidden rounded-lg bg-canvas-2 ring-1 ring-line focus-visible:outline-2 focus-visible:outline-accent ${draw.draft ? "cursor-crosshair [&_*]:cursor-crosshair!" : ""} ${full ? "h-full" : CANVAS_HEIGHT}`}
      >
        <SheetSvg page={page} viewBox={view} hidden={hidden} selected={selected} picked={picked} marks={markSet} draggable={canDrag} grabs={draw.movable} onEntityPointerDown={onEntityPointerDown} handles={draw.handles} onHandlePointerDown={onHandleDown} guides={guides} ring={ring} ghost={ghostView} hitTargets label={`Plan sheet${page.sheet ? ` ${page.sheet.n} of ${page.sheet.of}` : ""}, ${plan.sheet.paper} ${shown.settings.orientation}, scale 1:${plan.sheet.scale ?? "not set"}${preview?.ok ? ", showing the assistant's change before it's applied" : ""}`} className="h-full w-full" />
        {viewport ? <DraftOverlay view={view} viewport={viewport} draft={draw.draft} settings={draw.settings} pxPerMetre={size.width > 0 ? (scaleIn(view, { left: 0, top: 0, ...size }) * 1000) / viewport.scale : 1} aim={draw.aim} dragging={draw.dragging} picked={draw.partPoints} /> : null}
        {textFrame ? (
          <TextFrame
            key={textFrame.key}
            frame={textFrame}
            view={view}
            size={size}
            lineAngle={wordsLine}
            onHold={lettering.hold}
            onPull={lettering.pull}
            onDrop={lettering.drop}
            onMove={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              // The frame lies over every line of the piece: the press is on the one under it, so two taps open the words they're on.
              const [x, y] = toSheet(e.clientX, e.clientY);
              begin(e, textAt(textFrame.texts, x, y) ?? textFrame.texts[0]!);
            }}
          />
        ) : null}
        {inPlace && inPlaceField && inPlaceAt ? (
          <InPlaceWords key={inPlace.source} field={inPlaceField} at={{ left: inPlaceAt[0], top: inPlaceAt[1] }} box={inPlace.box} onSave={(v) => keepInPlace(inPlace.source, v)} onCancel={closeInPlace} />
        ) : null}
        {/* Which sheet of several is shown (ADR 0275): one press for each. */}
        {fronts.length > 1 ? (
          <div role="group" aria-label="Sheets" className="absolute bottom-2 right-2 flex max-w-[calc(100%-1rem)] flex-wrap justify-end gap-1.5 sm:bottom-3 sm:right-3">
            {fronts.map((p, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={i === sheetIndex}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setSheetAt(i)}
                className={`tap inline-flex min-h-10 items-center rounded-full border px-3.5 text-label font-medium shadow-e1 transition-colors duration-150 ${i === sheetIndex ? "border-accent bg-surface text-ink ring-1 ring-accent" : "border-line bg-surface/95 text-ink-2 hover:border-accent/60 hover:text-ink"}`}
              >
                Sheet {p.sheet?.n ?? i + 1}
              </button>
            ))}
          </div>
        ) : null}
        {/* One place over the sheet for what it says about itself: the change being looked at, or on a narrow screen what was tapped. */}
        <div className="pointer-events-none absolute inset-x-2 top-2 flex flex-col items-start gap-2 sm:inset-x-3 sm:top-3">
          {preview?.ok ? (
            <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full bg-surface/95 py-0.5 pl-3 pr-0.5 text-xs font-medium text-ink shadow-e1 ring-1 ring-line">
              <span className={`min-w-0 ${hasAssistant && !(assistShown && (full || roomy)) ? "" : "py-1.5 pr-2.5"}`}>Showing the change before it&apos;s applied</span>
              {/* Where the card that asks about it is out of sight, the way to it. */}
              {hasAssistant && !(assistShown && (full || roomy)) ? (
                <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => bringAssistant(false)} className={buttonClasses("secondary", "sm", "shrink-0 !px-3 text-xs")}>
                  Check it
                </button>
              ) : null}
            </div>
          ) : null}
          {selection && !preview?.ok && !draw.draft && (narrow || full || assistShown) ? (
            <div onPointerDown={(e) => e.stopPropagation()} className="pointer-events-auto flex max-w-full items-center gap-1 rounded-md bg-surface/95 py-1.5 pl-3 pr-1.5 shadow-e2 ring-1 ring-line">
              <span className="mr-1 min-w-0">
                <span className="block truncate text-label font-medium text-ink">{partWords?.title ?? selection.title}</span>
                {partWords || selection.rows[0] ? (
                  <span className="block truncate text-xs text-ink-3 tabular">{partWords ? partWords.row : `${selection.rows[0]![0]}: ${selection.rows[0]![1]}`}</span>
                ) : null}
              </span>
              {alsoHere}
              {readOnly ? null : (
                <button type="button" aria-label={partWords ? `Delete ${partWords.title.toLowerCase()}` : "Delete"} title="Delete (Del)" onClick={draw.remove} className={buttonClasses("ghost", "icon", "shrink-0")}>
                  <TrashIcon size={16} weight="bold" aria-hidden />
                </button>
              )}
              <button type="button" onClick={showDetails} className={buttonClasses("secondary", "sm", "shrink-0 px-3")}>
                Details
              </button>
              <button type="button" aria-label="Clear the selection" onClick={() => (setSelected(null), setPicked([]))} className={buttonClasses("ghost", "icon", "shrink-0")}>
                <XIcon size={14} weight="bold" aria-hidden />
              </button>
            </div>
          ) : null}
          {placing && placeNote ? (
            <span role={placeNote.tone === "error" ? "alert" : "status"} className={`max-w-full rounded-md bg-surface/95 px-3 py-1.5 text-xs font-medium shadow-e1 ring-1 ${placeNote.tone === "error" ? "text-failed ring-failed" : "text-ink ring-line"}`}>
              {placeNote.text}
            </span>
          ) : null}
          {several ? (
            <span className="flex items-center gap-1 rounded-full bg-surface/95 px-3 py-1 text-xs font-medium text-ink shadow-e1 ring-1 ring-line">
              {picked.length > 1 ? `${picked.length} picked, in order. Tap again to take one out.` : "Tap what you want, one after another."}
              {picked.length > 1 && !readOnly ? (
                <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={draw.remove} className={buttonClasses("ghost", "sm", "pointer-events-auto -mr-2 !px-3 text-xs")}>
                  Delete them
                </button>
              ) : null}
            </span>
          ) : null}
          {noteHigh ? handNote : null}
        </div>
        {noteHigh ? null : handNote}
      </div>
    </div>
  );

  const panels = (
    <div ref={panelsRef} className="@container grid scroll-mt-28 content-start gap-3 lg:scroll-mt-16">
      <div role="tablist" aria-label="Plan panels" className="inline-flex w-full overflow-x-auto rounded-full bg-canvas-2 p-1 ring-1 ring-line [scrollbar-width:none]">
        {TABS.map(([t, name]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`tap min-h-10 min-w-0 flex-auto shrink-0 whitespace-nowrap rounded-full px-1.5 text-xs font-medium transition-colors duration-150 @sm:px-2 @sm:text-label @lg:px-3 @lg:text-sm ${tab === t ? "bg-surface text-ink shadow-e1" : "text-ink-2 hover:text-ink"}`}>
            {name}
          </button>
        ))}
      </div>

      {/* The field data beside the drawing (stage 344, ADR 0346). */}
      {tab === "points" ? (
        <FieldPointsPanel
          doc={viewDoc}
          points={props.points}
          findings={plan.findings}
          drawnIds={drawnIds}
          limits={plan.fieldPoints ? { tooMany: plan.fieldPoints.tooMany, labelsLeftOff: plan.fieldPoints.labelsLeftOff } : undefined}
          update={fieldUpdate}
          readOnly={Boolean(readOnly)}
          screenOnly={Boolean(readOnly)}
          selectedPoint={selected?.startsWith("pt:") ? selected.slice(3) : null}
          onShow={showPoint}
          onHover={setHoverPoint}
          onPick={(target, from) => {
            draw.pick(null);
            setPlacing(null);
            setPickNumber("");
            setPicking({ target, from });
          }}
          onDrawFrom={startDrawingFrom}
          onPlaceSymbol={(id) => {
            setAim(id);
            setTab("symbols");
          }}
          correction={{ projectId: props.projectId, corrections: props.corrections ?? [], names: props.correctionNames ?? {}, approved: props.approval && baseVersion === props.baseVersion ? { version: props.baseVersion, doc: props.initialDocument } : null, disabledReason: cannotSave }}
          onOpen={(entity) => {
            setSelected(entity);
            setTab("selection");
          }}
        />
      ) : null}

      {/* How the plan's words look (stage 371, ADR 0379). */}
      {tab === "text" ? (
        <TextPanel
          tools={lettering}
          doc={doc}
          readOnly={readOnly !== null || preview?.ok === true}
          selectedName={lettering.keys.length > 1 ? `Only these ${lettering.keys.length} pieces` : lettering.keys.length === 1 ? `Only this one: ${(selection?.title ?? pieceName(lettering.keys[0]!)).toLowerCase()}` : null}
          changeWords={changeWords}
          lineAngle={wordsLine}
          moved={lettering.keys.some((key) => doc.labelOffsets[key] !== undefined)}
          onPutBack={() => update((d) => lettering.keys.forEach((key) => delete d.labelOffsets[key]))}
          onAddWords={(text) => lettering.add(text, { x: view[0] + view[2] * 0.38, y: view[1] + view[3] * 0.45 })}
          onRemove={deleteSelected}
        >
          <StylesPanel
            key={styleAsk?.id ?? "styles"}
            ask={styleAsk}
            tools={lettering}
            doc={doc}
            readOnly={readOnly !== null || preview?.ok === true}
            setup={props.lettering ?? { profiles: [], userId: null, cannotSave, learn: { projectId: props.projectId, provider: "Anthropic", off: cannotSave, kept: [], sample: false } }}
            profiles={styleProfiles}
            onProfiles={setStyleProfiles}
            learning={learning}
          />
        </TextPanel>
      ) : null}

      {tab === "layers" ? (
        <ul className="grid gap-x-2 gap-y-0.5 rounded-md bg-surface p-1.5 ring-1 ring-line @sm:grid-cols-2">
          {/* The north point, scale bar, check line and title block always print, so they're never hidden here either. */}
          {LAYER_IDS.filter((l) => l !== "TITLE").map((l) => {
            const st = doc.layers[l] ?? { visible: true, locked: false };
            return (
              <li key={l} className="flex items-center gap-0.5">
                <span className="min-w-0 flex-1 truncate px-2 text-sm text-ink">{LAYER_NAMES[l]}</span>
                <button type="button" aria-pressed={st.visible} aria-label={`${st.visible ? "Hide" : "Show"} ${LAYER_NAMES[l]}`} disabled={Boolean(readOnly)} onClick={() => update((d) => void (d.layers[l] = { ...st, visible: !st.visible }))} className={buttonClasses("ghost", "icon")}>
                  {st.visible ? <EyeIcon size={16} weight="bold" aria-hidden /> : <EyeSlashIcon size={16} weight="bold" aria-hidden />}
                </button>
                <button type="button" aria-pressed={st.locked} aria-label={`${st.locked ? "Unlock" : "Lock"} ${LAYER_NAMES[l]}`} disabled={Boolean(readOnly)} onClick={() => update((d) => void (d.layers[l] = { ...st, locked: !st.locked }))} className={buttonClasses("ghost", "icon")}>
                  {st.locked ? <LockSimpleIcon size={16} weight="bold" aria-hidden /> : <LockSimpleOpenIcon size={16} weight="bold" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {/* The symbol library beside the drawing (stage 346, ADR 0348). */}
      {tab === "symbols" ? (
        <SymbolLibrary
          doc={doc}
          points={props.points}
          readOnly={readOnly}
          placing={placing?.symbol ?? null}
          aim={aim ? { id: aim, pointId: pointsById.get(aim)?.pointId ?? "?" } : null}
          onChoose={chooseSymbol}
          onCancelAim={() => setAim(null)}
          onSelect={(id) => {
            setPicked([]);
            setSelected(`sym:${id}`);
            setTab("selection");
          }}
          update={update}
        />
      ) : null}

      {tab === "selection" && lettering.keys.length > 0 ? (
        <button type="button" onClick={() => setTab("text")} className={buttonClasses("secondary", "sm", "w-fit")}>
          <TextAaIcon size={16} weight="bold" aria-hidden /> Change how the words look
        </button>
      ) : null}
      {tab === "selection" && selected?.startsWith("sym:") ? (
        <div className="rounded-md bg-surface p-4 ring-1 ring-line">
          <SymbolEditor
            // Afresh when its place or turn changes from outside (a drag, an undo), so its fields never hold an old value to put back.
            key={`${selected}|${symbolKey}`}
            id={selected.slice(4)}
            doc={doc}
            points={props.points}
            readOnly={Boolean(readOnly)}
            update={update}
            onRemoved={() => setSelected(null)}
            onPlaceAnother={(symbol) => {
              const entry = librarySymbol(symbol);
              if (entry) chooseSymbol(entry);
            }}
            lineAngle={symbolLine}
          />
        </div>
      ) : tab === "selection" ? (
        <div className="rounded-md bg-surface p-4 ring-1 ring-line">
          {selection ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium text-ink">{selection.title}</p>
                {alsoHere}
              </div>
              <dl className="mt-3 grid gap-2 text-sm">
                {selection.rows.map(([k, v]) => (
                  <div key={k} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 sm:grid-cols-[8rem_minmax(0,1fr)]">
                    <dt className="text-ink-3">{k}</dt>
                    <dd className="font-mono text-ink tabular break-words">{v}</dd>
                  </div>
                ))}
              </dl>
              {selection.note ? <p className="mt-3 text-sm text-ink-3">{selection.note}</p> : null}
              {selectedKey && doc.labelOffsets[selectedKey] && !readOnly ? (
                <button type="button" onClick={() => update((d) => void delete d.labelOffsets[selectedKey])} className={buttonClasses("secondary", "sm", "mt-3")}>
                  {selectedKey === selected ? "Put the label back" : "Put it back"}
                </button>
              ) : null}
              {selected && draw.refs.length > 0 ? <ShapePanel key={`shape:${selected}`} entity={selected} refs={draw.refs} doc={doc} points={props.points} part={draw.part} onPart={draw.setPart} hand={draw.hand} commit={commit} readOnly={Boolean(readOnly)} /> : null}
              {selectedPoint ? <PointPanel key={`point:${selectedPoint}`} id={selectedPoint} doc={doc} points={props.points} hand={draw.hand} commit={commit} onOpen={(e) => (setPicked([]), setSelected(e))} readOnly={Boolean(readOnly)} /> : null}
              {selected ? <SelectionEditor key={selected} entity={selected} doc={doc} points={props.points} update={update} readOnly={Boolean(readOnly)} movable={selectedKey !== selected} changeWords={changeWords} onEditSheet={() => setTab("sheet")} onRemoved={() => setSelected(null)} onDelete={deleteSelected} /> : null}
            </>
          ) : selected ? (
            <>
              {/* A piece of the title block the surveyor moved (stage 351) goes back where the sheet puts it. */}
              {selectedKey && selectedKey !== selected && doc.labelOffsets[selectedKey] && !readOnly ? (
                <button type="button" onClick={() => update((d) => void delete d.labelOffsets[selectedKey])} className={buttonClasses("secondary", "sm")}>
                  Put it back
                </button>
              ) : null}
              <SelectionEditor key={selected} entity={selected} doc={doc} points={props.points} update={update} readOnly={Boolean(readOnly)} movable={selectedKey !== selected} changeWords={changeWords} onEditSheet={() => setTab("sheet")} onRemoved={() => setSelected(null)} onDelete={deleteSelected} />
            </>
          ) : (
            <div className="grid gap-3">
              <p className="text-sm text-ink-2">Tap a line, point, lot or label on the sheet to see where its figures come from and change it: drag a line, one of its sides or its corners, or type the figures here. On a touch screen, tap a label before dragging it.</p>
              <FindPoint points={[...pointsById.values()]} onFound={(id) => (setPicked([]), setSelected(`pt:${id}`))} />
              <AddDimension doc={doc} points={[...pointsById.values()]} update={update} readOnly={Boolean(readOnly)} onAdded={(id) => (setPicked([]), setSelected(`dim:${id}`))} />
              <AddClitch doc={doc} points={props.points} update={update} readOnly={Boolean(readOnly)} onAdded={(id) => (setPicked([]), setSelected(`clitch:${id}`))} />
              <AddStrip doc={doc} points={props.points} update={update} readOnly={Boolean(readOnly)} onAdded={(id) => (setPicked([]), setSelected(`strip:${id}`))} />
              {readOnly || draw.draft ? null : (
                <button type="button" onClick={() => drawFrom()} className={buttonClasses("secondary", "sm", "w-fit")}>
                  <LineSegmentsIcon size={16} weight="bold" aria-hidden /> Draw a line
                </button>
              )}
            </div>
          )}
        </div>
      ) : null}

      {tab === "sheet" ? <SheetFields doc={doc} update={update} readOnly={Boolean(readOnly)} surveyors={props.surveyors} suggested={plan.sheet.suggestedScale} paper={plan.sheet.paper} /> : null}
      {tab === "codes" ? <CodesPanel doc={doc} update={update} readOnly={Boolean(readOnly)} unknown={unknown} /> : null}
    </div>
  );

  // The tool in use, above the sheet, and what a press lands on (stage 365).
  const drawBar = draw.draft ? (
    <div ref={drawRef} className="scroll-mb-[calc(var(--tab-bar,0px)+0.75rem)] scroll-mt-28 lg:scroll-mt-16">
      <DrawBar
        key={draw.draft.tool}
        draft={draw.draft}
        codes={doc.codes}
        points={draw.snapPoints}
        style={draw.style}
        onStyle={draw.setStyle}
        words={draw.words}
        onWords={draw.setWords}
        wordsRef={draw.wordsRef}
        onPlaces={draw.give}
        onFinish={draw.finishNow}
        onUndoPlace={draw.undoPlace}
        onCancel={draw.cancel}
      />
    </div>
  ) : null;
  const snapBar = snapOpen ? <SnapSettings spacing={draw.spacing} readOnly={Boolean(readOnly)} /> : null;
  const rail = (column: boolean, className: string) => (
    <ToolRail tool={draw.draft?.tool ?? null} onTool={(t) => draw.pick(t)} readOnly={Boolean(readOnly)} settingsOpen={snapOpen} onSettings={() => setSnapOpen((v) => !v)} column={column} className={className} />
  );

  // Choosing the surveyed point to use in a place on the plan (stage 344): tap it on the sheet, or type its number.
  const pickBar = picking ? (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-surface p-3 ring-1 ring-accent">
      <p className="min-w-0 flex-1 basis-56 text-sm text-ink">Tap the surveyed point to use in place of {pointsById.get(picking.from)?.pointId ?? "this point"} on the sheet, or type its number.</p>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const want = pickNumber.trim().toLowerCase();
          const to = props.points.find((p) => p.pointId.toLowerCase() === want);
          if (!to) return setMessage({ tone: "error", text: want ? `No surveyed point is numbered ${pickNumber.trim()}.` : "Type a point's number, or tap the point." });
          takeOtherPoint(picking.target, to.id, picking.from);
          setPicking(null);
        }}
      >
        <label className="sr-only" htmlFor="pick-number">
          The point&apos;s number
        </label>
        <input id="pick-number" value={pickNumber} onChange={(e) => setPickNumber(e.target.value)} inputMode="text" autoComplete="off" className={inputClasses("w-28")} placeholder="Number" />
        <button type="submit" className={buttonClasses("primary", "sm")}>
          Use it
        </button>
      </form>
      <button type="button" onClick={() => setPicking(null)} className={buttonClasses("ghost", "sm")}>
        Cancel
      </button>
    </div>
  ) : null;

  // Placing a symbol (stage 346): what's being placed, what the last tap did, snapping, and Done.
  const placingEntry = placing ? librarySymbol(placing.symbol) : null;
  const placeBar =
    placing && placingEntry ? (
      <div className="flex flex-wrap items-center gap-2 rounded-md bg-surface p-3 ring-1 ring-accent">
        <SymbolPreview symbol={placingEntry} size={32} />
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-sm text-ink">
            Placing {aName(placingEntry.name)}: tap the drawing where it goes{placingEntry.atPoint ? ", on a surveyed point" : ""}. Each tap places another.
          </p>
        </div>
        {placingEntry.atPoint ? null : (
          <button type="button" aria-pressed={placing.snap} title="Snaps onto surveyed points and the plan's lines. Hold Alt to place without snapping." onClick={() => setPlacing({ ...placing, snap: !placing.snap })} className={buttonClasses(placing.snap ? "secondary" : "ghost", "sm")}>
            {placing.snap ? "Snapping to points and lines" : "Not snapping"}
          </button>
        )}
        <button type="button" onClick={stopPlacing} className={buttonClasses("primary", "sm")}>
          Done
        </button>
      </div>
    ) : null;

  const note = message ? (
    <p role={message.tone === "error" ? "alert" : "status"} className={`flex items-start gap-2 text-sm ${message.tone === "error" ? "text-failed" : "text-ink-2"}`}>
      {message.tone === "error" ? <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden /> : <CheckCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-verified" aria-hidden />}
      {message.text}
    </p>
  ) : null;

  if (full) {
    // Full screen: the tools, any message and the sheet, over everything, with the assistant beside it or under it when it's asked for.
    return (
      <div ref={rootRef} className="@container fixed inset-0 z-50 flex flex-col gap-2 bg-canvas px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-[max(0.5rem,env(safe-area-inset-top))] [--tab-bar:0px]">
        {toolbar}
        {landscape ? null : rail(false, "shrink-0")}
        {note}
        <div className="flex min-h-0 flex-1 flex-col gap-2 landscape:flex-row">
          {landscape ? rail(true, "h-full") : null}
          {canvas}
          {hasAssistant ? <div ref={sideSlot} hidden={!assistShown} className="relative shrink-0 basis-[55%] landscape:basis-[min(22rem,46%)]" /> : null}
        </div>
        {drawBar}
        {snapBar}
        {pickBar}
        {placeBar}
        {assistantNode}
      </div>
    );
  }

  /** The conversation or the plan's tools: one switch above the area, which stays where it is whichever is shown. */
  const onSwitchKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    showSide(side === "assistant" ? "tools" : "assistant");
    const group = e.currentTarget;
    window.setTimeout(() => group.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus(), 0);
  };
  const showSide = (s: "assistant" | "tools") => {
    setSideNow(null);
    assistant?.setSettings({ side: s });
  };

  return (
    // The panel sits beside the sheet only when the editor itself has room for both (a container query), not at a fixed screen size.
    <div ref={rootRef} className="@container grid gap-3">
      {toolbar}
      {note}
      <div className="grid gap-4 @4xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 content-start gap-3 @4xl:sticky @4xl:top-16 @4xl:self-start">
          {roomy ? null : rail(false, "")}
          <div className="flex items-start gap-2">
            {roomy ? rail(true, CANVAS_HEIGHT) : null}
            {canvas}
          </div>
          {/* What the mode in use asks for sits under the sheet, as a CAD program's command line does: picking a tool, or putting it down,
              never moves the drawing. */}
          {drawBar}
          {snapBar}
          {pickBar}
          {placeBar}
          <p className={drawBar || pickBar || placeBar ? "sr-only" : "text-sm text-ink-3"}>
            {plan.sheet.scale ? `Scale 1:${fmt(plan.sheet.scale, 0)}${shown.settings.scale === null ? " (automatic)" : ""} on ${plan.sheet.paper} ${shown.settings.orientation}.` : "Set the lots to see the plan at scale."}{" "}
            {printStops.length > 0 ? stopsWords(printStops) : "A label moves on paper only. A surveyed point never moves: a corner moved by hand is a new point, marked as drawn."}
          </p>
        </div>
        {hasAssistant ? (
          // Beside the sheet the conversation is exactly as tall as the sheet; under it, as tall as a screen has room for.
          <div className="flex min-w-0 flex-col gap-3">
            <div role="radiogroup" aria-label="Assistant or plan tools" onKeyDown={onSwitchKey} className="inline-flex w-full shrink-0 rounded-full bg-canvas-2 p-1 ring-1 ring-line">
              {(["assistant", "tools"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={side === s}
                  tabIndex={side === s ? 0 : -1}
                  onClick={() => showSide(s)}
                  className={`tap min-h-10 min-w-0 flex-1 whitespace-nowrap rounded-full px-3 text-sm font-medium transition-colors duration-150 ${side === s ? "bg-surface text-ink shadow-e1" : "text-ink-2 hover:text-ink"}`}
                >
                  {s === "tools" ? "Plan tools" : assistSays && !assistShown ? `Assistant: ${assistSays}` : "Assistant"}
                </button>
              ))}
            </div>
            <div ref={sideSlot} hidden={!assistShown} className="min-h-[24rem] @4xl:relative @4xl:min-h-[28rem] @4xl:flex-1" />
            {assistShown ? null : panels}
          </div>
        ) : (
          panels
        )}
      </div>
      {assistantNode}
    </div>
  );
}

/** Why a second tap on these words doesn't open them: a figure is worked out from the survey, and a name belongs to its record. */
function notTyped(key: string): string {
  const role = roleOfKey(key);
  if (role === "bearings" || role === "dimensions" || role === "extent" || role === "schedule" || role === "scale") return "That figure is worked out from the survey, so it isn't typed over. How it looks is changed on the Text tab.";
  return "Those words come from the plan's own records: change them on the Selected tab. How they look is changed on the Text tab.";
}

const noSubscribe = () => () => {};

/** The sheet's height on the page, and the tool column's beside it. */
const CANVAS_HEIGHT = "h-[min(58svh,34rem)] min-h-[15rem] lg:h-[70svh]";

const LANDSCAPE = "(orientation: landscape)";
const onTurn = (l: () => void) => {
  const m = window.matchMedia(LANDSCAPE);
  m.addEventListener("change", l);
  return () => m.removeEventListener("change", l);
};

function ToolButton({ label, onClick, icon, disabled = false }: { label: string; onClick: () => void; icon: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className={buttonClasses("secondary", "icon")}>
      {icon}
    </button>
  );
}
