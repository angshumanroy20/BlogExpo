import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/lib/authz";
import { HttpError } from "@/lib/http";

const {
  getServerSessionMock,
  getDbMock,
  listSitePostsMock,
  createSitePostMock,
  getSitePostByIdMock,
  updateSitePostMock,
  deleteSitePostMock,
  transitionSitePostStatusMock,
} = vi.hoisted(() => ({
  getServerSessionMock: vi.fn(),
  getDbMock: vi.fn(() => ({})),
  listSitePostsMock: vi.fn(),
  createSitePostMock: vi.fn(),
  getSitePostByIdMock: vi.fn(),
  updateSitePostMock: vi.fn(),
  deleteSitePostMock: vi.fn(),
  transitionSitePostStatusMock: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getServerSession: getServerSessionMock,
}));
vi.mock("@/db", () => ({
  getDb: getDbMock,
}));
vi.mock("@/lib/public/revalidate", () => ({
  revalidateSitePublicCache: vi.fn(),
}));
vi.mock("@/lib/posts/repository", () => ({
  listSitePosts: listSitePostsMock,
  createSitePost: createSitePostMock,
  getSitePostById: getSitePostByIdMock,
  updateSitePost: updateSitePostMock,
  deleteSitePost: deleteSitePostMock,
  transitionSitePostStatus: transitionSitePostStatusMock,
}));

import {
  DELETE as postDelete,
  GET as postGet,
  PATCH as postPatch,
} from "./[postId]/route";
import { POST as statusPost } from "./[postId]/status/route";
import { GET as postsGet, POST as postsPost } from "./route";

const SITE_ID = "11111111-1111-4111-8111-111111111111";
const POST_ID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("/api/sites/[siteId]/posts routes", () => {
  it("returns 401 when unauthenticated", async () => {
    getServerSessionMock.mockResolvedValue(null);
    listSitePostsMock.mockRejectedValueOnce(
      new AuthorizationError(401, "Authentication required"),
    );

    const getRes = await postsGet(
      new Request(`http://localhost:3000/api/sites/${SITE_ID}/posts`),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(getRes.status).toBe(401);

    const postRes = await postsPost(
      new Request(`http://localhost:3000/api/sites/${SITE_ID}/posts`, {
        method: "POST",
        body: JSON.stringify({ title: "Hi" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(postRes.status).toBe(401);
    expect(createSitePostMock).not.toHaveBeenCalled();
  });

  it("rejects unsafe Tiptap JSON and mass-assignment with 400", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "user-1" } });

    const xssRes = await postsPost(
      new Request(`http://localhost:3000/api/sites/${SITE_ID}/posts`, {
        method: "POST",
        body: JSON.stringify({
          title: "Bad link",
          contentJson: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [
                  {
                    type: "text",
                    text: "x",
                    marks: [
                      { type: "link", attrs: { href: "javascript:alert(1)" } },
                    ],
                  },
                ],
              },
            ],
          },
        }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(xssRes.status).toBe(400);

    const massAssignRes = await postsPost(
      new Request(`http://localhost:3000/api/sites/${SITE_ID}/posts`, {
        method: "POST",
        body: JSON.stringify({ title: "Hi", status: "published" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(massAssignRes.status).toBe(400);
    expect(createSitePostMock).not.toHaveBeenCalled();
  });

  it("returns 201 for valid draft creation", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "user-1" } });
    createSitePostMock.mockResolvedValueOnce({
      id: POST_ID,
      siteId: SITE_ID,
      title: "First post",
      status: "draft",
    });

    const res = await postsPost(
      new Request(`http://localhost:3000/api/sites/${SITE_ID}/posts`, {
        method: "POST",
        body: JSON.stringify({ title: "First post" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(res.status).toBe(201);
  });

  it("enforces cross-tenant 403 and optimistic conflict 409", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "user-other" } });
    getSitePostByIdMock.mockRejectedValueOnce(
      new AuthorizationError(403, "Forbidden"),
    );

    const crossTenantRes = await postGet(new Request("http://localhost:3000"), {
      params: Promise.resolve({ siteId: SITE_ID, postId: POST_ID }),
    });
    expect(crossTenantRes.status).toBe(403);

    updateSitePostMock.mockRejectedValueOnce(
      new HttpError(409, "Conflict"),
    );
    const conflictRes = await postPatch(
      new Request("http://localhost:3000", {
        method: "PATCH",
        body: JSON.stringify({ title: "Stale edit" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID, postId: POST_ID }) },
    );
    expect(conflictRes.status).toBe(409);

    deleteSitePostMock.mockRejectedValueOnce(
      new AuthorizationError(403, "Forbidden"),
    );
    const delRes = await postDelete(new Request("http://localhost:3000"), {
      params: Promise.resolve({ siteId: SITE_ID, postId: POST_ID }),
    });
    expect(delRes.status).toBe(403);
  });

  it("returns 403 when author tries to publish", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "author-1" } });
    transitionSitePostStatusMock.mockRejectedValueOnce(
      new AuthorizationError(403, "Forbidden"),
    );

    const res = await statusPost(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ action: "publish" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID, postId: POST_ID }) },
    );
    expect(res.status).toBe(403);
  });

  it("requires scheduledAt when scheduling a post", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "editor-1" } });

    const missingDateRes = await statusPost(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ action: "schedule" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID, postId: POST_ID }) },
    );
    expect(missingDateRes.status).toBe(400);
    expect(transitionSitePostStatusMock).not.toHaveBeenCalled();

    transitionSitePostStatusMock.mockResolvedValueOnce({
      id: POST_ID,
      status: "scheduled",
      scheduledAt: new Date("2027-01-05T10:00:00.000Z"),
      publishedAt: null,
    });
    const okRes = await statusPost(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({
          action: "schedule",
          scheduledAt: "2027-01-05T10:00:00.000Z",
        }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID, postId: POST_ID }) },
    );
    expect(okRes.status).toBe(200);
  });
});
