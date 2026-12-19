/**
 * Why a call to Claude failed, said once and kept where Farbaek's team can see it (stage 364).
 *
 * On 2026-12-19 the drafting assistant and the old plan reader were found to have been turned away on every request, in under a
 * second, because the form their answers had to fit was too large for Claude to compile (see answer-format.ts). The surveyor read "The
 * assistant didn't finish, try again", which was wrong twice: trying again could not help, and nothing anywhere said why. A request
 * Claude refuses to take is not an answer that came back incomplete, so it has its own name here.
 *
 * - `claudeFault` names the failure. `PROVIDER_OFF` means Claude won't take the request until Farbaek changes something: its key, its
 *   credit, the model, or the form. `OWN_KEY_OFF` is the same for a workspace's own key.
 * - The server log gets the HTTP status, the error's type, its request id and Anthropic's own sentence. Never the prompt or the plan;
 *   log() masks keys.
 * - What Claude last said is kept in this server's memory for Office Space's Health page. A workspace's own key is not Farbaek's
 *   account, so its key and credit are logged but never shown there as Farbaek's health. A form is Farbaek's on any key.
 */
import Anthropic from "@anthropic-ai/sdk";
import { log } from "@/server/observability/log";
import type { DraftFailure } from "./contract-drafter";

/** A failure as Survey Studio names it: the usual four, and Claude not accepting the account, Farbaek's or the workspace's own. */
export type ClaudeFailure = DraftFailure | "PROVIDER_OFF" | "OWN_KEY_OFF";

/** What Claude turned away: the account's key, its credit, a model it can't use, or the form the answer must fit. */
export type OffReason = "key" | "credit" | "model" | "format";

const typeOf = (error: InstanceType<typeof Anthropic.APIError>): string | null => {
  const body = error.error as { error?: { type?: unknown } } | undefined;
  return typeof body?.error?.type === "string" ? body.error.type : null;
};

/** Why Claude won't take the request however often it's sent, or null when the failure is about something else. */
export function offReason(error: unknown): OffReason | null {
  if (!(error instanceof Anthropic.APIError)) return null;
  const type = typeOf(error);
  if (error.status === 402 || type === "billing_error") return "credit";
  // An empty balance has long been answered as an ordinary bad request, told apart by its sentence only.
  if (error.status === 400 && /credit balance/i.test(error.message)) return "credit";
  if (error.status === 401 || error.status === 403 || type === "authentication_error" || type === "permission_error") return "key";
  if (error.status === 404 && type === "not_found_error") return "model";
  // "The compiled grammar is too large…", "Schema is too complex for compilation", "output_config.format: …".
  if (error.status === 400 && /compiled grammar|schema is too complex|output_config\.format/i.test(error.message)) return "format";
  return null;
}

interface LastAnswer {
  at: number;
  ok: boolean;
  off: OffReason | null;
  status: number | null;
}
const g = globalThis as unknown as { __farbaekClaude?: { last: LastAnswer | null; forms: Map<string, number> } };
const state = (g.__farbaekClaude ??= { last: null, forms: new Map() });

/** Claude answered `call` on Farbaek's own account: whatever turned the account away before is over, and so is a refusal of this form. */
export function noteClaudeAnswered(call: string, now = Date.now()): void {
  state.last = { at: now, ok: true, off: null, status: null };
  state.forms.delete(call);
}

/**
 * Claude turned a request away. Only what stays wrong is kept: a busy minute isn't. A refused form is kept by the call it belongs to,
 * since every other call still answers and would hide it.
 */
export function noteClaudeFailed(error: unknown, call: string, farbaeks = true, now = Date.now()): void {
  const off = offReason(error);
  if (off === "format") state.forms.set(call, now);
  else if (off && farbaeks) state.last = { at: now, ok: false, off, status: error instanceof Anthropic.APIError ? (error.status ?? null) : null };
}

export interface ClaudeStatus {
  last: LastAnswer | null;
  /** Calls whose form Claude refuses, the latest first. */
  refusedForms: { call: string; at: number }[];
}
export const claudeStatus = (): ClaudeStatus => ({ last: state.last, refusedForms: [...state.forms].map(([call, at]) => ({ call, at })).sort((a, b) => b.at - a.at) });
export function resetClaudeStatus(): void {
  state.last = null;
  state.forms.clear();
}

/**
 * Names the failure and writes it down. `farbaeks` is whether the call was on Farbaek's own account.
 * A request the person stopped is neither logged nor counted as Claude's fault.
 */
export function claudeFault(call: string, model: string, error: unknown, farbaeks: boolean): ClaudeFailure {
  if (error instanceof Anthropic.APIUserAbortError) return "PROVIDER_ERROR";
  const api = error instanceof Anthropic.APIError ? error : null;
  const off = offReason(error);
  log("error", "anthropic.call_failed", {
    call,
    model,
    ownKey: !farbaeks,
    status: api?.status ?? null,
    type: api ? (typeOf(api) ?? api.name) : error instanceof Error ? error.name : "unknown",
    ...(off ? { off } : {}),
    requestId: api?.requestID ?? null,
    message: api ? api.message.slice(0, 300) : null,
  });
  noteClaudeFailed(error, call, farbaeks);
  if (off) return farbaeks || off === "format" ? "PROVIDER_OFF" : "OWN_KEY_OFF";
  if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError || error instanceof Anthropic.APIConnectionError) return "PROVIDER_BUSY";
  return api ? "PROVIDER_ERROR" : "INCOMPLETE";
}

/** The code a use case answers with. A request Claude won't take is AI that isn't available, never an answer that came back incomplete. */
export function failureCode(failure: ClaudeFailure): "AI_BUSY" | "AI_REFUSED" | "AI_UNAVAILABLE" | "AI_INCOMPLETE" {
  switch (failure) {
    case "PROVIDER_BUSY":
      return "AI_BUSY";
    case "REFUSED":
      return "AI_REFUSED";
    case "PROVIDER_OFF":
    case "OWN_KEY_OFF":
      return "AI_UNAVAILABLE";
    default:
      return "AI_INCOMPLETE";
  }
}
