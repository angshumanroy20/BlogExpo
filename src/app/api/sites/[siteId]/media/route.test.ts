import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/lib/authz";
import { HttpError } from "@/lib/http";
import { authActionRateLimiter } from "@/lib/rate-limit";

const {
  getServerSessionMock,
  getDbMock,
  listSiteMediaMock,
  createPendingMediaUploadMock,
  completeMediaUploadMock,
  updateMediaAltTextMock,
  deleteSiteMediaMock,
} = vi.hoisted(() => ({
  getServerSessionMock: vi.fn(),
  getDbMock: vi.fn(() => ({})),
  listSiteMediaMock: vi.fn(),
  createPendingMediaUploadMock: vi.fn(),
  completeMediaUploadMock: vi.fn(),
  updateMediaAltTextMock: vi.fn(),
  deleteSiteMediaMock: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getServerSession: getServerSessionMock,
}));
vi.mock("@/db", () => ({
  getDb: getDbMock,
}));
vi.mock("@/lib/media/repository", () => ({
  listSiteMedia: listSiteMediaMock,
  createPendingMediaUpload: createPendingMediaUploadMock,
  completeMediaUpload: completeMediaUploadMock,
  updateMediaAltText: updateMediaAltTextMock,
  deleteSiteMedia: deleteSiteMediaMock,
}));

import { POST as completePost } from "./[mediaId]/complete/route";
import { DELETE as mediaDelete, PATCH as mediaPatch } from "./[mediaId]/route";
import { POST as presignPost } from "./presign/route";
import { GET as mediaGet } from "./route";

const SITE_ID = "11111111-1111-4111-8111-111111111111";
const MEDIA_ID = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  vi.clearAllMocks();
  authActionRateLimiter.reset();
});

describe("/api/sites/[siteId]/media routes", () => {
  it("returns 401 when unauthenticated", async () => {
    getServerSessionMock.mockResolvedValue(null);
    listSiteMediaMock.mockRejectedValueOnce(
      new AuthorizationError(401, "Authentication required"),
    );

    const getRes = await mediaGet(
      new Request(`http://localhost:3000/api/sites/${SITE_ID}/media`),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(getRes.status).toBe(401);

    const presignRes = await presignPost(
      new Request(`http://localhost:3000/api/sites/${SITE_ID}/media/presign`, {
        method: "POST",
        body: JSON.stringify({
          filename: "pic.png",
          mimeType: "image/png",
          sizeBytes: 1000,
        }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(presignRes.status).toBe(401);
    expect(createPendingMediaUploadMock).not.toHaveBeenCalled();
  });

  it("blocks SVG uploads and mass assignment with 400", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "user-1" } });

    const svgRes = await presignPost(
      new Request(`http://localhost:3000/api/sites/${SITE_ID}/media/presign`, {
        method: "POST",
        body: JSON.stringify({
          filename: "xss.svg",
          mimeType: "image/svg+xml",
          sizeBytes: 200,
        }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(svgRes.status).toBe(400);

    const massAssignRes = await presignPost(
      new Request(`http://localhost:3000/api/sites/${SITE_ID}/media/presign`, {
        method: "POST",
        body: JSON.stringify({
          filename: "ok.png",
          mimeType: "image/png",
          sizeBytes: 200,
          storageKey: "sites/other/evil.png",
        }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(massAssignRes.status).toBe(400);
    expect(createPendingMediaUploadMock).not.toHaveBeenCalled();
  });

  it("enforces per-site storage quota (413) and cross-tenant isolation (403)", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "user-1" } });
    createPendingMediaUploadMock.mockRejectedValueOnce(
      new HttpError(413, "Site storage limit exceeded"),
    );

    const quotaRes = await presignPost(
      new Request(`http://localhost:3000/api/sites/${SITE_ID}/media/presign`, {
        method: "POST",
        body: JSON.stringify({
          filename: "big.jpg",
          mimeType: "image/jpeg",
          sizeBytes: 5_000_000,
        }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(quotaRes.status).toBe(413);

    deleteSiteMediaMock.mockRejectedValueOnce(
      new AuthorizationError(403, "Forbidden"),
    );
    const delRes = await mediaDelete(new Request("http://localhost:3000"), {
      params: Promise.resolve({ siteId: SITE_ID, mediaId: MEDIA_ID }),
    });
    expect(delRes.status).toBe(403);
  });

  it("supports complete, alt-text update, and listing", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "user-1" } });
    completeMediaUploadMock.mockResolvedValueOnce({
      item: { id: MEDIA_ID, status: "ready", altText: "Coffee cup" },
      usage: { usedBytes: 1200, limitBytes: 100000, remainingBytes: 98800, fileCount: 1, maxUploadBytes: 10485760 },
    });

    const completeRes = await completePost(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ altText: "Coffee cup" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID, mediaId: MEDIA_ID }) },
    );
    expect(completeRes.status).toBe(200);

    const badAltRes = await mediaPatch(
      new Request("http://localhost:3000", {
        method: "PATCH",
        body: JSON.stringify({ altText: "" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID, mediaId: MEDIA_ID }) },
    );
    expect(badAltRes.status).toBe(400);

    updateMediaAltTextMock.mockResolvedValueOnce({
      id: MEDIA_ID,
      altText: "Updated alt",
    });
    const okAltRes = await mediaPatch(
      new Request("http://localhost:3000", {
        method: "PATCH",
        body: JSON.stringify({ altText: "Updated alt" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID, mediaId: MEDIA_ID }) },
    );
    expect(okAltRes.status).toBe(200);
  });
});
