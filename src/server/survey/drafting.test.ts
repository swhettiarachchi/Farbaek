/**
 * Survey Studio's metered drafting (ADR 0202) with a labelled fake model:
 * nothing here calls a real one. All points and briefs are SYNTHETIC.
 */
import { describe, expect, it } from "vitest";
import type { DraftOutput } from "@/core/survey/ai-draft";
import { emptyDocument } from "@/core/survey/document";
import { SAMPLE_POINTS } from "@/core/survey/fixtures";
import { createHash } from "node:crypto";
import type { FiguresOutput } from "@/core/survey/oldplan/figures";
import type { InventoryOutput } from "@/core/survey/oldplan/lines";
import type { DraftRequest, FiguresRequest, SurveyDraftOutcome, SurveyDrafter, SurveyFiguresOutcome, SurveyInventoryOutcome, SurveyLetteringOutcome } from "@/server/ai/survey-drafter";
import type { AiUsageDeps, FreeUsageDeps } from "@/server/workspace/ai-usage";
import type { OrgRole } from "@/server/workspace/types";
import type { WriteDeps } from "@/server/workspace/use-cases";
import { draftSurveyPlan, findLettering, imageTypeOf, namedPoints, pdfPages, readSurveyPhotos, scanName, scanTypeOf, type SurveyDraftDeps } from "./drafting";

const usage = { model: "claude-sonnet-5-5", inputTokens: 1_200, outputTokens: 400, cacheWriteTokens: 0, cacheReadTokens: 0 };
const BRIEF = "Lot A is points 1 2 4 6, called Sample Watta.";
const OUTPUT: DraftOutput = {
  lots: [{ label: "A", sup: "", note: "", corners: ["1", "2", "4", "6"], evidence: "Lot A is points 1 2 4 6" }],
  roads: [],
  adjoining: [],
  fields: [
    { field: "landName", value: "Sample Watta", evidence: "called Sample Watta" },
    { field: "district", value: "Imaginary", evidence: "in Imaginary District" },
  ],
  notes: [],
  questions: ["Which district is the land in?"],
};

/** A labelled fake drafter: it never calls a model. */
function fakeDrafter(result: SurveyDraftOutcome, copies: (SurveyFiguresOutcome | "throws")[] = [], list: SurveyInventoryOutcome | "throws" = { ok: false, failure: "PROVIDER_ERROR", usage: null }, letters: SurveyLetteringOutcome | "throws" = "throws") {
  const d = {
    model: "claude-sonnet-5-5",
    maxOutputTokens: 12_000,
    requests: [] as unknown[],
    passes: [] as number[],
    listed: 0,
    async inventory(): Promise<SurveyInventoryOutcome> {
      d.listed += 1;
      if (list === "throws") throw new Error("fake failure");
      return list;
    },
    async figures(r: FiguresRequest): Promise<SurveyFiguresOutcome> {
      d.passes.push(r.pass);
      const copy = copies[r.pass - 1] ?? { ok: false, failure: "PROVIDER_ERROR", usage: null };
      if (copy === "throws") throw new Error("fake failure");
      return copy;
    },
    async lettering(r: unknown): Promise<SurveyLetteringOutcome> {
      d.requests.push(r);
      if (letters === "throws") throw new Error("fake failure");
      return letters;
    },
    async draft(r: DraftRequest) {
      d.requests.push(r);
      return result;
    },
    async read(r: unknown) {
      d.requests.push(r);
      return result;
    },
  };
  return d satisfies SurveyDrafter & { requests: unknown[]; passes: number[]; listed: number };
}

function fakeDeps(role: OrgRole = "member") {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the spy records inputs of several shapes
  const calls: { name: string; input: any }[] = [];
  const deps: WriteDeps & AiUsageDeps & FreeUsageDeps & SurveyDraftDeps = {
    role: async () => role,
    // Free while it's tested (ADR 0212): the plan is never read, so an unreadable one can't stop it.
    billing: async () => (calls.push({ name: "billing", input: null }), null),
    countActiveProjects: async () => 0,
    loadTask: async () => null,
    createProject: async () => ({ ok: true, value: "p1" }),
    createTask: async () => ({ ok: true, value: "t1" }),
    applyTransition: async () => ({ ok: true, value: 1 }),
    saveContract: async () => ({ ok: true, value: 1 }),
    approveContract: async () => ({ ok: true, value: null }),
    listUsageGrants: async () => [],
    reserveUsage: async (input) => (calls.push({ name: "reserve from the allowance", input }), { ok: true, value: "entry-0" }),
    reserveFreeUsage: async (input) => (calls.push({ name: "reserve", input }), { ok: true, value: "entry-1" }),
    settleUsage: async (input) => (calls.push({ name: "settle", input }), { ok: true, value: null }),
    recordAiDraft: async (input) => (calls.push({ name: "record", input }), { ok: true, value: null }),
    newEventId: () => "key-1",
    now: () => new Date("2026-11-15T10:00:00Z"),
  };
  return { deps, calls };
}

const common = { orgId: "o1", userId: "u1", projectId: "p1", document: emptyDocument(), points: SAMPLE_POINTS };

describe("drafting from the surveyor's description", () => {
  it("sends only the points the brief names, meters it as free survey_draft use, and checks what comes back", async () => {
    const f = fakeDeps();
    const drafter = fakeDrafter({ ok: true, output: OUTPUT, usage });
    let chosen = "";
    const r = await draftSurveyPlan(f.deps, { family: "anthropic", create: (s) => ((chosen = s.model), drafter) }, { ...common, brief: BRIEF });
    // Routed as the trial, so every tester sees the real quality, whatever their plan.
    expect(chosen).toBe("claude-sonnet-5-5");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const sent = drafter.requests[0] as DraftRequest;
    expect(sent.points.map((p) => p.number)).toEqual(["1", "2", "4", "6"]);
    expect(sent.brief).toBe(BRIEF);
    expect(JSON.stringify(sent)).not.toMatch(/500000|600000/);
    expect(f.calls.map((c) => c.name)).toEqual(["reserve", "settle", "record"]);
    expect(f.calls[0]!.input).toEqual({ orgId: "o1", actor: "u1", key: "key-1", operation: "survey_draft", units: expect.any(Number) });
    expect(f.calls[2]!.input).toEqual({ orgId: "o1", actor: "u1", projectId: "p1", operation: "survey_draft", model: "claude-sonnet-5-5", accepted: 2, dropped: 1, questions: 1 });
    expect(r.value.document.lots.map((l) => l.label)).toEqual(["A"]);
    expect(r.value.document.sheet.landName).toBe("Sample Watta");
    // "Imaginary District" isn't in the brief.
    expect(r.value.document.sheet.district).toBe("");
    expect(r.value.dropped).toEqual([{ what: "District", why: "It isn't in your description's words." }]);
  });

  it("refunds a failed call, and saves nothing", async () => {
    const f = fakeDeps();
    const r = await draftSurveyPlan(f.deps, { family: "anthropic", create: () => fakeDrafter({ ok: false, failure: "PROVIDER_BUSY", usage: null }) }, { ...common, brief: BRIEF });
    expect(r).toMatchObject({ ok: false, code: "AI_BUSY" });
    expect(f.calls.map((c) => c.name)).toEqual(["reserve", "settle"]);
    expect(f.calls[1]!.input).toMatchObject({ status: "refunded" });
  });

  it("asks for a description and points before spending anything, and refuses viewers", async () => {
    const f = fakeDeps();
    const create = () => fakeDrafter({ ok: true, output: OUTPUT, usage });
    expect(await draftSurveyPlan(f.deps, { family: "anthropic", create }, { ...common, brief: "lot A" })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    expect(await draftSurveyPlan(f.deps, { family: "anthropic", create }, { ...common, brief: "x".repeat(4_001) })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    expect(await draftSurveyPlan(f.deps, { family: "anthropic", create }, { ...common, points: [], brief: BRIEF })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    const viewer = fakeDeps("viewer");
    expect(await draftSurveyPlan(viewer.deps, { family: "anthropic", create }, { ...common, brief: BRIEF })).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(f.calls).toEqual([]);
    expect(viewer.calls).toEqual([]);
  });

  it("refunds a draft that wouldn't save or that Farbaek's own checks fail on", async () => {
    const f = fakeDeps();
    const broken = { ...OUTPUT, lots: null as unknown as DraftOutput["lots"] };
    const r = await draftSurveyPlan(f.deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: broken, usage }) }, { ...common, brief: BRIEF });
    expect(r).toMatchObject({ ok: false, code: "AI_INCOMPLETE" });
    expect(f.calls.map((c) => c.name)).toEqual(["reserve", "settle"]);
    expect(f.calls[1]!.input).toMatchObject({ status: "refunded" });
  });

  it("matches point numbers as whole words, as written", () => {
    expect(namedPoints("points 12 and 3", SAMPLE_POINTS).map((p) => p.number)).toEqual(["3", "12"]);
    expect(namedPoints("points BM-1 and 1.5", SAMPLE_POINTS)).toEqual([]);
  });
});

describe("reading an old plan from photos", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  it("meters it as survey_read and fills only the title", async () => {
    const f = fakeDeps();
    const r = await readSurveyPhotos(f.deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: OUTPUT, usage }) }, { ...common, images: [{ mediaType: "image/jpeg", data: jpeg }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(f.calls[0]!.input).toMatchObject({ operation: "survey_read" });
    expect(r.value.document.lots).toEqual([]);
    expect(r.value.document.sheet.district).toBe("Imaginary");
    expect(r.value.document.provenance["sheet.district"]).toEqual({ source: "ai_photo", reviewed: false });
  });

  it("takes one to six photos of a sensible size (stage 350: an old plan is often photographed in parts)", async () => {
    const f = fakeDeps();
    const create = () => fakeDrafter({ ok: true, output: OUTPUT, usage });
    expect(await readSurveyPhotos(f.deps, { family: "anthropic", create }, { ...common, images: [] })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    const seven = Array.from({ length: 7 }, () => ({ mediaType: "image/jpeg" as const, data: jpeg }));
    expect(await readSurveyPhotos(f.deps, { family: "anthropic", create }, { ...common, images: seven })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    expect(f.calls).toEqual([]);
  });

  it("knows a photo by its bytes, not its name", () => {
    expect(imageTypeOf(jpeg)).toBe("image/jpeg");
    expect(imageTypeOf(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(imageTypeOf(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(imageTypeOf(Buffer.from("%PDF-1.7"))).toBeNull();
    expect(imageTypeOf(Buffer.from("<svg"))).toBeNull();
  });

  // Synthetic PDFs: a header, page objects, padding. Nothing here is a real document.
  const pdf = (pageObjects: number, bytes = 2_000) => {
    const head = `%PDF-1.7\n${Array.from({ length: pageObjects }, (_, i) => `${i + 3} 0 obj << /Type /Page /Parent 2 0 R >> endobj\n`).join("")}2 0 obj << /Type /Pages /Count ${pageObjects} >> endobj\n`;
    return Buffer.concat([Buffer.from(head, "latin1"), Buffer.alloc(Math.max(0, bytes - head.length), 32)]);
  };

  it("reads a scanned PDF as it is, within its own size and pages, and reserves its pages (stage 296)", async () => {
    expect(scanTypeOf(pdf(1))).toBe("application/pdf");
    expect(scanTypeOf(jpeg)).toBe("image/jpeg");
    expect(scanTypeOf(Buffer.from("PDF-1.7"))).toBeNull();
    // Pages it names, else one for every 250 KB; the Pages tree itself isn't a page.
    expect(pdfPages(pdf(4))).toBe(4);
    expect(pdfPages(pdf(0, 1_000_000))).toBe(4);
    const create = () => fakeDrafter({ ok: true, output: OUTPUT, usage });
    // Larger than a photo may be, within a PDF's own size: read, and reserved for its pages.
    const f = fakeDeps();
    const r = await readSurveyPhotos(f.deps, { family: "anthropic", create }, { ...common, images: [{ mediaType: "application/pdf", data: pdf(3, 2_500_000) }] });
    expect(r.ok).toBe(true);
    const one = fakeDeps();
    await readSurveyPhotos(one.deps, { family: "anthropic", create }, { ...common, images: [{ mediaType: "image/jpeg", data: jpeg }] });
    const reserved = (calls: { name: string; input: { units?: number } | null }[]) => calls.find((c) => c.name === "reserve")?.input?.units ?? 0;
    expect(reserved(f.calls)).toBeGreaterThan(reserved(one.calls));
    // Too large, too long, or too large together: refused before anything is sent.
    const g = fakeDeps();
    expect(await readSurveyPhotos(g.deps, { family: "anthropic", create }, { ...common, images: [{ mediaType: "application/pdf", data: pdf(1, 3_100_000) }] })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    expect(await readSurveyPhotos(g.deps, { family: "anthropic", create }, { ...common, images: [{ mediaType: "application/pdf", data: pdf(11) }] })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    expect(await readSurveyPhotos(g.deps, { family: "anthropic", create }, { ...common, images: [{ mediaType: "application/pdf", data: pdf(1, 2_900_000) }, { mediaType: "application/pdf", data: pdf(1, 2_900_000) }] })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    // A photo is still held to a photo's size.
    expect(await readSurveyPhotos(g.deps, { family: "anthropic", create }, { ...common, images: [{ mediaType: "image/jpeg", data: Buffer.concat([jpeg, Buffer.alloc(1_900_000)]) }] })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    expect(g.calls).toEqual([]);
  });
});

// SYNTHETIC: a made-up lot of 30 by 20 m, and a reader's copies faked here.
describe("copying an old plan's figures beside its details (stage 360)", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1]);
  const sha = createHash("sha256").update(jpeg).digest("hex");
  type Leg = FiguresOutput["lots"][number]["legs"][number];
  const leg = (from: string, to: string, bearing: string, distance: string): Leg => ({ from, to, bearing, distance, clear: "clear" });
  const RECT = [leg("1", "2", "90° 00' 00\"", "30.00"), leg("2", "3", "180° 00' 00\"", "20.00"), leg("3", "4", "270° 00' 00\"", "30.00"), leg("4", "1", "0° 00' 00\"", "20.00")];
  const figures = (legs: Leg[] = RECT, more: Partial<FiguresOutput> = {}): FiguresOutput => ({ lots: [{ label: "X", sup: "", extent: "0 A. 0 R. 23.72 P.", from: "table", file: "1", page: "1", part: "bottom", legs }], coordinates: [], distanceUnit: "metres", north: "", scale: "1:500", questions: [], ...more });
  const copy = (output: FiguresOutput): SurveyFiguresOutcome => ({ ok: true, output, usage });
  const DETAILS: DraftOutput = { lots: [], roads: [], adjoining: [], notes: [], questions: [], fields: [{ field: "village", value: "Samplegama", evidence: "situated at Samplegama", file: "1", page: "1", part: "top", clear: "clear" }] };
  const images = [{ mediaType: "image/jpeg" as const, data: jpeg, name: "old plan.jpg" }];
  const reserved = (calls: { name: string; input: { units?: number } | null }[]) => calls.find((c) => c.name === "reserve")?.input?.units ?? 0;

  it("asks for the details and two copies of the figures at once, under one reservation, and keeps them as a record", async () => {
    const f = fakeDeps();
    const drafter = fakeDrafter({ ok: true, output: DETAILS, usage }, [copy(figures()), copy(figures())]);
    const r = await readSurveyPhotos(f.deps, { family: "anthropic", create: () => drafter }, { ...common, images, figures: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(drafter.requests).toHaveLength(1);
    expect(drafter.passes.sort()).toEqual([1, 2]);
    // One reservation and one settlement for all three, the settlement for what all three used.
    expect(f.calls.map((c) => c.name)).toEqual(["reserve", "settle", "record"]);
    const alone = fakeDeps();
    await readSurveyPhotos(alone.deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: DETAILS, usage }) }, { ...common, images });
    // Four answers are reserved for in place of two: the details and the list of the paper's writing are asked for either way.
    expect(reserved(f.calls)).toBeGreaterThan(1.8 * reserved(alone.calls));
    expect(JSON.stringify(f.calls[1]!.input)).not.toBe(JSON.stringify(alone.calls[1]!.input));
    expect(r.value.figures).toEqual({ reads: 2, lots: 1, sides: 4, coordinates: 0, replaces: false, dropped: [], questions: [] });
    const read = r.value.document.detailsRead!;
    expect(read.sources).toEqual([{ name: "old plan.jpg", sha256: sha, kind: "image/jpeg", pages: 1 }]);
    expect(read.trace!["sheet.village"]).toMatchObject({ file: 1, page: 1, part: "top", words: "situated at Samplegama" });
    expect(read.figures).toMatchObject({ reads: 2, unit: "metre", scale: "1:500", lots: [{ label: "X", file: 1, page: 1, part: "bottom", extent: "0 A. 0 R. 23.72 P." }] });
    expect(read.figures!.lots[0]!.legs.map((g) => g.distance)).toEqual(["30.00", "20.00", "30.00", "20.00"]);
    // Nothing is drawn or measured from the figures by reading them.
    expect(r.value.document.lots).toEqual([]);
  });

  it("keeps a figure the two copies give differently as both, and never picks one", async () => {
    const other = figures([RECT[0]!, leg("2", "3", "180° 00' 00\"", "26.00"), RECT[2]!, RECT[3]!]);
    const r = await readSurveyPhotos(fakeDeps().deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: DETAILS, usage }, [copy(figures()), copy(other)]) }, { ...common, images, figures: true });
    if (!r.ok) throw new Error("the read failed");
    expect(r.value.document.detailsRead!.figures!.lots[0]!.legs[1]).toMatchObject({ distance: "20.00", other: { distance: "26.00" } });
  });

  it("keeps the read when a copy fails or throws, and says how many copies stand behind the figures", async () => {
    const one = await readSurveyPhotos(fakeDeps().deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: DETAILS, usage }, ["throws", copy(figures())]) }, { ...common, images, figures: true });
    if (!one.ok) throw new Error("the read failed");
    expect(one.value.figures).toMatchObject({ reads: 1, lots: 1 });
    expect(one.value.document.detailsRead!.figures!.reads).toBe(1);
    const f = fakeDeps();
    const none = await readSurveyPhotos(f.deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: DETAILS, usage }, [{ ok: false, failure: "PROVIDER_BUSY", usage: null }, "throws"]) }, { ...common, images, figures: true });
    if (!none.ok) throw new Error("the read failed");
    expect(none.value.figures).toMatchObject({ reads: 0, lots: 0 });
    expect(none.value.figures!.missed).toMatch(/couldn't be copied this time/);
    expect(none.value.document.detailsRead?.figures).toBeUndefined();
    expect(none.value.document.sheet.village).toBe("Samplegama");
    expect(f.calls.map((c) => c.name)).toEqual(["reserve", "settle", "record"]);
  });

  it("fails and refunds when the details don't come back, whatever the copies did", async () => {
    const f = fakeDeps();
    const r = await readSurveyPhotos(f.deps, { family: "anthropic", create: () => fakeDrafter({ ok: false, failure: "REFUSED", usage }, [copy(figures()), copy(figures())]) }, { ...common, images, figures: true });
    expect(r).toMatchObject({ ok: false, code: "AI_REFUSED" });
    expect(f.calls.map((c) => c.name)).toEqual(["reserve", "settle"]);
    expect(f.calls[1]!.input).toMatchObject({ status: "refunded" });
  });

  it("leaves a plan alone when the page prints no figures, and keeps the figures an earlier read left", async () => {
    const empty = figures([], { lots: [] });
    const first = await readSurveyPhotos(fakeDeps().deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: DETAILS, usage }, [copy(figures()), copy(figures())]) }, { ...common, images, figures: true });
    if (!first.ok) throw new Error("the read failed");
    const deed = [{ mediaType: "image/jpeg" as const, data: Buffer.concat([jpeg, Buffer.from([7])]), name: "deed.jpg" }];
    const second = await readSurveyPhotos(fakeDeps().deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: { ...DETAILS, fields: [] }, usage }, [copy(empty), copy(empty)]) }, { ...common, document: first.value.document, images: deed, figures: true });
    if (!second.ok) throw new Error("the read failed");
    expect(second.value.figures).toMatchObject({ reads: 2, lots: 0, replaces: false });
    expect(second.value.document.detailsRead!.figures!.lots).toHaveLength(1);
    // A new read of figures says it takes the earlier ones' place, and points at its own scan.
    const again = await readSurveyPhotos(fakeDeps().deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: { ...DETAILS, fields: [] }, usage }, [copy(figures()), copy(figures())]) }, { ...common, document: first.value.document, images: deed, figures: true });
    if (!again.ok) throw new Error("the read failed");
    expect(again.value.figures).toMatchObject({ lots: 1, replaces: true });
    expect(again.value.document.detailsRead!.sources!.map((s) => s.name)).toEqual(["old plan.jpg", "deed.jpg"]);
    expect(again.value.document.detailsRead!.figures!.lots[0]!.file).toBe(2);
  });

  it("doesn't ask for the figures unless told to", async () => {
    const drafter = fakeDrafter({ ok: true, output: DETAILS, usage }, [copy(figures()), copy(figures())]);
    const r = await readSurveyPhotos(fakeDeps().deps, { family: "anthropic", create: () => drafter }, { ...common, images });
    if (!r.ok) throw new Error("the read failed");
    expect(drafter.passes).toEqual([]);
    expect(r.value.figures).toBeUndefined();
    // Where each detail was read is kept all the same.
    expect(r.value.document.detailsRead!.trace!["sheet.village"]).toMatchObject({ file: 1 });
  });

  // SYNTHETIC writing: the list of everything on the paper, asked for beside the details (stage 361).
  const NO_OWN = { planNumber: "", planDate: "", surveyedOn: "", by: "", byDesignation: "", lot: "", scale: "", citedNumber: "", citedDate: "", citedBy: "", citedByDesignation: "", citedLots: "" };
  const row = (words: string, kind: InventoryOutput["lines"][number]["kind"]): InventoryOutput["lines"][number] => ({ words, kind, hand: "printed", file: "1", page: "1", part: "top", clear: "clear" });
  const LIST: InventoryOutput = { lines: [row("PLAN No. S-12", "plan_number"), row("situated at Samplegama in Sample Pattu", "title"), row("B.F.Dn", "feature")], own: { ...NO_OWN, planNumber: "S-12", scale: "1:500" }, cut: "no" };

  it("lists every piece of writing on the paper beside the details, under the same reservation, and joins each line to what it filled", async () => {
    const f = fakeDeps();
    const drafter = fakeDrafter({ ok: true, output: DETAILS, usage }, [], { ok: true, output: LIST, usage });
    const r = await readSurveyPhotos(f.deps, { family: "anthropic", create: () => drafter }, { ...common, images });
    if (!r.ok) throw new Error("the read failed");
    expect(drafter.listed).toBe(1);
    expect(drafter.passes).toEqual([]);
    expect(f.calls.map((c) => c.name)).toEqual(["reserve", "settle", "record"]);
    expect(r.value.inventory).toEqual({ lines: 3, total: 3, cut: false });
    const read = r.value.document.detailsRead!;
    expect(read.inventory!.map((l) => l.words)).toEqual(["PLAN No. S-12", "situated at Samplegama in Sample Pattu", "B.F.Dn"]);
    // The title's line is joined to the village it filled; the code is kept exactly as written.
    expect(read.inventory![1]).toMatchObject({ id: "t2", kind: "title", file: 1, page: 1, part: "top", for: ["sheet.village"] });
    expect(read.own).toEqual({ planNumber: "S-12", scale: "1:500" });
    expect(read.sources).toEqual([{ name: "old plan.jpg", sha256: sha, kind: "image/jpeg", pages: 1 }]);
    // Both answers are paid for: the settlement isn't the one a read whose list failed makes.
    const without = fakeDeps();
    await readSurveyPhotos(without.deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: DETAILS, usage }) }, { ...common, images });
    expect(JSON.stringify(f.calls[1]!.input)).not.toBe(JSON.stringify(without.calls[1]!.input));
    // The list changes nothing the surveyor measures or types.
    expect(r.value.document.lots).toEqual([]);
    expect(r.value.document.sheet.planNumber).toBe("");
  });

  it("keeps the read when the list fails or throws, and says the list wasn't made", async () => {
    for (const list of ["throws", { ok: false, failure: "PROVIDER_BUSY", usage: null }] as const) {
      const f = fakeDeps();
      const r = await readSurveyPhotos(f.deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: DETAILS, usage }, [], list) }, { ...common, images });
      if (!r.ok) throw new Error("the read failed");
      expect(r.value.document.sheet.village).toBe("Samplegama");
      expect(r.value.inventory!.missed).toMatch(/wasn't made this time/);
      expect(r.value.document.detailsRead?.inventory).toBeUndefined();
      expect(f.calls.map((c) => c.name)).toEqual(["reserve", "settle", "record"]);
    }
  });

  it("refunds the whole reservation when the details fail, whatever the list did", async () => {
    const f = fakeDeps();
    const r = await readSurveyPhotos(f.deps, { family: "anthropic", create: () => fakeDrafter({ ok: false, failure: "REFUSED", usage: null }, [], { ok: true, output: LIST, usage }) }, { ...common, images });
    expect(r.ok).toBe(false);
    expect(f.calls.map((c) => c.name)).toEqual(["reserve", "settle"]);
  });

  it("adds a second read's writing to the list an earlier read left", async () => {
    const first = await readSurveyPhotos(fakeDeps().deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: DETAILS, usage }, [], { ok: true, output: LIST, usage }) }, { ...common, images });
    if (!first.ok) throw new Error("the read failed");
    const more: InventoryOutput = { lines: [row("B.F.Dn", "feature"), row("Proposed Drain", "feature")], own: NO_OWN, cut: "no" };
    const other = [{ mediaType: "image/jpeg" as const, data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 2]), name: "corner.jpg" }];
    const second = await readSurveyPhotos(fakeDeps().deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: { ...DETAILS, fields: [] }, usage }, [], { ok: true, output: more, usage }) }, { ...common, document: first.value.document, images: other });
    if (!second.ok) throw new Error("the read failed");
    expect(second.value.inventory).toEqual({ lines: 1, total: 4, cut: false });
    expect(second.value.document.detailsRead!.inventory!.at(-1)).toMatchObject({ id: "t4", words: "Proposed Drain", file: 2 });
    expect(second.value.document.detailsRead!.own).toEqual({ planNumber: "S-12", scale: "1:500" });
  });

  it("names a scan by its file name without anything unseen in it", () => {
    expect(scanName("  old   plan.jpg ", 0)).toBe("old plan.jpg");
    expect(scanName("plan\u202Egpj.exe", 0)).toBe("plangpj.exe");
    expect(scanName("\u200B", 2)).toBe("Scan 3");
    expect(scanName(undefined, 0)).toBe("Scan 1");
  });
});

// SYNTHETIC: the same made-up lot. What a read doesn't ask for, because it couldn't be kept.
describe("figures that are not read again (stage 360)", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1]);
  type Leg = FiguresOutput["lots"][number]["legs"][number];
  const leg = (from: string, to: string, bearing: string, distance: string): Leg => ({ from, to, bearing, distance, clear: "clear" });
  const RECT = [leg("1", "2", "90° 00' 00\"", "30.00"), leg("2", "3", "180° 00' 00\"", "20.00"), leg("3", "4", "270° 00' 00\"", "30.00"), leg("4", "1", "0° 00' 00\"", "20.00")];
  const figures = (legs: Leg[] = RECT): FiguresOutput => ({ lots: [{ label: "X", sup: "", extent: "", from: "table", file: "1", page: "1", part: "bottom", legs }], coordinates: [], distanceUnit: "metres", north: "", scale: "", questions: [] });
  const copy = (output: FiguresOutput): SurveyFiguresOutcome => ({ ok: true, output, usage });
  const DETAILS: DraftOutput = { lots: [], roads: [], adjoining: [], notes: [], questions: [], fields: [{ field: "village", value: "Samplegama", evidence: "situated at Samplegama", file: "1", page: "1", part: "top", clear: "clear" }] };
  const images = [{ mediaType: "image/jpeg" as const, data: jpeg, name: "old plan.jpg" }];
  const reserved = (calls: { name: string; input: { units?: number } | null }[]) => calls.find((c) => c.name === "reserve")?.input?.units ?? 0;

  it("leaves a drawn plan's figures as they were, and neither asks nor pays for copies", async () => {
    const first = await readSurveyPhotos(fakeDeps().deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: DETAILS, usage }, [copy(figures()), copy(figures())]) }, { ...common, images, figures: true });
    if (!first.ok) throw new Error("the read failed");
    const read = first.value.document.detailsRead!;
    const drawn = { ...first.value.document, detailsRead: { ...read, figures: { ...read.figures!, drawn: { at: "2026-12-17T09:00:00.000Z", lots: ["X"] } } } };
    const other = figures([RECT[0]!, leg("2", "3", "180° 00' 00\"", "26.00"), RECT[2]!, RECT[3]!]);
    const drafter = fakeDrafter({ ok: true, output: { ...DETAILS, fields: [] }, usage }, [copy(other), copy(other)]);
    const f = fakeDeps();
    const plain = fakeDeps();
    const again = await readSurveyPhotos(f.deps, { family: "anthropic", create: () => drafter }, { ...common, document: drawn, images, figures: true });
    await readSurveyPhotos(plain.deps, { family: "anthropic", create: () => fakeDrafter({ ok: true, output: { ...DETAILS, fields: [] }, usage }) }, { ...common, document: drawn, images });
    if (!again.ok) throw new Error("the read failed");
    expect(drafter.passes).toEqual([]);
    expect(reserved(f.calls)).toBe(reserved(plain.calls));
    expect(again.value.figures).toMatchObject({ reads: 0, lots: 0, missed: expect.stringMatching(/^This plan was drawn from the old plan's figures it already keeps/) });
    expect(again.value.document.detailsRead!.figures!.drawn).toEqual({ at: "2026-12-17T09:00:00.000Z", lots: ["X"] });
    expect(again.value.document.detailsRead!.figures!.lots[0]!.legs[1]!.distance).toBe("20.00");
  });

  it("doesn't ask for copies it couldn't keep once the plan's list of scans is full", async () => {
    const full = { ...common.document, detailsRead: { at: "2026-12-17T09:00:00.000Z", toPlace: [], legend: [], sources: Array.from({ length: 24 }, (_, i) => ({ name: `scan ${i + 1}.jpg`, sha256: i.toString(16).padStart(2, "0").repeat(32), kind: "image/jpeg" as const, pages: 1 })) } };
    const drafter = fakeDrafter({ ok: true, output: DETAILS, usage }, [copy(figures()), copy(figures())]);
    const r = await readSurveyPhotos(fakeDeps().deps, { family: "anthropic", create: () => drafter }, { ...common, document: full, images, figures: true });
    if (!r.ok) throw new Error("the read failed");
    expect(drafter.passes).toEqual([]);
    expect(r.value.figures).toMatchObject({ reads: 0, missed: expect.stringMatching(/^This plan has been read from 24 scans already/) });
    expect(r.value.document.detailsRead?.figures).toBeUndefined();
  });
});

describe("finding where an old plan's words stand, to measure their lettering", () => {
  const image = { mediaType: "image/jpeg" as const, data: Buffer.from([0xff, 0xd8, 0xff, 1]), name: "my old plan.jpg" };
  const line = { kind: "title" as const, words: "of an allotment of land", x: 100, y: 100, w: 300, h: 10, underlined: false };
  const output = { turn: "none" as const, frame: { x: 50, y: 40, w: 900, h: 920 }, lines: [line, { ...line, words: "-" }] };
  const who = { orgId: "o1", userId: "u1", projectId: "p1", image };
  const make = (letters: SurveyLetteringOutcome | "throws") => fakeDrafter({ ok: false, failure: "PROVIDER_ERROR", usage: null }, [], "throws", letters);

  it("sends the picture and nothing of the plan, counts it as a read, and records counts only", async () => {
    const f = fakeDeps();
    const drafter = make({ ok: true, output, usage });
    const r = await findLettering(f.deps, { family: "anthropic", create: () => drafter }, who);
    expect(r).toMatchObject({ ok: true, value: { turn: 0, lines: [{ role: "title", words: "of an allotment of land" }] } });
    expect(drafter.requests).toEqual([{ images: [image] }]);
    expect(f.calls.map((c) => c.name)).toEqual(["reserve", "settle", "record"]);
    expect(f.calls[0]!.input).toMatchObject({ operation: "survey_read" });
    expect(f.calls[2]!.input).toEqual({ orgId: "o1", actor: "u1", projectId: "p1", operation: "survey_read", model: "claude-sonnet-5-5", accepted: 1, dropped: 1, questions: 0 });
  });

  it("gives back a read that failed, or that found no words it could use", async () => {
    const failed: (SurveyLetteringOutcome | "throws")[] = ["throws", { ok: false, failure: "PROVIDER_BUSY", usage: null }, { ok: true, output: { ...output, lines: [{ ...line, w: 0 }] }, usage }];
    for (const letters of failed) {
      const f = fakeDeps();
      const r = await findLettering(f.deps, { family: "anthropic", create: () => make(letters) }, who);
      expect(r.ok).toBe(false);
      expect(f.calls.map((c) => c.name)).toEqual(["reserve", "settle"]);
      expect(f.calls[1]!.input).toMatchObject({ status: "refunded" });
    }
  });

  it("spends nothing for a viewer, a PDF or a picture that's too large", async () => {
    const create = () => make({ ok: true, output, usage });
    const viewer = fakeDeps("viewer");
    expect(await findLettering(viewer.deps, { family: "anthropic", create }, who)).toMatchObject({ ok: false, code: "FORBIDDEN" });
    const f = fakeDeps();
    expect(await findLettering(f.deps, { family: "anthropic", create }, { ...who, image: { ...image, mediaType: "application/pdf" } })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    expect(await findLettering(f.deps, { family: "anthropic", create }, { ...who, image: { ...image, data: Buffer.alloc(2_000_000) } })).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    expect([...viewer.calls, ...f.calls]).toEqual([]);
  });
});
