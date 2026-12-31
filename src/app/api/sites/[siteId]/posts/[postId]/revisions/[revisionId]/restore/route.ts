import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { revalidateSitePublicCache } from "@/lib/public/revalidate";
import { restorePostRevision } from "@/lib/posts/repository";
import { postIdSchema, revisionIdSchema } from "@/lib/posts/validation";
import { siteIdSchema } from "@/lib/sites/validation";

interface RouteParams {
  params: Promise<{ siteId: string; postId: string; revisionId: string }>;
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

    const { siteId, postId, revisionId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validPostId = postIdSchema.parse(postId);
    const validRevisionId = revisionIdSchema.parse(revisionId);

    const post = await restorePostRevision(
      getDb(),
      validSiteId,
      session.user.id,
      validPostId,
      validRevisionId,
    );
    revalidateSitePublicCache(validSiteId, {
      postSlugs: [post.slug],
      includeTaxonomies: true,
    });
    return NextResponse.json({ post }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
