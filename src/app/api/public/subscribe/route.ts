import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError } from "@/lib/http";
import { requestSiteSubscription } from "@/lib/newsletter/repository";
import { subscribeSchema } from "@/lib/newsletter/validation";
import { resolvePublicSiteSlugFromRequest } from "@/lib/public/resolve-request-site";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const siteSlug = await resolvePublicSiteSlugFromRequest(request);
    if (!siteSlug) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    const clientKey = getRequestClientKey(request);
    const rate = authActionRateLimiter.check(
      `subscribe:${siteSlug}:${clientKey}`,
      5,
      60_000,
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many subscription requests. Please wait a minute." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const rawBody: unknown = await request.json().catch(() => null);
    const input = subscribeSchema.parse(rawBody);

    await requestSiteSubscription(getDb(), { siteSlug, input });

    return NextResponse.json(
      {
        status: "pending_confirmation",
        message: "Check your email for a link to confirm your subscription.",
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
