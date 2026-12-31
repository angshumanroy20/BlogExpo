import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/lib/authz";

const {
  getDbMock,
  getServerSessionMock,
  listSiteCommentsForModerationMock,
  moderateSiteCommentMock,
  revalidateSitePublicCacheMock,
} = vi.hoisted(() => ({
  getDbMock: vi.fn(() => ({})),
  getServerSessionMock: vi.fn(),
  listSiteCommentsForModerationMock: vi.fn(),
  moderateSiteCommentMock: vi.fn(),
  revalidateSitePublicCacheMock: vi.fn(),
}));

vi.mock("@/db", () => ({ getDb: getDbMock }));
vi.mock("@/lib/auth", () => ({ getServerSession: getServerSessionMock }));
vi.mock("@/lib/comments/repository", () => ({
  listSiteCommentsForModeration: listSiteCommentsForModerationMock,
  moderateSiteComment: moderateSiteCommentMock,
}));
vi.mock("@/lib/public/revalidate", () => ({
  revalidateSitePublicCache: revalidateSitePublicCacheMock,
}));

import { PATCH } from "./[commentId]/route";
import { GET } from "./route";

const SITE_ID = "11111111-1111-4111-8111-111111111111";
const COMMENT_ID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("/api/sites/[siteId]/comments routes", () => {
  it("returns 401 when unauthenticated on PATCH", async () => {
    getServerSessionMock.mockResolvedValueOnce(null);
    const res = await PATCH(
      new Request("http://localhost:3000", {
        method: "PATCH",
        body: JSON.stringify({ action: "approve" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID, commentId: COMMENT_ID }) },
    );
    expect(res.status).toBe(401);
    expect(moderateSiteCommentMock).not.toHaveBeenCalled();
  });

  it("propagates 403 for authors or cross-tenant moderators", async () => {
    getServerSessionMock.mockResolvedValueOnce({ user: { id: "author-1" } });
    listSiteCommentsForModerationMock.mockRejectedValueOnce(
      new AuthorizationError(403, "Forbidden"),
    );
    const getRes = await GET(
      new Request("http://localhost:3000?status=pending"),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(getRes.status).toBe(403);

    getServerSessionMock.mockResolvedValueOnce({ user: { id: "other-site" } });
    moderateSiteCommentMock.mockRejectedValueOnce(
      new AuthorizationError(403, "Forbidden"),
    );
    const patchRes = await PATCH(
      new Request("http://localhost:3000", {
        method: "PATCH",
        body: JSON.stringify({ action: "spam" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID, commentId: COMMENT_ID }) },
    );
    expect(patchRes.status).toBe(403);
    expect(revalidateSitePublicCacheMock).not.toHaveBeenCalled();
  });

  it("lists moderation queue and revalidates post cache on approve", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "editor-1" } });
    listSiteCommentsForModerationMock.mockResolvedValueOnce({
      items: [],
      counts: { pending: 1, approved: 2, spam: 0 },
    });

    const getRes = await GET(
      new Request("http://localhost:3000?status=pending"),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(getRes.status).toBe(200);
    expect(listSiteCommentsForModerationMock).toHaveBeenCalledWith(
      expect.anything(),
      SITE_ID,
      "editor-1",
      "pending",
    );

    moderateSiteCommentMock.mockResolvedValueOnce({
      commentId: COMMENT_ID,
      status: "approved",
      postSlug: "faster-blog-without-plugins",
    });
    const patchRes = await PATCH(
      new Request("http://localhost:3000", {
        method: "PATCH",
        body: JSON.stringify({ action: "approve" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID, commentId: COMMENT_ID }) },
    );
    expect(patchRes.status).toBe(200);
    expect(revalidateSitePublicCacheMock).toHaveBeenCalledWith(SITE_ID, {
      postSlugs: ["faster-blog-without-plugins"],
    });
  });
});
