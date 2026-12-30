import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv } from "@/env";
import { getServerSession } from "@/lib/auth";
import { sendTransactionalEmail } from "@/lib/email";
import { handleApiError } from "@/lib/http";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";
import { createSiteInvitation } from "@/lib/sites/repository";
import { inviteMemberSchema, siteIdSchema } from "@/lib/sites/validation";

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

    const rateKey = `invite:${getRequestClientKey(request, session.user.id)}`;
    const rate = authActionRateLimiter.check(rateKey, 20, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many invitations. Please wait and try again." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const { siteId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const rawBody: unknown = await request.json().catch(() => null);
    const input = inviteMemberSchema.parse(rawBody);

    const invitation = await createSiteInvitation(
      getDb(),
      validSiteId,
      session.user.id,
      input.email,
      input.role,
    );

    const inviteUrl = `${getEnv().APP_URL}/invitations/${invitation.id}`;
    await sendTransactionalEmail({
      to: invitation.email,
      subject: "You have been invited to collaborate on BlogExpo",
      text: `You were invited with the role "${invitation.role}".\n\nAccept the invitation here:\n${inviteUrl}\n\nThis link expires in 7 days.`,
    }).catch(() => {
      // Do not fail invitation creation if email provider is temporarily unavailable.
    });

    return NextResponse.json({ invitation, inviteUrl }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
