import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getDbMock,
  getEnvMock,
  resolveVerifiedSiteSlugByHostnameMock,
  getCachedPublicSiteMock,
  searchPublicSitePostsMock,
} = vi.hoisted(() => ({
  getDbMock: vi.fn(() => ({})),
  getEnvMock: vi.fn(() => ({ ROOT_DOMAIN: "blogexpo.app" })),
  resolveVerifiedSiteSlugByHostnameMock: vi.fn(),
  getCachedPublicSiteMock: vi.fn(),
  searchPublicSitePostsMock: vi.fn(),
}));

vi.mock("@/db", () => ({ getDb: getDbMock }));
vi.mock("@/env", () => ({ getEnv: getEnvMock }));
vi.mock("@/lib/domains/repository", () => ({
  resolveVerifiedSiteSlugByHostname: resolveVerifiedSiteSlugByHostnameMock,
}));
vi.mock("@/lib/public/queries", () => ({
  getCachedPublicSite: getCachedPublicSiteMock,
}));
vi.mock("@/lib/search/repository", async () => {
  const { z } = await import("zod");
  return {
    searchQuerySchema: z
      .object({
        q: z.string().trim().max(120).default(""),
        limit: z.coerce.number().int().min(1).max(30).default(20),
      })
      .strict(),
    searchPublicSitePosts: searchPublicSitePostsMock,
  };
});

import { GET } from "./route";

const SITE_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/public/search", () => {
  it("returns 404 when host does not map to a site", async () => {
    resolveVerifiedSiteSlugByHostnameMock.mockResolvedValueOnce(null);
    const res = await GET(
      new Request("http://missing.example.com/api/public/search?q=nextjs", {
        headers: { host: "missing.example.com" },
      }),
    );
    expect(res.status).toBe(404);
    expect(searchPublicSitePostsMock).not.toHaveBeenCalled();
  });

  it("rejects overly long queries with 400", async () => {
    getCachedPublicSiteMock.mockResolvedValueOnce({ id: SITE_ID });
    const tooLong = "a".repeat(121);
    const res = await GET(
      new Request(
        `http://acme-notes.blogexpo.app/api/public/search?q=${tooLong}`,
        { headers: { host: "acme-notes.blogexpo.app" } },
      ),
    );
    expect(res.status).toBe(400);
    expect(searchPublicSitePostsMock).not.toHaveBeenCalled();
  });

  it("scopes public search strictly to the resolved site_id", async () => {
    getCachedPublicSiteMock.mockResolvedValueOnce({ id: SITE_ID });
    searchPublicSitePostsMock.mockResolvedValueOnce([
      {
        id: "p1",
        title: "Why we built a faster blog without plugins",
        slug: "faster-blog-without-plugins",
      },
    ]);

    const res = await GET(
      new Request(
        "http://acme-notes.blogexpo.app/api/public/search?q=plugins&limit=10",
        { headers: { host: "acme-notes.blogexpo.app" } },
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=30");
    expect(searchPublicSitePostsMock).toHaveBeenCalledWith(
      expect.anything(),
      SITE_ID,
      "plugins",
      10,
    );
  });
});
