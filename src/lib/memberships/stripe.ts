import { createHmac, timingSafeEqual } from "node:crypto";

export interface VerifiedSignatureResult {
  valid: boolean;
  reason?: "missing_header" | "malformed_header" | "expired" | "mismatch";
}

/**
 * Verifies Stripe's `Stripe-Signature` header (`t=<ts>,v1=<hex>...`) against
 * the raw request body using HMAC-SHA256, replay-window checking, and
 * constant-time digest comparison (zero SDK dependencies).
 */
export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  webhookSecret: string,
  toleranceSeconds = 300,
  nowUnixSeconds: number = Math.floor(Date.now() / 1000),
): VerifiedSignatureResult {
  if (!signatureHeader || !signatureHeader.trim()) {
    return { valid: false, reason: "missing_header" };
  }

  let timestamp: number | null = null;
  const signatures: string[] = [];

  for (const part of signatureHeader.split(",")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (key === "t" && /^\d+$/.test(val)) {
      timestamp = Number.parseInt(val, 10);
    } else if (key === "v1" && /^[0-9a-fA-F]{64}$/.test(val)) {
      signatures.push(val.toLowerCase());
    }
  }

  if (timestamp === null || signatures.length === 0) {
    return { valid: false, reason: "malformed_header" };
  }

  if (Math.abs(nowUnixSeconds - timestamp) > toleranceSeconds) {
    return { valid: false, reason: "expired" };
  }

  const signedPayload = `${timestamp}.${rawBody}`;
  const expected = createHmac("sha256", webhookSecret)
    .update(signedPayload, "utf8")
    .digest();

  for (const candidateHex of signatures) {
    const candidate = Buffer.from(candidateHex, "hex");
    if (
      candidate.length === expected.length &&
      timingSafeEqual(candidate, expected)
    ) {
      return { valid: true };
    }
  }

  return { valid: false, reason: "mismatch" };
}

export interface CreateCheckoutSessionParams {
  secretKey: string;
  siteId: string;
  userId: string;
  userEmail: string;
  planId: string;
  planName: string;
  priceCents: number;
  currency: string;
  interval: "month" | "year";
  stripePriceId?: string | null;
  successUrl: string;
  cancelUrl: string;
  customerId?: string | null;
}

export async function createStripeCheckoutSession(
  params: CreateCheckoutSessionParams,
): Promise<{ id: string; url: string }> {
  const form = new URLSearchParams();
  form.set("mode", "subscription");
  form.set("success_url", params.successUrl);
  form.set("cancel_url", params.cancelUrl);
  form.set("client_reference_id", `${params.siteId}:${params.userId}`);
  form.set("metadata[site_id]", params.siteId);
  form.set("metadata[user_id]", params.userId);
  form.set("metadata[plan_id]", params.planId);
  form.set("subscription_data[metadata][site_id]", params.siteId);
  form.set("subscription_data[metadata][user_id]", params.userId);
  form.set("subscription_data[metadata][plan_id]", params.planId);

  if (params.customerId) {
    form.set("customer", params.customerId);
  } else {
    form.set("customer_email", params.userEmail);
  }

  if (params.stripePriceId) {
    form.set("line_items[0][price]", params.stripePriceId);
    form.set("line_items[0][quantity]", "1");
  } else {
    form.set("line_items[0][quantity]", "1");
    form.set("line_items[0][price_data][currency]", params.currency.toLowerCase());
    form.set(
      "line_items[0][price_data][unit_amount]",
      String(params.priceCents),
    );
    form.set("line_items[0][price_data][recurring][interval]", params.interval);
    form.set("line_items[0][price_data][product_data][name]", params.planName);
  }

  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
    signal: AbortSignal.timeout(8000),
  });

  const payload = (await response.json().catch(() => null)) as {
    id?: string;
    url?: string;
    error?: { message?: string };
  } | null;

  if (!response.ok || !payload?.id || !payload.url) {
    throw new Error(
      payload?.error?.message ??
        `Stripe Checkout creation failed (${response.status})`,
    );
  }

  return { id: payload.id, url: payload.url };
}

export async function createStripePortalSession(params: {
  secretKey: string;
  customerId: string;
  returnUrl: string;
}): Promise<{ url: string }> {
  const form = new URLSearchParams();
  form.set("customer", params.customerId);
  form.set("return_url", params.returnUrl);

  const response = await fetch(
    "https://api.stripe.com/v1/billing_portal/sessions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      signal: AbortSignal.timeout(8000),
    },
  );

  const payload = (await response.json().catch(() => null)) as {
    url?: string;
    error?: { message?: string };
  } | null;

  if (!response.ok || !payload?.url) {
    throw new Error(
      payload?.error?.message ??
        `Stripe Billing Portal failed (${response.status})`,
    );
  }

  return { url: payload.url };
}
