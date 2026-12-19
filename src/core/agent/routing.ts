/**
 * Auto routing (ADR 0021, changed by ADR 0377): Farbaek picks the model for
 * each step, so people get strong results without choosing models.
 *
 * On Claude, Auto is one model for everything, on every plan: Claude Sonnet
 * 5.5 (the owner's choice of 2026-12-19). What changes with the step is how
 * hard it thinks: less at Fast, more at Deep. A caller that says two tries in
 * a row failed gets harder thinking too, though nothing in Build says so yet.
 * Auto never goes above the standard tier there (AUTO_CEILING), so Opus and
 * Fable run only when a person picks them on a plan that includes them.
 *
 * The tiers stay, because Gemini still has a model for each, because a plan's
 * tier still says which models its people may pick, and because Office Space
 * can switch a tier to another model (ADR 0090).
 *
 * People choose an effort (Fast, Balanced, Deep). Pro and up may pin a
 * model they're entitled to. Every choice is re-checked on the server, so a
 * request can never reach a model its plan doesn't include.
 */
import { getPlan } from "../billing/catalog";
import type { ModelId } from "../billing/rate-card";
import type { EffectivePlan } from "../billing/trial";

import type { Effort } from "./effort";

export { EFFORTS, EFFORT_LABELS, type Effort } from "./effort";

/** What a step does, which decides how much model it needs. */
export type StepKind = "read" | "plan" | "write" | "review";

export type ModelFamily = "anthropic" | "gemini";

/** Model tiers, from cheapest to most capable. */
export const TIERS = ["fast", "standard", "strong", "frontier"] as const;
export type Tier = (typeof TIERS)[number];

export const TIER_MODELS: Record<ModelFamily, Record<Tier, ModelId>> = {
  // One model for the fast and the standard tier (ADR 0377): Haiku is no longer used.
  anthropic: { fast: "claude-sonnet-5-5", standard: "claude-sonnet-5-5", strong: "claude-opus-5-5", frontier: "claude-fable-5-1" },
  // Gemini has no frontier tier above Argon.
  gemini: { fast: "gemini-3.5-flash-lite", standard: "gemini-3.8-flash", strong: "gemini-4-argon", frontier: "gemini-4-argon" },
};

/** The highest tier Auto chooses by itself. Above it, a model answers only when a person picked it (ADR 0377). */
export const AUTO_CEILING: Record<ModelFamily, Tier> = { anthropic: "standard", gemini: "frontier" };

/** A tier switched to another priced model at runtime (ADR 0090). Applies to Anthropic only. */
export type TierOverrides = Partial<Record<Tier, ModelId>>;

/** The models each tier routes to, with Farbaek's runtime switches applied. */
export function tierModels(family: ModelFamily, overrides?: TierOverrides): Record<Tier, ModelId> {
  return family === "anthropic" && overrides ? { ...TIER_MODELS.anthropic, ...overrides } : TIER_MODELS[family];
}

/** The most capable tier a plan includes. */
export function maxTier(plan: EffectivePlan): Tier {
  const features = getPlan(plan.planId).features;
  if (features.includes("fable_models")) return "frontier";
  if (features.includes("opus_models")) return "strong";
  return plan.planId === "free" ? "fast" : "standard";
}

const rank = (t: Tier) => TIERS.indexOf(t);
const cap = (t: Tier, max: Tier): Tier => (rank(t) > rank(max) ? max : t);

const modelsUpTo = (max: Tier, family: ModelFamily, overrides?: TierOverrides): ModelId[] => {
  const models = tierModels(family, overrides);
  return [...new Set(TIERS.filter((t) => rank(t) <= rank(max)).map((t) => models[t]))];
};

/** The models a plan may use, cheapest first, without duplicates. Those above Auto's own answer only when picked. */
export function allowedModels(plan: EffectivePlan, family: ModelFamily, overrides?: TierOverrides): ModelId[] {
  return modelsUpTo(maxTier(plan), family, overrides);
}

/** The models Farbaek may choose by itself on a plan, cheapest first. */
export function autoModels(plan: EffectivePlan, family: ModelFamily, overrides?: TierOverrides): ModelId[] {
  return modelsUpTo(cap(maxTier(plan), AUTO_CEILING[family]), family, overrides);
}

/** The tier a step needs at an effort, before the plan's cap. */
function wantedTier(step: StepKind, effort: Effort, failures: number): Tier {
  if (effort === "fast") return "fast";
  if (effort === "deep") return step === "read" ? "standard" : "frontier";
  // Balanced: cheap for reading and planning, standard for writing and review, a step up after two failures.
  const base: Tier = step === "read" || step === "plan" ? "fast" : "standard";
  return failures >= 2 ? TIERS[Math.min(rank(base) + 1, rank("strong"))]! : base;
}

export interface RouteInput {
  plan: EffectivePlan;
  family: ModelFamily;
  step: StepKind;
  effort: Effort;
  /** A model the person pinned, honoured only when the plan includes it (Pro and up). */
  pinned?: string | null;
  /** Failed attempts at this step in a row. */
  failures?: number;
  /** Farbaek's runtime switches (ADR 0090). */
  overrides?: TierOverrides;
  /**
   * A site's first build or a design upgrade (ADR 0158): on a plan capped at fast models, writing at
   * Balanced or Deep uses the standard model, so a free workspace's first impression is its best work.
   * Farbaek sets it on the server for its own cloud runs only. On Claude both tiers are the same model.
   */
  designPass?: boolean;
}

export interface RouteChoice {
  model: ModelId;
  tier: Tier;
  /** Thinking effort for the provider. */
  thinking: "low" | "medium" | "high";
  /** Set when the choice differs from what was asked: shown to the person. */
  note: string | null;
}

export function route(input: RouteInput): RouteChoice {
  const max = maxTier(input.plan);
  const auto = cap(max, AUTO_CEILING[input.family]);
  const failures = input.failures ?? 0;
  const wanted = wantedTier(input.step, input.effort, failures);
  // Where two failures can't step up to a stronger model, the same one thinks harder instead.
  const thinkHarder = failures >= 2 && rank(wanted) > rank(auto);
  const thinking = input.effort === "deep" || thinkHarder ? "high" : input.effort === "fast" ? "low" : "medium";
  const allowed = allowedModels(input.plan, input.family, input.overrides);
  const models = tierModels(input.family, input.overrides);

  if (input.pinned) {
    const pinTier = TIERS.find((t) => models[t] === input.pinned);
    const canPin = rank(max) >= rank("strong");
    if (pinTier && canPin && allowed.includes(models[pinTier])) {
      return { model: models[pinTier], tier: pinTier, thinking, note: null };
    }
    const tier = cap(wanted, auto);
    const why = canPin ? "isn't included in this plan" : "can be chosen from the Pro plan up";
    return { model: models[tier], tier, thinking, note: `That model ${why}, so Farbaek chose one for you.` };
  }

  const design = input.designPass === true && max === "fast" && input.step === "write" && input.effort !== "fast";
  const tier = design ? "standard" : cap(wanted, auto);
  // Said only where a paid plan really would have used another model.
  const paid = models[cap(wanted, AUTO_CEILING[input.family])];
  const note = !design && max === "fast" && rank(wanted) > rank(max) && paid !== models[tier] ? "Free uses fast models. Paid plans use stronger ones for writing code." : null;
  return { model: models[tier], tier, thinking, note };
}
