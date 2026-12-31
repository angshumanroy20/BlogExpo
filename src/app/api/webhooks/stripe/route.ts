import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv, isStripeConfigured } from "@/env";
import { handleApiError } from "@/lib/http";
import { processStripeWebhookEvent } from "@/lib/memberships/repository";
import { verifyStripeWebhookSignature } from "@/lib/memberships/stripe";
import { stripeWebhookEventSchema } from "@/lib/memberships/validation";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const env = getEnv();
    if (!isStripeConfigured(env) || !env.STRIPE_WEBHOOK_SECRET) {
      return NextResponse.json(
        { error: "Stripe webhooks are not configured" },
        { status: 503 },
      );
    }

    // Must read the exact raw text BEFORE JSON parsing for HMAC verification.
    const rawBody = await request.text();
    const sigHeader = request.headers.get("stripe-signature");
    const check = verifyStripeWebhookSignature(
      rawBody,
      sigHeader,
      env.STRIPE_WEBHOOK_SECRET,
    );
    if (!check.valid) {
      return NextResponse.json(
        { error: "Invalid Stripe signature" },
        { status: 400 },
      );
    }

    const parsedJson: unknown = JSON.parse(rawBody);
    const event = stripeWebhookEventSchema.parse(parsedJson);
    const result = await processStripeWebhookEvent(getDb(), event);

    return NextResponse.json(
      { received: true, duplicate: result.duplicate, handled: result.handled },
      { status: 200 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
