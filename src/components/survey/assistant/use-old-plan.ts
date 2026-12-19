"use client";

/**
 * An old plan uploaded in the assistant (stage 366, ADR 0374): the scans waiting to be sent, the read while it comes in, and the last read
 * with the surveyor's choices on it. It lives with the conversation, outside the plan editor, so saving the plan or going on working
 * never stops a read; leaving the Plan step does, and so does Stop.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepImport, keptImport, type ReadInHand } from "@/core/survey/oldplan/kept-import";
import type { OldPlanAsk } from "@/core/survey/oldplan/ask";
import { noChoice } from "@/core/survey/oldplan/choose";
import type { RawRead } from "@/core/survey/oldplan/read";
import { readEventOf, takeLines, type ReadPartName } from "@/core/survey/oldplan/wire";
import type { SurveyDocument } from "@/core/survey/document";
import { SCANS_MOST, SCANS_TOTAL, TOO_LARGE_TOGETHER, readyScan, scanFile, type ReadyScan } from "../scan-files";
import { importKey, stage, staged } from "../staging";

/** What the page knows about reading scans here. */
export interface OldPlanSetup {
  projectId: string;
  orgId: string;
  /** Whose browser it is, or null where nothing is kept (the demo, the Sample). */
  userId: string | null;
  /** Who reads the scans, named wherever they are about to be sent. */
  provider: string;
  /** Why nothing can be read here, or null. */
  off: string | null;
  /** Whether the scans can be kept with the plan (schema v113). */
  canKeep: boolean;
  /** The Sample: a made-up old plan can be tried here, with nothing sent anywhere. */
  sample: boolean;
}

export interface Scan extends ReadyScan {
  id: string;
  /** To show it on this screen; "" for a PDF. */
  url: string;
  /** The SHA-256 of what is sent, or null where the browser can't work it out: the plan's record names a scan by it. */
  sha256: string | null;
  /** The file as the surveyor gave it, to hand on when it turns out to be a field sketch or the deed; null for the Sample's own. */
  file: File | null;
}

export interface Reading {
  id: string;
  at: number;
  words: string;
  method: "voice" | "typed";
  ask: OldPlanAsk;
  scans: Scan[];
  parts: { part: ReadPartName; state: "reading" | "came" | "missed" }[];
}

export interface ReadStart {
  words: string;
  method: "voice" | "typed";
  ask: OldPlanAsk;
  document: SurveyDocument;
}

export interface OldPlanReads {
  setup: OldPlanSetup;
  scans: readonly Scan[];
  preparing: boolean;
  /** Why a file wasn't added. */
  problem: string | null;
  keep: boolean;
  setKeep(on: boolean): void;
  add(files: readonly File[]): void;
  remove(id: string): void;
  /** Lets go of every scan not sent yet. */
  clear(): void;
  /** Says why a message with scans can't be sent, or nothing. */
  setProblem(why: string | null): void;
  reading: Reading | null;
  start(r: ReadStart): void;
  stop(): void;
  /** The last read, joined to whatever the plan is now. */
  inHand: ReadInHand | null;
  change(c: Partial<ReadInHand>): void;
  /** Opens the last read's list again under new words, with nothing read anew. */
  reopen(r: { words: string; method: "voice" | "typed"; ask: OldPlanAsk; say?: string }, c: Partial<ReadInHand>): void;
  /** A read made up for the Sample, put in hand without anything being sent. */
  take(raw: RawRead, r: Omit<ReadStart, "document">, pictures?: ReadonlyMap<string, string>): void;
  /** This visit's scans by the hash the plan names them by, to show a detail's place on one that wasn't kept. */
  urls: ReadonlyMap<string, string>;
}

/** A comparison starts with nothing ticked; bringing it over starts with what is new and plainly read. */
const firstChoice = (ask: OldPlanAsk) => (ask.do === "compare" ? noChoice() : null);

/** The server says it is still reading every ten seconds; this long without a word means the connection is gone. */
const SILENT_MS = 45_000;
const newId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function hashOf(blob: Blob): Promise<string | null> {
  try {
    const d = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

/** Reads the server's lines as they come, until the read or its failure. */
async function follow(res: Response, onPart: (parts: ReadPartName[] | { part: ReadPartName; came: boolean }) => void, quiet: () => void): Promise<{ raw: RawRead; scansKept?: boolean } | { message: string }> {
  const reader = res.body?.getReader();
  const cut = { message: "The read was cut off before it finished. The connection may have dropped, or Farbaek may be updating. Your plan wasn't changed: read it again in a minute." };
  if (!reader) return cut;
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    quiet();
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    const { lines, rest } = takeLines(done ? `${buffer}\n` : buffer);
    buffer = rest;
    for (const line of lines) {
      const e = readEventOf(line);
      if (e?.type === "reading") onPart(e.parts);
      else if (e?.type === "part") onPart({ part: e.part, came: e.came });
      else if (e?.type === "failed") return { message: e.message };
      else if (e?.type === "done") return { raw: e.raw, ...(e.scansKept === undefined ? {} : { scansKept: e.scansKept }) };
    }
    if (done) return cut;
  }
}

export interface ReadsAre {
  /** A read came back: the conversation shows it under the surveyor's words. */
  onRead(r: Reading, say?: string): void;
  onFailed(r: Reading, message: string): void;
  onStopped(r: Reading): void;
  /** A read from an earlier visit that still waits for them. */
  onBack(r: ReadInHand): void;
}

export function useOldPlanReads(setup: OldPlanSetup | null, on: ReadsAre): OldPlanReads | null {
  const [scans, setScans] = useState<Scan[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Kept unless the surveyor says otherwise: the original is what every detail is checked against.
  const [keep, setKeep] = useState(true);
  const [reading, setReading] = useState<Reading | null>(null);
  const [inHand, setInHand] = useState<ReadInHand | null>(null);
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map());
  const flight = useRef<{ ac: AbortController; id: string } | null>(null);
  const made = useRef<string[]>([]);
  const tell = useRef(on);
  useEffect(() => {
    tell.current = on;
  });
  const projectId = setup?.projectId ?? "";
  const key = setup?.userId ? importKey(setup.orgId, setup.userId, setup.projectId) : null;

  // Back on the page: a read that was never dealt with is shown again; one that was is only kept in hand.
  const seen = useRef(false);
  useEffect(() => {
    if (!key) return;
    let gone = false;
    void staged<unknown>(key).then((look) => {
      if (gone || look.status !== "found") return;
      const back = keptImport(projectId, look.value);
      if (!back) return;
      setInHand((now) => now ?? back);
      if (back.open && !seen.current) tell.current.onBack(back);
      seen.current = true;
    });
    return () => {
      gone = true;
    };
  }, [key, projectId]);

  // Whatever is in hand is kept as it changes, choices and all.
  useEffect(() => {
    if (!key || !inHand) return;
    const t = window.setTimeout(() => void stage(key, keepImport(projectId, inHand)), 400);
    return () => window.clearTimeout(t);
  }, [key, projectId, inHand]);

  useEffect(
    () => () => {
      flight.current?.ac.abort("left");
      flight.current = null;
      for (const u of made.current) URL.revokeObjectURL(u);
      made.current = [];
    },
    [],
  );

  const add = useCallback(
    (files: readonly File[]) => {
      if (files.length === 0) return;
      setProblem(null);
      setPreparing(true);
      void (async () => {
        const added: Scan[] = [];
        let why: string | null = null;
        for (const f of files.slice(0, SCANS_MOST)) {
          const r = await readyScan(f);
          if (!r.ok) {
            why = r.why;
            continue;
          }
          const url = r.scan.pdf ? "" : URL.createObjectURL(r.scan.blob);
          if (url) made.current.push(url);
          added.push({ ...r.scan, id: newId(), url, sha256: await hashOf(r.scan.blob), file: f });
        }
        setScans((now) => {
          // The same scan added twice is one scan.
          const fresh = added.filter((s, i) => !(s.sha256 && (now.some((n) => n.sha256 === s.sha256) || added.findIndex((x) => x.sha256 === s.sha256) < i)));
          return [...now, ...fresh].slice(0, SCANS_MOST);
        });
        setUrls((now) => new Map([...now, ...added.flatMap((s): [string, string][] => (s.sha256 && s.url ? [[s.sha256, s.url]] : []))]));
        if (files.length > SCANS_MOST) why ??= `Up to ${SCANS_MOST} photos and scans at a time.`;
        setProblem(why);
        setPreparing(false);
      })();
    },
    [],
  );
  const remove = useCallback((id: string) => {
    setScans((now) => now.filter((s) => s.id !== id));
    setProblem(null);
  }, []);

  const take = useCallback((raw: RawRead, r: Omit<ReadStart, "document">, pictures?: ReadonlyMap<string, string>) => {
    if (pictures) setUrls((now) => new Map([...now, ...pictures]));
    setInHand({ raw, words: r.words, open: true, groups: r.ask.groups, choice: firstChoice(r.ask) });
    setScans([]);
    setProblem(null);
    tell.current.onRead({ id: newId(), at: Date.now(), words: r.words, method: r.method, ask: r.ask, scans: raw.sources.map((s) => ({ id: s.sha256, name: s.name, blob: new Blob([]), pdf: s.kind === "application/pdf", url: pictures?.get(s.sha256) ?? "", sha256: s.sha256, file: null })), parts: [] });
  }, []);
  const clear = useCallback(() => {
    setScans([]);
    setProblem(null);
  }, []);
  const reopen = useCallback<OldPlanReads["reopen"]>(({ words, method, ask, say }, c) => {
    setInHand((now) => (now ? { ...now, words, open: true, groups: ask.groups, ...c } : now));
    tell.current.onRead({ id: newId(), at: Date.now(), words, method, ask, scans: [], parts: [] }, say);
  }, []);

  const start = useCallback(
    ({ words, method, ask, document }: ReadStart) => {
      if (!projectId || scans.length === 0 || flight.current) return;
      if (scans.reduce((sum, s) => sum + s.blob.size, 0) > SCANS_TOTAL) return setProblem(TOO_LARGE_TOGETHER);
      const sent: Reading = { id: newId(), at: Date.now(), words, method, ask, scans, parts: [] };
      const ac = new AbortController();
      flight.current = { ac, id: sent.id };
      setReading(sent);
      setScans([]);
      setProblem(null);
      const form = new FormData();
      // The press on Send under the line that says where the scans go is the say-so.
      form.set("consent", "yes");
      if (keep && setup?.canKeep) form.set("keep", "yes");
      form.set("document", JSON.stringify(document));
      scans.forEach((s, i) => form.append("photo", scanFile(s, i)));
      let silent = window.setTimeout(() => ac.abort("silent"), SILENT_MS * 2);
      const heard = () => {
        window.clearTimeout(silent);
        silent = window.setTimeout(() => ac.abort("silent"), SILENT_MS);
      };
      void (async () => {
        let end: { raw: RawRead; scansKept?: boolean } | { message: string };
        try {
          const res = await fetch(`/app/survey/${projectId}/old-plan`, { method: "POST", body: form, signal: ac.signal });
          heard();
          if (!res.ok || !(res.headers.get("content-type") ?? "").includes("ndjson")) {
            const body = (await res.json().catch(() => null)) as { message?: unknown } | null;
            end = { message: typeof body?.message === "string" && body.message ? body.message : "The scans couldn't be sent. They may be too large together, or Farbaek may be updating. Try again in a minute." };
          } else {
            end = await follow(
              res,
              (p) => setReading((now) => (now?.id !== sent.id ? now : { ...now, parts: Array.isArray(p) ? p.map((part) => ({ part, state: "reading" as const })) : now.parts.map((x) => (x.part === p.part ? { part: x.part, state: p.came ? ("came" as const) : ("missed" as const) } : x)) })),
              heard,
            );
          }
        } catch {
          end = { message: "The scans didn't arrive, or the connection dropped while they were being read. Your plan wasn't changed. Check the connection, then try again." };
        } finally {
          window.clearTimeout(silent);
        }
        if (flight.current?.id !== sent.id) return;
        flight.current = null;
        setReading(null);
        if ("raw" in end) {
          setInHand({ raw: end.raw, words, open: true, groups: ask.groups, choice: firstChoice(ask), ...(end.scansKept === undefined ? {} : { scansKept: end.scansKept }) });
          tell.current.onRead(sent);
          return;
        }
        // The scans are given back, so they can be sent again without choosing them.
        setScans((now) => (now.length > 0 ? now : sent.scans));
        tell.current.onFailed(sent, end.message);
      })();
    },
    [keep, projectId, scans, setup?.canKeep],
  );

  const stop = useCallback(() => {
    const f = flight.current;
    if (!f || !reading) return;
    flight.current = null;
    f.ac.abort("stopped");
    setReading(null);
    setScans((now) => (now.length > 0 ? now : reading.scans));
    tell.current.onStopped(reading);
  }, [reading]);

  const change = useCallback((c: Partial<ReadInHand>) => setInHand((now) => (now ? { ...now, ...c } : now)), []);

  return useMemo(
    () => (setup ? { setup, scans, preparing, problem, keep, setKeep, add, remove, clear, setProblem, reading, start, stop, inHand, change, reopen, take, urls } : null),
    [setup, scans, preparing, problem, keep, add, remove, clear, reading, start, stop, inHand, change, reopen, take, urls],
  );
}
