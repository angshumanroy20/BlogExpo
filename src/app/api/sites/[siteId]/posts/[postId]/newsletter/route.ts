import { after, NextResponse } from "next/server";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import {
  processPendingNewsletterDeliveries,
  queuePostNewsletterCampaign,
} from "@/lib/newsletter/repository";
import { sendNewsletterSchema } from "@/lib/newsletter/validation";
import { postIdSchema } from "@/lib/posts/validation";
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
    const rawBody: unknown = await request.json().catch(() => ({}));
    const input = sendNewsletterSchema.parse(rawBody ?? {});

    const db = getDb();
    const result = await queuePostNewsletterCampaign(db, {
      siteId: validSiteId,
      userId: session.user.id,
      postId: validPostId,
      subject: input.subject,
    });

    if (result.totalRecipients > 0) {
      after(async () => {
        try {
          await processPendingNewsletterDeliveries(getDb(), {
            campaignId: result.campaignId,
            maxBatch: 100,
          });
        } catch (err) {
          console.error("[newsletter:background] worker failed", err);
        }
      });
    }

    return NextResponse.json(result, { status: 202 });
  } catch (error) {
    return handleApiError(error);
  }
}
