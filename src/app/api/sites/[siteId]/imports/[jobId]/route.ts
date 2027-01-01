import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { getImportJobById } from "@/lib/import/repository";
import { siteIdSchema } from "@/lib/sites/validation";

const jobIdSchema = z.uuid("Invalid import job ID");

interface RouteParams {
  params: Promise<{ siteId: string; jobId: string }>;
}

export async function GET(
  _request: Request,
  { params }: RouteParams,
): Promise<NextResponse> {
  try {
    const session = await getServerSession();
    const { siteId, jobId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const validJobId = jobIdSchema.parse(jobId);

    const job = await getImportJobById(
      getDb(),
      validSiteId,
      session?.user.id,
      validJobId,
    );
    return NextResponse.json({ job }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
