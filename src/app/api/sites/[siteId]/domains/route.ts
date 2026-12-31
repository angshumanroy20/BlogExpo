import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv } from "@/env";
import { getServerSession } from "@/lib/auth";
import { addSiteDomain, listSiteDomains } from "@/lib/domains/repository";
import { createAddDomainSchema } from "@/lib/domains/validation";
import { handleApiError } from "@/lib/http";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";
import { siteIdSchema } from "@/lib/sites/validation";

interface RouteParams {
  params: Promise<{ siteId: string }>;
}

export async function GET(
  _request: Request,
  { params }: RouteParams,
): Promise<NextResponse> {
  try {
    const session = await getServerSession();
    const { siteId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const result = await listSiteDomains(
      getDb(),
      validSiteId,
      session?.user.id,
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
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
      `domains:add:${getRequestClientKey(request, session.user.id)}`,
      10,
      60_000,
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many domain requests. Try again shortly." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const { siteId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const rawBody: unknown = await request.json().catch(() => null);
    const schema = createAddDomainSchema(getEnv().ROOT_DOMAIN);
    const input = schema.parse(rawBody);

    const domain = await addSiteDomain(
      getDb(),
      validSiteId,
      session.user.id,
      input.hostname,
    );
    return NextResponse.json({ domain }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
