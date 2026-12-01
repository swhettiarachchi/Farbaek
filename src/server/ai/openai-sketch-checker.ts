/**
 * The independent check of the plan against the sketch, on OpenAI (stage 339, ADR 0342): a model from another company than the one that
 * read the sketch, as the second check of a change is (ADR 0121). Two families of model misread a hand sketch differently: on the owner's
 * second real job every Claude read took a sideways WF for MW. It answers the very questions Claude's check does, with the same
 * instructions, over OpenAI's Responses API with a strict JSON schema; the answer is validated again here, untrusted. Responses aren't
 * stored at OpenAI (store: false). Server-only: the key is read from OPENAI_API_KEY and never leaves the server.
 */
import type { ProviderUsage } from "./contract-drafter";
import { SketchCheckOutput, type CheckItem } from "@/core/survey/sketchintel/verify";
import { CHECK_CLITCH_KINDS, CHECK_CLITCH_SIDES, CHECK_MARKS } from "@/core/survey/sketchintel/check-record";
import type { CheckPlace } from "@/core/survey/sketchintel/places";
import { SKETCH_CHECK_MAX_OUTPUT_TOKENS, SKETCH_CHECK_PROMPT, sketchCheckMessage, type SketchChecker, type SketchCheckOutcome } from "./sketch-checker";
import type { SketchImage } from "./sketch-reader";
import type { CloseUp } from "@/server/survey/close-ups";
import { openAiKey } from "./openai-second-checker";
import { platformPause } from "@/server/platform/state";

/**
 * The key for a second check, or null when it may not run (review of stage 339): only on Farbaek's own AI, whose limits and metering
 * count it; never for a workspace on its own Anthropic key (which pays for nothing on Farbaek's OpenAI key), never while Farbaek's
 * owners have paused AI, and only where this server has OpenAI's key.
 */
export function secondCheckKey(ai: { own: boolean }): string | null {
  if (ai.own || platformPause("ai_runs")) return null;
  return openAiKey();
}

/** Said when the surveyor asked for the second check and it may not run here. */
export const SECOND_CHECK_OFF = "The second check by OpenAI's model runs only on Farbaek's own AI, while AI isn't paused, so it didn't run.";

/** OpenAI's model for questions about pictures, as Chat routes them (src/core/chat/ladder.ts). Priced in the rate card. */
export const OPENAI_SKETCH_CHECK_MODEL = "gpt-6.1-terra";

const RESPONSES_URL = "https://api.openai.com/v1/responses";
const TIMEOUT_MS = 240_000;

const str = { type: "string" } as const;
/** The check's answer for OpenAI's strict structured output: every property required, nothing extra. */
const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["items", "missing", "places", "writings"],
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["item", "verdict", "note", "written", "clitches"],
        properties: {
          item: { type: "integer" },
          verdict: { type: "string", enum: ["drawn", "not_drawn", "unsure"] },
          note: str,
          written: str,
          clitches: {
            type: "array",
            items: { type: "object", additionalProperties: false, required: ["kind", "side"], properties: { kind: { type: "string", enum: [...CHECK_CLITCH_KINDS] }, side: { type: "string", enum: [...CHECK_CLITCH_SIDES] } } },
          },
        },
      },
    },
    missing: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["image", "points", "label"], properties: { image: { type: "integer" }, points: { type: "array", items: str }, label: str } },
    },
    writings: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["closeUp", "written"], properties: { closeUp: str, written: str } },
    },
    places: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["place", "seen", "written", "note", "mark", "markWriting"],
        properties: {
          place: { type: "integer" },
          seen: { type: "string", enum: ["number", "other_number", "mark", "nothing", "unsure"] },
          written: str,
          note: str,
          mark: { type: "string", enum: [...CHECK_MARKS] },
          markWriting: str,
        },
      },
    },
  },
} as const;

interface ResponsesReply {
  status?: string;
  output?: { type?: string; content?: { type?: string; text?: string; refusal?: string }[] }[];
  usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } };
}

export function createOpenAiSketchChecker(options: { key: string; model?: string; fetcher?: typeof fetch }): SketchChecker {
  const model = options.model ?? OPENAI_SKETCH_CHECK_MODEL;
  const fetcher = options.fetcher ?? fetch;
  return {
    model,
    maxOutputTokens: SKETCH_CHECK_MAX_OUTPUT_TOKENS,
    async check(images: readonly SketchImage[], items: readonly CheckItem[], signal?: AbortSignal, places?: readonly CheckPlace[], closeUps: readonly CloseUp[] = []): Promise<SketchCheckOutcome> {
      let response: Response;
      try {
        response = await fetcher(RESPONSES_URL, {
          method: "POST",
          headers: { authorization: `Bearer ${options.key}`, "content-type": "application/json" },
          body: JSON.stringify({
            model,
            instructions: SKETCH_CHECK_PROMPT,
            input: [
              {
                role: "user",
                content: [
                  ...[...images, ...closeUps.map((c) => c.image)].map((img) => ({ type: "input_image", image_url: `data:${img.mediaType};base64,${img.data.toString("base64")}`, detail: "high" })),
                  { type: "input_text", text: sketchCheckMessage(images, items, places ?? [], closeUps) },
                ],
              },
            ],
            max_output_tokens: SKETCH_CHECK_MAX_OUTPUT_TOKENS,
            reasoning: { effort: "high" },
            store: false,
            text: { format: { type: "json_schema", name: "sketch_check", strict: true, schema: OUTPUT_SCHEMA } },
          }),
          signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        return { ok: false, failure: "PROVIDER_BUSY", usage: null };
      }
      if (response.status === 429 || response.status >= 500) return { ok: false, failure: "PROVIDER_BUSY", usage: null };
      if (!response.ok) return { ok: false, failure: "PROVIDER_ERROR", usage: null };
      let reply: ResponsesReply;
      try {
        reply = (await response.json()) as ResponsesReply;
      } catch {
        return { ok: false, failure: "INCOMPLETE", usage: null };
      }
      const cached = reply.usage?.input_tokens_details?.cached_tokens ?? 0;
      // OpenAI counts cached tokens inside input_tokens; they're priced apart.
      const usage: ProviderUsage = { model, inputTokens: Math.max(0, (reply.usage?.input_tokens ?? 0) - cached), outputTokens: reply.usage?.output_tokens ?? 0, cacheWriteTokens: 0, cacheReadTokens: cached };
      const content = (reply.output ?? []).filter((o) => o.type === "message").flatMap((o) => o.content ?? []);
      if (content.some((c) => c.type === "refusal")) return { ok: false, failure: "REFUSED", usage };
      if (reply.status !== "completed") return { ok: false, failure: "INCOMPLETE", usage };
      const text = content.find((c) => c.type === "output_text")?.text;
      if (!text) return { ok: false, failure: "INCOMPLETE", usage };
      try {
        const parsed = SketchCheckOutput.safeParse(JSON.parse(text));
        return parsed.success ? { ok: true, output: parsed.data, usage } : { ok: false, failure: "INCOMPLETE", usage };
      } catch {
        return { ok: false, failure: "INCOMPLETE", usage };
      }
    },
  };
}
