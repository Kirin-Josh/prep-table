/** Providers, models and limits from env vars (§15). Models are configuration, not code. */
import Anthropic from "@anthropic-ai/sdk";
import { anthropic } from "./providers/anthropic";
import { gemini } from "./providers/gemini";
import { openaiCompatible } from "./providers/openaiCompatible";
import { ProviderError, type Complete } from "./providers/types";

/**
 * "read" copies the text out of a photo or PDF; "quiz" writes questions. Each has its own variables
 * (AI_PROVIDER_READ, AI_MODEL_QUIZ…) and uses the tier in INSTEAD while those aren't set.
 */
export type Tier = "vision" | "fast" | "reasoning" | "read" | "quiz";
const INSTEAD: Partial<Record<Tier | "fallback", Tier>> = { read: "vision", quiz: "reasoning" };
export type Env = Record<string, string | undefined>;

export interface Target {
  provider: string;
  model: string;
  complete: Complete;
}

export interface Config {
  /** Throws a "config" ProviderError when the tier isn't set up. */
  target(tier: Tier | "fallback"): Target;
  /**
   * Other models for photos and PDFs, tried in order when the first is overloaded (AI_PROVIDER_FILES_FALLBACK,
   * AI_MODEL_FILES_FALLBACK = "model-a,model-b"). Each model has its own capacity at the provider. Empty if not set up.
   */
  filesFallback(): Target[];
  /** Requests a day the provider allows; null = not watched. */
  dailyCap(provider: string): number | null;
  /** USD a month; null = no budget. */
  monthlyBudget: number | null;
  /** USD per million tokens by model; a model without a price costs 0 in the log. */
  prices: Record<string, { in: number; out: number }>;
  /** Testing Plus before it can be bought (M7): everyone gets its features and limits. */
  plusForAll: boolean;
}

const positive = (v: string | undefined): number | null => {
  const n = Number(v);
  return v?.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

export function readConfig(env: Env): Config {
  const key = (name: string): string => {
    const v = env[name]?.trim();
    if (!v) throw new ProviderError("config", `${name} is not set`);
    return v;
  };
  const adapters: Record<string, () => Complete> = {
    gemini: () => gemini(key("GEMINI_API_KEY")),
    groq: () => openaiCompatible("groq", "https://api.groq.com/openai/v1", key("GROQ_API_KEY")),
    // Retries are the gateway's job.
    anthropic: () => anthropic(new Anthropic({ apiKey: key("ANTHROPIC_API_KEY"), maxRetries: 0 })),
  };

  let prices: Config["prices"] = {};
  if (env.AI_PRICES?.trim()) {
    try {
      prices = JSON.parse(env.AI_PRICES);
    } catch {
      throw new ProviderError("config", "AI_PRICES is not valid JSON");
    }
  }

  return {
    target(tier) {
      const instead = INSTEAD[tier];
      const name = (instead && !env[`AI_PROVIDER_${tier.toUpperCase()}`]?.trim() ? instead : tier).toUpperCase();
      const provider = key(`AI_PROVIDER_${name}`);
      const make = adapters[provider];
      if (!make) throw new ProviderError("config", `unknown provider "${provider}" in AI_PROVIDER_${name}`);
      return { provider, model: key(`AI_MODEL_${name}`), complete: make() };
    },
    filesFallback() {
      const provider = env.AI_PROVIDER_FILES_FALLBACK?.trim();
      const models = (env.AI_MODEL_FILES_FALLBACK ?? "").split(",").map((m) => m.trim()).filter(Boolean);
      const make = provider ? adapters[provider] : undefined;
      if (!make || !models.length) return [];
      try {
        const complete = make();
        return models.map((model) => ({ provider: provider!, model, complete }));
      } catch {
        return []; // its key isn't set
      }
    },
    dailyCap: (provider) => positive(env[`AI_DAILY_CAP_${provider.toUpperCase()}`]),
    monthlyBudget: positive(env.AI_MONTHLY_BUDGET),
    prices,
    plusForAll: env.PLUS_FOR_ALL?.trim() === "1",
  };
}
