import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { createSitePost, listSitePosts } from "@/lib/posts/repository";
import { createPostSchema, POST_STATUSES } from "@/lib/posts/validation";
import { siteIdSchema } from "@/lib/sites/validation";

const statusQuerySchema = z.enum(POST_STATUSES).optional();

interface RouteParams {
  params: Promise<{ siteId: string }>;
}

export async function GET(
  request: Request,
  { params }: RouteParams,
): Promise<NextResponse> {
  try {
    const session = await getServerSession();
    const { siteId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status") ?? undefined;
    const validStatus = statusQuerySchema.parse(statusParam);

    const posts = await listSitePosts(
      getDb(),
      validSiteId,
      session?.user.id,
      validStatus,
    );
    return NextResponse.json({ posts }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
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

    const { siteId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const rawBody: unknown = await request.json().catch(() => null);
    const input = createPostSchema.parse(rawBody);

    const post = await createSitePost(
      getDb(),
      validSiteId,
      session.user.id,
      input,
    );
    return NextResponse.json({ post }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
