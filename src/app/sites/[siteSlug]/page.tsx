import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageViewBeacon } from "@/components/public/page-view-beacon";
import { renderThemeHome } from "@/components/public/theme-registry";
import { getPublicSiteOrigin } from "@/lib/public/origin";
import {
  getCachedPublicHomeData,
  getCachedPublicSite,
} from "@/lib/public/queries";
import { buildWebsiteJsonLd, safeJsonLdStringify } from "@/lib/public/seo";
import { siteSlugSchema } from "@/lib/sites/validation";

interface PublicHomeProps {
  params: Promise<{ siteSlug: string }>;
  searchParams: Promise<{ page?: string }>;
}

export async function generateMetadata({
  params,
}: PublicHomeProps): Promise<Metadata> {
  const { siteSlug } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success) {
    return {};
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    return { title: "Site not found" };
  }
  const origin = getPublicSiteOrigin(site.slug);
  const description =
    site.tagline ?? `Published essays and updates from ${site.name}.`;

  return {
    title: site.name,
    description,
    alternates: {
      canonical: origin,
      types: {
        "application/rss+xml": `${origin}/rss.xml`,
      },
    },
    openGraph: {
      type: "website",
      siteName: site.name,
      title: site.name,
      description,
      url: origin,
      images: [{ url: `${origin}/og`, width: 1200, height: 630, alt: site.name }],
    },
    twitter: {
      card: "summary_large_image",
      title: site.name,
      description,
      images: [`${origin}/og`],
    },
  };
}

async function PublicHomeContent({
  params,
  searchParams,
}: PublicHomeProps) {
  const { siteSlug } = await params;
  const { page: pageParam } = await searchParams;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success) {
    notFound();
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    notFound();
  }

  const parsedPage = Number.parseInt(pageParam ?? "1", 10);
  const pageNumber =
    Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const home = await getCachedPublicHomeData(site.id, pageNumber);
  const origin = getPublicSiteOrigin(site.slug);
  const jsonLd = buildWebsiteJsonLd({
    name: site.name,
    description: site.tagline ?? `Published essays from ${site.name}.`,
    url: origin,
  });

  return (
    <>
      <PageViewBeacon path="/" />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(jsonLd) }}
      />
      {renderThemeHome({
        site: { name: site.name, slug: site.slug, tagline: site.tagline },
        posts: home.posts,
        categories: home.categories,
        tags: home.tags,
        page: home.page,
        totalPages: home.totalPages,
        config: site.themeConfig,
      })}
    </>
  );
}

export default function PublicHomePage(props: PublicHomeProps) {
  return (
    <Suspense
      fallback={
        <p className="text-sm text-muted-foreground">Loading posts...</p>
      }
    >
      <PublicHomeContent {...props} />
    </Suspense>
  );
}
