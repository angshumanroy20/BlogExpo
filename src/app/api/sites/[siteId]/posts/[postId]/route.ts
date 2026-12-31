import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { revalidateSitePublicCache } from "@/lib/public/revalidate";
import {
  deleteSitePost,
  getSitePostById,
  updateSitePost,
} from "@/lib/posts/repository";
import { postIdSchema, updatePostSchema } from "@/lib/posts/validation";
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

    const post = await getSitePostById(
      getDb(),
      validSiteId,
      session?.user.id,
      validPostId,
    );
    return NextResponse.json({ post }, { status: 200 });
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

    const { siteId, postId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validPostId = postIdSchema.parse(postId);
    const rawBody: unknown = await request.json().catch(() => null);
    const input = updatePostSchema.parse(rawBody);

    const post = await updateSitePost(
      getDb(),
      validSiteId,
      session.user.id,
      validPostId,
      input,
    );
    revalidateSitePublicCache(validSiteId, {
      postSlugs: [post.slug, post.previousSlug],
      includeRedirects: post.slug !== post.previousSlug,
      includeTaxonomies: true,
    });
    return NextResponse.json({ post }, { status: 200 });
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

    const { siteId, postId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validPostId = postIdSchema.parse(postId);

    const result = await deleteSitePost(
      getDb(),
      validSiteId,
      session.user.id,
      validPostId,
    );
    revalidateSitePublicCache(validSiteId, { includeTaxonomies: true });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
