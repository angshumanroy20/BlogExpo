import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import {
  buildFullSiteExportJson,
  buildFullSiteExportWxr,
} from "@/lib/export/repository";
import { handleApiError } from "@/lib/http";
import { authActionRateLimiter, getRequestClientKey } from "@/lib/rate-limit";
import { siteIdSchema } from "@/lib/sites/validation";

const formatSchema = z.enum(["json", "wxr"]).default("json");

function sanitizeDownloadFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "export";
}

interface RouteParams {
  params: Promise<{ siteId: string }>;
}

export async function GET(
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
      `export:${getRequestClientKey(request, session.user.id)}`,
      10,
      60_000,
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many export requests. Please wait a minute." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const { siteId } = await params;
    const validSiteId = siteIdSchema.parse(siteId);
    const url = new URL(request.url);
    const format = formatSchema.parse(url.searchParams.get("format") ?? "json");

    if (format === "wxr") {
      const { filename, xml } = await buildFullSiteExportWxr(
        getDb(),
        validSiteId,
        session.user.id,
      );
      return new NextResponse(xml, {
        status: 200,
        headers: {
          "Content-Type": "application/xml; charset=utf-8",
          "Content-Disposition": `attachment; filename="${sanitizeDownloadFilename(filename)}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const { filename, json } = await buildFullSiteExportJson(
      getDb(),
      validSiteId,
      session.user.id,
    );
    return new NextResponse(json, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${sanitizeDownloadFilename(filename)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
