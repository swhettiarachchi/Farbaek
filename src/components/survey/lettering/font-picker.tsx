"use client";

/**
 * A surveyor's own font, from a file on their computer (stage 371, ADR 0379). It's read here, in the browser, and the file goes nowhere:
 * the shapes of its letters are kept with the plan, so it opens and prints in them on any computer.
 */
import { FilePlusIcon } from "@/components/icons";
import { useRef, useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { FONT_FILE_MAX, readFont } from "@/core/survey/lettering/truetype";
import type { LetteringTools } from "./use-lettering";

export function FontPicker({ tools, readOnly, what }: { tools: LetteringTools; readOnly: boolean; what: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState<{ tone: "done" | "error"; text: string } | null>(null);
  const [reading, setReading] = useState(false);

  const take = async (file: File) => {
    setReading(true);
    setSaid(null);
    try {
      const r = file.size > FONT_FILE_MAX ? ({ ok: false, message: "This file is larger than 25 MB. Choose the font's own .ttf file." } as const) : readFont(new Uint8Array(await file.arrayBuffer()), file.name);
      if (!r.ok) setSaid({ tone: "error", text: r.message });
      else if (tools.bringFont(r.face)) {
        const without = r.missing.length > 0 ? ` It has no ${r.missing.join(" ")}, so a line with one of those is printed in the sheet's own font.` : "";
        setSaid({ tone: "done", text: `${r.face.name} is used for ${what} now. Its letters are kept with this plan, so it prints the same on any computer.${without}` });
      }
    } catch {
      setSaid({ tone: "error", text: "This file couldn't be opened. Try again, or choose another." });
    } finally {
      setReading(false);
    }
  };

  return (
    <div className="grid gap-1.5">
      <input
        ref={input}
        type="file"
        accept=".ttf,.ttc,font/ttf,font/collection"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void take(file);
        }}
      />
      <button type="button" disabled={readOnly || reading} onClick={() => input.current?.click()} className={buttonClasses("secondary", "sm", "w-fit")}>
        <FilePlusIcon size={16} weight="bold" aria-hidden /> {reading ? "Reading the font…" : "Use a font of your own"}
      </button>
      {said ? (
        <p role={said.tone === "error" ? "alert" : "status"} className={`text-sm ${said.tone === "error" ? "text-failed" : "text-ink-2"}`}>
          {said.text}
        </p>
      ) : (
        <p className="text-label text-ink-3">A .ttf file from your computer. It&apos;s read here and not sent anywhere. Use one you have the right to use.</p>
      )}
    </div>
  );
}
