import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claudeCheck } from "@/server/office/health";
import { claudeFault, claudeStatus, failureCode, noteClaudeAnswered, offReason, resetClaudeStatus } from "./claude-status";

const error = (status: number, type: string, message: string) => Anthropic.APIError.generate(status, { type: "error", error: { type, message } }, message, new Headers({ "request-id": "req_1" }));
/** Word for word what Claude answered to the assistant's old form on 2026-12-19. */
const TOO_LARGE = error(400, "invalid_request_error", "The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas or reduce the number of strict tools.");
const now = new Date("2026-12-19T12:00:00Z");

describe("why a call to Claude failed", () => {
  let logged: string[];
  beforeEach(() => {
    resetClaudeStatus();
    logged = [];
    for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logged.push(a.map(String).join(" ")));
  });
  afterEach(() => vi.restoreAllMocks());

  it("tells a request Claude won't take from one that only went wrong", () => {
    expect(offReason(TOO_LARGE)).toBe("format");
    expect(offReason(error(400, "invalid_request_error", "Schema is too complex for compilation."))).toBe("format");
    expect(offReason(error(400, "invalid_request_error", "Your credit balance is too low to access the Claude API."))).toBe("credit");
    expect(offReason(error(402, "billing_error", "Payment required"))).toBe("credit");
    expect(offReason(error(401, "authentication_error", "invalid x-api-key"))).toBe("key");
    expect(offReason(error(404, "not_found_error", "model: claude-x"))).toBe("model");
    expect(offReason(error(400, "invalid_request_error", "messages: text content blocks must be non-empty"))).toBeNull();
    expect(offReason(error(529, "overloaded_error", "Overloaded"))).toBeNull();
    expect(offReason(new TypeError("fetch failed"))).toBeNull();
  });

  it("never answers a refused form as an answer that didn't finish, on any key", () => {
    expect(claudeFault("survey_assist", "claude-haiku-5-5", TOO_LARGE, true)).toBe("PROVIDER_OFF");
    // The form is Farbaek's, so a workspace's own key is never blamed for it.
    expect(claudeFault("survey_assist", "claude-haiku-5-5", TOO_LARGE, false)).toBe("PROVIDER_OFF");
    expect(failureCode("PROVIDER_OFF")).toBe("AI_UNAVAILABLE");
    expect(claudeFault("survey_assist", "claude-haiku-5-5", error(401, "authentication_error", "invalid x-api-key"), false)).toBe("OWN_KEY_OFF");
    expect(claudeFault("survey_assist", "claude-haiku-5-5", error(529, "overloaded_error", "Overloaded"), true)).toBe("PROVIDER_BUSY");
    expect(failureCode("INCOMPLETE")).toBe("AI_INCOMPLETE");
  });

  it("writes down what Claude said, so the cause can be found", () => {
    claudeFault("survey_assist", "claude-haiku-5-5", TOO_LARGE, true);
    expect(logged.join("\n")).toMatch(/survey_assist/);
    expect(logged.join("\n")).toMatch(/compiled grammar is too large/);
    expect(logged.join("\n")).toMatch(/req_1/);
  });

  it("says nothing about a request the person stopped", () => {
    claudeFault("survey_assist", "claude-haiku-5-5", new Anthropic.APIUserAbortError(), true);
    expect(logged).toEqual([]);
    expect(claudeStatus()).toEqual({ last: null, refusedForms: [] });
  });

  it("shows Farbaek's team a refused form even while every other call answers", () => {
    expect(claudeCheck(claudeStatus(), now).state).toBe("unknown");
    claudeFault("survey_assist", "claude-haiku-5-5", TOO_LARGE, true);
    noteClaudeAnswered("sketch_read", now.getTime());
    const check = claudeCheck(claudeStatus(), now);
    expect(check).toMatchObject({ state: "attention", value: "1 kind of request refused" });
    expect(check.detail).toContain("the drafting assistant");
    // It is over once that same call is answered.
    noteClaudeAnswered("survey_assist", now.getTime());
    expect(claudeCheck(claudeStatus(), now)).toMatchObject({ state: "ok", value: "Answering" });
  });

  it("shows a key or credit turned away on Farbaek's account, never on a workspace's own", () => {
    claudeFault("sketch_read", "claude-opus-5-5", error(401, "authentication_error", "invalid x-api-key"), false);
    expect(claudeStatus().last).toBeNull();
    claudeFault("sketch_read", "claude-opus-5-5", error(402, "billing_error", "Payment required"), true);
    expect(claudeCheck(claudeStatus(), now)).toMatchObject({ state: "attention", value: "Turned away" });
    expect(claudeCheck(claudeStatus(), now).detail).toMatch(/credit/);
  });
});
