import { createHmac, timingSafeEqual } from "node:crypto";

export interface RazorpaySignatureResult {
  valid: boolean;
  reason?: "missing_header" | "malformed_header" | "mismatch";
}

/**
 * Verifies Razorpay's `X-Razorpay-Signature` header (hex HMAC-SHA256 of the
 * exact raw request body using `RAZORPAY_WEBHOOK_SECRET`) in constant time.
 */
export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  webhookSecret: string,
): RazorpaySignatureResult {
  if (!signatureHeader || !signatureHeader.trim()) {
    return { valid: false, reason: "missing_header" };
  }
  const candidateHex = signatureHeader.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(candidateHex)) {
    return { valid: false, reason: "malformed_header" };
  }

  const expected = createHmac("sha256", webhookSecret)
    .update(rawBody, "utf8")
    .digest();
  const candidate = Buffer.from(candidateHex, "hex");

  if (
    candidate.length !== expected.length ||
    !timingSafeEqual(candidate, expected)
  ) {
    return { valid: false, reason: "mismatch" };
  }

  return { valid: true };
}

function buildBasicAuthHeader(keyId: string, keySecret: string): string {
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`, "utf8").toString("base64")}`;
}

export async function createRazorpayPlan(params: {
  keyId: string;
  keySecret: string;
  name: string;
  description?: string | null;
  priceCents: number;
  currency: string;
  interval: "month" | "year";
}): Promise<{ id: string }> {
  const response = await fetch("https://api.razorpay.com/v1/plans", {
    method: "POST",
    headers: {
      Authorization: buildBasicAuthHeader(params.keyId, params.keySecret),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      period: params.interval === "year" ? "yearly" : "monthly",
      interval: 1,
      item: {
        name: params.name.slice(0, 80),
        amount: params.priceCents,
        currency: params.currency.toUpperCase(),
        ...(params.description ? { description: params.description.slice(0, 250) } : {}),
      },
    }),
    signal: AbortSignal.timeout(8000),
  });

  const payload = (await response.json().catch(() => null)) as {
    id?: string;
    error?: { description?: string };
  } | null;

  if (!response.ok || !payload?.id) {
    throw new Error(
      payload?.error?.description ??
        `Razorpay plan creation failed (${response.status})`,
    );
  }

  return { id: payload.id };
}

export async function createRazorpaySubscription(params: {
  keyId: string;
  keySecret: string;
  razorpayPlanId: string;
  siteId: string;
  userId: string;
  planDbId: string;
  interval: "month" | "year";
  userEmail: string;
}): Promise<{ id: string; shortUrl: string }> {
  // 10 years of billing cycles (Razorpay requires an explicit positive total_count).
  const totalCount = params.interval === "year" ? 10 : 120;

  const response = await fetch("https://api.razorpay.com/v1/subscriptions", {
    method: "POST",
    headers: {
      Authorization: buildBasicAuthHeader(params.keyId, params.keySecret),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      plan_id: params.razorpayPlanId,
      total_count: totalCount,
      quantity: 1,
      customer_notify: true,
      notes: {
        site_id: params.siteId,
        user_id: params.userId,
        plan_id: params.planDbId,
        email: params.userEmail,
      },
    }),
    signal: AbortSignal.timeout(8000),
  });

  const payload = (await response.json().catch(() => null)) as {
    id?: string;
    short_url?: string;
    error?: { description?: string };
  } | null;

  if (!response.ok || !payload?.id || !payload.short_url) {
    throw new Error(
      payload?.error?.description ??
        `Razorpay subscription creation failed (${response.status})`,
    );
  }

  return { id: payload.id, shortUrl: payload.short_url };
}

export async function cancelRazorpaySubscription(params: {
  keyId: string;
  keySecret: string;
  subscriptionId: string;
  cancelAtCycleEnd?: boolean;
}): Promise<{ status: string }> {
  const response = await fetch(
    `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(params.subscriptionId)}/cancel`,
    {
      method: "POST",
      headers: {
        Authorization: buildBasicAuthHeader(params.keyId, params.keySecret),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        cancel_at_cycle_end: params.cancelAtCycleEnd === false ? 0 : 1,
      }),
      signal: AbortSignal.timeout(8000),
    },
  );

  const payload = (await response.json().catch(() => null)) as {
    status?: string;
    error?: { description?: string };
  } | null;

  if (!response.ok || !payload?.status) {
    throw new Error(
      payload?.error?.description ??
        `Razorpay cancellation failed (${response.status})`,
    );
  }

  return { status: payload.status };
}
