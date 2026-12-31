import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getEnvMock, isStripeConfiguredMock, processEventMock } = vi.hoisted(
  () => ({
    getEnvMock: vi.fn(),
    isStripeConfiguredMock: vi.fn(),
    processEventMock: vi.fn(),
  }),
);

vi.mock("@/db", () => ({ getDb: () => ({}) }));
vi.mock("@/env", () => ({
  getEnv: getEnvMock,
  isStripeConfigured: isStripeConfiguredMock,
}));
vi.mock("@/lib/memberships/repository", () => ({
  processStripeWebhookEvent: processEventMock,
}));

import { POST } from "./route";

const WEBHOOK_SECRET = "whsec_unit_test_secret";

function buildStripeHeader(rawBody: string): string {
  const ts = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", WEBHOOK_SECRET)
    .update(`${ts}.${rawBody}`, "utf8")
    .digest("hex");
  return `t=${ts},v1=${sig}`;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/webhooks/stripe", () => {
  it("returns 503 when Stripe is not configured", async () => {
    getEnvMock.mockReturnValueOnce({});
    isStripeConfiguredMock.mockReturnValueOnce(false);

    const res = await POST(
      new Request("http://localhost:3000/api/webhooks/stripe", {
        method: "POST",
        body: "{}",
      }),
    );
    expect(res.status).toBe(503);
    expect(processEventMock).not.toHaveBeenCalled();
  });

  it("rejects invalid signatures with 400 before touching database", async () => {
    getEnvMock.mockReturnValue({ STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET });
    isStripeConfiguredMock.mockReturnValue(true);

    const res = await POST(
      new Request("http://localhost:3000/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": `t=1,v1=${"a".repeat(64)}` },
        body: JSON.stringify({ id: "evt_1", type: "ping", data: { object: {} } }),
      }),
    );
    expect(res.status).toBe(400);
    expect(processEventMock).not.toHaveBeenCalled();
  });

  it("processes verified events and acknowledges duplicate replays idempotently", async () => {
    getEnvMock.mockReturnValue({ STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET });
    isStripeConfiguredMock.mockReturnValue(true);
    processEventMock
      .mockResolvedValueOnce({ duplicate: false, handled: true })
      .mockResolvedValueOnce({ duplicate: true, handled: false });

    const rawBody = JSON.stringify({
      id: "evt_replay_1",
      type: "checkout.session.completed",
      data: { object: { customer: "cus_123" } },
    });
    const sig = buildStripeHeader(rawBody);

    const first = await POST(
      new Request("http://localhost:3000/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": sig },
        body: rawBody,
      }),
    );
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({
      received: true,
      duplicate: false,
      handled: true,
    });

    const replay = await POST(
      new Request("http://localhost:3000/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": sig },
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
