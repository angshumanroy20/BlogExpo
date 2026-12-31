import { getPublicSiteOrigin } from "@/lib/public/origin";
import {
  getCachedPublicSite,
  getCachedSitemapEntries,
} from "@/lib/public/queries";
import { escapeXml } from "@/lib/public/seo";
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

  const origin = getPublicSiteOrigin(site.slug).replace(/\/+$/, "");
  const entries = await getCachedSitemapEntries(site.id);

  const urls = entries
    .map(
      (entry) =>
        [
          "  <url>",
          `    <loc>${escapeXml(`${origin}${entry.path}`)}</loc>`,
          `    <lastmod>${escapeXml(entry.lastModified)}</lastmod>`,
          `    <priority>${entry.priority.toFixed(1)}</priority>`,
          "  </url>",
        ].join("\n"),
    )
    .join("\n");

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    urls,
    "</urlset>",
    "",
  ].join("\n");

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control":
        "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
