"use client";

/**
 * The conversation beside the sheet (stage 363, ADR 0371): what the surveyor asked and what came of it, oldest first, with earlier
 * visits from the project's record above this visit's. A turn that waits for the surveyor shows its card in place; one that is done
 * says what was done in a line, with Take back while that still holds. Every figure here was written by code from the plan. A reply's
 * own sentence is the model's, shown as text and marked as the assistant's words.
 */
import type { ReactNode } from "react";
import { ArrowCounterClockwiseIcon, ArrowUUpLeftIcon, MicrophoneIcon, WarningCircleIcon } from "@/components/icons";
import { LocalTime } from "@/components/ui/local-time";
import { buttonClasses } from "@/components/ui/button";
import { StatusGlyph, type Status } from "@/components/ui/status-badge";
import type { Answer } from "@/core/survey/assistant/answer";
import type { EarlierTurn } from "@/core/survey/assistant/ops";
import type { Outcome, Turn } from "./assistant-context";
import { AnswerBlock } from "./cards";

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

/** The surveyor's own words, on their side of the conversation. */
function Said({ words, spoken, at }: { words: string; spoken: boolean; at: string }) {
  return (
    <div className="ml-auto grid max-w-[88%] justify-items-end gap-0.5">
      <p className="break-words rounded-md bg-canvas-2 px-3 py-2 text-sm text-ink ring-1 ring-line">{words}</p>
      <p className="flex items-center gap-1 text-xs text-ink-3">
        {spoken ? <MicrophoneIcon size={14} weight="bold" aria-hidden /> : null}
        <span className="sr-only">{spoken ? "Spoken" : "Typed"}, </span>
        <LocalTime iso={at} />
      </p>
    </div>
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

export function Thread({
  turns,
  earlier,
  waitingId,
  readOnly,
  onUseAgain,
  onTakeBack,
  onGo,
  onAct,
}: {
  turns: readonly Turn[];
  earlier: readonly EarlierTurn[];
  /** The turn that waits for the surveyor now: its card is drawn after the conversation, so here it is only their words. */
  waitingId: string | null;
  readOnly: boolean;
  onUseAgain(words: string): void;
  onTakeBack(t: Turn): void;
  onGo(go: NonNullable<Answer["go"]>): void;
  onAct(act: NonNullable<Answer["act"]>): void;
}) {
  // This visit's own turns are listed in full below, so the record's copies of them are left out.
  const mine = new Set(turns.map((t) => t.serverId).filter(Boolean));
  const before = earlier.filter((e) => !mine.has(e.id)).slice(-12);
  return (
    <>
      {before.length > 0 ? (
        <section aria-label="Earlier on this project" className="grid gap-3">
          <h4 className="text-xs font-medium text-ink-3">Earlier on this project</h4>
          {before.map((e) => (
            <div key={e.id} className="grid gap-1.5">
              <Said words={e.words} spoken={e.inputMethod === "voice"} at={e.at} />
              <div className="grid gap-1 pr-6">
                {e.reply ? <p className="break-words text-sm text-ink-2">{e.reply}</p> : null}
                <OutcomeLine status={EARLIER[e.outcome].status} label={EARLIER[e.outcome].label} />
                <div>
                  <button type="button" onClick={() => onUseAgain(e.words)} className={buttonClasses("ghost", "sm", "!px-2 text-xs")}>
                    <ArrowUUpLeftIcon size={14} weight="bold" aria-hidden />
                    Use again
                  </button>
                </div>
              </div>
            </div>
          ))}
          {turns.length > 0 ? <h4 className="border-t border-line pt-3 text-xs font-medium text-ink-3">This visit</h4> : null}
        </section>
      ) : null}
      {turns.map((t) => {
        const waiting = waitingId === t.id;
        const outcome = OUTCOME[t.outcome];
        const takeBack = (t.outcome === "applied" || t.outcome === "done") && t.patch && !readOnly;
        return (
          <div key={t.id} className="grid gap-1.5">
            <Said words={t.words} spoken={t.inputMethod === "voice"} at={new Date(t.at).toISOString()} />
            {waiting ? null : (
              <div className="grid gap-2 pr-6">
                {t.say && t.outcome !== "failed" ? <p className="break-words text-sm text-ink-2">{t.say}</p> : null}
                {t.answers.map((a, i) => (
                  <div key={i} className="rounded-md bg-surface p-3 ring-1 ring-line">
                    <AnswerBlock answer={a} narrow onGo={onGo} onAct={onAct} />
                    <p className="mt-2 text-xs text-ink-3">Worked out from the plan by Farbaek&apos;s survey engine, not by the AI.</p>
                  </div>
                ))}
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
                  <ul className="grid list-disc gap-0.5 pl-5 text-label text-ink-2">
                    {t.changed.slice(0, 8).map((c, i) => (
                      <li key={i} className="break-words">
                        {c}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {t.after ? <p className="break-words text-label text-ink-2">{t.after}</p> : null}
                {t.dropped.length > 0 && t.outcome !== "failed" ? (
                  <ul className="grid gap-1 text-label text-ink-2">
                    {t.dropped.slice(0, 4).map((d, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <WarningCircleIcon size={14} weight="fill" className="mt-0.5 shrink-0 text-caution" aria-hidden />
                        <span className="min-w-0 break-words">
                          <span className="text-ink">Left out: {d.what}.</span> {d.why}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {takeBack || t.outcome === "failed" ? (
                  <div className="flex flex-wrap gap-1">
                    {takeBack ? (
                      <button type="button" onClick={() => onTakeBack(t)} className={buttonClasses("ghost", "sm", "!px-2 text-xs")}>
                        <ArrowCounterClockwiseIcon size={14} weight="bold" aria-hidden />
                        Take back
                      </button>
                    ) : null}
                    {t.outcome === "failed" ? (
                      <button type="button" onClick={() => onUseAgain(t.words)} className={buttonClasses("ghost", "sm", "!px-2 text-xs")}>
                        <ArrowUUpLeftIcon size={14} weight="bold" aria-hidden />
                        Change the words
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
