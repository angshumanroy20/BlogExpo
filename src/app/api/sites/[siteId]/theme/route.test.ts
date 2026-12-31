import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/lib/authz";
import { DEFAULT_THEME_CONFIG } from "@/lib/themes/contract";

const {
  getServerSessionMock,
  getDbMock,
  getSiteThemeConfigMock,
  updateSiteThemeConfigMock,
  revalidateMock,
} = vi.hoisted(() => ({
  getServerSessionMock: vi.fn(),
  getDbMock: vi.fn(() => ({})),
  getSiteThemeConfigMock: vi.fn(),
  updateSiteThemeConfigMock: vi.fn(),
  revalidateMock: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getServerSession: getServerSessionMock }));
vi.mock("@/db", () => ({ getDb: getDbMock }));
vi.mock("@/lib/public/revalidate", () => ({
  revalidateSitePublicCache: revalidateMock,
}));
vi.mock("@/lib/themes/repository", () => ({
  getSiteThemeConfig: getSiteThemeConfigMock,
  updateSiteThemeConfig: updateSiteThemeConfigMock,
}));

import { GET, PATCH } from "./route";

const SITE_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("/api/sites/[siteId]/theme routes", () => {
  it("denies unauthenticated and unauthorized updates", async () => {
    getServerSessionMock.mockResolvedValueOnce(null);
    const unauthRes = await PATCH(
      new Request("http://localhost:3000", {
        method: "PATCH",
        body: JSON.stringify(DEFAULT_THEME_CONFIG),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(unauthRes.status).toBe(401);

    getServerSessionMock.mockResolvedValueOnce({ user: { id: "author-1" } });
    updateSiteThemeConfigMock.mockRejectedValueOnce(
      new AuthorizationError(403, "Forbidden"),
    );
    const forbiddenRes = await PATCH(
      new Request("http://localhost:3000", {
        method: "PATCH",
        body: JSON.stringify(DEFAULT_THEME_CONFIG),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(forbiddenRes.status).toBe(403);
  });

  it("rejects arbitrary code fields and revalidates public cache on valid save", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "owner-1" } });
    const badRes = await PATCH(
      new Request("http://localhost:3000", {
        method: "PATCH",
        body: JSON.stringify({ ...DEFAULT_THEME_CONFIG, script: "alert(1)" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(badRes.status).toBe(400);

    updateSiteThemeConfigMock.mockResolvedValueOnce({
      siteSlug: "acme-notes",
      themeConfig: { ...DEFAULT_THEME_CONFIG, themeId: "magazine" },
    });
    const okRes = await PATCH(
      new Request("http://localhost:3000", {
        method: "PATCH",
        body: JSON.stringify({ ...DEFAULT_THEME_CONFIG, themeId: "magazine" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(okRes.status).toBe(200);
    expect(revalidateMock).toHaveBeenCalledWith(SITE_ID, {
      siteSlug: "acme-notes",
      includePages: true,
    });

    getSiteThemeConfigMock.mockResolvedValueOnce({
      siteId: SITE_ID,
      themeConfig: DEFAULT_THEME_CONFIG,
    });
    const getRes = await GET(new Request("http://localhost:3000"), {
      params: Promise.resolve({ siteId: SITE_ID }),
    });
    expect(getRes.status).toBe(200);
  });
});
