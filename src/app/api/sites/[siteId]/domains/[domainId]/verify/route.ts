import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { verifySiteDomain } from "@/lib/domains/repository";
import { domainIdSchema } from "@/lib/domains/validation";
import { handleApiError } from "@/lib/http";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";
import { siteIdSchema } from "@/lib/sites/validation";

interface RouteParams {
  params: Promise<{ siteId: string; domainId: string }>;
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
      `domains:verify:${getRequestClientKey(request, session.user.id)}`,
      15,
      60_000,
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many verification attempts. Try again shortly." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const { siteId, domainId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validDomainId = domainIdSchema.parse(domainId);

    const domain = await verifySiteDomain(
      getDb(),
      validSiteId,
      session.user.id,
      validDomainId,
    );
    return NextResponse.json({ domain }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
