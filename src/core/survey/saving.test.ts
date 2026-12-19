import { describe, expect, it } from "vitest";
import { SAVE_WORDS, savedFrom } from "./saving";

describe("what a save's answer means", () => {
  it("takes a saved version, and nothing that only looks like one", () => {
    expect(savedFrom(200, { status: "done", message: "Saved as version 8.", version: 8 })).toEqual({ status: "done", message: "Saved as version 8.", version: 8 });
    // A page of HTML, an empty answer or a half answer with a 200 is never "saved".
    for (const body of [null, {}, "ok", { status: "done" }, { status: "done", message: "" }]) expect(savedFrom(200, body).status).toBe("error");
    // Nor is a "done" that came with an error.
    expect(savedFrom(500, { status: "done", message: "Saved as version 8.", version: 8 }).status).toBe("error");
    expect(savedFrom(200, { status: "done", message: "Saved.", version: "8" })).toEqual({ status: "done", message: "Saved." });
  });

  it("passes on Farbaek's own reason", () => {
    expect(savedFrom(409, { status: "error", message: "Someone saved a newer version." })).toEqual({ status: "error", message: "Someone saved a newer version." });
  });

  it("says when the server is being updated, when they are signed out and when the plan is too large, and that the changes are still here", () => {
    for (const s of [502, 503, 504, 404]) expect(savedFrom(s, null)).toEqual({ status: "error", message: SAVE_WORDS.restarting, unsent: true });
    // A fault that lasts is never called an update.
    for (const s of [500, 520, 200, 403]) expect(savedFrom(s, null)).toEqual({ status: "error", message: SAVE_WORDS.failed, unsent: true });
    expect(savedFrom(401, null).message).toBe(SAVE_WORDS.signedOut);
    expect(savedFrom(413, null).message).toBe(SAVE_WORDS.tooLarge);
    for (const w of [SAVE_WORDS.unreachable, SAVE_WORDS.restarting, SAVE_WORDS.failed, SAVE_WORDS.signedOut]) expect(w).toContain("Your changes are still here");
  });
});
