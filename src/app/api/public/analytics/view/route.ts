import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  isBotUserAgent,
  normalizeAnalyticsPath,
  normalizeReferrerHost,
  recordPageViewSchema,
  shouldRespectPrivacySignal,
} from "@/lib/analytics/validation";
import { recordSitePageView } from "@/lib/analytics/repository";
import { handleApiError } from "@/lib/http";
import { getCachedPublicSite } from "@/lib/public/queries";
import { resolvePublicSiteSlugFromRequest } from "@/lib/public/resolve-request-site";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    if (
      shouldRespectPrivacySignal(request.headers) ||
      isBotUserAgent(request.headers.get("user-agent"))
    ) {
      return new NextResponse(null, { status: 204 });
    }

    const siteSlug = await resolvePublicSiteSlugFromRequest(request);
    if (!siteSlug) {
      return new NextResponse(null, { status: 204 });
    }

    // In-memory rate limit only — IP address is NEVER stored in the database.
    const clientKey = getRequestClientKey(request);
    const rate = authActionRateLimiter.check(
      `analytics:${siteSlug}:${clientKey}`,
      60,
      60_000,
    );
    if (!rate.allowed) {
      return new NextResponse(null, { status: 204 });
    }

    const site = await getCachedPublicSite(siteSlug);
    if (!site) {
      return new NextResponse(null, { status: 204 });
    }

    const rawText = await request.text();
    const rawBody: unknown = rawText ? JSON.parse(rawText) : null;
    const input = recordPageViewSchema.parse(rawBody);
    const path = normalizeAnalyticsPath(input.path);
    if (!path) {
      return new NextResponse(null, { status: 204 });
    }

    const referrerHost = normalizeReferrerHost(
      input.referrer,
      request.headers.get("host"),
    );

    await recordSitePageView(getDb(), {
      siteId: site.id,
      path,
      postSlug: input.postSlug ?? null,
      referrerHost,
    });

    return new NextResponse(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return new NextResponse(null, { status: 204 });
    }
    return handleApiError(error);
  }
}
