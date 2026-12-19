/**
 * Auto routing on this server: the core rules (src/core/agent/routing.ts)
 * with the tiers an owner switched in Office Space (ADR 0090) applied. Every
 * server call that picks a model goes through here.
 */
import { route, tierModels, type ModelFamily, type RouteChoice, type RouteInput } from "@/core/agent/routing";
import { platformModels } from "@/server/platform/state";

export function routeModel(input: Omit<RouteInput, "overrides">): RouteChoice {
  return route({ ...input, overrides: platformModels() });
}

/**
 * The one model Survey Studio asks (stage 367, ADR 0376): the standard tier, Claude Sonnet 5.5, for the assistant, the drafting, the old
 * plans and deeds, the field sketches and the check of a drawn plan against its sketch. The owner's choice of 2026-12-19: never a
 * smaller model for a quick job or a larger one for a hard one, on any plan. A switch of the standard tier in Office Space still applies.
 */
export function surveyModel(family: ModelFamily): RouteChoice {
  return { model: tierModels(family, platformModels()).standard, tier: "standard", thinking: "high", note: null };
}
