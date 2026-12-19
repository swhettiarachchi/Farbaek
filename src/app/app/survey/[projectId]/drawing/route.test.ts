/**
 * The address a plan is saved to (stage 369, ADR 0378): what it refuses before the save's own checks, and that everything else is left to
 * them. The save itself (its role, document, points and version checks) is tested with the action it calls.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ loadAppContext: vi.fn(), save: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/workspace/context", () => ({ loadAppContext: mocks.loadAppContext }));
vi.mock("../../actions", () => ({ saveSurveyDrawingAction: mocks.save }));

import { SAVE_MAX_CHARS, SAVE_WORDS } from "@/core/survey/saving";
import { POST } from "./route";

const SITE = "https://farbaek.test";
const PROJECT = "00000000-0000-4000-8000-0000000000aa";
const post = (body: unknown, { origin = SITE, id = PROJECT, type = "application/json" }: { origin?: string | null; id?: string; type?: string } = {}) =>
  POST(new Request(`${SITE}/app/survey/${id}/drawing`, { method: "POST", headers: { "content-type": type, ...(origin ? { origin } : {}) }, body: typeof body === "string" ? body : JSON.stringify(body) }), { params: Promise.resolve({ projectId: id }) });
const plan = { baseVersion: 7, document: { schema: 2 }, note: "Lots, roads and features" };

beforeEach(() => {
  mocks.loadAppContext.mockReset().mockResolvedValue({ mode: "live", user: { id: "u1" }, current: { id: "o1" } });
  mocks.save.mockReset().mockResolvedValue({ status: "done", message: "Saved as version 8.", version: 8 });
});

describe("POST /app/survey/<project>/drawing", () => {
  it("saves through the same checks as every other save, and gives the new version", async () => {
    const r = await post(plan);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ status: "done", message: "Saved as version 8.", version: 8 });
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith({ projectId: PROJECT, baseVersion: 7, document: { schema: 2 }, note: "Lots, roads and features" });
  });

  it("passes on why a save was refused, in its own words", async () => {
    mocks.save.mockResolvedValue({ status: "error", message: "Someone saved a newer version of this plan." });
    const r = await post(plan);
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ status: "error", message: "Someone saved a newer version of this plan." });
  });

  it("takes a save only from Farbaek's own pages", async () => {
    for (const origin of [null, "https://evil.example", "null"]) expect((await post(plan, { origin })).status).toBe(403);
    // A form can be posted across sites without asking, but never as JSON.
    expect((await post("baseVersion=7", { type: "application/x-www-form-urlencoded" })).status).toBe(400);
    expect((await post(JSON.stringify(plan), { type: "text/plain" })).status).toBe(400);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("tells a signed-out person so, instead of sending the save to the sign-in page", async () => {
    mocks.loadAppContext.mockResolvedValue(null);
    const r = await post(plan);
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ status: "error", message: SAVE_WORDS.signedOut });
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("refuses what isn't a plan, and what is too large, before anything is read of the project", async () => {
    for (const body of ["", "{", "[]", "null", { document: {} }, { baseVersion: "7", document: {} }, { baseVersion: 1.5, document: {} }, { baseVersion: -1, document: {} }, { ...plan, note: "x".repeat(2_001) }]) expect((await post(body)).status, JSON.stringify(body)).toBe(400);
    expect((await post(`"${"x".repeat(SAVE_MAX_CHARS)}"`)).status).toBe(413);
    expect((await post(plan, { id: "sample" })).status).toBe(404);
    expect((await post(plan, { id: "../other" })).status).toBe(404);
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
