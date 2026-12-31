import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv, isRazorpayConfigured } from "@/env";
import { handleApiError } from "@/lib/http";
import { verifyRazorpayWebhookSignature } from "@/lib/memberships/razorpay";
import { processRazorpayWebhookEvent } from "@/lib/memberships/repository";
import { razorpayWebhookEventSchema } from "@/lib/memberships/validation";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const env = getEnv();
    if (!isRazorpayConfigured(env) || !env.RAZORPAY_WEBHOOK_SECRET) {
      return NextResponse.json(
        { error: "Razorpay webhooks are not configured" },
        { status: 503 },
      );
    }

    // Must read the exact raw text BEFORE JSON parsing for HMAC verification.
    const rawBody = await request.text();
    const sigHeader = request.headers.get("x-razorpay-signature");
    const check = verifyRazorpayWebhookSignature(
      rawBody,
      sigHeader,
      env.RAZORPAY_WEBHOOK_SECRET,
    );
    if (!check.valid) {
      return NextResponse.json(
        { error: "Invalid Razorpay signature" },
        { status: 400 },
      );
    }

    const headerEventId = request.headers.get("x-razorpay-event-id")?.trim();
    const eventId =
      headerEventId && headerEventId.length > 0
        ? headerEventId
        : `sha256:${createHash("sha256").update(rawBody, "utf8").digest("hex")}`;

    const parsedJson: unknown = JSON.parse(rawBody);
    const event = razorpayWebhookEventSchema.parse(parsedJson);
    const result = await processRazorpayWebhookEvent(getDb(), eventId, event);

    // Always return 200 for verified events (including duplicates) so Razorpay stops retrying.
    return NextResponse.json(
      { received: true, duplicate: result.duplicate, handled: result.handled },
      { status: 200 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
