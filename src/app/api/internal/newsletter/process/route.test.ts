import { beforeEach, describe, expect, it, vi } from "vitest";

const { getEnvMock, processMock } = vi.hoisted(() => ({
  getEnvMock: vi.fn(),
  processMock: vi.fn(),
}));

vi.mock("@/db", () => ({ getDb: () => ({}) }));
vi.mock("@/env", () => ({ getEnv: getEnvMock }));
vi.mock("@/lib/newsletter/repository", () => ({
  processPendingNewsletterDeliveries: processMock,
}));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/internal/newsletter/process", () => {
  it("returns 503 when CRON_SECRET is unset", async () => {
    getEnvMock.mockReturnValueOnce({ CRON_SECRET: undefined });
    const res = await POST(
      new Request("http://localhost:3000/api/internal/newsletter/process", {
        method: "POST",
      }),
    );
    expect(res.status).toBe(503);
    expect(processMock).not.toHaveBeenCalled();
  });

  it("rejects missing or invalid bearer token with 401", async () => {
    getEnvMock.mockReturnValue({ CRON_SECRET: "s".repeat(24) });
    const res = await POST(
      new Request("http://localhost:3000/api/internal/newsletter/process", {
        method: "POST",
        headers: { authorization: "Bearer wrong-secret" },
      }),
    );
    expect(res.status).toBe(401);
    expect(processMock).not.toHaveBeenCalled();
  });

  it("drains pending deliveries when authorized", async () => {
    const secret = "s".repeat(24);
    getEnvMock.mockReturnValue({ CRON_SECRET: secret });
    processMock.mockResolvedValueOnce({ claimed: 2, sent: 2, failed: 0 });

    const res = await POST(
      new Request("http://localhost:3000/api/internal/newsletter/process", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}` },
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ claimed: 2, sent: 2, failed: 0 });
  });
});
