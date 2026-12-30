import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import {
  listPendingSiteInvitations,
  listSiteMembers,
} from "@/lib/sites/repository";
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
    const db = getDb();

    const members = await listSiteMembers(db, validSiteId, session?.user.id);
    const caller = members.find((m) => m.userId === session?.user.id);
    const canViewInvitations =
      caller?.role === "owner" || caller?.role === "admin";
    const invitations = canViewInvitations
      ? await listPendingSiteInvitations(db, validSiteId, session?.user.id)
      : [];

    return NextResponse.json({ members, invitations }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
