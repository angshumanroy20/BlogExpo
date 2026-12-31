import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { revalidateSitePublicCache } from "@/lib/public/revalidate";
import { siteIdSchema } from "@/lib/sites/validation";
import { siteThemeConfigSchema } from "@/lib/themes/contract";
import {
  getSiteThemeConfig,
  updateSiteThemeConfig,
} from "@/lib/themes/repository";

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
    const data = await getSiteThemeConfig(
      getDb(),
      validSiteId,
      session?.user.id,
    );
    return NextResponse.json(data, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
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

    const { siteId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const rawBody: unknown = await request.json().catch(() => null);
    const config = siteThemeConfigSchema.parse(rawBody);

    const result = await updateSiteThemeConfig(
      getDb(),
      validSiteId,
      session.user.id,
      config,
    );
    revalidateSitePublicCache(validSiteId, {
      siteSlug: result.siteSlug,
      includePages: true,
    });
    return NextResponse.json(
      { themeConfig: result.themeConfig },
      { status: 200 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
