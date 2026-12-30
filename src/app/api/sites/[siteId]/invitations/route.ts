import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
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

    return NextResponse.json({ invitation }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
