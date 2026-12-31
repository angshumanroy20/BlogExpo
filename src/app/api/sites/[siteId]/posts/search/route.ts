import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { POST_STATUSES } from "@/lib/posts/validation";
import {
  searchDashboardSitePosts,
  searchQuerySchema,
} from "@/lib/search/repository";
import { siteIdSchema } from "@/lib/sites/validation";

const statusQuerySchema = z.enum(POST_STATUSES).optional();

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
    const parsed = searchQuerySchema.parse({
      q: url.searchParams.get("q") ?? "",
      limit: url.searchParams.get("limit") ?? undefined,
    });
    const statusFilter = statusQuerySchema.parse(
      url.searchParams.get("status") ?? undefined,
    );

    const results = await searchDashboardSitePosts(
      getDb(),
      validSiteId,
      session?.user.id,
      parsed.q,
      statusFilter,
      parsed.limit,
    );
    return NextResponse.json({ query: parsed.q, results }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
