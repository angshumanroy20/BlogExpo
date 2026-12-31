import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv } from "@/env";
import { resolveVerifiedSiteSlugByHostname } from "@/lib/domains/repository";
import { handleApiError } from "@/lib/http";
import { extractSiteSlugFromHost } from "@/lib/public/hosts";
import { getCachedPublicSite } from "@/lib/public/queries";
import {
  searchPublicSitePosts,
  searchQuerySchema,
} from "@/lib/search/repository";

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const host = request.headers.get("host");
    if (!host) {
      return NextResponse.json({ results: [] }, { status: 404 });
    }
    const rootDomain = getEnv().ROOT_DOMAIN;
    let siteSlug = extractSiteSlugFromHost(host, rootDomain);
    if (!siteSlug) {
      const hostname = host.split(":")[0] ?? "";
      siteSlug = await resolveVerifiedSiteSlugByHostname(getDb(), hostname);
    }
    if (!siteSlug) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    const site = await getCachedPublicSite(siteSlug);
    if (!site) {
      return NextResponse.json({ error: "Site not found" }, { status: 404 });
    }

    const url = new URL(request.url);
    const parsed = searchQuerySchema.parse({
      q: url.searchParams.get("q") ?? "",
      limit: url.searchParams.get("limit") ?? undefined,
    });

    const results = await searchPublicSitePosts(
      getDb(),
      site.id,
      parsed.q,
      parsed.limit,
    );
    return NextResponse.json(
      { query: parsed.q, results },
      {
        status: 200,
        headers: { "Cache-Control": "public, max-age=30, s-maxage=60" },
      },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
