import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { revalidateSitePublicCache } from "@/lib/public/revalidate";
import { transitionSitePostStatus } from "@/lib/posts/repository";
import {
  postIdSchema,
  transitionPostStatusSchema,
} from "@/lib/posts/validation";
import { siteIdSchema } from "@/lib/sites/validation";

interface RouteParams {
  params: Promise<{ siteId: string; postId: string }>;
}

export async function POST(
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
    const input = transitionPostStatusSchema.parse(rawBody);

    const post = await transitionSitePostStatus(
      getDb(),
      validSiteId,
      session.user.id,
      validPostId,
      input.action,
      input.scheduledAt,
    );
    revalidateSitePublicCache(validSiteId, {
      postSlugs: [post.slug],
      includeTaxonomies: true,
      includeRedirects: true,
    });
    return NextResponse.json({ post }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
