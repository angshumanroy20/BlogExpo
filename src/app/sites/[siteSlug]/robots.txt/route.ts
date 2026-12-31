import { getPublicSiteOrigin } from "@/lib/public/origin";
import { getCachedPublicSite } from "@/lib/public/queries";
import { buildRobotsTxt } from "@/lib/public/seo";
import { siteSlugSchema } from "@/lib/sites/validation";

interface RouteParams {
  params: Promise<{ siteSlug: string }>;
}

export async function GET(
  _request: Request,
  { params }: RouteParams,
): Promise<Response> {
  const { siteSlug } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success) {
    return new Response("Not found", { status: 404 });
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    return new Response("Not found", { status: 404 });
  }

  const origin = getPublicSiteOrigin(site.slug);
  return new Response(buildRobotsTxt(origin), {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
    },
  });
}
