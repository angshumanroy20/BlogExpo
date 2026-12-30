import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";
import { acceptSiteInvitation } from "@/lib/sites/repository";

const invitationIdSchema = z.uuid("Invalid invitation ID");

interface RouteParams {
  params: Promise<{ invitationId: string }>;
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

    const rateKey = `invite-accept:${getRequestClientKey(request, session.user.id)}`;
    const rate = authActionRateLimiter.check(rateKey, 15, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Please wait and try again." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const { invitationId } = await params;
    const validInvitationId = invitationIdSchema.parse(invitationId);

    const result = await acceptSiteInvitation(
      getDb(),
      validInvitationId,
      session.user.id,
      session.user.email,
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
