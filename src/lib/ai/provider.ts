import "server-only";
import type { ServerEnv } from "@/env";
import {
  DEFAULT_AI_DAILY_BUDGET_MICROUSD,
  DEFAULT_AI_DAILY_REQUEST_LIMIT,
} from "./cost";
import type { AiProviderName } from "./validation";

export interface ResolvedAiConfig {
  provider: AiProviderName;
  apiKey: string;
  baseUrl: string;
  model: string;
  dailyRequestLimit: number;
  dailyBudgetMicrousd: number;
  pricingOverrides: {
    inputUsdPerMillion?: number;
    outputUsdPerMillion?: number;
  };
}

const DEFAULT_BASE_URLS: Record<AiProviderName, string> = {
  openai_compatible: "https://api.openai.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  anthropic: "https://api.anthropic.com/v1",
};

const DEFAULT_MODELS: Record<AiProviderName, string> = {
  openai_compatible: "gpt-4o-mini",
  gemini: "gemini-2.5-flash",
  anthropic: "claude-3-5-haiku-latest",
};

export function validateAiBaseUrl(rawUrl: string, nodeEnv: string): string {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === "localhost" || host === "127.0.0.1";
  if (parsed.protocol === "https:") {
    return parsed.toString().replace(/\/+$/, "");
  }
  if (parsed.protocol === "http:" && isLoopback && nodeEnv !== "production") {
    return parsed.toString().replace(/\/+$/, "");
  }
  throw new Error("AI_BASE_URL must use https:// in production.");
}

export function resolveAiConfig(env: ServerEnv): ResolvedAiConfig | null {
  if (!env.AI_API_KEY) {
    return null;
  }
  const provider: AiProviderName = env.AI_PROVIDER ?? "openai_compatible";
  const baseUrl = validateAiBaseUrl(
    env.AI_BASE_URL ?? DEFAULT_BASE_URLS[provider],
    env.NODE_ENV,
  );
  const model = env.AI_MODEL ?? DEFAULT_MODELS[provider];

  return {
    provider,
    apiKey: env.AI_API_KEY,
    baseUrl,
    model,
    dailyRequestLimit:
      env.AI_DAILY_REQUEST_LIMIT ?? DEFAULT_AI_DAILY_REQUEST_LIMIT,
    dailyBudgetMicrousd:
      env.AI_DAILY_BUDGET_MICROUSD ?? DEFAULT_AI_DAILY_BUDGET_MICROUSD,
    pricingOverrides: {
      ...(env.AI_INPUT_COST_PER_MILLION_USD !== undefined
        ? { inputUsdPerMillion: env.AI_INPUT_COST_PER_MILLION_USD }
        : {}),
      ...(env.AI_OUTPUT_COST_PER_MILLION_USD !== undefined
        ? { outputUsdPerMillion: env.AI_OUTPUT_COST_PER_MILLION_USD }
        : {}),
    },
  };
}

export interface AiCompletionResult {
  text: string;
  promptTokens: number;
  completionTokens: number;
  provider: AiProviderName;
  model: string;
}

export interface CallAiProviderInput {
  system: string;
  user: string;
  maxOutputTokens: number;
  /** Optional verified HTTPS image URL from our own DB (never raw client input). */
  verifiedImageUrl?: string;
}

function asFiniteInt(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : 0;
}

export async function callAiProvider(
  config: ResolvedAiConfig,
  input: CallAiProviderInput,
  fetchImpl: typeof fetch = fetch,
): Promise<AiCompletionResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);

  try {
    if (config.provider === "openai_compatible") {
      const userContent = input.verifiedImageUrl
        ? [
            { type: "text", text: input.user },
            { type: "image_url", image_url: { url: input.verifiedImageUrl } },
          ]
        : input.user;

      const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0.4,
          max_tokens: input.maxOutputTokens,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: input.system },
            { role: "user", content: userContent },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`AI provider returned HTTP ${response.status}`);
      }
      const body = (await response.json()) as {
        choices?: Array<{ message?: { content?: unknown } }>;
        usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
      };
      const text = body.choices?.[0]?.message?.content;
      if (typeof text !== "string" || !text.trim()) {
        throw new Error("AI provider returned an empty response");
      }
      return {
        text,
        promptTokens: asFiniteInt(body.usage?.prompt_tokens),
        completionTokens: asFiniteInt(body.usage?.completion_tokens),
        provider: config.provider,
        model: config.model,
      };
    }

    if (config.provider === "gemini") {
      const endpoint = `${config.baseUrl}/models/${encodeURIComponent(config.model)}:generateContent`;
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": config.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: input.system }] },
          contents: [{ role: "user", parts: [{ text: input.user }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: input.maxOutputTokens,
            responseMimeType: "application/json",
          },
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`AI provider returned HTTP ${response.status}`);
      }
      const body = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }>;
        usageMetadata?: {
          promptTokenCount?: unknown;
          candidatesTokenCount?: unknown;
        };
      };
      const text = body.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof text !== "string" || !text.trim()) {
        throw new Error("AI provider returned an empty response");
      }
      return {
        text,
        promptTokens: asFiniteInt(body.usageMetadata?.promptTokenCount),
        completionTokens: asFiniteInt(body.usageMetadata?.candidatesTokenCount),
        provider: config.provider,
        model: config.model,
      };
    }

    // Anthropic Messages API
    const response = await fetchImpl(`${config.baseUrl}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": config.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: input.maxOutputTokens,
        temperature: 0.4,
        system: input.system,
        messages: [{ role: "user", content: input.user }],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`AI provider returned HTTP ${response.status}`);
    }
    const body = (await response.json()) as {
      content?: Array<{ type?: unknown; text?: unknown }>;
      usage?: { input_tokens?: unknown; output_tokens?: unknown };
    };
    const textBlock = body.content?.find((b) => b.type === "text");
    const text = textBlock?.text;
    if (typeof text !== "string" || !text.trim()) {
      throw new Error("AI provider returned an empty response");
    }
    return {
      text,
      promptTokens: asFiniteInt(body.usage?.input_tokens),
      completionTokens: asFiniteInt(body.usage?.output_tokens),
      provider: config.provider,
      model: config.model,
    };
  } finally {
    clearTimeout(timeout);
  }
}
