"use client";

/**
 * A sketch photo, small, with a ring where a reading is written (stage 316, ADR 0320). The reader gives where writing is in the photo's own
 * pixels, so the ring is placed by the photo's real size, known once it loads: right for every read, old or new.
 */
import { useState } from "react";

export function SketchRing({ url, photo, label }: { url: string; photo: { x: number; y: number }; label: string }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const measure = (img: HTMLImageElement | null) => {
    if (img && img.complete && img.naturalWidth > 0 && !size) setSize({ width: img.naturalWidth, height: img.naturalHeight });
  };
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="relative block w-32 shrink-0 overflow-hidden rounded-sm ring-1 ring-line hover:ring-line-strong sm:w-40">
      {/* eslint-disable-next-line @next/next/no-img-element -- a private photo from Farbaek's own route, read with the person's session */}
      <img
        ref={measure}
        src={url}
        alt={`The sketch photo, with ${label} ringed`}
        loading="lazy"
        className="block h-auto w-full"
        onLoad={(e) => setSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
      />
      {size ? (
        <span
          aria-hidden
          className="absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-accent"
          style={{ left: `${Math.min(100, (100 * photo.x) / size.width)}%`, top: `${Math.min(100, (100 * photo.y) / size.height)}%` }}
        />
      ) : null}
    </a>
  );
}
