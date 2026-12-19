import { memo, type PointerEvent as ReactPointerEvent } from "react";
import { drawnText, textBox } from "@/core/survey/lettering/drawn";
import { shapeData, shapePieces } from "@/core/survey/lettering/face";
import { entityGroup } from "@/core/survey/sheet/entities";
import type { SceneColor, SceneItem, SheetPage } from "@/core/survey/sheet/scene";

/**
 * Draws one composed sheet page as SVG in millimetres: the same scene the PDF
 * writer prints (ADR 0201), so the preview is the plan. Colours come from the
 * design tokens on screen; the printed PDF uses the template's black ink.
 */

const COLOR: Record<SceneColor, string> = {
  // The names a piece of the page can set for itself (data-theme), so a sample kept on white paper is white at night too (stage 371).
  ink: "var(--ink)",
  muted: "var(--ink-2)",
  faint: "var(--ink-3)",
  red: "var(--failed)",
  paper: "var(--surface)",
  // The mark under an unfinished copy is only ever printed; here so every colour of the scene has one.
  wash: "var(--line)",
};

export interface SheetSvgProps {
  page: SheetPage;
  /** The visible area, in page millimetres: [x, y, width, height]. Defaults to the whole page. */
  viewBox?: [number, number, number, number];
  /** Layers to leave out. */
  hidden?: ReadonlySet<string>;
  selected?: string | null;
  /**
   * Items picked on the sheet, in the order picked (stage 195): each shows as selected, and picked points carry their order, so "these
   * points" reads as a ring before anything is drawn through them.
   */
  picked?: readonly string[];
  /** What a change adds or alters, by item (lot:<id>, road:<id>...): shown with the accent while it's looked at, and for a turn after. */
  marks?: ReadonlySet<string>;
  /** Whether an item can be dragged (a label on an unlocked layer), so it shows a move cursor. */
  draggable?: (item: SceneItem) => boolean;
  /** The selected line moves when it's dragged (stage 365), so the pointer over it says so. */
  grabs?: boolean;
  onEntityPointerDown?: (item: SceneItem, event: ReactPointerEvent<SVGElement>) => void;
  label: string;
  className?: string;
  /** Marks lines to draw themselves and text to fade in, for the showcase (CSS in globals.css, never under reduced motion). */
  draw?: boolean;
  /**
   * Invisible, wider strokes under the lines and points, so a finger near one picks it (stage 196): 14px for a line, 20px for a point,
   * whatever the zoom. Where things on the sheet can be tapped (the editor), not where it's only shown.
   */
  hitTargets?: boolean;
  /**
   * Handles on the selected lot's or line's points (stage 260, ADR 0268), drawn over everything at one size on screen whatever the zoom:
   * one is dragged onto another surveyed point. `active` is the one being dragged, or the point it would snap to.
   */
  handles?: readonly { key: string; x: number; y: number; active?: boolean }[];
  onHandlePointerDown?: (key: string, event: ReactPointerEvent<SVGElement>) => void;
  /** Where a dragged word or label lines up with another (stage 297): a guide across and one down the page, drawn only while dragging. */
  guides?: { x: number | null; y: number | null } | null;
  /** A point the Points tab's pointer is over (stage 344): a soft ring round it, drawn outside the memoised drawing. */
  ring?: { x: number; y: number } | null;
  /**
   * The symbol being placed (stage 346), faint where it would go, with a ring where it snaps to a point or a line: drawn outside the
   * memoised drawing, so it follows the pointer without redrawing the plan.
   */
  ghost?: { items: readonly SceneItem[]; at: { x: number; y: number }; snapped: boolean } | null;
}

type ItemsProps = Omit<SheetSvgProps, "viewBox" | "label" | "className" | "handles" | "onHandlePointerDown" | "guides" | "ring" | "ghost">;

/** Each placed symbol's box on the page (stage 346), by its entity: where a tap picks it, and the ring round it when it's selected. */
function symbolBoxes(items: readonly SceneItem[]): Map<string, { item: SceneItem; x0: number; y0: number; x1: number; y1: number }> {
  const out = new Map<string, { item: SceneItem; x0: number; y0: number; x1: number; y1: number }>();
  const grow = (item: SceneItem, x: number, y: number) => {
    const b = out.get(item.entity!) ?? { item, x0: x, y0: y, x1: x, y1: y };
    out.set(item.entity!, { item: b.item, x0: Math.min(b.x0, x), y0: Math.min(b.y0, y), x1: Math.max(b.x1, x), y1: Math.max(b.y1, y) });
  };
  for (const item of items) {
    if (item.layer !== "SYMBOLS" || !item.entity?.startsWith("sym:")) continue;
    if (item.kind === "circle") {
      grow(item, item.cx - item.r, item.cy - item.r);
      grow(item, item.cx + item.r, item.cy + item.r);
    } else if (item.kind === "path") for (const [x, y] of item.points) grow(item, x, y);
  }
  return out;
}

function itemProps(item: SceneItem, props: ItemsProps, picked: ReadonlySet<string>) {
  const entity = item.entity;
  const selected = entity !== undefined && (entity === props.selected || picked.has(entity));
  // Words of the title are marked by the field they come from (stage 366): one line of it, never the whole block.
  const marked = props.marks !== undefined && ((entity !== undefined && (props.marks.has(entity) || props.marks.has(entityGroup(entity)))) || (item.kind === "text" && item.source !== undefined && props.marks.has(item.source)));
  return {
    "data-entity": entity,
    style: entity && (props.draggable?.(item) || (selected && props.grabs && item.kind === "path")) ? { cursor: "move" } : entity && props.onEntityPointerDown ? { cursor: "pointer" } : undefined,
    onPointerDown: entity && props.onEntityPointerDown ? (e: ReactPointerEvent<SVGElement>) => props.onEntityPointerDown!(item, e) : undefined,
    selected,
    marked,
  };
}

/** Rotation, then the lean of slanted lettering and its width, all about the text's own point, as the PDF writer applies them. */
function textTransform(item: { x: number; y: number; rotate: number; slant?: number }, wide = 1): string | undefined {
  if (!item.rotate && !item.slant && wide === 1) return undefined;
  const x = item.x.toFixed(3);
  const y = item.y.toFixed(3);
  const parts = [`translate(${x} ${y})`];
  if (item.rotate) parts.push(`rotate(${item.rotate.toFixed(3)})`);
  if (item.slant) parts.push(`skewX(${(-item.slant).toFixed(3)})`);
  if (wide !== 1) parts.push(`scale(${wide} 1)`);
  parts.push(`translate(${-item.x} ${-item.y})`);
  return parts.join(" ");
}

export function SheetSvg(props: SheetSvgProps) {
  const { page, viewBox, label, className, handles, onHandlePointerDown, guides, ring, ghost, ...items } = props;
  const [vx, vy, vw, vh] = viewBox ?? [0, 0, page.widthMm, page.heightMm];
  const dot = (x: number, y: number) => `M${x} ${y}h0.001`;
  return (
    <svg viewBox={`${vx} ${vy} ${vw} ${vh}`} role="img" aria-label={label} className={className} preserveAspectRatio="xMidYMid meet">
      <rect x={0} y={0} width={page.widthMm} height={page.heightMm} fill={COLOR.paper} />
      <Items page={page} {...items} badge={Math.max(1.6, vw / 120)} />
      {/* The alignment guides while a word or label is dragged (stage 297): a thin dashed line across the page, never on paper. */}
      {guides?.x != null ? <path d={`M${guides.x} 0V${page.heightMm}`} fill="none" stroke="var(--color-accent)" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none" data-guide="x" /> : null}
      {guides?.y != null ? <path d={`M0 ${guides.y}H${page.widthMm}`} fill="none" stroke="var(--color-accent)" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none" data-guide="y" /> : null}
      {/* The point the Points tab's pointer is over (stage 344): its own opacity, not color-mix(), for Chrome before 111. */}
      {ring ? <path d={dot(ring.x, ring.y)} fill="none" stroke="var(--color-accent)" strokeOpacity={0.3} strokeWidth={26} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="none" data-ring="point" /> : null}
      {ghost ? (
        <g pointerEvents="none" data-ghost="symbol">
          {ghost.snapped ? <path d={dot(ghost.at.x, ghost.at.y)} fill="none" stroke="var(--color-accent)" strokeOpacity={0.35} strokeWidth={22} strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null}
          <g opacity={0.6}>
            {ghost.items.map((item, i) =>
              item.kind === "circle" ? (
                <circle key={i} cx={item.cx} cy={item.cy} r={item.r} fill={item.fill === "ink" ? "var(--color-accent)" : "none"} stroke="var(--color-accent)" strokeWidth={item.width} />
              ) : item.kind === "path" ? (
                item.width > 0 ? <path key={i} d={pathOf(item)} fill={item.fill === "ink" ? "var(--color-accent)" : "none"} stroke="var(--color-accent)" strokeWidth={item.width} strokeDasharray={item.dash?.join(" ")} /> : null
              ) : null,
            )}
          </g>
        </g>
      ) : null}
      {/* Outside the memoised drawing, so a handle that moves under a finger redraws only itself. */}
      {handles?.map((h) => (
        <g key={h.key} data-handle={h.key}>
          <path d={dot(h.x, h.y)} fill="none" stroke="var(--color-accent)" strokeWidth={h.active ? 16 : 13} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
          <path d={dot(h.x, h.y)} fill="none" stroke="var(--color-surface)" strokeWidth={h.active ? 8 : 7} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
          {onHandlePointerDown ? (
            <path d={dot(h.x, h.y)} fill="none" stroke="transparent" strokeWidth={30} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="stroke" style={{ cursor: "grab" }} onPointerDown={(e) => onHandlePointerDown(h.key, e)} />
          ) : null}
        </g>
      ))}
    </svg>
  );
}

const pathOf = (item: Extract<SceneItem, { kind: "path" }>) => item.points.map(([x, y], j) => `${j === 0 ? "M" : "L"}${x.toFixed(3)} ${y.toFixed(3)}`).join(" ") + (item.closed ? " Z" : "");

/** Everything drawn on the page. Memoised, so panning and zooming only move the view. */
const Items = memo(function Items(props: ItemsProps & { page: SheetPage; badge: number }) {
  const { page, badge } = props;
  const picked = new Set(props.picked ?? []);
  // Where each picked point sits, for its order number: the point's own circle on the sheet.
  const order = (props.picked ?? [])
    .map((e, i) => {
      const id = entityGroup(e);
      const circle = id.startsWith("pt:") ? page.items.find((it): it is Extract<SceneItem, { kind: "circle" }> => it.kind === "circle" && it.entity !== undefined && entityGroup(it.entity) === id) : undefined;
      return circle ? { n: i + 1, x: circle.cx, y: circle.cy, r: circle.r } : null;
    })
    .filter((o): o is { n: number; x: number; y: number; r: number } => o !== null);
  const pick = props.hitTargets ? props.onEntityPointerDown : undefined;
  const symbols = symbolBoxes(page.items);
  const ringed = props.selected?.startsWith("sym:") ? symbols.get(props.selected) : undefined;
  return (
    <>
      {pick ? (
        // Lines: under the drawing, so what's drawn keeps its own exact edge, and a tap near a line still finds it.
        <g aria-hidden>
          {page.items.map((item, i) =>
            // A field point's X is a point, picked with the points over the drawing (stage 344), never as a line.
            item.kind === "path" && item.entity && item.layer !== "FIELD_POINTS" && !props.hidden?.has(item.layer) ? (
              <path key={`hit-${i}`} d={pathOf(item)} fill="none" stroke="transparent" strokeWidth={14} vectorEffect="non-scaling-stroke" pointerEvents="stroke" onPointerDown={(e) => pick(item, e)} />
            ) : null,
          )}
          {/* Placed symbols (stage 346), picked anywhere near their middle: under the drawing, so a point at the same place and the
              symbol's own words, drawn over it, are still picked themselves. */}
          {[...symbols].map(([entity, b]) => (
            <path key={`hit-sym-${entity}`} d={`M${(b.x0 + b.x1) / 2} ${(b.y0 + b.y1) / 2}h0.001`} fill="none" stroke="transparent" strokeWidth={26} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="stroke" onPointerDown={(e) => pick(b.item, e)} />
          ))}
        </g>
      ) : null}
      {page.items.map((item, i) => {
        if (props.hidden?.has(item.layer)) return null;
        const { selected, marked, ...p } = itemProps(item, props, picked);
        if (item.kind === "path") {
          const d = pathOf(item);
          return (
            <g key={i}>
              {/* The fill's own opacity, not color-mix(): before Chrome 111 an SVG fill it can't read is drawn black (stage 293). */}
              {marked ? <path d={d} fill={item.closed ? "var(--color-accent)" : "none"} fillOpacity={0.07} stroke="var(--color-accent)" strokeWidth={item.width + 2.2} strokeOpacity={0.22} strokeLinejoin="round" pointerEvents="none" /> : null}
              {selected ? <path d={d} fill="none" stroke="var(--color-accent)" strokeWidth={item.width + 1.2} strokeOpacity={0.35} strokeLinejoin="round" pointerEvents="none" /> : null}
              <path
                {...p}
                d={d}
                fill={item.fill ? COLOR[item.fill] : "none"}
                stroke={COLOR[item.color]}
                strokeWidth={item.width}
                strokeDasharray={item.dash?.join(" ")}
                strokeLinejoin="round"
                {...(props.draw ? (item.fill || item.dash ? { className: "survey-fade" } : { pathLength: 1, className: "survey-draw", style: { ["--d" as string]: `${Math.min(i * 0.012, 1.2).toFixed(3)}s` } }) : {})}
                // Lines are picked on their stroke, filled shapes anywhere inside.
                pointerEvents={item.fill ? "visiblePainted" : "stroke"}
              />
            </g>
          );
        }
        if (item.kind === "circle") {
          // A selected point's circle grows; a placed symbol keeps its drawing, and a ring round it says it's selected.
          return <circle key={i} {...p} className={props.draw ? "survey-fade" : undefined} cx={item.cx} cy={item.cy} r={selected && item.layer !== "SYMBOLS" ? item.r * 1.8 : item.r} fill={item.fill ? COLOR[item.fill] : "none"} stroke={selected || marked ? "var(--color-accent)" : COLOR[item.color]} strokeWidth={item.width} />;
        }
        const ink = selected || marked ? "var(--color-accent)" : COLOR[item.color];
        const { shape, fitted, under } = drawnText(item);
        const line = under ? <path d={`M${under.points.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join("L")}`} fill="none" stroke={ink} strokeWidth={under.width} pointerEvents="none" /> : null;
        if (shape) {
          // Letters drawn as the PDF draws them, with the pen's own thickness (stage 371, ADR 0379). The box behind them is what's picked:
          // a letter's thin strokes would be hard to touch.
          return (
            <g key={i} {...p} style={{ ...p.style, userSelect: "none" }} className={props.draw ? "survey-fade" : undefined} data-words={item.text}>
              <path d={`M${textBox(item).map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join("L")}Z`} fill="transparent" pointerEvents="all" />
              <g fill={shape.pen === null ? ink : "none"} stroke={shape.pen === null ? "none" : ink} strokeWidth={shape.pen ?? undefined} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none">
                {shapePieces(shape).map((commands, n) => (
                  <path key={n} d={shapeData({ commands })} />
                ))}
              </g>
              {line}
            </g>
          );
        }
        const words = (
          <text
            key={i}
            {...p}
            x={item.x + (fitted ? fitted.start / fitted.wide : 0)}
            y={item.y}
            fontSize={item.size}
            fontWeight={item.weight === "bold" ? 600 : 400}
            fontFamily={item.font === "mono" ? "var(--font-geist-mono), monospace" : "var(--font-geist), sans-serif"}
            textAnchor={fitted ? "start" : item.anchor}
            letterSpacing={fitted?.spacing || undefined}
            transform={textTransform(item, fitted?.wide)}
            fill={ink}
            style={{ ...p.style, userSelect: "none" }}
            className={props.draw ? "survey-fade" : undefined}
          >
            {item.text}
          </text>
        );
        return line ? (
          <g key={i}>
            {words}
            {line}
          </g>
        ) : (
          words
        );
      })}
      {pick ? (
        // Points: over the drawing, since a point is small and often sits on a lot's edge or inside its fill.
        <g aria-hidden>
          {page.items.map((item, i) =>
            // A leader's dot (ADR 0259) is part of its leg's label, picked with the words, not a point.
            item.kind === "circle" && item.entity && item.layer !== "DIMENSIONS" && !props.hidden?.has(item.layer) ? (
              // A dot drawn as a path: browsers hit-test a path's screen-sized stroke, not a circle's.
              <path key={`hit-pt-${i}`} d={`M${item.cx} ${item.cy}h0.001`} fill="none" stroke="transparent" strokeWidth={22} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="stroke" onPointerDown={(e) => pick(item, e)} />
            ) : item.kind === "path" && item.layer === "SYMBOLS" ? null : item.kind === "path" && item.layer === "FIELD_POINTS" && item.entity ? (
              // A field point's X (stage 344), picked at its centre as a point is.
              <path key={`hit-fp-${i}`} d={`M${item.points[2]![0]} ${item.points[2]![1]}h0.001`} fill="none" stroke="transparent" strokeWidth={22} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="stroke" onPointerDown={(e) => pick(item, e)} />
            ) : null,
          )}
        </g>
      ) : null}
      {/* The selected placed symbol (stage 346): a ring round it, its own drawing unchanged. */}
      {ringed ? <circle cx={(ringed.x0 + ringed.x1) / 2} cy={(ringed.y0 + ringed.y1) / 2} r={Math.hypot(ringed.x1 - ringed.x0, ringed.y1 - ringed.y0) / 2 + 0.8} fill="none" stroke="var(--color-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" data-selected-symbol="" /> : null}
      {order.map((o) => (
        <g key={`order-${o.n}`} aria-hidden pointerEvents="none">
          <circle cx={o.x + o.r + badge * 0.9} cy={o.y - o.r - badge * 0.9} r={badge} fill="var(--color-accent)" />
          <text x={o.x + o.r + badge * 0.9} y={o.y - o.r - badge * 0.9} fontSize={badge * 1.15} fontWeight={600} fill={COLOR.paper} textAnchor="middle" dominantBaseline="central" fontFamily="var(--font-geist), sans-serif">
            {o.n}
          </text>
        </g>
      ))}
    </>
  );
});
