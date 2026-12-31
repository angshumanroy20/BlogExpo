import { beforeEach, describe, expect, it, vi } from "vitest";

const { resolveSiteMock, unsubMock } = vi.hoisted(() => ({
  resolveSiteMock: vi.fn(),
  unsubMock: vi.fn(),
}));

vi.mock("@/db", () => ({ getDb: () => ({}) }));
vi.mock("@/env", () => ({
  getEnv: () => ({
    ROOT_DOMAIN: "localhost:3000",
    APP_URL: "http://localhost:3000",
  }),
}));
vi.mock("@/lib/public/resolve-request-site", () => ({
  resolvePublicSiteSlugFromRequest: resolveSiteMock,
}));
vi.mock("@/lib/newsletter/repository", () => ({
  unsubscribeFromSiteNewsletter: unsubMock,
}));

import { GET, POST } from "./route";

const VALID_TOKEN = "a".repeat(32);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("/api/public/unsubscribe", () => {
  it("supports RFC 8058 one-click POST unsubscribe", async () => {
    resolveSiteMock.mockResolvedValue("acme-notes");
    unsubMock.mockResolvedValueOnce(true);

    const okRes = await POST(
      new Request(
        `http://acme-notes.localhost:3000/api/public/unsubscribe?token=${VALID_TOKEN}`,
        { method: "POST" },
      ),
    );
    expect(okRes.status).toBe(200);
    expect(unsubMock).toHaveBeenCalledWith(expect.anything(), {
      siteSlug: "acme-notes",
      token: VALID_TOKEN,
    });

    const badTokenRes = await POST(
      new Request(
        "http://acme-notes.localhost:3000/api/public/unsubscribe?token=short",
        { method: "POST" },
      ),
    );
    expect(badTokenRes.status).toBe(400);
  });

  it("redirects GET requests to confirmation or invalid status page", async () => {
    resolveSiteMock.mockResolvedValue("acme-notes");
    unsubMock.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const okRedirect = await GET(
      new Request(
        `http://acme-notes.localhost:3000/api/public/unsubscribe?token=${VALID_TOKEN}`,
      ),
    );
    expect(okRedirect.status).toBe(307);
    expect(okRedirect.headers.get("location")).toBe(
      "http://acme-notes.localhost:3000/subscribe?status=unsubscribed",
    );

    const badRedirect = await GET(
      new Request(
        `http://acme-notes.localhost:3000/api/public/unsubscribe?token=${VALID_TOKEN}`,
      ),
    );
    expect(badRedirect.headers.get("location")).toBe(
      "http://acme-notes.localhost:3000/subscribe?status=invalid",
    );
  });
});
