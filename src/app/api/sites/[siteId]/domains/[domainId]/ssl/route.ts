import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { refreshSiteDomainSsl } from "@/lib/domains/repository";
import { domainIdSchema } from "@/lib/domains/validation";
import { handleApiError } from "@/lib/http";
import { siteIdSchema } from "@/lib/sites/validation";

interface RouteParams {
  params: Promise<{ siteId: string; domainId: string }>;
}

export async function POST(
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

    const { siteId, domainId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validDomainId = domainIdSchema.parse(domainId);

    const domain = await refreshSiteDomainSsl(
      getDb(),
      validSiteId,
      session.user.id,
      validDomainId,
    );
    return NextResponse.json({ domain }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
