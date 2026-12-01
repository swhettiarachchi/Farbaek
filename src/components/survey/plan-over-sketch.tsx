"use client";

/**
 * The plan traced over the sketch photo (stage 339, ADR 0342): every point the plan uses at the place the sketch's own numbers put it,
 * the plan's lines between them, and its marks and clitches, so the surveyor can lay one over the other as they'd check a tracing. A
 * line the independent check doubted, or a point where it saw another number or nothing, is drawn in the warning colour and listed
 * beneath. Only a picture: nothing on the plan comes from it.
 */
import { EyeIcon, EyeSlashIcon, WarningCircleIcon } from "@/components/icons";
import { useState } from "react";
import type { SketchOverlay } from "@/core/survey/sketchintel/overlay";
import { buttonClasses } from "@/components/ui/button";
import { seenFrame } from "@/core/survey/sketchintel/frame";

export function PlanOverSketch({ url, overlay, fileName }: { url: string; overlay: SketchOverlay; fileName: string }) {
  const [shown, setShown] = useState(true);
  const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null);
  // The places are in the frame a reader saw the photo in: a photo measured here is scaled the same way (review of stage 340).
  const size = overlay.size ?? (measured ? seenFrame(measured) : null);
  const measure = (img: HTMLImageElement | null) => {
    if (img && img.complete && img.naturalWidth > 0 && !measured) setMeasured({ width: img.naturalWidth, height: img.naturalHeight });
  };
  // Sizes in the photo's pixels, as the places are: a line a little under 0.3% of the photo's width, numbers about 2.2%.
  const unit = size ? size.width / 1000 : 1;
  const doubtedLines = overlay.lines.filter((l) => l.doubted);
  const doubtedPoints = overlay.points.filter((p) => p.seen);
  const say = (p: (typeof overlay.points)[number]) =>
    p.seen?.what === "other_number" ? `${p.label}: the check reads ${p.seen.written} there` : `${p.label}: the check sees nothing drawn there`;
  return (
    <figure className="grid gap-3">
      <div className="relative overflow-hidden rounded-md bg-surface ring-1 ring-line">
        {/* eslint-disable-next-line @next/next/no-img-element -- a private photo from Farbaek's own route, read with the person's session */}
        <img
          ref={measure}
          src={url}
          alt={`Your sketch, ${fileName}${shown ? ", with the plan drawn over it" : ""}`}
          className="block h-auto w-full"
          onLoad={(e) => setMeasured({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
        />
        {size && shown ? (
          <svg viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
            {overlay.lines.map((l) => {
              const d = `M ${l.at.map(([x, y]) => `${x} ${y}`).join(" L ")}${l.closed ? " Z" : ""}`;
              return <path key={l.key} d={d} fill="none" stroke={l.doubted ? "var(--caution)" : "var(--accent)"} strokeWidth={(l.kind === "lot" ? 3.2 : 2.2) * unit} strokeLinejoin="round" strokeLinecap="round" strokeOpacity={0.85} strokeDasharray={l.kind === "road" ? `${8 * unit} ${6 * unit}` : undefined} />;
            })}
            {overlay.marks.map((m, i) => (
              <text key={`m${i}`} x={m.at[0] + 9 * unit} y={m.at[1] + 22 * unit} fontSize={15 * unit} fill="var(--accent)" fontWeight={600}>
                {m.code}
              </text>
            ))}
            {overlay.points.map((p, i) => {
              const warn = Boolean(p.seen);
              return (
                <g key={`${p.label}-${i}`}>
                  <circle cx={p.at[0]} cy={p.at[1]} r={5 * unit} fill="var(--surface)" stroke={warn ? "var(--caution)" : "var(--accent)"} strokeWidth={2 * unit} />
                  <text x={p.at[0] + 8 * unit} y={p.at[1] - 8 * unit} fontSize={20 * unit} fill={warn ? "var(--caution)" : "var(--accent)"} fontWeight={700} paintOrder="stroke" stroke="var(--surface)" strokeWidth={4 * unit}>
                    {p.label}
                  </text>
                </g>
              );
            })}
          </svg>
        ) : null}
      </div>
      <figcaption className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-ink-2">The plan in blue, each point where the sketch&apos;s own numbers put it. Where it doesn&apos;t follow the sketch, look closely.</p>
          <button type="button" onClick={() => setShown((s) => !s)} aria-pressed={!shown} className={buttonClasses("secondary", "sm", "w-fit")}>
            {shown ? <EyeSlashIcon size={16} weight="bold" aria-hidden /> : <EyeIcon size={16} weight="bold" aria-hidden />}
            {shown ? "Hide the plan" : "Show the plan"}
          </button>
        </div>
        {doubtedLines.length + doubtedPoints.length > 0 ? (
          <ul className="grid gap-1">
            {doubtedLines.map((l) => (
              <li key={l.key} className="flex items-start gap-2 text-sm text-ink-2">
                <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-caution" aria-hidden />
                {`${l.kind === "lot" ? "The lot" : l.label ? `The ${l.label} line` : "A line"}, in orange: the independent check doesn't find it drawn so on the sketch.`}
              </li>
            ))}
            {doubtedPoints.map((p, i) => (
              <li key={`${p.label}-${i}`} className="flex items-start gap-2 text-sm text-ink-2">
                <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-caution" aria-hidden />
                {say(p)}.
              </li>
            ))}
          </ul>
        ) : null}
      </figcaption>
    </figure>
  );
}
