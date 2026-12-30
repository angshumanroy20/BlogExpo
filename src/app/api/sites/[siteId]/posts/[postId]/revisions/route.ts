import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { listPostRevisions } from "@/lib/posts/repository";
import { postIdSchema } from "@/lib/posts/validation";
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

    const revisions = await listPostRevisions(
      getDb(),
      validSiteId,
      session?.user.id,
      validPostId,
    );
    return NextResponse.json({ revisions }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
