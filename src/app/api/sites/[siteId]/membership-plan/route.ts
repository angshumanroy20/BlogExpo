import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import {
  getSiteMembershipsDashboard,
  upsertSiteMembershipPlan,
} from "@/lib/memberships/repository";
import { upsertMembershipPlanSchema } from "@/lib/memberships/validation";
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
    const data = await getSiteMembershipsDashboard(
      getDb(),
      validSiteId,
      session?.user.id,
    );
    return NextResponse.json(data, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(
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
    const input = upsertMembershipPlanSchema.parse(rawBody);
    const plan = await upsertSiteMembershipPlan(
      getDb(),
      validSiteId,
      session.user.id,
      input,
    );
    return NextResponse.json({ plan }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
