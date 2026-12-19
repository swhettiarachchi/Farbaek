"use client";

/**
 * The bar under the sheet while a drawing tool is in use (stage 365, ADR 0373), as a CAD program's command line is: what to do next, what the
 * line is, places typed instead of tapped (a point's number, a distance and bearing, or coordinates), and Finish. On a phone it's two short
 * rows, with the typed places behind a button, so the sheet stays in sight.
 */
import { useId, useState, type Ref } from "react";
import { ArrowCounterClockwiseIcon, CheckIcon, WarningCircleIcon } from "@/components/icons";
import { canFinish, lineStyles, TOOL_NAMES, toolWords, type Draft, type LineStyle, type Put } from "@/core/survey/hand-tools";
import type { CodeEntry } from "@/core/survey/codes";
import { measurePath, placeAlong, placeAt, type SnapPoint } from "@/core/survey/snap";
import { formatDms, toDms } from "@/core/survey/angles";
import { buttonClasses } from "@/components/ui/button";
import { inputClasses } from "@/components/ui/field";

type Way = "number" | "leg" | "coords";
const WAYS: Record<Way, string> = { number: "Point number", leg: "Distance and bearing", coords: "Coordinates" };

/** Which ways of typing a place each tool takes. A dimension runs between points the plan has. */
const waysFor = (tool: Draft["tool"]): Way[] => (tool === "dimension" ? ["number"] : tool === "point" ? ["leg", "coords"] : ["number", "leg", "coords"]);

/** Points by their numbers, as typed: "4, 5 6". Each must be one the plan has, and only one. */
export function putsByNumber(text: string, points: readonly SnapPoint[]): { puts: Put[] } | { problem: string } {
  const puts: Put[] = [];
  for (const word of text.split(/[\s,;]+/).filter(Boolean)) {
    const hits = points.filter((p) => p.name.toLowerCase() === word.toLowerCase());
    if (hits.length === 0) return { problem: `There's no point ${word} on this plan.` };
    if (hits.length > 1) return { problem: `More than one point is numbered ${word}, so the number alone can't say which: tap it instead.` };
    puts.push({ id: hits[0]!.id, name: hits[0]!.name, e: hits[0]!.e, n: hits[0]!.n, how: "typed" });
  }
  return puts.length > 0 ? { puts } : { problem: "Type a point's number first." };
}

export function DrawBar({ wordsRef, ...props }: {
  draft: Draft;
  codes: readonly CodeEntry[];
  points: readonly SnapPoint[];
  style: LineStyle;
  onStyle: (s: LineStyle) => void;
  /** A lot's label, a point's name or the words to write: whichever the tool takes. */
  words: string;
  onWords: (w: string) => void;
  wordsRef: Ref<HTMLInputElement>;
  onPlaces: (puts: Put[]) => void;
  onFinish: (closed: boolean) => void;
  onUndoPlace: () => void;
  /** Clears what's been placed, or leaves the tool when nothing has. */
  onCancel: () => void;
}) {
  const { draft } = props;
  const { tool, places } = draft;
  const uid = useId();
  const ways = waysFor(tool);
  const [wanted, setWanted] = useState<Way>("number");
  const way = ways.includes(wanted) ? wanted : ways[0]!;
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [from, setFrom] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  // On a phone the typed places wait behind a button.
  const [typing, setTyping] = useState(false);
  const last = places[places.length - 1];
  const drawsLine = tool === "line" || tool === "outline" || tool === "rectangle" || tool === "curve";
  const styles = drawsLine ? lineStyles(props.codes, tool === "outline" || tool === "rectangle" ? "outline" : "line") : [];
  const chosen = styles.find((x) => x.style.layer === props.style.layer && x.style.code === props.style.code);
  const takesWords = tool === "lot" || tool === "point" || tool === "text";
  const m = tool === "measure" && places.length > 1 ? measurePath(places) : null;

  const add = () => {
    let puts: Put[];
    if (way === "number") {
      const r = putsByNumber(a, props.points);
      if ("problem" in r) return setProblem(r.problem);
      puts = r.puts;
    } else if (way === "coords") {
      const r = placeAt(a, b);
      if ("problem" in r) return setProblem(r.problem);
      // Coordinates the plan already has a point at are that point, so a line typed back to it meets it.
      const there = props.points.find((p) => Math.hypot(p.e - r.e, p.n - r.n) < 0.0005);
      puts = [there ? { id: there.id, name: there.name, e: there.e, n: there.n, how: "typed" } : { ...r, name: "", how: "typed" }];
    } else {
      let start: { e: number; n: number } | undefined = last;
      if (from.trim()) {
        const r = putsByNumber(from, props.points);
        if ("problem" in r) return setProblem(r.problem);
        start = r.puts[0];
      }
      if (!start) return setProblem("Say which point it's measured from.");
      const r = placeAlong(start, a, b);
      if ("problem" in r) return setProblem(r.problem);
      puts = [{ ...r, name: "", how: "leg" }];
    }
    setProblem(null);
    setA("");
    setB("");
    setFrom("");
    props.onPlaces(puts);
  };

  const field = (label: string, value: string, set: (v: string) => void, width: string, placeholder = "", decimal = true) => (
    <label className={`grid min-w-0 gap-1 ${width}`}>
      <span className="text-xs font-medium text-ink-3">{label}</span>
      <input value={value} onChange={(e) => set(e.target.value)} placeholder={placeholder} inputMode={decimal ? "decimal" : "text"} autoComplete="off" spellCheck={false} aria-invalid={problem !== null && value.trim() === "" ? true : undefined} aria-describedby={problem ? `${uid}-problem` : undefined} className={inputClasses("font-mono")} />
    </label>
  );

  const finish =
    tool === "measure" ? null : (
      <button type="button" disabled={!canFinish(draft) || (tool === "text" && !props.words.trim())} onClick={() => props.onFinish(tool === "outline" || tool === "lot" || tool === "rectangle")} className={buttonClasses("primary", "sm", "max-sm:!px-3.5")}>
        <CheckIcon size={16} weight="bold" aria-hidden className="max-sm:hidden" /> Finish
      </button>
    );
  const back = (
    <button type="button" disabled={places.length === 0} onClick={props.onUndoPlace} aria-label="Take the last place back" title="Take the last place back (Backspace)" className={buttonClasses("secondary", "icon")}>
      <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden />
    </button>
  );

  return (
    <div role="group" aria-label={`Drawing: ${TOOL_NAMES[tool]}`} className="grid gap-2.5 rounded-md bg-surface p-3 text-sm ring-1 ring-accent">
      <div className="flex items-center gap-x-3">
        {/* Two lines high on a phone whatever it says, so nothing under the finger moves from one place to the next. */}
        <p className="min-h-10 min-w-0 flex-1 content-center text-ink sm:min-h-0" aria-live="polite">
          <span className="font-medium">{TOOL_NAMES[tool]}.</span>{" "}
          {m ? (
            <span className="tabular">
              {m.last ? `${m.last.distance.toFixed(3)} m${m.last.bearing === null ? "" : ` at ${formatDms(toDms(m.last.bearing, 0))}`}` : ""}
              {places.length > 2 ? `, ${m.total.toFixed(3)} m in all` : ""}
              {m.angle === null ? "" : `, ${m.angle.toFixed(2)}° between the last two`}
              {m.area === null ? "" : `, ${m.area.toFixed(2)} m² inside`}.
            </span>
          ) : (
            toolWords(tool, places.length)
          )}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden items-center gap-2 sm:flex">
            {finish}
            {back}
          </div>
          <button type="button" onClick={props.onCancel} title={places.length > 0 ? "Start this one again (Esc)" : "Back to selecting (Esc)"} className={buttonClasses("ghost", "sm", "max-sm:!px-3 sm:min-w-20")}>
            {places.length > 0 ? "Clear" : "Done"}
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-x-2 gap-y-2 sm:gap-x-3">
        {drawsLine ? (
          <label className="grid min-w-0 flex-1 gap-1 sm:max-w-64 sm:basis-44">
            <span className="text-xs font-medium text-ink-3 max-sm:sr-only">Drawn as</span>
            <select value={chosen?.key ?? styles[0]?.key} onChange={(e) => props.onStyle(styles.find((x) => x.key === e.target.value)!.style)} className={inputClasses()}>
              {styles.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.words}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {takesWords ? (
          <form
            className={`grid min-w-0 gap-1 max-sm:flex-1 ${tool === "text" ? "flex-1 sm:basis-48" : "sm:w-28"}`}
            onSubmit={(e) => {
              e.preventDefault();
              if (tool === "text" && places.length > 0 && props.words.trim()) props.onFinish(false);
            }}
          >
            <label htmlFor={`${uid}-words`} className="text-xs font-medium text-ink-3 max-sm:sr-only">
              {tool === "lot" ? "Lot" : tool === "point" ? "Name (optional)" : "Words"}
            </label>
            <input id={`${uid}-words`} ref={wordsRef} value={props.words} maxLength={tool === "text" ? 80 : tool === "lot" ? 40 : 12} onChange={(e) => props.onWords(e.target.value)} placeholder={tool === "lot" ? "Lot, such as A" : tool === "point" ? "Name, such as D1" : "Words, such as Gate"} autoComplete="off" className={inputClasses()} />
          </form>
        ) : null}
        <div className="flex items-center gap-2 max-sm:ml-auto sm:hidden">
          <button type="button" aria-expanded={typing} aria-controls={`${uid}-typed`} onClick={() => setTyping((v) => !v)} className={buttonClasses("secondary", "sm", "!px-3.5")}>
            Type
          </button>
          {back}
          {finish}
        </div>
        <form
          id={`${uid}-typed`}
          className={`flex min-w-0 flex-1 basis-full flex-wrap items-end gap-2 sm:basis-72 ${typing ? "" : "max-sm:hidden"}`}
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          {ways.length > 1 ? (
            <label className="grid min-w-0 gap-1 max-sm:basis-full">
              <span className="text-xs font-medium text-ink-3">Or type it</span>
              <select
                value={way}
                onChange={(e) => {
                  setWanted(e.target.value as Way);
                  setA("");
                  setB("");
                  setProblem(null);
                }}
                className={inputClasses()}
              >
                {ways.map((w) => (
                  <option key={w} value={w}>
                    {WAYS[w]}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {way === "number" ? field(tool === "dimension" ? "Between points" : "Points", a, setA, "min-w-24 flex-1", "4, 5, 6", false) : null}
          {way === "leg" ? (
            <>
              {field("From", from, setFrom, "w-20", last ? "the last" : "4", false)}
              {field("Metres", a, setA, "w-24", "12.50")}
              {field("Bearing", b, setB, "min-w-28 flex-1", "123 45 10", false)}
            </>
          ) : null}
          {way === "coords" ? (
            <>
              {field("E", a, setA, "min-w-28 flex-1")}
              {field("N", b, setB, "min-w-28 flex-1")}
            </>
          ) : null}
          <button type="submit" disabled={a.trim() === ""} className={buttonClasses("secondary", "sm")}>
            Add
          </button>
        </form>
      </div>
      {problem ? (
        <p id={`${uid}-problem`} role="alert" className="flex items-start gap-2 text-failed">
          <WarningCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          {problem}
        </p>
      ) : null}
    </div>
  );
}
