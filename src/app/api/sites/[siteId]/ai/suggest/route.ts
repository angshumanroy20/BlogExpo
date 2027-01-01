import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { generateAiSuggestion } from "@/lib/ai/repository";
import { aiSuggestRequestSchema } from "@/lib/ai/validation";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";
import { siteIdSchema } from "@/lib/sites/validation";

const MAX_AI_BODY_BYTES = 64_000;

interface RouteParams {
  params: Promise<{ siteId: string }>;
}

export async function POST(
  request: Request,
  { params }: RouteParams,
): Promise<NextResponse> {
  try {
    const session = await getServerSession();
    if (!session?.user.id) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const rate = authActionRateLimiter.check(
      `ai:suggest:${getRequestClientKey(request, session.user.id)}`,
      15,
      60_000,
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many AI requests. Please wait a minute." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const rawText = await request.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_AI_BODY_BYTES) {
      return NextResponse.json(
        { error: "Request payload is too large." },
        { status: 413 },
      );
    }
    let rawBody: unknown = null;
    try {
      rawBody = rawText ? JSON.parse(rawText) : null;
    } catch {
      rawBody = null;
    }

    const { siteId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const input = aiSuggestRequestSchema.parse(rawBody);

    const result = await generateAiSuggestion(
      getDb(),
      validSiteId,
      session.user.id,
      input,
    );
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
