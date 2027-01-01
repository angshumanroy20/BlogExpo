export const DEFAULT_AI_DAILY_REQUEST_LIMIT = 30;
export const DEFAULT_AI_DAILY_BUDGET_MICROUSD = 500_000; // $0.50 per user per UTC day

export interface ModelPricing {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}

const DEFAULT_MODEL_PRICING: Record<string, ModelPricing> = {
  // OpenAI / Vercel AI Gateway equivalents (conservative estimates in USD / 1M tokens)
  "gpt-4o-mini": { inputUsdPerMillion: 0.15, outputUsdPerMillion: 0.6 },
  "openai/gpt-4o-mini": { inputUsdPerMillion: 0.15, outputUsdPerMillion: 0.6 },
  "gpt-4.1-mini": { inputUsdPerMillion: 0.4, outputUsdPerMillion: 1.6 },
  "openai/gpt-4.1-mini": { inputUsdPerMillion: 0.4, outputUsdPerMillion: 1.6 },
  "gpt-4o": { inputUsdPerMillion: 2.5, outputUsdPerMillion: 10 },
  // Google Gemini
  "gemini-2.5-flash": { inputUsdPerMillion: 0.3, outputUsdPerMillion: 2.5 },
  "gemini-2.0-flash": { inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.4 },
  "google/gemini-2.5-flash": { inputUsdPerMillion: 0.3, outputUsdPerMillion: 2.5 },
  // Anthropic Claude
  "claude-3-5-haiku-latest": { inputUsdPerMillion: 0.8, outputUsdPerMillion: 4 },
  "claude-sonnet-4-0": { inputUsdPerMillion: 3, outputUsdPerMillion: 15 },
};

// Conservative fallback so unmapped custom models are never counted as $0.
const FALLBACK_PRICING: ModelPricing = {
  inputUsdPerMillion: 1.0,
  outputUsdPerMillion: 4.0,
};

export function resolveModelPricing(
  model: string,
  overrides?: {
    inputUsdPerMillion?: number;
    outputUsdPerMillion?: number;
  },
): ModelPricing {
  const key = model.trim().toLowerCase();
  const base = DEFAULT_MODEL_PRICING[key] ?? FALLBACK_PRICING;
  return {
    inputUsdPerMillion: overrides?.inputUsdPerMillion ?? base.inputUsdPerMillion,
    outputUsdPerMillion:
      overrides?.outputUsdPerMillion ?? base.outputUsdPerMillion,
  };
}

/**
 * Computes estimated call cost in integer micro-USD ($1 = 1,000,000 micro-USD).
 * Rounds up so small token calls are never silently undercounted to 0.
 */
export function estimateCostMicrousd(
  model: string,
  promptTokens: number,
  completionTokens: number,
  overrides?: {
    inputUsdPerMillion?: number;
    outputUsdPerMillion?: number;
  },
): number {
  const safePrompt = Math.max(0, Math.trunc(promptTokens));
  const safeCompletion = Math.max(0, Math.trunc(completionTokens));
  if (safePrompt === 0 && safeCompletion === 0) {
    return 0;
  }
  const pricing = resolveModelPricing(model, overrides);
  // USD per 1M tokens === micro-USD per 1 token!
  const exactMicrousd =
    safePrompt * pricing.inputUsdPerMillion +
    safeCompletion * pricing.outputUsdPerMillion;
  return Math.max(1, Math.ceil(exactMicrousd));
}

export function formatMicrousd(microusd: number): string {
  const dollars = microusd / 1_000_000;
  if (dollars === 0) return "$0.00";
  if (dollars < 0.01) return `$${dollars.toFixed(4)}`;
  return `$${dollars.toFixed(2)}`;
}

export function getUtcDayBounds(now: Date = new Date()): {
  startOfDay: Date;
  resetAt: Date;
} {
  const startOfDay = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const resetAt = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);
  return { startOfDay, resetAt };
}

export interface AiQuotaStatus {
  usedRequests: number;
  limitRequests: number;
  remainingRequests: number;
  usedMicrousd: number;
  limitMicrousd: number;
  remainingMicrousd: number;
  resetAtIso: string;
  exceededReason: "daily_requests" | "daily_budget" | null;
}

export function computeQuotaStatus(
  usedRequests: number,
  usedMicrousd: number,
  limits: {
    dailyRequestLimit: number;
    dailyBudgetMicrousd: number;
  },
  now: Date = new Date(),
): AiQuotaStatus {
  const safeRequests = Math.max(0, Math.trunc(usedRequests));
  const safeMicrousd = Math.max(0, Math.trunc(usedMicrousd));
  const { resetAt } = getUtcDayBounds(now);

  let exceededReason: AiQuotaStatus["exceededReason"] = null;
  if (safeRequests >= limits.dailyRequestLimit) {
    exceededReason = "daily_requests";
  } else if (safeMicrousd >= limits.dailyBudgetMicrousd) {
    exceededReason = "daily_budget";
  }

  return {
    usedRequests: safeRequests,
    limitRequests: limits.dailyRequestLimit,
    remainingRequests: Math.max(0, limits.dailyRequestLimit - safeRequests),
    usedMicrousd: safeMicrousd,
    limitMicrousd: limits.dailyBudgetMicrousd,
    remainingMicrousd: Math.max(0, limits.dailyBudgetMicrousd - safeMicrousd),
    resetAtIso: resetAt.toISOString(),
    exceededReason,
  };
}
