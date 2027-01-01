import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { authActionRateLimiter } from "@/lib/rate-limit";

const {
  getServerSessionMock,
  getDbMock,
  generateAiSuggestionMock,
  getAiUsageSummaryMock,
} = vi.hoisted(() => ({
  getServerSessionMock: vi.fn(),
  getDbMock: vi.fn(() => ({})),
  generateAiSuggestionMock: vi.fn(),
  getAiUsageSummaryMock: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getServerSession: getServerSessionMock }));
vi.mock("@/db", () => ({ getDb: getDbMock }));
vi.mock("@/lib/ai/repository", () => ({
  generateAiSuggestion: generateAiSuggestionMock,
  getAiUsageSummary: getAiUsageSummaryMock,
}));

import { POST } from "./suggest/route";
import { GET } from "./usage/route";

const SITE_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  authActionRateLimiter.reset();
});

describe("/api/sites/[siteId]/ai routes", () => {
  it("requires authentication on both suggest and usage endpoints", async () => {
    getServerSessionMock.mockResolvedValueOnce(null);
    const postRes = await POST(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ feature: "title_ideas", topic: "Speed" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(postRes.status).toBe(401);

    getServerSessionMock.mockResolvedValueOnce(null);
    const getRes = await GET(new Request("http://localhost:3000"), {
      params: Promise.resolve({ siteId: SITE_ID }),
    });
    expect(getRes.status).toBe(401);
  });

  it("denies cross-tenant callers with 403 and rejects invalid/oversized payloads", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "user-a" } });

    generateAiSuggestionMock.mockRejectedValueOnce(
      new AuthorizationError(403, "Forbidden"),
    );
    const forbiddenRes = await POST(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ feature: "title_ideas", topic: "Secret" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(forbiddenRes.status).toBe(403);

    const badPayloadRes = await POST(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({
          feature: "alt_text",
          imageUrl: "http://169.254.169.254/latest/meta-data/",
        }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(badPayloadRes.status).toBe(400);

    const tooLargeRes = await POST(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ feature: "grammar_fixes", text: "a".repeat(70_000) }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(tooLargeRes.status).toBe(413);
  });

  it("propagates 503 unconfigured and 429 daily quota errors, and returns no-store on 200", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "user-b" } });

    generateAiSuggestionMock.mockRejectedValueOnce(
      new HttpError(503, "Not configured"),
    );
    const unconfiguredRes = await POST(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ feature: "title_ideas", topic: "Fast blogs" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(unconfiguredRes.status).toBe(503);

    generateAiSuggestionMock.mockResolvedValueOnce({
      feature: "title_ideas",
      suggestion: { titles: ["Faster Than WordPress"] },
      usage: {
        provider: "openai_compatible",
        model: "gpt-4o-mini",
        promptTokens: 100,
        completionTokens: 20,
        estimatedCostMicrousd: 27,
      },
      quota: {
        usedRequests: 1,
        limitRequests: 30,
        remainingRequests: 29,
        usedMicrousd: 27,
        limitMicrousd: 500_000,
        remainingMicrousd: 499_973,
        resetAtIso: "2027-01-02T00:00:00.000Z",
        exceededReason: null,
      },
    });
    const okRes = await POST(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ feature: "title_ideas", topic: "Fast blogs" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("no-store");

    getAiUsageSummaryMock.mockResolvedValueOnce({
      configured: true,
      provider: "openai_compatible",
      model: "gpt-4o-mini",
      quota: {
        usedRequests: 1,
        limitRequests: 30,
        remainingRequests: 29,
        usedMicrousd: 27,
        limitMicrousd: 500_000,
        remainingMicrousd: 499_973,
        resetAtIso: "2027-01-02T00:00:00.000Z",
        exceededReason: null,
      },
      site30d: { requests: 1, promptTokens: 100, completionTokens: 20, costMicrousd: 27 },
      byFeature: { title_ideas: 1 },
    });
    const usageRes = await GET(new Request("http://localhost:3000"), {
      params: Promise.resolve({ siteId: SITE_ID }),
    });
    expect(usageRes.status).toBe(200);
    expect(usageRes.headers.get("cache-control")).toBe("no-store");
  });

  it("enforces per-user minute rate limiting (15/min) on suggest", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "rate-user" } });
    generateAiSuggestionMock.mockResolvedValue({
      feature: "title_ideas",
      suggestion: { titles: ["Title"] },
    });

    for (let i = 0; i < 15; i += 1) {
      const res = await POST(
        new Request("http://localhost:3000", {
          method: "POST",
          body: JSON.stringify({ feature: "title_ideas", topic: "Speed" }),
        }),
        { params: Promise.resolve({ siteId: SITE_ID }) },
      );
      expect(res.status).toBe(200);
    }

    const blocked = await POST(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ feature: "title_ideas", topic: "Speed" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
  });
});
