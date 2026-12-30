import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { listSiteAuditLogs } from "@/lib/sites/repository";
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
    const logs = await listSiteAuditLogs(getDb(), validSiteId, session?.user.id);
    return NextResponse.json({ logs }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
