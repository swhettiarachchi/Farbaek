"use client";

/**
 * "Take the lettering from an old plan" (stage 371, ADR 0381). The surveyor gives a photo or scan of a plan lettered their way; its words
 * are found, their letters measured on this device, and each kind shown beside the words it was measured from before anything is used. The
 * old plan says only how words look: none of its names, figures or dates come near this plan.
 */
import { ArrowClockwiseIcon, CheckIcon, FloppyDiskIcon, UploadSimpleIcon } from "@/components/icons";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { findLetteringAction } from "@/app/app/survey/ai-actions";
import { saveLetteringAction, type LetteringState } from "@/app/app/survey/actions";
import { buttonClasses } from "@/components/ui/button";
import { LABEL_CLASSES, inputClasses } from "@/components/ui/field";
import { PAPER_SIZES, type PaperSize, type SurveyDocument } from "@/core/survey/document";
import { learnStyle, learnedOnto, mmPerPixel, type FoundWords, type LearnedKind, type MeasuredLine, type Nearness, type Part } from "@/core/survey/lettering/learn";
import { sampleFound, sampleScanDocument } from "@/core/survey/lettering/sample-scan";
import { wordsIn } from "@/core/survey/lettering/sample";
import { roleName, type LetterRole, type LetteringStyles } from "@/core/survey/lettering/style";
import { sheetSvg } from "@/core/survey/export/svg";
import type { SheetPage } from "@/core/survey/sheet/scene";
import { SheetSvg } from "../sheet-svg";
import { measureFound, openPicture, toSend, turned, type PlanPicture } from "./scan";

export interface LearnSetup {
  projectId: string;
  /** Who reads the picture, by name. */
  provider: string;
  /** Why nothing can be sent to be read here, or null. */
  off: string | null;
  /** The project's own kept scans of old plans. */
  kept: { sha256: string; fileName: string; mime: string }[];
  /** The Sample: a made-up old plan can be tried, with nothing sent. */
  sample: boolean;
}

export interface LearnTools {
  /** Why the plan can't be changed at all (a viewer, an approval), or null. */
  locked: string | null;
  compose: (d: SurveyDocument) => SheetPage[];
  /** Shows the plan on the sheet as it would be lettered, until null. */
  onShow: (d: SurveyDocument | null) => void;
  /** Letters the plan with it, as one step to undo. */
  onUse: (styles: LetteringStyles, as: { id: string; name: string }, keepOwn: boolean) => void;
}

/** Said only where it isn't close: that is what needs a look. */
const NEAR: Readonly<Record<Nearness, string | null>> = { close: null, near: "Near the print, not the same.", rough: "Only roughly like the print: none of the letterings here is near it." };
const ONLY = { id: "old-plan", name: "From an old plan" };

type Step =
  | { at: "choose" }
  | { at: "finding" }
  | { at: "measuring"; done: number; of: number }
  | { at: "found"; found: FoundWords; lines: MeasuredLine[]; dark: number };

export function LearnLettering({ setup, tools, doc, scans, pieces, cannotSave, onSaved, onClose }: {
  setup: LearnSetup;
  tools: LearnTools;
  doc: SurveyDocument;
  /** Scans given to the assistant, to take the lettering from. */
  scans: readonly File[];
  /** How many pieces were lettered one by one on this plan. */
  pieces: number;
  cannotSave: string | null;
  onSaved: (r: LetteringState) => boolean;
  onClose: (said: string | null) => void;
}) {
  const id = useId();
  const [picture, setPicture] = useState<PlanPicture | null>(null);
  const [step, setStep] = useState<Step>({ at: "choose" });
  const [paper, setPaper] = useState<PaperSize>("A4");
  const [off, setOff] = useState<ReadonlySet<LetterRole>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [mine, setMine] = useState(true);
  const [keepOwn, setKeepOwn] = useState(true);
  const [shown, setShown] = useState(true);
  const [busy, setBusy] = useState(false);
  // Each read has its number: a stop, another picture or leaving the page makes the one under way nobody's.
  const turn = useRef(0);
  const file = useRef<HTMLInputElement>(null);
  const { onShow } = tools;

  const open = async (blob: Blob, called: string) => {
    const mineNow = ++turn.current;
    setProblem(null);
    setStep({ at: "choose" });
    setBusy(true);
    const r = await openPicture(blob, called);
    if (turn.current !== mineNow) return;
    setBusy(false);
    if ("error" in r) {
      setPicture(null);
      setProblem(r.error);
    } else setPicture(r.picture);
  };
  const openKept = async (k: LearnSetup["kept"][number]) => {
    const mineNow = ++turn.current;
    setProblem(null);
    setBusy(true);
    try {
      const res = await fetch(`/app/survey/${setup.projectId}/read-source/${k.sha256}`);
      if (!res.ok) throw new Error("scan");
      const blob = await res.blob();
      if (turn.current === mineNow) await open(new Blob([blob], { type: k.mime }), k.fileName);
    } catch {
      if (turn.current !== mineNow) return;
      setBusy(false);
      setProblem("That scan couldn't be opened. Choose the file itself.");
    }
  };

  // Scans given with words to the assistant are opened as if they were chosen here.
  const given = useRef(scans);
  useEffect(() => {
    const first = given.current[0];
    const turns = turn;
    if (first) void open(first, first.name);
    return () => void turns.current++;
  }, []);

  const measure = async (p: PlanPicture, found: FoundWords, mineNow: number) => {
    if (found.lines.length === 0) {
      setStep({ at: "choose" });
      return setProblem("No printed words of a plan were found in the picture. Use one that shows the whole sheet, sharp and evenly lit.");
    }
    setStep({ at: "measuring", done: 0, of: found.lines.length });
    const measured = await measureFound(p, found, { step: (done, of) => turn.current === mineNow && setStep({ at: "measuring", done, of }), stopped: () => turn.current !== mineNow });
    if (!measured || turn.current !== mineNow) return;
    const { lines, dark } = measured;
    if (!lines.some((l) => l.fit)) {
      setStep({ at: "choose" });
      return setProblem("The words were found, but their letters are too small or too faint in the picture to measure. Use a sharper photo, or scan the plan at a higher resolution.");
    }
    setOff(new Set());
    setShown(true);
    setStep({ at: "found", found, lines, dark });
  };

  const read = async (p: PlanPicture, again = false) => {
    const mineNow = ++turn.current;
    setProblem(null);
    setStep({ at: "finding" });
    try {
      const form = new FormData();
      // The press on the button under the line that says where the picture goes is the say-so.
      form.set("consent", "yes");
      form.set("projectId", setup.projectId);
      form.append("photo", await toSend(p));
      const r = await findLetteringAction(form);
      if (turn.current !== mineNow) return;
      if (r.status === "error") {
        setStep({ at: "choose" });
        return setProblem(r.message);
      }
      if (r.found.turn !== 0) {
        const straight = turned(p, r.found.turn);
        setPicture(straight);
        if (!again) return void read(straight, true);
        setStep({ at: "choose" });
        return setProblem("Farbaek couldn't tell which way up the picture is. Turn it until its words read, then press again.");
      }
      await measure(p, r.found, mineNow);
    } catch {
      if (turn.current !== mineNow) return;
      setStep({ at: "choose" });
      setProblem("The picture didn't arrive, or the connection dropped. Nothing was changed. Try again.");
    }
  };

  const trySample = async () => {
    const mineNow = ++turn.current;
    setProblem(null);
    setStep({ at: "finding" });
    try {
      const page = tools.compose(sampleScanDocument(doc))[0]!;
      const blob = new Blob([sheetSvg(page, { title: "A sample old plan", description: "Made up, for trying this" })], { type: "image/svg+xml" });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = document.createElement("canvas");
      const k = 2600 / Math.max(page.widthMm, page.heightMm);
      [canvas.width, canvas.height] = [Math.round(page.widthMm * k), Math.round(page.heightMm * k)];
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.fillStyle = "#f4f1ea";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.globalCompositeOperation = "multiply";
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
      context.globalCompositeOperation = "source-over";
      URL.revokeObjectURL(url);
      if (turn.current !== mineNow) return;
      const p = { name: "a sample old plan", canvas };
      setPicture(p);
      await measure(p, sampleFound(page), mineNow);
    } catch {
      if (turn.current !== mineNow) return;
      setStep({ at: "choose" });
      setProblem("The sample old plan couldn't be drawn in this browser.");
    }
  };

  const learned = useMemo(() => (step.at === "found" && picture ? learnStyle(step.lines, mmPerPixel(step.found.frame, picture.canvas.width, picture.canvas.height, paper), step.dark) : null), [step, picture, paper]);
  const roles = useMemo(() => new Set((learned?.kinds ?? []).map((k) => k.role).filter((r) => !off.has(r))), [learned, off]);
  const { compose } = tools;
  const result = useMemo(() => (learned && roles.size > 0 ? learnedOnto(doc, learned, roles, ONLY, (d) => compose(d).flatMap((p) => p.items), keepOwn && pieces > 0) : null), [learned, roles, doc, compose, keepOwn, pieces]);
  useEffect(() => {
    onShow(result && shown ? result.document : null);
  }, [result, shown, onShow]);
  useEffect(() => () => onShow(null), [onShow]);

  const stop = () => {
    turn.current++;
    setStep({ at: "choose" });
  };
  const use = () => {
    if (!result) return;
    onShow(null);
    tools.onUse(result.styles, ONLY, keepOwn && pieces > 0);
    onClose("The plan is lettered like the old one. Undo puts it back.");
  };
  const save = async () => {
    if (!result || !name.trim()) return;
    setBusy(true);
    setProblem(null);
    try {
      const r = await saveLetteringAction({ profileId: null, baseVersion: null, name: name.trim(), styles: result.styles, about: "Measured from an old plan.", mine });
      if (!onSaved(r)) return setProblem(r.message);
      onShow(null);
      if (!tools.locked) tools.onUse(result.styles, { id: (r.status === "done" ? r.savedId : undefined) ?? ONLY.id, name: name.trim() }, keepOwn && pieces > 0);
      onClose(tools.locked ? r.message : `${r.message} This plan is lettered in it too, and Undo puts it back.`);
    } catch {
      setProblem("Farbaek couldn't be reached, so nothing was saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const working = step.at === "finding" || step.at === "measuring";
  return (
    <section aria-label="Take the lettering from an old plan" className="grid gap-4 rounded-sm bg-canvas-2 p-3.5 ring-1 ring-line">
      <div className="grid gap-1">
        <h3 className="text-sm font-medium text-ink">Take the lettering from an old plan</h3>
        <p className="text-sm text-ink-2">Farbaek measures how its words are lettered and letters this plan the same way. Nothing the old plan says is put on this one.</p>
      </div>

      {step.at !== "found" ? (
        <>
          {setup.kept.length > 0 && !picture && !working ? (
            <div className="grid gap-2">
              <p className="text-xs font-medium text-ink-3">Kept with this plan</p>
              <ul className="grid gap-1.5">
                {setup.kept.map((k) => (
                  <li key={k.sha256}>
                    <button type="button" disabled={busy || setup.off !== null} onClick={() => void openKept(k)} className={buttonClasses("secondary", "sm", "max-w-full")}>
                      <span className="truncate">{k.fileName}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {picture ? (
            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-sm text-ink-2">{picture.name}</p>
                {!working && !setup.sample ? (
                  <button type="button" onClick={() => setPicture(turned(picture, 90))} className={buttonClasses("ghost", "sm", "shrink-0")}>
                    <ArrowClockwiseIcon size={16} weight="bold" aria-hidden /> Turn
                  </button>
                ) : null}
              </div>
              <Piece picture={picture} at={null} label={`The old plan: ${picture.name}`} className="max-h-72 w-full" />
            </div>
          ) : null}
          {working ? (
            <div className="grid gap-2">
              <p role="status" className="text-sm text-ink-2">
                {step.at === "finding" ? "Finding the words on it…" : `Measuring the letters: ${Math.min(step.done + 1, step.of)} of ${step.of} lines`}
              </p>
              <progress aria-label="Progress" value={step.at === "measuring" ? step.done : undefined} max={step.at === "measuring" ? step.of : undefined} className="h-1.5 w-full accent-[var(--color-accent)]" />
              <button type="button" onClick={stop} className={buttonClasses("secondary", "sm", "w-fit")}>
                Stop
              </button>
            </div>
          ) : setup.sample ? (
            <div className="grid gap-2">
              <p className="text-label text-ink-3">{setup.off ?? "Nothing is sent from the Sample."}</p>
              <button type="button" onClick={() => void trySample()} className={buttonClasses("secondary", "sm", "w-fit")}>
                Try it with a sample old plan
              </button>
            </div>
          ) : (
            <>
              <input ref={file} type="file" accept="image/*,application/pdf" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void open(f, f.name);
              }} />
              {setup.off ? <p className="text-label text-ink-3">{setup.off}</p> : null}
              {picture && !setup.off ? (
                <div className="grid gap-3">
                  <PaperChoice id={`${id}-paper`} paper={paper} onPaper={setPaper} />
                  <p className="text-sm text-ink-2">The picture goes to {setup.provider} to find where its words are. Its letters are measured on this device, and the picture isn&apos;t kept.</p>
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {picture ? (
                  <button type="button" disabled={busy || setup.off !== null} onClick={() => void read(picture)} className={buttonClasses("primary", "sm")}>
                    Measure its lettering
                  </button>
                ) : null}
                <button type="button" disabled={busy || setup.off !== null} onClick={() => file.current?.click()} className={buttonClasses(picture ? "ghost" : "secondary", "sm")}>
                  <UploadSimpleIcon size={16} weight="bold" aria-hidden /> {busy ? "Opening…" : picture ? "Choose another" : "Choose a photo or scan"}
                </button>
              </div>
              {!picture ? <p className="text-label text-ink-3">The whole sheet, sharp and evenly lit, with its border line showing. One sheet at a time.</p> : null}
            </>
          )}
        </>
      ) : null}

      {step.at === "found" && learned && picture ? (
        <>
          <p className="text-sm text-ink">{summaryOf(learned.kinds)}</p>
          {step.found.frame ? <PaperChoice id={`${id}-paper`} paper={paper} onPaper={setPaper} /> : <p className="text-sm text-ink-2">The sheet&apos;s border line isn&apos;t in the picture, so heights couldn&apos;t be measured. The words keep the heights this sheet gives them.</p>}
          {pieces > 0 ? (
            <label className="flex min-h-11 items-center gap-2.5 text-sm text-ink-2">
              <input type="checkbox" checked={keepOwn} onChange={(e) => setKeepOwn(e.target.checked)} className="size-5 shrink-0 accent-[var(--color-accent)]" />
              Keep the {pieces === 1 ? "one piece I changed by itself" : `${pieces} pieces I changed one by one`}
            </label>
          ) : null}
          <label className="flex min-h-11 items-center gap-2.5 text-sm text-ink-2">
            <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} className="size-5 shrink-0 accent-[var(--color-accent)]" />
            Show it on the sheet before I use it
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!result || tools.locked !== null || busy} onClick={use} className={buttonClasses("primary", "sm")}>
              <CheckIcon size={16} weight="bold" aria-hidden /> Use it on this plan
            </button>
            <button type="button" onClick={() => { setStep({ at: "choose" }); setPicture(null); }} className={buttonClasses("ghost", "sm")}>
              Choose another plan
            </button>
          </div>
          {tools.locked ? <p className="text-label text-ink-3">{tools.locked}</p> : null}
          <div className="grid gap-3 border-t border-line pt-4">
            <div className="grid gap-1.5">
              <label htmlFor={`${id}-name`} className={LABEL_CLASSES}>
                Or save it as a style, and use it
              </label>
              <input id={`${id}-name`} value={name} maxLength={80} autoComplete="off" disabled={cannotSave !== null} onChange={(e) => setName(e.target.value)} placeholder="My printed plans" className={inputClasses()} />
            </div>
            {cannotSave ? (
              <p className="text-label text-ink-3">{cannotSave}</p>
            ) : (
              <>
                <label className="flex min-h-11 items-center gap-2.5 text-sm text-ink-2">
                  <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="size-5 shrink-0 accent-[var(--color-accent)]" />
                  Start my new plans with it
                </label>
                <button type="button" disabled={!result || !name.trim() || busy} onClick={() => void save()} className={buttonClasses("secondary", "sm", "w-fit")}>
                  <FloppyDiskIcon size={16} weight="bold" aria-hidden /> {busy ? "Saving…" : "Save the style"}
                </button>
              </>
            )}
          </div>
          <div className="grid gap-3 border-t border-line pt-4">
            <div className="grid gap-1">
              <h4 className="text-sm font-medium text-ink">What was measured</h4>
              <p className="text-label text-ink-3">Each kind as printed on the old plan, over the same words as Farbaek letters them. Untick a kind to letter it as most of the plan is.</p>
            </div>
            <ul className="grid gap-3">
              {learned.kinds.map((k) => (
                <Kind key={k.role} kind={k} picture={picture} styles={result?.styles ?? { base: learned.base, roles: { [k.role]: k.style } }} on={!off.has(k.role)} missing={result?.noHeight.includes(k.role) ?? false} onToggle={() => setOff((now) => new Set(now.has(k.role) ? [...now].filter((r) => r !== k.role) : [...now, k.role]))} />
              ))}
            </ul>
            <p className="text-label text-ink-3">
              {learned.unread.length > 0 ? `Not measured: ${learned.unread.map(roleName).join(", ")}. ` : ""}Kinds that aren&apos;t here take the lettering most of the old plan has, at the height this sheet gives them.
            </p>
          </div>
        </>
      ) : null}

      {problem ? (
        <p role="alert" className="text-sm text-failed">
          {problem}
        </p>
      ) : null}
      <button type="button" onClick={() => { turn.current++; onShow(null); onClose(null); }} className={buttonClasses("ghost", "sm", "w-fit")}>
        Close
      </button>
    </section>
  );
}

/** What most of the old plan is lettered in, in a sentence. */
function summaryOf(kinds: readonly LearnedKind[]): string {
  const count = new Map<string, number>();
  for (const k of kinds) count.set(k.faceName, (count.get(k.faceName) ?? 0) + 1);
  const faces = [...count].sort((a, b) => b[1] - a[1]).map(([f]) => f);
  const leans = [...new Set(kinds.map((k) => Math.round(k.slant)))].sort((a, b) => a - b);
  const lean = leans.every((l) => l === 0) ? "standing straight" : leans.length === 1 ? `leaning ${leans[0]} degrees` : `leaning ${leans[0]} to ${leans[leans.length - 1]} degrees`;
  return `The nearest lettering is ${faces.length > 1 ? `${faces[0]}, with ${faces.slice(1).join(" and ")}` : (faces[0] ?? "the sheet's own")}, ${lean}.`;
}

function PaperChoice({ id, paper, onPaper }: { id: string; paper: PaperSize; onPaper: (p: PaperSize) => void }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className={LABEL_CLASSES}>
        Paper the old plan is printed on
      </label>
      <select id={id} value={paper} onChange={(e) => onPaper(e.target.value as PaperSize)} className={inputClasses()}>
        {(Object.keys(PAPER_SIZES) as PaperSize[]).map((p) => (
          <option key={p} value={p}>
            {p === "A4" ? "A4, or close to it" : p}
          </option>
        ))}
      </select>
    </div>
  );
}

function Kind({ kind: k, picture, styles, on, missing, onToggle }: { kind: LearnedKind; picture: PlanPicture; styles: LetteringStyles; on: boolean; missing: boolean; onToggle: () => void }) {
  const same = useMemo(() => wordsIn({ base: styles.base, roles: { ...styles.roles, [k.role]: k.style } }, k.role, k.words, k.heightMm ?? 2), [styles, k]);
  const look = [k.heightMm !== null ? `about ${k.heightMm} mm high` : null, k.faceName, k.slant !== 0 ? `leaning ${Math.round(k.slant)}°` : "straight", k.wide !== 1 ? `${Math.round(k.wide * 100)}% wide` : null].filter(Boolean).join(", ");
  return (
    <li className="grid gap-2 border-t border-line pt-3 first:border-t-0 first:pt-0">
      <label className="flex min-h-11 items-center gap-2.5">
        <input type="checkbox" checked={on} onChange={onToggle} className="size-5 shrink-0 accent-[var(--color-accent)]" />
        <span className="min-w-0">
          <span className="block text-sm font-medium text-ink">{k.name}</span>
          <span className="block text-label text-ink-3">{look}</span>
        </span>
      </label>
      <div data-theme="light" className="grid gap-1.5 rounded-sm bg-surface px-3 py-2 ring-1 ring-line">
        <Piece picture={picture} at={k.at} label={`${k.name} on the old plan`} className="h-8 w-auto max-w-full" />
        <SheetSvg page={same.page} viewBox={same.viewBox} label={`${k.name} as Farbaek letters them`} className="h-8 w-auto max-w-full" />
      </div>
      {NEAR[k.nearness] || missing ? (
        <p className="text-label text-ink-2">{[NEAR[k.nearness], missing ? "This plan has no such words, so only the look is taken, not the height." : null].filter(Boolean).join(" ")}</p>
      ) : null}
    </li>
  );
}

/** A part of the old plan's picture, or all of it, as it was photographed. */
function Piece({ picture, at, label, className }: { picture: PlanPicture; at: Part | null; label: string; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const { width: w, height: h } = picture.canvas;
    const pad = at ? at.h * 0.35 : 0;
    const [x, y] = at ? [Math.max(0, at.x - pad * (h / w)) * w, Math.max(0, at.y - pad) * h] : [0, 0];
    const [cw, ch] = at ? [Math.min(w - x, (at.w + 2 * pad * (h / w)) * w), Math.min(h - y, (at.h + 2 * pad) * h)] : [w, h];
    const k = at ? Math.min(2, 1200 / cw) : Math.min(1, 900 / Math.max(cw, ch));
    [canvas.width, canvas.height] = [Math.max(1, Math.round(cw * k)), Math.max(1, Math.round(ch * k))];
    context.imageSmoothingQuality = "high";
    context.drawImage(picture.canvas, x, y, cw, ch, 0, 0, canvas.width, canvas.height);
  }, [picture, at]);
  return <canvas ref={ref} role="img" aria-label={label} className={`${className} object-contain object-left`} />;
}
