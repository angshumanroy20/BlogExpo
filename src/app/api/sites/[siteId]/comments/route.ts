import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { listSiteCommentsForModeration } from "@/lib/comments/repository";
import { commentStatusFilterSchema } from "@/lib/comments/validation";
import { handleApiError } from "@/lib/http";
import { siteIdSchema } from "@/lib/sites/validation";

interface RouteParams {
  params: Promise<{ siteId: string }>;
}

export async function GET(
  request: Request,
  { params }: RouteParams,
): Promise<NextResponse> {
  try {
    const session = await getServerSession();
    const { siteId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const url = new URL(request.url);
    const statusFilter = commentStatusFilterSchema.parse(
      url.searchParams.get("status") ?? undefined,
    );

    const result = await listSiteCommentsForModeration(
      getDb(),
      validSiteId,
      session?.user.id,
      statusFilter,
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
