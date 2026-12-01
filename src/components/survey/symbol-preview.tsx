/**
 * A library symbol's picture (stage 346), drawn from the same parts the sheet, the PDF and the DXF draw it from, so what's chosen is what
 * prints. A mark is its small circle with its code beside it, as the plan writes it.
 */
import { glyphParts, type LibrarySymbol } from "@/core/survey/symbols/library";

/** Millimetres round the insertion point the picture shows: the largest symbol (a bridge) reaches 3.3. */
const HALF = 4;

export function SymbolPreview({ symbol, size = 36, className = "" }: { symbol: LibrarySymbol; size?: number; className?: string }) {
  const parts = glyphParts(symbol);
  const code = symbol.draw === "mark" ? (symbol.code ?? "") : "";
  // A mark's circle sits left of the middle, its code to its right.
  const dx = code ? -1.6 : 0;
  return (
    <svg viewBox={`${-HALF} ${-HALF} ${HALF * 2} ${HALF * 2}`} width={size} height={size} aria-hidden className={`shrink-0 text-ink ${className}`}>
      <g transform={`translate(${dx} 0)`}>
        {parts.map((p, i) =>
          p.kind === "circle" ? (
            <circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill={p.fill === "ink" ? "currentColor" : p.fill === "paper" ? "var(--color-surface)" : "none"} stroke="currentColor" strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
          ) : p.noStroke ? null : (
            <path
              key={i}
              d={p.points.map(([x, y], j) => `${j === 0 ? "M" : "L"}${x.toFixed(3)} ${y.toFixed(3)}`).join(" ") + (p.closed ? " Z" : "")}
              fill={p.fill === "ink" ? "currentColor" : "none"}
              stroke="currentColor"
              strokeWidth={1.25}
              strokeDasharray={p.dash ? p.dash.map((d) => d * 5).join(" ") : undefined}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          ),
        )}
        {code ? (
          <text x={0.9} y={0.7} fontSize={2} fill="currentColor" fontFamily="var(--font-geist), sans-serif">
            {code}
          </text>
        ) : null}
      </g>
    </svg>
  );
}
