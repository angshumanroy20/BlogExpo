import { after, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import {
  createImportJob,
  listImportJobs,
  processImportJobBatch,
} from "@/lib/import/repository";
import { MAX_WXR_BYTES } from "@/lib/import/wxr-parser";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";
import { siteIdSchema } from "@/lib/sites/validation";

const jsonUploadSchema = z
  .object({
    filename: z.string().trim().min(1).max(160).default("wordpress-export.xml"),
    xml: z.string().min(1).max(MAX_WXR_BYTES),
  })
  .strict();

interface RouteParams {
  params: Promise<{ siteId: string }>;
}

export async function GET(
  _request: Request,
  { params }: RouteParams,
): Promise<NextResponse> {
  try {
    const session = await getServerSession();
    const { siteId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const jobs = await listImportJobs(getDb(), validSiteId, session?.user.id);
    return NextResponse.json({ jobs }, { status: 200 });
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

    const rate = authActionRateLimiter.check(
      `import:create:${getRequestClientKey(request, session.user.id)}`,
      5,
      60_000,
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many import requests. Please wait a minute." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const { siteId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);

    const contentType = request.headers.get("content-type") ?? "";
    let filename = "wordpress-export.xml";
    let rawXml = "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "Upload a WordPress WXR (.xml) file in the 'file' field" },
          { status: 400 },
        );
      }
      if (file.size === 0 || file.size > MAX_WXR_BYTES) {
        return NextResponse.json(
          { error: "File must be non-empty and 10 MB or smaller" },
          { status: 400 },
        );
      }
      filename = file.name || filename;
      rawXml = await file.text();
    } else {
      const rawBody: unknown = await request.json().catch(() => null);
      const parsed = jsonUploadSchema.parse(rawBody);
      filename = parsed.filename;
      rawXml = parsed.xml;
    }

    const job = await createImportJob(getDb(), {
      siteId: validSiteId,
      userId: session.user.id,
      sourceFilename: filename,
      rawXml,
    });

    if (job.totalItems > 0) {
      after(async () => {
        try {
          await processImportJobBatch(getDb(), job.id, {
            maxItems: 25,
            drainAll: true,
          });
        } catch (err) {
          console.error("[import:background] batch failed", err);
        }
      });
    }

    return NextResponse.json({ job }, { status: 202 });
  } catch (error) {
    return handleApiError(error);
  }
}
