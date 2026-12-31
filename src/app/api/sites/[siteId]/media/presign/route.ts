import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { createPendingMediaUpload } from "@/lib/media/repository";
import { presignMediaSchema } from "@/lib/media/validation";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";
import { siteIdSchema } from "@/lib/sites/validation";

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
      `media:presign:${getRequestClientKey(request, session.user.id)}`,
      30,
      60_000,
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many upload requests. Try again shortly." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const { siteId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const rawBody: unknown = await request.json().catch(() => null);
    const input = presignMediaSchema.parse(rawBody);

    const result = await createPendingMediaUpload(
      getDb(),
      validSiteId,
      session.user.id,
      input,
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
