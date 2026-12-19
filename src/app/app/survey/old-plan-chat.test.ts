/**
 * An old plan uploaded in the assistant, from the upload to the print (stage 366, ADR 0374): the route that reads it, the list that sets
 * it beside the open plan, what the surveyor puts on, the save, the undo and the sheet, run as they run for real with a labelled fake
 * model and a stand-in for the database. Nothing here calls a model. Every plan, name and point is SYNTHETIC.
 *
 * The first twelve tests are the twelve situations of the owner's brief, in its order.
 */
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SurveyDocument } from "@/core/survey/document";
import { SAMPLE_POINTS, sampleDocument } from "@/core/survey/fixtures";
import { cantKeep, choiceFor, partAnswers } from "@/core/survey/oldplan/choose";
import { ALL_POINTS, details, field, landPlan, line, noOwn, rawRead, wholeRead } from "@/core/survey/oldplan/fixture";
import { oldPlanReport } from "@/core/survey/oldplan/import-report";
import { mergeInto, mergePlan, startChoice, type MergeChoice, type MergePlan } from "@/core/survey/oldplan/merge";
import type { RawRead } from "@/core/survey/oldplan/read";
import { sampleRawRead } from "@/core/survey/oldplan/sample";
import { importNote, importPatch, saysTakenBack, takeBackImport } from "@/core/survey/oldplan/take-back";
import { readEventOf, takeLines, type ReadEvent } from "@/core/survey/oldplan/wire";
import type { SurveyPoint } from "@/core/survey/parcel";
import { reportPages } from "@/core/survey/export/report";
import { buildPlan } from "@/core/survey/view";

type Parts = "details" | "writing" | "figures";
const s = vi.hoisted(() => ({
  ctx: null as unknown,
  points: [] as unknown[],
  doc: null as unknown,
  version: 1,
  saves: [] as { projectId: string; baseVersion: number; document: unknown; note: string | null }[],
  kept: [] as { projectId: string; sources: { name: string; mime: string; sha256: string }[] }[],
  keepWorks: true,
  limits: [] as string[],
  refuse: "" as string,
  own: true,
  /** What the fake model answers with, and which parts of it fail. */
  answers: null as unknown,
  fails: new Set<string>(),
  asked: [] as { what: string; files: string[] }[],
  signal: undefined as AbortSignal | undefined,
  hang: false,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("@/server/workspace/context", () => ({ loadAppContext: async () => s.ctx }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
vi.mock("@/server/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    rpc: async (name: string, args: { p_key?: string }) => {
      if (name === "app_rate_limit") {
        s.limits.push(args.p_key ?? "");
        return { data: !(s.refuse && (args.p_key ?? "").startsWith(s.refuse)), error: null };
      }
      return { data: null, error: null };
    },
  }),
}));
vi.mock("@/server/workspace/supabase-writer", () => ({ createSupabaseWriteDeps: () => ({}) }));
vi.mock("@/server/ai/workspace-ai", () => ({
  aiForWorkspace: async () => ({
    own: s.own,
    client: {},
    deps: {
      role: async () => "owner",
      billing: async () => null,
      reserveFreeUsage: async () => ({ ok: true, value: "entry-1" }),
      settleUsage: async () => ({ ok: true, value: null }),
      recordAiDraft: async () => ({ ok: true, value: null }),
      newEventId: () => "key-1",
      now: () => new Date("2026-12-19T08:00:00Z"),
    },
  }),
}));
vi.mock("@/server/ai/survey-drafter", async () => {
  const actual = await vi.importActual<typeof import("@/server/ai/survey-drafter")>("@/server/ai/survey-drafter");
  const usage = { model: "claude-opus-5-5", inputTokens: 1_000, outputTokens: 500, cacheWriteTokens: 0, cacheReadTokens: 0 };
  const lost = { ok: false as const, failure: "PROVIDER_ERROR" as const, usage: null };
  type Images = { images: { name?: string }[]; pass?: number };
  const answer = async (what: string, r: Images, signal: AbortSignal | undefined, output: (raw: RawRead) => unknown) => {
    s.asked.push({ what, files: r.images.map((i) => i.name ?? "") });
    s.signal = signal;
    if (s.hang) await new Promise<void>((done) => signal?.addEventListener("abort", () => done(), { once: true }));
    const given = output(s.answers as RawRead);
    return s.fails.has(what) || given === null || given === undefined ? lost : { ok: true as const, output: given, usage };
  };
  return {
    ...actual,
    createAnthropicSurveyDrafter: () => ({
      model: "claude-opus-5-5",
      maxOutputTokens: 12_000,
      draft: async () => lost,
      read: (r: Images, signal?: AbortSignal) => answer("details", r, signal, (x) => x.details),
      inventory: (r: Images, signal?: AbortSignal) => answer("writing", r, signal, (x) => x.list),
      figures: (r: Images, signal?: AbortSignal) => answer("figures", r, signal, (x) => x.copies?.[(r.pass ?? 1) - 1]),
    }),
  };
});
vi.mock("@/server/survey/store", async () => {
  const actual = await vi.importActual<typeof import("@/server/survey/store")>("@/server/survey/store");
  return {
    ...actual,
    surveyStore: {
      saveDrawing: async (_a: unknown, _b: unknown, input: (typeof s.saves)[number]) => {
        if (input.baseVersion !== s.version) return { ok: false, code: "VERSION_CONFLICT", message: "Someone saved a newer version." };
        s.saves.push(input);
        s.doc = input.document;
        s.version += 1;
        return { ok: true, value: s.version };
      },
      keepSources: async (_a: unknown, _b: unknown, input: (typeof s.kept)[number]) => {
        if (!s.keepWorks) return { ok: false, code: "DATABASE", message: "Not now." };
        s.kept.push(input);
        return { ok: true, value: input.sources.length };
      },
    },
  };
});
const PROJECT = "11111111-1111-4111-8111-111111111111";
const projectNow = () => ({
  project: { id: PROJECT, name: "Sample land", crsId: "EPSG:5235", crsConfirmedAt: "2026-12-18T08:00:00.000Z", crsConfirmedBy: "user-1" },
  points: s.points,
  corrections: [],
  sources: [],
  drawing: { readable: true, document: s.doc, version: s.version, createdAt: "2026-12-19T08:00:00.000Z" },
  versions: [],
  approvals: [],
  exports: [],
  profiles: [],
});
vi.mock("@/server/survey/read", async () => ({ ...(await vi.importActual<object>("@/server/survey/read")), loadSurveyProject: async (_u: unknown, _o: unknown, id: string) => (id === PROJECT ? projectNow() : null) }));

const { POST } = await import("./[projectId]/old-plan/route");
const { saveSurveyDrawingAction } = await import("./actions");
const { reportInputFor } = await import("@/server/survey/report");
const { renderPdf } = await import("@/server/survey/pdf");

const NOW = new Date("2026-12-19T08:00:00Z");
const ASK = { do: "bring" as const, groups: null };
const jpeg = (name = "old plan.jpg", mark = 0) => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, mark])], name, { type: "image/jpeg" });
const pdf = (pages: number, name = "deed.pdf") => new File([`%PDF-1.4\n${"1 0 obj << /Type /Page >> endobj\n".repeat(pages)}`], name, { type: "application/pdf" });
const shaOf = async (f: File) => createHash("sha256").update(Buffer.from(await f.arrayBuffer())).digest("hex");

/** The scan, sent with the open plan as the assistant sends it. */
function upload(files: File[], over: Record<string, string | null> = {}, at: { project?: string; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<Response> {
  const form = new FormData();
  for (const [k, v] of Object.entries({ consent: "yes", keep: "yes", document: JSON.stringify(s.doc), ...over })) if (v !== null) form.set(k, v);
  for (const f of files) form.append("photo", f);
  const project = at.project ?? PROJECT;
  return POST(new Request(`https://farbaek.test/app/survey/${project}/old-plan`, { method: "POST", body: form, headers: at.headers ?? { origin: "https://farbaek.test" }, ...(at.signal ? { signal: at.signal } : {}) }), { params: Promise.resolve({ projectId: project }) });
}

async function events(res: Response): Promise<ReadEvent[]> {
  expect(res.headers.get("content-type")).toContain("ndjson");
  return takeLines(await res.text()).lines.flatMap((l) => readEventOf(l) ?? []);
}

/** Uploaded and read: the read as the browser gets it. */
async function readOf(files: File[], answers: RawRead): Promise<{ raw: RawRead; said: ReadEvent[] }> {
  s.answers = answers;
  const res = await upload(files);
  expect(res.status).toBe(200);
  const said = await events(res);
  const last = said.at(-1)!;
  if (last.type !== "done") throw new Error(`the read ended with ${JSON.stringify(last)}`);
  return { raw: last.raw, said };
}

const open = () => s.doc as SurveyDocument;
const points = () => s.points as SurveyPoint[];
const beside = (raw: RawRead, document = open()): MergePlan => mergePlan({ document, points: points(), raw, now: NOW });
const put = (raw: RawRead, choice: MergeChoice, document = open()) => mergeInto({ document, points: points(), raw, now: NOW }, choice);
const item = (plan: MergePlan, label: string) => plan.items.find((i) => i.label === label)!;
const chosen = (choice: MergeChoice, plan: MergePlan, label: string): MergeChoice => ({ ...choice, taken: new Map([...choice.taken, [item(plan, label).key, item(plan, label).now]]) });
/** The save the plan editor makes: what was taken back since the last version is said with it. */
async function save(next: SurveyDocument) {
  const before = open();
  const note = importNote(before, next);
  const r = await saveSurveyDrawingAction({ projectId: PROJECT, baseVersion: s.version, document: JSON.parse(JSON.stringify(saysTakenBack(before, next, NOW.toISOString()))), ...(note ? { note } : {}) });
  expect(r).toMatchObject({ status: "done" });
}
const view = (document = open()) => buildPlan({ points: points(), corrections: [], document, crsId: "EPSG:5235", crsConfirmation: "confirmed", surveyor: null, approval: null });
const reportNow = (document = open()) => {
  const v = view(document);
  return oldPlanReport({ doc: document, transfer: v.transfer, against: v.against, findings: v.findings })!;
};
const rows = (id: string, document = open()) => reportNow(document).sections.find((x) => x.id === id)?.rows ?? [];
const sheetWords = (document = open()) => view(document).sheet.pages.flatMap((p) => p.items.flatMap((i) => (i.kind === "text" ? [i.text] : []))).join(" ");

beforeEach(() => {
  Object.assign(s, { ctx: { mode: "live", current: { id: "org-1" }, user: { id: "user-1" }, role: "owner", writes: { enabled: true, reason: "" } }, points: [...ALL_POINTS], doc: landPlan(), version: 1, saves: [], kept: [], keepWorks: true, limits: [], refuse: "", own: true, answers: wholeRead(), fails: new Set<string>(), asked: [], signal: undefined, hang: false });
});

describe("the twelve situations of the brief", () => {
  it("1. reads an old plan uploaded after the plan was made, and puts it on that plan", async () => {
    const file = jpeg();
    const { raw, said } = await readOf([file], wholeRead());
    expect(said[0]).toEqual({ type: "reading", parts: ["details", "writing", "figures"] });
    expect(said.filter((e) => e.type === "part").map((e) => e.type === "part" && e.part).sort()).toEqual(["details", "figures", "writing"]);
    expect(raw.sources).toEqual([{ name: "old plan.jpg", sha256: await shaOf(file), kind: "image/jpeg", pages: 1 }]);
    // The original is kept, as it was sent.
    expect(s.kept).toEqual([{ projectId: PROJECT, sources: [expect.objectContaining({ name: "old plan.jpg", sha256: await shaOf(file) })] }]);
    // Reading changes nothing.
    expect(s.saves).toEqual([]);

    const before = open();
    const after = put(raw, startChoice(beside(raw))).document;
    await save(after);
    expect(s.saves).toHaveLength(1);
    expect(s.saves[0]).toMatchObject({ projectId: PROJECT, baseVersion: 1 });
    expect(s.saves[0]!.note).toContain("old plan");
    expect(open().sheet.landName).toBe("Kosgahawatta");
    // The plan that was open is the plan there still is: its land, its points and its road.
    expect(open().lots).toEqual(before.lots);
    expect(open().roads.map((r) => [r.id, r.edgeA, r.edgeB])).toEqual(before.roads.map((r) => [r.id, r.edgeA, r.edgeB]));
  });

  it("2. reads a scanned PDF of several pages, and says which page each thing was on", async () => {
    const answers = rawRead({
      details: details({ fields: [{ ...field("landName", "Kosgahawatta"), page: "1" }, { ...field("village", "Sampletown"), page: "3" }] }),
      list: { lines: [line("Kosgahawatta", "title"), line("Sampletown", "title", { page: "3" })], own: noOwn(), cut: "no" },
    });
    const { raw } = await readOf([pdf(3)], answers);
    expect(raw.sources[0]).toMatchObject({ kind: "application/pdf", pages: 3 });
    const village = beside(raw).items.find((i) => i.key === "sheet.village")!;
    expect(village.at).toMatchObject({ file: 1, page: 3 });
    const after = put(raw, startChoice(beside(raw))).document;
    expect(after.detailsRead!.trace!["sheet.village"]).toMatchObject({ page: 3 });
    // Longer than a deed: refused before the model is asked.
    s.asked = [];
    const long = await upload([pdf(11)]);
    expect(long.status).toBe(400);
    expect((await long.json()).message).toContain("up to 10 pages");
    expect(s.asked).toEqual([]);
  });

  it("3. reads a photo of a plan drawn by hand, and leaves what it can't read to the surveyor", async () => {
    const answers = rawRead({
      details: details({ fields: [field("landName", "Kosgahawatta"), field("village", "Sampl?town", "Sampl?town", "unclear")] }),
      list: { lines: [line("Kosgahawatta", "title"), line("Sampl?town", "title", { clear: "unclear" })], own: noOwn(), cut: "no" },
    });
    const { raw } = await readOf([jpeg("photo of the plan.jpg")], answers);
    const plan = beside(raw);
    const village = plan.items.find((i) => i.key === "sheet.village")!;
    expect(village.category).toBe("unclear");
    expect(village.ticked).toBe(false);
    expect(put(raw, startChoice(plan)).document.sheet.village).toBe("");
  });

  it("4. never puts handwriting on as if it were printed", async () => {
    const { raw } = await readOf([jpeg()], wholeRead());
    const plan = beside(raw);
    const note = plan.items.find((i) => i.group === "notes" && i.old === "The wall on the north is ruined.")!;
    expect(note.ticked).toBe(false);
    expect(startChoice(plan).taken.has(note.key)).toBe(false);
    expect(JSON.stringify(note.trust)).toContain("written by hand");
    // Ticked by the surveyor, it goes on word for word and waits for their check.
    const r = put(raw, { ...startChoice(plan), taken: new Map([...startChoice(plan).taken, [note.key, note.now]]) });
    expect(r.document.notes).toContain("The wall on the north is ruined.");
  });

  it("5. brings over missing titles, dates, descriptions and short forms exactly as printed", async () => {
    const { raw } = await readOf([jpeg()], wholeRead());
    const after = put(raw, startChoice(beside(raw))).document;
    expect(after.sheet).toMatchObject({ landName: "Kosgahawatta", alias: "Delgahawatta", village: "Sampletown", district: "Gampaha" });
    // The old plan's own date stays the old plan's, and no date of today's is put anywhere.
    expect(after.sheet.previousPlan.date).toBe("1998-03-15");
    expect(after.sheet.planDate).toBe(open().sheet.planDate);
    expect(after.sheet.surveyDate).toBe(open().sheet.surveyDate);
    // A code nobody knows is carried as it is, never expanded or put right.
    expect(after.codes.find((c) => c.code === "QZ")?.meaning).toBe("Queer Zigzag");
    // Everything put on waits for the surveyor, and says where it was read.
    for (const key of ["sheet.landName", "sheet.village"]) {
      expect(after.provenance[key]).toMatchObject({ source: "ai_photo", reviewed: false });
      expect(after.detailsRead!.trace![key]).toMatchObject({ file: 1, page: 1 });
    }
  });

  it("6. says which of the old plan's point numbers this survey has, and which it hasn't", async () => {
    const answers = wholeRead();
    answers.copies = answers.copies!.map((c) => ({ ...c!, coordinates: [{ point: "77", northing: "1234.00", easting: "1234.00", clear: "clear" as const }] }));
    const { raw } = await readOf([jpeg()], answers);
    const [said] = partAnswers(beside(raw), ["points"]);
    expect(said).toContain("5 of 6 on the old plan are on yours too.");
    expect(said).toContain("77");
    const after = put(raw, startChoice(beside(raw))).document;
    expect(rows("measures", after)).toContainEqual(expect.objectContaining({ what: "Point 77" }));
    expect(points()).toEqual([...ALL_POINTS]);
  });

  it("7. says where the two plans' measurements differ, and never writes the old ones over the survey", async () => {
    Object.assign(s, { points: [...SAMPLE_POINTS], doc: sampleDocument() });
    const { raw } = await readOf([jpeg()], sampleRawRead(NOW));
    const plan = beside(raw);
    const side = item(plan, "Lot B, side 5 to 6");
    expect(side).toMatchObject({ category: "differs", take: null });
    expect(side.old).toContain("27.10");
    // Nothing can put it on: not a tick, not a choice.
    const all = put(raw, { ...startChoice(plan), taken: new Map(plan.items.map((i) => [i.key, i.now])) });
    expect(all.document.lots).toEqual(sampleDocument().lots);
    expect(points()).toEqual([...SAMPLE_POINTS]);
    expect(view(all.document).findings.some((f) => f.code === "OLD_PLAN_FIGURES_DIFFER")).toBe(true);
    expect(rows("measures", all.document)).toContainEqual(expect.objectContaining({ what: "Side 5 to 6 of lot B" }));
  });

  it("8. asks which plan's words to use where the boundaries differ", async () => {
    Object.assign(s, { points: [...SAMPLE_POINTS], doc: sampleDocument() });
    const { raw } = await readOf([jpeg()], sampleRawRead(NOW));
    const plan = beside(raw);
    const mine = sampleDocument().sheet.boundaries.east;
    expect(item(plan, "East by")).toMatchObject({ category: "differs", take: "replace", ticked: false, now: mine, old: "Land claimed by B. Sample" });
    // Not chosen, the plan keeps its own and says it is still open.
    const left = put(raw, startChoice(plan));
    expect(left.document.sheet.boundaries.east).toBe(mine);
    expect(left.undecided).toBeGreaterThan(0);
    expect(reportNow(left.document).verdict).toContain("still open");
    // Chosen, it is the old plan's.
    expect(put(raw, chosen(startChoice(plan), plan, "East by")).document.sheet.boundaries.east).toBe("Land claimed by B. Sample");
  });

  it("9. puts on what was confirmed, on the plan as it is by then", async () => {
    const { raw } = await readOf([jpeg()], wholeRead());
    const choice = startChoice(beside(raw));
    // While the list was open the surveyor typed the village themselves.
    const typed = structuredClone(open());
    typed.sheet.village = "Typed by the surveyor";
    const r = put(raw, choice, typed);
    expect(r.document.sheet.village).toBe("Typed by the surveyor");
    expect(r.document.sheet.landName).toBe("Kosgahawatta");
    expect(cantKeep(r.document)).toBeNull();
    // What they compared with the paper is marked as checked; the rest still waits.
    const sure = put(raw, { ...choice, confirmed: new Set(["sheet.landName"]) }).document;
    expect(sure.provenance["sheet.landName"]).toMatchObject({ reviewed: true });
    expect(sure.provenance["sheet.district"]).toMatchObject({ reviewed: false });
  });

  it("10. leaves what was brought over as the plan's own items, to change by hand, and the report follows the change", async () => {
    const { raw } = await readOf([jpeg()], wholeRead());
    await save(put(raw, startChoice(beside(raw))).document);
    const label = open().adjoining.find((a) => a.text === "Land claimed by A. Sampler")!;
    expect(label).toBeDefined();
    const edited = structuredClone(open());
    edited.adjoining = edited.adjoining.map((a) => (a.id === label.id ? { ...a, text: "Land claimed by A. Sampler and others" } : a));
    edited.sheet.landName = "Another name altogether";
    delete edited.provenance["sheet.landName"];
    await save(edited);
    // The sheet writes a land's name in capitals.
    expect(sheetWords()).toContain("ANOTHER NAME ALTOGETHER");
    expect(open().adjoining.find((a) => a.id === label.id)!.text).toBe("Land claimed by A. Sampler and others");
    expect(JSON.stringify(reportNow().sections)).toContain("Another name altogether");
    // Asked again, the old plan is compared with the plan as it is now.
    const again = beside(raw);
    expect(again.items.find((i) => i.key === "sheet.landName")).toMatchObject({ category: "differs", now: "Another name altogether", ticked: false });
  });

  it("11. takes an import back whole, keeping what was changed since, and says so in the history", async () => {
    const { raw } = await readOf([jpeg()], wholeRead());
    const before = open();
    const after = put(raw, startChoice(beside(raw))).document;
    const patch = importPatch(before, after, raw.sources);
    await save(after);
    const since = structuredClone(open());
    since.sheet.remarks = "Typed after the import";
    const back = takeBackImport(since, patch).document;
    expect(back.sheet).toEqual({ ...before.sheet, remarks: "Typed after the import" });
    expect(back.adjoining).toEqual(before.adjoining);
    expect(back.codes).toEqual(before.codes);
    await save(back);
    expect(s.saves).toHaveLength(2);
    expect(open().sheet.landName).toBe("");
    // Both versions are there to go back to, and the first still has what was brought over.
    expect((s.saves[0]!.document as SurveyDocument).sheet.landName).toBe("Kosgahawatta");
  });

  it("12. draws the plan again with it all, prints it, and reports on it", async () => {
    const { raw } = await readOf([jpeg()], wholeRead());
    await save(put(raw, startChoice(beside(raw))).document);
    const words = sheetWords();
    for (const w of ["Kosgahawatta", "Delgahawatta", "Sampletown", "Temple Road"]) expect(words.toLowerCase()).toContain(w.toLowerCase());
    const printed = (await renderPdf(view().sheet.pages, { title: "Plan", subject: "Synthetic test", createdAt: NOW }, { compress: false })).toString("latin1");
    expect(printed.startsWith("%PDF-")).toBe(true);
    const data = projectNow() as unknown as Parameters<typeof reportInputFor>[0];
    const pages = reportPages(reportInputFor(data, { crsConfirmation: "confirmed", approval: null, approvalStatus: { current: null, lapsed: null } as never }, view(), NOW));
    const report = pages.flatMap((p) => p.items.flatMap((i) => (i.kind === "text" ? [i.text] : []))).join(" ");
    expect(report).toContain("The old plan beside this one");
    expect(report).toContain("Waiting for you to confirm");
    expect(report).not.toMatch(/fully verified|guaranteed/i);
  });
});

describe("when it doesn't go as it should", () => {
  it("says a document with nothing to read on it has nothing, and puts nothing on", async () => {
    const { raw } = await readOf([jpeg()], rawRead({ copies: null }));
    const plan = beside(raw);
    expect(plan.items.filter((i) => i.ticked)).toEqual([]);
    expect(put(raw, startChoice(plan)).put).toEqual([]);
  });

  it("goes on with what came back when a part of the read fails, and says which", async () => {
    s.fails = new Set<Parts>(["writing", "figures"]);
    const { raw, said } = await readOf([jpeg()], wholeRead());
    expect(said).toContainEqual({ type: "part", part: "writing", came: false });
    expect(said).toContainEqual({ type: "part", part: "figures", came: false });
    expect(raw.list).toBeNull();
    const after = put(raw, startChoice(beside(raw))).document;
    expect(after.sheet.landName).toBe("Kosgahawatta");
    // Never a settled plan: the writing nobody listed and the figures nobody read are said.
    const report = reportNow(after);
    expect(report.gap).not.toBeNull();
    expect(report.open).toBeGreaterThan(0);
  });

  it("says a read that failed did, changes nothing and keeps no scan", async () => {
    s.fails = new Set<Parts>(["details"]);
    const said = await events(await upload([jpeg()]));
    expect(said.at(-1)).toMatchObject({ type: "failed", message: expect.any(String) });
    expect(s.saves).toEqual([]);
    expect(s.kept).toEqual([]);
    expect(open()).toEqual(landPlan());
  });

  it("reads on where the scan can't be kept, and says it wasn't", async () => {
    s.keepWorks = false;
    const { said } = await readOf([jpeg()], wholeRead());
    expect(said.at(-1)).toMatchObject({ type: "done", scansKept: false });
    const quiet = await events(await upload([jpeg()], { keep: null }));
    expect(quiet.at(-1)).not.toHaveProperty("scansKept");
  });

  it("puts nothing on twice when the same scan is uploaded again", async () => {
    const { raw } = await readOf([jpeg()], wholeRead());
    await save(put(raw, startChoice(beside(raw))).document);
    const first = open();
    const { raw: second } = await readOf([jpeg()], wholeRead());
    const plan = beside(second);
    expect(plan.again).toHaveLength(1);
    expect(startChoice(plan).taken.size).toBe(0);
    const r = put(second, choiceFor(plan, null, ASK) ?? startChoice(plan));
    expect(r.put).toEqual([]);
    expect(r.document.adjoining).toEqual(first.adjoining);
    expect(r.document.codes).toEqual(first.codes);
    expect(r.document.detailsRead!.sources).toHaveLength(1);
    expect(r.document.detailsRead!.inventory).toHaveLength(first.detailsRead!.inventory!.length);
  });

  it("stops asking the model when the surveyor stops the read", async () => {
    s.hang = true;
    const ac = new AbortController();
    const res = await upload([jpeg()], {}, { signal: ac.signal });
    await vi.waitFor(() => expect(s.asked.length).toBeGreaterThan(0));
    expect(s.signal?.aborted).toBe(false);
    ac.abort();
    await vi.waitFor(() => expect(s.signal?.aborted).toBe(true));
    await res.text().catch(() => "");
    expect(s.saves).toEqual([]);
  });
});

describe("who and what the route refuses", () => {
  const said = async (r: Promise<Response>) => {
    const res = await r;
    expect(res.headers.get("cache-control")).toBe("no-store");
    return [res.status, ((await res.json()) as { message: string }).message] as const;
  };

  it("refuses before the model is asked", async () => {
    const live = s.ctx as Record<string, unknown>;
    expect((await said(upload([jpeg()], {}, { headers: {} })))[0]).toBe(403);
    expect((await said(upload([jpeg()], {}, { headers: { origin: "https://elsewhere.test" } })))[0]).toBe(403);
    expect((await said(upload([jpeg()], {}, { project: "22222222-2222-4222-8222-222222222222" })))[0]).toBe(404);
    expect((await said(upload([jpeg()], {}, { project: "not-a-project" })))[0]).toBe(404);
    for (const consent of [null, "", "no", "YES"]) expect(await said(upload([jpeg()], { consent }))).toEqual([400, expect.stringContaining("only when you agree")]);
    expect((await said(upload([jpeg()], { document: "{}" })))[0]).toBe(400);
    expect((await said(upload([jpeg()], { document: "{" })))[0]).toBe(400);
    expect((await said(upload([])))[0]).toBe(400);
    expect((await said(upload([new File(["hello"], "notes.jpg", { type: "image/jpeg" })])))[1]).toContain("JPEG, PNG or WebP");
    expect((await said(upload(Array.from({ length: 7 }, (_, i) => jpeg(`${i}.jpg`, i)))))[0]).toBe(400);
    expect((await said(upload([new File([new Uint8Array(8_000_000)], "big.jpg")])))[0]).toBe(413);
    // A plan that names points this project hasn't.
    expect((await said(upload([jpeg()], { document: JSON.stringify(sampleDocument()) })))[1]).toContain("aren't this project's");
    s.ctx = null;
    expect((await said(upload([jpeg()])))[0]).toBe(401);
    s.ctx = { ...live, mode: "demo" };
    expect((await said(upload([jpeg()])))[0]).toBe(403);
    s.ctx = { ...live, role: "viewer" };
    expect((await said(upload([jpeg()])))[0]).toBe(403);
    s.ctx = { ...live, writes: { enabled: false, reason: "Changes are paused." } };
    expect(await said(upload([jpeg()]))).toEqual([403, "Changes are paused."]);
    expect(s.asked).toEqual([]);
    expect(s.kept).toEqual([]);
  });

  it("counts a read against the minute's and the day's share, and asks no model past either", async () => {
    s.own = false;
    s.refuse = "survey-read-day:";
    expect((await said(upload([jpeg()])))[0]).toBe(429);
    s.refuse = "survey-read:";
    expect((await said(upload([jpeg()])))[0]).toBe(429);
    expect(s.asked).toEqual([]);
    s.refuse = "";
    await readOf([jpeg()], wholeRead());
    expect(s.limits).toContain("survey-read-day:user-1");
    // A workspace's own key has no day's share.
    s.own = true;
    s.limits = [];
    await readOf([jpeg()], wholeRead());
    expect(s.limits).toEqual(["survey-read:user-1"]);
  });
});
