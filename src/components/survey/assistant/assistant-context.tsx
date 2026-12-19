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
import type { AssistLanguage } from "@/core/survey/assistant/languages";
import type { AssistQuestion, EarlierTurn, PlanOp } from "@/core/survey/assistant/ops";
import { initialSession, sessionReducer, type SessionEvent, type SessionState, type VoiceMode } from "@/core/survey/assistant/session";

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
  /** What the change did to the checks that stop printing or approval (stage 363), said by code once the plan was drawn again. */
  after?: string;
  /** Each change that was made, as the card said it, for the conversation's record of what was done. */
  changed?: string[];
  /** Today's date waits here because this device's day couldn't be checked against the server's: the card says so. */
  todayUnsure?: true;
}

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
  /** What the column beside the sheet shows where there is room for one (stage 363): the conversation, or the plan's tools. */
  side: "assistant" | "tools";
}

const DEFAULTS: AssistantSettings = { mode: "push", lang: "en", speak: false, review: false, privacyNoted: false, pauseMs: 1200, onDeviceTag: null, side: "assistant" };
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
  /** Questions the assistant brought up that the surveyor put away this visit, by id: each comes back only when its state changes. */
  dismissed: readonly string[];
  dismiss(id: string): void;
}

const Ctx = createContext<AssistantValue | null>(null);

const NONE: readonly EarlierTurn[] = [];

export function AssistantProvider({ children, earlier = NONE, serverDay }: { children: ReactNode; earlier?: readonly EarlierTurn[]; serverDay?: string }) {
  const settings = useSyncExternalStore(subscribe, readSettings, () => DEFAULTS);
  const [session, dispatch] = useReducer(sessionReducer, settings.mode, initialSession);
  const [turns, setTurns] = useState<Turn[]>([]);
  const setSettings = useCallback((change: Partial<AssistantSettings>) => writeSettings({ ...readSettings(), ...change }), []);
  // A new turn puts away the cards of the ones before it, so an old answer never comes back over the sheet later. A change or a
  // question still waiting for the surveyor stays open.
  const addTurn = useCallback((t: Turn) => setTurns((all) => [...all.slice(-49).map((x) => (x.open && x.outcome !== "suggested" && x.outcome !== "asked" ? { ...x, open: false } : x)), t]), []);
  const updateTurn = useCallback((id: string, change: Partial<Turn>) => setTurns((all) => all.map((t) => (t.id === id ? { ...t, ...change } : t))), []);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const dismiss = useCallback((id: string) => setDismissed((all) => (all.includes(id) ? all : [...all.slice(-49), id])), []);
  const value = useMemo(() => ({ earlier, serverDay, settings, setSettings, session, dispatch, turns, addTurn, updateTurn, dismissed, dismiss }), [earlier, serverDay, settings, setSettings, session, turns, addTurn, updateTurn, dismissed, dismiss]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The assistant's state, or null outside a provider (the editor then shows no assistant). */
export function useAssistant(): AssistantValue | null {
  return useContext(Ctx);
}
