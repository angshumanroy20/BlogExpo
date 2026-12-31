import { getPublicSiteOrigin } from "@/lib/public/origin";
import {
  getCachedPublicSite,
  getCachedRssPosts,
} from "@/lib/public/queries";
import { buildRssFeedXml } from "@/lib/public/seo";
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
  const rssPosts = await getCachedRssPosts(site.id);
  const xml = buildRssFeedXml({
    siteName: site.name,
    siteDescription: site.tagline ?? `Published essays from ${site.name}.`,
    siteOrigin: origin,
    items: rssPosts.map((post) => ({
      title: post.title,
      url: `${origin}/${post.slug}`,
      guid: `${origin}/${post.slug}`,
      description: post.excerpt ?? post.title,
      authorName: post.authorName,
      publishedAt: new Date(post.publishedAt),
      categories: post.categories,
    })),
  });

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
