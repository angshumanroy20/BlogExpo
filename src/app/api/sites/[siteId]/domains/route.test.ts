import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/lib/authz";
import { authActionRateLimiter } from "@/lib/rate-limit";

const {
  getServerSessionMock,
  getDbMock,
  getEnvMock,
  listSiteDomainsMock,
  addSiteDomainMock,
  verifySiteDomainMock,
  deleteSiteDomainMock,
} = vi.hoisted(() => ({
  getServerSessionMock: vi.fn(),
  getDbMock: vi.fn(() => ({})),
  getEnvMock: vi.fn(() => ({ ROOT_DOMAIN: "blogexpo.app" })),
  listSiteDomainsMock: vi.fn(),
  addSiteDomainMock: vi.fn(),
  verifySiteDomainMock: vi.fn(),
  deleteSiteDomainMock: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getServerSession: getServerSessionMock }));
vi.mock("@/db", () => ({ getDb: getDbMock }));
vi.mock("@/env", () => ({ getEnv: getEnvMock }));
vi.mock("@/lib/domains/repository", () => ({
  listSiteDomains: listSiteDomainsMock,
  addSiteDomain: addSiteDomainMock,
  verifySiteDomain: verifySiteDomainMock,
  deleteSiteDomain: deleteSiteDomainMock,
}));

import { DELETE } from "./[domainId]/route";
import { POST as verifyPost } from "./[domainId]/verify/route";
import { GET, POST } from "./route";

const SITE_ID = "11111111-1111-4111-8111-111111111111";
const DOMAIN_ID = "44444444-4444-4444-8444-444444444444";

beforeEach(() => {
  vi.clearAllMocks();
  authActionRateLimiter.reset();
});

describe("/api/sites/[siteId]/domains routes", () => {
  it("blocks unauthenticated and invalid hostnames", async () => {
    getServerSessionMock.mockResolvedValueOnce(null);
    const unauthRes = await POST(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ hostname: "blog.example.com" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(unauthRes.status).toBe(401);

    getServerSessionMock.mockResolvedValue({ user: { id: "owner-1" } });
    const platformSubRes = await POST(
      new Request("http://localhost:3000", {
        method: "POST",
        body: JSON.stringify({ hostname: "evil.blogexpo.app" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(platformSubRes.status).toBe(400);
    expect(addSiteDomainMock).not.toHaveBeenCalled();
  });

  it("supports listing, adding, verifying, and cross-tenant 403 deletion", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "owner-1" } });
    listSiteDomainsMock.mockResolvedValueOnce({
      domains: [],
      activeProvider: "manual",
    });
    expect(
      (
        await GET(new Request("http://localhost:3000"), {
          params: Promise.resolve({ siteId: SITE_ID }),
        })
      ).status,
    ).toBe(200);

    addSiteDomainMock.mockResolvedValueOnce({
      id: DOMAIN_ID,
      hostname: "blog.example.com",
      status: "pending_verification",
    });
    expect(
      (
        await POST(
          new Request("http://localhost:3000", {
            method: "POST",
            body: JSON.stringify({ hostname: "blog.example.com" }),
          }),
          { params: Promise.resolve({ siteId: SITE_ID }) },
        )
      ).status,
    ).toBe(201);

    verifySiteDomainMock.mockResolvedValueOnce({
      id: DOMAIN_ID,
      hostname: "blog.example.com",
      status: "verified",
      sslStatus: "manual",
    });
    expect(
      (
        await verifyPost(new Request("http://localhost:3000", { method: "POST" }), {
          params: Promise.resolve({ siteId: SITE_ID, domainId: DOMAIN_ID }),
        })
      ).status,
    ).toBe(200);

    deleteSiteDomainMock.mockRejectedValueOnce(
      new AuthorizationError(403, "Forbidden"),
    );
    expect(
      (
        await DELETE(new Request("http://localhost:3000"), {
          params: Promise.resolve({ siteId: SITE_ID, domainId: DOMAIN_ID }),
        })
      ).status,
    ).toBe(403);
  });
});
