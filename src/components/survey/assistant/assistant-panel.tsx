"use client";

/**
 * The drafting assistant (stage 195, ADR 0210; in an area of its own beside the sheet or under it since stage 364, ADR 0372): the
 * conversation, the cards that wait, and the box to write or talk into at its foot. Nothing of it lies over the drawing.
 *
 * An instruction goes the same way however it arrives: the local reader first (instant, free, offline), then the model for anything
 * else. A hello, "what can you do", "how do I upload a file" and "print it" are answered here by rules of their own (help.ts, stage 369).
 * Either way code checks it (check.ts) and the engine does the work: views and paper apply at once with Undo, anything with a value
 * waits in a card for Apply, measurements and divisions are handed to their tools, and questions are answered by the engine.
 *
 * Two voice modes: push to talk (hold the microphone, or Space on the sheet, and let go to send; or tap to start and tap to send) and
 * live talk (one tap, then talk: each pause ends an instruction, and "apply", "undo" or "stop listening" answer by voice).
 */
import { ArrowCounterClockwiseIcon, MicrophoneIcon, NotePencilIcon, PaperclipIcon, PlusIcon, SlidersHorizontalIcon, XIcon } from "@/components/icons";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type KeyboardEvent } from "react";
import { answer as engineAnswer } from "@/core/survey/assistant/answer";
import type { Applied, Patch } from "@/core/survey/assistant/apply";
import { checkTurn } from "@/core/survey/assistant/check";
import { assistContext } from "@/core/survey/assistant/context";
import { describeOp, describeTurn, readBack } from "@/core/survey/assistant/describe";
import { STILL_READYING, helpAsked, helpReply, saysSketch, type HelpAsk, type HelpPress } from "@/core/survey/assistant/help";
import { LANGUAGES, SURVEY_PHRASES, browserFamily, languageOf, scriptOf, voiceAvailability, type AssistLanguage } from "@/core/survey/assistant/languages";
import { tierOf, type AssistOutput, type CheckedTurn, type EarlierTurn, type PlanOp } from "@/core/survey/assistant/ops";
import { checksSince, type Before } from "@/core/survey/assistant/look";
import { KEPT_MOST, keepMessage, readyMessages } from "@/core/survey/assistant/messages";
import { NEXT_WORDS, aftermath, dayIsNear, waitsForYou, whatNext, type NextChoice, type NextPrompt } from "@/core/survey/assistant/proactive";
import { saysLettering } from "@/core/survey/assistant/letter-reader";
import { readCommand, type StepId } from "@/core/survey/assistant/reader";
import { ambiguousNumbers } from "@/core/survey/assistant/session";
import type { StyleName } from "@/core/survey/lettering/words";
import { kindOfUpload } from "@/core/survey/autosurvey/start";
import type { SurveyDocument } from "@/core/survey/document";
import type { SurveyPoint } from "@/core/survey/parcel";
import type { Finding } from "@/core/survey/qc";
import { printsAs, sheetNow } from "@/core/survey/sheet/print-ready";
import type { buildPlan } from "@/core/survey/view";
import { canonicalHash } from "@/core/trust/canonical-json";
import { decideAssistTurnAction, recordLocalAssistTurnAction } from "@/app/app/survey/assistant-actions";
import { AddResult, AddedFiles } from "@/components/survey/add-to-plan";
import { startDownload, startPrint } from "@/components/survey/print-plan";
import { buttonClasses } from "@/components/ui/button";
import { bareTurn, givenWords, useAssistant, type Turn } from "./assistant-context";
import { CardShell, ChangeCard, HandoffCard, HelpBlock, NoteCard, PromptCard, QuestionCard } from "./cards";
import type { SheetPage } from "@/core/survey/sheet/scene";
import { ImportCard, type ImportCardProps } from "./import-card";
import { SideBySide, type Look } from "./side-by-side";
import { MessageBox } from "./message-box";
import { AskForScan, AttachedScans, ReportCard } from "./old-plan-cards";
import { ReadyMessages } from "./ready-messages";
import { SettingsPanel } from "./settings-panel";
import { Thread, type Sending } from "./thread";
import { replySpoken } from "./turn-text";
import { useImport } from "./use-import";
import { speechErrorMessage, useSpeech } from "./use-speech";
import { useMicLevel, useVoiceReply } from "./use-voice-io";
import { VoiceCore, type VoiceCoreState } from "./voice-core";

type ViewOp = Extract<PlanOp, { kind: "view" }>;
type DivideOp = Extract<PlanOp, { kind: "divide" }>;
type MeasureOp = Extract<PlanOp, { kind: "measure" }>;
type LetteringOp = Extract<PlanOp, { kind: "letter_open" }>;

/** What the plan editor lends the assistant: the plan as it stands, and the editor's own ways to change and show it. */
export interface EditorBridge {
  projectId: string;
  doc: SurveyDocument;
  /** The plan at this moment, which can be ahead of the last drawn one. */
  current(): SurveyDocument;
  points: SurveyPoint[];
  /** The plan as it is, worked out, whatever is being previewed. */
  plan: ReturnType<typeof buildPlan>;
  /** The plan as the sheet shows it while something is previewed, or null. */
  previewed: ReturnType<typeof buildPlan> | null;
  /** The sheet as it is on the screen now. */
  sheet: { page: SheetPage; hidden: ReadonlySet<string>; marks: ReadonlySet<string>; label: string };
  /** What's picked on the sheet, in the order picked. */
  selection: string[];
  /** Why the plan can't be changed here (the sample, a viewer), or null. */
  readOnly: string | null;
  /** Why the model can't be asked here (the demo, no AI), or null; the local reader still works. */
  aiOff: string | null;
  /** What the assistant's AI costs, in a sentence (ADR 0212), or null when there's nothing to say. */
  aiCost: string | null;
  approved: boolean;
  dirty: boolean;
  /** Lets go of what's picked on the sheet. */
  clearSelection(): void;
  setPreview(ops: PlanOp[] | null): void;
  /** Shows a whole plan on the sheet in place of this one, with what is new on it marked, until null (stage 366). */
  setWhole(shown: { doc: SurveyDocument; marks: string[] } | null): void;
  /** Puts a whole plan in this one's place, as one step to undo. */
  replace(next: SurveyDocument): { ok: true } | { ok: false; error: string };
  apply(ops: PlanOp[]): Applied;
  revert(patch: Patch): { ok: true } | { ok: false; changedSince: string[] };
  view(op: ViewOp): void;
  /** Takes one step back or forward in the editor's history; false when there was none to take. */
  history(action: "undo" | "redo"): boolean;
  setMarks(entities: string[]): void;
  save(): void;
  openDivide(op: DivideOp): void;
  openEntry(op: MeasureOp): void;
  /** The lettering styles that can be used by name: the workspace's saved ones, then the ready-made ones (stage 371). */
  styles: readonly StyleName[];
  /** Opens the Text tab's styles: to take the lettering from a scan (the ones given here, or one chosen there), or to save the plan's. */
  openLettering(what: "learn" | "save", name: string, scans?: readonly File[]): void;
  /** Saves, then goes to a step, and to a part of its page when one is named. */
  goto(step: StepId, hash?: string): void;
  /** The checks as they stand for a plan document, with nothing previewed: the plan as it is, or as a change leaves it. */
  checksOf(doc: SurveyDocument): Finding[];
  /** The same, with everything else worked out from that plan. */
  planOf(doc: SurveyDocument): ReturnType<typeof buildPlan>;
  /** The plan as it was last saved, with its checks then, while it has changes since (stage 365); null when it has none. */
  before: Before | null;
}

const CANNOT: Record<NonNullable<CheckedTurn["cannot"]>, string> = {
  points: "Surveyed points can't be changed: they're the record of the survey. Import new points to add some.",
  crs: "The coordinate system is changed in the project's settings, after a check, never by the assistant.",
  approval: "Approving is yours alone, on the Export step.",
  surveyor: "Who the surveyor is, is chosen on the Plan step's Sheet panel.",
  export: "Exports are made on the Export step.",
  unsupported: "That isn't something the assistant can do yet. The Lots and Plan steps have the tools for it.",
  unclear: "I couldn't tell what to do from that, so nothing was changed. Say it another way, or name the lot, road or points. The ready messages show what can be asked.",
};
/** The way on from each, as buttons under it: none where the words say it all. */
const THEN: Partial<Record<NonNullable<CheckedTurn["cannot"]>, HelpPress[]>> = { approval: ["export"], export: ["download", "export"], unclear: ["ready"] };

/** The words a file is given with when none were typed. */
const isPaper = (f: File) => kindOfUpload(f.name, f.type) === "sketch" || f.type === "application/pdf" || /\.pdf$/i.test(f.name);

const noSubscribe = () => () => {};
/** When the last one went away: a save starts the editor afresh, and a live conversation carries on only across that. */
let leftAt = 0;
const newId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/**
 * The last instructions and what came of each, for the model: this visit's, and before them the project's record of earlier visits
 * (stage 363), so a surveyor who comes back doesn't explain again. The surveyor's own words and an outcome only, never a model's reply.
 */
const recent = (turns: readonly Turn[], earlier: readonly EarlierTurn[] = []) => [...earlier.slice(-6).map((e) => `${e.words.slice(0, 120)} (${e.outcome}, on an earlier visit)`), ...turns.map((t) => `${t.words.slice(0, 120)} (${t.outcome})`)].slice(-6);

/** The surveyor's own day, as their device has it: what "today" means on a plan they are making. Read by code, never by a model. */
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Counts the model is told so it can route a question; never a finding's words or a line of the old plan. */
const factsOf = (b: EditorBridge) => ({
  oldPlanOpen: b.plan.transfer ? b.plan.transfer.open : null,
  stopsPrinting: b.plan.findings.filter((f) => f.blocks.includes("export")).length,
  stopsApproval: b.plan.findings.filter((f) => f.blocks.includes("approval") && !f.blocks.includes("export")).length,
});

/** What the engine's answers are worked out from: the plan, its checks, the old plan's lines, and how the sheet prints. */
const answerInput = (b: EditorBridge) => ({
  doc: b.doc,
  points: b.points,
  findings: b.plan.findings,
  scale: b.plan.sheet.scale,
  suggestedScale: b.plan.sheet.suggestedScale,
  transfer: b.plan.transfer ?? null,
  prints: b.plan.sheet.pages.length > 0 ? sheetNow(b.plan.sheet) : null,
  approved: b.approved && !b.dirty,
  // Nothing changed since the save is an answer too: the plan beside itself.
  before: b.before ?? { doc: b.doc, findings: b.plan.findings },
});

/** What the empty conversation offers to start with; each is read by the local rules, so it works with the AI off. The rest are under +. */
const STARTERS: [string, string][] = [
  ["What's still needed", NEXT_WORDS.approval],
  ["Ready to print?", NEXT_WORDS.ready],
  ["Check the points", NEXT_WORDS.points],
];

/** Tells the server what became of a model turn; a record only, so a failure here never stops the work. */
function decide(t: Turn, outcome: "applied" | "discarded" | "reverted", ops: readonly PlanOp[] = []) {
  if (!t.serverId) return;
  const id = t.serverId;
  void (outcome === "applied" ? canonicalHash(ops) : Promise.resolve(null))
    .then((hash) => decideAssistTurnAction({ turnId: id, outcome, appliedSha256: hash }))
    .catch(() => null);
}

/**
 * Records a change the local rules read and the surveyor applied, so the project's record (and the next visit's drawer) has every
 * change, not only the model's. A record only: a failure never stops the work. Its id lets "Take back" be recorded too.
 */
function recordLocal(projectId: string, t: Pick<Turn, "id" | "words" | "lang" | "inputMethod">, ops: readonly PlanOp[], update: (id: string, change: Partial<Turn>) => void) {
  void canonicalHash(ops)
    // The server reads the words again itself; only the hash of what was applied goes with them.
    .then((hash) => recordLocalAssistTurnAction({ projectId, words: t.words, lang: t.lang, inputMethod: t.inputMethod, appliedSha256: hash }))
    .then((r) => {
      if (r.ok && r.turnId) update(t.id, { serverId: r.turnId });
    })
    .catch(() => null);
}

interface Place {
  bridge: EditorBridge;
  /** How it fits where the editor puts it: its height beside the sheet, under it, or in full screen. */
  className?: string;
  /** Brings the assistant forward, when talking starts from the sheet while the plan's tools are shown. */
  onBring(): void;
  /** Brings the sheet into view where it may be off the screen, or null where it's beside the conversation. */
  onSheet: (() => void) | null;
}

export function AssistantPanel(place: Place) {
  const a = useAssistant();
  if (!a) return null;
  return <Panel {...place} a={a} />;
}

function Panel({ bridge, a, className = "", onBring, onSheet }: Place & { a: NonNullable<ReturnType<typeof useAssistant>> }) {
  const { earlier, serverDay, settings, setSettings, session, dispatch, turns, addTurn, updateTurn } = a;
  const speech = useSpeech();
  const voice = useVoiceReply();
  const level = useMicLevel(session.phase === "listening");
  const family = useSyncExternalStore(noSubscribe, () => browserFamily(navigator.userAgent), () => "other" as const);
  // English heard on this computer, when the surveyor chose it in the settings (Chrome on a computer, after its download).
  const onDeviceTag = settings.lang === "en" ? settings.onDeviceTag : null;
  const availability = voiceAvailability(settings.lang, family, speech.supported === true, onDeviceTag);
  // The box starts with the words not sent yet, so a message half written, or held for checking, survives a save (the editor starts
  // afresh).
  const [text, setText] = useState(() => (session.phase === "heard" || session.phase === "idle" ? session.text : ""));
  // A message being worked out: shown in the conversation at once, and given back when it's stopped.
  const [sending, setSending] = useState<Sending | null>(null);
  const sendingNow = useRef<Sending | null>(null);
  const showSending = useCallback((s: Sending | null) => {
    sendingNow.current = s;
    setSending(s);
  }, []);
  // What the area shows: the conversation, the ready messages or the settings.
  const [view, setView] = useState<"talk" | "ready" | "settings">("talk");
  // The reply being read aloud.
  const [readingId, setReadingId] = useState<string | null>(null);
  const [privacy, setPrivacy] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  const pauseTimer = useRef<number | undefined>(undefined);
  const countdownTimer = useRef<number | undefined>(undefined);
  const silenceTimer = useRef<number | undefined>(undefined);
  const tailTimer = useRef<number | undefined>(undefined);
  const restartTimer = useRef<number | undefined>(undefined);
  const emptyRuns = useRef(0);
  const pressedAt = useRef(0);
  const holding = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const startRef = useRef<() => void>(() => {});
  const runRef = useRef<(words: string, method: "voice" | "typed") => void>(() => {});
  // The latest plan, settings and conversation, for work that finishes later (a model reply, a spoken reply ending): it acts on the
  // plan as it is then, never as it was when the instruction was sent.
  // The turn that waits for the surveyor: a change, a hand-over or a question. An answer and a failure are entries in the conversation
  // and hold nothing open, so a change that still waits behind one keeps its card.
  // An old plan's list waits on its own, beside these, for as long as it takes to go through (stage 366).
  const active = useMemo(() => [...turns].reverse().find((t) => t.open && !t.oldPlan && !t.files && (t.outcome === "suggested" || t.outcome === "asked")) ?? null, [turns]);
  const reads = a.oldPlan;
  // Survey files, sketches and the deed given here (stage 369) wait on their own too, until they're added or put away.
  const files = a.files;
  const filesTurn = useMemo(() => (files ? ([...turns].reverse().find((t) => t.open && t.files) ?? null) : null), [files, turns]);
  const imports = useImport(bridge, reads, { turns, addTurn, updateTurn, notice: setNotice });
  const list = imports.card;
  const latest = useRef({ bridge, settings, session, active, onBring, listening: speech.listening });
  useLayoutEffect(() => {
    latest.current = { bridge, settings, session, active, onBring, listening: speech.listening };
  });
  // "New conversation" puts what was said before it away: it isn't shown, and the model isn't told it. The record stays.
  const since = settings.since[bridge.projectId] ?? "";
  const shownTurns = useMemo(() => turns.filter((t) => !t.away), [turns]);
  const shownEarlier = useMemo(() => {
    // This visit's own turns are in the conversation already, so the record's copies of them are left out.
    const mine = new Set(turns.map((t) => t.serverId).filter(Boolean));
    return earlier.filter((e) => !mine.has(e.id) && !(since && Date.parse(e.at) <= Date.parse(since)));
  }, [earlier, since, turns]);
  const putAway = turns.length > shownTurns.length || (since !== "" && earlier.some((e) => Date.parse(e.at) <= Date.parse(since)));
  const pending = active && active.outcome === "suggested" && active.ops.some((o) => tierOf(o) === "confirm" || tierOf(o) === "caution" || tierOf(o) === "now") ? active : null;
  // The ticks live on the turn, so a save (which starts the editor afresh) keeps the items left out, out.
  const ticked = useMemo(() => pending?.ticked ?? [], [pending]);
  const setTicked = (next: boolean[]) => pending && updateTurn(pending.id, { ticked: next });
  const lastUndoable = useMemo(() => [...turns].reverse().find((t) => (t.outcome === "applied" || t.outcome === "done") && (t.patch || t.imported)) ?? null, [turns]);
  // A waiting today's date that this device's clock couldn't vouch for says so on its card.
  const unsure = pending?.todayUnsure === true;
  const ctx = useMemo(() => ({ doc: bridge.doc, points: bridge.points, ...(unsure ? { todaySure: false as const } : {}) }), [bridge.doc, bridge.points, unsure]);
  const changeOps = useMemo(() => (pending ? pending.ops.filter((o) => ["now", "confirm", "caution"].includes(tierOf(o))) : []), [pending]);

  // The sheet shows the change while it waits, with what it adds marked; "show the plan without it" compares.
  const shownOps = useMemo(() => changeOps.filter((_, i) => ticked[i] !== false), [changeOps, ticked]);
  useEffect(() => {
    bridge.setPreview(pending && !comparing && shownOps.length ? shownOps : null);
    // bridge methods are stable for a mounted editor; the preview follows the pending change and its ticks only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, comparing, shownOps]);

  /** Says a reply when spoken replies are on, never over an open microphone: listening stops first and starts again after. */
  const say = useCallback(
    (sentences: string[], lang: AssistLanguage, spoken: boolean, then?: () => void) => {
      if (latest.current.settings.speak && spoken && sentences.length && !voice.unavailable(lang)) {
        if (latest.current.listening) speech.abort();
        voice.speak(sentences, lang, then);
      } else then?.();
    },
    [speech, voice],
  );

  /** Live talk listens again after a reply, if the conversation is still open in live mode now. */
  const resumeLive = useCallback(() => {
    const { settings: s, session: c } = latest.current;
    if (s.mode === "live" && c.live) startRef.current();
  }, []);

  /**
   * A card is done with. Whatever the microphone was hearing meanwhile is dropped, so the screen and the microphone agree; in live talk
   * it opens again, unless the surveyor is turning to type.
   */
  const decided = (resume: boolean) => {
    if (latest.current.listening) speech.abort();
    dispatch({ type: "decided" });
    if (resume) resumeLive();
  };

  /**
   * After a failed turn in live talk: three in a row (often steady noise read as instructions) end the conversation rather than
   * keep sending fragments. Returns whether it ended.
   */
  const endLiveAfterFailures = () => {
    const c = latest.current.session;
    if (!c.live || c.failures + 1 < 3) return false;
    stopLiveRef.current();
    setNotice("Three instructions in a row didn't work, so live talk stopped. Push to talk may suit a noisy place better.");
    return true;
  };

  /** A new change, hand-over or question takes the place of one still waiting. An answer, or a look at the sheet, leaves it waiting. */
  const replaceWaiting = useCallback(() => {
    const w = latest.current.active;
    if (!w || w.outcome !== "suggested") return;
    decide(w, "discarded");
    updateTurn(w.id, { open: false, outcome: "discarded", message: "Replaced by your next message." });
  }, [updateTurn]);

  /** What came of a checked turn: views at once; layers, labels and paper at once with Undo; values wait in a card; tools are handed over. */
  const finish = useCallback(
    (words: string, method: "voice" | "typed", engine: Turn["engine"], raw: CheckedTurn, serverId: string | null) => {
      const bridge = latest.current.bridge;
      const settings = latest.current.settings;
      const lang = method === "voice" ? settings.lang : scriptOf(words);
      // Undo and redo run only from the surveyor's own word, read by the local rules, never from the model.
      const fromModelHistory = engine === "model" && raw.ops.some((o) => o.kind === "history");
      const checked: CheckedTurn = fromModelHistory ? { ...raw, ops: raw.ops.filter((o) => o.kind !== "history"), dropped: [...raw.dropped, { what: "Undo or redo", why: 'Say "undo" or "redo" on its own, or use Undo.' }] } : raw;
      const views = checked.ops.filter((o) => tierOf(o) === "view");
      // Undo and redo say what they did, or that there was nothing to take.
      let historyNote: string | null = null;
      for (const v of views) {
        if (v.kind === "view") bridge.view(v);
        else if (v.kind === "history") {
          const did = bridge.history(v.action);
          historyNote = v.action === "undo" ? (did ? 'Undone. Say "redo" to put it back.' : "There's nothing to undo.") : did ? "Redone." : "There's nothing to redo.";
        }
      }
      const changes = checked.ops.filter((o) => ["now", "confirm", "caution"].includes(tierOf(o)));
      // What waits is decided by tested rules (stage 363, proactive.ts): how the sheet looks changes at once, whoever read the
      // words; what the plan says waits for a press, but for today's date in a date nobody has filled in.
      // Today is this device's day: it goes in at once only when it is within two days of the server's, and waits with the date
      // shown when it isn't.
      const asksToday = changes.some((o) => o.kind === "field" && o.today === true);
      const todaySure = asksToday ? dayIsNear(localToday(), serverDay) : true;
      const needsLook = waitsForYou(changes, engine, { doc: bridge.doc, approved: bridge.approved && !bridge.dirty, todaySure });
      const answers = checked.ops.filter((o): o is Extract<PlanOp, { kind: "answer" }> => o.kind === "answer").map((o) => engineAnswer(o, answerInput(bridge)));
      const handoffs = checked.ops.filter((o) => tierOf(o) === "handoff");
      const base: Turn = { id: newId(), at: Date.now(), words, inputMethod: method, lang, engine, say: checked.say, ops: checked.ops, dropped: checked.dropped, question: checked.question, answers, ...(checked.explain ? { explain: checked.explain } : {}), outcome: "failed", patch: null, serverId, message: "", open: false };
      const spoken = method === "voice" || settings.mode === "live";
      if (changes.length && (needsLook || bridge.readOnly)) {
        setComparing(false);
        replaceWaiting();
        addTurn({ ...base, outcome: "suggested", open: true, ticked: changes.map(() => true), ...(asksToday && !todaySure ? { todayUnsure: true as const } : {}) });
        dispatch({ type: "result", phase: "suggested" });
        say([checked.say || `${changes.length === 1 ? "One change" : `${changes.length} changes`} to check.`, ...readBack(changes, { doc: bridge.doc, points: bridge.points, ...(asksToday && !todaySure ? { todaySure: false as const } : {}) })].filter(Boolean), lang, spoken, resumeLive);
        return;
      }
      if (changes.length) {
        const before = bridge.checksOf(bridge.doc);
        const r = bridge.apply(changes);
        if (!r.ok) {
          addTurn({ ...base, outcome: "failed", message: r.error });
          dispatch({ type: "failed", message: r.error });
          say([r.error], lang, spoken, resumeLive);
          return;
        }
        bridge.setMarks(r.touched);
        // What couldn't be done is said as it is, and never counted as done (stage 371): a piece with no line to turn along, a part left as it was.
        const notDone = new Set(r.skipped.flatMap((s) => (s.op === undefined ? [] : [s.op])));
        const made = changes.filter((_, i) => !notDone.has(i));
        const left = r.skipped.map((s) => `${s.what}: ${s.why}`);
        if (made.length === 0) {
          const why = left.join(" ");
          addTurn({ ...base, outcome: "failed", message: why });
          dispatch({ type: "failed", message: why });
          say([why], lang, spoken, resumeLive);
          return;
        }
        const done = made.map((o) => describeOp(o, ctx).text);
        const did = [done.join(". "), ...left].join(left.length ? ". " : "");
        // What came with the change is said too: a refusal ("approve it and hide the walls") or the engine's answer in its card.
        const refused = checked.cannot ? CANNOT[checked.cannot] : "";
        // What it did to the checks, said by code from the plan as the change leaves it.
        const after = aftermath(before, bridge.checksOf(r.doc));
        addTurn({ ...base, outcome: "done", patch: r.patch, message: did, changed: done, ...(after ? { after } : {}) });
        if (engine === "reader") recordLocal(bridge.projectId, base, made, updateTurn);
        else decide(base, "applied", made);
        dispatch({ type: "result", phase: answers.length ? "answered" : "applied" });
        if (refused) setNotice(refused);
        say([left.length ? "Done, but for a part of it." : "Done.", refused, checked.explain, ...answers.map((x) => x.speak)].filter(Boolean), lang, spoken, resumeLive);
        return;
      }
      if (handoffs.length) {
        replaceWaiting();
        addTurn({ ...base, outcome: "suggested", open: true });
        dispatch({ type: "result", phase: "handoff" });
        say([checked.say || "That opens in its own tool, to check first."], lang, spoken, resumeLive);
        return;
      }
      if (checked.question) {
        replaceWaiting();
        addTurn({ ...base, outcome: "asked", open: true });
        dispatch({ type: "result", phase: "asking" });
        say([checked.question.text], lang, spoken, resumeLive);
        return;
      }
      if (answers.length || checked.explain) {
        // A part of it that can't be done is said under the answer, not lost because the rest was answered.
        const refused = checked.cannot && checked.cannot !== "unclear" ? CANNOT[checked.cannot] : "";
        addTurn({ ...base, ...(checked.explain ? { say: "" } : {}), ...(refused ? { dropped: [...checked.dropped, { what: "The rest of what you asked", why: refused }] } : {}), outcome: "answered" });
        dispatch({ type: "result", phase: "answered" });
        say([checked.explain, ...answers.map((x) => x.speak), refused].filter(Boolean), lang, spoken, resumeLive);
        return;
      }
      if (views.length) {
        // The conversation says what moved, since on a phone the sheet may be out of sight.
        const shown = views.filter((v) => v.kind === "view");
        const note = [historyNote ?? (shown.length ? `${shown.map((o) => describeOp(o, ctx).text).join(". ")}.` : null), checked.cannot ? CANNOT[checked.cannot] : null].filter(Boolean).join(" ") || null;
        addTurn({ ...base, outcome: "done", open: false, message: note ?? "" });
        dispatch({ type: "result", phase: "applied" });
        resumeLive();
        return;
      }
      const why = checked.cannot ? CANNOT[checked.cannot] : checked.dropped.length ? `${checked.dropped[0]!.what}: ${checked.dropped[0]!.why}` : CANNOT.unclear;
      const then = checked.cannot ? THEN[checked.cannot] : checked.dropped.length ? undefined : THEN.unclear;
      addTurn({ ...base, outcome: "failed", message: why, ...(then ? { help: { points: [], presses: then } } : {}) });
      const ended = endLiveAfterFailures();
      dispatch({ type: "failed", message: why });
      say([why], lang, spoken, ended ? undefined : resumeLive);
    },
    [addTurn, ctx, dispatch, replaceWaiting, resumeLive, say, serverDay, updateTurn],
  );

  const control = useCallback(
    (c: NonNullable<ReturnType<typeof readCommand>> & { kind: "control" }, words: string, method: "voice" | "typed") => {
      const close = (id: string, outcome: Turn["outcome"]) => updateTurn(id, { open: false, outcome });
      if (c.control === "apply") {
        if (pending) applyTurn(pending);
        else if (list && !bridge.readOnly) {
          list.put();
          decided(true);
        } else if (filesTurn && files) {
          if (files.blocked) setNotice(files.blocked);
          else files.update();
          decided(true);
        } else {
          setNotice("Nothing is waiting to be applied.");
          dispatch({ type: "result", phase: "applied" });
          resumeLive();
        }
      } else if (c.control === "discard") {
        if (active?.outcome === "suggested") decide(active, "discarded");
        if (!active && list) list.later();
        if (!active && !list && filesTurn && !files?.pending) laterFiles();
        if (active) close(active.id, active.outcome === "suggested" ? "discarded" : active.outcome);
        bridge.setPreview(null);
        decided(true);
      } else if (c.control === "stop") {
        stopLive();
      } else if (c.control === "goto" && c.step) {
        // Going to another step ends the conversation here.
        stopLive();
        bridge.goto(c.step);
      } else {
        if (c.control === "save") bridge.save();
        dispatch({ type: "result", phase: "applied" });
        if (c.control === "readback") {
          const lines = pending ? readBack(changeOps, ctx) : [];
          if (lines.length && !voice.unavailable(settings.lang)) {
            if (latest.current.listening) speech.abort();
            voice.speak(lines, settings.lang, resumeLive);
            return;
          }
          setNotice(lines.length ? "This device can't read it back; the values are above." : "Nothing to read back.");
        }
        resumeLive();
      }
      if (c.control === "stop" || c.control === "goto") dispatch({ type: "result", phase: "applied" });
      void words;
      void method;
    },
    // applyTurn, decided and stopLive are declared below and read through the latest closure on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, pending, list, files, filesTurn, changeOps, ctx, settings.lang, voice, speech, resumeLive],
  );

  /**
   * The assistant answering for itself (stage 369): a hello, what it can do, how to give it a file, and "print it", which presses Print
   * as the surveyor's own key or press. Nothing is sent, nothing waiting is put away, and an answer being worked out carries on.
   */
  const answerSelf = (ask: HelpAsk, words: string, method: "voice" | "typed") => {
    const b = latest.current.bridge;
    if (latest.current.listening) speech.abort();
    voice.cancel();
    setNotice(null);
    setView("talk");
    setText("");
    const open = b.plan.findings.filter((f) => f.blocks.includes("export"));
    const nothing = printsAs(open) === "nothing";
    // A browser opens a print window only while it handles the person's own press, so spoken words get the button to press instead.
    const went = nothing || ask.how || method !== "typed" ? null : ask.kind === "print" ? startPrint() : ask.kind === "download" ? startDownload() : null;
    const reply = helpReply(ask, { points: b.points.length, lots: b.doc.lots.length, open: open.length, nothing, waiting: Boolean(latest.current.active || list || filesTurn), noFiles: files || reads ? null : (b.readOnly ?? "This page can't take files."), pressed: went === "pressed", busy: went === "busy" });
    addTurn(bareTurn({ id: newId(), at: Date.now(), words, inputMethod: method, lang: "en", outcome: "answered", say: reply.say, ...(reply.points.length || reply.presses.length ? { help: { points: reply.points, presses: reply.presses } } : {}) }));
    if (!sendingNow.current) dispatch({ type: "decided" });
    // Listening again would stop an answer still being worked out: it opens the microphone itself when it comes.
    say([reply.say], "en", method === "voice" || latest.current.settings.mode === "live", sendingNow.current ? undefined : resumeLive);
  };

  /** Sends an instruction. */
  const run = useCallback(
    async (words: string, method: "voice" | "typed", answering = false) => {
      const said = words.trim();
      // With an old plan's scans beside them the words are about those, and the scans alone are enough (stage 366). Words that call the
      // photo a sketch send it on as one (stage 369).
      if (reads && files && !reads.preparing && reads.scans.length > 0 && reads.scans.every((s) => s.file && !s.pdf) && saysSketch(said)) {
        setText("");
        giveScansAs("sketch", said);
        return;
      }
      // Words about how the scan is lettered: its letters are measured in the lettering styles, and nothing it says is read (stage 371).
      if (reads && !reads.preparing && reads.scans.length > 0 && saysLettering(said)) {
        const given = reads.scans.flatMap((s) => (s.file ? [s.file] : []));
        if (latest.current.listening) speech.abort();
        voice.cancel();
        setText("");
        const reply = "I opened the lettering styles with your scan. Press Measure its lettering there: it's shown on the sheet before anything is used.";
        addTurn(bareTurn({ id: newId(), at: Date.now(), words: said, inputMethod: method, lang: "en", outcome: "answered", say: reply }));
        reads.clear();
        dispatch({ type: "decided" });
        if (latest.current.session.live) stopLive();
        latest.current.bridge.openLettering("learn", "", given);
        return;
      }
      if (reads && (reads.scans.length > 0 || reads.preparing)) {
        if (latest.current.listening) speech.abort();
        voice.cancel();
        setNotice(null);
        setView("talk");
        setText(imports.send(said, method) ? "" : said);
        dispatch({ type: "decided" });
        resumeLive();
        return;
      }
      if (!said) return;
      // An answer to an open question carries on the instruction that raised it, unless it's an instruction of its own. "Yes" and
      // "no" answer the question, rather than apply or discard nothing.
      const asked = active?.open && active.outcome === "asked" ? active : null;
      const alone = readCommand(said);
      // "OK" to a question is an answer to it; every other thing said to the assistant itself is answered by it, at once.
      const own = answering ? null : helpAsked(said);
      if (own && !(asked && own.kind === "fine") && (own.kind === "print" || own.kind === "download" || !alone || (own.kind === "bye" && !latest.current.session.live))) {
        if (own.kind === "files" && imports.said(said, method)) {
          setText("");
          dispatch({ type: "decided" });
          resumeLive();
        } else answerSelf(own, said, method);
        return;
      }
      const yesNo = alone?.kind === "control" && (alone.control === "apply" || alone.control === "discard");
      // A whole instruction about the lettering answers for itself: the choices under its questions are ones.
      const whole = alone?.kind === "output" && alone.output.ops.length > 0 && alone.output.ops.every((o) => o.op.endsWith("_lettering"));
      const combined = asked && !whole && (answering || !alone || yesNo) ? `${asked.words.replace(/[.\s]+$/, "")}. ${said}` : said;
      const instruction = combined.length <= 2_000 ? combined : said;
      // A newer instruction replaces one still being worked out: its reply never lands on top of this one. Anything the microphone
      // is hearing meanwhile (a tap on an answer while listening) is dropped too.
      inFlight.current?.abort();
      inFlight.current = null;
      const replaced = sendingNow.current;
      if (replaced) {
        showSending(null);
        addTurn({ id: replaced.id, at: replaced.at, words: replaced.words, inputMethod: replaced.method, lang: settings.lang, engine: "model", say: "", ops: [], dropped: [], question: null, answers: [], outcome: "discarded", patch: null, serverId: null, message: "Set aside for your next message.", open: false });
      }
      if (latest.current.listening) speech.abort();
      voice.cancel();
      bridge.setMarks([]);
      setNotice(null);
      setView("talk");
      // Sending something is activity: live talk's minute of silence starts again.
      if (latest.current.session.live) {
        window.clearTimeout(silenceTimer.current);
        silenceTimer.current = window.setTimeout(() => stopLiveRef.current(), 60_000);
      }
      if (active?.open && active.outcome !== "suggested") updateTurn(active.id, { open: false });
      dispatch({ type: "edit", text: instruction });
      dispatch({ type: "send" });
      const read = instruction === said ? alone : readCommand(instruction);
      // A request about an old plan has its own ways (ask.ts). It is only looked for where the local rules found nothing to do, or only a
      // question to answer, so it never takes the place of a change they know.
      const answersOnly = read?.kind === "output" && read.output.ops.length > 0 && read.output.ops.every((o) => o.op === "answer");
      if (instruction === said && (!read || answersOnly) && imports.said(said, method)) {
        setText("");
        dispatch({ type: "decided" });
        resumeLive();
        return;
      }
      if (read?.kind === "control") {
        control(read, instruction, method);
        setText("");
        return;
      }
      const told = recent(shownTurns, shownEarlier);
      const context = assistContext({ doc: bridge.doc, points: bridge.points, selection: bridge.selection, recent: told, step: "plan" });
      const today = localToday();
      const check = (output: AssistOutput) => checkTurn({ instruction, output, doc: bridge.doc, points: bridge.points, selection: bridge.selection, refs: context.refs, inputMethod: method, today, styles: bridge.styles });
      setText("");
      if (read?.kind === "output") {
        finish(instruction, method, "reader", check(read.output), null);
        return;
      }
      const failed = (why: string, engine: Turn["engine"]) => {
        addTurn({ id: newId(), at: Date.now(), words: instruction, inputMethod: method, lang: settings.lang, engine, say: "", ops: [], dropped: [], question: null, answers: [], outcome: "failed", patch: null, serverId: null, message: why, open: false });
        const ended = endLiveAfterFailures();
        dispatch({ type: "failed", message: why });
        say([why], settings.lang, method === "voice" || latest.current.settings.mode === "live", ended ? undefined : resumeLive);
      };
      if (bridge.aiOff) {
        failed(`${bridge.aiOff} Without AI the assistant still zooms, shows and hides layers, sets the paper and scale, moves labels, changes the lettering, makes lots from picked points, and answers the area, the checks and what's missing.`, "reader");
        return;
      }
      const ac = new AbortController();
      inFlight.current = ac;
      const mine: Sending = { id: newId(), words: instruction, method, at: Date.now() };
      showSending(mine);
      const timeout = window.setTimeout(() => ac.abort("timeout"), 15_000);
      try {
        const res = await fetch(`/app/survey/${bridge.projectId}/assist`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ words: instruction, lang: method === "voice" ? settings.lang : scriptOf(instruction), inputMethod: method, document: bridge.doc, selection: bridge.selection, recent: told, today, styles: bridge.styles.slice(0, 40), facts: factsOf(bridge) }),
          signal: ac.signal,
        });
        const body = (await res.json().catch(() => null)) as { ok: true; turnId: string; output: AssistOutput } | { ok: false; message: string } | null;
        if (ac.signal.aborted) {
          // The time ran out while the answer was being read: said like any other timeout.
          if (ac.signal.reason === "timeout") failed("The assistant took too long, so it was stopped. Try again, or say it more simply.", "model");
          return;
        }
        if (!body || !body.ok) {
          failed(body && !body.ok ? body.message : "The assistant didn't answer. Try again, or use the tools on the Lots and Plan steps.", "model");
          return;
        }
        // Checked again against the plan as it is now, edits made while waiting included; "these points" are still the ones picked
        // when it was said.
        // The model's refs (L1, P:12) are the ones it was sent; they name items by id, so an item removed meanwhile is left out.
        const now = latest.current.bridge;
        finish(instruction, method, "model", checkTurn({ instruction, output: body.output, doc: now.doc, points: now.points, selection: bridge.selection, refs: context.refs, inputMethod: method, today, styles: now.styles }), body.turnId);
      } catch {
        if (ac.signal.reason === "timeout") failed("The assistant took too long, so it was stopped and nothing was charged. Try again, or say it more simply.", "model");
        else if (!ac.signal.aborted) failed("The answer didn't arrive: the connection may have dropped. Try again.", "model");
        // Otherwise it was stopped on purpose (Stop, the microphone, a newer instruction, leaving the page), and that already said so.
      } finally {
        window.clearTimeout(timeout);
        if (inFlight.current === ac) inFlight.current = null;
        if (sendingNow.current?.id === mine.id) showSending(null);
      }
    },
    // answerSelf and giveScansAs are read through the latest closure on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, addTurn, bridge, control, dispatch, files, filesTurn, finish, imports, reads, resumeLive, say, settings.lang, showSending, shownEarlier, shownTurns, speech, updateTurn, voice],
  );
  useEffect(() => {
    runRef.current = (w, m) => void run(w, m);
  }, [run]);

  function applyTurn(t: Turn) {
    const b = latest.current.bridge;
    const ops = changeOps.filter((_, i) => ticked[i] !== false);
    const before = b.checksOf(b.doc);
    const r = b.apply(ops);
    b.setPreview(null);
    if (!r.ok) {
      updateTurn(t.id, { open: false, outcome: "failed", message: r.error });
      decided(true);
      return;
    }
    b.setMarks(r.touched);
    decide(t, "applied", ops);
    if (t.engine === "reader") recordLocal(b.projectId, t, ops, updateTurn);
    const skipped = r.skipped.length ? ` ${r.skipped.map((s) => `${s.what}: ${s.why}`).join(" ")}` : "";
    const after = aftermath(before, b.checksOf(r.doc));
    updateTurn(t.id, { open: false, outcome: "applied", patch: r.patch, message: `${ops.length === 1 ? "One change" : `${ops.length} changes`} applied.${skipped}`, changed: ops.map((o) => describeOp(o, ctx).text), ...(after ? { after } : {}) });
    decided(false);
    // The reply is spoken with the microphone closed, then live talk listens again.
    say(["Applied."], t.lang, t.inputMethod === "voice" || settings.mode === "live", resumeLive);
  }

  function takeBack(t: Turn) {
    if (t.imported) {
      imports.takeBack(t);
      setNotice("Taken back.");
      return;
    }
    if (!t.patch) return;
    const r = bridge.revert(t.patch);
    if (r.ok) {
      if (t.outcome === "applied" || t.outcome === "done") decide(t, "reverted");
      updateTurn(t.id, { outcome: "reverted", message: "Taken back." });
      setNotice("Taken back.");
    } else setNotice(`It can't be taken back: ${r.changedSince.join(", ")} changed since. Undo by hand, or change it again.`);
  }

  // ---- Listening ----------------------------------------------------------------------------------------------------------------
  const clearTimers = () => {
    window.clearTimeout(pauseTimer.current);
    window.clearTimeout(countdownTimer.current);
    window.clearTimeout(tailTimer.current);
    window.clearTimeout(restartTimer.current);
  };

  const onHeard = useCallback(
    (words: string) => {
      clearTimers();
      const w = words.trim();
      if (!w) {
        dispatch({ type: "no_speech" });
        // Live talk listens again after a silence, but a recogniser that keeps ending at once with nothing heard stops it, rather
        // than flicker on and off.
        if (latest.current.settings.mode === "live" && latest.current.session.live) {
          emptyRuns.current++;
          if (emptyRuns.current >= 4) {
            stopLiveRef.current();
            setNotice("Nothing was heard for a while, so live talk stopped. Tap the microphone to start again.");
            return;
          }
          restartTimer.current = window.setTimeout(() => startRef.current(), 150);
        }
        return;
      }
      emptyRuns.current = 0;
      const hold = settings.review || ambiguousNumbers(w);
      dispatch({ type: "final", text: w, review: settings.review });
      setText(w);
      if (hold) {
        window.setTimeout(() => input.current?.focus(), 0);
        return;
      }
      if (settings.mode === "live") {
        countdownTimer.current = window.setTimeout(() => {
          dispatch({ type: "countdown_done" });
          runRef.current(w, "voice");
        }, 900);
        return;
      }
      runRef.current(w, "voice");
    },
    [dispatch, settings.mode, settings.review],
  );

  const startListening = useCallback(() => {
    if (!availability.ok) return;
    if (!settings.privacyNoted) {
      setPrivacy(true);
      return;
    }
    voice.cancel();
    inFlight.current?.abort();
    inFlight.current = null;
    if (sendingNow.current) showSending(null);
    clearTimers();
    setText("");
    setView("talk");
    dispatch({ type: "edit", text: "" });
    dispatch({ type: "listen", live: settings.mode === "live" });
    // A new live conversation starts its minute of silence; listening again after a reply carries the same one on.
    if (settings.mode === "live" && silenceTimer.current === undefined) silenceTimer.current = window.setTimeout(() => stopLiveRef.current(), 60_000);
    speech.start({
      lang: availability.tag,
      continuous: true,
      processLocally: availability.where === "device" && onDeviceTag !== null,
      phrases: SURVEY_PHRASES,
      onWords: (w) => {
        dispatch({ type: "interim", text: w });
        if (latest.current.settings.mode === "live") {
          window.clearTimeout(pauseTimer.current);
          window.clearTimeout(silenceTimer.current);
          silenceTimer.current = window.setTimeout(() => stopLiveRef.current(), 60_000);
          pauseTimer.current = window.setTimeout(() => speech.stop(), latest.current.settings.pauseMs);
        }
      },
      onFinal: (w) => onHeard(w),
      onError: (code) => {
        // The recogniser has ended without sending anything; a live conversation ends with it.
        // On the computer, "not supported" means Chrome no longer has English downloaded.
        const msg =
          code === "language-not-supported" && latest.current.settings.lang === "en" && latest.current.settings.onDeviceTag
            ? "English isn't downloaded for this computer any more. Download it again in the assistant's settings, or switch off hearing on this computer."
            : speechErrorMessage(code, languageOf(latest.current.settings.lang).name);
        clearTimers();
        window.clearTimeout(silenceTimer.current);
        silenceTimer.current = undefined;
        emptyRuns.current = 0;
        dispatch({ type: "cancel" });
        if (msg) setNotice(msg);
      },
    });
  }, [availability, dispatch, onDeviceTag, onHeard, settings.mode, settings.privacyNoted, showSending, speech, voice]);
  useEffect(() => {
    startRef.current = startListening;
  }, [startListening]);

  function stopLive() {
    clearTimers();
    window.clearTimeout(silenceTimer.current);
    silenceTimer.current = undefined;
    emptyRuns.current = 0;
    holding.current = false;
    speech.abort();
    dispatch({ type: "stop_live" });
  }
  const stopLiveRef = useRef(stopLive);
  useLayoutEffect(() => {
    stopLiveRef.current = stopLive;
  });

  /** Stops everything at once: listening, a turn in flight, speech, the countdown and the tail after a release. */
  const cancelAll = useCallback(() => {
    clearTimers();
    window.clearTimeout(silenceTimer.current);
    silenceTimer.current = undefined;
    emptyRuns.current = 0;
    holding.current = false;
    speech.abort();
    inFlight.current?.abort();
    inFlight.current = null;
    voice.cancel();
    dispatch({ type: "cancel" });
    // Stopping a message that was being worked out gives its words back, unless something else has been written meanwhile.
    const stopped = sendingNow.current;
    if (stopped) {
      showSending(null);
      setText((now) => (now.trim() ? now : stopped.words));
    }
  }, [dispatch, showSending, speech, voice]);

  // Leaving (another step, or the editor starting afresh after a save) stops every timer and any turn in flight. A live conversation
  // carries on in the new editor; anything half-heard in push to talk is dropped.
  useEffect(() => {
    const s = latest.current.session;
    // A save while an answer was being worked out sets the answer aside, and says so (the conversation's own message, shown in the
    // status line).
    if (s.phase === "working") dispatch({ type: "failed", message: "The plan was saved while the assistant was working, so its answer was set aside. Say it again if you still want it." });
    // Only a save brings the editor straight back; coming back to the step later starts quiet.
    else if (s.live && Date.now() - leftAt < 5_000) startRef.current();
    else if (s.live) dispatch({ type: "stop_live" });
    else if (s.phase === "listening" || s.phase === "countdown") dispatch({ type: "cancel" });
    return () => {
      leftAt = Date.now();
      for (const t of [pauseTimer, countdownTimer, silenceTimer, tailTimer, restartTimer]) window.clearTimeout(t.current);
      inFlight.current?.abort("unmount");
      inFlight.current = null;
    };
    // Once per editor: on mount and unmount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push to talk: hold and let go to send, or tap to start and tap again to send. Hold Space on the sheet too.
  const micDown = () => {
    if (session.phase === "listening") {
      if (session.live) stopLive();
      else speech.stop();
      return;
    }
    pressedAt.current = Date.now();
    holding.current = true;
    startListening();
  };
  const micUp = () => {
    if (!holding.current) return;
    holding.current = false;
    // A hold (not a tap) ends on release, with a short tail so the last word isn't cut off. Esc in the tail drops it all.
    if (settings.mode === "push" && Date.now() - pressedAt.current > 350) tailTimer.current = window.setTimeout(() => speech.stop(), 400);
  };
  useEffect(() => {
    const onCanvas = () => (document.activeElement as HTMLElement | null)?.dataset?.planCanvas === "true";
    const down = (e: globalThis.KeyboardEvent) => {
      // While Space is held to talk, its repeats mustn't scroll the page away from the sheet.
      if (e.code === "Space" && e.repeat && holding.current) e.preventDefault();
      else if (e.code === "Space" && !e.repeat && onCanvas() && settings.mode === "push" && !latest.current.listening) {
        e.preventDefault();
        pressedAt.current = Date.now();
        holding.current = true;
        // Held on the sheet while the plan's tools are shown: the conversation comes forward, so the words are seen as they are heard.
        latest.current.onBring();
        startRef.current();
      } else if (e.key === "Escape") {
        // Esc stops the assistant only when it's doing something; otherwise it's left to the sheet (clearing the selection).
        const { session: c, listening: l } = latest.current;
        if (l || c.live || c.phase === "working" || c.phase === "countdown" || voice.speaking) cancelAll();
      }
    };
    // Letting go of Space sends wherever the focus has moved meanwhile, so a hold never sticks on.
    const up = (e: globalThis.KeyboardEvent) => {
      if (e.code === "Space" && holding.current) {
        holding.current = false;
        tailTimer.current = window.setTimeout(() => speech.stop(), 400);
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [cancelAll, settings.mode, speech, voice.speaking]);

  // Live talk resumes after a spoken reply ends; a pause or tap during the countdown keeps the words to edit.
  const onType = (v: string) => {
    if (session.phase === "countdown") window.clearTimeout(countdownTimer.current);
    setText(v);
    dispatch({ type: "edit", text: v });
  };
  /** Tapping the words during the countdown keeps them to edit, as the status line says. */
  const keepWords = () => {
    if (session.phase !== "countdown") return;
    window.clearTimeout(countdownTimer.current);
    dispatch({ type: "edit", text });
  };
  /** Turning to type ends live talk, so the words aren't overwritten by the next ones heard. */
  const toTyping = (words: string) => {
    if (session.live) stopLive();
    setView("talk");
    setText(words);
    dispatch({ type: "edit", text: words });
    window.setTimeout(() => {
      const el = input.current;
      el?.focus();
      el?.setSelectionRange(words.length, words.length);
    }, 0);
  };
  const send = () => void run(text, session.phase === "heard" ? "voice" : "typed");
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    const asks = e.ctrlKey || e.metaKey || (settings.enterSends && !e.shiftKey);
    if (!asks) return;
    e.preventDefault();
    send();
  };

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 7_000);
    return () => window.clearTimeout(t);
  }, [notice]);

  // ---- The voice mode: a radio group, with arrows moving between the two (one tab stop) ----------------------------------------------
  const chooseMode = (m: "push" | "live") => {
    if (m === settings.mode) return;
    // Changing how you talk ends whatever was being heard, and a live conversation.
    if (session.phase === "listening" || session.live) cancelAll();
    setSettings({ mode: m });
    dispatch({ type: "mode", mode: m });
  };

  // ---- The ready messages and the settings take the conversation's place; Esc or their button closes them, and the focus goes back ---
  const viewRef = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const openView = (v: "ready" | "settings", button: HTMLButtonElement) => {
    opener.current = button;
    setView(v);
    window.setTimeout(() => {
      const el = viewRef.current;
      el?.closest("[data-assist-view]")?.scrollTo({ top: 0 });
      el?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    }, 0);
  };
  const closeView = (refocus: boolean) => {
    setView("talk");
    if (refocus) opener.current?.focus();
  };

  // ---- What it shows -------------------------------------------------------------------------------------------------------------
  const phase = session.phase;
  const listening = phase === "listening";
  const handoff = active && active.outcome === "suggested" && !pending ? (active.ops.find((o) => tierOf(o) === "handoff") as DivideOp | MeasureOp | LetteringOp | undefined) : undefined;
  const asking = !pending && !handoff && active?.outcome === "asked" && active.question ? active : null;
  const waitingId = active && (pending || handoff || asking) ? active.id : null;
  const working = phase === "working" || sending !== null;
  const readingPlan = reads?.reading ?? null;
  const importId = list?.turn.id ?? null;
  const filesId = filesTurn?.id ?? null;
  const core: VoiceCoreState = listening ? "listening" : working || readingPlan || files?.pending || phase === "countdown" ? "working" : waitingId || importId || filesId || phase === "heard" ? "waiting" : phase === "failed" ? "failed" : phase === "applied" ? "done" : "idle";
  const langName = languageOf(settings.lang).name;
  // Beside the mark, what it's doing in two or three words.
  const now = listening ? `Listening in ${langName}` : phase === "countdown" ? "About to send" : working ? "Working it out" : readingPlan ? "Reading the old plan" : files?.pending ? "Adding your files" : phase === "heard" ? "Check your words" : waitingId || importId || filesId ? "Waiting for you" : bridge.aiOff ? "AI is off here" : "Ready";
  // Above the box, what to do next or why something wasn't done, only while there is something to say.
  const hint = listening
    ? settings.mode === "live"
      ? "Pause to send. Say “stop listening” to end."
      : "Let go, or tap again, to send."
    : phase === "countdown"
      ? "Sending. Tap the words to keep them and edit."
      : phase === "heard"
        ? "Check the words, then send. Numbers that could be read two ways are held for you."
        : notice
          ? notice
          : phase === "failed" && session.failures >= 3
            ? "Typing the values on the Lots step, or in Plan tools, may be quicker for this one."
            : null;
  const describedChanges = useMemo(() => describeTurn(changeOps, ctx), [changeOps, ctx]);
  // What the assistant brings up by itself (stage 363): worked out from the plan by tested rules, and put away for the visit by a press.
  const told = turns.at(-1)?.report !== undefined && turns.at(-1)?.reportOf === bridge.doc;
  const prompts = useMemo(
    () => whatNext({ doc: bridge.doc, points: bridge.points, findings: bridge.plan.findings, transfer: bridge.plan.transfer ?? null, approved: bridge.approved && !bridge.dirty, readOnly: Boolean(bridge.readOnly), raisedByEdits: bridge.before ? checksSince(bridge.before.findings, bridge.plan.findings).raised.length : 0 })
        .filter((p) => !a.dismissed.includes(p.id))
        // The report just above says these already, for the plan as it is.
        .filter((p) => !(told && (p.id.startsWith("old-plan:") || p.id.startsWith("changes:")))),
    [told, bridge.doc, bridge.points, bridge.plan, bridge.approved, bridge.dirty, bridge.readOnly, bridge.before, a.dismissed],
  );
  const ready = useMemo(() => readyMessages({ doc: bridge.doc, oldPlan: Boolean(bridge.plan.transfer), canReadOld: reads !== null, approved: bridge.approved && !bridge.dirty, readOnly: Boolean(bridge.readOnly) }), [bridge.doc, bridge.plan, bridge.approved, bridge.dirty, bridge.readOnly, reads]);
  // Nothing is being heard, worked out or waited for, so there is room to bring something up.
  const quiet = !waitingId && !importId && !filesId && !readingPlan && !privacy && !listening && !working && phase !== "countdown" && phase !== "heard";
  // Print from an answer presses the Plan step's own Print control (stage 362), which saves first and lists what stops the print. It
  // is called straight from the press: a browser opens a print window only while it is handling the person's own press.
  const act = (what: "print") => {
    if (what === "print") pressed(startPrint(), "Print");
  };
  const pressed = (went: ReturnType<typeof startPrint>, name: string) => {
    if (went === "busy") setNotice(STILL_READYING);
    else if (!went) setNotice(`${name} is on the Plan step's toolbar, above the sheet.`);
  };
  const pressHelp = (press: HelpPress, from: HTMLButtonElement) => {
    if (press === "add_file") chooseFiles();
    else if (press === "ready") openView("ready", from);
    else if (press === "export") bridge.goto("export");
    else if (press === "print") act("print");
    else pressed(startDownload(), "Download PDF");
  };
  const choose = (p: NextPrompt, c: NextChoice) => {
    if ("go" in c) return bridge.goto(c.go, c.hash);
    a.dismiss(p.id);
    // A press on an answer is the surveyor's own instruction: it goes through the same rules and checks as typed words.
    if ("send" in c) void run(c.send, "typed");
  };
  // Keeping a message of their own as a ready message, or letting it go.
  const isKept = (words: string) => settings.kept.some((k) => k.toLowerCase() === words.trim().toLowerCase());
  const toggleKept = (words: string) => {
    if (isKept(words)) {
      setSettings({ kept: settings.kept.filter((k) => k.toLowerCase() !== words.trim().toLowerCase()) });
      setNotice("It's no longer one of your ready messages.");
      return;
    }
    const next = keepMessage(settings.kept, words);
    if (next) setSettings({ kept: next });
    setNotice(next ? "Kept on this device. Find it under the + button." : `This device keeps ${KEPT_MOST} ready messages. Remove one under the + button first.`);
  };
  // Reading a reply aloud, in the device's own voice for the language the reply is written in.
  const readLang = (t: Turn): AssistLanguage => scriptOf(replySpoken(t).join(" "));
  const reading = voice.speaking ? readingId : null;
  const readAloud = (t: Turn) => {
    if (reading === t.id) return voice.cancel();
    if (latest.current.listening) cancelAll();
    setReadingId(t.id);
    voice.speak(replySpoken(t), readLang(t), () => setReadingId(null));
  };
  const empty = shownTurns.length === 0 && shownEarlier.length === 0 && !sending && !readingPlan;
  // The conversation keeps its newest entry in sight; one that hasn't started opens at its top, and so does an entry taller than the
  // area (an old plan's list), once, so going through it never moves it.
  const threadRef = useRef<HTMLDivElement>(null);
  const newest = shownTurns.length ? shownTurns[shownTurns.length - 1]!.id : "";
  const newestOutcome = shownTurns.length ? shownTurns[shownTurns.length - 1]!.outcome : "";
  // Once they're talking, what it brings up by itself waits in one line over the box, so a reply is never pushed out of sight by it
  // (stage 369). "Show" opens it until the next message. That nothing is left to do is worth saying only before the first.
  const [unfoldedAt, setUnfoldedAt] = useState<string | null>(null);
  const begun = shownTurns.length > 0;
  const unfolded = !begun || unfoldedAt === newest;
  const raised = begun ? prompts.filter((p) => p.id !== "ready" && p.id !== "ready:approved") : prompts;
  const openedAt = useRef("");
  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    if (begun && unfoldedAt === newest) {
      el.scrollTop = el.scrollHeight;
      return;
    }
    const last = newest && !sending?.id && !readingPlan?.id ? el.querySelector<HTMLElement>(`[data-turn="${newest}"]`) : null;
    if (last && last.offsetHeight > el.clientHeight - 24) {
      const at = `${newest}:${newestOutcome}`;
      if (openedAt.current !== at) el.scrollTop += last.getBoundingClientRect().top - el.getBoundingClientRect().top - 12;
      openedAt.current = at;
      return;
    }
    el.scrollTop = empty && !waitingId && !privacy ? 0 : el.scrollHeight;
  }, [view, empty, waitingId, newest, newestOutcome, sending?.id, readingPlan?.id, active?.id, active?.outcome, quiet, phase, privacy, prompts.length, begun, unfoldedAt, files?.items.length]);
  // What came of a press on the files card stands under its buttons, so the card's foot is brought into view.
  const filesSaid = files?.error?.message ?? (files?.pending ? "pending" : "");
  useEffect(() => {
    const el = threadRef.current;
    const card = filesSaid && view === "talk" ? el?.querySelector("[data-files]") : null;
    if (el && card) el.scrollTop += Math.max(0, card.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom + 12);
  }, [filesSaid, view]);
  // Going full screen moves the conversation to another frame, and the browser then forgets where it was read to. It's put back.
  useEffect(() => {
    const el = threadRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const place = { end: el.scrollHeight - el.scrollTop - el.clientHeight < 24, top: el.scrollTop };
    const read = () => {
      if (el.clientHeight === 0) return;
      place.end = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      place.top = el.scrollTop;
    };
    const sized = new ResizeObserver(() => {
      if (el.clientHeight === 0) return;
      el.scrollTop = place.end ? el.scrollHeight : place.top;
    });
    el.addEventListener("scroll", read, { passive: true });
    sized.observe(el);
    return () => {
      el.removeEventListener("scroll", read);
      sized.disconnect();
    };
  }, [view]);

  // The card that waits sits where its own message is, so an answer asked for meanwhile is still the newest thing in the conversation.
  const waitingCard = pending ? (
    <ChangeCard
      words={pending.words}
      say={pending.say}
      ops={changeOps}
      described={describedChanges}
      ticked={changeOps.map((_, i) => ticked[i] !== false)}
      onTick={(i, on) => setTicked(Object.assign(changeOps.map((_, j) => ticked[j] !== false), { [i]: on }))}
      dropped={pending.dropped}
      approvedVersion={bridge.approved && !bridge.dirty}
      comparing={comparing}
      onCompare={setComparing}
      onSheet={onSheet}
      onApply={() => applyTurn(pending)}
      onEdit={() => {
        decide(pending, "discarded");
        updateTurn(pending.id, { open: false, outcome: "discarded", message: "Changed the words." });
        bridge.setPreview(null);
        decided(false);
        toTyping(pending.words);
      }}
      onDiscard={() => {
        decide(pending, "discarded");
        updateTurn(pending.id, { open: false, outcome: "discarded" });
        bridge.setPreview(null);
        decided(true);
      }}
      readOnly={bridge.readOnly}
    />
  ) : handoff && active ? (
    <HandoffCard
      words={active.words}
      described={describeOp(handoff, ctx)}
      action={handoff.kind === "letter_open" ? (handoff.what === "learn" ? "Choose the old plan" : "Save the style") : handoff.kind === "divide" ? "Open the divide panel" : bridge.dirty ? "Save, then open the table" : "Open the table"}
      why={handoff.kind === "letter_open" ? (handoff.what === "learn" ? "Only how its words look is taken: no figure, name or date of it goes on this plan." : "It opens on the Text tab, with the name to check.") : handoff.kind === "divide" ? "The divide panel shows the dividing lines and every share's area before anything is kept. New corners stay on paper until they're pegged." : "Measurements go into the plan only through the Import step's table, where you check every value and confirm the units and grid."}
      onOpen={() => {
        updateTurn(active.id, { open: false, outcome: "handed_off" });
        // The tool takes over: the conversation ends here.
        if (session.live) stopLive();
        decided(false);
        if (handoff.kind === "letter_open") bridge.openLettering(handoff.what, handoff.name);
        else if (handoff.kind === "divide") bridge.openDivide(handoff);
        else bridge.openEntry(handoff);
      }}
      onDismiss={() => {
        updateTurn(active.id, { open: false, outcome: "discarded" });
        decided(true);
      }}
    />
  ) : asking ? (
    <QuestionCard
      question={asking.question!}
      onChoose={(c) => void run(c, "typed", true)}
      onDismiss={() => {
        updateTurn(asking.id, { open: false });
        decided(true);
      }}
    />
  ) : null;
  const still =
    waitingId && waitingId !== newest
      ? { at: "[data-waiting]", says: asking ? "A question still waits for your answer." : "A change still waits for you." }
      : importId && importId !== newest
        ? { at: "[data-import]", says: "The old plan's list still waits for you." }
        : filesId && filesId !== newest
          ? { at: "[data-files]", says: files?.pending ? "Your files are being added." : "Your files still wait to be added." }
          : null;
  const showWaiting = (at: string) => {
    const el = threadRef.current;
    const card = el?.querySelector(at);
    if (el && card) el.scrollTop += card.getBoundingClientRect().top - el.getBoundingClientRect().top - 12;
  };

  // The list with the two plans beside it, on the whole screen: open for one list at a time, so the next one starts in its place here.
  const [wideFor, setWideFor] = useState<string | null>(null);
  const [look, setLook] = useState<Look | null>(null);
  const importProps: ImportCardProps | null =
    list && reads
      ? {
          projectId: bridge.projectId,
          names: reads.inHand!.raw.sources.map((s) => s.name),
          plan: list.plan,
          choice: list.choice,
          onChoice: list.setChoice,
          groups: reads.inHand!.groups,
          onAll: list.showAll,
          onAs: list.setAs,
          urls: reads.urls,
          scansKept: reads.inHand!.scansKept,
          comparing: list.comparing,
          onCompare: list.setComparing,
          onSheet,
          onWide: () => {
            setLook(null);
            setWideFor(list.turn.id);
          },
          putting: list.merged.put.length,
          missingAfter: bridge.previewed?.transfer?.open ?? null,
          onPut: () => {
            list.put();
            decided(true);
          },
          onLater: () => {
            list.later();
            decided(true);
          },
          readOnly: bridge.readOnly,
          stand: list.stand,
        }
      : null;
  const importCard = importProps ? <ImportCard {...importProps} /> : null;
  const sideBySide =
    importProps && list && reads && wideFor === list.turn.id ? (
      <SideBySide
        sources={list.plan.sources}
        files={reads.inHand!.raw.sources.flatMap((s) => {
          const at = list.plan.sources.findIndex((x) => x.sha256 === s.sha256);
          return at < 0 ? [] : [at + 1];
        })}
        urlOf={(s) => reads.urls.get(s.sha256) ?? (reads.inHand!.scansKept ? `/app/survey/${bridge.projectId}/read-source/${s.sha256}` : null)}
        look={look}
        sheet={bridge.sheet}
        comparing={list.comparing}
        onClose={() => setWideFor(null)}
      >
        <ImportCard {...importProps} onWide={null} onSheet={null} onLook={(at) => setLook((l) => ({ ...at, n: (l?.n ?? 0) + 1 }))} />
      </SideBySide>
    ) : null;
  // Files for this plan: chosen, dropped anywhere on the assistant, or pasted into the box. Photos and PDFs are taken as an old plan
  // until the surveyor says they're a sketch or the deed; everything else is survey data, opened here at once and sent nowhere.
  const filePicker = useRef<HTMLInputElement>(null);
  const scanPicker = useRef<HTMLInputElement>(null);
  const [dropping, setDropping] = useState(false);
  const takesFiles = reads !== null || files !== null;
  function chooseFiles() {
    setView("talk");
    filePicker.current?.click();
  }
  const chooseScans = () => {
    if (!reads) return;
    setView("talk");
    if (reads.setup.off) reads.setProblem(reads.setup.off);
    else scanPicker.current?.click();
  };
  const giveFiles = (given: readonly File[], as?: "sketch" | "deed", words?: string) => {
    if (!files || given.length === 0) return;
    setView("talk");
    const named = files.add(given, as).map((f) => ({ name: f.name, url: "" }));
    // There was no room for any, which the card says. One given while an update runs waits in the card, and has its own message after.
    if (named.length === 0 || (filesTurn && files.pending)) return;
    if (filesTurn) {
      const all = [...(filesTurn.scans ?? []), ...named];
      updateTurn(filesTurn.id, { scans: all, words: words ?? givenWords(all.length) });
    } else addTurn(bareTurn({ id: newId(), at: Date.now(), words: words ?? givenWords(named.length), inputMethod: "typed", lang: "en", outcome: "suggested", open: true, files: true, scans: named }));
  };
  function giveScansAs(what: "sketch" | "deed", words?: string) {
    if (!reads || !files) return;
    const given = reads.scans.flatMap((s) => (s.file ? [s.file] : []));
    reads.clear();
    giveFiles(given, what, words);
  }
  function laterFiles() {
    files?.clear();
    if (filesTurn) updateTurn(filesTurn.id, { open: false, outcome: "discarded", message: "The files are put away, and nothing was added to your plan." });
  }
  const addFiles = (added: File[]) => {
    if (added.length === 0) return;
    setView("talk");
    const papers = added.filter(isPaper);
    giveFiles(reads ? added.filter((f) => !isPaper(f)) : added);
    if (!reads || papers.length === 0) return;
    if (reads.setup.off) reads.setProblem(reads.setup.off);
    else reads.add(papers);
  };
  const dragged = (e: DragEvent) => takesFiles && e.dataTransfer.types.includes("Files");
  // Nothing to draw through yet: the first survey file settles the grid and the columns, and that is done on its own step.
  const first = files !== null && files.setup.known.length === 0;
  const filesCard =
    files && filesTurn ? (
      <CardShell label="Files for this plan">
        <div className="grid gap-3">
          <p className="text-label text-ink-2">{files.photos ? "Nothing is sent and nothing on your plan changes until you press Update the plan." : "Read here, on your device. Nothing on your plan changes until you press Update the plan."}</p>
          <AddedFiles
            files={{ ...files, remove: (key) => (files.items.length === 1 && !files.reading ? laterFiles() : files.remove(key)) }}
            more={
              <>
                {first ? (
                  <button type="button" onClick={() => bridge.goto("import")} className={buttonClasses("secondary", "md")}>
                    Open Import
                  </button>
                ) : files.unsaved ? (
                  <button type="button" onClick={bridge.save} className={buttonClasses("secondary", "md")}>
                    Save the plan
                  </button>
                ) : null}
                <button type="button" onClick={laterFiles} disabled={files.pending} className={buttonClasses("ghost", "md")}>
                  Not now
                </button>
              </>
            }
          />
        </div>
      </CardShell>
    ) : null;

  const iconButton =
    "inline-flex tap size-10 shrink-0 items-center justify-center rounded-full text-ink-3 transition-colors duration-150 max-[18em]:!size-[44px] hover:bg-canvas-2 hover:text-ink aria-expanded:bg-canvas-2 aria-expanded:text-ink focus-visible:outline-2 focus-visible:outline-accent";
  const picked = bridge.selection.length;

  return (
    <section
      aria-label="Assistant"
      onDragOver={(e) => {
        if (!dragged(e)) return;
        e.preventDefault();
        if (!dropping) setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(e) => {
        if (!dragged(e)) return;
        e.preventDefault();
        setDropping(false);
        addFiles([...e.dataTransfer.files]);
      }}
      className={`flex flex-col overflow-hidden rounded-md bg-canvas-2 ring-1 ring-line ${className}`}
    >
      {sideBySide}
      {dropping ? (
        <div className="pointer-events-none absolute inset-2 z-10 grid place-content-center justify-items-center gap-2 rounded-sm border-2 border-dashed border-accent bg-surface/95 p-4 text-center">
          <PaperclipIcon size={24} weight="bold" className="text-accent" aria-hidden />
          <p className="text-sm font-medium text-ink">Drop the file here</p>
          <p className="text-label text-ink-2">A survey file, an old plan, a field sketch or the deed. Nothing changes on your plan until you say so.</p>
        </div>
      ) : null}
      {/* A survey file has many endings (.sdr, .gsi, .jxl), so the first takes any file; the second is for an old plan alone. */}
      {takesFiles
        ? ([filePicker, scanPicker] as const).map((picker, i) => (
            <input
              key={i}
              ref={picker}
              data-assist-file={i === 0 ? "any" : "old-plan"}
              type="file"
              accept={i === 0 ? undefined : "image/*,application/pdf"}
              multiple
              tabIndex={-1}
              aria-hidden
              className="hidden"
              onChange={(e) => {
                const chosen = [...(e.target.files ?? [])];
                e.target.value = "";
                addFiles(chosen);
              }}
            />
          ))
        : null}
      <header className="flex shrink-0 items-center gap-2 border-b border-line bg-surface py-1.5 pl-3.5 pr-1.5 max-[18em]:flex-wrap">
        <VoiceCore state={core} level={level} size="sm" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium leading-tight text-ink">Assistant</h3>
          <p role="status" className="truncate text-xs text-ink-3">
            {now}
          </p>
        </div>
        {lastUndoable && !bridge.readOnly ? (
          <button type="button" aria-label="Undo the assistant's last change" title="Undo the assistant's last change" onClick={() => takeBack(lastUndoable)} className={iconButton}>
            <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden />
          </button>
        ) : null}
        {empty ? null : (
          <button
            type="button"
            aria-label="New conversation"
            title="New conversation"
            onClick={() => {
              setView("talk");
              a.startNew(bridge.projectId);
              setNotice(null);
              input.current?.focus({ preventScroll: true });
            }}
            className={iconButton}
          >
            <NotePencilIcon size={16} weight="bold" aria-hidden />
          </button>
        )}
        <button type="button" aria-expanded={view === "settings"} aria-label="Assistant settings" title="Assistant settings" onClick={(e) => (view === "settings" ? closeView(false) : openView("settings", e.currentTarget))} className={iconButton}>
          {view === "settings" ? <XIcon size={16} weight="bold" aria-hidden /> : <SlidersHorizontalIcon size={16} weight="bold" aria-hidden />}
        </button>
      </header>

      {view === "talk" ? null : (
        <div data-assist-view className="relative min-h-0 flex-1 overflow-y-auto p-3">
          {view === "ready" ? (
            <ReadyMessages groups={ready} kept={settings.kept} panelRef={viewRef} onSend={(words) => void run(words, "typed")} onFinish={toTyping} onDrop={toggleKept} onClose={closeView} />
          ) : (
            <SettingsPanel
              costNote={bridge.aiCost}
              settings={settings}
              setSettings={(change) => {
                if (change.speak === false) voice.cancel();
                // Changing how it hears drops what was being heard, so the next listen uses the new choice.
                if ("onDeviceTag" in change && latest.current.listening) cancelAll();
                setSettings(change);
              }}
              lang={settings.lang}
              family={family}
              languageNote={(id) => {
                const l = LANGUAGES.find((x) => x.id === id)!;
                const ok = voiceAvailability(id, family, speech.supported === true, id === "en" ? settings.onDeviceTag : null);
                return !l.enabled ? "Later" : ok.ok ? (ok.where === "device" ? "Heard on this device" : `Heard by ${ok.company ?? "the browser"}`) : "Type only here";
              }}
              speakUnavailable={voice.unavailable(settings.lang)}
              panelRef={viewRef}
              onClose={closeView}
            />
          )}
        </div>
      )}

      <div ref={threadRef} role="log" aria-label="The conversation" tabIndex={0} hidden={view !== "talk"} className="relative grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-3 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent">
        {putAway ? (
          <div>
            <button type="button" onClick={() => a.showAway(bridge.projectId)} className={buttonClasses("ghost", "sm", "!px-2.5 text-xs")}>
              Show earlier messages
            </button>
          </div>
        ) : null}
        {empty ? (
          <div className="grid gap-2 text-sm text-ink-2">
            <p className="font-medium text-ink">Ask about this plan, or say what to change.</p>
            <p>How the sheet looks changes at once, and you can undo it. What the plan says is shown to you first. Every figure comes from the survey engine, and no surveyed point is ever moved.</p>
            {bridge.aiOff ? <p>{bridge.aiOff} The ready messages still work.</p> : null}
            {takesFiles ? <p>Have a file for it? Add a survey file, an old plan, a field sketch or the deed here. What it holds is shown to you before anything goes on your plan.</p> : null}
            <div className="flex flex-wrap gap-2 pt-1">
              {takesFiles ? (
                <button type="button" onClick={chooseFiles} className={buttonClasses("secondary", "sm")}>
                  <PaperclipIcon size={14} weight="bold" aria-hidden />
                  Add a file
                </button>
              ) : null}
              {reads?.setup.sample && !bridge.plan.transfer ? (
                <button type="button" onClick={() => imports.trySample()} className={buttonClasses("secondary", "sm")}>
                  Try a sample old plan
                </button>
              ) : null}
              {[...STARTERS, ...(bridge.plan.transfer ? ([["Against the old plan", NEXT_WORDS.oldPlan]] as [string, string][]) : [])].map(([label, words]) => (
                <button key={label} type="button" onClick={() => void run(words, "typed")} className={buttonClasses("secondary", "sm")}>
                  {label}
                </button>
              ))}
              <button type="button" onClick={(e) => openView("ready", e.currentTarget)} className={buttonClasses("ghost", "sm")}>
                <PlusIcon size={14} weight="bold" aria-hidden />
                More ready messages
              </button>
            </div>
          </div>
        ) : null}
        <Thread
          turns={shownTurns}
          earlier={shownEarlier}
          sending={sending}
          waitingId={waitingId}
          waitingCard={waitingCard}
          importId={importId}
          importCard={importCard}
          filesId={filesId}
          filesCard={filesCard}
          more={(t) => (
            <>
              {t.help ? <HelpBlock points={t.help.points} presses={t.help.presses} onPress={pressHelp} /> : null}
              {t.added ? <AddResult outcome={t.added} projectId={bridge.projectId} readOnly={bridge.readOnly} /> : null}
              {t.report ? <ReportCard report={t.report} stale={t.reportOf !== bridge.doc} onAgain={() => imports.lookAgain(t)} onOpen={imports.openAgain} onList={reads?.setup.sample ? null : () => bridge.goto("draft", "old-plan-transfer")} onPrint={() => act("print")} /> : null}
              {t.needsScan && reads ? <AskForScan off={reads.setup.off} sample={reads.setup.sample} onChoose={chooseScans} onSample={() => imports.trySample(t.words)} /> : null}
            </>
          )}
          readingPlan={readingPlan && reads ? { reading: readingPlan, stop: reads.stop } : null}
          readOnly={Boolean(bridge.readOnly)}
          said={{ onEdit: toTyping, onSendAgain: (words) => void run(words, "typed"), isKept, onKeep: toggleKept }}
          reading={reading}
          canRead={(t) => voice.unavailable(readLang(t)) === null}
          onRead={readAloud}
          onTakeBack={takeBack}
          onSheet={onSheet}
          onGo={(go) => bridge.goto(go.step, go.hash)}
          onAct={act}
        />

        {privacy ? (
          <NoteCard
            tone="info"
            title="Before you talk"
            actions={
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSettings({ privacyNoted: true });
                    setPrivacy(false);
                    window.setTimeout(() => startRef.current(), 0);
                  }}
                  className={buttonClasses("primary", "sm")}
                >
                  <MicrophoneIcon size={16} weight="bold" aria-hidden />
                  Start talking
                </button>
                <button type="button" onClick={() => (setPrivacy(false), input.current?.focus())} className={buttonClasses("ghost", "sm")}>
                  Type instead
                </button>
              </>
            }
          >
            <p>
              {availability.ok && availability.company ? `${availability.company} turns your speech into text in this browser.` : "This browser turns your speech into text on this device."} Farbaek gets only the text, never the sound, and keeps your instructions with the project so you can find them again.
            </p>
            <p>Nothing changes the plan until you apply it, and every value is shown for you to check first.</p>
          </NoteCard>
        ) : null}

        {quiet && unfolded ? raised.map((p) => <PromptCard key={p.id} prompt={p} onChoose={(c) => choose(p, c)} onClose={() => a.dismiss(p.id)} />) : null}
      </div>

      {still && view === "talk" ? (
        <p className="flex shrink-0 items-center gap-2 border-t border-line bg-surface py-0.5 pl-4 pr-1.5 text-xs text-ink-2">
          <span className="min-w-0 flex-1">{still.says}</span>
          <button type="button" onClick={() => showWaiting(still.at)} className={buttonClasses("ghost", "sm", "!px-2.5 text-xs")}>
            Show it
          </button>
        </p>
      ) : null}
      {quiet && !unfolded && raised.length > 0 && !reads?.scans.length && view === "talk" ? (
        <p className="flex shrink-0 items-center gap-2 border-t border-line bg-surface py-0.5 pl-4 pr-1.5 text-xs text-ink-2">
          <span className="min-w-0 flex-1 truncate">{raised.length === 1 ? raised[0]!.text : `${raised.length} things to look at. ${raised[0]!.text}`}</span>
          <button type="button" onClick={() => setUnfoldedAt(newest)} className={buttonClasses("ghost", "sm", "!px-2.5 text-xs")}>
            Show
          </button>
        </p>
      ) : null}
      {/* What is picked on the sheet goes with the message: "these points" are these. */}
      {picked > 0 ? (
        <p className="flex shrink-0 items-center gap-2 border-t border-line bg-surface py-0.5 pl-4 pr-1.5 text-xs text-ink-2">
          <span className="min-w-0 flex-1">
            {picked === 1 ? "1 thing is picked on the sheet: “this” in your message means it." : `${picked} things are picked on the sheet: “these” in your message means them.`}
          </span>
          <button type="button" onClick={bridge.clearSelection} className={buttonClasses("ghost", "sm", "!px-2.5 text-xs")}>
            Clear
          </button>
        </p>
      ) : null}
      <MessageBox
        input={input}
        text={text}
        onText={onType}
        onKey={onKey}
        onTouchWords={keepWords}
        enterSends={settings.enterSends}
        working={working}
        onSend={() => (listening ? (session.live ? stopLive() : speech.stop()) : send())}
        onStop={() => {
          cancelAll();
          window.setTimeout(() => input.current?.focus({ preventScroll: true }), 0);
        }}
        hint={hint}
        attach={takesFiles ? { shown: reads ? <AttachedScans reads={reads} onSample={() => imports.trySample(text.trim() || undefined)} onIs={files ? (what) => giveScansAs(what, text.trim() || undefined) : null} /> : null, ready: (reads?.scans.length ?? 0) > 0, choose: chooseFiles, paste: addFiles } : null}
        ready={{ open: view === "ready", toggle: (from) => (view === "ready" ? closeView(false) : openView("ready", from)) }}
        voice={{
          listening,
          live: session.live,
          interim: session.interim,
          mode: settings.mode,
          setMode: chooseMode,
          off: availability.ok ? null : availability.reason,
          whyOff: () => setNotice(availability.ok ? null : availability.reason),
          down: micDown,
          up: micUp,
          holding: () => holding.current,
          press: () => {
            if (listening) {
              if (session.live) stopLive();
              else speech.stop();
            } else startListening();
          },
        }}
      />
    </section>
  );
}
