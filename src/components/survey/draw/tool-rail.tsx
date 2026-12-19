"use client";

/**
 * The drawing tools (stage 365, ADR 0373): a column beside the sheet where there's room, a strip above it on a phone. It has a place of its
 * own and never lies over the plan. Each tool says what it is and its key; someone who can't change the plan gets the ones that change nothing.
 */
import { CrosshairIcon, CursorIcon, CurveIcon, DimensionIcon, LineIcon, LotIcon, PolygonIcon, RectangleIcon, RulerIcon, SlidersHorizontalIcon, TextTIcon, type Icon } from "@/components/icons";
import { DRAW_TOOLS, TOOL_KEYS, TOOL_NAMES, type DrawTool } from "@/core/survey/hand-tools";
import { buttonClasses } from "@/components/ui/button";
import { GRID_SPACINGS } from "@/core/survey/snap";
import { inputClasses } from "@/components/ui/field";
import { setDrawSettings, useDrawSettings, type DrawSettings } from "./draw-settings";

const ICONS: Record<DrawTool, Icon> = {
  line: LineIcon,
  outline: PolygonIcon,
  rectangle: RectangleIcon,
  curve: CurveIcon,
  lot: LotIcon,
  point: CrosshairIcon,
  text: TextTIcon,
  dimension: DimensionIcon,
  measure: RulerIcon,
};

const WHAT: Record<DrawTool, string> = {
  line: "Draw a line through points or anywhere on the sheet",
  outline: "Draw a closed shape",
  rectangle: "Draw a rectangle from one side and its depth",
  curve: "Draw a curve through three places",
  lot: "Draw a lot's boundary",
  point: "Add a point by tapping or by its coordinates",
  text: "Write words on the plan",
  dimension: "Draw a dimension between two points",
  measure: "Measure distances, angles and areas without drawing",
};

export function ToolRail(props: {
  tool: DrawTool | null;
  onTool: (tool: DrawTool | null) => void;
  /** The plan can't be changed here: only what draws nothing is offered. */
  readOnly: boolean;
  settingsOpen: boolean;
  onSettings: () => void;
  /** A column beside the sheet, or a strip above it. */
  column: boolean;
  className?: string;
}) {
  const Settings = SlidersHorizontalIcon;
  const tools = props.readOnly ? DRAW_TOOLS.filter((t) => t === "measure") : DRAW_TOOLS;
  const button = (on: boolean) => buttonClasses(on ? "primary" : "ghost", "icon", "pointer-coarse:size-11");
  return (
    <div
      role="toolbar"
      aria-label="Drawing tools"
      aria-orientation={props.column ? "vertical" : "horizontal"}
      className={`rounded-lg bg-surface p-1 ring-1 ring-line ${
        // As many rows as the sheet is tall, then another column: every tool stays in sight on a short screen.
        props.column ? "grid shrink-0 auto-cols-max grid-flow-col grid-rows-[repeat(auto-fill,2.5rem)] content-start gap-1 pointer-coarse:grid-rows-[repeat(auto-fill,2.75rem)]" : "flex min-w-0 gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      } ${props.className ?? ""}`}
    >
      <button type="button" aria-pressed={props.tool === null} aria-label="Select" title="Select (V): tap a line, point or words to change it, then drag it or its corners" onClick={() => props.onTool(null)} className={button(props.tool === null)}>
        <CursorIcon size={20} weight="bold" aria-hidden />
      </button>
      {tools.map((t) => {
        const Glyph = ICONS[t];
        return (
          <button key={t} type="button" aria-pressed={props.tool === t} aria-label={TOOL_NAMES[t]} title={`${TOOL_NAMES[t]} (${TOOL_KEYS[t]}): ${WHAT[t].charAt(0).toLowerCase()}${WHAT[t].slice(1)}`} onClick={() => props.onTool(t)} className={button(props.tool === t)}>
            <Glyph size={20} weight="bold" aria-hidden />
          </button>
        );
      })}
      <button type="button" aria-expanded={props.settingsOpen} aria-label="Snapping and grid" title="Snapping and grid: what a press lands on" onClick={props.onSettings} className={button(props.settingsOpen)}>
        <Settings size={20} weight="bold" aria-hidden />
      </button>
    </div>
  );
}

const SWITCHES: { key: "points" | "lines" | "square" | "grid" | "gridSnap" | "follow"; words: string; title: string }[] = [
  { key: "points", words: "Land on points", title: "A press near a point lands on that point" },
  { key: "lines", words: "Land on lines", title: "A press near a line lands on it, at its middle, or where two lines cross" },
  { key: "square", words: "Square and in line", title: "Helps a new side run square to the last one, straight on, due east or north, or level with the first point" },
  { key: "grid", words: "Show the grid", title: "Ground grid lines over the drawing (G). They never print" },
  { key: "gridSnap", words: "Land on the grid", title: "A press that lands on nothing else lands where grid lines meet" },
  { key: "follow", words: "Joined lines move too", title: "Moving a corner moves every line that meets there. Off: only the line you're moving" },
];

/** What a press lands on, the grid, and whether joined lines move together: one row, kept in this browser. */
export function SnapSettings({ spacing, readOnly }: { /** The grid's spacing on the screen now, metres. */ spacing: number; readOnly: boolean }) {
  const s = useDrawSettings();
  const on = (k: keyof DrawSettings) => Boolean(s[k]);
  return (
    <div role="group" aria-label="Snapping and grid" className="flex flex-wrap items-center gap-2 rounded-md bg-surface p-2.5 ring-1 ring-line">
      {SWITCHES.filter((x) => !readOnly || x.key !== "follow").map((x) => (
        <button
          key={x.key}
          type="button"
          aria-pressed={on(x.key)}
          title={x.title}
          onClick={() => setDrawSettings({ [x.key]: !on(x.key), ...(x.key === "gridSnap" && !on("gridSnap") ? { grid: true } : {}), ...(x.key === "grid" && on("grid") ? { gridSnap: false } : {}) })}
          className={`tap min-h-10 rounded-full border px-3.5 text-label font-medium transition-colors duration-150 ${on(x.key) ? "border-accent bg-surface text-ink ring-1 ring-accent" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink"}`}
        >
          {x.words}
        </button>
      ))}
      <label className="flex items-center gap-2 text-label text-ink-2">
        Grid every
        <select value={s.spacing ?? ""} onChange={(e) => setDrawSettings({ spacing: e.target.value ? Number(e.target.value) : null, grid: true })} className={inputClasses("w-auto")}>
          <option value="">{s.spacing === null ? `Automatic, ${spacing} m now` : "Automatic"}</option>
          {GRID_SPACINGS.map((m) => (
            <option key={m} value={m}>
              {m} m
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
