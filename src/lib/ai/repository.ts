import "server-only";
import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { aiUsageLogs, media } from "@/db/schema";
import { getEnv, isS3Configured, type ServerEnv } from "@/env";
import { requirePermission } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { buildPublicMediaUrl } from "@/lib/media/s3";
import { type AppDb, requireSiteContext } from "@/lib/sites/repository";
import {
  type AiQuotaStatus,
  computeQuotaStatus,
  DEFAULT_AI_DAILY_BUDGET_MICROUSD,
  DEFAULT_AI_DAILY_REQUEST_LIMIT,
  estimateCostMicrousd,
  getUtcDayBounds,
} from "./cost";
import { buildAiPrompt, parseAiSuggestionOutput } from "./prompts";
import {
  type AiCompletionResult,
  callAiProvider,
  type ResolvedAiConfig,
  resolveAiConfig,
} from "./provider";
import type {
  AiFeature,
  AiProviderName,
  AiSuggestRequest,
  AiSuggestionOutput,
} from "./validation";

export interface AiUsageSummary {
  configured: boolean;
  provider: AiProviderName | null;
  model: string | null;
  quota: AiQuotaStatus;
  site30d: {
    requests: number;
    promptTokens: number;
    completionTokens: number;
    costMicrousd: number;
  };
  byFeature: Partial<Record<AiFeature, number>>;
}

export interface AiSuggestResult {
  feature: AiFeature;
  suggestion: AiSuggestionOutput;
  usage: {
    provider: AiProviderName;
    model: string;
    promptTokens: number;
    completionTokens: number;
    estimatedCostMicrousd: number;
  };
  quota: AiQuotaStatus;
}

export interface AiRepoDeps {
  env?: ServerEnv;
  now?: Date;
  fetchImpl?: typeof fetch;
  completeImpl?: (
    config: ResolvedAiConfig,
    input: Parameters<typeof callAiProvider>[1],
  ) => Promise<AiCompletionResult>;
}

function getEffectiveLimits(env: ServerEnv): {
  dailyRequestLimit: number;
  dailyBudgetMicrousd: number;
} {
  return {
    dailyRequestLimit:
      env.AI_DAILY_REQUEST_LIMIT ?? DEFAULT_AI_DAILY_REQUEST_LIMIT,
    dailyBudgetMicrousd:
      env.AI_DAILY_BUDGET_MICROUSD ?? DEFAULT_AI_DAILY_BUDGET_MICROUSD,
  };
}

async function fetchUserDailyUsage(
  db: AppDb,
  userId: string,
  startOfDay: Date,
): Promise<{ usedRequests: number; usedMicrousd: number }> {
  const rows = await db
    .select({
      usedRequests: sql<number>`count(*)::int`,
      usedMicrousd: sql<number>`coalesce(sum(${aiUsageLogs.estimatedCostMicrousd}), 0)::int`,
    })
    .from(aiUsageLogs)
    .where(
      and(
        eq(aiUsageLogs.userId, userId),
        gte(aiUsageLogs.createdAt, startOfDay),
      ),
    );
  const row = rows[0];
  return {
    usedRequests: Number(row?.usedRequests ?? 0),
    usedMicrousd: Number(row?.usedMicrousd ?? 0),
  };
}

export async function getAiUsageSummary(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  deps: Pick<AiRepoDeps, "env" | "now"> = {},
): Promise<AiUsageSummary> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "ai:use");

  const env = deps.env ?? getEnv();
  const now = deps.now ?? new Date();
  const config = resolveAiConfig(env);
  const limits = getEffectiveLimits(env);
  const { startOfDay } = getUtcDayBounds(now);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const daily = await fetchUserDailyUsage(db, ctx.userId, startOfDay);

  const siteRows = await db
    .select({
      feature: aiUsageLogs.feature,
      requests: sql<number>`count(*)::int`,
      promptTokens: sql<number>`coalesce(sum(${aiUsageLogs.promptTokens}), 0)::int`,
      completionTokens: sql<number>`coalesce(sum(${aiUsageLogs.completionTokens}), 0)::int`,
      costMicrousd: sql<number>`coalesce(sum(${aiUsageLogs.estimatedCostMicrousd}), 0)::int`,
    })
    .from(aiUsageLogs)
    .where(
      and(
        eq(aiUsageLogs.siteId, ctx.siteId),
        eq(aiUsageLogs.userId, ctx.userId),
        gte(aiUsageLogs.createdAt, thirtyDaysAgo),
      ),
    )
    .groupBy(aiUsageLogs.feature);

  let requests = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let costMicrousd = 0;
  const byFeature: Partial<Record<AiFeature, number>> = {};

  for (const row of siteRows) {
    const count = Number(row.requests ?? 0);
    requests += count;
    promptTokens += Number(row.promptTokens ?? 0);
    completionTokens += Number(row.completionTokens ?? 0);
    costMicrousd += Number(row.costMicrousd ?? 0);
    if (
      row.feature === "title_ideas" ||
      row.feature === "outline" ||
      row.feature === "grammar_fixes" ||
      row.feature === "meta_description" ||
      row.feature === "alt_text"
    ) {
      byFeature[row.feature] = count;
    }
  }

  return {
    configured: config !== null,
    provider: config?.provider ?? null,
    model: config?.model ?? null,
    quota: computeQuotaStatus(daily.usedRequests, daily.usedMicrousd, limits, now),
    site30d: {
      requests,
      promptTokens,
      completionTokens,
      costMicrousd,
    },
    byFeature,
  };
}

/**
 * Generates an approval-gated AI writing suggestion server-side only.
 * Never mutates `posts` or `media` — only records token/cost metadata in `ai_usage_logs`.
 */
export async function generateAiSuggestion(
  db: AppDb,
  siteId: string,
  userId: string | null | undefined,
  input: AiSuggestRequest,
  deps: AiRepoDeps = {},
): Promise<AiSuggestResult> {
  const ctx = await requireSiteContext(db, siteId, userId);
  requirePermission(ctx, "ai:use");

  const env = deps.env ?? getEnv();
  const now = deps.now ?? new Date();
  const config = resolveAiConfig(env);
  if (!config) {
    throw new HttpError(
      503,
      "AI writing assistant is not configured on this server yet. Set AI_API_KEY to enable it.",
    );
  }

  const limits = {
    dailyRequestLimit: config.dailyRequestLimit,
    dailyBudgetMicrousd: config.dailyBudgetMicrousd,
  };
  const { startOfDay } = getUtcDayBounds(now);
  const dailyBefore = await fetchUserDailyUsage(db, ctx.userId, startOfDay);
  const quotaBefore = computeQuotaStatus(
    dailyBefore.usedRequests,
    dailyBefore.usedMicrousd,
    limits,
    now,
  );
  if (quotaBefore.exceededReason === "daily_requests") {
    throw new HttpError(
      429,
      `Daily AI request limit reached (${limits.dailyRequestLimit}/day). Resets at ${quotaBefore.resetAtIso}.`,
    );
  }
  if (quotaBefore.exceededReason === "daily_budget") {
    throw new HttpError(
      429,
      `Daily AI budget reached. Resets at ${quotaBefore.resetAtIso}.`,
    );
  }

  let mediaContext:
    | { filename: string | null; existingAlt: string | null; mimeType: string | null }
    | undefined;
  let verifiedImageUrl: string | undefined;

  if (input.feature === "alt_text" && input.mediaId) {
    const rows = await db
      .select({
        id: media.id,
        storageKey: media.storageKey,
        originalFilename: media.originalFilename,
        altText: media.altText,
        mimeType: media.mimeType,
      })
      .from(media)
      .where(
        and(
          eq(media.id, input.mediaId),
          eq(media.siteId, ctx.siteId),
          isNull(media.deletedAt),
        ),
      )
      .limit(1);

    const row = rows[0];
    if (!row) {
      throw new HttpError(404, "Media item not found");
    }
    mediaContext = {
      filename: row.originalFilename,
      existingAlt: row.altText,
      mimeType: row.mimeType,
    };
    if (isS3Configured(env)) {
      try {
        const candidateUrl = buildPublicMediaUrl(row.storageKey);
        if (candidateUrl.startsWith("https://")) {
          verifiedImageUrl = candidateUrl;
        }
      } catch {
        verifiedImageUrl = undefined;
      }
    }
  }

  const prompt = buildAiPrompt(input, mediaContext);
  const runCompletion =
    deps.completeImpl ??
    ((cfg, payload) => callAiProvider(cfg, payload, deps.fetchImpl));

  let completion: AiCompletionResult | undefined;
  try {
    completion = await runCompletion(config, {
      system: prompt.system,
      user: prompt.user,
      maxOutputTokens: prompt.maxOutputTokens,
      ...(verifiedImageUrl ? { verifiedImageUrl } : {}),
    });

    const suggestion = parseAiSuggestionOutput(input.feature, completion.text);
    const estimatedCostMicrousd = estimateCostMicrousd(
      completion.model,
      completion.promptTokens,
      completion.completionTokens,
      config.pricingOverrides,
    );

    await db.insert(aiUsageLogs).values({
      siteId: ctx.siteId,
      userId: ctx.userId,
      feature: input.feature,
      provider: completion.provider,
      model: completion.model,
      status: "succeeded",
      promptTokens: completion.promptTokens,
      completionTokens: completion.completionTokens,
      estimatedCostMicrousd,
    });

    const quotaAfter = computeQuotaStatus(
      dailyBefore.usedRequests + 1,
      dailyBefore.usedMicrousd + estimatedCostMicrousd,
      limits,
      now,
    );

    return {
      feature: input.feature,
      suggestion,
      usage: {
        provider: completion.provider,
        model: completion.model,
        promptTokens: completion.promptTokens,
        completionTokens: completion.completionTokens,
        estimatedCostMicrousd,
      },
      quota: quotaAfter,
    };
  } catch (error) {
    const promptTokens = completion?.promptTokens ?? 0;
    const completionTokens = completion?.completionTokens ?? 0;
    const estimatedCostMicrousd = estimateCostMicrousd(
      completion?.model ?? config.model,
      promptTokens,
      completionTokens,
      config.pricingOverrides,
    );

    await db.insert(aiUsageLogs).values({
      siteId: ctx.siteId,
      userId: ctx.userId,
      feature: input.feature,
      provider: completion?.provider ?? config.provider,
      model: completion?.model ?? config.model,
      status: "failed",
      promptTokens,
      completionTokens,
      estimatedCostMicrousd,
    });

    if (error instanceof HttpError) {
      throw error;
    }
    throw new HttpError(
      502,
      "AI assistant failed to produce a valid suggestion. Please try again.",
    );
  }
}
