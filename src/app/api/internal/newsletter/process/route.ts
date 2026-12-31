import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv } from "@/env";
import { handleApiError } from "@/lib/http";
import { processPendingNewsletterDeliveries } from "@/lib/newsletter/repository";
import { verifyBearerSecret } from "@/lib/newsletter/tokens";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const expectedSecret = getEnv().CRON_SECRET;
    if (!expectedSecret) {
      return NextResponse.json(
        { error: "CRON_SECRET is not configured" },
        { status: 503 },
      );
    }

    const authHeader = request.headers.get("authorization");
    if (!verifyBearerSecret(authHeader, expectedSecret)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const result = await processPendingNewsletterDeliveries(getDb(), {
      maxBatch: 50,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
