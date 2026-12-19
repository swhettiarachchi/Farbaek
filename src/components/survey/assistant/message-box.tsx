"use client";

/**
 * Where the surveyor writes to the assistant, or talks to it (stage 364, ADR 0372): a box that grows with the words, a file to add, the
 * ready messages, how they talk, the microphone, and one button that sends, or stops what is being worked out. It stays at the foot of
 * the assistant area and never over the drawing. Adding a file says so in words (stage 369): a paperclip alone went unseen.
 */
import { useLayoutEffect, type ClipboardEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { MicrophoneIcon, MicrophoneSlashIcon, PaperPlaneRightIcon, PaperclipIcon, PlusIcon, StopIcon, XIcon } from "@/components/icons";

const MODES = [
  ["push", "Push to talk"],
  ["live", "Live talk"],
] as const;
/** The longest message, and how near to it the count is shown. */
const LONGEST = 2_000;
const COUNT_FROM = 1_700;

const ROUND = "inline-flex tap size-10 shrink-0 items-center justify-center rounded-full max-[18em]:!size-[44px] transition-[transform,background-color,color] duration-150 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const LABELLED = "inline-flex tap min-h-10 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-label font-medium text-ink-2 max-[18em]:!min-h-[44px] transition-colors duration-150 hover:bg-canvas-2 hover:text-ink aria-expanded:bg-canvas-2 aria-expanded:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** As tall as its words, up to a limit it then scrolls in. Measured, since field-sizing is newer than some surveyors' browsers. */
function fitToWords(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "auto";
  const full = el.scrollHeight;
  el.style.height = full > 0 ? `${Math.min(full, 176)}px` : "";
}

export interface MessageBoxProps {
  input: RefObject<HTMLTextAreaElement | null>;
  text: string;
  onText(v: string): void;
  onKey(e: KeyboardEvent<HTMLTextAreaElement>): void;
  onTouchWords(): void;
  enterSends: boolean;
  /** Something is being worked out. */
  working: boolean;
  onSend(): void;
  onStop(): void;
  /** The line above the words: what it's hearing, what to do now, or why something can't be done. */
  hint: string | null;
  ready: { open: boolean; toggle(from: HTMLButtonElement): void };
  /** Files to give it (stages 366 and 369): an old plan's scans go with the words, and the rest are opened in the conversation. Null where none can be added. */
  attach: {
    /** The scans chosen, above the words: null when there are none. */
    shown: ReactNode;
    /** Something is chosen, so there is something to send without a word. */
    ready: boolean;
    choose(): void;
    paste(files: File[]): void;
  } | null;
  voice: {
    listening: boolean;
    live: boolean;
    interim: string;
    mode: "push" | "live";
    setMode(m: "push" | "live"): void;
    /** Why talking is off here, or null; a press on the microphone then says why. */
    off: string | null;
    whyOff(): void;
    down(): void;
    up(): void;
    holding(): boolean;
    /** The microphone by keyboard: starts, or ends what is being heard. */
    press(): void;
  };
}

export function MessageBox({ input, text, onText, onKey, onTouchWords, enterSends, working, onSend, onStop, hint, ready, attach, voice }: MessageBoxProps) {
  const { listening, live, mode, off } = voice;
  useLayoutEffect(() => fitToWords(input.current), [input, text, listening]);
  const onModeKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const group = e.currentTarget;
    voice.setMode(mode === "push" ? "live" : "push");
    window.setTimeout(() => group.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus(), 0);
  };
  const empty = !text.trim() && !attach?.ready;
  // A screenshot, or a file copied from a folder, comes in as a file; words are pasted as words.
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...e.clipboardData.files];
    if (!attach || files.length === 0) return;
    e.preventDefault();
    attach.paste(files);
  };
  // With new words written, the button sends them; with none, it stops what is being worked out.
  const stops = working && empty;
  const micLabel = listening ? (live ? "Stop live talk" : "Stop and send") : mode === "live" ? "Start live talk" : "Hold to talk";
  return (
    <div className="shrink-0 border-t border-line bg-surface p-2">
      <div role="status">{hint ? <p className="px-2 pb-1.5 text-label text-ink-2">{hint}</p> : null}</div>
      <div className="rounded-sm border border-line-strong bg-surface transition-colors duration-150 focus-within:border-accent">
        {attach?.shown}
        {listening ? (
          <p aria-live="off" className="max-h-44 min-h-11 overflow-y-auto break-words px-3 py-2.5 text-base text-ink">
            {voice.interim || <span className="text-ink-3">Listening…</span>}
          </p>
        ) : (
          <label className="block">
            <span className="sr-only">Message to the assistant</span>
            <textarea
              ref={input}
              data-assist-input
              rows={1}
              value={text}
              maxLength={LONGEST}
              enterKeyHint={enterSends ? "send" : "enter"}
              onChange={(e) => onText(e.target.value)}
              onKeyDown={onKey}
              onFocus={onTouchWords}
              onPointerDown={onTouchWords}
              onPaste={onPaste}
              placeholder={attach?.ready ? "Say what to do with it, or just send it" : "Ask, or say what to change"}
              className="block max-h-44 min-h-11 w-full resize-none bg-transparent px-3 py-2.5 text-base text-ink placeholder:text-ink-3 focus:outline-none lg:pointer-fine:text-sm"
            />
          </label>
        )}
        {text.length >= COUNT_FROM && !listening ? (
          <p className="px-3 pb-1 text-right text-xs text-ink-3 tabular">
            {text.length.toLocaleString("en")} of {LONGEST.toLocaleString("en")} letters
          </p>
        ) : null}
        {/* What can be given to it stands in a row of its own where the box is narrow, so each button has room for its name. */}
        <div className="flex flex-wrap items-center gap-x-1 p-1">
          <div className="flex grow flex-wrap items-center gap-1">
            {attach ? (
              <button type="button" title="A survey file, an old plan, a field sketch or the deed" onClick={attach.choose} className={LABELLED}>
                <PaperclipIcon size={16} weight="bold" aria-hidden />
                Add a file
              </button>
            ) : null}
            <button type="button" aria-expanded={ready.open} onClick={(e) => ready.toggle(e.currentTarget)} className={LABELLED}>
              {ready.open ? <XIcon size={16} weight="bold" aria-hidden /> : <PlusIcon size={16} weight="bold" aria-hidden />}
              Ready messages
            </button>
          </div>
          <div className="flex grow items-center gap-1 max-[18em]:flex-wrap max-[18em]:justify-end">
          {off ? (
            <span className="min-w-0 flex-1 px-2 text-xs text-ink-3">Type only here</span>
          ) : (
            <div role="radiogroup" aria-label="How you talk" onKeyDown={onModeKey} className="flex min-w-0 flex-1 items-center max-[18em]:basis-full">
              {MODES.map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  tabIndex={mode === m ? 0 : -1}
                  onClick={() => voice.setMode(m)}
                  className={`relative min-h-11 whitespace-nowrap px-1.5 text-xs font-medium max-[18em]:!px-[8px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-accent ${mode === m ? "text-ink" : "text-ink-3 hover:text-ink-2"}`}
                >
                  {label}
                  {/* The chosen way is marked by a short rule under its name, as well as its colour. */}
                  <span aria-hidden className={`absolute inset-x-1.5 bottom-2 h-0.5 rounded-full transition-opacity duration-150 ${mode === m ? "bg-ink opacity-100" : "opacity-0"}`} />
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            aria-label={off ? `Talking is off: ${off}` : micLabel}
            title={off ?? micLabel}
            aria-disabled={off ? true : undefined}
            onPointerDown={(e) => {
              if (e.button !== 0 || off) return;
              e.preventDefault();
              voice.down();
            }}
            onClick={() => off && voice.whyOff()}
            onPointerUp={voice.up}
            onPointerCancel={voice.up}
            onPointerLeave={() => voice.holding() && voice.up()}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && !e.repeat && !off) {
                e.preventDefault();
                voice.press();
              }
            }}
            onContextMenu={(e) => e.preventDefault()}
            className={`${ROUND} touch-none select-none ${listening ? "bg-accent text-on-accent shadow-e1" : off ? "cursor-not-allowed text-ink-3" : "bg-canvas-2 text-ink ring-1 ring-line hover:bg-line/60"}`}
          >
            {listening ? <StopIcon size={16} weight="fill" aria-hidden /> : off ? <MicrophoneSlashIcon size={16} weight="bold" aria-hidden /> : <MicrophoneIcon size={16} weight="bold" aria-hidden />}
          </button>
          {stops ? (
            <button type="button" aria-label="Stop, and give me my words back" title="Stop" onClick={onStop} className={`${ROUND} bg-ink text-surface hover:bg-ink/90`}>
              <StopIcon size={16} weight="fill" aria-hidden />
            </button>
          ) : (
            <button type="button" aria-label="Send" title="Send" disabled={empty && !listening} onClick={onSend} className={`${ROUND} bg-accent text-on-accent hover:bg-accent-strong disabled:bg-canvas-2 disabled:text-ink-3 disabled:ring-1 disabled:ring-line disabled:active:scale-100`}>
              <PaperPlaneRightIcon size={16} weight="fill" aria-hidden />
            </button>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
