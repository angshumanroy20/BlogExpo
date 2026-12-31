import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PublicPostList } from "@/components/public/public-post-list";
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
  const description = site.tagline ?? `Published essays and updates from ${site.name}.`;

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
  const pageNumber = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const home = await getCachedPublicHomeData(site.id, pageNumber);
  const origin = getPublicSiteOrigin(site.slug);
  const jsonLd = buildWebsiteJsonLd({
    name: site.name,
    description: site.tagline ?? `Published essays from ${site.name}.`,
    url: origin,
  });

  return (
    <div className="space-y-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(jsonLd) }}
      />

      <section className="space-y-2 border-b border-border pb-6">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {site.name}
        </h1>
        {site.tagline ? (
          <p className="max-w-2xl text-base text-muted-foreground">
            {site.tagline}
          </p>
        ) : null}
      </section>

      <section aria-label="Latest posts">
        <PublicPostList posts={home.posts} prioritizeFirstImage />

        {home.totalPages > 1 ? (
          <nav
            aria-label="Pagination"
            className="mt-8 flex items-center justify-between border-t border-border pt-6 text-sm"
          >
            {home.page > 1 ? (
              <Link
                href={home.page === 2 ? "/" : `/?page=${home.page - 1}`}
                className="rounded-md border border-border px-3 py-1.5 hover:bg-muted"
              >
                ← Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="text-xs text-muted-foreground">
              Page {home.page} of {home.totalPages}
            </span>
            {home.page < home.totalPages ? (
              <Link
                href={`/?page=${home.page + 1}`}
                className="rounded-md border border-border px-3 py-1.5 hover:bg-muted"
              >
                Older →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </section>

      {home.categories.length > 0 || home.tags.length > 0 ? (
        <aside
          aria-label="Browse topics"
          className="grid gap-6 border-t border-border pt-8 sm:grid-cols-2"
        >
          {home.categories.length > 0 ? (
            <div className="space-y-2.5">
              <h2 className="text-sm font-semibold">Categories</h2>
              <ul className="flex flex-wrap gap-2">
                {home.categories.map((cat) => (
                  <li key={cat.id}>
                    <Link
                      href={`/category/${cat.slug}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-muted"
                    >
                      <span>{cat.name}</span>
                      <span className="text-muted-foreground">
                        {cat.postCount}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {home.tags.length > 0 ? (
            <div className="space-y-2.5">
              <h2 className="text-sm font-semibold">Tags</h2>
              <ul className="flex flex-wrap gap-2">
                {home.tags.map((tag) => (
                  <li key={tag.id}>
                    <Link
                      href={`/tag/${tag.slug}`}
                      className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <span>#{tag.name}</span>
                      <span>{tag.postCount}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
      ) : null}
    </div>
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
