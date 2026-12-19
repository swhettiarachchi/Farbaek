"use client";

/**
 * Lettering styles (stage 371, ADR 0379): ready-made ones, the workspace's saved ones, and this plan's own saved by name. Using one letters
 * the whole plan in a press, as one undo step; what a style doesn't hold (the words, where they stand, the angle a piece is turned to)
 * stays the plan's.
 */
import { CaretDownIcon, FloppyDiskIcon, ImageIcon, PushPinIcon, TextAaIcon } from "@/components/icons";
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { archiveLetteringAction, chooseLetteringAction, saveLetteringAction, type LetteringState } from "@/app/app/survey/actions";
import { buttonClasses } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { LABEL_CLASSES, inputClasses } from "@/components/ui/field";
import type { SurveyDocument } from "@/core/survey/document";
import { sameStyles, stylesOf } from "@/core/survey/lettering/edit";
import { LETTERING_PRESETS, presetById } from "@/core/survey/lettering/presets";
import { letteringSummary, type LetteringProfile } from "@/core/survey/lettering/profile";
import { styleSample } from "@/core/survey/lettering/sample";
import type { LetteringStyles } from "@/core/survey/lettering/style";
import { SheetSvg } from "../sheet-svg";
import { LearnLettering, type LearnSetup, type LearnTools } from "./learn-lettering";
import type { LetteringTools } from "./use-lettering";

export interface LetteringSetup {
  profiles: LetteringProfile[];
  /** The signed-in person, for "my new plans start with it"; null where nobody is. */
  userId: string | null;
  /** Why styles can't be saved here (the Sample, a viewer), or null. */
  cannotSave: string | null;
  /** Reading an old plan's lettering (stage 371). */
  learn: LearnSetup;
}

/** What the assistant opened the styles for (stage 371): to take the lettering from an old plan, or to save this plan's by name. */
export interface StyleAsk {
  id: number;
  what: "learn" | "save";
  name: string;
  scans: readonly File[];
}

/** A style's look on the paper's white, in either look of the app. */
export function StyleSample({ styles, label }: { styles: LetteringStyles; label: string }) {
  const sample = useMemo(() => styleSample(styles), [styles]);
  return (
    <div data-theme="light" className="rounded-sm bg-surface px-3 py-2 ring-1 ring-line">
      <SheetSvg page={sample.page} viewBox={sample.viewBox} label={`${label}: a title, a boundary note, and codes with figures`} className="h-16 w-full" />
    </div>
  );
}

export function StylesPanel({ tools, doc, readOnly, setup, profiles, onProfiles, ask, learning }: {
  tools: LetteringTools;
  doc: SurveyDocument;
  readOnly: boolean;
  setup: LetteringSetup;
  /** The saved styles as they are now: the editor keeps them, since the assistant uses them by name. */
  profiles: LetteringProfile[];
  onProfiles: (p: LetteringProfile[]) => void;
  ask: StyleAsk | null;
  learning: LearnTools;
}) {
  const id = useId();
  const [open, setOpen] = useState(ask !== null);
  const [learn, setLearn] = useState(ask?.what === "learn");
  const [more, setMore] = useState<string | null>(null);
  const [name, setName] = useState(ask?.what === "save" ? ask.name : "");
  const card = useRef<HTMLDivElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  // Opened by the assistant: brought into view, at the part it was opened for.
  const askedFor = ask?.what ?? null;
  useEffect(() => {
    if (!askedFor) return;
    const t = window.setTimeout(() => {
      (askedFor === "save" ? nameField.current : card.current)?.scrollIntoView({ block: askedFor === "save" ? "center" : "start", behavior: "smooth" });
      if (askedFor === "save") nameField.current?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(t);
  }, [askedFor]);
  const [mine, setMine] = useState(true);
  const [keepOwn, setKeepOwn] = useState(true);
  const [said, setSaid] = useState<{ tone: "done" | "error"; text: string } | null>(null);
  const [busy, start] = useTransition();
  const now = useMemo(() => stylesOf(doc), [doc]);
  const has = Boolean(now.base || now.roles);
  const from = doc.lettering?.from;
  const source = from ? (presetById(from.id)?.styles ?? profiles.find((p) => p.id === from.id)?.styles ?? null) : null;
  const changed = source !== null && !sameStyles(now, source);
  const pieces = Object.entries(doc.lettering?.items ?? {}).filter(([, s]) => Object.keys(s).some((k) => k !== "turn" && k !== "hidden")).length;
  const take = (r: LetteringState) => {
    setSaid({ tone: r.status, text: r.message });
    if (r.status === "done") onProfiles(r.profiles);
    return r.status === "done";
  };
  const run = (work: () => Promise<LetteringState>, after?: () => void) =>
    start(async () => {
      try {
        if (take(await work())) after?.();
      } catch {
        setSaid({ tone: "error", text: "Farbaek couldn't be reached, so nothing was saved. Check your connection and try again." });
      }
    });
  const use = (s: LetteringStyles, as: { id: string; name: string }) => {
    const r = tools.apply(s, as, { keepOwn: keepOwn && pieces > 0 });
    setSaid(r.changed ? { tone: "done", text: `The plan is lettered in ${as.name}. Undo puts it back.` } : r.left.length > 0 ? { tone: "error", text: r.left.join(" ") } : { tone: "done", text: `The plan is already lettered in ${as.name}, so nothing changed.` });
  };
  const title = !has ? "The sheet's own" : from ? `${from.name}${changed ? ", changed on this plan" : ""}` : "Set on this plan";

  const row = (key: string, styleName: string, about: string, styles: LetteringStyles, profile: LetteringProfile | null) => {
    const isMine = profile !== null && setup.userId !== null && profile.usedBy.includes(setup.userId);
    const shown = more === key;
    return (
      <li key={key} className="grid gap-2 border-t border-line py-3 first:border-t-0 first:pt-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-ink">{styleName}</p>
            {isMine ? <p className="text-label text-ink-3">Your new plans start with it</p> : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" aria-label={`Use it: ${styleName}`} disabled={readOnly} onClick={() => use(styles, { id: key, name: styleName })} className={buttonClasses("secondary", "sm")}>
              Use it
            </button>
            <button type="button" aria-expanded={shown} aria-label={`More about ${styleName}`} onClick={() => setMore(shown ? null : key)} className={buttonClasses("ghost", "icon")}>
              <CaretDownIcon size={16} weight="bold" aria-hidden className={`motion-safe:transition-transform motion-safe:duration-200 ${shown ? "rotate-180" : ""}`} />
            </button>
          </div>
        </div>
        <StyleSample styles={styles} label={styleName} />
        {shown ? (
          <div className="grid gap-3">
            {about ? <p className="text-sm text-ink-2">{about}</p> : null}
            <ul className="grid gap-0.5 text-label text-ink-3">
              {letteringSummary(styles).map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            {setup.cannotSave ? (
              <p className="text-label text-ink-3">{setup.cannotSave}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={isMine}
                  disabled={busy}
                  // A ready-made style is nobody's until it's saved: choosing it keeps a copy in the workspace.
                  onClick={() => run(() => (profile ? chooseLetteringAction({ profileId: isMine ? null : profile.id }) : saveLetteringAction({ profileId: null, baseVersion: null, name: styleName, styles, about, mine: true })))}
                  className={buttonClasses("secondary", "sm")}
                >
                  <PushPinIcon size={16} weight="bold" aria-hidden /> {isMine ? "Stop starting my plans with it" : "Start my new plans with it"}
                </button>
                {profile ? (
                  <>
                    <button type="button" disabled={busy || !has || sameStyles(now, styles)} onClick={() => run(() => saveLetteringAction({ profileId: profile.id, baseVersion: profile.version, name: profile.name, styles: now }))} className={buttonClasses("secondary", "sm")}>
                      <FloppyDiskIcon size={16} weight="bold" aria-hidden /> Save this plan&apos;s lettering into it
                    </button>
                    <Rename key={profile.name} profile={profile} busy={busy} onRename={(to) => run(() => saveLetteringAction({ profileId: profile.id, baseVersion: profile.version, name: to, styles: null }))} />
                    <ConfirmAction
                      fields={{}}
                      trigger="Archive"
                      triggerVariant="ghost"
                      question={`Archive ${profile.name}? It's no longer offered to anyone in this workspace. Plans lettered with it keep their lettering.`}
                      confirmLabel="Archive it"
                      pendingLabel="Archiving…"
                      action={async () => {
                        const r = await archiveLetteringAction({ profileId: profile.id });
                        take(r);
                        return { status: r.status, message: r.message };
                      }}
                    />
                  </>
                ) : null}
              </div>
            )}
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <div ref={card} className="scroll-mt-20 rounded-md bg-surface ring-1 ring-line">
      <button type="button" aria-expanded={open} aria-controls={`${id}-styles`} onClick={() => setOpen((v) => !v)} className="flex min-h-14 w-full items-center gap-3 rounded-md px-4 py-2.5 text-left transition-colors duration-150 hover:bg-canvas-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <TextAaIcon size={20} weight="bold" aria-hidden className="shrink-0 text-ink-3" />
        <span className="min-w-0 flex-1">
          <span className="block text-label text-ink-3">Lettering style</span>
          <span className="block truncate text-sm font-medium text-ink">{title}</span>
        </span>
        <CaretDownIcon size={16} weight="bold" aria-hidden className={`shrink-0 text-ink-3 motion-safe:transition-transform motion-safe:duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {said ? (
        <p role={said.tone === "error" ? "alert" : "status"} className={`px-4 pb-3 text-sm ${said.tone === "error" ? "text-failed" : "text-ink-2"}`}>
          {said.text}
        </p>
      ) : null}
      {open ? (
        <div id={`${id}-styles`} className="grid gap-4 border-t border-line p-4">
          {pieces > 0 && !learn ? (
            <label className="flex min-h-11 items-center gap-2.5 text-sm text-ink-2">
              <input type="checkbox" checked={keepOwn} onChange={(e) => setKeepOwn(e.target.checked)} className="size-5 shrink-0 accent-[var(--color-accent)]" />
              Keep the {pieces === 1 ? "one piece I changed by itself" : `${pieces} pieces I changed one by one`}
            </label>
          ) : null}
          {learn ? (
            <LearnLettering
              setup={setup.learn}
              tools={learning}
              doc={doc}
              scans={ask?.what === "learn" ? ask.scans : []}
              pieces={pieces}
              cannotSave={setup.cannotSave}
              onSaved={take}
              onClose={(text) => {
                setLearn(false);
                if (text) setSaid({ tone: "done", text });
              }}
            />
          ) : (
            <button type="button" onClick={() => setLearn(true)} className={buttonClasses("secondary", "sm", "w-fit")}>
              <ImageIcon size={16} weight="bold" aria-hidden /> Take it from an old plan
            </button>
          )}
          {profiles.length > 0 ? (
            <section aria-label="Saved styles" className="grid gap-2">
              <p className="text-xs font-medium text-ink-3">Saved in this workspace</p>
              <ul>{profiles.map((p) => row(p.id, p.name, p.about, p.styles, p))}</ul>
            </section>
          ) : null}
          <section aria-label="Ready-made styles" className="grid gap-2">
            <p className="text-xs font-medium text-ink-3">Ready-made</p>
            <ul>{LETTERING_PRESETS.map((p) => row(p.id, p.name, p.about, p.styles, null))}</ul>
          </section>
          <form
            className="grid gap-3 border-t border-line pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => saveLetteringAction({ profileId: null, baseVersion: null, name, styles: now, mine }), () => setName(""));
            }}
          >
            <div className="grid gap-1.5">
              <label htmlFor={`${id}-name`} className={LABEL_CLASSES}>
                Save this plan&apos;s lettering as a style
              </label>
              <input ref={nameField} id={`${id}-name`} value={name} maxLength={80} autoComplete="off" disabled={Boolean(setup.cannotSave) || !has} onChange={(e) => setName(e.target.value)} placeholder="Boundary plans" className={inputClasses()} />
            </div>
            {setup.cannotSave || !has ? (
              <p className="text-label text-ink-3">{setup.cannotSave ?? "Change how the words look first, or use a style above: then it can be saved by name."}</p>
            ) : (
              <label className="flex min-h-11 items-center gap-2.5 text-sm text-ink-2">
                <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="size-5 shrink-0 accent-[var(--color-accent)]" />
                Start my new plans with it
              </label>
            )}
            <button type="submit" disabled={Boolean(setup.cannotSave) || !has || !name.trim() || busy} className={buttonClasses("secondary", "sm", "w-fit")}>
              <FloppyDiskIcon size={16} weight="bold" aria-hidden /> {busy ? "Saving…" : "Save the style"}
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

function Rename({ profile, busy, onRename }: { profile: LetteringProfile; busy: boolean; onRename: (name: string) => void }) {
  const id = useId();
  const [to, setTo] = useState<string | null>(null);
  if (to === null)
    return (
      <button type="button" disabled={busy} onClick={() => setTo(profile.name)} className={buttonClasses("ghost", "sm")}>
        Rename
      </button>
    );
  return (
    <form
      className="flex w-full flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (to.trim() && to.trim() !== profile.name) onRename(to.trim());
        setTo(null);
      }}
    >
      <div className="grid min-w-0 flex-1 gap-1.5">
        <label htmlFor={id} className={LABEL_CLASSES}>
          New name
        </label>
        <input id={id} value={to} maxLength={80} autoComplete="off" onChange={(e) => setTo(e.target.value)} className={inputClasses()} />
      </div>
      <button type="submit" disabled={busy || !to.trim()} className={buttonClasses("secondary", "sm")}>
        Rename
      </button>
    </form>
  );
}
