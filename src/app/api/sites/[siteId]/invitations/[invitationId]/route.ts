import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { cancelSiteInvitation } from "@/lib/sites/repository";
import { siteIdSchema } from "@/lib/sites/validation";

const invitationIdSchema = z.uuid("Invalid invitation ID");

interface RouteParams {
  params: Promise<{ siteId: string; invitationId: string }>;
}

export async function DELETE(
  _request: Request,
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

    const { siteId, invitationId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validInvitationId = invitationIdSchema.parse(invitationId);

    const result = await cancelSiteInvitation(
      getDb(),
      validSiteId,
      session.user.id,
      validInvitationId,
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
