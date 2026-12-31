import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyRazorpayWebhookSignature } from "./razorpay";
import { formatMembershipPrice, upsertMembershipPlanSchema } from "./validation";

function signPayload(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

describe("Razorpay webhook signature verification & plan validation", () => {
  const secret = "rzp_wh_test_secret";
  const body = JSON.stringify({ event: "subscription.activated", payload: {} });

  it("accepts exact HMAC-SHA256 hex signature", () => {
    const sig = signPayload(body, secret);
    expect(verifyRazorpayWebhookSignature(body, sig, secret)).toEqual({
      valid: true,
    });
  });

  it("rejects missing, malformed, and tampered payloads", () => {
    expect(verifyRazorpayWebhookSignature(body, null, secret)).toEqual({
      valid: false,
      reason: "missing_header",
    });
    expect(verifyRazorpayWebhookSignature(body, "not-hex", secret)).toEqual({
      valid: false,
      reason: "malformed_header",
    });
    const valid = signPayload(body, secret);
    expect(verifyRazorpayWebhookSignature(`${body} `, valid, secret)).toEqual({
      valid: false,
      reason: "mismatch",
    });
  });

  it("supports INR and international currencies and rejects mass assignment", () => {
    expect(
      upsertMembershipPlanSchema.safeParse({
        name: "Supporter",
        priceCents: 29900,
        currency: "inr",
        interval: "month",
        isActive: true,
      }).success,
    ).toBe(true);

    expect(
      upsertMembershipPlanSchema.safeParse({
        name: "Global",
        priceCents: 700,
        currency: "usd",
        interval: "month",
        razorpayPlanId: "plan_AbC123",
      }).success,
    ).toBe(true);

    expect(
      upsertMembershipPlanSchema.safeParse({
        name: "Bad",
        priceCents: 29900,
        currency: "inr",
        interval: "month",
        razorpayPlanId: "bad_id",
      }).success,
    ).toBe(false);

    expect(
      upsertMembershipPlanSchema.safeParse({
        name: "Free",
        priceCents: 0,
        currency: "inr",
        interval: "month",
      }).success,
    ).toBe(false);

    expect(formatMembershipPrice(29900, "inr", "month")).toBe("₹299.00/month");
    expect(formatMembershipPrice(700, "usd", "month")).toBe("$7.00/month");
  });
});
