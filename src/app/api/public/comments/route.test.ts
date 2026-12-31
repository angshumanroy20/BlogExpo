import { beforeEach, describe, expect, it, vi } from "vitest";
import { authActionRateLimiter } from "@/lib/rate-limit";

const {
  getDbMock,
  getEnvMock,
  getServerSessionMock,
  submitPublicCommentMock,
  resolveVerifiedSiteSlugByHostnameMock,
  revalidateSitePublicCacheMock,
} = vi.hoisted(() => ({
  getDbMock: vi.fn(() => ({})),
  getEnvMock: vi.fn(() => ({ ROOT_DOMAIN: "blogexpo.app" })),
  getServerSessionMock: vi.fn(),
  submitPublicCommentMock: vi.fn(),
  resolveVerifiedSiteSlugByHostnameMock: vi.fn(),
  revalidateSitePublicCacheMock: vi.fn(),
}));

vi.mock("@/db", () => ({ getDb: getDbMock }));
vi.mock("@/env", () => ({ getEnv: getEnvMock }));
vi.mock("@/lib/auth", () => ({ getServerSession: getServerSessionMock }));
vi.mock("@/lib/comments/repository", () => ({
  submitPublicComment: submitPublicCommentMock,
}));
vi.mock("@/lib/domains/repository", () => ({
  resolveVerifiedSiteSlugByHostname: resolveVerifiedSiteSlugByHostnameMock,
}));
vi.mock("@/lib/public/revalidate", () => ({
  revalidateSitePublicCache: revalidateSitePublicCacheMock,
}));

import { POST } from "./route";

const SITE_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  authActionRateLimiter.reset();
});

describe("POST /api/public/comments", () => {
  it("returns 404 when host does not resolve to a site", async () => {
    resolveVerifiedSiteSlugByHostnameMock.mockResolvedValueOnce(null);
    const res = await POST(
      new Request("http://unknown.example.com/api/public/comments", {
        method: "POST",
        headers: { host: "unknown.example.com" },
        body: JSON.stringify({
          postSlug: "hello",
          authorName: "Reader",
          body: "Hi there",
        }),
      }),
    );
    expect(res.status).toBe(404);
    expect(submitPublicCommentMock).not.toHaveBeenCalled();
  });

  it("hides spam classification behind generic moderation response", async () => {
    getServerSessionMock.mockResolvedValueOnce(null);
    submitPublicCommentMock.mockResolvedValueOnce({
      id: "comment-1",
      siteId: SITE_ID,
      postSlug: "faster-blog",
      status: "spam",
    });

    const res = await POST(
      new Request("http://acme-notes.blogexpo.app/api/public/comments", {
        method: "POST",
        headers: { host: "acme-notes.blogexpo.app" },
        body: JSON.stringify({
          postSlug: "faster-blog",
          authorName: "Bot",
          body: "Spammy text",
          website: "https://bot.example",
        }),
      }),
    );
    expect(res.status).toBe(201);
    const json = (await res.json()) as { status: string; message: string };
    expect(json.status).toBe("pending");
    expect(json.message.toLowerCase()).not.toContain("spam");
    expect(revalidateSitePublicCacheMock).not.toHaveBeenCalled();
  });

  it("revalidates public post cache when an editor comment is auto-approved", async () => {
    getServerSessionMock.mockResolvedValueOnce({ user: { id: "editor-1" } });
    submitPublicCommentMock.mockResolvedValueOnce({
      id: "comment-2",
      siteId: SITE_ID,
      postSlug: "faster-blog",
      status: "approved",
    });

    const res = await POST(
      new Request("http://acme-notes.blogexpo.app/api/public/comments", {
        method: "POST",
        headers: { host: "acme-notes.blogexpo.app" },
        body: JSON.stringify({
          postSlug: "faster-blog",
          authorName: "Editor",
          body: "Thanks for the feedback!",
        }),
      }),
    );
    expect(res.status).toBe(201);
    expect(revalidateSitePublicCacheMock).toHaveBeenCalledWith(SITE_ID, {
      postSlugs: ["faster-blog"],
    });
  });

  it("rate limits repeated submissions to the same post with 429", async () => {
    getServerSessionMock.mockResolvedValue(null);
    submitPublicCommentMock.mockResolvedValue({
      id: "comment-3",
      siteId: SITE_ID,
      postSlug: "faster-blog",
      status: "pending",
    });

    const makeReq = () =>
      new Request("http://acme-notes.blogexpo.app/api/public/comments", {
        method: "POST",
        headers: {
          host: "acme-notes.blogexpo.app",
          "x-forwarded-for": "203.0.113.10",
        },
        body: JSON.stringify({
          postSlug: "faster-blog",
          authorName: "Reader",
          body: "Repeated post comment",
        }),
      });

    expect((await POST(makeReq())).status).toBe(201);
    expect((await POST(makeReq())).status).toBe(201);
    const limited = await POST(makeReq());
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBeTruthy();
  });
});
