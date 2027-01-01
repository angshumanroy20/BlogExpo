import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseEnv } from "@/env";
import { HttpError } from "@/lib/http";
import type { AppDb } from "@/lib/sites/repository";

const { requireSiteContextMock } = vi.hoisted(() => ({
  requireSiteContextMock: vi.fn(),
}));

vi.mock("@/lib/sites/repository", () => ({
  requireSiteContext: requireSiteContextMock,
}));

import { generateAiSuggestion } from "./repository";

const SITE_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const MEDIA_ID = "33333333-3333-4333-8333-333333333333";

const CONFIGURED_ENV = parseEnv({
  DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
  BETTER_AUTH_SECRET: "a".repeat(32),
  AI_PROVIDER: "openai_compatible",
  AI_API_KEY: "test-key",
  AI_MODEL: "gpt-4o-mini",
  AI_DAILY_REQUEST_LIMIT: "10",
  AI_DAILY_BUDGET_MICROUSD: "5000",
});

function createMockDb(options: {
  dailyRow?: { usedRequests: number; usedMicrousd: number };
  mediaRows?: Array<{
    id: string;
    storageKey: string;
    originalFilename: string | null;
    altText: string;
    mimeType: string;
  }>;
}) {
  const inserted: unknown[] = [];
  let selectCall = 0;

  const db = {
    select: vi.fn(() => {
      const idx = selectCall++;
      const chain = {
        from: () => chain,
        where: () => {
          if (idx === 0) {
            return Promise.resolve([
              options.dailyRow ?? { usedRequests: 0, usedMicrousd: 0 },
            ]);
          }
          return chain;
        },
        limit: () => Promise.resolve(options.mediaRows ?? []),
      };
      return chain;
    }),
    insert: vi.fn(() => ({
      values: vi.fn(async (val: unknown) => {
        inserted.push(val);
      }),
    })),
  } as unknown as AppDb;

  return { db, inserted };
}

beforeEach(() => {
  vi.clearAllMocks();
  requireSiteContextMock.mockResolvedValue({
    siteId: SITE_ID,
    userId: USER_ID,
    role: "author",
  });
});

describe("generateAiSuggestion repository guardrails", () => {
  it("fails closed with 503 when AI_API_KEY is unset", async () => {
    const { db, inserted } = createMockDb({});
    const unconfiguredEnv = parseEnv({
      DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
      BETTER_AUTH_SECRET: "a".repeat(32),
    });

    await expect(
      generateAiSuggestion(
        db,
        SITE_ID,
        USER_ID,
        { feature: "title_ideas", topic: "Fast blogs" },
        { env: unconfiguredEnv },
      ),
    ).rejects.toMatchObject({ status: 503 });
    expect(inserted).toHaveLength(0);
  });

  it("blocks calls with 429 before invoking model when daily request or budget limit is reached", async () => {
    const completeImpl = vi.fn();

    const reqDb = createMockDb({
      dailyRow: { usedRequests: 10, usedMicrousd: 100 },
    });
    await expect(
      generateAiSuggestion(
        reqDb.db,
        SITE_ID,
        USER_ID,
        { feature: "title_ideas", topic: "Speed" },
        { env: CONFIGURED_ENV, completeImpl },
      ),
    ).rejects.toMatchObject({ status: 429 });
    expect(completeImpl).not.toHaveBeenCalled();

    const budgetDb = createMockDb({
      dailyRow: { usedRequests: 2, usedMicrousd: 5000 },
    });
    await expect(
      generateAiSuggestion(
        budgetDb.db,
        SITE_ID,
        USER_ID,
        { feature: "title_ideas", topic: "Speed" },
        { env: CONFIGURED_ENV, completeImpl },
      ),
    ).rejects.toMatchObject({ status: 429 });
    expect(completeImpl).not.toHaveBeenCalled();
  });

  it("returns 404 when alt_text references a missing or cross-tenant mediaId", async () => {
    const { db } = createMockDb({ mediaRows: [] });
    const completeImpl = vi.fn();

    await expect(
      generateAiSuggestion(
        db,
        SITE_ID,
        USER_ID,
        { feature: "alt_text", mediaId: MEDIA_ID },
        { env: CONFIGURED_ENV, completeImpl },
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(completeImpl).not.toHaveBeenCalled();
  });

  it("logs succeeded token counts and cost without mutating posts or media", async () => {
    const { db, inserted } = createMockDb({
      dailyRow: { usedRequests: 1, usedMicrousd: 100 },
    });

    const result = await generateAiSuggestion(
      db,
      SITE_ID,
      USER_ID,
      { feature: "meta_description", title: "Fast Blogs" },
      {
        env: CONFIGURED_ENV,
        now: new Date("2027-01-01T12:00:00Z"),
        completeImpl: async () => ({
          text: JSON.stringify({
            descriptions: ["Build faster blogs without heavy plugins."],
          }),
          promptTokens: 200,
          completionTokens: 50,
          provider: "openai_compatible",
          model: "gpt-4o-mini",
        }),
      },
    );

    expect(result.usage.estimatedCostMicrousd).toBe(60); // 200*0.15 + 50*0.60 = 60
    expect(result.quota.usedRequests).toBe(2);
    expect(result.quota.usedMicrousd).toBe(160);
    expect(inserted).toEqual([
      {
        siteId: SITE_ID,
        userId: USER_ID,
        feature: "meta_description",
        provider: "openai_compatible",
        model: "gpt-4o-mini",
        status: "succeeded",
        promptTokens: 200,
        completionTokens: 50,
        estimatedCostMicrousd: 60,
      },
    ]);
  });

  it("logs failed status and throws 502 when model output is invalid JSON", async () => {
    const { db, inserted } = createMockDb({});

    let caught: unknown;
    try {
      await generateAiSuggestion(
        db,
        SITE_ID,
        USER_ID,
        { feature: "title_ideas", topic: "Speed" },
        {
          env: CONFIGURED_ENV,
          completeImpl: async () => ({
            text: "not json at all",
            promptTokens: 100,
            completionTokens: 10,
            provider: "openai_compatible",
            model: "gpt-4o-mini",
          }),
        },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(HttpError);
    expect((caught as HttpError).status).toBe(502);
    expect(inserted).toEqual([
      expect.objectContaining({
        siteId: SITE_ID,
        userId: USER_ID,
        status: "failed",
        promptTokens: 100,
        completionTokens: 10,
      }),
    ]);
  });
});
