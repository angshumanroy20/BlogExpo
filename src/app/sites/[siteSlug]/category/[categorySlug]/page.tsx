import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PublicPostList } from "@/components/public/public-post-list";
import { getPublicSiteOrigin } from "@/lib/public/origin";
import {
  getCachedCategoryArchive,
  getCachedPublicSite,
} from "@/lib/public/queries";
import { siteSlugSchema } from "@/lib/sites/validation";

interface CategoryPageProps {
  params: Promise<{ siteSlug: string; categorySlug: string }>;
}

export async function generateMetadata({
  params,
}: CategoryPageProps): Promise<Metadata> {
  const { siteSlug, categorySlug } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success) {
    return {};
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    return {};
  }
  const archive = await getCachedCategoryArchive(site.id, categorySlug);
  if (!archive) {
    return { title: `Category not found — ${site.name}` };
  }
  const origin = getPublicSiteOrigin(site.slug);
  const canonical = `${origin}/category/${archive.slug}`;
  const description =
    archive.description ?? `Published posts in ${archive.name} on ${site.name}.`;

  return {
    title: `${archive.name} — ${site.name}`,
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      siteName: site.name,
      title: `${archive.name} — ${site.name}`,
      description,
      url: canonical,
      images: [{ url: `${origin}/og`, width: 1200, height: 630, alt: archive.name }],
    },
  };
}

async function CategoryContent({ params }: CategoryPageProps) {
  const { siteSlug, categorySlug } = await params;
  const parsedSlug = siteSlugSchema.safeParse(siteSlug);
  if (!parsedSlug.success) {
    notFound();
  }
  const site = await getCachedPublicSite(parsedSlug.data);
  if (!site) {
    notFound();
  }
  const archive = await getCachedCategoryArchive(site.id, categorySlug);
  if (!archive) {
    notFound();
  }

  return (
    <div className="space-y-8">
      <header className="space-y-2 border-b border-border pb-6">
        <Link
          href="/"
          className="text-xs text-muted-foreground underline-offset-4 hover:underline"
        >
          ← {site.name}
        </Link>
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Category
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          {archive.name}
        </h1>
        {archive.description ? (
          <p className="text-sm text-muted-foreground">{archive.description}</p>
        ) : null}
      </header>
      <PublicPostList posts={archive.posts} prioritizeFirstImage />
    </div>
  );
}

export default function CategoryArchivePage(props: CategoryPageProps) {
  return (
    <Suspense
      fallback={
        <p className="text-sm text-muted-foreground">Loading category...</p>
      }
    >
      <CategoryContent {...props} />
    </Suspense>
  );
}
