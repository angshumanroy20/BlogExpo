import { beforeEach, describe, expect, it, vi } from "vitest";
import { authActionRateLimiter } from "@/lib/rate-limit";

const { resolveSiteMock, getSiteMock, recordMock } = vi.hoisted(() => ({
  resolveSiteMock: vi.fn(),
  getSiteMock: vi.fn(),
  recordMock: vi.fn(),
}));

vi.mock("@/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/public/resolve-request-site", () => ({
  resolvePublicSiteSlugFromRequest: resolveSiteMock,
}));
vi.mock("@/lib/public/queries", () => ({
  getCachedPublicSite: getSiteMock,
}));
vi.mock("@/lib/analytics/repository", () => ({
  recordSitePageView: recordMock,
}));

import { POST } from "./route";

const SITE_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  authActionRateLimiter.reset();
});

describe("POST /api/public/analytics/view", () => {
  it("respects DNT and ignores bots without recording", async () => {
    const dntRes = await POST(
      new Request("http://acme-notes.localhost:3000/api/public/analytics/view", {
        method: "POST",
        headers: { dnt: "1" },
        body: JSON.stringify({ path: "/" }),
      }),
    );
    expect(dntRes.status).toBe(204);
    expect(recordMock).not.toHaveBeenCalled();

    const botRes = await POST(
      new Request("http://acme-notes.localhost:3000/api/public/analytics/view", {
        method: "POST",
        headers: { "user-agent": "Chrome-Lighthouse" },
        body: JSON.stringify({ path: "/" }),
      }),
    );
    expect(botRes.status).toBe(204);
    expect(recordMock).not.toHaveBeenCalled();
  });

  it("records aggregated view with stripped referrer hostname and sets zero cookies", async () => {
    resolveSiteMock.mockResolvedValueOnce("acme-notes");
    getSiteMock.mockResolvedValueOnce({ id: SITE_ID });
    recordMock.mockResolvedValueOnce(undefined);

    const res = await POST(
      new Request("http://acme-notes.localhost:3000/api/public/analytics/view", {
        method: "POST",
        headers: {
          host: "acme-notes.localhost:3000",
          "user-agent": "Mozilla/5.0 Firefox/135.0",
        },
        body: JSON.stringify({
          path: "/faster-blog-without-plugins?ref=abc",
          postSlug: "faster-blog-without-plugins",
          referrer: "https://www.google.com/search?q=blogexpo",
        }),
      }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(recordMock).toHaveBeenCalledWith(expect.anything(), {
      siteId: SITE_ID,
      path: "/faster-blog-without-plugins",
      postSlug: "faster-blog-without-plugins",
      referrerHost: "google.com",
    });
  });
});
