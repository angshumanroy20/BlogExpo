import { after, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import {
  getImportJobById,
  processImportJobBatch,
} from "@/lib/import/repository";
import { siteIdSchema } from "@/lib/sites/validation";

const jobIdSchema = z.uuid("Invalid import job ID");

interface RouteParams {
  params: Promise<{ siteId: string; jobId: string }>;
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

    const { siteId, jobId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validJobId = jobIdSchema.parse(jobId);

    // Enforce RBAC + tenant scoping BEFORE resuming.
    const existing = await getImportJobById(
      getDb(),
      validSiteId,
      session.user.id,
      validJobId,
    );

    if (existing.status === "completed") {
      return NextResponse.json({ job: existing }, { status: 200 });
    }

    after(async () => {
      try {
        await processImportJobBatch(getDb(), validJobId, {
          maxItems: 25,
          drainAll: true,
        });
      } catch (err) {
        console.error("[import:resume] batch failed", err);
      }
    });

    return NextResponse.json({ job: existing }, { status: 202 });
  } catch (error) {
    return handleApiError(error);
  }
}
