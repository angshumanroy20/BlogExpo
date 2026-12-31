import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { deleteSiteMedia, updateMediaAltText } from "@/lib/media/repository";
import { mediaIdSchema, updateMediaSchema } from "@/lib/media/validation";
import { siteIdSchema } from "@/lib/sites/validation";

interface RouteParams {
  params: Promise<{ siteId: string; mediaId: string }>;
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

    const { siteId, mediaId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validMediaId = mediaIdSchema.parse(mediaId);
    const rawBody: unknown = await request.json().catch(() => null);
    const input = updateMediaSchema.parse(rawBody);

    const item = await updateMediaAltText(
      getDb(),
      validSiteId,
      session.user.id,
      validMediaId,
      input.altText,
    );
    return NextResponse.json({ item }, { status: 200 });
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

    const { siteId, mediaId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validMediaId = mediaIdSchema.parse(mediaId);

    const result = await deleteSiteMedia(
      getDb(),
      validSiteId,
      session.user.id,
      validMediaId,
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
