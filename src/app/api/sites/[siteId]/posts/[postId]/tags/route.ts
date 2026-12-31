import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { revalidateSitePublicCache } from "@/lib/public/revalidate";
import { listPostTags, syncPostTags } from "@/lib/posts/repository";
import { postIdSchema, syncPostTagsSchema } from "@/lib/posts/validation";
import { siteIdSchema } from "@/lib/sites/validation";

interface RouteParams {
  params: Promise<{ siteId: string; postId: string }>;
}

export async function GET(
  _request: Request,
  { params }: RouteParams,
): Promise<NextResponse> {
  try {
    const session = await getServerSession();
    const { siteId, postId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validPostId = postIdSchema.parse(postId);

    const tags = await listPostTags(
      getDb(),
      validSiteId,
      session?.user.id,
      validPostId,
    );
    return NextResponse.json({ tags }, { status: 200 });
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

    const { siteId, postId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validPostId = postIdSchema.parse(postId);
    const rawBody: unknown = await request.json().catch(() => null);
    const input = syncPostTagsSchema.parse(rawBody);

    const tags = await syncPostTags(
      getDb(),
      validSiteId,
      session.user.id,
      validPostId,
      input.tags,
    );
    revalidateSitePublicCache(validSiteId, { includeTaxonomies: true });
    return NextResponse.json({ tags }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
