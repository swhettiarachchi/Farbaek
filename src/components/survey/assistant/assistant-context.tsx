"use client";

/**
 * The drafting assistant's conversation and settings (stage 195). It sits outside the plan editor, which starts afresh on every save, so
 * the conversation, a change waiting to be applied and the surveyor's choices carry on across saves.
 *
 * Settings stay on this device: the voice mode (push to talk or live talk), the language, spoken replies, and whether to check the words
 * before sending. They're conveniences, so a private window without storage simply starts from the defaults.
 */
import { createContext, useCallback, useContext, useMemo, useReducer, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Answer } from "@/core/survey/assistant/answer";
import type { Patch } from "@/core/survey/assistant/apply";
import type { HelpPress } from "@/core/survey/assistant/help";
import type { AssistLanguage } from "@/core/survey/assistant/languages";
import type { AssistQuestion, EarlierTurn, PlanOp } from "@/core/survey/assistant/ops";
import { readKept } from "@/core/survey/assistant/messages";
import { initialSession, sessionReducer, type SessionEvent, type SessionState, type VoiceMode } from "@/core/survey/assistant/session";
import type { SurveyDocument } from "@/core/survey/document";
import { REFUSED_SAID } from "@/core/survey/oldplan/ask";
import type { OldPlanReport } from "@/core/survey/oldplan/import-report";
import type { ImportPatch } from "@/core/survey/oldplan/take-back";
import { useAddFiles, type AddFiles, type AddFilesSetup, type AddOutcome } from "../use-add-files";
import { useOldPlanReads, type OldPlanReads, type OldPlanSetup, type Reading } from "./use-old-plan";

export type Outcome = "suggested" | "applied" | "discarded" | "answered" | "asked" | "handed_off" | "failed" | "done" | "reverted";

export interface Turn {
  id: string;
  at: number;
  words: string;
  inputMethod: "voice" | "typed";
  lang: AssistLanguage;
  /** Read by the local rules, or by the model. */
  engine: "reader" | "model";
  /** The assistant's own words (never figures). */
  say: string;
  ops: PlanOp[];
  dropped: { what: string; why: string }[];
  question: AssistQuestion | null;
  answers: Answer[];
  /** A general explanation in the AI's words, already checked (explain.ts), or nothing. */
  explain?: string;
  outcome: Outcome;
  /** What applying it changed, to take it back later. */
  patch: Patch | null;
  /** The turn's record on the server, when it went to the model. */
  serverId: string | null;
  message: string;
  /** Its card is showing, waiting for the surveyor. */
  open: boolean;
  /** Which of a waiting change's items are ticked, kept with the turn so a save doesn't tick them all again. */
  ticked?: boolean[];
  /** What the change did to the checks that mark a print or hold approval (stage 363), said by code once the plan was drawn again. */
  after?: string;
  /** Each change that was made, as the card said it, for the conversation's record of what was done. */
  changed?: string[];
  /** Put away by "New conversation": not shown, and not told to the model. Its record stays with the project. */
  away?: boolean;
  /** Today's date waits here because this device's day couldn't be checked against the server's: the card says so. */
  todayUnsure?: true;
  /** The scans sent with the words, by name (stage 366). */
  scans?: { name: string; url: string }[];
  /** An old plan read for this plan: its card sets the two side by side. */
  oldPlan?: true;
  /** What putting the old plan's details on changed, to take the import back later, whatever else was done since. */
  imported?: ImportPatch;
  /** The last look at what came across from the old plan, and the plan it was counted from: it says so when that has changed since. */
  report?: OldPlanReport;
  reportOf?: SurveyDocument;
  /** Asked about an old plan that isn't here: the answer is the way to add it. */
  needsScan?: true;
  /** The assistant answering for itself (stage 369): what it can do, one to a line, and the buttons under it. */
  help?: { points: string[]; presses: HelpPress[] };
  /** Files given to this plan: their card while they wait, and what came of them once they're on (stage 369). */
  files?: true;
  added?: AddOutcome;
}

/** A turn with nothing in it yet but the words. */
export const bareTurn = (t: Pick<Turn, "id" | "at" | "words" | "inputMethod" | "lang"> & Partial<Turn>): Turn => ({ engine: "reader", say: "", ops: [], dropped: [], question: null, answers: [], outcome: "done", patch: null, serverId: null, message: "", open: false, ...t });

export interface AssistantSettings {
  mode: VoiceMode;
  lang: AssistLanguage;
  speak: boolean;
  review: boolean;
  /** The first-use note on who turns speech into text has been read. */
  privacyNoted: boolean;
  /** Live talk's pause before an instruction ends, in milliseconds. */
  pauseMs: number;
  /** The English tag Chrome hears on this computer, when the surveyor chose that; null hears through the browser's service. */
  onDeviceTag: string | null;
  /** What the assistant area shows, beside the sheet or under it (stage 364): the conversation, or the plan's tools. */
  side: "assistant" | "tools";
  /** Whether Enter sends the message; when it doesn't, Enter starts a new line and Ctrl or Cmd with Enter sends. */
  enterSends: boolean;
  /** The surveyor's own ready messages, newest first. */
  kept: string[];
  /** By project, when a new conversation was last started: what was said before it is put away. */
  since: Record<string, string>;
}

/** How many projects' new conversations are remembered on this device. */
const SINCE_MOST = 30;

const DEFAULTS: AssistantSettings = { mode: "push", lang: "en", speak: false, review: false, privacyNoted: false, pauseMs: 1200, onDeviceTag: null, side: "assistant", enterSends: true, kept: [], since: {} };
const KEY = "farbaek.survey.assistant";

// A tiny store over localStorage, so the settings read the same in every component and never mismatch the server's render.
let cachedRaw: string | null | undefined;
let cached: AssistantSettings = DEFAULTS;
// Set once storage refuses a write: from then on this visit's choices live here only, and a read never falls back to the old value.
let memoryOnly = false;
const listeners = new Set<() => void>();
function readSettings(): AssistantSettings {
  if (memoryOnly) return cached;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    raw = null;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      const v = raw ? (JSON.parse(raw) as Partial<AssistantSettings>) : {};
      cached = {
        mode: v.mode === "live" ? "live" : "push",
        lang: v.lang === "si" || v.lang === "ta" ? v.lang : "en",
        speak: v.speak === true,
        review: v.review === true,
        privacyNoted: v.privacyNoted === true,
        pauseMs: typeof v.pauseMs === "number" && v.pauseMs >= 600 && v.pauseMs <= 4000 ? v.pauseMs : DEFAULTS.pauseMs,
        onDeviceTag: typeof v.onDeviceTag === "string" && /^en-(?:IN|GB|US)$/.test(v.onDeviceTag) ? v.onDeviceTag : null,
        side: v.side === "tools" ? "tools" : "assistant",
        enterSends: v.enterSends !== false,
        kept: readKept(v.kept),
        since: Object.fromEntries(Object.entries(v.since && typeof v.since === "object" ? v.since : {}).filter(([, at]) => typeof at === "string" && !Number.isNaN(Date.parse(at))).slice(-SINCE_MOST)),
      };
    } catch {
      cached = DEFAULTS;
    }
  }
  return cached;
}
function writeSettings(next: AssistantSettings) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage off: the choice lasts this visit.
    memoryOnly = true;
    cached = next;
  }
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

interface AssistantValue {
  /** Instructions from earlier visits, oldest first, from the project's record. */
  earlier: readonly EarlierTurn[];
  /** The server's day (UTC) when the page was made, to check this device's clock against before its day is written as today. */
  serverDay: string | undefined;
  settings: AssistantSettings;
  setSettings(change: Partial<AssistantSettings>): void;
  session: SessionState;
  dispatch(e: SessionEvent): void;
  turns: Turn[];
  addTurn(t: Turn): void;
  updateTurn(id: string, change: Partial<Turn>): void;
  /** Starts a new conversation for a project: what was said is put away, and a change or a question still waiting stays. */
  startNew(projectId: string): void;
  /** Shows what a new conversation put away again. */
  showAway(projectId: string): void;
  /** Questions the assistant brought up that the surveyor put away this visit, by id: each comes back only when its state changes. */
  dismissed: readonly string[];
  dismiss(id: string): void;
  /** Old plans uploaded here (stage 366), or null where the page offers none. */
  oldPlan: OldPlanReads | null;
  /** Survey files, sketches and the deed given to this plan here (stage 369), or null where the page offers none. */
  files: AddFiles | null;
}

const Ctx = createContext<AssistantValue | null>(null);

const NONE: readonly EarlierTurn[] = [];

/** The other projects' new conversations, as this device has them. */
const sinceElsewhere = (projectId: string) => Object.entries(readSettings().since).filter(([id]) => id !== projectId);

/** The scans of a read, as its message shows them. */
const sentScans = (r: Reading) => r.scans.map((s) => ({ name: s.name, url: s.url }));

/** The words of a message that only gave files. */
export const givenWords = (n: number) => (n === 1 ? "Add this file to the plan" : `Add these ${n} files to the plan`);

/** What the conversation keeps of files put on the plan, under the message they came with. */
const addedTurn = (o: AddOutcome): Partial<Turn> => ({
  open: false,
  outcome: o.said.length > 0 ? "applied" : "failed",
  message: o.said.length > 0 ? "" : o.failed.join(" "),
  ...(o.said.length > 0 ? { added: o } : {}),
});

export function AssistantProvider({ children, earlier = NONE, serverDay, oldPlanSetup = null, filesSetup = null }: { children: ReactNode; earlier?: readonly EarlierTurn[]; serverDay?: string; oldPlanSetup?: OldPlanSetup | null; filesSetup?: AddFilesSetup | null }) {
  const settings = useSyncExternalStore(subscribe, readSettings, () => DEFAULTS);
  const [session, dispatch] = useReducer(sessionReducer, settings.mode, initialSession);
  const [turns, setTurns] = useState<Turn[]>([]);
  const setSettings = useCallback((change: Partial<AssistantSettings>) => writeSettings({ ...readSettings(), ...change }), []);
  // A new turn puts away the cards of the ones before it, so an old answer never comes back over the sheet later. A change or a
  // question still waiting for the surveyor stays open.
  const addTurn = useCallback((t: Turn) => setTurns((all) => [...all.slice(-49).map((x) => (x.open && x.outcome !== "suggested" && x.outcome !== "asked" ? { ...x, open: false } : x)), t]), []);
  const updateTurn = useCallback((id: string, change: Partial<Turn>) => setTurns((all) => all.map((t) => (t.id === id ? { ...t, ...change } : t))), []);
  const startNew = useCallback((projectId: string) => {
    setTurns((all) => all.map((t) => (t.open && (t.outcome === "suggested" || t.outcome === "asked") ? t : { ...t, away: true })));
    const others = sinceElsewhere(projectId).slice(-(SINCE_MOST - 1));
    writeSettings({ ...readSettings(), since: { ...Object.fromEntries(others), [projectId]: new Date().toISOString() } });
  }, []);
  const showAway = useCallback((projectId: string) => {
    setTurns((all) => all.map((t) => (t.away ? { ...t, away: false } : t)));
    writeSettings({ ...readSettings(), since: Object.fromEntries(sinceElsewhere(projectId)) });
  }, []);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const dismiss = useCallback((id: string) => setDismissed((all) => (all.includes(id) ? all : [...all.slice(-49), id])), []);
  /** One old plan waits at a time: a new read takes the place of one still waiting. */
  const addImport = useCallback((t: Turn) => setTurns((all) => [...all.slice(-49).map((x) => (x.open && x.oldPlan ? { ...x, open: false, outcome: "discarded" as const, message: "Its list was opened again below." } : x)), t]), []);
  const oldPlan = useOldPlanReads(oldPlanSetup, {
    onRead: (r, say) => addImport(bareTurn({ id: r.id, at: r.at, words: r.words, inputMethod: r.method, lang: "en", outcome: "suggested", open: true, oldPlan: true, scans: sentScans(r), ...(say || r.ask.refused ? { say: [say, r.ask.refused ? REFUSED_SAID : ""].filter(Boolean).join(" ") } : {}) })),
    onFailed: (r, message) => addTurn(bareTurn({ id: r.id, at: r.at, words: r.words, inputMethod: r.method, lang: "en", outcome: "failed", message: `${message} The scans are back in the box below, ready to send again.`, scans: sentScans(r) })),
    onStopped: (r) => addTurn(bareTurn({ id: r.id, at: r.at, words: r.words, inputMethod: r.method, lang: "en", outcome: "discarded", message: "The reading was stopped. The scans are back in the box below.", scans: sentScans(r) })),
    onBack: (r) => addImport(bareTurn({ id: `back${Date.now().toString(36)}`, at: Date.parse(r.raw.at) || Date.now(), words: r.words, inputMethod: "typed", lang: "en", outcome: "suggested", open: true, oldPlan: true, scans: r.raw.sources.map((s) => ({ name: s.name, url: "" })) })),
  });
  // Files given here live with the conversation as a read does, so saving the plan or going on working never loses them.
  // Ones still here when an update ends (given while it ran, or not read this time) wait in a message of their own below it.
  const files = useAddFiles(filesSetup, (o, left) => {
    const next = left.length > 0 ? [bareTurn({ id: `files${Date.now().toString(36)}`, at: Date.now(), words: givenWords(left.length), inputMethod: "typed", lang: "en", outcome: "suggested", open: true, files: true, scans: left.map((name) => ({ name, url: "" })) })] : [];
    setTurns((all) => [...all.map((t) => (t.open && t.files ? { ...t, ...addedTurn(o) } : t)), ...next]);
  });
  const value = useMemo(() => ({ earlier, serverDay, settings, setSettings, session, dispatch, turns, addTurn, updateTurn, startNew, showAway, dismissed, dismiss, oldPlan, files }), [earlier, serverDay, settings, setSettings, session, turns, addTurn, updateTurn, startNew, showAway, dismissed, dismiss, oldPlan, files]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The assistant's state, or null outside a provider (the editor then shows no assistant). */
export function useAssistant(): AssistantValue | null {
  return useContext(Ctx);
}
