import { describe, expect, it } from "vitest";
import type { EffectivePlan } from "@/core/billing/trial";
import { mayFallBack, planChatRoute, readQuestion, type QuestionRead, type RouteSetup } from "./intelligence";

type PlanId = "free" | "starter" | "pro" | "max" | "max_2x";
const plan = (planId: PlanId): EffectivePlan => ({ planId, source: planId === "free" ? "free" : "subscription" }) as unknown as EffectivePlan;
const both = (planId: PlanId = "pro", over: Partial<RouteSetup> = {}): RouteSetup => ({ plan: plan(planId), claude: true, openai: true, claudeOwnKey: false, ...over });
const healthy = { anthropic: true, openai: true };
const q = (over: Partial<QuestionRead> = {}): QuestionRead => ({ kind: "everyday", difficulty: "moderate", pictures: false, short: false, ...over });
const models = (r: ReturnType<typeof planChatRoute>) => r!.candidates.map((c) => c.model);

describe("Farbaek AI reads a question (stage 203)", () => {
  it("tells code, reasoning, analysis, writing and everyday questions apart", () => {
    expect(readQuestion({ text: "Why does this throw?\n```ts\nconst a = b();\n```", images: 0, documents: 0 }).kind).toBe("code");
    expect(readQuestion({ text: "Prove that the square root of 2 is irrational", images: 0, documents: 0 }).kind).toBe("reasoning");
    expect(readQuestion({ text: "What is 17 * 23 + 4?", images: 0, documents: 0 }).kind).toBe("reasoning");
    expect(readQuestion({ text: "Compare these two offers and tell me the trade-offs", images: 0, documents: 0 }).kind).toBe("analysis");
    expect(readQuestion({ text: "What does it say?", images: 0, documents: 1 }).kind).toBe("analysis");
    expect(readQuestion({ text: "Write a short email to my landlord", images: 0, documents: 0 }).kind).toBe("writing");
    expect(readQuestion({ text: "What's a good name for a bakery?", images: 1, documents: 0 })).toMatchObject({ kind: "everyday", pictures: true });
  });

  it("calls debugging, maths, depth, long questions and several questions in one hard", () => {
    expect(readQuestion({ text: "Fix the bug in my python script", images: 0, documents: 0 }).difficulty).toBe("hard");
    expect(readQuestion({ text: "Solve x^2 - 5x + 6 = 0", images: 0, documents: 0 }).difficulty).toBe("hard");
    expect(readQuestion({ text: "Explain how vaccines work, step by step", images: 0, documents: 0 }).difficulty).toBe("hard");
    expect(readQuestion({ text: "a".repeat(2_100), images: 0, documents: 0 }).difficulty).toBe("hard");
    expect(readQuestion({ text: "Why is the sky blue? How do clouds form? What makes rain fall?", images: 0, documents: 0 }).difficulty).toBe("hard");
    expect(readQuestion({ text: "Summarise the main risks", images: 0, documents: 1 }).difficulty).toBe("hard");
  });

  it("doesn't take everyday words, dates or numbers for code or maths (the review's cases)", () => {
    for (const text of [
      "What's open 24/7 near me?",
      "My flight is on 11/18, what should I pack?",
      "Summarise https://example.com/2026/11/17/story",
      "How does the instagram algorithm work?",
      "Can you help me solve my argument with my sister?",
      "How do I return a broken kettle?",
      "Let's figure out why my washing machine is not working",
      "Add 1/2 cup of sugar or 3/4?",
      "huh??? really???",
    ]) {
      const r = readQuestion({ text, images: 0, documents: 0 });
      expect(r.difficulty, text).not.toBe("hard");
      expect(["code", "reasoning"], text).not.toContain(r.kind);
    }
    // Long text to proofread isn't hard on its own.
    expect(readQuestion({ text: `Proofread this essay: ${"word ".repeat(500)}`, images: 0, documents: 0 }).difficulty).not.toBe("hard");
  });

  it("calls short everyday questions and short writing simple, and the rest moderate", () => {
    expect(readQuestion({ text: "Hi! How are you?", images: 0, documents: 0 })).toMatchObject({ difficulty: "simple", short: true });
    expect(readQuestion({ text: "Write a short email to my landlord", images: 0, documents: 0 }).difficulty).toBe("simple");
    expect(readQuestion({ text: "What does this function return?\n```js\nfunction f() { return 1 }\n```", images: 0, documents: 0 }).difficulty).toBe("moderate");
    expect(readQuestion({ text: "What does it say?", images: 0, documents: 1 })).toMatchObject({ short: false });
  });
});

const SONNET = "claude-sonnet-5-5";
const PLANS = ["free", "starter", "pro", "max", "max_2x"] as const;
const EFFORTS = ["quick", "balanced", "thorough"] as const;
const KINDS = ["code", "reasoning", "analysis", "writing", "everyday"] as const;
const LEVELS = ["simple", "moderate", "hard"] as const;

describe("Farbaek AI's route (stage 203, stage 368)", () => {
  it("answers with Claude Sonnet whatever the plan, the answer style and the question, and never by itself with Haiku, Opus, Fable or Astra", () => {
    for (const p of PLANS) {
      for (const effort of EFFORTS) {
        for (const kind of KINDS) {
          for (const difficulty of LEVELS) {
            for (const signals of [{}, { again: true }, { previous: { model: "claude-opus-5-5", tier: "strong" as const, rating: -1 as const } }, { previous: { model: "gpt-6-astra", rating: null } }]) {
              const r = planChatRoute(both(p), "auto", effort, q({ kind, difficulty, short: true }), healthy, signals)!;
              const said = [p, effort, kind, difficulty, JSON.stringify(signals)].join(" ");
              expect(models(r)[0], said).toBe(SONNET);
              expect(models(r).filter((m) => /haiku|opus|fable|astra/.test(m)), said).toEqual([]);
              expect(["fast", "standard"], said).toContain(r.candidates[0]!.tier);
            }
          }
        }
      }
    }
  });

  it("keeps OpenAI standing by at the same tier, for when Claude doesn't answer", () => {
    expect(models(planChatRoute(both(), "auto", "balanced", q(), healthy))).toEqual([SONNET, "gpt-6-luna"]);
    expect(models(planChatRoute(both(), "auto", "balanced", q({ kind: "code", difficulty: "hard" }), healthy))).toEqual([SONNET, "gpt-6.1-sol"]);
    expect(models(planChatRoute(both(), "auto", "balanced", q({ kind: "writing", difficulty: "hard" }), healthy))).toEqual([SONNET, "gpt-6.1-terra"]);
    expect(models(planChatRoute(both("free"), "auto", "balanced", q(), healthy))).toEqual([SONNET, "gpt-6-luna"]);
  });

  it("thinks little about simple questions, more at Thorough, and a step more when the last try missed", () => {
    const thinking = (effort: (typeof EFFORTS)[number], difficulty: QuestionRead["difficulty"], signals = {}) => planChatRoute(both(), "auto", effort, q({ difficulty }), healthy, signals)!.candidates[0]!.thinking;
    expect(thinking("balanced", "simple")).toBe("low");
    expect(thinking("balanced", "moderate")).toBe("medium");
    expect(thinking("quick", "hard")).toBe("low");
    expect(thinking("thorough", "simple")).toBe("high");
    expect(thinking("quick", "simple", { again: true })).toBe("medium");
    expect(thinking("balanced", "moderate", { again: true })).toBe("high");
    expect(thinking("balanced", "moderate", { previous: { model: SONNET, rating: -1 } })).toBe("high");
    expect(thinking("thorough", "hard", { again: true })).toBe("high");
  });

  it("reads more of the web for a hard question, and on Free only for that", () => {
    const tier = (p: PlanId, effort: (typeof EFFORTS)[number], question: Partial<QuestionRead>, signals = {}) => planChatRoute(both(p), "auto", effort, q(question), healthy, signals)!.candidates[0]!.tier;
    expect(tier("pro", "balanced", {})).toBe("fast");
    expect(tier("pro", "quick", { difficulty: "hard" })).toBe("standard");
    expect(tier("pro", "thorough", { difficulty: "hard" })).toBe("standard");
    expect(tier("pro", "balanced", { short: true }, { previous: { model: SONNET, tier: "standard", rating: null } })).toBe("standard");
    expect(tier("free", "thorough", {})).toBe("fast");
    expect(tier("free", "balanced", { difficulty: "hard" })).toBe("standard");
    expect(tier("free", "balanced", {}, { again: true })).toBe("fast");
    expect(tier("free", "balanced", {}, { previous: { model: SONNET, rating: -1 } })).toBe("fast");
    expect(tier("free", "balanced", { short: true }, { previous: { model: SONNET, tier: "standard", rating: null } })).toBe("fast");
    // Sonnet picked by name reads as much as Auto would for the same question.
    expect(planChatRoute(both(), SONNET, "balanced", q({ difficulty: "hard" }), healthy)!.candidates[0]).toMatchObject({ model: SONNET, tier: "standard" });
  });

  it("says why, and never that another or a stronger model came in", () => {
    const reason = (signals = {}, question: Partial<QuestionRead> = {}) => planChatRoute(both(), "auto", "balanced", q(question), healthy, signals)!.reason;
    expect(reason()).toBe("an everyday question");
    expect(reason({}, { kind: "code", difficulty: "hard" })).toBe("a hard question about code");
    expect(reason({ again: true })).toBe("another try, with more thinking");
    // Thorough already thinks its hardest, so more isn't promised.
    expect(planChatRoute(both(), "auto", "thorough", q(), healthy, { again: true })!.reason).toBe("another try");
    expect(planChatRoute(both(), "auto", "thorough", q(), healthy, { previous: { model: SONNET, rating: -1 } })!.reason).toBe("an everyday question");
    expect(reason({ previous: { model: SONNET, rating: -1 } })).toBe("more thinking, after the last answer missed");
    expect(reason({ previous: { model: SONNET, tier: "standard", rating: null } }, { short: true })).toBe("a follow-up to the last answer");
  });

  it("carries on an answer with the model that started it, its own reason and no note", () => {
    const pro = planChatRoute(both(), "auto", "balanced", q(), healthy, { keep: { model: SONNET, reason: "a hard question about code", tier: "standard" } })!;
    expect(pro).toMatchObject({ reason: "a hard question about code", note: null });
    expect(pro.candidates[0]!.model).toBe(SONNET);
    // On Free, an answer another model started carries on there when Free includes it; one it never reaches goes to Auto, with no note.
    expect(planChatRoute(both("free"), "auto", "balanced", q(), healthy, { keep: { model: "gpt-6.1-sol", reason: "x", tier: "standard" } })!.candidates[0]!.model).toBe("gpt-6.1-sol");
    const opus = planChatRoute(both("free"), "auto", "balanced", q(), healthy, { keep: { model: "claude-opus-5-5" } })!;
    expect(opus).toMatchObject({ note: null });
    expect(opus.candidates[0]!.model).toBe(SONNET);
    // One Auto gave to a stronger model before this stage is finished by Sonnet; one the person picked stays with their pick.
    for (const model of ["claude-opus-5-5", "claude-fable-5-1", "gpt-6-astra"]) {
      expect(planChatRoute(both("max_2x"), "auto", "balanced", q(), healthy, { keep: { model, reason: "a hard question about code", tier: "strong" } })!.candidates[0]!.model, model).toBe(SONNET);
      expect(planChatRoute(both("max_2x"), "auto", "balanced", q(), healthy, { keep: { model, reason: "the model you chose", tier: "strong" } })!.candidates[0]!.model, model).toBe(model);
    }
    // An answer Haiku began before this stage is finished by Sonnet: Haiku isn't asked any more.
    expect(planChatRoute(both(), "auto", "balanced", q(), healthy, { keep: { model: "claude-haiku-5-5", reason: "x", tier: "fast" } })!.candidates[0]!.model).toBe(SONNET);
  });

  it("asks OpenAI first while Claude is failing for everyone, and says so", () => {
    const r = planChatRoute(both(), "auto", "balanced", q(), { anthropic: false, openai: true })!;
    expect(models(r)).toEqual(["gpt-6-luna", SONNET]);
    expect(r.reason).toBe("an everyday question, while Claude Sonnet 5.5 is busy");
    // OpenAI failing changes nothing, and with both failing Claude is still the one to try.
    expect(models(planChatRoute(both(), "auto", "balanced", q(), { anthropic: true, openai: false }))).toEqual([SONNET, "gpt-6-luna"]);
    const neither = planChatRoute(both(), "auto", "balanced", q(), { anthropic: false, openai: false })!;
    expect(models(neither)[0]).toBe(SONNET);
    expect(neither.reason).toBe("an everyday question");
  });

  it("keeps a workspace's own Claude key on Claude", () => {
    const own = both("pro", { claudeOwnKey: true });
    expect(models(planChatRoute(own, "auto", "balanced", q({ kind: "reasoning", difficulty: "hard" }), healthy))).toEqual([SONNET]);
    // Farbaek's own Claude failing says nothing about the workspace's key.
    const r = planChatRoute(own, "auto", "balanced", q({ kind: "code", difficulty: "hard" }), { anthropic: false, openai: true })!;
    expect(models(r)).toEqual([SONNET]);
    expect(r.reason).not.toContain("busy");
    // A GPT model picked by hand there says the real reason.
    expect(planChatRoute(own, "gpt-6-luna", "balanced", q(), healthy)!.note).toContain("own claude key");
  });

  it("uses Claude alone where OpenAI isn't connected, and OpenAI alone where Claude isn't", () => {
    expect(models(planChatRoute(both("pro", { openai: false }), "auto", "balanced", q(), healthy))).toEqual([SONNET]);
    expect(models(planChatRoute(both("pro", { claude: false }), "auto", "balanced", q({ kind: "code", difficulty: "hard" }), healthy))).toEqual(["gpt-6.1-sol", "gpt-6-luna"]);
    expect(models(planChatRoute(both("pro", { claude: false }), "auto", "balanced", q(), healthy))).toEqual(["gpt-6-luna"]);
  });

  it("honours a model picked by hand when the plan includes it, with Sonnet taking over if it fails, and says so when it doesn't", () => {
    const opus = planChatRoute(both(), "claude-opus-5-5", "balanced", q({ kind: "code", difficulty: "hard" }), healthy)!;
    expect(opus).toMatchObject({ reason: "the model you chose", note: null });
    expect(models(opus)).toEqual(["claude-opus-5-5", SONNET, "gpt-6.1-sol"]);
    // Fable is never answered for by Astra, nor Astra by Fable: only a person picks either.
    expect(models(planChatRoute(both("max_2x"), "claude-fable-5-1", "balanced", q(), healthy))).toEqual(["claude-fable-5-1", SONNET, "gpt-6.1-sol"]);
    expect(models(planChatRoute(both("max_2x"), "gpt-6-astra", "balanced", q(), healthy))).toEqual(["gpt-6-astra", SONNET, "gpt-6.1-sol"]);
    expect(models(planChatRoute(both("free"), "gpt-6-luna", "balanced", q(), healthy))).toEqual(["gpt-6-luna", SONNET]);
    const notIncluded = planChatRoute(both("free"), "claude-opus-5-5", "balanced", q(), healthy)!;
    expect(notIncluded.candidates[0]!.model).toBe(SONNET);
    expect(notIncluded.note).toContain("isn't available here");
    // A choice of Haiku kept in a browser from before isn't in the list any more: Auto answers, with nothing to explain.
    expect(planChatRoute(both(), "claude-haiku-5-5", "balanced", q(), healthy)).toMatchObject({ note: null, candidates: [{ model: SONNET }, { model: "gpt-6-luna" }] });
  });

  it("never lists more than three candidates, or one model twice", () => {
    for (const wanted of ["auto", "claude-opus-5-5", "gpt-6.1-sol", "gpt-6-astra"]) {
      for (const kind of KINDS) {
        for (const difficulty of LEVELS) {
          const r = planChatRoute(both("max_2x"), wanted, "thorough", q({ kind, difficulty }), healthy, { again: true })!;
          expect(r.candidates.length).toBeLessThanOrEqual(3);
          expect(new Set(models(r)).size).toBe(r.candidates.length);
        }
      }
    }
  });

  it("answers with nothing when no AI is connected", () => {
    expect(planChatRoute(both("pro", { claude: false, openai: false }), "auto", "balanced", q(), healthy)).toBeNull();
  });

  it("hands over only provider failures, before anything was written", () => {
    expect(mayFallBack("PROVIDER_BUSY", false, false)).toBe(true);
    expect(mayFallBack("PROVIDER_ERROR", false, false)).toBe(true);
    expect(mayFallBack("PROVIDER_BUSY", false, true)).toBe(false);
    expect(mayFallBack("PROVIDER_BUSY", true, false)).toBe(false);
    expect(mayFallBack("INCOMPLETE", false, false)).toBe(false);
  });
});
