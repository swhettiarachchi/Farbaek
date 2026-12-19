"use client";

/**
 * Says when Farbaek was updated while a page was open (stage 364, ADR 0372). A page left open keeps running the version it was opened
 * with: moving to another page brings the new one, but someone who stays on one page, such as a plan being drawn, sees nothing new
 * until they reload. The page asks the server which build it runs when the person comes back to the tab, and every few minutes while
 * they look at it. It never reloads by itself: what's on the page may not be saved yet.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowClockwiseIcon, XIcon } from "@/components/icons";
import { buttonClasses } from "@/components/ui/button";

/** How often to ask while the page is looked at, and the least time between two asks. */
export const ASK_EVERY_MS = 5 * 60_000;
export const ASK_AT_MOST_MS = 60_000;

/** The new build to tell the person about, or null: a build known on both sides, not this page's own, not one put away already. */
export function newBuild(mine: string | null, answer: unknown, putAway: string | null): string | null {
  const build = answer && typeof answer === "object" && "build" in answer ? (answer as { build: unknown }).build : null;
  return mine && typeof build === "string" && /^[0-9a-f]{12}$/.test(build) && build !== mine && build !== putAway ? build : null;
}

export function UpdateNotice({ build }: { build: string | null }) {
  // The build this page's own code came from: what the server said first, not what a later refresh of the page's data says.
  const [mine] = useState(build);
  const [found, setFound] = useState<string | null>(null);
  const putAway = useRef<string | null>(null);
  const askedAt = useRef(0);
  const ask = useCallback(async () => {
    if (!mine || document.visibilityState !== "visible" || Date.now() - askedAt.current < ASK_AT_MOST_MS) return;
    askedAt.current = Date.now();
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      if (!res.ok) return;
      setFound(newBuild(mine, await res.json(), putAway.current));
    } catch {
      // No connection, or the server is restarting: asked again later.
    }
  }, [mine]);
  useEffect(() => {
    askedAt.current = Date.now();
    const look = () => void ask();
    const timer = window.setInterval(look, ASK_EVERY_MS);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, [ask]);

  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4.25rem)] z-40 flex justify-center px-3 lg:top-3">
      {found ? (
        <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full bg-surface py-1 pl-4 pr-1 text-label text-ink shadow-e2 ring-1 ring-line motion-safe:animate-[usage-in_220ms_cubic-bezier(0.16,1,0.3,1)_both]">
          <span className="min-w-0">Farbaek was updated.</span>
          <button type="button" onClick={() => window.location.reload()} className={buttonClasses("primary", "sm", "shrink-0")}>
            <ArrowClockwiseIcon size={14} weight="bold" aria-hidden />
            Reload
          </button>
          <button
            type="button"
            aria-label="Not now"
            title="Not now"
            onClick={() => {
              putAway.current = found;
              setFound(null);
            }}
            className="inline-flex tap size-10 shrink-0 items-center justify-center rounded-full text-ink-3 transition-colors duration-150 hover:bg-canvas-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            <XIcon size={14} weight="bold" aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  );
}
