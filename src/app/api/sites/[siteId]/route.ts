import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { revalidateSitePublicCache } from "@/lib/public/revalidate";
import {
  deleteSiteWithConfirmation,
  getSiteDetailsForMember,
  updateSiteSettings,
} from "@/lib/sites/repository";
import {
  deleteSiteSchema,
  siteIdSchema,
  updateSiteSettingsSchema,
} from "@/lib/sites/validation";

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
    const site = await getSiteDetailsForMember(
      getDb(),
      validSiteId,
      session?.user.id,
    );
    return NextResponse.json({ site }, { status: 200 });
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
    const input = updateSiteSettingsSchema.parse(rawBody);
    const site = await updateSiteSettings(
      getDb(),
      validSiteId,
      session.user.id,
      input,
    );
    revalidateSitePublicCache(validSiteId, {
      siteSlug: site.slug,
      includePages: true,
    });
    return NextResponse.json({ site }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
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
    const input = deleteSiteSchema.parse(rawBody);
    const result = await deleteSiteWithConfirmation(
      getDb(),
      validSiteId,
      session.user.id,
      input.confirmSlug,
    );
    revalidateSitePublicCache(validSiteId, {
      siteSlug: input.confirmSlug,
      includePages: true,
      includeTaxonomies: true,
      includeRedirects: true,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
