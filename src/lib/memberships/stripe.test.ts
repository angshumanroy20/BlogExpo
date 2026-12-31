import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyStripeWebhookSignature } from "./stripe";
import { upsertMembershipPlanSchema } from "./validation";

function signPayload(payload: string, secret: string, timestamp: number): string {
  const sig = createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`, "utf8")
    .digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

describe("Stripe webhook signature verification & plan validation", () => {
  const secret = "whsec_test_secret_value";
  const body = JSON.stringify({ id: "evt_123", type: "checkout.session.completed" });
  const now = 1_700_000_000;

  it("accepts valid signature and rotated secondary v1 signature", () => {
    const valid = signPayload(body, secret, now - 30);
    expect(
      verifyStripeWebhookSignature(body, valid, secret, 300, now),
    ).toEqual({ valid: true });

    const rotated = `t=${now},v1=${"0".repeat(64)},v1=${signPayload(body, secret, now).split("v1=")[1]}`;
    expect(
      verifyStripeWebhookSignature(body, rotated, secret, 300, now),
    ).toEqual({ valid: true });
  });

  it("rejects missing, malformed, expired, and tampered payloads", () => {
    expect(verifyStripeWebhookSignature(body, null, secret, 300, now).valid).toBe(false);
    expect(verifyStripeWebhookSignature(body, "bad-header", secret, 300, now)).toEqual({
      valid: false,
      reason: "malformed_header",
    });

    const stale = signPayload(body, secret, now - 301);
    expect(verifyStripeWebhookSignature(body, stale, secret, 300, now)).toEqual({
      valid: false,
      reason: "expired",
    });

    const validHeader = signPayload(body, secret, now);
    expect(
      verifyStripeWebhookSignature(`${body} `, validHeader, secret, 300, now),
    ).toEqual({ valid: false, reason: "mismatch" });
  });

  it("validates membership plan schema strictly", () => {
    expect(
      upsertMembershipPlanSchema.safeParse({
        name: "Supporter",
        priceCents: 700,
        currency: "usd",
        interval: "month",
        isActive: true,
      }).success,
    ).toBe(true);

    expect(
      upsertMembershipPlanSchema.safeParse({
        name: "Free",
        priceCents: 0,
        currency: "usd",
        interval: "month",
      }).success,
    ).toBe(false);

    expect(
      upsertMembershipPlanSchema.safeParse({
        name: "Supporter",
        priceCents: 700,
        currency: "usd",
        interval: "month",
        stripeProductId: "mass_assigned",
      }).success,
    ).toBe(false);
  });
});
