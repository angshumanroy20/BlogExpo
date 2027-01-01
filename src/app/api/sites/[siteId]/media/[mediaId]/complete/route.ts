import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { completeMediaUpload } from "@/lib/media/repository";
import { completeMediaSchema, mediaIdSchema } from "@/lib/media/validation";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";
import { siteIdSchema } from "@/lib/sites/validation";

interface RouteParams {
  params: Promise<{ siteId: string; mediaId: string }>;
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
      `media:complete:${getRequestClientKey(request, session.user.id)}`,
      30,
      60_000,
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many upload finalizations. Try again shortly." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const { siteId, mediaId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validMediaId = mediaIdSchema.parse(mediaId);
    const rawBody: unknown = await request.json().catch(() => ({}));
    const input = completeMediaSchema.parse(rawBody);

    const result = await completeMediaUpload(
      getDb(),
      validSiteId,
      session.user.id,
      validMediaId,
      input.altText,
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
