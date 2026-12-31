import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getSiteAnalyticsSummary } from "@/lib/analytics/repository";
import { parseAnalyticsRangeDays } from "@/lib/analytics/validation";
import { getServerSession } from "@/lib/auth";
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
    const days = parseAnalyticsRangeDays(url.searchParams.get("days"));
    const summary = await getSiteAnalyticsSummary(
      getDb(),
      validSiteId,
      session?.user.id,
      days,
    );
    return NextResponse.json(summary, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
