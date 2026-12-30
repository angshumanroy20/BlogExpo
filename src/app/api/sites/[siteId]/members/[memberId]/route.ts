import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import {
  removeSiteMember,
  updateSiteMemberRole,
} from "@/lib/sites/repository";
import { siteIdSchema, updateMemberRoleSchema } from "@/lib/sites/validation";

const memberIdSchema = z.uuid("Invalid member ID");

interface RouteParams {
  params: Promise<{ siteId: string; memberId: string }>;
}

export async function PATCH(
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

    const { siteId, memberId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validMemberId = memberIdSchema.parse(memberId);
    const rawBody: unknown = await request.json().catch(() => null);
    const input = updateMemberRoleSchema.parse(rawBody);

    const member = await updateSiteMemberRole(
      getDb(),
      validSiteId,
      session.user.id,
      validMemberId,
      input.role,
    );
    return NextResponse.json({ member }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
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

    const { siteId, memberId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validMemberId = memberIdSchema.parse(memberId);

    const result = await removeSiteMember(
      getDb(),
      validSiteId,
      session.user.id,
      validMemberId,
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
