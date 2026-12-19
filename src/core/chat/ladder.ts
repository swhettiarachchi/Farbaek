/**
 * The models behind Farbaek AI's chat, in one place (stage 203, ADR 0220; changed in stage 368, ADR 0377). Each model sits on a tier of
 * the same ladder the rest of Farbaek uses (fast, standard, strong, frontier):
 *
 *   fast      Claude Sonnet 5.5  $2 in, $10 out per million tokens    GPT-6 Luna      $0.10 and $0.50
 *   standard  Claude Sonnet 5.5  $2 and $10                           GPT-6.1 Sol     $2 and $10 (Terra, $1 and $5, for writing and pictures)
 *   strong    Claude Opus 5.5    $4 and $20                           GPT-6.1 Sol     thinks harder here
 *   frontier  Claude Fable 5.1   $10 and $50                          GPT-6 Astra     $10 and $50
 *
 * Auto answers with Claude Sonnet at every tier it reaches, and never goes above the standard one (`AUTO_CEILING`): the rest are for a
 * person to pick. For Auto, then, a tier says how much an answer may read and how hard the question looked, not which model writes it.
 * Adding a model is one entry here, plus its price in rate-card.ts and its name in model-names.ts. Claude's tiers follow Farbaek's
 * runtime switches (ADR 0090).
 */
import { AUTO_CEILING, TIERS, tierModels, type Tier, type TierOverrides } from "@/core/agent/routing";

export type ChatProvider = "anthropic" | "openai";

/** What a question is mostly about, read from its words and files (intelligence.ts). */
export type QuestionKind = "code" | "reasoning" | "analysis" | "writing" | "everyday";

export interface ChatModelSpec {
  id: string;
  provider: ChatProvider;
  tier: Tier;
  /** One line for the picker. */
  about: string;
}

/** OpenAI's models, by tier. Claude's come from the shared ladder, so a runtime switch reaches chat too. */
const OPENAI: ChatModelSpec[] = [
  { id: "gpt-6-luna", provider: "openai", tier: "fast", about: "Quick, clear answers that use the least of your AI usage." },
  { id: "gpt-6.1-terra", provider: "openai", tier: "standard", about: "Clear, natural writing, and questions about pictures." },
  { id: "gpt-6.1-sol", provider: "openai", tier: "standard", about: "Complex reasoning, maths and code, at a lower cost." },
  { id: "gpt-6-astra", provider: "openai", tier: "frontier", about: "OpenAI's most capable model, for the hardest work." },
];

const CLAUDE_ABOUT: Record<Tier, string> = {
  fast: "Farbaek AI's own choice for every question: writing, code and analysis.",
  standard: "Strong all-rounder for writing, code and analysis.",
  strong: "Deep reasoning for hard problems and long documents.",
  frontier: "Anthropic's most capable model, for the hardest work.",
};

/** Every chat model, by tier: Claude Sonnet, which Auto uses, then the ones a person can pick instead. */
export function chatModels(overrides?: TierOverrides): ChatModelSpec[] {
  const claude = tierModels("anthropic", overrides);
  const seen = new Set<string>();
  const out: ChatModelSpec[] = [];
  for (const tier of TIERS) {
    const here: ChatModelSpec[] = [{ id: claude[tier], provider: "anthropic", tier, about: CLAUDE_ABOUT[tier] }, ...OPENAI.filter((m) => m.tier === tier)];
    for (const m of here) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      out.push(m);
    }
  }
  return out;
}

/** A model's tier and provider, or null for one this list doesn't know. */
export function chatModel(id: string, overrides?: TierOverrides): ChatModelSpec | null {
  return chatModels(overrides).find((m) => m.id === id) ?? null;
}

/** The model a provider answers with at a tier, for a kind of question (and whether pictures came with it). */
export function modelAt(provider: ChatProvider, tier: Tier, kind: QuestionKind, pictures: boolean, overrides?: TierOverrides): string {
  if (provider === "anthropic") return tierModels("anthropic", overrides)[tier];
  if (tier === "fast") return "gpt-6-luna";
  if (tier === "frontier") return "gpt-6-astra";
  // OpenAI describes Terra for "visual reasoning ... clear, natural writing", and Sol for complex work; Sol again at strong, thinking harder.
  return tier === "standard" && (kind === "writing" || pictures) ? "gpt-6.1-terra" : "gpt-6.1-sol";
}

/** The provider Auto asks, always (the owner's choice, 2026-12-19, ADR 0377). The other stands by for when it isn't answering. */
export const AUTO_PROVIDER: ChatProvider = "anthropic";

/** The highest tier Auto reaches in chat, and the highest a model standing by may have, whoever makes it. */
export const CHAT_AUTO_CEILING: Tier = AUTO_CEILING.anthropic;
