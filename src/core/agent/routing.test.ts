import { describe, expect, it } from "vitest";
import { resolveEffectivePlan, trialWindow, type BillingSnapshot } from "../billing/trial";
import { allowedModels, autoModels, maxTier, route, type Effort, type StepKind } from "./routing";

const NOW = new Date("2026-10-18T09:00:00Z");
const plan = (snapshot: BillingSnapshot) => resolveEffectivePlan(snapshot, NOW);
const free = plan({ state: "free" });
const plus = plan({ state: "active", paidPlanId: "plus" });
const pro = plan({ state: "active", paidPlanId: "pro" });
const max2x = plan({ state: "active", paidPlanId: "max_2x" });
const trial = plan({ state: "trialing", trial: trialWindow(new Date("2026-10-10T00:00:00Z")) });

const pick = (p: typeof free, step: StepKind, effort: Effort, extra: { failures?: number; pinned?: string } = {}) => route({ plan: p, family: "anthropic", step, effort, ...extra });

describe("which models a plan includes", () => {
  it("has Sonnet on every plan, and adds Opus to pick from Pro and in the trial, and Fable from Max 2x", () => {
    expect([free, plus, pro, trial, max2x].map(maxTier)).toEqual(["fast", "standard", "strong", "strong", "frontier"]);
    expect(allowedModels(free, "anthropic")).toEqual(["claude-sonnet-5-5"]);
    expect(allowedModels(pro, "anthropic")).toEqual(["claude-sonnet-5-5", "claude-opus-5-5"]);
    expect(allowedModels(max2x, "anthropic")).toEqual(["claude-sonnet-5-5", "claude-opus-5-5", "claude-fable-5-1"]);
    expect(allowedModels(max2x, "gemini")).toEqual(["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-4-argon"]);
  });

  it("leaves Farbaek itself only Sonnet to choose on Claude (ADR 0377)", () => {
    for (const p of [free, plus, pro, trial, max2x]) expect(autoModels(p, "anthropic")).toEqual(["claude-sonnet-5-5"]);
    expect(autoModels(max2x, "gemini")).toEqual(["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-4-argon"]);
  });
});

describe("a site's first build or a design upgrade (ADR 0158)", () => {
  it("writes with the standard model on Free, only when writing at Balanced or Deep", () => {
    // Where the tiers are different models (Gemini, or a tier switched in Office Space). On Claude they are one model already.
    const design = (p: typeof free, step: StepKind, effort: Effort) => route({ plan: p, family: "gemini", step, effort, designPass: true });
    expect(design(free, "write", "balanced")).toMatchObject({ model: "gemini-3.8-flash", note: null });
    expect(design(free, "write", "deep").model).toBe("gemini-3.8-flash");
    expect(design(free, "write", "fast").model).toBe("gemini-3.5-flash-lite");
    expect(design(free, "read", "balanced").model).toBe("gemini-3.5-flash-lite");
    expect(route({ plan: free, family: "gemini", step: "write", effort: "balanced" }).model).toBe("gemini-3.5-flash-lite");
    expect(route({ plan: free, family: "anthropic", step: "write", effort: "balanced", designPass: true })).toMatchObject({ model: "claude-sonnet-5-5", note: null });
  });
});

describe("Auto routing", () => {
  it("is Claude Sonnet for every step, effort and plan, however often a step has failed, and never Haiku, Opus or Fable (ADR 0377)", () => {
    for (const p of [free, plus, pro, trial, max2x]) {
      for (const step of ["read", "plan", "write", "review"] as const) {
        for (const effort of ["fast", "balanced", "deep"] as const) {
          for (const failures of [0, 2, 5]) expect(pick(p, step, effort, { failures }), [p.planId, step, effort, failures].join(" ")).toMatchObject({ model: "claude-sonnet-5-5", note: null });
        }
      }
    }
  });

  it("changes how hard it thinks instead: with the effort, and after two failures in a row", () => {
    expect(pick(pro, "write", "fast").thinking).toBe("low");
    expect(pick(pro, "write", "balanced").thinking).toBe("medium");
    expect(pick(free, "write", "deep").thinking).toBe("high");
    expect(pick(pro, "write", "balanced", { failures: 1 }).thinking).toBe("medium");
    expect(pick(pro, "write", "balanced", { failures: 2 }).thinking).toBe("high");
    expect(pick(free, "write", "balanced", { failures: 2 }).thinking).toBe("high");
  });

  it("honours a pinned model only on Pro and up, and only one the plan includes", () => {
    expect(pick(pro, "read", "balanced", { pinned: "claude-opus-5-5" })).toMatchObject({ model: "claude-opus-5-5", note: null });
    expect(pick(pro, "write", "balanced", { pinned: "claude-fable-5-1" })).toMatchObject({ model: "claude-sonnet-5-5", note: expect.stringMatching(/isn't included/) });
    expect(pick(plus, "write", "balanced", { pinned: "claude-opus-5-5" })).toMatchObject({ model: "claude-sonnet-5-5", note: expect.stringMatching(/from the Pro plan up/) });
    expect(pick(max2x, "write", "balanced", { pinned: "gpt-anything" }).model).toBe("claude-sonnet-5-5");
  });

  it("routes Gemini by its tiers, as before", () => {
    expect(route({ plan: pro, family: "gemini", step: "read", effort: "balanced" }).model).toBe("gemini-3.5-flash-lite");
    expect(route({ plan: pro, family: "gemini", step: "write", effort: "deep" })).toMatchObject({ model: "gemini-4-argon", thinking: "high" });
    expect(route({ plan: pro, family: "gemini", step: "write", effort: "balanced", failures: 2 })).toMatchObject({ model: "gemini-4-argon", thinking: "medium" });
    // Gemini has a model for each tier, so Free's is a smaller one there, and it says so.
    expect(route({ plan: free, family: "gemini", step: "write", effort: "deep" })).toMatchObject({ model: "gemini-3.5-flash-lite", note: expect.stringMatching(/Free uses fast models/) });
  });
});

describe("Farbaek's runtime switches (ADR 0090)", () => {
  it("route a tier to its switched model, for Anthropic only, within the plan", () => {
    const overrides = { standard: "claude-opus-5-5" as const };
    expect(route({ plan: pro, family: "anthropic", step: "write", effort: "balanced", overrides })).toMatchObject({ model: "claude-opus-5-5", tier: "standard" });
    expect(route({ plan: pro, family: "anthropic", step: "read", effort: "balanced", overrides }).model).toBe("claude-sonnet-5-5");
    expect(allowedModels(plus, "anthropic", overrides)).toEqual(["claude-sonnet-5-5", "claude-opus-5-5"]);
    expect(route({ plan: pro, family: "gemini", step: "write", effort: "balanced", overrides }).model).toBe("gemini-3.8-flash");
  });
});
