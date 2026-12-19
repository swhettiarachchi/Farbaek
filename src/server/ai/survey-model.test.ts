/**
 * Survey Studio asks one model for everything (stage 367, ADR 0376): Claude Sonnet 5.5, with the settings it needs. Nothing here calls
 * a model: the requests are caught as they would be sent.
 */
import { readdirSync, readFileSync } from "node:fs";
import type Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TierOverrides } from "@/core/agent/routing";
import { SURVEY_DRAFT_MAX_OUTPUT_TOKENS, createAnthropicSurveyDrafter } from "./survey-drafter";
import { SURVEY_ASSIST_MAX_OUTPUT_TOKENS, createAnthropicSurveyAssistant } from "./survey-assistant";
import { createAnthropicSketchChecker } from "./sketch-checker";
import { createAnthropicSketchReader } from "./sketch-reader";
import { surveyModel } from "./routing";

const switched: { tiers: TierOverrides } = { tiers: {} };
vi.mock("@/server/platform/state", () => ({ platformModels: () => switched.tiers }));
afterEach(() => {
  switched.tiers = {};
});

const SONNET = "claude-sonnet-5-5";
type Sent = { model: string; max_tokens: number; thinking?: { type: string }; output_config: { effort: string } };

/** A client that keeps each request and never sends it. */
function caught() {
  const sent: Sent[] = [];
  const stream = (params: Sent) => {
    sent.push(params);
    return { finalMessage: () => Promise.reject(new Error("not sent")) };
  };
  return { sent, client: { beta: { messages: { stream } } } as unknown as Anthropic };
}

describe("the one model Survey Studio asks", () => {
  it("is Sonnet 5.5, and a switch of the other tiers never moves it", () => {
    expect(surveyModel("anthropic").model).toBe(SONNET);
    switched.tiers = { fast: "claude-fable-5-1", strong: "claude-haiku-5-5", frontier: "claude-opus-5-5" };
    expect(surveyModel("anthropic").model).toBe(SONNET);
  });

  it("follows a switch of its own tier in Office Space", () => {
    switched.tiers = { standard: "claude-opus-5-5" };
    expect(surveyModel("anthropic").model).toBe("claude-opus-5-5");
  });

  it("is picked by that one rule in every survey job", () => {
    const dir = "src/server/survey";
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    const code = files.map((f) => ({ f, text: readFileSync(`${dir}/${f}`, "utf8") }));
    expect(code.filter((c) => /routeModel|tierModels|claude-(haiku|sonnet|opus|fable)/.test(c.text)).map((c) => c.f)).toEqual([]);
    expect(code.filter((c) => c.text.includes("surveyModel(source.family)")).map((c) => c.f).sort()).toEqual(["assistant.ts", "drafting.ts", "sketches.ts"]);
  });
});

describe("what is sent with it", () => {
  it("gives the assistant low effort, and room for the thinking that comes before its answer", async () => {
    const { sent, client } = caught();
    await createAnthropicSurveyAssistant({ model: SONNET, client }).turn({ words: "make the paper A3", lang: "en", plan: {} } as never);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ model: SONNET, max_tokens: SURVEY_ASSIST_MAX_OUTPUT_TOKENS, thinking: { type: "adaptive" }, output_config: { effort: "low" } });
    expect(SURVEY_ASSIST_MAX_OUTPUT_TOKENS).toBeGreaterThanOrEqual(4_000);
  });

  it("reads old plans, descriptions and sketches at high effort, where it doesn't think until its limit ends the answer", async () => {
    const { sent, client } = caught();
    const photo = { mediaType: "image/jpeg" as const, data: Buffer.from("a made-up photo"), name: "plan.jpg" };
    const drafter = createAnthropicSurveyDrafter({ model: SONNET, client });
    await drafter.draft({ brief: "Lot A with corners 1, 2, 3", points: [], codes: [], lots: [] });
    await drafter.read({ images: [photo] });
    await drafter.figures({ images: [photo], pass: 1 });
    await drafter.figures({ images: [photo], pass: 2 });
    await drafter.inventory({ images: [photo] });
    await createAnthropicSketchReader({ model: SONNET, client }).read([photo]);
    await createAnthropicSketchChecker({ model: SONNET, client }).check([photo], []);
    expect(sent).toHaveLength(7);
    for (const s of sent) {
      expect(s).toMatchObject({ model: SONNET, thinking: { type: "adaptive" }, output_config: { effort: "high" } });
      expect(s.max_tokens).toBeGreaterThanOrEqual(SURVEY_DRAFT_MAX_OUTPUT_TOKENS);
      // Sonnet 5.5 refuses a request that sets these.
      for (const refused of ["temperature", "top_p", "top_k", "tool_choice"]) expect(s).not.toHaveProperty(refused);
    }
  });
});
