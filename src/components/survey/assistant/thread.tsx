"use client";

/**
 * The conversation (stage 363, ADR 0371; each message's options, stage 364, ADR 0372): what the surveyor asked and what came of it,
 * oldest first, with earlier visits from the project's record above this visit's. A turn that waits for the surveyor shows its card in place; one that is done
 * says what was done in a line, with Take back while that still holds. Every figure here was written by code from the plan. A reply's
 * own sentence is the model's, shown as text and marked as the assistant's words.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowClockwiseIcon, ArrowCounterClockwiseIcon, CheckIcon, CopyIcon, DotsThreeIcon, EyeIcon, MicrophoneIcon, PencilSimpleIcon, PushPinIcon, PushPinSlashIcon, SpeakerHighIcon, StopIcon, WarningCircleIcon } from "@/components/icons";
import { LocalTime } from "@/components/ui/local-time";
import { buttonClasses } from "@/components/ui/button";
import { StatusGlyph, type Status } from "@/components/ui/status-badge";
import type { Answer } from "@/core/survey/assistant/answer";
import { EXPLAINED_BY } from "@/core/survey/assistant/explain";
import type { EarlierTurn } from "@/core/survey/assistant/ops";
import type { Outcome, Turn } from "./assistant-context";
import { AnswerBlock } from "./cards";
import { ReadingCard, ScanThumb } from "./old-plan-cards";
import type { Reading } from "./use-old-plan";
import { replySpoken, replyText } from "./turn-text";

const OUTCOME: Record<Outcome, { status: Status; label: string } | null> = {
  suggested: { status: "approval", label: "Waiting for you" },
  applied: { status: "done", label: "Applied" },
  done: { status: "done", label: "Done" },
  discarded: { status: "off", label: "Discarded" },
  // An answer and a question say themselves.
  answered: null,
  asked: null,
  handed_off: { status: "info", label: "Opened in its tool" },
  failed: { status: "attention", label: "Not done" },
  reverted: { status: "off", label: "Taken back" },
};

const EARLIER: Record<EarlierTurn["outcome"], { status: Status; label: string }> = {
  suggested: { status: "off", label: "No change made" },
  applied: { status: "done", label: "Applied" },
  discarded: { status: "off", label: "Discarded" },
  failed: { status: "attention", label: "Not done" },
  reverted: { status: "off", label: "Taken back" },
};

/** What a turn's own sentence adds to its outcome word and its list of changes, or nothing. */
function extraWords(t: Turn, label: string): string | null {
  const m = t.message.trim().replace(/^(?:One change|\d+ changes) applied\.\s*/, "");
  const changed = (t.changed ?? []).join(". ");
  if (!m || m === `${label}.` || (changed && (m === changed || m === `${changed}.`))) return null;
  return m;
}

/** A message being worked out: the surveyor's words are in the conversation at once, before any answer. */
export interface Sending {
  id: string;
  words: string;
  method: "voice" | "typed";
  at: number;
}

const SMALL = buttonClasses("ghost", "sm", "!px-2.5 text-xs");

/** Copies words, and says so for a moment; where the browser won't, it says that instead. */
function CopyButton({ text }: { text: string }) {
  const [said, setSaid] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = false;
    }
    setSaid(ok ? "copied" : "failed");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaid(null), 2_000);
  };
  return (
    <button type="button" onClick={() => void copy()} className={SMALL}>
      {said === "copied" ? <CheckIcon size={14} weight="bold" aria-hidden /> : <CopyIcon size={14} weight="bold" aria-hidden />}
      <span aria-live="polite">{said === "copied" ? "Copied" : said === "failed" ? "This browser didn't copy it" : "Copy"}</span>
    </button>
  );
}

/** Opens and closes a message's options, which come in under it: nothing covers the next message. */
function OptionsButton({ open, label, onToggle }: { open: boolean; label: string; onToggle(): void }) {
  return (
    <button type="button" aria-expanded={open} aria-label={label} title="Options" onClick={onToggle} className="inline-flex tap size-8 shrink-0 items-center justify-center rounded-full text-ink-3 transition-colors duration-150 hover:bg-surface hover:text-ink aria-expanded:bg-surface aria-expanded:text-ink focus-visible:outline-2 focus-visible:outline-accent">
      <DotsThreeIcon size={16} weight="bold" aria-hidden />
    </button>
  );
}

/** What can be done with a message the surveyor sent. */
export interface SaidActions {
  onEdit(words: string): void;
  onSendAgain(words: string): void;
  isKept(words: string): boolean;
  /** Keeps the words as a ready message, or removes them when they are one. */
  onKeep(words: string): void;
}

/** The surveyor's own words, on their side of the conversation, with their options. */
export function Said({ words, spoken, at, scans, options }: { words: string; spoken: boolean; at: string; scans?: readonly { name: string; url: string }[]; options?: SaidActions & { open: boolean; onToggle(): void } }) {
  const kept = options?.isKept(words) ?? false;
  return (
    <div className="ml-auto grid max-w-[92%] justify-items-end gap-0.5">
      {scans?.length ? (
        <ul aria-label="Sent with it" className="mb-1 flex flex-wrap justify-end gap-1.5">
          {scans.map((s, i) => (
            <li key={`${i}-${s.name}`} className="flex max-w-full items-center gap-2 rounded-sm bg-surface p-1.5 pr-2.5 ring-1 ring-line">
              <ScanThumb name={s.name} url={s.url} size="size-10" />
              <span className="min-w-0 max-w-44 truncate text-label text-ink-2" title={s.name}>
                {s.name}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="whitespace-pre-wrap break-words rounded-md bg-surface px-3 py-2 text-sm text-ink ring-1 ring-line [overflow-wrap:anywhere]">{words}</p>
      <div className="flex items-center gap-1 text-xs text-ink-3">
        {spoken ? <MicrophoneIcon size={14} weight="bold" aria-hidden /> : null}
        <span className="sr-only">{spoken ? "Spoken" : "Typed"}, </span>
        <LocalTime iso={at} brief />
        {options ? <OptionsButton open={options.open} label={`Options for your message "${words.slice(0, 40)}"`} onToggle={options.onToggle} /> : null}
      </div>
      {options?.open ? (
        <div role="group" aria-label="Your message" className="flex flex-wrap justify-end gap-1 motion-safe:animate-[usage-in_160ms_cubic-bezier(0.16,1,0.3,1)_both]">
          <CopyButton text={words} />
          <button type="button" onClick={() => options.onEdit(words)} className={SMALL}>
            <PencilSimpleIcon size={14} weight="bold" aria-hidden />
            Edit
          </button>
          <button type="button" onClick={() => options.onSendAgain(words)} className={SMALL}>
            <ArrowClockwiseIcon size={14} weight="bold" aria-hidden />
            Send again
          </button>
          <button type="button" aria-label={kept ? "Stop keeping this as a ready message" : "Keep this as a ready message"} title={kept ? "One of your ready messages" : "Keep as a ready message"} onClick={() => options.onKeep(words)} className={SMALL}>
            {kept ? <PushPinSlashIcon size={14} weight="bold" aria-hidden /> : <PushPinIcon size={14} weight="bold" aria-hidden />}
            {kept ? "Kept" : "Keep"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** A list in a reply: the first few, and the rest when they're asked for. */
function More<T>({ list, first, className, draw }: { list: readonly T[]; first: number; className: string; draw(item: T, i: number): ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className={className}>{(all ? list : list.slice(0, first)).map(draw)}</ul>
      {!all && list.length > first ? (
        <button type="button" onClick={() => setAll(true)} className={`${SMALL} -ml-2.5 w-fit`}>
          Show all {list.length}
        </button>
      ) : null}
    </>
  );
}

function OutcomeLine({ status, label, children }: { status: Status; label: string; children?: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-label text-ink-2">
      <span className="mt-0.5 shrink-0">
        <StatusGlyph status={status} size={14} />
      </span>
      <span className="min-w-0 break-words">
        <span className="font-medium text-ink">{label}.</span> {children}
      </span>
    </p>
  );
}

/** What a turn answers, each with who it comes from: the AI's general words, or the plan's own engine. Shown beside a change that still waits too. */
function Answered({ t, onGo, onAct }: { t: Turn; onGo(go: NonNullable<Answer["go"]>): void; onAct(act: NonNullable<Answer["act"]>): void }) {
  return (
    <>
      {t.explain ? (
        <div className="rounded-md bg-surface p-3 ring-1 ring-line">
          {t.explain.split("\n").map((p, i) => (
            <p key={i} className={`break-words text-sm text-ink ${i ? "mt-2" : ""}`}>
              {p}
            </p>
          ))}
          <p className="mt-2 text-xs text-ink-3">{EXPLAINED_BY}</p>
        </div>
      ) : null}
      {t.answers.map((a, i) => (
        <div key={i} className="rounded-md bg-surface p-3 ring-1 ring-line">
          <AnswerBlock answer={a} narrow onGo={onGo} onAct={onAct} />
          <p className="mt-2 text-xs text-ink-3">Worked out from the plan by Farbaek&apos;s survey engine, not by the AI.</p>
        </div>
      ))}
    </>
  );
}

export function Thread({
  turns,
  earlier,
  waitingId,
  waitingCard,
  importId,
  importCard,
  filesId,
  filesCard,
  more,
  readOnly,
  sending,
  readingPlan,
  said,
  reading,
  canRead,
  onRead,
  onTakeBack,
  onSheet,
  onGo,
  onAct,
}: {
  turns: readonly Turn[];
  earlier: readonly EarlierTurn[];
  /** The turn that waits for the surveyor now, and the card that says for what: drawn under their words, in its place. */
  waitingId: string | null;
  waitingCard: ReactNode;
  /** The old plan's list while it waits, under the words it came from (stage 366). It waits beside a change, never in its place. */
  importId: string | null;
  importCard: ReactNode;
  /** The files given to the plan while they wait to be added, under the message they came with (stage 369). */
  filesId: string | null;
  filesCard: ReactNode;
  /** What else a turn shows: the last look at an old plan, the way to add a scan, what the assistant can do, or what came of files. */
  more(t: Turn): ReactNode;
  readOnly: boolean;
  sending: Sending | null;
  /** An old plan being read now, and the way to stop it. */
  readingPlan: { reading: Reading; stop(): void } | null;
  said: SaidActions;
  /** The reply being read aloud now, or null. */
  reading: string | null;
  /** Whether this device has a voice of its own for the reply's language: without one, reading aloud isn't offered. */
  canRead(t: Turn): boolean;
  /** Reads a reply aloud, or stops it. */
  onRead(t: Turn): void;
  onTakeBack(t: Turn): void;
  /** Brings the sheet into view, where it may be off the screen; null where it's beside the conversation. */
  onSheet: (() => void) | null;
  onGo(go: NonNullable<Answer["go"]>): void;
  onAct(act: NonNullable<Answer["act"]>): void;
}) {
  // One message's options are open at a time.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const toggle = (key: string) => setOpenFor((o) => (o === key ? null : key));
  const optionsOf = (key: string) => {
    const close = (act: (words: string) => void) => (words: string) => {
      setOpenFor(null);
      act(words);
    };
    return { ...said, onEdit: close(said.onEdit), onSendAgain: close(said.onSendAgain), open: openFor === key, onToggle: () => toggle(key) };
  };
  const before = earlier.slice(-12);
  return (
    <>
      {before.length > 0 ? (
        <section aria-label="Earlier on this project" className="grid gap-3">
          <h4 className="text-xs font-medium text-ink-3">Earlier on this project</h4>
          {before.map((e) => (
            <div key={e.id} className="grid gap-1.5">
              <Said words={e.words} spoken={e.inputMethod === "voice"} at={e.at} options={optionsOf(`said:${e.id}`)} />
              <div className="grid gap-1 pr-6">
                {e.reply ? <p className="break-words text-sm text-ink-2">{e.reply}</p> : null}
                <OutcomeLine status={EARLIER[e.outcome].status} label={EARLIER[e.outcome].label} />
              </div>
            </div>
          ))}
          {turns.length > 0 ? <h4 className="border-t border-line pt-3 text-xs font-medium text-ink-3">This visit</h4> : null}
        </section>
      ) : null}
      {turns.map((t) => {
        const card = waitingId === t.id ? waitingCard : importId === t.id ? importCard : filesId === t.id ? filesCard : null;
        const outcome = OUTCOME[t.outcome];
        const takeBack = (t.outcome === "applied" || t.outcome === "done") && (t.patch || t.imported) && !readOnly;
        return (
          <div key={t.id} data-turn={t.id} className="grid gap-1.5">
            <Said words={t.words} spoken={t.inputMethod === "voice"} at={new Date(t.at).toISOString()} scans={t.scans} options={optionsOf(`said:${t.id}`)} />
            {card ? (
              <div data-waiting={waitingId === t.id ? "" : undefined} data-import={importId === t.id ? "" : undefined} data-files={filesId === t.id ? "" : undefined} className="grid gap-1.5">
                {t.say && importId === t.id ? <p className="break-words text-sm text-ink-2">{t.say}</p> : null}
                <Answered t={t} onGo={onGo} onAct={onAct} />
                {card}
              </div>
            ) : (
              <div className="grid gap-2 pr-6">
                {t.say && t.outcome !== "failed" ? <p className="break-words text-sm text-ink-2">{t.say}</p> : null}
                <Answered t={t} onGo={onGo} onAct={onAct} />
                {t.outcome === "failed" ? (
                  <p className="flex items-start gap-1.5 text-sm text-ink">
                    <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-caution" aria-hidden />
                    <span className="min-w-0 break-words">{t.message || "That wasn't done."}</span>
                  </p>
                ) : outcome && !(t.outcome === "suggested" && !t.open) ? (
                  <OutcomeLine status={outcome.status} label={outcome.label}>
                    {extraWords(t, outcome.label)}
                  </OutcomeLine>
                ) : null}
                {t.changed?.length && t.outcome !== "failed" ? (
                  <More
                    list={t.changed}
                    first={8}
                    className="grid list-disc gap-0.5 pl-5 text-label text-ink-2"
                    draw={(c, i) => (
                      <li key={i} className="break-words">
                        {c}
                      </li>
                    )}
                  />
                ) : null}
                {t.after ? <p className="break-words text-label text-ink-2">{t.after}</p> : null}
                {t.dropped.length > 0 && t.outcome !== "failed" ? (
                  <More
                    list={t.dropped}
                    first={4}
                    className="grid gap-1 text-label text-ink-2"
                    draw={(d, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <WarningCircleIcon size={14} weight="fill" className="mt-0.5 shrink-0 text-caution" aria-hidden />
                        <span className="min-w-0 break-words">
                          <span className="text-ink">Left out: {d.what}.</span> {d.why}
                        </span>
                      </li>
                    )}
                  />
                ) : null}
                {more(t)}
                <div className="-ml-2.5 flex flex-wrap items-center gap-1">
                  {takeBack ? (
                    <button type="button" onClick={() => onTakeBack(t)} className={SMALL}>
                      <ArrowCounterClockwiseIcon size={14} weight="bold" aria-hidden />
                      Take back
                    </button>
                  ) : null}
                  {onSheet && (takeBack || t.ops.some((o) => o.kind === "view")) ? (
                    <button type="button" onClick={onSheet} className={SMALL}>
                      <EyeIcon size={14} weight="bold" aria-hidden />
                      See it on the sheet
                    </button>
                  ) : null}
                  {t.outcome === "failed" && !t.scans ? (
                    <>
                      <button type="button" onClick={() => said.onSendAgain(t.words)} className={SMALL}>
                        <ArrowClockwiseIcon size={14} weight="bold" aria-hidden />
                        Send again
                      </button>
                      <button type="button" onClick={() => said.onEdit(t.words)} className={SMALL}>
                        <PencilSimpleIcon size={14} weight="bold" aria-hidden />
                        Change the words
                      </button>
                    </>
                  ) : null}
                  {replyText(t) && t.outcome !== "discarded" ? <OptionsButton open={openFor === `reply:${t.id}`} label={`Options for the reply to "${t.words.slice(0, 40)}"`} onToggle={() => toggle(`reply:${t.id}`)} /> : null}
                  {openFor === `reply:${t.id}` ? (
                    <span role="group" aria-label="The reply" className="inline-flex flex-wrap gap-1 motion-safe:animate-[usage-in_160ms_cubic-bezier(0.16,1,0.3,1)_both]">
                      <CopyButton text={replyText(t)} />
                      {replySpoken(t).length > 0 && canRead(t) ? (
                        <button type="button" onClick={() => onRead(t)} className={SMALL}>
                          {reading === t.id ? <StopIcon size={14} weight="fill" aria-hidden /> : <SpeakerHighIcon size={14} weight="bold" aria-hidden />}
                          {reading === t.id ? "Stop reading" : "Read aloud"}
                        </button>
                      ) : null}
                    </span>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        );
      })}
      {readingPlan ? (
        <div className="grid gap-1.5">
          <Said words={readingPlan.reading.words} spoken={readingPlan.reading.method === "voice"} at={new Date(readingPlan.reading.at).toISOString()} scans={readingPlan.reading.scans} />
          <ReadingCard reading={readingPlan.reading} onStop={readingPlan.stop} />
        </div>
      ) : null}
      {sending ? (
        <div className="grid gap-1.5">
          <Said words={sending.words} spoken={sending.method === "voice"} at={new Date(sending.at).toISOString()} />
          <OutcomeLine status="working" label="Working it out" />
        </div>
      ) : null}
    </>
  );
}
