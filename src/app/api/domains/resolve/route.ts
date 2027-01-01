import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv } from "@/env";
import { resolveVerifiedSiteSlugByHostname } from "@/lib/domains/repository";
import {
  isValidCustomDomainHostname,
  resolveDomainQuerySchema,
} from "@/lib/domains/validation";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";

/**
 * Lightweight public lookup used by `proxy.ts` for verified custom domains.
 * Exposes ONLY `{ siteSlug }` for verified/active domains on live sites.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const rate = authActionRateLimiter.check(
    `domains:resolve:${getRequestClientKey(request)}`,
    120,
    60_000,
  );
  if (!rate.allowed) {
    return NextResponse.json(
      { siteSlug: null },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      },
    );
  }

  const url = new URL(request.url);
  const parsed = resolveDomainQuerySchema.safeParse({
    host: url.searchParams.get("host") ?? "",
  });
  if (!parsed.success) {
    return NextResponse.json({ siteSlug: null }, { status: 400 });
  }

  const hostname = parsed.data.host.split(":")[0] ?? "";
  if (!isValidCustomDomainHostname(hostname, getEnv().ROOT_DOMAIN)) {
    return NextResponse.json({ siteSlug: null }, { status: 200 });
  }

  const siteSlug = await resolveVerifiedSiteSlugByHostname(getDb(), hostname);
  return NextResponse.json(
    { siteSlug },
    {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=60, s-maxage=300",
      },
    },
  );
}
