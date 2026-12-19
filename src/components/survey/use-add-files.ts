"use client";

/**
 * Files given to a plan that is already drawn (stage 306, ADR 0311; in the conversation too since stage 369, ADR 0378): more survey
 * files, another sketch or the deed. What each file holds is worked out here at once, against the points the plan has; one press adds
 * them and updates only what they change. "Add to this plan" on the Plan step and "Add a file" in the assistant are this one thing.
 *
 * Nothing is sent anywhere until that press, and the server reads every file again itself.
 */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { readSketchesAction, readTitleIntoPlanAction } from "@/app/app/survey/ai-actions";
import { addToSurveyPlanAction, type AddState } from "@/app/app/survey/actions";
import type { AdjustMethod } from "@/core/survey/adjust";
import { SKETCH_LIMITS, sketchTooSmall } from "@/core/survey/autosurvey/sketch";
import { START_LIMITS, kindOfUpload, notReadYet, readSurveyFile, type FileRead } from "@/core/survey/autosurvey/start";
import { conflictSaid, pointConflicts } from "@/core/survey/autosurvey/update";
import { crsById } from "@/core/survey/crs";
import { IMPORT_LIMITS } from "@/core/survey/import/delimited";
import { leftOut, takeFiles, whatStays } from "./given-files";
import { photoSize, shrink } from "./photo";
import { lastSavedVersion } from "./save-drawing";
import { DEED_LIMITS, decodeSurveyText, workbookUploads } from "./start-uploads";
import { PLAN_UNSAVED_REASON, setPlanHeld, usePlanHeld, usePlanUnsaved } from "./unsaved-plan";

export type AddItem =
  | { key: string; name: string; kind: "data"; content: string; read: FileRead | null; problem: string | null; note: string | null; fresh: number; repeats: number; adjust: AdjustMethod | null }
  /** `small`: why it is too small to be read as a sketch, which a deed may be. */
  | { key: string; name: string; kind: "photo"; photo: Blob | null; problem: string | null; small: string | null; deed: boolean; pdf: boolean }
  | { key: string; name: string; kind: "unread"; reason: string };

export interface AddFilesSetup {
  projectId: string;
  baseVersion: number;
  crsId: string;
  /** The points the plan has, as they stand. */
  known: readonly { pointId: string; e: number; n: number; z: number | null; code: string | null }[];
  keptSketches: number;
  readOnly: string | null;
  /** Why photos can't be read here, or null. */
  photosOff: string | null;
}

/** What an update did: what it said, what it left alone, what wasn't read, and the versions before and after. */
export interface AddOutcome {
  said: string[];
  kept: string[];
  failed: string[];
  before: number;
  version: number;
}

export interface AddFiles {
  setup: AddFilesSetup;
  items: readonly AddItem[];
  /** Files are being opened and read here. */
  reading: boolean;
  /** The update is running. */
  pending: boolean;
  working: string | null;
  consent: boolean;
  setConsent(on: boolean): void;
  /** Photos that will be read by the AI are among the files. */
  photos: boolean;
  sketches: boolean;
  /** Why it can't be updated yet, or null. */
  blocked: string | null;
  /** The plan has edits that aren't saved, and that is all that holds it. */
  unsaved: boolean;
  error: Extract<AddState, { status: "error" }> | null;
  /** Files that were left out because this many can't be taken at a time, said in words. */
  over: string | null;
  outcome: AddOutcome | null;
  /** Adds files; photos and PDFs are taken as what the surveyor said they are. Gives back the ones there was room for. */
  add(files: readonly File[], as?: "sketch" | "deed"): readonly File[];
  remove(key: string): void;
  clear(): void;
  setDeed(key: string, deed: boolean): void;
  setAdjust(key: string, adjust: AdjustMethod | null): void;
  update(): void;
}

const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
const isWorkbook = (f: File) => /\.xls[xm]$/i.test(f.name);
/** Said over the plan while it is being updated: a change made then would be lost when the new version arrives. */
const HELD = "Farbaek is adding your files to this plan. You can change it again when that's finished.";
/** How long the plan is held for the page to show its new version, once the update is over. */
const HELD_MOST_MS = 15_000;
const unread = (key: string, name: string, problem: string): AddItem => ({ key, name, kind: "data", content: "", read: null, problem, note: null, fresh: 0, repeats: 0, adjust: null });

/** `onDone` is also told the names of the files that are still here: ones given while it was running, and ones that couldn't be read. */
export function useAddFiles(setup: AddFilesSetup | null, onDone?: (o: AddOutcome, left: readonly string[]) => void): AddFiles | null {
  const router = useRouter();
  const unsaved = usePlanUnsaved();
  const held = usePlanHeld();
  const [items, setItems] = useState<AddItem[]>([]);
  // How many gifts of files are being opened: two can overlap, and the plan waits for both.
  const [opening, setOpening] = useState(0);
  const reading = opening > 0;
  const [over, setOver] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<"adding" | "reading" | "title" | null>(null);
  const [error, setError] = useState<AddFiles["error"]>(null);
  const [outcome, setOutcome] = useState<AddOutcome | null>(null);
  const [pending, start] = useTransition();
  const counter = useRef(0);
  const done = useRef(onDone);
  const here = useRef(items);
  useEffect(() => {
    done.current = onDone;
    here.current = items;
  });
  // Files being opened, so there is never more given than there is room for; and which list they belong to: put away, it takes no more.
  const coming = useRef<readonly File[]>([]);
  const which = useRef(0);
  // The plan is held from the press until the page shows the version it made.
  const holding = useRef<number | null>(null);
  const shownVersion = setup?.baseVersion ?? 0;
  const letGo = useCallback(() => {
    if (holding.current === null) return;
    holding.current = null;
    setPlanHeld(null);
  }, []);
  useEffect(() => {
    if (holding.current !== null && shownVersion >= holding.current) letGo();
  }, [shownVersion, letGo]);
  useEffect(() => letGo, [letGo]);
  const crsId = setup?.crsId ?? "";
  const known = setup?.known;
  const have = useMemo(() => new Set((known ?? []).map((p) => p.pointId)), [known]);

  const readData = useCallback(
    (name: string, content: string, adjust: AdjustMethod | null): Pick<Extract<AddItem, { kind: "data" }>, "read" | "problem" | "fresh" | "repeats"> => {
      const r = readSurveyFile(name, content, crsById(crsId), adjust);
      if (!r.ok) return { read: null, problem: r.problem, fresh: 0, repeats: 0 };
      const clash = pointConflicts(known ?? [], r.read);
      const fresh = r.read.points.filter((p) => !have.has(p.pointId)).length;
      const repeats = r.read.points.length - fresh;
      if (clash.length > 0) return { read: r.read, problem: `${clash.slice(0, 3).map(conflictSaid).join(" ")}${clash.length > 3 ? ` And ${clash.length - 3} more.` : ""} Points are never changed once imported: if a point was shot again, give it a new number in the file.`, fresh, repeats };
      return { read: r.read, problem: null, fresh, repeats };
    },
    [crsId, known, have],
  );

  /** One file made ready, read here where it can be. A workbook is one file for each of its sheets that holds points. */
  const ready = useCallback(
    async (file: File, as: "sketch" | "deed" | undefined): Promise<AddItem[]> => {
      const nextKey = () => {
        counter.current += 1;
        return `${counter.current}-${file.name}`;
      };
      const kind = kindOfUpload(file.name, file.type);
      if (kind === "document") {
        if (isPdf(file) && file.size <= DEED_LIMITS.pdfBytes) return [{ key: nextKey(), name: file.name, kind: "photo", photo: file, problem: null, small: null, deed: true, pdf: true }];
        return [{ key: nextKey(), name: file.name, kind: "unread", reason: isPdf(file) ? `This PDF is larger than ${DEED_LIMITS.pdfBytes / 1_000_000} MB. Scan it at a lower resolution, or photograph its pages.` : notReadYet(file.name) }];
      }
      if (kind === "sketch") {
        const photo = await shrink(file).catch(() => null);
        const size = photo ? await photoSize(photo) : null;
        const problem = !photo ? "This photo couldn't be opened here. Save it as a JPEG or PNG and add it again." : photo.size > SKETCH_LIMITS.photoBytes ? "This photo is still too large after shrinking. Take it again, or crop it to the sketch." : null;
        const small = size ? sketchTooSmall(size.width, size.height, "This photo") : null;
        return [{ key: nextKey(), name: file.name, kind: "photo", photo: problem ? null : photo, problem, small, deed: as === "deed", pdf: false }];
      }
      if (isWorkbook(file)) {
        const sheets = await workbookUploads(file, nextKey).catch(() => null);
        if (!sheets) return [unread(nextKey(), file.name, "This workbook couldn't be opened here. Save the sheet with the points as CSV and add that.")];
        return sheets.flatMap((s): AddItem[] => (s.kind !== "survey-data" ? [] : s.problem ? [unread(s.key, s.name, s.problem)] : [{ key: s.key, name: s.name, kind: "data", content: s.content, note: s.encoding, adjust: null, ...readData(s.name, s.content, null) }]));
      }
      if (file.size > IMPORT_LIMITS.maxBytes) return [unread(nextKey(), file.name, `This file is larger than ${IMPORT_LIMITS.maxBytes / 1024 / 1024} MB. Export only this survey's points.`)];
      const text = await decodeSurveyText(file).catch(() => null);
      if (!text) return [unread(nextKey(), file.name, "This file couldn't be opened here. Check that it's still where it was, then add it again.")];
      return [{ key: nextKey(), name: file.name, kind: "data", content: text.content, note: text.encoding, adjust: null, ...readData(file.name, text.content, null) }];
    },
    [readData],
  );

  const add = useCallback<AddFiles["add"]>(
    (files, as) => {
      const { taken, over: said } = takeFiles(files, here.current.length, coming.current.length, START_LIMITS.files);
      if (files.length === 0) return taken;
      setError(null);
      setOver(said);
      if (taken.length === 0) return taken;
      setOutcome(null);
      setOpening((n) => n + 1);
      coming.current = [...coming.current, ...taken];
      const mine = which.current;
      void (async () => {
        const added: AddItem[] = [];
        for (const file of taken) added.push(...(await ready(file, as)));
        setOpening((n) => n - 1);
        // Put away while they were being opened: they stay away.
        if (which.current !== mine) return;
        coming.current = coming.current.filter((f) => !taken.includes(f));
        // A workbook is one file for each of its sheets, so there can be more than were given.
        const space = Math.max(0, START_LIMITS.files - here.current.length);
        if (added.length > space) setOver(leftOut(added.length - space, START_LIMITS.files));
        here.current = [...here.current, ...added.slice(0, space)];
        setItems(here.current);
      })();
      return taken;
    },
    [ready],
  );

  const data = items.filter((x): x is Extract<AddItem, { kind: "data" }> => x.kind === "data");
  const photos = items.filter((x): x is Extract<AddItem, { kind: "photo" }> => x.kind === "photo" && x.photo !== null);
  const photoProblem = (x: AddItem) => (x.kind === "photo" ? (x.problem ?? (x.deed ? null : x.small)) : null);
  const sketches = photos.filter((x) => !x.deed);
  const deeds = photos.filter((x) => x.deed);
  const kept = setup?.keptSketches ?? 0;
  const wrong =
    (items.length === 0 ? "Choose the files to add first." : null) ??
    (data.some((x) => x.problem) || items.some(photoProblem) ? "Remove or fix the files that need a look first." : null) ??
    (photos.length > 0 && setup?.photosOff ? setup.photosOff : null) ??
    (photos.length > 0 && !consent ? "Tick that the photos may be read with Claude, or remove them." : null) ??
    (sketches.length + kept > SKETCH_LIMITS.photos ? `This plan keeps ${kept} sketch ${kept === 1 ? "photo" : "photos"}, and Farbaek reads up to ${SKETCH_LIMITS.photos} together: add ${Math.max(0, SKETCH_LIMITS.photos - kept)} at most.` : null) ??
    (deeds.length > DEED_LIMITS.photos ? `Farbaek reads up to ${DEED_LIMITS.photos} photos or scans of the deed together.` : null) ??
    (data.length === 0 && photos.length === 0 ? "None of these files can be read. Add a survey file, a sketch or the deed." : null) ??
    (have.size === 0 && data.length > 0 ? "This plan has no points yet. The first survey file is brought in on the Import step, where its grid and its columns are confirmed." : null) ??
    (have.size === 0 && sketches.length > 0 ? "A sketch is read against the survey's points, and this plan has none yet. Bring the survey file in on the Import step first." : null);
  // An update running from the other place on this page holds the plan here too.
  const blocked = setup?.readOnly ?? held ?? (unsaved ? PLAN_UNSAVED_REASON : null) ?? wrong;

  const update = () => {
    if (!setup || blocked || pending || reading) return;
    const { projectId } = setup;
    // A save just made can be ahead of the page, which is still drawing itself again from it.
    const baseVersion = Math.max(setup.baseVersion, lastSavedVersion(projectId));
    setError(null);
    setOver(null);
    setOutcome(null);
    holding.current = Number.POSITIVE_INFINITY;
    setPlanHeld(HELD);
    // Said before it starts: what is set inside, before the first answer, shows only once everything is over.
    setPhase(data.length > 0 ? "adding" : sketches.length > 0 ? "reading" : "title");
    start(async () => {
      // What went on the plan leaves the list. What couldn't be read stays, to be sent again; so does a file given meanwhile.
      const gone = new Set(items.filter((x) => x.kind === "unread").map((x) => x.key));
      let version = baseVersion;
      const said: string[] = [];
      const left: string[] = [];
      const failed: string[] = [];
      if (data.length > 0) {
        const r = await addToSurveyPlanAction({ projectId, baseVersion: version, crsId, files: data.map((x) => ({ name: x.name, content: x.content, adjust: x.adjust })) }).catch((): AddState => ({ status: "error", message: "The files couldn't be sent. They may be too large together, or Farbaek may have been updated since this page was opened: add fewer at a time, or reload the page and add them again.", problems: [] }));
        if (r.status === "error") {
          setPhase(null);
          setError(r);
          letGo();
          return;
        }
        if (r.status === "done") {
          version = r.version;
          said.push(r.message, ...r.said);
          left.push(...r.kept);
        }
        for (const x of data) gone.add(x.key);
      }
      if (sketches.length > 0) {
        setPhase("reading");
        const form = new FormData();
        form.set("projectId", projectId);
        form.set("baseVersion", String(version));
        form.set("consent", "yes");
        form.set("withStored", "yes");
        for (const s of sketches) form.append("photo", s.photo!, s.name);
        const r = await readSketchesAction(form).catch(() => ({ status: "error" as const, message: "The connection dropped while the sketches were sent." }));
        if (r.status === "error") failed.push(`The sketches weren't read: ${r.message}`);
        else {
          for (const s of sketches) gone.add(s.key);
          if (r.status === "done") {
            version = r.version;
            said.push(r.message);
          }
        }
      }
      if (deeds.length > 0) {
        setPhase("title");
        const form = new FormData();
        form.set("projectId", projectId);
        form.set("baseVersion", String(version));
        form.set("consent", "yes");
        for (const d of deeds) form.append("photo", d.photo!, d.name);
        const r = await readTitleIntoPlanAction(form).catch(() => ({ status: "error" as const, message: "The connection dropped while the photos were sent." }));
        if (r.status === "error") failed.push(`The deed wasn't read: ${r.message}`);
        else {
          for (const d of deeds) gone.add(d.key);
          version = r.version;
          said.push(r.message);
        }
      }
      setPhase(null);
      const { stay, consent: agreed } = whatStays(here.current, gone, new Set(photos.map((x) => x.key)));
      here.current = stay;
      setItems(stay);
      setConsent(agreed);
      if (said.length === 0 && failed.length > 0) {
        // Nothing went on the plan, so nothing is over: the files are still here, with why.
        setError({ status: "error", message: failed.join(" "), problems: [] });
        letGo();
        return;
      }
      const o: AddOutcome = { said, kept: left, failed, before: baseVersion, version };
      setOutcome(o);
      done.current?.(o, [...new Set([...stay, ...coming.current].map((x) => x.name))]);
      if (version > shownVersion) {
        holding.current = version;
        window.setTimeout(() => (holding.current === version ? letGo() : undefined), HELD_MOST_MS);
      } else letGo();
      router.refresh();
    });
  };

  if (!setup) return null;
  return {
    setup,
    items,
    reading,
    pending,
    working: phase === "adding" ? "Adding the files and updating the plan…" : phase === "reading" ? "Reading the sketches with Claude. It usually takes two to four minutes." : phase === "title" ? "Reading the deed into the title…" : null,
    consent,
    setConsent,
    photos: photos.length > 0,
    sketches: sketches.length > 0,
    blocked,
    unsaved: !setup.readOnly && unsaved && wrong === null,
    error,
    over,
    outcome,
    add,
    remove: (key) => {
      setOver(null);
      here.current = here.current.filter((y) => y.key !== key);
      setItems(here.current);
    },
    clear: () => {
      which.current += 1;
      coming.current = [];
      here.current = [];
      setItems([]);
      setConsent(false);
      setError(null);
      setOver(null);
    },
    setDeed: (key, deed) => setItems((now) => now.map((y) => (y.key === key && y.kind === "photo" ? { ...y, deed } : y))),
    setAdjust: (key, adjust) => setItems((now) => now.map((y) => (y.key === key && y.kind === "data" ? { ...y, adjust, ...readData(y.name, y.content, adjust) } : y))),
    update,
  };
}
