import { beforeEach, describe, expect, it, vi } from "vitest";
import { authActionRateLimiter } from "@/lib/rate-limit";

const { resolveSiteMock, requestSubMock } = vi.hoisted(() => ({
  resolveSiteMock: vi.fn(),
  requestSubMock: vi.fn(),
}));

vi.mock("@/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/public/resolve-request-site", () => ({
  resolvePublicSiteSlugFromRequest: resolveSiteMock,
}));
vi.mock("@/lib/newsletter/repository", () => ({
  requestSiteSubscription: requestSubMock,
}));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  authActionRateLimiter.reset();
});

describe("POST /api/public/subscribe", () => {
  it("returns 404 when host does not map to a site", async () => {
    resolveSiteMock.mockResolvedValueOnce(null);
    const res = await POST(
      new Request("http://unknown.example/api/public/subscribe", {
        method: "POST",
        body: JSON.stringify({ email: "reader@example.com" }),
      }),
    );
    expect(res.status).toBe(404);
    expect(requestSubMock).not.toHaveBeenCalled();
  });

  it("validates email and returns generic double opt-in confirmation message", async () => {
    resolveSiteMock.mockResolvedValue("acme-notes");
    const bad = await POST(
      new Request("http://acme-notes.localhost:3000/api/public/subscribe", {
        method: "POST",
        body: JSON.stringify({ email: "not-an-email" }),
      }),
    );
    expect(bad.status).toBe(400);

    requestSubMock.mockResolvedValueOnce({ status: "pending_confirmation" });
    const ok = await POST(
      new Request("http://acme-notes.localhost:3000/api/public/subscribe", {
        method: "POST",
        body: JSON.stringify({ email: "reader@example.com", name: "Sam" }),
      }),
    );
    expect(ok.status).toBe(201);
    const json = (await ok.json()) as { status: string; message: string };
    expect(json.status).toBe("pending_confirmation");
    expect(json.message).toMatch(/confirm/i);
  });

  it("rate limits repeated subscribe attempts with 429", async () => {
    resolveSiteMock.mockResolvedValue("acme-notes");
    requestSubMock.mockResolvedValue({ status: "pending_confirmation" });

    const makeReq = () =>
      new Request("http://acme-notes.localhost:3000/api/public/subscribe", {
        method: "POST",
        headers: { "x-forwarded-for": "198.51.100.5" },
        body: JSON.stringify({ email: "reader@example.com" }),
      });

    for (let i = 0; i < 5; i += 1) {
      expect((await POST(makeReq())).status).toBe(201);
    }
    expect((await POST(makeReq())).status).toBe(429);
  });
});
