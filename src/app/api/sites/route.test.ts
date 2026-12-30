import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/lib/authz";

const {
  getServerSessionMock,
  getDbMock,
  listUserSitesMock,
  createSiteWithOwnerMock,
  getSiteDetailsForMemberMock,
  updateSiteSettingsMock,
  deleteSiteWithConfirmationMock,
  createSiteInvitationMock,
} = vi.hoisted(() => ({
  getServerSessionMock: vi.fn(),
  getDbMock: vi.fn(() => ({})),
  listUserSitesMock: vi.fn(),
  createSiteWithOwnerMock: vi.fn(),
  getSiteDetailsForMemberMock: vi.fn(),
  updateSiteSettingsMock: vi.fn(),
  deleteSiteWithConfirmationMock: vi.fn(),
  createSiteInvitationMock: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getServerSession: getServerSessionMock,
}));
vi.mock("@/db", () => ({
  getDb: getDbMock,
}));
vi.mock("@/env", () => ({
  getEnv: () => ({ APP_URL: "http://localhost:3000" }),
}));
vi.mock("@/lib/email", () => ({
  sendTransactionalEmail: vi.fn(async () => undefined),
}));
vi.mock("@/lib/sites/repository", () => ({
  listUserSites: listUserSitesMock,
  createSiteWithOwner: createSiteWithOwnerMock,
  getSiteDetailsForMember: getSiteDetailsForMemberMock,
  updateSiteSettings: updateSiteSettingsMock,
  deleteSiteWithConfirmation: deleteSiteWithConfirmationMock,
  createSiteInvitation: createSiteInvitationMock,
}));

import { POST as invitePost } from "./[siteId]/invitations/route";
import { DELETE as siteDelete, GET as siteGet, PATCH as sitePatch } from "./[siteId]/route";
import { GET as sitesGet, POST as sitesPost } from "./route";

const SITE_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("/api/sites routes", () => {
  it("returns 401 when unauthenticated on GET and POST", async () => {
    getServerSessionMock.mockResolvedValue(null);
    listUserSitesMock.mockRejectedValueOnce(
      new AuthorizationError(401, "Authentication required"),
    );

    const getRes = await sitesGet();
    expect(getRes.status).toBe(401);

    const postRes = await sitesPost(
      new Request("http://localhost:3000/api/sites", {
        method: "POST",
        body: JSON.stringify({ name: "Test", slug: "test-site" }),
      }),
    );
    expect(postRes.status).toBe(401);
    expect(createSiteWithOwnerMock).not.toHaveBeenCalled();
  });

  it("rejects reserved slugs and unexpected fields with 400", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "user-1" } });

    const reservedRes = await sitesPost(
      new Request("http://localhost:3000/api/sites", {
        method: "POST",
        body: JSON.stringify({ name: "Admin", slug: "admin" }),
      }),
    );
    expect(reservedRes.status).toBe(400);

    const massAssignRes = await sitesPost(
      new Request("http://localhost:3000/api/sites", {
        method: "POST",
        body: JSON.stringify({
          name: "Good",
          slug: "good-site",
          ownerId: "attacker",
        }),
      }),
    );
    expect(massAssignRes.status).toBe(400);
    expect(createSiteWithOwnerMock).not.toHaveBeenCalled();
  });

  it("creates a site when authenticated and input is valid", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "user-1" } });
    createSiteWithOwnerMock.mockResolvedValueOnce({
      id: SITE_ID,
      name: "Craft",
      slug: "craft-notes",
      role: "owner",
    });

    const res = await sitesPost(
      new Request("http://localhost:3000/api/sites", {
        method: "POST",
        body: JSON.stringify({ name: "Craft", slug: "craft-notes" }),
      }),
    );
    expect(res.status).toBe(201);
    expect(createSiteWithOwnerMock).toHaveBeenCalledWith(expect.anything(), "user-1", {
      name: "Craft",
      slug: "craft-notes",
    });
  });
});

describe("/api/sites/[siteId] routes", () => {
  it("returns 400 on invalid UUID siteId", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "user-1" } });
    const res = await siteGet(new Request("http://localhost:3000"), {
      params: Promise.resolve({ siteId: "not-a-uuid" }),
    });
    expect(res.status).toBe(400);
  });

  it("returns 403 when repository denies cross-tenant access", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "user-other" } });
    getSiteDetailsForMemberMock.mockRejectedValueOnce(
      new AuthorizationError(403, "Forbidden"),
    );

    const res = await siteGet(new Request("http://localhost:3000"), {
      params: Promise.resolve({ siteId: SITE_ID }),
    });
    expect(res.status).toBe(403);
  });

  it("validates PATCH body and DELETE confirmSlug", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "owner-1" } });

    const badPatch = await sitePatch(
      new Request("http://localhost:3000", {
        method: "PATCH",
        body: JSON.stringify({ accentColor: "not-hex" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(badPatch.status).toBe(400);
    expect(updateSiteSettingsMock).not.toHaveBeenCalled();

    const badDelete = await siteDelete(
      new Request("http://localhost:3000", {
        method: "DELETE",
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(badDelete.status).toBe(400);
    expect(deleteSiteWithConfirmationMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/sites/[siteId]/invitations", () => {
  it("rejects inviting owner role with 400 and forwards valid invite", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "owner-1" } });

    const badRes = await invitePost(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ email: "a@example.com", role: "owner" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(badRes.status).toBe(400);
    expect(createSiteInvitationMock).not.toHaveBeenCalled();

    createSiteInvitationMock.mockResolvedValueOnce({
      id: "inv-1",
      email: "a@example.com",
      role: "editor",
      status: "pending",
    });

    const okRes = await invitePost(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ email: "a@example.com", role: "editor" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(okRes.status).toBe(201);
  });
});
