"use client";

/**
 * The ready messages (stage 364, ADR 0372), shown where the conversation is: press one to send it, or to start it in the message box
 * when its value is the surveyor's to give. Their own, kept on this device, come first. What is offered follows the plan
 * (src/core/survey/assistant/messages.ts), and every one that is sent at once works with the AI off.
 */
import { useId, type KeyboardEvent, type RefObject } from "react";
import { PaperPlaneRightIcon, PencilSimpleIcon, XIcon } from "@/components/icons";
import { KEPT_MOST, type ReadyGroup, type ReadyMessage } from "@/core/survey/assistant/messages";

const ROW = "group flex min-h-11 w-full min-w-0 items-center gap-3 rounded-sm px-3 py-2 text-left text-sm text-ink transition-colors duration-150 hover:bg-canvas-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent";

function Group({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-1.5">
      <h4 id={id} className="px-1 text-label font-medium text-ink-2">
        {title}
      </h4>
      <ul className="grid divide-y divide-line overflow-hidden rounded-md bg-surface p-1 ring-1 ring-line">{children}</ul>
      {note ? <p className="px-1 text-xs text-ink-3">{note}</p> : null}
    </section>
  );
}

export function ReadyMessages({
  groups,
  kept,
  panelRef,
  onSend,
  onFinish,
  onDrop,
  onClose,
}: {
  groups: readonly ReadyGroup[];
  kept: readonly string[];
  panelRef: RefObject<HTMLDivElement | null>;
  onSend(words: string): void;
  onFinish(words: string): void;
  onDrop(words: string): void;
  onClose(refocus: boolean): void;
}) {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    onClose(true);
  };
  const press = (m: ReadyMessage) => (m.how === "send" ? onSend(m.words) : onFinish(m.words));
  return (
    <div ref={panelRef} role="group" aria-label="Ready messages" onKeyDown={onKey} className="grid gap-4 motion-safe:animate-[usage-in_220ms_cubic-bezier(0.16,1,0.3,1)_both]">
      {kept.length > 0 ? (
        <Group title="Yours" note={kept.length >= KEPT_MOST ? `That's all ${KEPT_MOST} this device keeps. Remove one to keep another.` : undefined}>
          {kept.map((w) => (
            <li key={w} className="flex items-center">
              <button type="button" onClick={() => onSend(w)} className={ROW}>
                <span className="line-clamp-2 min-w-0 flex-1 break-words">{w}</span>
                <PaperPlaneRightIcon size={16} weight="bold" className="shrink-0 text-ink-3" aria-hidden />
              </button>
              <button type="button" aria-label={`Remove "${w}" from your ready messages`} title="Remove" onClick={() => onDrop(w)} className="inline-flex tap size-10 shrink-0 items-center justify-center rounded-full text-ink-3 transition-colors duration-150 hover:bg-canvas-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
                <XIcon size={14} weight="bold" aria-hidden />
              </button>
            </li>
          ))}
        </Group>
      ) : null}
      {groups.map((g) => (
        <Group key={g.id} title={g.title}>
          {g.items.map((m) => (
            <li key={m.label}>
              <button type="button" onClick={() => press(m)} className={ROW}>
                <span className="min-w-0 flex-1 break-words">
                  {m.label}
                  {m.how === "finish" ? <span className="sr-only">, opens in the message box for you to finish</span> : null}
                </span>
                {m.how === "send" ? <PaperPlaneRightIcon size={16} weight="bold" className="shrink-0 text-ink-3" aria-hidden /> : <PencilSimpleIcon size={16} weight="bold" className="shrink-0 text-ink-3" aria-hidden />}
              </button>
            </li>
          ))}
        </Group>
      ))}
      <p className="px-1 text-xs text-ink-3">An arrow sends the message. A pencil puts it in the box for you to finish. To keep one of your own, open the options under any message you sent.</p>
    </div>
  );
}
