import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getEnvMock, isRazorpayConfiguredMock, processEventMock } = vi.hoisted(
  () => ({
    getEnvMock: vi.fn(),
    isRazorpayConfiguredMock: vi.fn(),
    processEventMock: vi.fn(),
  }),
);

vi.mock("@/db", () => ({ getDb: () => ({}) }));
vi.mock("@/env", () => ({
  getEnv: getEnvMock,
  isRazorpayConfigured: isRazorpayConfiguredMock,
}));
vi.mock("@/lib/memberships/repository", () => ({
  processRazorpayWebhookEvent: processEventMock,
}));

import { POST } from "./route";

const WEBHOOK_SECRET = "rzp_wh_unit_test_secret";

function sign(rawBody: string): string {
  return createHmac("sha256", WEBHOOK_SECRET)
    .update(rawBody, "utf8")
    .digest("hex");
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/webhooks/razorpay", () => {
  it("returns 503 when Razorpay is not configured", async () => {
    getEnvMock.mockReturnValueOnce({});
    isRazorpayConfiguredMock.mockReturnValueOnce(false);

    const res = await POST(
      new Request("http://localhost:3000/api/webhooks/razorpay", {
        method: "POST",
        body: "{}",
      }),
    );
    expect(res.status).toBe(503);
    expect(processEventMock).not.toHaveBeenCalled();
  });

  it("rejects invalid signatures with 400 before touching database", async () => {
    getEnvMock.mockReturnValue({ RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET });
    isRazorpayConfiguredMock.mockReturnValue(true);

    const res = await POST(
      new Request("http://localhost:3000/api/webhooks/razorpay", {
        method: "POST",
        headers: { "x-razorpay-signature": "a".repeat(64) },
        body: JSON.stringify({ event: "subscription.activated", payload: {} }),
      }),
    );
    expect(res.status).toBe(400);
    expect(processEventMock).not.toHaveBeenCalled();
  });

  it("processes verified events and acknowledges duplicate event IDs with 200", async () => {
    getEnvMock.mockReturnValue({ RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET });
    isRazorpayConfiguredMock.mockReturnValue(true);
    processEventMock
      .mockResolvedValueOnce({ duplicate: false, handled: true })
      .mockResolvedValueOnce({ duplicate: true, handled: false });

    const rawBody = JSON.stringify({
      event: "subscription.activated",
      payload: { subscription: { entity: { id: "sub_123" } } },
    });
    const sig = sign(rawBody);

    const first = await POST(
      new Request("http://localhost:3000/api/webhooks/razorpay", {
        method: "POST",
        headers: {
          "x-razorpay-signature": sig,
          "x-razorpay-event-id": "evt_rzp_1",
        },
        body: rawBody,
      }),
    );
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({
      received: true,
      duplicate: false,
      handled: true,
    });
    expect(processEventMock).toHaveBeenCalledWith(
      expect.anything(),
      "evt_rzp_1",
      expect.objectContaining({ event: "subscription.activated" }),
    );

    const replay = await POST(
      new Request("http://localhost:3000/api/webhooks/razorpay", {
        method: "POST",
        headers: {
          "x-razorpay-signature": sig,
          "x-razorpay-event-id": "evt_rzp_1",
        },
        body: rawBody,
      }),
    );
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({
      received: true,
      duplicate: true,
      handled: false,
    });
  });
});
