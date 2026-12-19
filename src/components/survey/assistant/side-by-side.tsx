"use client";

/**
 * The old plan, the open plan and the list between them on the whole screen (stage 366, ADR 0374): the paper on the left with the part a
 * detail was read from marked, the plan as it would be in the middle, and the same list as in the conversation. A native dialog, so Escape
 * closes it and focus stays inside. On a narrow screen one of the three shows at a time.
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowSquareOutIcon, MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon, XIcon } from "@/components/icons";
import { buttonClasses } from "@/components/ui/button";
import type { ReadSource } from "@/core/survey/document";
import { PART_WORDS, partBox } from "@/core/survey/oldplan/where";
import type { PagePart } from "@/core/survey/oldplan/figures";
import type { SheetPage } from "@/core/survey/sheet/scene";
import { SheetSvg } from "../sheet-svg";

const ZOOMS = [1, 1.5, 2.25, 3.5] as const;
const VIEWS = { list: "The list", old: "The old plan", yours: "Your plan" } as const;
type View = keyof typeof VIEWS;

export interface Look {
  file: number;
  page: number;
  part: PagePart;
  /** A new number each press, so the same place can be shown again. */
  n: number;
}

export interface SideBySideProps {
  /** The scans the list counts into, and where each can be seen: the surveyor's own file on this visit, or the one kept with the project. */
  sources: readonly ReadSource[];
  files: readonly number[];
  urlOf(source: ReadSource): string | null;
  look: Look | null;
  sheet: { page: SheetPage; hidden: ReadonlySet<string>; marks: ReadonlySet<string>; label: string };
  comparing: boolean;
  onClose(): void;
  /** The list. */
  children: ReactNode;
}

export function SideBySide({ sources, files, urlOf, look, sheet, comparing, onClose, children }: SideBySideProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<View>("list");
  const [file, setFile] = useState(files[0] ?? 1);
  const [seen, setSeen] = useState(look);
  // Pressing "Find it on the scan" turns to the paper.
  if (look !== seen) {
    setSeen(look);
    if (look) {
      setFile(look.file);
      setView("old");
    }
  }
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    d.showModal();
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = before;
      if (d.open) d.close();
    };
  }, []);
  const source = sources[file - 1] ?? null;
  const here = look && look.file === file ? look : null;
  const paneClass = (v: View) => `${view === v ? "flex" : "hidden"} min-h-0 min-w-0 flex-col lg:flex`;
  return (
    <dialog
      ref={dialog}
      aria-label="The old plan and your plan, side by side"
      onClose={() => {
        if (!dialog.current?.open) onClose();
      }}
      // Keys pressed here are for this view, never for the drawing behind it.
      onKeyDown={(e) => e.stopPropagation()}
      className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none bg-canvas p-0 text-ink motion-safe:animate-[sheet-in_200ms_cubic-bezier(0.16,1,0.3,1)]"
    >
      <div className="flex h-full flex-col pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line px-3 py-2 sm:px-4">
          <h2 className="text-base font-medium tracking-[-0.01em]">The old plan and yours</h2>
          <button type="button" aria-label="Close" title="Close" onClick={() => dialog.current?.close()} className={buttonClasses("ghost", "icon")}>
            <XIcon size={20} weight="bold" aria-hidden />
          </button>
          <div role="group" aria-label="What to look at" className="flex w-full rounded-full bg-canvas-2 p-1 ring-1 ring-line lg:hidden">
            {(Object.keys(VIEWS) as View[]).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`tap min-h-10 min-w-0 flex-1 rounded-full px-2 text-sm font-medium ${view === v ? "bg-surface text-ink shadow-e1" : "text-ink-2 hover:text-ink"}`}>
                {VIEWS[v]}
              </button>
            ))}
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(21rem,27rem)]">
          <section aria-label="The old plan" className={`${paneClass("old")} flex-1 border-line lg:border-r`}>
            <ScanPane
              key={file}
              source={source}
              url={source ? urlOf(source) : null}
              look={here}
              picker={
                files.length > 1 ? (
                  <label className="min-w-0">
                    <span className="sr-only">Which scan</span>
                    <select value={file} onChange={(e) => setFile(Number(e.target.value))} className="h-10 max-w-full truncate rounded-sm border border-line-strong bg-surface px-2 text-base text-ink lg:text-sm">
                      {files.map((f) => (
                        <option key={f} value={f}>
                          {sources[f - 1]?.name ?? `Scan ${f}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null
              }
            />
          </section>
          <section aria-label="Your plan" className={`${paneClass("yours")} flex-1 border-line lg:border-r`}>
            <Zoomed title={comparing ? "Your plan as it is" : "Your plan with these on it"} note={comparing ? null : "What is new on it is in blue."}>
              {() => <SheetSvg page={sheet.page} hidden={sheet.hidden} marks={sheet.marks} label={sheet.label} className="block h-auto w-full bg-surface" />}
            </Zoomed>
          </section>
          <section aria-label="What the two say" className={`${paneClass("list")} flex-1`}>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">{children}</div>
          </section>
        </div>
      </div>
    </dialog>
  );
}

/** Something wide to look at closely: its name, nearer and further, and the thing itself in a box that scrolls. */
function Zoomed({ title, note, extra, least, frame, children }: { title: string; note: ReactNode; extra?: ReactNode; /** Shown at least this near, from the zoom list. */ least?: number; frame?: RefObject<HTMLDivElement | null>; children: (zoom: number) => ReactNode }) {
  const [picked, setPicked] = useState(0);
  const [asked, setAsked] = useState(least);
  if (least !== asked) {
    setAsked(least);
    if (least !== undefined && picked < least) setPicked(least);
  }
  const zoom = ZOOMS[picked]!;
  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-medium text-ink">{title}</h3>
          {note ? <p className="text-label text-ink-3">{note}</p> : null}
        </div>
        <div className="flex min-w-0 max-w-[60%] shrink-0 items-center gap-1">
          {extra}
          <button type="button" aria-label="Further away" title="Further away" disabled={picked === 0} onClick={() => setPicked((z) => Math.max(0, z - 1))} className={buttonClasses("ghost", "icon")}>
            <MagnifyingGlassMinusIcon size={16} weight="bold" aria-hidden />
          </button>
          <button type="button" aria-label="Nearer" title="Nearer" disabled={picked === ZOOMS.length - 1} onClick={() => setPicked((z) => Math.min(ZOOMS.length - 1, z + 1))} className={buttonClasses("ghost", "icon")}>
            <MagnifyingGlassPlusIcon size={16} weight="bold" aria-hidden />
          </button>
        </div>
      </div>
      <div ref={frame} tabIndex={0} aria-label={title} className="min-h-0 flex-1 overflow-auto bg-canvas-2 p-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
        <div style={{ width: `${zoom * 100}%` }}>{children(zoom)}</div>
      </div>
    </>
  );
}

function ScanPane({ source, url, look, picker }: { source: ReadSource | null; url: string | null; look: Look | null; picker: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const box = look ? partBox(look.part) : null;
  // The place is brought to the middle of the pane once the picture has its size.
  const centre = () => {
    const [f, i] = [frame.current, picture.current];
    if (!f || !i || !box || !i.complete) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    f.scrollTo({ left: i.offsetLeft - f.offsetLeft + ((box.x + box.w / 2) / 100) * i.offsetWidth - f.clientWidth / 2, top: i.offsetTop - f.offsetTop + ((box.y + box.h / 2) / 100) * i.offsetHeight - f.clientHeight / 2, behavior: calm ? "auto" : "smooth" });
  };
  const latest = useRef(centre);
  useEffect(() => {
    latest.current = centre;
  });
  useEffect(() => {
    if (look) latest.current();
  }, [look]);
  const pdf = source?.kind === "application/pdf";
  const said = look ? `Read ${look.part === "whole" ? "from the whole page" : `at the ${PART_WORDS[look.part]}`}. The box is a place to look, not a measurement.` : null;
  if (!source || !url || pdf)
    return (
      <div className="grid min-h-0 flex-1 content-start gap-3 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="min-w-0 truncate text-sm font-medium text-ink">{source?.name ?? "The old plan"}</h3>
          {picker}
        </div>
        {source && url ? (
          <>
            <p className="text-sm text-ink-2">
              A PDF opens in its own tab{look ? `, at page ${look.page}${look.part === "whole" ? "" : `: look at the ${PART_WORDS[look.part]}`}` : ""}.
            </p>
            <a href={`${url}#page=${look?.page ?? 1}`} target="_blank" rel="noopener noreferrer" className={buttonClasses("secondary", "sm", "w-fit")}>
              <ArrowSquareOutIcon size={16} weight="bold" aria-hidden />
              Open the PDF{look ? ` at page ${look.page}` : ""}
            </a>
          </>
        ) : (
          <p className="text-sm text-ink-2">This scan isn&apos;t on this device any more and wasn&apos;t kept with the project. Each detail still says where on it it was read.</p>
        )}
      </div>
    );
  return (
    <Zoomed title={source.name} note={said} extra={picker} frame={frame} {...(box ? { least: 1 } : {})}>
      {() => (
        <span data-theme="light" className="relative block overflow-hidden rounded-sm bg-surface ring-1 ring-line">
          {/* eslint-disable-next-line @next/next/no-img-element -- the surveyor's own scan, on their own screen or served to their workspace only */}
          <img ref={picture} src={url} alt={`The scan ${source.name}`} onLoad={() => look && centre()} className="block h-auto w-full" />
          {box ? <span aria-hidden className="pointer-events-none absolute rounded-[4px] border-2 border-accent bg-accent/10" style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%` }} /> : null}
        </span>
      )}
    </Zoomed>
  );
}
