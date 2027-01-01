import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import {
  buildFullSiteExportJson,
  buildFullSiteExportWxr,
} from "@/lib/export/repository";
import { handleApiError } from "@/lib/http";
import { siteIdSchema } from "@/lib/sites/validation";

const formatSchema = z.enum(["json", "wxr"]).default("json");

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
    const format = formatSchema.parse(url.searchParams.get("format") ?? "json");

    if (format === "wxr") {
      const { filename, xml } = await buildFullSiteExportWxr(
        getDb(),
        validSiteId,
        session?.user.id,
      );
      return new NextResponse(xml, {
        status: 200,
        headers: {
          "Content-Type": "application/xml; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const { filename, json } = await buildFullSiteExportJson(
      getDb(),
      validSiteId,
      session?.user.id,
    );
    return new NextResponse(json, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
