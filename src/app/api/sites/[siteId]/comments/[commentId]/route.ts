import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { moderateSiteComment } from "@/lib/comments/repository";
import {
  commentIdSchema,
  moderateCommentSchema,
} from "@/lib/comments/validation";
import { handleApiError } from "@/lib/http";
import { revalidateSitePublicCache } from "@/lib/public/revalidate";
import { siteIdSchema } from "@/lib/sites/validation";

interface RouteParams {
  params: Promise<{ siteId: string; commentId: string }>;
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

    const { siteId, commentId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validCommentId = commentIdSchema.parse(commentId);
    const rawBody: unknown = await request.json().catch(() => null);
    const input = moderateCommentSchema.parse(rawBody);

    const result = await moderateSiteComment(
      getDb(),
      validSiteId,
      session.user.id,
      validCommentId,
      input.action,
    );
    revalidateSitePublicCache(validSiteId, { postSlugs: [result.postSlug] });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
